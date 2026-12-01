import { clear, createStore, del, get, keys, set } from "idb-keyval";
import type { StoredAgentChat } from "./ai/agentStore";
import type { LocalDictData } from "./lookup/localdict";
import { dropDictionaryCache, saveLocalDictionary } from "./lookup/localdict";
import { loadSyncMeta, saveSyncMeta } from "./sync/meta";
import type { SyncGistConfig, SyncGistFallback, SyncMeta, SyncTombstone } from "./sync/types";
import { normalizeViewPrefs, type BookViewState } from "./viewPrefs";
import type { AiQuizCandidateRecord, AiQuizTask, AiQuizUsage } from "./study/aiQuizTypes";
import type { QuizReport } from "./study/quizReports";
import { normalizeReviewEvent, type ReviewLogEvent } from "./study/reviewLog";

const reviewStore = createStore("wulonvocab-review-log-v1", "kv");
const viewStore = createStore("wulonvocab-view-prefs", "kv");
const agentStore = createStore("wulonvocab-agent-v1", "kv");
const reportStore = createStore("wulonvocab-quiz-reports-v1", "kv");
const aiStore = createStore("wulonvocab-ai-quiz-v1", "kv");
const dictStore = createStore("wulonvocab-dicts", "dicts");
const syncStore = createStore("wulonvocab-sync-v1", "kv");
const lookupCacheStore = createStore("wulonvocab-lookup-cache", "kv");
const clozeCacheStore = createStore("wulonvocab-cloze-cache-v1", "kv");
const quizCacheStore = createStore("wulonvocab-quiz-cache-v1", "kv");
const publicQuizCacheStore = createStore("wulonvocab-public-quiz-cache-v1", "kv");

export interface LocalBackupData {
  reviewEvents: ReviewLogEvent[];
  viewPrefs: Record<string, BookViewState>;
  agentChats: Record<string, StoredAgentChat>;
  quizReports: QuizReport[];
  aiCandidates: AiQuizCandidateRecord[];
  aiTasks: AiQuizTask[];
  aiUsage: AiQuizUsage[];
  aiBudget: { hourlyLimit?: number; cooldownUntil?: number };
}

