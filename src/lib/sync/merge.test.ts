import { describe, expect, it } from "vitest";
import type { Entry, ExportPreset, QuizLibrary, Wordbook } from "../types";
import { createEmptyBook, defaultExportSettings } from "../presets";
import type { ReviewLogEvent } from "../study/reviewLog";
import { DEFAULT_VIEW_PREFS, type SavedView } from "../viewPrefs";
import { stableJson } from "./pack";
import { computeBaseHashes, mergeSync } from "./merge";
import type { MergeInput, SyncPayloadV1, SyncState, SyncTombstone } from "./types";
import { SAMPLE_QUIZ_QUESTIONS } from "../study/sampleQuizBank";

/* ---------------- fixtures ---------------- */

function mkBook(id: string, updatedAt: number, entries: Entry[] = []): Wordbook {
  const base = createEmptyBook(`书-${id}`);
  return { ...base, id, updatedAt, createdAt: 0, entries };
}

function mkEntry(id: string, updatedAt: number, patch: Partial<Entry> = {}): Entry {
  return {
    id,
    headword: `w-${id}`,
    tags: [],
    status: "new",
    starred: false,
    createdAt: updatedAt,
    updatedAt,
    values: {
      senses: [
        {
          id: `s-${id}`,
          pos: "n.",
          translation: `释义-${id}`,
          definition: "",
          examples: [],
          usage: "",
          patterns: [],
          synonyms: [],
          antonyms: [],
          collocations: [],
          notes: "",
        },
      ],
    },
    ...patch,
  };
}

function mkPayload(deviceId: string, books: Wordbook[]): SyncPayloadV1 {
  return {
    mode: "snapshot",
    since: null,
    deviceId,
    books: books.map((b) => {
      const { entries, ...rest } = b;
      return { book: rest, entries };
    }),
    tombstones: [],
    stats: { books: books.length, entries: books.reduce((n, b) => n + b.entries.length, 0) },
  };
}

function mkState(books: Wordbook[], quizLibraries: QuizLibrary[] = []): SyncState {
  return {
    books,
    quizLibraries,
    settings: { theme: "light", accent: "blue", uiScale: 1, sidebarCollapsed: false, lastBookId: "local-book" },
    lookupSources: [],
    dictionaries: [],
    exportPresets: [],
  };
}

function mkInput(
  local: SyncState,
  remoteBooks: Wordbook[],
  opts: Partial<MergeInput["meta"]> = {},
): MergeInput {
  return {
    local,
    remote: mkPayload("devB", remoteBooks),
    meta: {
      base: null,
      lastSyncAt: null,
      localDeviceId: "devA",
      remoteDeviceId: "devB",
      tombstones: [],
      ...opts,
    },
  };
}

const tomb = (t: Partial<SyncTombstone> & { kind: SyncTombstone["kind"]; id: string }): SyncTombstone => ({
  deletedAt: 0,
  deviceId: "devA",
  ...t,
});

/* ---------------- tests ---------------- */

describe("mergeSync · 存在性与墓碑", () => {
  it("不相交两本书 → 并集", () => {
    const r = mergeSync(mkInput(mkState([mkBook("b1", 10)]), [mkBook("b2", 20)]));
    expect(r.state.books.map((b) => b.id)).toEqual(["b1", "b2"]);
    expect(r.applied.booksAdded).toBe(1);
  });

  it("同书各加不同词条 → 并集（本地顺序保留、远端新增按 createdAt 降序追加）", () => {
    const local = mkState([mkBook("b1", 100, [mkEntry("e1", 10), mkEntry("e3", 30)])]);
    const remote = [mkBook("b1", 100, [mkEntry("e2", 20), mkEntry("e4", 40)])];
    const r1 = mergeSync(mkInput(local, remote));
    const ids = r1.state.books[0].entries.map((e) => e.id);
    expect(ids).toEqual(["e1", "e3", "e4", "e2"]);
  });

  it("书墓碑晚于存活 → 删除胜（含级联词条计数）", () => {
    const remote = mkBook("b1", 50, [mkEntry("e1", 50), mkEntry("e2", 50)]);
    const r = mergeSync(
      mkInput(mkState([]), [remote], { tombstones: [tomb({ kind: "book", id: "b1", deletedAt: 60 })] }),
    );
    expect(r.state.books).toHaveLength(0);
    expect(r.applied.booksDeleted).toBe(1);
    expect(r.applied.entriesDeleted).toBe(2);
  });

  it("编辑晚于墓碑 → 存活（时间线语义）", () => {
    const remote = mkBook("b1", 80, [mkEntry("e1", 80)]);
    const r = mergeSync(
      mkInput(mkState([]), [remote], { tombstones: [tomb({ kind: "book", id: "b1", deletedAt: 60 })] }),
    );
    expect(r.state.books).toHaveLength(1);
  });

  it("条目墓碑屏蔽远端条目，且二次合并幂等", () => {
    const local = mkState([mkBook("b1", 100)]);
    const remote = mkBook("b1", 100, [mkEntry("e1", 90)]);
    const t = [tomb({ kind: "entry", id: "e1", bookId: "b1", deletedAt: 95 })];
    const r1 = mergeSync(mkInput(local, [remote], { tombstones: t }));
    expect(r1.state.books[0].entries).toHaveLength(0);
    const second = mergeSync({
      ...mkInput(mkState(r1.state.books), [remote], { tombstones: r1.nextTombstones }),
    });
    expect(second.state.books[0].entries).toHaveLength(0);
    expect(second.applied.entriesDeleted).toBe(1);
  });
});

