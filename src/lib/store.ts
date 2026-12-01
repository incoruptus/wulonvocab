import { create } from "zustand";
import { persist, createJSONStorage, type StateStorage } from "zustand/middleware";
import { del as idbDel, get as idbGet, set as idbSet } from "idb-keyval";
import type {
  AppSettings,
  BookStudyState,
  Entry,
  EntryStatus,
  ExportPreset,
  ExportSettings,
  GitHubIdentity,
  LocalDictMeta,
  LookupSourceConfig,
  QuizLibrary,
  SectionDef,
  SectionOptions,
  SectionType,
  Wordbook,
} from "./types";
import { normalizeExportSettings } from "./export/themes";
import type { MakeSectionInput } from "./sections";
import { makeSection, sortSections, uniqueKey } from "./sections";
import { createEmptyBook, createSampleBook as buildSampleBook, defaultExportSettings, getPreset } from "./presets";
import { mergeDuplicateEntries, mergeEntriesFillingGaps, mergeEntryBodies } from "./importer";
import { applyGrade, deriveStatusFromSrs, isNewSrs, newSrs, type GradeValue } from "./study/engine";
import { studyConfigOf } from "./study/queue";
import { clampBoundaryHour, emptyDailyLog, pruneDaily, ymd, type StudyConfig, type StudySrs } from "./study/types";
import { clearTombstonesFor, recordTombstones } from "./sync/meta";
import { requestSyncNow, requestSyncSoon } from "./sync/auto";
import { hasSyncedSettingChange, pickLocalSettings } from "./sync/types";
import type { SyncState, SyncTombstone } from "./sync/types";
import { historyOf, withHistory } from "./history";
import { uid } from "./utils";
import { replaceReviewLog, writeReviewLog, type ReviewLogContext } from "./study/reviewLog";
import { clearBookViewState, mergeSavedViews, normalizeViewPrefs, type SavedView, type ViewPrefs } from "./viewPrefs";
import { BACKUP_FORMAT, BACKUP_VERSION, parseBackupCore } from "./backupCore";
import { sanitizeSuspension, suspensionForDays } from "./study/leech";
import { mergePersonalQuizQuestions, type PersonalQuizQuestion } from "./study/quizBank";
import {
  normalizeGitHubIdentity,
  normalizeGitHubIdentitySettings,
  updateGitHubIdentityDisplayName,
} from "./githubIdentity";
import {
  addQuizContributionReport,
  applyPersonalQuizContributionEdit,
  normalizeQuizContribution,
  transitionQuizContribution,
  type QuizContributionReportKind,
} from "./study/quizContribution";
import { isQuizLibrary, migrateQuizLibraries } from "./study/quizLibrary";
import {
  normalizePublicQuizBankSettings,
  OFFICIAL_PUBLIC_QUIZ_BANK_URL,
} from "./study/publicQuizBankProvider";
import {
  deleteSourceCredentials,
  migrateLegacyLookupCredentials,
  saveSourceCredentials,
  splitSourceCredentials,
  stripLookupSourceCredentials,
  stripSourceCredentials,
} from "./credentials";

/* ============================================================
   持久化：IndexedDB + 防抖写入（词库体积大时 localStorage 不够）
   ============================================================ */

const pending = new Map<string, string>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let writeFailureNotified = false;

function flushWrites(): Promise<boolean> {
  flushTimer = null;
  if (!pending.size) return Promise.resolve(true);
  const jobs: Promise<boolean>[] = [];
  for (const [name, value] of pending) {
    jobs.push(
      idbSet(name, value).then(
        () => true,
        (e) => {
          // 配额/隐私模式等写入失败不再静默：控制台 + 事件（UI 可监听提示一次）
          console.error("[wulonvocab] 本地写入失败：", e);
          if (!writeFailureNotified) {
            writeFailureNotified = true;
            try {
              window.dispatchEvent(new CustomEvent("wulonvocab:persist-error"));
            } catch {
              /* ignore */
            }
          }
          return false;
        },
      ),
    );
  }
  pending.clear();
  // 多标签页同步：写入成功后广播，其它空闲标签页自行 rehydrate
  const result = Promise.all(jobs);
  if (typeof window !== "undefined") {
    void result.then((rs) => {
      if (rs.some(Boolean)) tabChannel?.postMessage({ type: "state-updated" });
    });
  }
  return result.then((rs) => rs.every(Boolean));
}

function scheduleWrite(name: string, value: string) {
  pending.set(name, value);
  if (typeof window === "undefined") return;
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = setTimeout(() => { void flushWrites(); }, 400);
}

/** 关键写入（学习评分等）即时落盘，不等防抖 */
function flushSoon(): Promise<boolean> {
  if (flushTimer) clearTimeout(flushTimer);
  return flushWrites();
}

if (typeof window !== "undefined") {
  window.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushWrites();
  });
  // pagehide 是移动端最可靠的“离开页面”信号（beforeunload 在 iOS 常不触发）
  window.addEventListener("pagehide", flushWrites);
  window.addEventListener("beforeunload", flushWrites);
}

const idbStorage: StateStorage = {
  getItem: async (name) => {
    const v = await idbGet<string>(name);
    if (!v) return null;
    if (name !== "wulonvocab-v1") return v;
    try {
      const parsed = JSON.parse(v) as {
        state?: { settings?: AppSettings; lookupSources?: LookupSourceConfig[]; books?: Wordbook[]; quizLibraries?: QuizLibrary[] };
      };
      let changed = false;
      let lookupSources = parsed.state?.lookupSources;
      let settings = parsed.state?.settings;
      let books = parsed.state?.books;
      let quizLibraries = parsed.state?.quizLibraries ?? [];
      if (Array.isArray(books)) {
        const migrated = migrateQuizLibraries(books, quizLibraries);
        if (migrated.changed) changed = true;
        books = migrated.books;
        quizLibraries = migrated.quizLibraries;
      }
      if (Array.isArray(lookupSources)) {
        const migrated = await migrateLegacyLookupCredentials(lookupSources);
        if (JSON.stringify(migrated) !== JSON.stringify(lookupSources)) changed = true;
        lookupSources = migrated;
      }
      if (settings && typeof settings === "object") {
        const publicSettings = normalizePublicQuizBankSettings(settings);
        const migrated = normalizeGitHubIdentitySettings(publicSettings);
        if (JSON.stringify(migrated) !== JSON.stringify(settings)) changed = true;
        settings = migrated;
      }
      if (!changed) return v;
      const sanitized = JSON.stringify({ ...parsed, state: { ...parsed.state, lookupSources, settings, books, quizLibraries } });
      await idbSet(name, sanitized); // 迁移结果立即擦除旧副本，不等下一次防抖写入
      return sanitized;
    } catch (error) {
      // 保留旧值，避免迁移失败时丢数据；本次运行结束前仍会重试。
      console.error("[wulonvocab] 本地数据迁移失败：", error);
      return v;
    }
  },
  setItem: (name, value) => {
    scheduleWrite(name, value);
  },
  removeItem: async (name) => {
    pending.delete(name);
    await idbDel(name);
  },
};

/* ============================================================
   默认值
   ============================================================ */

export const DEFAULT_LOOKUP_SOURCES: LookupSourceConfig[] = [
  {
    id: "zerodict",
    kind: "zerodict",
    label: "网络综合词典（零配置·中英）",
    enabled: true,
    config: {},
  },
  {
    id: "freedict",
    kind: "freedict",
    label: "Free Dictionary API（上游长期故障，不推荐）",
    enabled: false,
    config: {},
  },
  {
    id: "localdict",
    kind: "localdict",
    label: "本地词库",
    enabled: true,
    config: {},
  },
  {
    id: "youdao",
    kind: "youdao",
    label: "有道词典（完整中文·需代理）",
    enabled: false,
    config: { proxyPrefix: "" },
  },
  {
    id: "ai",
    kind: "ai",
    label: "AI 生成（OpenAI 兼容）",
    enabled: false,
    config: {
      baseUrl: "https://api.deepseek.com/v1",
      model: "deepseek-chat",
      language: "中文",
    },
  },
  {
    id: "http",
    kind: "http",
    label: "自定义 HTTP API",
    enabled: false,
    config: {
      urlTemplate: "",
      method: "GET",
      headers: "{}",
      resultPath: "",
      mapping: "{}",
    },
  },
];