export interface SyncBackupData {
  tombstones: SyncTombstone[];
  gist: SyncGistConfig | null;
  gistFallback: SyncGistFallback | null;
  /** 仅保留用于审计，恢复时重建本机 base，避免把旧设备基线带到新设备。 */
  base: SyncMeta["base"];
  baseGistId: string | null;
  lastSyncAt: number | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

async function readRecords<T>(store: ReturnType<typeof createStore>, prefix: string): Promise<T[]> {
  const allKeys = await keys(store);
  const selected = allKeys.filter((key): key is string => typeof key === "string" && key.startsWith(prefix));
  const values = await Promise.all(selected.map((key) => get<T>(key, store)));
  return values.filter((value) => value != null) as T[];
}

async function replaceRecords<T>(store: ReturnType<typeof createStore>, prefix: string, records: T[], keyOf: (record: T) => string, valueOf: (record: T) => unknown = (record) => record): Promise<void> {
  const allKeys = await keys(store);
  const keep = new Set(records.map((record) => `${prefix}${keyOf(record)}`));
  await Promise.all(allKeys
    .filter((key): key is string => typeof key === "string" && key.startsWith(prefix) && !keep.has(key))
    .map((key) => del(key, store)));
  await Promise.all(records.map((record) => set(`${prefix}${keyOf(record)}`, valueOf(record), store)));
}

function withoutToken(config: SyncGistConfig | null | undefined): SyncGistConfig | null {
  return config ? { ...config, token: "" } : null;
}

function withoutFallbackToken(fallback: SyncGistFallback | null | undefined): SyncGistFallback | null {
  return fallback ? { ...fallback, config: withoutToken(fallback.config) as SyncGistConfig } : null;
}

export async function collectLocalBackup(): Promise<{ local: LocalBackupData; sync: SyncBackupData; dictionaries: LocalDictData[] }> {
  const rawReviewEvents = await readRecords<ReviewLogEvent>(reviewStore, "review:");
  if (rawReviewEvents.some((event) => normalizeReviewEvent(event) === null)) throw new Error("复习日志包含损坏记录，已停止导出以避免不完整备份");
  const reviewEvents = [...rawReviewEvents].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
  const viewPrefs: Record<string, BookViewState> = {};
  for (const key of await keys(viewStore)) {
    if (typeof key !== "string") continue;
    const value = await get<BookViewState>(key, viewStore);
    if (value) viewPrefs[key] = { prefs: normalizeViewPrefs(value.prefs), savedViews: [] };
  }
  const agentChats: Record<string, StoredAgentChat> = {};
  for (const key of await keys(agentStore)) {
    if (typeof key !== "string" || !key.startsWith("chat:")) continue;
    const value = await get<StoredAgentChat>(key, agentStore);
    if (value) agentChats[key.slice(5)] = value;
  }
  const [quizReports, aiCandidates, aiTasks, aiUsage, budget, cooldownUntil] = await Promise.all([
    readRecords<QuizReport>(reportStore, ""),
    readRecords<AiQuizCandidateRecord>(aiStore, "candidate:"),
    readRecords<AiQuizTask>(aiStore, "task:"),
    readRecords<AiQuizUsage>(aiStore, "usage:"),
    get<{ hourlyLimit?: number }>("settings:budget", aiStore),
    get<number>("settings:cooldown", aiStore),
  ]);
  const dictionaryIds = await keys(dictStore);
  const dictionaries = (await Promise.all(dictionaryIds.map((id) => get<LocalDictData>(id, dictStore))))
    .filter((value): value is LocalDictData => Boolean(value));
  if (dictionaries.some((dictionary) => !isRecord(dictionary.meta) || typeof dictionary.meta.id !== "string" || !Array.isArray(dictionary.rows))) {
    throw new Error("本地词典包含损坏记录，已停止导出以避免不完整备份");
  }
  const meta = await loadSyncMeta();
  return {
    local: {
      reviewEvents,
      viewPrefs,
      agentChats,
      quizReports,
      aiCandidates,
      aiTasks,
      aiUsage,
      aiBudget: { ...(budget?.hourlyLimit !== undefined ? { hourlyLimit: budget.hourlyLimit } : {}), ...(cooldownUntil !== undefined ? { cooldownUntil } : {}) },
    },
    sync: {
      tombstones: meta.tombstones,
      gist: withoutToken(meta.gist),
      gistFallback: withoutFallbackToken(meta.gistFallback),
      base: meta.base,
      baseGistId: meta.baseGistId ?? null,
      lastSyncAt: meta.lastSyncAt,
    },
    dictionaries,
  };
}

function validateLocalBackup(value: unknown): LocalBackupData {
  if (!isRecord(value)) throw new Error("本机数据清单损坏");
  const arrays = ["reviewEvents", "quizReports", "aiCandidates", "aiTasks", "aiUsage"] as const;
  for (const key of arrays) if (!Array.isArray(value[key])) throw new Error(`本机数据清单缺少 ${key}`);
  if (!isRecord(value.viewPrefs) || !isRecord(value.agentChats) || !isRecord(value.aiBudget)) throw new Error("本机数据清单结构异常");
  if (Object.values(value.viewPrefs).some((state) => !isRecord(state) || !isRecord(state.prefs))) throw new Error("视图偏好包含损坏记录");
  if (Object.values(value.agentChats).some((chat) => !isRecord(chat) || !Array.isArray(chat.items) || !Array.isArray(chat.messages))) throw new Error("AI 会话包含损坏记录");
  if ((value.quizReports as unknown[]).some((report) => !isRecord(report) || typeof report.questionKey !== "string")) throw new Error("题目纠错报告包含损坏记录");
  if ((value.aiCandidates as unknown[]).some((candidate) => !isRecord(candidate) || typeof candidate.key !== "string")) throw new Error("AI 候选包含损坏记录");
  if ((value.aiTasks as unknown[]).some((task) => !isRecord(task) || typeof task.id !== "string")) throw new Error("AI 任务包含损坏记录");
  if ((value.aiUsage as unknown[]).some((usage) => !isRecord(usage) || typeof usage.id !== "string")) throw new Error("AI 用量包含损坏记录");
  const reviewEvents = (value.reviewEvents as unknown[]).map(normalizeReviewEvent).filter((event): event is ReviewLogEvent => event !== null);
  if (reviewEvents.length !== (value.reviewEvents as unknown[]).length) throw new Error("复习日志包含损坏记录");
  return {
    reviewEvents,
    viewPrefs: value.viewPrefs as Record<string, BookViewState>,
    agentChats: value.agentChats as Record<string, StoredAgentChat>,
    quizReports: value.quizReports as QuizReport[],
    aiCandidates: value.aiCandidates as AiQuizCandidateRecord[],
    aiTasks: value.aiTasks as AiQuizTask[],
    aiUsage: value.aiUsage as AiQuizUsage[],
    aiBudget: value.aiBudget as LocalBackupData["aiBudget"],
  };
}

function validateSyncBackup(value: unknown): SyncBackupData {
  if (!isRecord(value) || !Array.isArray(value.tombstones)) throw new Error("同步数据清单损坏");
  return {
    tombstones: value.tombstones as SyncTombstone[],
    gist: withoutToken(value.gist as SyncGistConfig | null),
    gistFallback: withoutFallbackToken(value.gistFallback as SyncGistFallback | null),
    base: (value.base ?? null) as SyncMeta["base"],
    baseGistId: typeof value.baseGistId === "string" ? value.baseGistId : null,
    lastSyncAt: typeof value.lastSyncAt === "number" ? value.lastSyncAt : null,
  };
}

/** 完整恢复是替换语义：先验证全部输入，再替换本机数据，最后由调用方提交主账户文档。 */
export async function restoreLocalBackup(localValue: unknown, syncValue: unknown, dictionaries: LocalDictData[]): Promise<void> {
  const local = validateLocalBackup(localValue);
  const sync = validateSyncBackup(syncValue);
  for (const dictionary of dictionaries) {
    if (!isRecord(dictionary) || !isRecord(dictionary.meta) || typeof dictionary.meta.id !== "string" || !Array.isArray(dictionary.rows)) {
      throw new Error("本地词典文件损坏");
    }
  }
  await replaceRecords(reviewStore, "review:", local.reviewEvents, (event) => event.id);
  await replaceRecords(viewStore, "", Object.entries(local.viewPrefs).map(([bookId, state]) => ({ bookId, state })), (item) => item.bookId, (item) => item.state);
  await replaceRecords(agentStore, "chat:", Object.entries(local.agentChats).map(([bookId, chat]) => ({ bookId, chat })), (item) => item.bookId, (item) => item.chat);
  await replaceRecords(reportStore, "", local.quizReports, (report) => report.questionKey);
  await replaceRecords(aiStore, "candidate:", local.aiCandidates, (candidate) => candidate.key);
  await replaceRecords(aiStore, "task:", local.aiTasks, (task) => task.id);
  await replaceRecords(aiStore, "usage:", local.aiUsage, (usage) => usage.id);
  await Promise.all([
    local.aiBudget.hourlyLimit !== undefined ? set("settings:budget", { hourlyLimit: local.aiBudget.hourlyLimit }, aiStore) : del("settings:budget", aiStore),
    local.aiBudget.cooldownUntil !== undefined ? set("settings:cooldown", local.aiBudget.cooldownUntil, aiStore) : del("settings:cooldown", aiStore),
  ]);
  for (const id of await keys(dictStore)) await del(id, dictStore);
  for (const dictionary of dictionaries) {
    await saveLocalDictionary(dictionary.meta, dictionary.rows);
    dropDictionaryCache(dictionary.meta.id);
  }
  await saveSyncMeta({
    tombstones: sync.tombstones,
    gist: sync.gist,
    gistFallback: sync.gistFallback,
    base: null,
    baseGistId: null,
    lastSyncAt: null,
  }, { strict: true });
}

/** 清空所有本机业务数据。主库、凭据与 GitHub 授权由调用方按各自边界处理。 */
export async function clearLocalBackupStores(): Promise<void> {
  await Promise.all([
    clear(reviewStore), clear(viewStore), clear(agentStore), clear(reportStore), clear(aiStore),
    clear(dictStore), clear(syncStore), clear(lookupCacheStore), clear(clozeCacheStore),
    clear(quizCacheStore), clear(publicQuizCacheStore),
  ]);
}