describe("mergeSync · 个人题库", () => {
  it("双端各加个人题 → 并集；同 ID 取较新版本", () => {
    const a = { ...SAMPLE_QUIZ_QUESTIONS[0], id: "q-a", updatedAt: 10 };
    const b = { ...SAMPLE_QUIZ_QUESTIONS[1], id: "q-b", updatedAt: 20 };
    const newerA = { ...a, updatedAt: 30 };
    const local = mkState([{ ...mkBook("b1", 100), personalQuizBank: [a] }]);
    const remote = [{ ...mkBook("b1", 100), personalQuizBank: [newerA, b] }];
    const result = mergeSync(mkInput(local, remote));
    expect(result.state.quizLibraries?.[0].questions.map((question) => question.id)).toEqual(["q-a", "q-b"]);
    expect(result.state.quizLibraries?.[0].questions[0].updatedAt).toBe(30);
    expect(result.state.books[0].personalQuizBank).toBeUndefined();
  });

  it("个人题墓碑阻止旧端恢复，较晚重建可存活", () => {
    const question = { ...SAMPLE_QUIZ_QUESTIONS[0], id: "q-deleted", updatedAt: 50 };
    const local = mkState([mkBook("b1", 100)]);
    const remote = [{ ...mkBook("b1", 100), personalQuizBank: [question] }];
    const deleted = mergeSync(mkInput(local, remote, { tombstones: [tomb({ kind: "personalQuiz", id: question.id, bookId: "b1", deletedAt: 60 })] }));
    expect(deleted.state.quizLibraries).toEqual([]);
    const recreated = mergeSync(mkInput(local, [{ ...remote[0], personalQuizBank: [{ ...question, updatedAt: 70 }] }], { tombstones: [tomb({ kind: "personalQuiz", id: question.id, bookId: "b1", deletedAt: 60 })] }));
    expect(recreated.state.quizLibraries?.[0].questions).toHaveLength(1);
  });
});