const DEFAULT_SETTINGS: AppSettings = {
  theme: "system",
  accent: "blue",
  uiScale: 1,
  sidebarCollapsed: false,
  lastBookId: null,
  choiceKeys: ["w", "e", "i", "o"],
  studyExit: "book",
  publicQuizBankMode: "official",
  quizBankUrl: OFFICIAL_PUBLIC_QUIZ_BANK_URL,
  goalTier: "target",
  streakEnabled: true,
  dayBoundaryHour: 4,
  updatedAt: 0,
};

function normalizeAppSettings(settings: AppSettings): AppSettings {
  return normalizeGitHubIdentitySettings(normalizePublicQuizBankSettings(settings));
}

/* ============================================================
   Store
   ============================================================ */

type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };

export interface AppStore {
  hydrated: boolean;
  books: Wordbook[];
  quizLibraries: QuizLibrary[];
  settings: AppSettings;
  lookupSources: LookupSourceConfig[];
  dictionaries: LocalDictMeta[];

  setHydrated: (v: boolean) => void;

  // 词库
  createBook: (name: string, schemaId?: string) => Wordbook;
  addSampleBook: () => Wordbook;
  deleteBook: (id: string) => void;
  duplicateBook: (id: string) => Wordbook | null;
  updateBook: (id: string, patch: Partial<Pick<Wordbook, "name" | "description" | "tags" | "meta">>) => void;
  /** 词库学习状态：随书主体 LWW 同步；updatedAt 由 patchBook 提升 */
  setBookStudyState: (id: string, state: BookStudyState) => void;
  /** 命名保存视图：用户数据，随词库同步；临时偏好仍由 useBookViewPrefs 本机保存 */
  saveBookView: (bookId: string, name: string, prefs: ViewPrefs) => void;
  deleteBookView: (bookId: string, viewId: string) => void;
  /** 将旧独立 IDB 中的保存视图迁入主 store，按 id 合并且不覆盖较新版本 */
  importLegacySavedViews: (bookId: string, views: SavedView[]) => void;
  replaceBook: (book: Wordbook) => void;
  /** 用户级个人题库：归当前用户所有，可被多个词库引用并随同步空间传播 */
  createQuizLibrary: (name: string) => string;
  updateQuizLibrary: (id: string, patch: Partial<Pick<QuizLibrary, "name" | "description">>) => void;
  deleteQuizLibrary: (id: string) => void;
  restoreQuizLibrary: (library: QuizLibrary) => void;
  setBookQuizLibrary: (bookId: string, libraryId: string | null) => void;
  /** 个人题库：参数为题库 ID；保存与删除使用稳定 ID 和墓碑 */
  savePersonalQuizQuestion: (libraryId: string, question: PersonalQuizQuestion) => void;
  deletePersonalQuizQuestion: (libraryId: string, questionId: string) => void;
  /** 记录逐题纠错或撤回意图；只在本地与加密同步空间传播，不直接上传。 */
  addQuizContributionReport: (libraryId: string, questionId: string, kind: QuizContributionReportKind, reason: string) => string | null;
  /** 已发布题可停止后续同步；不允许从停止状态恢复。 */
  stopPersonalQuizContribution: (libraryId: string, questionId: string) => boolean;
  importPersonalQuizQuestions: (libraryId: string, questions: PersonalQuizQuestion[]) => void;
  movePersonalQuizQuestions: (fromLibraryId: string, toLibraryId: string, questionIds: string[]) => void;
  copyPersonalQuizQuestions: (libraryId: string, questionIds: string[]) => void;
  setLastBook: (id: string | null) => void;

  // Schema（动态字段）
  addSection: (bookId: string, input: MakeSectionInput) => SectionDef | null;
  updateSection: (
    bookId: string,
    sectionId: string,
    patch: Partial<Omit<SectionDef, "id" | "options">> & { options?: Partial<SectionOptions> },
  ) => void;
  removeSection: (bookId: string, sectionId: string) => void;
  moveSection: (bookId: string, fromIndex: number, toIndex: number) => void;
  duplicateSection: (bookId: string, sectionId: string) => void;
  applyPreset: (bookId: string, presetId: string, mode: "replace" | "merge") => void;
  promoteField: (bookId: string, key: string, type: SectionType, label?: string) => void;
  renameSectionKey: (bookId: string, sectionId: string, newKey: string) => boolean;

  // 词条
  addEntry: (bookId: string, init?: Partial<Entry>) => Entry | null;
  updateEntry: (bookId: string, entryId: string, patch: Partial<Entry>) => void;
  setEntryValue: (bookId: string, entryId: string, key: string, value: unknown) => void;
  removeEntries: (bookId: string, ids: string[]) => void;
  /** 批量：把 sourceIds 合并进 targetId（值/标签并集，源词条删除并记墓碑；可撤销） */
  mergeEntries: (bookId: string, targetId: string, sourceIds: string[]) => void;
  duplicateEntry: (bookId: string, entryId: string) => void;
  toggleStar: (bookId: string, entryId: string) => void;
  setEntryStatus: (bookId: string, entryId: string, status: EntryStatus) => void;
  appendEntries: (bookId: string, entries: Entry[], mode?: "merge" | "fill") => void;
  replaceEntries: (bookId: string, entries: Entry[], resetSrs?: boolean) => void;
  /** 批量：设置学习状态（「未学」会清除 srs 进度） */
  setEntriesStatus: (bookId: string, ids: string[], status: EntryStatus) => void;
  /** 批量：增删标签 */
  updateEntriesTags: (bookId: string, ids: string[], add: string[], remove: string[]) => void;
  /** 批量：星标 */
  setEntriesStarred: (bookId: string, ids: string[], starred: boolean) => void;
  /** 按原位置恢复被删除的词条（撤销删除） */
  restoreEntries: (bookId: string, items: { entry: Entry; index: number }[]) => void;

  // 学习（SRS）
  /** 学习参数：同步域改动会立即上云，返回云端确认 Promise（用于控件加载态） */
  setStudyConfig: (bookId: string, patch: Partial<StudyConfig>) => Promise<boolean> | null;
  applyReview: (
    bookId: string,
    entryId: string,
    rating: GradeValue,
    elapsedMs: number,
    nowMs?: number,
    reviewContext?: ReviewLogContext,
  ) => { before: StudySrs | undefined; next: StudySrs; dayKey: string; reviewEventId: string } | null;
  undoReview: (
    bookId: string,
    entryId: string,
    before: StudySrs | undefined,
    rating: GradeValue,
    elapsedMs: number,
    /** 与 applyReview 返回的 dayKey 一致（跨午夜撤销不错记） */
    dayKey?: string,
    /** 撤销时刻（与预览共享同一 now；缺省 Date.now()）——同时作为合并信号写入 srs.lastReview */
    nowMs?: number,
    /** 对应评分事件；写本机补偿日志，不删除原记录 */
    reviewEventId?: string,
    /** 自由练习只撤销本机日志，不触碰 SRS 与每日统计 */
    practiceOnly?: boolean,
  ) => void;
  resetEntrySrs: (bookId: string, entryId: string) => void;
  /** 顽固词搁置 7 / 30 天；null 表示立即解除。只改条目主体，不动 SRS。 */
  setEntrySuspension: (bookId: string, entryId: string, days: 7 | 30 | null, nowMs?: number) => void;
  /** 归档恢复时重置整本词库的学习记录（需 UI 二次确认） */
  resetBookStudyProgress: (bookId: string) => void;

  // 导出设置
  updateExportSettings: (bookId: string, patch: DeepPartial<ExportSettings>) => void;
  resetExportSettings: (bookId: string) => void;

  // 导出预设（全局命名方案；随跨端同步）
  exportPresets: ExportPreset[];
  saveExportPreset: (name: string, settings: ExportSettings) => string;
  updateExportPreset: (id: string, patch: { name?: string; settings?: ExportSettings }) => void;
  removeExportPreset: (id: string) => void;
  /** 撤销删除：按原 id 恢复并清墓碑 */
  restoreExportPreset: (preset: ExportPreset) => void;

  // 检索源
  addLookupSource: (source: Omit<LookupSourceConfig, "id">) => Promise<boolean> | null;
  updateLookupSource: (id: string, patch: Partial<Omit<LookupSourceConfig, "config">> & { config?: Record<string, string> }) => Promise<boolean> | null;
  removeLookupSource: (id: string) => Promise<boolean> | null;
  /** 跨端同步：合并结果落库（lastBookId 保持本机值） */
  applySyncState: (next: SyncState) => Promise<void>;
  /** 全局撤销/重做（内容域：词库/词条/数据源/预设；评分与同步合并不入历史） */
  undoHistory: () => void;
  redoHistory: () => void;
  /** 数据迁移：补齐新版本新增的默认数据源（不覆盖用户已有配置） */
  ensureLookupSources: () => void;