describe("mergeSync · 用户级题库", () => {
  const library = (id: string, updatedAt: number, questions = [{ ...SAMPLE_QUIZ_QUESTIONS[0], id: `${id}-q`, updatedAt }]): QuizLibrary => ({
    id, name: `题库-${id}`, questions, createdAt: 1, updatedAt,
  });

  it("远端新增题库无需词库即可并入，旧载荷缺省不删本地", () => {
    const local = mkState([], [library("local", 10)]);
    const input = mkInput(local, []);
    input.remote.quizLibraries = [library("remote", 20)];
    expect(mergeSync(input).state.quizLibraries?.map((item) => item.id)).toEqual(["remote", "local"]);
    expect(mergeSync(mkInput(local, [])).state.quizLibraries?.map((item) => item.id)).toEqual(["local"]);
  });

  it("同题库双端新增题保留并集，同 ID 取较新版本", () => {
    const a = { ...SAMPLE_QUIZ_QUESTIONS[0], id: "q-a", updatedAt: 10 };
    const b = { ...SAMPLE_QUIZ_QUESTIONS[1], id: "q-b", updatedAt: 20 };
    const local = mkState([], [library("lib", 20, [a])]);
    const input = mkInput(local, []);
    input.remote.quizLibraries = [library("lib", 30, [{ ...a, updatedAt: 30 }, b])];
    const result = mergeSync(input);
    expect(result.state.quizLibraries?.[0].questions.map((question) => question.id)).toEqual(["q-a", "q-b"]);
    expect(result.state.quizLibraries?.[0].questions[0].updatedAt).toBe(30);
  });

  it("公开状态不被旧私有版本回退，两端举报记录按 ID 合并", () => {
    const localQuestion = {
      ...SAMPLE_QUIZ_QUESTIONS[0], id: "q-shared", updatedAt: 100,
      contribution: { status: "stopped" as const, revision: 3 },
      reports: [{ id: "r-local", kind: "correction" as const, reason: "本机纠错", status: "ready" as const, questionRevision: 3, at: 100 }],
    };
    const remoteQuestion = {
      ...SAMPLE_QUIZ_QUESTIONS[0], id: "q-shared", updatedAt: 200,
      contribution: { status: "private" as const, revision: 4 },
      reports: [{ id: "r-remote", kind: "withdrawal" as const, reason: "远端撤回", status: "draft" as const, questionRevision: 4, at: 200 }],
    };
    const local = mkState([], [library("lib", 100, [localQuestion])]);
    const input = mkInput(local, []);
    input.remote.quizLibraries = [library("lib", 200, [remoteQuestion])];
    const merged = mergeSync(input).state.quizLibraries?.[0].questions[0];
    expect(merged?.contribution).toEqual({ status: "stopped", revision: 4 });
    expect(merged?.reports?.map((report) => report.id)).toEqual(["r-remote", "r-local"]);
  });

  it("题库墓碑删除题库并解除词库引用，较晚重建可恢复", () => {
    const linked = { ...mkBook("b1", 10), quizLibraryId: "lib" };
    const local = mkState([linked], [library("lib", 20)]);
    const input = mkInput(local, []);
    input.remote.quizLibraries = [library("lib", 20)];
    input.meta.tombstones = [tomb({ kind: "quizLibrary", id: "lib", deletedAt: 30 })];
    const deleted = mergeSync(input);
    expect(deleted.state.quizLibraries).toEqual([]);
    expect(deleted.state.books[0].quizLibraryId).toBeUndefined();
    input.meta.tombstones = [];
    input.remote.quizLibraries = [library("lib", 40)];
    expect(mergeSync(input).state.quizLibraries?.[0].id).toBe("lib");
  });

  it("题目墓碑按题库隔离，不误删另一题库的同 ID 题", () => {
    const question = { ...SAMPLE_QUIZ_QUESTIONS[0], id: "same-id", updatedAt: 20 };
    const local = mkState([], [library("a", 20, [question]), library("b", 20, [question])]);
    const input = mkInput(local, []);
    input.meta.tombstones = [tomb({ kind: "personalQuiz", id: "same-id", libraryId: "a", deletedAt: 30 })];
    const result = mergeSync(input);
    expect(result.state.quizLibraries?.find((item) => item.id === "a")?.questions).toEqual([]);
    expect(result.state.quizLibraries?.find((item) => item.id === "b")?.questions).toHaveLength(1);
  });
});

describe("mergeSync · LWW 与冲突", () => {
  it("同词条双改：晚者胜；平局 deviceId 大者胜（两端结果一致）", () => {
    const closer = (localDev: string, remoteDev: string, la: number, ra: number) => {
      const local = mkState([mkBook("b1", 100, [mkEntry("e1", la, { starred: true })])]);
      const remote = mkBook("b1", 100, [mkEntry("e1", ra, { starred: false })]);
      const r = mergeSync({
        ...mkInput(local, [remote]),
        meta: { ...mkInput(local, [remote]).meta, localDeviceId: localDev, remoteDeviceId: remoteDev },
      });
      return r.state.books[0].entries[0].starred;
    };
    expect(closer("devA", "devB", 200, 100)).toBe(true); // local 晚
    expect(closer("devA", "devB", 100, 200)).toBe(false); // remote 晚
    expect(closer("devA", "devB", 100, 100)).toBe(false); // 平局：devB 大 → remote 胜
    expect(closer("devB", "devA", 100, 100)).toBe(true); // 视角互换：local 即 devB，仍由 devB 胜
  });

  it("base 单边改 → 取改方，无冲突", () => {
    const lb = mkBook("b1", 100);
    const local = mkState([lb]);
    const base = computeBaseHashes(local);
    const remoteB = { ...lb, name: "远端改名", updatedAt: 150 };
    const r = mergeSync(mkInput(local, [remoteB], { base, lastSyncAt: 90 }));
    expect(r.state.books[0].name).toBe("远端改名");
    expect(r.conflicts).toHaveLength(0);
  });

  it("双改 → 冲突默认 remote，resolutions 可翻回 local", () => {
    const lb = mkBook("b1", 100);
    const local = mkState([lb]);
    const base = computeBaseHashes(local);
    const remoteB = { ...lb, name: "远端改名", updatedAt: 150 };
    const localB = { ...lb, name: "本地改名", updatedAt: 140 };
    const input = mkInput(mkState([localB]), [remoteB], { base, lastSyncAt: 90 });
    const r1 = mergeSync(input);
    const key = "book:b1:meta";
    expect(r1.conflicts.map((c) => c.entityKey)).toContain(key);
    expect(r1.state.books[0].name).toBe("远端改名");
    const r2 = mergeSync({ ...input, resolutions: { [key]: "local" } });
    expect(r2.state.books[0].name).toBe("本地改名");
    const flipped = r2.conflicts.find((c) => c.entityKey === key);
    expect(flipped?.chosen).toBe("local");
    expect(flipped?.canFlip).toBe(false); // 已人工裁决
  });

  it("冲突列表按 entityKey 排序且两组输入对称", () => {
    const lb = mkBook("b1", 100);
    const local = mkState([lb]);
    const base = computeBaseHashes(local);
    const remoteB = { ...lb, name: "远端改名", updatedAt: 150 };
    const localB = { ...lb, name: "本地改名", updatedAt: 140 };
    const r1 = mergeSync(mkInput(mkState([localB]), [remoteB], { base, lastSyncAt: 90 }));
    const r2 = mergeSync({
      local: mkState([localB]),
      remote: mkPayload("devA", [remoteB]),
      meta: { base, lastSyncAt: 90, localDeviceId: "devB", remoteDeviceId: "devA", tombstones: [] },
    });
    const keys1 = r1.conflicts.map((c) => c.entityKey);
    expect(keys1).toEqual([...keys1].sort());
    expect(r2.conflicts.map((c) => c.entityKey)).toEqual(keys1);
    expect(stableJson(r1.state)).toBe(stableJson(r2.state));
  });
});

describe("mergeSync · 顽固词搁置", () => {
  const until = 8 * 86_400_000;
  const suspension = { at: 100, until };

  it("单侧搁置：取改方且不产生冲突", () => {
    const baseBook = mkBook("b1", 100, [mkEntry("e1", 50)]);
    const base = computeBaseHashes(mkState([baseBook]));
    const local = mkState([{ ...baseBook, entries: [mkEntry("e1", 100, { suspension })] }]);
    const remote = [baseBook];
    const r = mergeSync(mkInput(local, remote, { base, lastSyncAt: 50 }));
    expect(r.state.books[0].entries[0].suspension).toEqual(suspension);
    expect(r.conflicts).toHaveLength(0);
  });

  it("单侧解除：删除 suspension，并保留较新的 SRS", () => {
    const baseBook = mkBook("b1", 100, [mkEntry("e1", 50, { suspension })]);
    const base = computeBaseHashes(mkState([baseBook]));
    const srs = { due: 900, lastReview: 80, stability: 5, difficulty: 6, elapsedDays: 1, scheduledDays: 10, reps: 4, lapses: 8, state: 2, learningSteps: 0 };
    const local = mkState([{ ...baseBook, entries: [mkEntry("e1", 100, { suspension: undefined, srs })] }]);
    const r = mergeSync(mkInput(local, [baseBook], { base, lastSyncAt: 50 }));
    expect(r.state.books[0].entries[0].suspension).toBeUndefined();
    expect(r.state.books[0].entries[0].srs?.lastReview).toBe(80);
    expect(r.conflicts).toHaveLength(0);
  });

  it("一端搁置、另一端改卡：材料哈希触发既有冲突流，可人工裁决", () => {
    const baseBook = mkBook("b1", 100, [mkEntry("e1", 50)]);
    const base = computeBaseHashes(mkState([baseBook]));
    const local = mkState([{ ...baseBook, entries: [mkEntry("e1", 120, { suspension })] }]);
    const remote = [{ ...baseBook, entries: [mkEntry("e1", 130, { values: { note: "远端改卡" } })] }];
    const input = mkInput(local, remote, { base, lastSyncAt: 50 });
    const r = mergeSync(input);
    expect(r.conflicts.map((c) => c.entityKey)).toContain("entry:b1:e1");
    expect(r.state.books[0].entries[0].suspension).toBeUndefined();
    const flipped = mergeSync({ ...input, resolutions: { "entry:b1:e1": "local" } });
    expect(flipped.state.books[0].entries[0].suspension).toEqual(suspension);
    expect(flipped.conflicts[0]?.chosen).toBe("local");
  });

  it("搁置后继续评分只合并 SRS，不覆盖条目主体", () => {
    const baseBook = mkBook("b1", 100, [mkEntry("e1", 100, { suspension })]);
    const srs = { due: 900, lastReview: 150, stability: 5, difficulty: 6, elapsedDays: 1, scheduledDays: 10, reps: 5, lapses: 8, state: 2, learningSteps: 0 };
    const local = mkState([{ ...baseBook, entries: [mkEntry("e1", 100, { suspension, srs })] }]);
    const remote = [baseBook];
    const r = mergeSync(mkInput(local, remote, { lastSyncAt: 100 }));
    expect(r.state.books[0].entries[0].suspension).toEqual(suspension);
    expect(r.state.books[0].entries[0].srs?.reps).toBe(5);
    expect(r.conflicts).toHaveLength(0);
  });
});