  // 本地词典
  addDictionary: (meta: LocalDictMeta) => void;
  removeDictionary: (id: string) => void;

  // 应用设置
  setSettings: (patch: Partial<AppSettings>) => Promise<boolean> | null;
  connectGitHubIdentity: (identity: GitHubIdentity) => void;
  updateGitHubDisplayName: (displayName: string) => void;
  disconnectGitHubIdentity: () => void;

  // 备份
  exportBackupJson: () => string;
  importBackupJson: (json: string) => Promise<{ ok: boolean; error?: string; books?: number; warnings?: string[] }>;
}

function patchBook(books: Wordbook[], id: string, fn: (book: Wordbook) => Wordbook): Wordbook[] {
  return books.map((b) => (b.id === id ? { ...fn(b), updatedAt: Date.now() } : b));
}

function patchQuizLibrary(libraries: QuizLibrary[], id: string, fn: (library: QuizLibrary) => QuizLibrary): QuizLibrary[] {
  return libraries.map((library) => library.id === id ? { ...fn(library), updatedAt: Date.now() } : library);
}

function unlinkQuizLibrary(book: Wordbook): Wordbook {
  const next = { ...book };
  delete next.quizLibraryId;
  return next;
}

/** 预设落库前的净化：规范化设置并剥掉「书籍专属」的封面题名（套用到别的词库时自动回退为词库名） */
function sanitizePresetSettings(s: ExportSettings): ExportSettings {
  const n = normalizeExportSettings(s);
  return { ...n, cover: { ...n.cover, title: "" } };
}

/**
 * 撤销/重做后的墓碑对齐（跨端语义同删除动作一致）：
 * - 恢复出来的书/词/数据源/预设（当前没有的）→ 清除其墓碑；
 * - 被撤销掉的书/词/数据源/预设（恢复后没有的）→ 补写墓碑；
 * 书籍删除与既有 deleteBook 同粒度（只写 book 墓碑，不逐词写 entry）。
 */
async function alignTombstones(restored: Record<string, unknown>, replaced: Record<string, unknown>): Promise<void> {
  const ids = (snap: Record<string, unknown>) => {
    const books = (snap.books ?? []) as Wordbook[];
    const bookIds = new Set(books.map((b) => b.id));
    const entries = new Map<string, Set<string>>();
    const savedViews = new Map<string, Set<string>>();
    const personalQuiz = new Map<string, Set<string>>();
    const quizLibraryIds = new Set(((snap.quizLibraries ?? []) as QuizLibrary[]).map((library) => library.id));
    const quizQuestions = new Map<string, Set<string>>();
    for (const library of (snap.quizLibraries ?? []) as QuizLibrary[]) {
      quizQuestions.set(library.id, new Set(library.questions.map((question) => question.id)));
    }
    for (const b of books) {
      entries.set(b.id, new Set(b.entries.map((e) => e.id)));
      savedViews.set(b.id, new Set((b.savedViews ?? []).map((view) => view.id)));
      personalQuiz.set(b.id, new Set((b.personalQuizBank ?? []).map((question) => question.id)));
    }
    const sourceIds = new Set(((snap.lookupSources ?? []) as LookupSourceConfig[]).map((s) => s.id));
    const presetIds = new Set(((snap.exportPresets ?? []) as ExportPreset[]).map((p) => p.id));
    return { bookIds, entries, savedViews, personalQuiz, quizLibraryIds, quizQuestions, sourceIds, presetIds };
  };
  try {
    const a = ids(restored);
    const b = ids(replaced);
    const at = Date.now();
    const dead: Array<Omit<SyncTombstone, "deviceId">> = [];
    const back: Array<{ kind: SyncTombstone["kind"]; id: string; bookId?: string; libraryId?: string }> = [];
    for (const id of b.bookIds) if (!a.bookIds.has(id)) dead.push({ kind: "book", id, deletedAt: at });
    for (const id of a.bookIds) if (!b.bookIds.has(id)) back.push({ kind: "book", id });
    for (const [bid, setB] of b.entries) {
      const setA = a.entries.get(bid);
      if (!setA) continue; // 整书都不见了，book 墓碑已覆盖
      for (const eid of setB) if (!setA.has(eid)) dead.push({ kind: "entry", id: eid, bookId: bid, deletedAt: at });
      for (const eid of setA) if (!setB.has(eid)) back.push({ kind: "entry", id: eid, bookId: bid });
    }
    for (const [bid, setB] of b.savedViews) {
      const setA = a.savedViews.get(bid);
      if (!setA) continue;
      for (const viewId of setB) if (!setA.has(viewId)) dead.push({ kind: "savedView", id: viewId, bookId: bid, deletedAt: at });
      for (const viewId of setA) if (!setB.has(viewId)) back.push({ kind: "savedView", id: viewId, bookId: bid });
    }
    for (const [bid, setB] of b.personalQuiz) {
      const setA = a.personalQuiz.get(bid);
      if (!setA) continue;
      for (const questionId of setB) if (!setA.has(questionId)) dead.push({ kind: "personalQuiz", id: questionId, bookId: bid, deletedAt: at });
      for (const questionId of setA) if (!setB.has(questionId)) back.push({ kind: "personalQuiz", id: questionId, bookId: bid });
    }
    for (const id of b.quizLibraryIds) {
      if (!a.quizLibraryIds.has(id)) {
        dead.push({ kind: "quizLibrary", id, deletedAt: at });
        for (const questionId of b.quizQuestions.get(id) ?? []) dead.push({ kind: "personalQuiz", id: questionId, libraryId: id, deletedAt: at });
      }
    }
    for (const id of a.quizLibraryIds) {
      if (!b.quizLibraryIds.has(id)) {
        back.push({ kind: "quizLibrary", id });
        for (const questionId of a.quizQuestions.get(id) ?? []) back.push({ kind: "personalQuiz", id: questionId, libraryId: id });
      }
    }
    for (const [libraryId, setB] of b.quizQuestions) {
      const setA = a.quizQuestions.get(libraryId);
      if (!setA) continue; // 整个题库的墓碑已覆盖
      for (const questionId of setB) if (!setA.has(questionId)) dead.push({ kind: "personalQuiz", id: questionId, libraryId, deletedAt: at });
      for (const questionId of setA) if (!setB.has(questionId)) back.push({ kind: "personalQuiz", id: questionId, libraryId });
    }
    for (const id of b.sourceIds) if (!a.sourceIds.has(id)) dead.push({ kind: "lookupSource", id, deletedAt: at });
    for (const id of a.sourceIds) if (!b.sourceIds.has(id)) back.push({ kind: "lookupSource", id });
    for (const id of b.presetIds) if (!a.presetIds.has(id)) dead.push({ kind: "exportPreset", id, deletedAt: at });
    for (const id of a.presetIds) if (!b.presetIds.has(id)) back.push({ kind: "exportPreset", id });
    if (dead.length) await recordTombstones(dead);
    if (back.length) await clearTombstonesFor(back);
  } catch {
    /* 墓碑对齐失败不影响撤销本身 */
  }
}

function mergeExportSettings(prev: ExportSettings, patch: DeepPartial<ExportSettings>): ExportSettings {  return {
    ...prev,
    ...(patch as Partial<ExportSettings>),
    margin: { ...prev.margin, ...(patch.margin ?? {}) },
    grid: { ...prev.grid, ...(patch.grid ?? {}) },
    cover: { ...prev.cover, ...(patch.cover ?? {}) },
    index: { ...prev.index, ...(patch.index ?? {}) },
    footer: { ...prev.footer, ...(patch.footer ?? {}) },
    sectionVisibility: { ...prev.sectionVisibility, ...((patch.sectionVisibility ?? {}) as Record<string, boolean>) },
  };
}