describe("mergeSync · SRS / 日志", () => {
  it("仅一端有复习记录 → 保留该端", () => {
    const srs = { due: 9, lastReview: 50, stability: 1, difficulty: 5, elapsedDays: 0, scheduledDays: 9, reps: 3, lapses: 0, state: 2, learningSteps: 0 };
    const local = mkState([mkBook("b1", 100, [mkEntry("e1", 100, { srs })])]);
    const remote = mkBook("b1", 100, [mkEntry("e1", 60)]);
    const r = mergeSync(mkInput(local, [remote], { lastSyncAt: 50 }));
    expect(r.state.books[0].entries[0].srs?.reps).toBe(3);
  });

  it("双端都有：lastReview 晚者胜，status 随之推导", () => {
    const mk = (last: number, reps: number, state = 2, days = 25) => ({
      due: last + 1000,
      lastReview: last,
      stability: 1,
      difficulty: 5,
      elapsedDays: 0,
      scheduledDays: days,
      reps,
      lapses: 0,
      state,
      learningSteps: 0,
    });
    const local = mkState([mkBook("b1", 100, [mkEntry("e1", 100, { srs: mk(90, 3) })])]);
    const remote = mkBook("b1", 100, [mkEntry("e1", 100, { srs: mk(95, 4) })]);
    const r = mergeSync(mkInput(local, [remote], { lastSyncAt: 90 }));
    expect(r.state.books[0].entries[0].srs?.reps).toBe(4);
    expect(r.state.books[0].entries[0].status).toBe("mastered"); // Review 且 ≥21 天
  });

  it("显式重置尊重：无 srs 且晚于对方 lastReview 的编辑不被复活", () => {
    const srs = { due: 9, lastReview: 50, stability: 1, difficulty: 5, elapsedDays: 0, scheduledDays: 9, reps: 3, lapses: 0, state: 2, learningSteps: 0 };
    const local = mkState([mkBook("b1", 100, [mkEntry("e1", 200, { srs: undefined })])]); // 本地重置且晚编辑
    const remote = mkBook("b1", 100, [mkEntry("e1", 80, { srs })]);
    const r = mergeSync(mkInput(local, [remote]));
    expect(r.state.books[0].entries[0].srs).toBeUndefined();
  });

  it("daily 按日逐计数器 max，且合并幂等", () => {
    const logA = { added: 1, reviewed: 3, again: 0, hard: 1, good: 2, easy: 0, ms: 600 };
    const logB = { added: 2, reviewed: 2, again: 1, hard: 0, good: 1, easy: 0, ms: 500 };
    const mkB = (daily: Record<string, typeof logA>) => {
      const b = mkBook("b1", 100);
      return { ...b, study: { config: (b as Wordbook).study?.config ?? null, daily } } as unknown as Wordbook;
    };
    const local = mkState([mkB({ "2026-01-01": logA })]);
    const remote = mkB({ "2026-01-01": logB, "2026-01-02": { ...logA, reviewed: 5 } });
    const r1 = mergeSync(mkInput(local, [remote]));
    const d = r1.state.books[0].study?.daily["2026-01-01"];
    expect(d).toMatchObject({ added: 2, reviewed: 3, again: 1, hard: 1, good: 2, ms: 600 });
    expect(r1.state.books[0].study?.daily["2026-01-02"]?.reviewed).toBe(5);
    const r2 = mergeSync(mkInput(mkState(r1.state.books), [remote]));
    expect(stableJson(r2.state.books[0].study?.daily)).toBe(stableJson(r1.state.books[0].study?.daily));
  });
});

describe("mergeSync · 设置与收敛", () => {
  it("GitHub 身份随设置同步，意外夹带的令牌字段被剥离", () => {
    const local = mkState([]);
    local.settings.githubIdentity = { githubId: "1", login: "local-user", displayName: "Local", connectedAt: 1 };
    const input = mkInput(local, [], { base: computeBaseHashes(local), lastSyncAt: 1 });
    input.remote.settings = {
      uiScale: 1,
      sidebarCollapsed: false,
      githubIdentity: { githubId: "2", login: "remote-user", displayName: "Remote", connectedAt: 2, accessToken: "secret-token" } as never,
    };
    const result = mergeSync(input);
    expect(result.state.settings.githubIdentity).toEqual({ githubId: "2", login: "remote-user", displayName: "Remote", connectedAt: 2 });
    expect(JSON.stringify(result.state.settings)).not.toContain("secret-token");
    expect(JSON.stringify(result.nextBase)).not.toContain("secret-token");
  });

  it("设置单边改取改方（同步域字段）；lastBookId 与明暗/强调色永远保持 local", () => {
    const local = mkState([]);
    const base = computeBaseHashes(local);
    const remoteBooks: Wordbook[] = [];
    const input = mkInput(local, remoteBooks, { base, lastSyncAt: 1 });
    // 远端（含旧包可能的 theme/accent）：只有同步域字段（uiScale）应当被采纳
    input.remote.settings = {
      theme: "dark",
      accent: "amber",
      uiScale: 1.2,
      sidebarCollapsed: false,
    } as (typeof input.remote)["settings"];
    const r = mergeSync(input);
    expect(r.state.settings.uiScale).toBe(1.2); // 同步域：取改方
    expect(r.state.settings.theme).toBe("light"); // 设备本地：明暗不外传
    expect(r.state.settings.accent).toBe("blue"); // 设备本地：强调色不外传
    expect(r.state.settings.lastBookId).toBe("local-book");
    expect(r.conflicts).toHaveLength(0);
  });

  it("仅外观不同的两端：设置指纹一致 → 不产生冲突、不必同步", () => {
    const local = mkState([]);
    const base = computeBaseHashes(local);
    const input = mkInput(local, [], { base, lastSyncAt: 1 });
    // 远端所有值都与本地一致，只有外观不同（且远端是旧包还会携带 theme/accent）
    input.remote.settings = { ...local.settings, theme: "dark", accent: "amber" } as (typeof input.remote)["settings"];
    const r = mergeSync(input);
    expect(r.conflicts).toHaveLength(0);
    expect(r.state.settings.theme).toBe("light");
    expect(r.state.settings.accent).toBe("blue");
  });

  it("无变化合并不产生 added/updated", () => {
    const b = mkBook("b1", 100, [mkEntry("e1", 50)]);
    const local = mkState([b]);
    const base = computeBaseHashes(local);
    const r = mergeSync(mkInput(local, [b], { base, lastSyncAt: 100 }));
    expect(r.applied).toEqual({ booksAdded: 0, booksUpdated: 0, booksDeleted: 0, entriesAdded: 0, entriesUpdated: 0, entriesDeleted: 0 });
  });

  it("三端收敛：A→B→C→A 后三方状态一致", () => {
    const baseA = mkState([mkBook("b1", 100, [mkEntry("e1", 10)])]);
    const baseHashes = computeBaseHashes(baseA);
    const B = mkState([mkBook("b1", 100, [mkEntry("e1", 10), mkEntry("e2", 20)])]);
    const C = mkState([mkBook("b1", 100, [mkEntry("e1", 10), mkEntry("e3", 30)])]);
    const rAB = mergeSync(mkInput(baseA, B.books, { base: baseHashes, lastSyncAt: 0 }));
    const rABC = mergeSync(mkInput(rAB.state, C.books, { base: rAB.nextBase, lastSyncAt: 0 }));
    // C 再向 A 同步一次：状态不再变化
    const rABCA = mergeSync({
      local: rABC.state,
      remote: mkPayload("devC", B.books),
      meta: { base: rABC.nextBase, lastSyncAt: 0, localDeviceId: "devA", remoteDeviceId: "devB", tombstones: [] },
    });
    expect(rABCA.state.books[0].entries.map((e) => e.id).sort()).toEqual(["e1", "e2", "e3"]);
    expect(rABCA.applied.entriesAdded).toBe(0);
  });
});