export const useAppStore = create<AppStore>()(
  persist(
    withHistory<AppStore>(
      (set, get, api) => ({
      hydrated: false,
      books: [],
      settings: DEFAULT_SETTINGS,
      lookupSources: DEFAULT_LOOKUP_SOURCES,
      dictionaries: [],
      exportPresets: [],
      quizLibraries: [],

      setHydrated: (v) => set({ hydrated: v }),

      createBook: (name, schemaId) => {
        const preset = getPreset(schemaId);
        const book = createEmptyBook(name.trim() || "未命名词库", preset?.build());
        set((s) => ({ books: [book, ...s.books], settings: { ...s.settings, lastBookId: book.id } }));
        return book;
      },

      addSampleBook: () => {
        const book = buildSampleBook();
        set((s) => ({ books: [book, ...s.books], settings: { ...s.settings, lastBookId: book.id } }));
        return book;
      },

      deleteBook: (id) => {
        set((s) => ({
          books: s.books.filter((b) => b.id !== id),
        }));
        // 跨端同步墓碑（fire-and-forget；失败不影响删除本身）
        void recordTombstones([{ kind: "book", id, deletedAt: Date.now() }]);
        void clearBookViewState(id);
      },

      duplicateBook: (id) => {
        const src = get().books.find((b) => b.id === id);
        if (!src) return null;
        const copy: Wordbook = {
          ...src,
          id: uid(),
          name: `${src.name}（副本）`,
          createdAt: Date.now(),
          updatedAt: Date.now(),
          schema: { ...src.schema, sections: src.schema.sections.map((s) => ({ ...s, id: uid() })) },
          entries: src.entries.map((e) => ({ ...e, id: uid(), createdAt: Date.now(), updatedAt: Date.now() })),
        };
        set((s) => ({ books: [copy, ...s.books], settings: { ...s.settings, lastBookId: copy.id } }));
        return copy;
      },

      updateBook: (id, patch) => set((s) => ({ books: patchBook(s.books, id, (b) => ({ ...b, ...patch })) })),

      setBookStudyState: (id, state) => {
        set((s) => ({ books: patchBook(s.books, id, (b) => ({ ...b, studyState: state })) }));
        requestSyncSoon(10_000);
      },

      saveBookView: (bookId, name, prefs) => {
        const trimmed = name.trim().slice(0, 40);
        if (!trimmed) return;
        const now = Date.now();
        const view: SavedView = { id: uid(), name: trimmed, prefs: normalizeViewPrefs({ ...prefs, collapsed: [] }), updatedAt: now };
        const existing = get().books.find((book) => book.id === bookId)?.savedViews ?? [];
        const next = mergeSavedViews(existing, [view]);
        const removed = existing.filter((old) => !next.some((item) => item.id === old.id));
        set((s) => ({
          books: patchBook(s.books, bookId, (b) => ({ ...b, savedViews: next })),
        }));
        if (removed.length) void recordTombstones(removed.map((item) => ({ kind: "savedView" as const, id: item.id, bookId, deletedAt: now })));
        requestSyncSoon(10_000);
      },

      deleteBookView: (bookId, viewId) => {
        const at = Date.now();
        set((s) => ({ books: patchBook(s.books, bookId, (b) => ({ ...b, savedViews: (b.savedViews ?? []).filter((view) => view.id !== viewId) })) }));
        void recordTombstones([{ kind: "savedView", id: viewId, bookId, deletedAt: at }]);
        requestSyncSoon(10_000);
      },

      importLegacySavedViews: (bookId, views) => {
        if (!views.length) return;
        set((s) => ({ books: patchBook(s.books, bookId, (b) => ({ ...b, savedViews: mergeSavedViews(b.savedViews ?? [], views) })) }));
        requestSyncSoon(10_000);
      },

      replaceBook: (book) => {
        set((s) => ({
          books: s.books.some((b) => b.id === book.id)
            ? s.books.map((b) => (b.id === book.id ? book : b))
            : [book, ...s.books],
          settings: { ...s.settings, lastBookId: book.id },
        }));
        flushSoon(); // 导入后可能立即跳转或关页，关键内容不等防抖
      },

      createQuizLibrary: (name) => {
        const id = uid();
        const now = Date.now();
        const library: QuizLibrary = { id, name: name.trim().slice(0, 40) || "个人题库", questions: [], createdAt: now, updatedAt: now };
        set((s) => ({ quizLibraries: [library, ...s.quizLibraries] }));
        requestSyncSoon(3000);
        return id;
      },

      updateQuizLibrary: (id, patch) => {
        if (!get().quizLibraries.some((library) => library.id === id)) return;
        set((s) => ({ quizLibraries: patchQuizLibrary(s.quizLibraries, id, (library) => ({
          ...library,
          ...(patch.name !== undefined ? { name: patch.name.trim().slice(0, 40) || library.name } : {}),
          ...(patch.description !== undefined ? { description: patch.description.trim().slice(0, 240) } : {}),
        })) }));
        requestSyncSoon(3000);
      },

      deleteQuizLibrary: (id) => {
        const library = get().quizLibraries.find((item) => item.id === id);
        if (!library) return;
        const at = Date.now();
        set((s) => ({
          quizLibraries: s.quizLibraries.filter((item) => item.id !== id),
          books: s.books.map((book) => book.quizLibraryId === id ? { ...unlinkQuizLibrary(book), updatedAt: at } : book),
        }));
        void recordTombstones([
          { kind: "quizLibrary", id, deletedAt: at },
          ...library.questions.map((question) => ({ kind: "personalQuiz" as const, id: question.id, libraryId: id, deletedAt: at })),
        ]);
        requestSyncSoon(3000);
      },

      restoreQuizLibrary: (library) => {
        if (!isQuizLibrary(library)) return;
        set((s) => ({ quizLibraries: s.quizLibraries.some((item) => item.id === library.id) ? s.quizLibraries : [library, ...s.quizLibraries] }));
        void clearTombstonesFor([
          { kind: "quizLibrary", id: library.id },
          ...library.questions.map((question) => ({ kind: "personalQuiz" as const, id: question.id, libraryId: library.id })),
        ]);
        requestSyncSoon(3000);
      },

      setBookQuizLibrary: (bookId, libraryId) => {
        if (libraryId && !get().quizLibraries.some((library) => library.id === libraryId)) return;
        set((s) => ({ books: patchBook(s.books, bookId, (book) => libraryId
          ? { ...book, quizLibraryId: libraryId }
          : unlinkQuizLibrary(book)) }));
        requestSyncSoon(3000);
      },

      savePersonalQuizQuestion: (libraryId, question) => {
        const at = Date.now();
        const previous = get().quizLibraries.find((library) => library.id === libraryId)?.questions.find((item) => item.id === question.id);
        const saved = applyPersonalQuizContributionEdit(previous, { ...question, id: question.id || uid(), updatedAt: at });
        set((s) => ({ quizLibraries: patchQuizLibrary(s.quizLibraries, libraryId, (library) => ({
          ...library,
          questions: mergePersonalQuizQuestions(library.questions, [saved]),
        })) }));
        void clearTombstonesFor([{ kind: "personalQuiz", id: saved.id, libraryId }]);
        requestSyncSoon(3000);
      },

      addQuizContributionReport: (libraryId, questionId, kind, reason) => {
        const at = Date.now();
        const id = uid();
        let savedId: string | null = null;
        set((s) => ({ quizLibraries: patchQuizLibrary(s.quizLibraries, libraryId, (library) => {
          const current = library.questions.find((question) => question.id === questionId);
          if (!current) return library;
          try {
            const saved = addQuizContributionReport(current, { id, kind, reason, at });
            savedId = id;
            return { ...library, questions: mergePersonalQuizQuestions(library.questions, [{ ...saved, updatedAt: at }]) };
          } catch {
            return library;
          }
        }) }));
        if (savedId) requestSyncSoon(3000);
        return savedId;
      },

      stopPersonalQuizContribution: (libraryId, questionId) => {
        const at = Date.now();
        let stopped = false;
        set((s) => ({ quizLibraries: patchQuizLibrary(s.quizLibraries, libraryId, (library) => {
          const current = library.questions.find((question) => question.id === questionId);
          if (!current) return library;
          const contribution = normalizeQuizContribution(current.contribution);
          if (contribution.status !== "published") return library;
          stopped = true;
          return {
            ...library,
            questions: mergePersonalQuizQuestions(library.questions, [{
              ...current,
              contribution: transitionQuizContribution(contribution, "stopped"),
              updatedAt: at,
            }]),
          };
        }) }));
        if (stopped) requestSyncSoon(3000);
        return stopped;
      },

      deletePersonalQuizQuestion: (libraryId, questionId) => {
        const at = Date.now();
        set((s) => ({ quizLibraries: patchQuizLibrary(s.quizLibraries, libraryId, (library) => ({
          ...library,
          questions: library.questions.filter((question) => question.id !== questionId),
        })) }));
        void recordTombstones([{ kind: "personalQuiz", id: questionId, libraryId, deletedAt: at }]);
        requestSyncSoon(3000);
      },

      importPersonalQuizQuestions: (libraryId, questions) => {
        if (!questions.length) return;
        set((s) => ({ quizLibraries: patchQuizLibrary(s.quizLibraries, libraryId, (library) => ({
          ...library,
          questions: mergePersonalQuizQuestions(library.questions, questions),
        })) }));
        void clearTombstonesFor(questions.map((question) => ({ kind: "personalQuiz" as const, id: question.id, libraryId })));
        requestSyncSoon(3000);
      },

      movePersonalQuizQuestions: (fromLibraryId, toLibraryId, questionIds) => {
        if (fromLibraryId === toLibraryId || !questionIds.length) return;
        const ids = new Set(questionIds);
        const source = get().quizLibraries.find((library) => library.id === fromLibraryId);
        const target = get().quizLibraries.find((library) => library.id === toLibraryId);
        if (!source || !target) return;
        const moved = source.questions.filter((question) => ids.has(question.id));
        const at = Date.now();
        set((s) => ({
          quizLibraries: s.quizLibraries.map((library) => library.id === fromLibraryId
            ? { ...library, questions: library.questions.filter((question) => !ids.has(question.id)), updatedAt: at }
            : library.id === toLibraryId
              ? { ...library, questions: mergePersonalQuizQuestions(library.questions, moved), updatedAt: at }
              : library),
        }));
        void recordTombstones(moved.map((question) => ({ kind: "personalQuiz" as const, id: question.id, libraryId: fromLibraryId, deletedAt: at })));
        void clearTombstonesFor(moved.map((question) => ({ kind: "personalQuiz" as const, id: question.id, libraryId: toLibraryId })));
        requestSyncSoon(3000);
      },

      copyPersonalQuizQuestions: (libraryId, questionIds) => {
        const ids = new Set(questionIds);
        const source = get().quizLibraries.find((library) => library.id === libraryId);
        if (!source) return;
        const at = Date.now();
        const copies = source.questions.filter((question) => ids.has(question.id)).map((question) => {
          const { contribution: _contribution, reports: _reports, ...content } = question;
          void _contribution;
          void _reports;
          return { ...content, options: question.options.map((option) => ({ ...option })), id: uid(), updatedAt: at, contribution: { status: "private" as const, revision: 1 } };
        });
        set((s) => ({ quizLibraries: patchQuizLibrary(s.quizLibraries, libraryId, (library) => ({
          ...library,
          questions: mergePersonalQuizQuestions(library.questions, copies),
        })) }));
        requestSyncSoon(3000);
      },

      setLastBook: (id) => set((s) => ({ settings: { ...s.settings, lastBookId: id } })),

      addSection: (bookId, input) => {
        const book = get().books.find((b) => b.id === bookId);
        if (!book) return null;
        const existing = book.schema.sections.map((s) => s.key);
        const section = makeSection({
          ...input,
          key: uniqueKey(input.key ?? input.type, existing),
          order: book.schema.sections.length,
        });
        set((s) => ({
          books: patchBook(s.books, bookId, (b) => ({
            ...b,
            schema: { ...b.schema, sections: sortSections([...b.schema.sections, section]) },
          })),
        }));
        return section;
      },

      updateSection: (bookId, sectionId, patch) =>
        set((s) => ({
          books: patchBook(s.books, bookId, (b) => ({
            ...b,
            schema: {
              ...b.schema,
              sections: b.schema.sections.map((sec) =>
                sec.id === sectionId
                  ? {
                      ...sec,
                      ...patch,
                      options: { ...sec.options, ...(patch.options ?? {}) },
                    }
                  : sec,
              ),
            },
          })),
        })),

      removeSection: (bookId, sectionId) =>
        set((s) => ({
          books: patchBook(s.books, bookId, (b) => ({
            ...b,
            schema: {
              ...b.schema,
              sections: sortSections(b.schema.sections.filter((sec) => sec.id !== sectionId)).map((sec, i) => ({
                ...sec,
                order: i,
              })),
            },
          })),
        })),

      moveSection: (bookId, fromIndex, toIndex) =>
        set((s) => ({
          books: patchBook(s.books, bookId, (b) => {
            const sections = sortSections(b.schema.sections);
            if (fromIndex < 0 || fromIndex >= sections.length) return b;
            const next = [...sections];
            const [moved] = next.splice(fromIndex, 1);
            next.splice(Math.max(0, Math.min(next.length, toIndex)), 0, moved);
            return { ...b, schema: { ...b.schema, sections: next.map((sec, i) => ({ ...sec, order: i })) } };
          }),
        })),

      duplicateSection: (bookId, sectionId) =>
        set((s) => ({
          books: patchBook(s.books, bookId, (b) => {
            const src = b.schema.sections.find((sec) => sec.id === sectionId);
            if (!src) return b;
            const copy: SectionDef = {
              ...src,
              id: uid(),
              key: uniqueKey(`${src.key}_copy`, b.schema.sections.map((x) => x.key)),
              label: `${src.label}（副本）`,
              order: b.schema.sections.length,
            };
            return { ...b, schema: { ...b.schema, sections: [...b.schema.sections, copy] } };
          }),
        })),

      applyPreset: (bookId, presetId, mode) =>
        set((s) => ({
          books: patchBook(s.books, bookId, (b) => {
            const preset = getPreset(presetId);
            if (!preset) return b;
            const next = preset.build();
            if (mode === "replace") {
              return { ...b, schema: next };
            }
            const existingKeys = new Set(b.schema.sections.map((sec) => sec.key));
            const merged = [
              ...b.schema.sections,
              ...next.sections
                .filter((sec) => !existingKeys.has(sec.key))
                .map((sec) => ({ ...sec, id: uid() })),
            ].map((sec, i) => ({ ...sec, order: i }));
            return { ...b, schema: { ...b.schema, sections: merged } };
          }),
        })),

      promoteField: (bookId, key, type, label) => {
        get().addSection(bookId, { type, key, label: label || key, description: "由导入数据 / 检索结果提升为字段" });
      },

      renameSectionKey: (bookId, sectionId, newKey) => {
        const book = get().books.find((b) => b.id === bookId);
        if (!book) return false;
        const section = book.schema.sections.find((sec) => sec.id === sectionId);
        if (!section || section.key === newKey) return true;
        if (!newKey.trim()) return false;
        if (book.schema.sections.some((sec) => sec.key === newKey && sec.id !== sectionId)) return false;
        // 词条里存在同名「未提升」的 extras 键时拒绝：否则重命名会静默覆盖用户数据
        const extrasConflict = book.entries.some(
          (e) =>
            Object.prototype.hasOwnProperty.call(e.values, newKey) &&
            !book.schema.sections.some((sec) => sec.key === newKey),
        );
        if (extrasConflict) return false;
        set((s) => ({
          books: patchBook(s.books, bookId, (b) => ({
            ...b,
            schema: {
              ...b.schema,
              sections: b.schema.sections.map((sec) => (sec.id === sectionId ? { ...sec, key: newKey } : sec)),
            },
            entries: b.entries.map((e) => {
              if (!(section.key in e.values)) return e;
              const values = { ...e.values };
              values[newKey] = values[section.key];
              delete values[section.key];
              return { ...e, values, updatedAt: Date.now() };
            }),
          })),
        }));
        return true;
      },

      addEntry: (bookId, init) => {
        const book = get().books.find((b) => b.id === bookId);
        if (!book) return null;
        const now = Date.now();
        const entry: Entry = {
          id: uid(),
          headword: (init?.headword ?? "").trim(),
          tags: init?.tags ?? [],
          status: init?.status ?? "new",
          starred: init?.starred ?? false,
          values: init?.values ?? {},
          createdAt: now,
          updatedAt: now,
          source: init?.source ?? { kind: "manual", at: now },
          suspension: init?.suspension,
        };
        set((s) => ({
          books: patchBook(s.books, bookId, (b) => ({ ...b, entries: [entry, ...b.entries] })),
        }));
        return entry;
      },

      updateEntry: (bookId, entryId, patch) =>
        set((s) => ({
          books: patchBook(s.books, bookId, (b) => ({
            ...b,
            entries: b.entries.map((e) => (e.id === entryId ? { ...e, ...patch, updatedAt: Date.now() } : e)),
          })),
        })),

      setEntryValue: (bookId, entryId, key, value) =>
        set((s) => ({
          books: patchBook(s.books, bookId, (b) => ({
            ...b,
            entries: b.entries.map((e) =>
              e.id === entryId ? { ...e, values: { ...e.values, [key]: value }, updatedAt: Date.now() } : e,
            ),
          })),
        })),

      removeEntries: (bookId, ids) => {
        set((s) => ({
          books: patchBook(s.books, bookId, (b) => ({ ...b, entries: b.entries.filter((e) => !ids.includes(e.id)) })),
        }));
        const deletedAt = Date.now();
        void recordTombstones(ids.map((id) => ({ kind: "entry" as const, id, bookId, deletedAt })));
      },

      mergeEntries: (bookId, targetId, sourceIds) => {
        const srcs = sourceIds.filter((id) => id !== targetId);
        if (!srcs.length) return;
        set((s) => ({
          books: patchBook(s.books, bookId, (b) => {
            const target = b.entries.find((e) => e.id === targetId);
            if (!target) return b;
            let merged = target;
            for (const sid of srcs) {
              const src = b.entries.find((e) => e.id === sid);
              if (src) merged = mergeEntryBodies(merged, src);
            }
            return {
              ...b,
              entries: b.entries.map((e) => (e.id === targetId ? merged : e)).filter((e) => !srcs.includes(e.id)),
            };
          }),
        }));
        const deletedAt = Date.now();
        void recordTombstones(srcs.map((id) => ({ kind: "entry" as const, id, bookId, deletedAt })));
        flushSoon();
      },

      duplicateEntry: (bookId, entryId) =>
        set((s) => ({
          books: patchBook(s.books, bookId, (b) => {
            const src = b.entries.find((e) => e.id === entryId);
            if (!src) return b;
            const copy: Entry = {
              ...src,
              id: uid(),
              createdAt: Date.now(),
              updatedAt: Date.now(),
              values: JSON.parse(JSON.stringify(src.values)) as Record<string, unknown>,
            };
            const idx = b.entries.findIndex((e) => e.id === entryId);
            const entries = [...b.entries];
            entries.splice(idx + 1, 0, copy);
            return { ...b, entries };
          }),
        })),

      toggleStar: (bookId, entryId) =>
        set((s) => ({
          books: patchBook(s.books, bookId, (b) => ({
            ...b,
            entries: b.entries.map((e) => (e.id === entryId ? { ...e, starred: !e.starred, updatedAt: Date.now() } : e)),
          })),
        })),

      setEntryStatus: (bookId, entryId, status) =>
        set((s) => ({
          books: patchBook(s.books, bookId, (b) => ({
            ...b,
            entries: b.entries.map((e) => (e.id === entryId ? { ...e, status, updatedAt: Date.now() } : e)),
          })),
        })),

      appendEntries: (bookId, newEntries, mode = "merge") => {
        set((s) => ({
          books: s.books.map((b) => {
            if (b.id !== bookId) return b;
            const merged = mode === "fill"
              ? mergeEntriesFillingGaps(b.entries, newEntries)
              : mergeDuplicateEntries([...b.entries, ...newEntries]);
            const changed = merged.length !== b.entries.length || merged.some((entry, index) => entry !== b.entries[index]);
            return changed ? { ...b, entries: merged, updatedAt: Date.now() } : b;
          }),
        }));
        flushSoon(); // 导入、检索添加与 Agent 批量写入后立即落盘
      },

      replaceEntries: (bookId, entries, resetSrs = false) => {
        const now = Date.now();
        set((s) => ({
          books: patchBook(s.books, bookId, (b) => ({
            ...b,
            entries: mergeDuplicateEntries(entries).map((entry) => {
              if (!resetSrs) return entry;
              const next = { ...entry, status: "new" as const, updatedAt: now };
              delete next.srs;
              delete next.suspension;
              return next;
            }),
          })),
        }));
        flushSoon(); // 整批替换可能来自导入，立即落盘避免跳转丢失
      },

      setEntriesStatus: (bookId, ids, status) =>
        set((s) => ({
          books: patchBook(s.books, bookId, (b) => ({
            ...b,
            entries: b.entries.map((e) => {
              if (!ids.includes(e.id)) return e;
              if (status === "new") {
                const next = { ...e, status, updatedAt: Date.now() };
                delete next.srs;
                delete next.suspension;
                return next;
              }
              return { ...e, status, updatedAt: Date.now() };
            }),
          })),
        })),

      updateEntriesTags: (bookId, ids, add, remove) =>
        set((s) => ({
          books: patchBook(s.books, bookId, (b) => ({
            ...b,
            entries: b.entries.map((e) => {
              if (!ids.includes(e.id)) return e;
              const removeSet = new Set(remove);
              const tags = [...new Set([...e.tags.filter((t) => !removeSet.has(t)), ...add])];
              return { ...e, tags, updatedAt: Date.now() };
            }),
          })),
        })),

      setEntriesStarred: (bookId, ids, starred) =>
        set((s) => ({
          books: patchBook(s.books, bookId, (b) => ({
            ...b,
            entries: b.entries.map((e) => (ids.includes(e.id) ? { ...e, starred, updatedAt: Date.now() } : e)),
          })),
        })),

      restoreEntries: (bookId, items) => {
        set((s) => ({
          books: patchBook(s.books, bookId, (b) => {
            const entries = [...b.entries];
            const sorted = [...items].sort((a, c) => a.index - c.index);
            for (const { entry, index } of sorted) {
              if (entries.some((e) => e.id === entry.id)) continue;
              entries.splice(Math.min(index, entries.length), 0, entry);
            }
            return { ...b, entries };
          }),
        }));
        // 撤销删除：清除墓碑，防止对端把刚恢复的词条再次删掉
        void clearTombstonesFor(items.map(({ entry }) => ({ kind: "entry" as const, id: entry.id, bookId })));
      },

      setStudyConfig: (bookId, patch) => {
        set((s) => ({
          books: patchBook(s.books, bookId, (b) => ({
            ...b,
            study: {
              config: { ...studyConfigOf(b), ...patch },
              daily: b.study?.daily ?? {},
            },
          })),
        }));
        return requestSyncNow(); // 学习参数改动立即上云；返回确认 Promise 供控件加载态
      },

      applyReview: (bookId, entryId, rating, elapsedMs, nowMs, reviewContext) => {
        const endHist = historyOf(api)?.suppress();
        try {
        const now = nowMs ?? Date.now();
        const boundaryHour = clampBoundaryHour(api.getState().settings.dayBoundaryHour);
        if (reviewContext?.practiceOnly) {
          const target = api.getState().books.find((item) => item.id === bookId)?.entries.find((entry) => entry.id === entryId);
          if (!target) return null;
          const before = target.srs;
          const dayKey = ymd(now, boundaryHour);
          const reviewEventId = uid();
          void writeReviewLog({
            id: reviewEventId,
            kind: "review",
            at: now,
            bookId,
            entryId,
            rating,
            elapsedMs: Math.max(0, elapsedMs),
            dayKey,
            firstAttempt: reviewContext.firstAttempt,
            newCard: reviewContext.newCard,
            sessionId: reviewContext.sessionId,
            mode: reviewContext.mode,
            interaction: reviewContext.interaction,
            questionKind: reviewContext.questionKind,
            before,
            next: before ?? newSrs(now),
            practiceOnly: true,
          });
          return { before, next: before ?? newSrs(now), dayKey, reviewEventId };
        }
        // CAS：在 set 回调内基于最新 srs 重算（同 tick 重复调用不再互相覆盖）
        let outcome: { before: StudySrs | undefined; next: StudySrs; dayKey: string } | null = null;
        set((s) => {
          const book = s.books.find((b) => b.id === bookId);
          const entry = book?.entries.find((e) => e.id === entryId);
          if (!book || !entry) return {};
          const cfg = studyConfigOf(book);
          const before = entry.srs;
          const next = applyGrade(before, rating, cfg.retention, now);
          const wasNew = isNewSrs(before);
          outcome = { before, next, dayKey: ymd(now, boundaryHour) };
          return {
            books: patchBook(s.books, bookId, (b) => {
              const daily = { ...(b.study?.daily ?? {}) };
              const key = ymd(now, boundaryHour);
              const log = { ...(daily[key] ?? emptyDailyLog()) };
              log.reviewed += 1;
              log.ms += Math.max(0, elapsedMs);
              if (wasNew) log.added += 1;
              if (rating === 1) log.again += 1;
              else if (rating === 2) log.hard += 1;
              else if (rating === 3) log.good += 1;
              else log.easy += 1;
              daily[key] = log;
              return {
                ...b,
                entries: b.entries.map((e) =>
                  e.id === entryId ? { ...e, srs: next, status: deriveStatusFromSrs(next) } : e,
                ),
                study: { config: b.study?.config ?? cfg, daily: pruneDaily(daily, now) },
              };
            }),
          };
        });
        if (!outcome) return null;
        flushSoon(); // 学习进度即时落盘（不等防抖）
        const picked = outcome as { before: StudySrs | undefined; next: StudySrs; dayKey: string };
        const reviewEventId = uid();
        if (reviewContext) {
          void writeReviewLog({
            id: reviewEventId,
            kind: "review",
            at: now,
            bookId,
            entryId,
            rating,
            elapsedMs: Math.max(0, elapsedMs),
            dayKey: picked.dayKey,
            firstAttempt: reviewContext.firstAttempt,
            newCard: reviewContext.newCard,
            sessionId: reviewContext.sessionId,
            mode: reviewContext.mode,
            interaction: reviewContext.interaction,
            questionKind: reviewContext.questionKind,
            before: picked.before,
            next: picked.next,
          });
        }
        return { before: picked.before, next: picked.next, dayKey: picked.dayKey, reviewEventId };
        } finally {
          endHist?.();
        }
      },

      undoReview: (bookId, entryId, before, rating, elapsedMs, dayKey, nowMs, reviewEventId, practiceOnly) => {
        const endHist = historyOf(api)?.suppress();
        try {
        const undoAt = nowMs ?? Date.now();
        const boundaryHour = clampBoundaryHour(api.getState().settings.dayBoundaryHour);
        if (practiceOnly) {
          if (reviewEventId) {
            void writeReviewLog({
              id: uid(),
              kind: "undo",
              at: undoAt,
              bookId,
              entryId,
              rating,
              elapsedMs: Math.max(0, elapsedMs),
              dayKey: dayKey ?? ymd(undoAt, boundaryHour),
              originalEventId: reviewEventId,
              practiceOnly: true,
            });
          }
          return;
        }
        /*
         * 撤销的「合并信号」：撤销 = 把词恢复到评分前的 srs，
         * 但同步合并按 lastReview 晚者胜（见 sync/merge.ts pickSrs）——
         * 若原样恢复旧 lastReview，云端已推送的新状态会在下轮合并里把撤销倒灌掉。
         * 因此：恢复到已有 srs 时把 lastReview 提升到撤销时刻（调度状态不变，仅合并语义更新）；
         * 恢复到未学态（无 srs）时 bump updatedAt —— 合并引擎把它识别为「显式重置」（localReset 条件）。
         */
        set((s) => ({
          books: patchBook(s.books, bookId, (b) => {
            const daily = { ...(b.study?.daily ?? {}) };
            // 与 applyReview 同源的日键：跨午夜撤销不会记错日期
            const key = dayKey ?? ymd(undoAt, boundaryHour);
            if (daily[key]) {
              const log = { ...daily[key] };
              log.reviewed = Math.max(0, log.reviewed - 1);
              log.ms = Math.max(0, log.ms - Math.max(0, elapsedMs));
              const field = rating === 1 ? "again" : rating === 2 ? "hard" : rating === 3 ? "good" : "easy";
              log[field] = Math.max(0, log[field] - 1);
              if (isNewSrs(before)) log.added = Math.max(0, log.added - 1);
              daily[key] = log;
            }
            return {
              ...b,
              entries: b.entries.map((e) => {
                if (e.id !== entryId) return e;
                if (before) {
                  return {
                    ...e,
                    srs: { ...before, lastReview: Math.max(before.lastReview ?? 0, undoAt) },
                    status: deriveStatusFromSrs(before),
                  };
                }
                const { srs: _drop, ...rest } = e;
                void _drop;
                return { ...rest, status: "new" as const, updatedAt: undoAt };
              }),
            };
          }),
        }));
        flushSoon();
        if (reviewEventId) {
          void writeReviewLog({
            id: uid(),
            kind: "undo",
            at: undoAt,
            bookId,
            entryId,
            rating,
            elapsedMs: Math.max(0, elapsedMs),
            dayKey: dayKey ?? ymd(undoAt, boundaryHour),
            originalEventId: reviewEventId,
          });
        }
        } finally {
          endHist?.();
        }
      },

      setEntrySuspension: (bookId, entryId, days, nowMs) => {
        const now = nowMs ?? Date.now();
        set((s) => ({
          books: patchBook(s.books, bookId, (b) => ({
            ...b,
            entries: b.entries.map((e) => {
              if (e.id !== entryId) return e;
              const next = { ...e, updatedAt: now };
              if (days === null) delete next.suspension;
              else next.suspension = suspensionForDays(days, now);
              return next;
            }),
          })),
        }));
        flushSoon();
        requestSyncSoon(5000);
      },

      resetEntrySrs: (bookId, entryId) => {
        const endHist = historyOf(api)?.suppress();
        try {
        set((s) => ({
          books: patchBook(s.books, bookId, (b) => ({
            ...b,
            entries: b.entries.map((e) => {
              if (e.id !== entryId) return e;
              const next = { ...e };
              delete next.srs;
              delete next.suspension;
              return { ...next, status: "new" as const };
            }),
          })),
        }));
        } finally {
          endHist?.();
        }
      },

      resetBookStudyProgress: (bookId) => {
        const endHist = historyOf(api)?.suppress();
        try {
          const now = Date.now();
          set((s) => ({
            books: patchBook(s.books, bookId, (b) => ({
              ...b,
              entries: b.entries.map((e) => {
                const next = { ...e, status: "new" as const, updatedAt: now };
                delete next.srs;
                delete next.suspension;
                return next;
              }),
            })),
          }));
          requestSyncSoon(10_000);
        } finally {
          endHist?.();
        }
      },

      updateExportSettings: (bookId, patch) =>
        set((s) => ({
          books: patchBook(s.books, bookId, (b) => ({
            ...b,
            exportSettings: mergeExportSettings(b.exportSettings, patch),
          })),
        })),

      resetExportSettings: (bookId) =>
        set((s) => ({
          books: patchBook(s.books, bookId, (b) => ({
            ...b,
            exportSettings: createEmptyBook(b.name).exportSettings,
          })),
        })),

      saveExportPreset: (name, settings) => {
        const id = uid();
        const now = Date.now();
        set((s) => ({
          exportPresets: [
            ...s.exportPresets,
            { id, name: name.trim() || "未命名预设", settings: sanitizePresetSettings(settings), createdAt: now, updatedAt: now },
          ],
        }));
        requestSyncSoon(10_000); // 预设变更并入同步节奏（10s 防抖，连续调整只推一轮）
        return id;
      },

      updateExportPreset: (id, patch) => {
        set((s) => ({
          exportPresets: s.exportPresets.map((p) =>
            p.id === id
              ? {
                  ...p,
                  ...(patch.name !== undefined ? { name: patch.name.trim() || p.name } : {}),
                  ...(patch.settings ? { settings: sanitizePresetSettings(patch.settings) } : {}),
                  updatedAt: Date.now(),
                }
              : p,
          ),
        }));
        requestSyncSoon(10_000);
      },

      removeExportPreset: (id) => {
        set((s) => ({ exportPresets: s.exportPresets.filter((p) => p.id !== id) }));
        void recordTombstones([{ kind: "exportPreset", id, deletedAt: Date.now() }]);
        requestSyncSoon(10_000); // 删除立即安排上云（配合墓碑传播）
      },

      restoreExportPreset: (preset) => {
        set((s) => ({
          exportPresets: s.exportPresets.some((p) => p.id === preset.id) ? s.exportPresets : [...s.exportPresets, preset],
        }));
        void clearTombstonesFor([{ kind: "exportPreset", id: preset.id }]);
        requestSyncSoon(10_000);
      },

      addLookupSource: (source) => {
        const id = uid();
        const split = splitSourceCredentials({ ...source, id });
        set((s) => ({ lookupSources: [...s.lookupSources, split.source] }));
        if (Object.keys(split.credentials).length) {
          void saveSourceCredentials(id, split.credentials).catch((error) => console.error("[wulonvocab] 凭据保存失败：", error));
        }
        return requestSyncNow(); // 数据源增删是离散设置改动：立即上云
      },

      updateLookupSource: (id, patch) => {
        const current = get().lookupSources.find((source) => source.id === id);
        if (!current) return null;
        const credentialKeys = ["apiKey", "headers"];
        const configKeys = Object.keys(patch.config ?? {});
        const credentialOnly = Boolean(configKeys.length) && configKeys.every((key) => credentialKeys.includes(key))
          && Object.keys(patch).every((key) => key === "config");
        const merged = {
          ...current,
          ...patch,
          config: patch.config ? { ...current.config, ...patch.config } : current.config,
        };
        const split = splitSourceCredentials(merged);
        if (configKeys.some((key) => credentialKeys.includes(key))) {
          void saveSourceCredentials(id, split.credentials).catch((error) => console.error("[wulonvocab] 凭据保存失败：", error));
        }
        set((s) => ({
          lookupSources: s.lookupSources.map((src) => (src.id === id ? split.source : stripSourceCredentials(src))),
        }));
        // 凭据编辑不触发同步；其余表单文本 30s 防抖，开关等离散改动立即同步。
        if (credentialOnly) return null;
        if (Object.keys(patch).some((key) => key !== "config")) return requestSyncNow();
        requestSyncSoon();
        return null;
      },

      removeLookupSource: (id) => {
        set((s) => ({ lookupSources: s.lookupSources.filter((src) => src.id !== id) }));
        void deleteSourceCredentials(id).catch((error) => console.error("[wulonvocab] 凭据清理失败：", error));
        void recordTombstones([{ kind: "lookupSource", id, deletedAt: Date.now() }]);
        return requestSyncNow(); // 删除立即上云（配合墓碑传播）
      },

      /** 跨端同步：把合并结果落库（lastBookId 与设备本地外观保持本机值；其余字段整体替换） */
      applySyncState: async (next) => {
        const endHist = historyOf(api)?.suppress(); // 远端合并不进入本地撤销栈
        try {
          const migrated = migrateQuizLibraries(next.books, next.quizLibraries ?? []);
          set((s) => ({
            books: migrated.books,
            quizLibraries: migrated.quizLibraries,
            settings: normalizeAppSettings({
              ...next.settings,
              ...pickLocalSettings(s.settings),
              lastBookId: s.settings.lastBookId,
            }),
            lookupSources: stripLookupSourceCredentials(next.lookupSources),
            dictionaries: next.dictionaries,
            exportPresets: next.exportPresets ?? [],
          }));
          if (next.reviewEvents) await replaceReviewLog(next.reviewEvents);
        } finally {
          endHist?.();
        }
      },

      ensureLookupSources: () =>
        set((s) => {
          const existing = new Set(s.lookupSources.map((src) => src.id));
          const missing = DEFAULT_LOOKUP_SOURCES.filter((src) => !existing.has(src.id));
          if (!missing.length) return s;
          return { lookupSources: [...s.lookupSources, ...missing.map((src) => ({ ...src, config: { ...src.config } }))] };
        }),

      addDictionary: (meta) => set((s) => ({ dictionaries: [meta, ...s.dictionaries.filter((d) => d.id !== meta.id)] })),

      removeDictionary: (id) => set((s) => ({ dictionaries: s.dictionaries.filter((d) => d.id !== id) })),

      setSettings: (patch) => {
        const apply = (s: AppStore) => ({
          settings: normalizeAppSettings({ ...s.settings, ...patch }),
        });
        if (!hasSyncedSettingChange(patch)) {
          // 设备本地字段（明暗 / 强调色 / 最近词库）：不 bump、不推送、不参与冲突
          set((s) => apply(s));
          return null;
        }
        set((s) => ({ settings: { ...apply(s).settings, updatedAt: Date.now() } }));
        return requestSyncNow(); // 设置变更立即上云；返回确认 Promise 供控件加载态
      },

      connectGitHubIdentity: (identity) => {
        const normalized = normalizeGitHubIdentity(identity);
        if (!normalized) return;
        set((s) => ({ settings: { ...s.settings, githubIdentity: normalized, updatedAt: Date.now() } }));
        requestSyncSoon(3000);
      },

      updateGitHubDisplayName: (displayName) => {
        set((s) => {
          if (!s.settings.githubIdentity) return s;
          return {
            settings: {
              ...s.settings,
              githubIdentity: updateGitHubIdentityDisplayName(s.settings.githubIdentity, displayName),
              updatedAt: Date.now(),
            },
          };
        });
        requestSyncSoon(3000);
      },

      disconnectGitHubIdentity: () => {
        set((s) => {
          const { githubIdentity: _removed, ...rest } = s.settings;
          void _removed;
          return { settings: { ...rest, updatedAt: Date.now() } };
        });
        requestSyncSoon(3000);
      },

      exportBackupJson: () => {
        const { books, quizLibraries, settings, lookupSources, dictionaries, exportPresets } = get();
        return JSON.stringify({
          format: BACKUP_FORMAT,
          version: BACKUP_VERSION,
          exportedAt: new Date().toISOString(),
          books,
          settings: normalizeAppSettings(settings),
          lookupSources: stripLookupSourceCredentials(lookupSources),
          dictionaries,
          exportPresets,
          quizLibraries,
        });
      },

      importBackupJson: async (json) => {
        // 整库恢复：不进入撤销栈（先清历史，恢复后从新状态起记）
        const endHist = historyOf(api)?.suppress();
        historyOf(api)?.clear();
        try {
          const { data, warnings } = parseBackupCore(json);
          set({
            books: data.books,
            quizLibraries: data.quizLibraries,
            settings: normalizeAppSettings({ ...DEFAULT_SETTINGS, ...data.settings }),
            lookupSources: data.lookupSources,
            dictionaries: data.dictionaries,
            exportPresets: data.exportPresets,
          });
          const persisted = await flushSoon();
          if (!persisted) return { ok: false, error: "主账户数据写入 IndexedDB 失败，请检查浏览器存储空间后重试" };
          return { ok: true, books: data.books.length, ...(warnings.length ? { warnings } : {}) };
        } catch (error) {
          return { ok: false, error: (error as Error).message };
        } finally {
          endHist?.();
        }
      },

      undoHistory: () => historyOf(api)?.undo(),
      redoHistory: () => historyOf(api)?.redo(),
    }),
    {
      keys: ["books", "quizLibraries", "lookupSources", "dictionaries", "exportPresets"],
      limit: 40,
      coalesceMs: 500,
      onRestore: (restored, replaced) => {
        void alignTombstones(restored, replaced).finally(() => requestSyncSoon(10_000));
      },
    },
  ) as never,
    {
      name: "wulonvocab-v1",
      version: 1,
      storage: createJSONStorage(() => idbStorage),
      skipHydration: true,
      partialize: (s) => ({
        books: s.books,
        settings: s.settings,
        lookupSources: stripLookupSourceCredentials(s.lookupSources),
        dictionaries: s.dictionaries,
        exportPresets: s.exportPresets,
        quizLibraries: s.quizLibraries,
      }),
    },
  ),
);

/* 选择器 */
export function useActiveBook(id: string | null | undefined): Wordbook | undefined {
  return useAppStore((s) => (id ? s.books.find((b) => b.id === id) : undefined));
}

export function findBook(books: Wordbook[], id: string | null | undefined): Wordbook | undefined {
  return id ? books.find((b) => b.id === id) : undefined;
}

/* ============================================================
   多标签页同步：A 标签页写入成功后广播；空闲标签页防抖 rehydrate
   （本地有未落盘改动时不覆盖，避免互相打架）
   ============================================================ */

let tabChannel: BroadcastChannel | null = null;
if (typeof window !== "undefined" && "BroadcastChannel" in window) {
  tabChannel = new BroadcastChannel("wulonvocab-tabs");
  let rehydrateTimer: ReturnType<typeof setTimeout> | null = null;
  tabChannel.onmessage = (ev: MessageEvent) => {
    if ((ev.data as { type?: string } | null)?.type !== "state-updated") return;
    if (pending.size > 0) return;
    if (rehydrateTimer) clearTimeout(rehydrateTimer);
    rehydrateTimer = setTimeout(() => {
      rehydrateTimer = null;
      void useAppStore.persist.rehydrate();
    }, 500);
  };
}