/* ---------------- 导出预设 ---------------- */

function mkPreset(id: string, name: string, updatedAt: number): ExportPreset {
  return { id, name, updatedAt, createdAt: 0, settings: defaultExportSettings("预设测试") };
}

describe("mergeSync · 导出预设（与数据源同规则）", () => {
  it("远端新增并入；远端缺省该字段（旧版本载荷）时不删本地", () => {
    const local = mkState([]);
    local.exportPresets = [mkPreset("p1", "我的版式", 1)];
    const base = computeBaseHashes(local);

    const input = mkInput(local, [], { base, lastSyncAt: 1 });
    input.remote.exportPresets = [mkPreset("p2", "打印店", 2)];
    const r = mergeSync(input);
    expect(r.state.exportPresets.map((p) => p.id).sort()).toEqual(["p1", "p2"]);

    const old = mkInput(local, [], { base: null, lastSyncAt: null });
    expect(old.remote.exportPresets).toBeUndefined();
    const r2 = mergeSync(old);
    expect(r2.state.exportPresets.map((p) => p.id)).toEqual(["p1"]);
  });

  it("单边改取改方；双改按三方指纹裁决（默认取远端，可翻转）", () => {
    const local = mkState([]);
    local.exportPresets = [mkPreset("p1", "本机名", 1)];
    const base = computeBaseHashes(local);
    const remote = [mkPreset("p1", "远端名", 5)];

    const single = mkInput(local, [], { base, lastSyncAt: 1 });
    single.remote.exportPresets = remote;
    const r1 = mergeSync(single);
    expect(r1.state.exportPresets[0].name).toBe("远端名");
    expect(r1.conflicts).toHaveLength(0);

    const both = mkInput(local, [], { base: null, lastSyncAt: 1 });
    both.remote.exportPresets = remote;
    const r2 = mergeSync(both);
    expect(r2.state.exportPresets[0].name).toBe("远端名");
    expect(r2.conflicts.some((c) => c.kind === "exportPreset")).toBe(true);

    const flipped = mkInput(local, [], { base: null, lastSyncAt: 1 });
    flipped.remote.exportPresets = remote;
    flipped.resolutions = { "exportPreset:p1": "local" };
    const r3 = mergeSync(flipped);
    expect(r3.state.exportPresets[0].name).toBe("本机名");
  });

  it("墓碑：远端墓碑删除本地同 id 预设；本地墓碑防对方复活", () => {
    const local = mkState([]);
    local.exportPresets = [mkPreset("p1", "旧的", 1)];

    const input = mkInput(local, [], { lastSyncAt: 1 });
    input.remote.tombstones = [tomb({ kind: "exportPreset", id: "p1", deletedAt: 10 })];
    input.remote.exportPresets = [mkPreset("p1", "旧的", 1)];
    const r = mergeSync(input);
    expect(r.state.exportPresets).toHaveLength(0);

    const localTomb = mkState([]);
    localTomb.exportPresets = [mkPreset("p1", "旧的", 1)];
    const input2 = mkInput(localTomb, [], { lastSyncAt: 1, tombstones: [tomb({ kind: "exportPreset", id: "p1", deletedAt: 10 })] });
    input2.remote.exportPresets = [mkPreset("p1", "旧的", 1)];
    const r2 = mergeSync(input2);
    expect(r2.state.exportPresets).toHaveLength(0);
  });
});

describe("mergeSync · 词库学习状态", () => {
  it("单侧暂停：取改方，无冲突", () => {
    const base = mkBook("b1", 100);
    const local = mkBook("b1", 200);
    local.studyState = "paused";
    const r = mergeSync(mkInput(mkState([local]), [base], { base: computeBaseHashes(mkState([base])), lastSyncAt: 100 }));
    expect(r.state.books[0].studyState).toBe("paused");
    expect(r.conflicts).toHaveLength(0);
  });

  it("单侧归档：随书主体传播", () => {
    const base = mkBook("b1", 100);
    const remote = mkBook("b1", 200);
    remote.studyState = "archived";
    const r = mergeSync(mkInput(mkState([base]), [remote], { base: computeBaseHashes(mkState([base])), lastSyncAt: 100 }));
    expect(r.state.books[0].studyState).toBe("archived");
    expect(r.conflicts).toHaveLength(0);
  });

  it("双改冲突：较新的书主体胜，并保留可翻转冲突", () => {
    const base = mkBook("b1", 100);
    const local = mkBook("b1", 200);
    local.studyState = "paused";
    const remote = mkBook("b1", 300);
    remote.studyState = "archived";
    const r = mergeSync(mkInput(mkState([local]), [remote], { base: computeBaseHashes(mkState([base])), lastSyncAt: 100 }));
    expect(r.state.books[0].studyState).toBe("archived");
    expect(r.conflicts.some((conflict) => conflict.kind === "bookMeta" && conflict.canFlip)).toBe(true);
  });
});

describe("mergeSync · 保存视图与复习事件", () => {
  const savedView = (id: string, name: string, updatedAt: number): SavedView => ({
    id, name, updatedAt, prefs: { ...DEFAULT_VIEW_PREFS, tag: name },
  });

  it("两端并发新增保存视图时保留双方结果", () => {
    const localBook = { ...mkBook("b1", 100), savedViews: [savedView("v1", "本机", 200)] };
    const remoteBook = { ...mkBook("b1", 100), savedViews: [savedView("v2", "远端", 300)] };
    const result = mergeSync(mkInput(mkState([localBook]), [remoteBook], { now: 400 }));
    expect(result.state.books[0].savedViews?.map((view) => view.id)).toEqual(["v1", "v2"]);
  });

  it("保存视图删除墓碑阻止旧端复活，较晚重建可解除墓碑", () => {
    const localBook = { ...mkBook("b1", 100), savedViews: [savedView("v1", "旧视图", 100)] };
    const remoteBook = { ...mkBook("b1", 100), savedViews: [savedView("v1", "旧视图", 100)] };
    const input = mkInput(mkState([localBook]), [remoteBook], { now: 400 });
    input.meta.tombstones = [tomb({ kind: "savedView", bookId: "b1", id: "v1", deletedAt: 300 })];
    expect(mergeSync(input).state.books[0].savedViews).toEqual([]);

    const rebuilt = { ...remoteBook, savedViews: [savedView("v1", "重建", 350)] };
    input.remote = mkPayload("devB", [rebuilt]);
    expect(mergeSync(input).state.books[0].savedViews?.map((view) => view.name)).toEqual(["重建"]);
  });

  it("两端意外夹带凭据时，合并结果与下一轮 base 都不含凭据", () => {
    const local = mkState([]);
    local.lookupSources = [{ id: "ai", kind: "ai", label: "AI", enabled: true, config: { apiKey: "local-secret", model: "flash" } }];
    const input = mkInput(local, [], { now: 400 });
    input.remote.lookupSources = [{ id: "ai", kind: "ai", label: "AI", enabled: true, config: { apiKey: "remote-secret", model: "flash" } }];
    const result = mergeSync(input);
    expect(result.state.lookupSources[0].config).toEqual({ model: "flash" });
    expect(JSON.stringify(result.nextBase)).not.toContain("secret");
    expect(result.conflicts).toHaveLength(0);
  });

  it("相同复习事件去重，撤销与清空标记跨端合并", () => {
    const review: ReviewLogEvent = {
      id: "r1", kind: "review", at: 100, bookId: "b1", entryId: "e1", interaction: "choice", questionKind: "word2def", rating: 2,
    };
    const local = mkState([]);
    local.reviewEvents = [review];
    const input = mkInput(local, [], { now: 400 });
    input.remote.reviewEvents = [
      review,
      { id: "u1", kind: "undo", at: 200, bookId: "b1", originalEventId: "r1" },
      { id: "c1", kind: "clear", at: 300, bookId: "*" },
    ];
    const result = mergeSync(input);
    expect(result.state.reviewEvents).toMatchObject([
      { id: "c1", kind: "clear", at: 300, bookId: "*" },
    ]);
    expect(result.state.reviewEvents).toHaveLength(1);
    expect(mergeSync(mkInput({ ...local, reviewEvents: result.state.reviewEvents }, [], { now: 400 })).state.reviewEvents)
      .toEqual(result.state.reviewEvents);
  });
});
