import { describe, expect, it } from "vitest";
import { parseBackupCore } from "./backupCore";
import { createEmptyBook, defaultExportSettings } from "./presets";
import { newSrs } from "./study/engine";

function book() {
  const value = createEmptyBook("备份测试");
  value.entries = [{
    id: "entry-1", headword: "retain", tags: ["keep"], status: "learning", starred: true,
    values: { note: "保留" }, createdAt: 10, updatedAt: 20,
    srs: { ...newSrs(20), due: 30, reps: 3, lapses: 1 },
  }];
  value.savedViews = [{ id: "view-1", name: "待复习", updatedAt: 25, prefs: {
    sort: "due", dir: "asc", group: "none", tagMode: "first", contextKey: "", status: "learning",
    leechFilter: "all", starOnly: true, tag: "", collapsed: [], showEmptyGroups: false,
    showPhonetic: false, showTranslation: true, showMeta: true, showReview: false,
  } }];
  return value;
}

function document(version = 2) {
  return {
    format: "wulonvocab-backup", version, exportedAt: "2026-11-27T00:00:00.000Z",
    books: [book()], settings: { theme: "dark", accent: "teal", choiceKeys: ["a", "b", "c", "d"] },
    lookupSources: [{ id: "ai", kind: "ai", label: "AI", enabled: true, config: { apiKey: "must-not-survive", headers: "secret", model: "test" } }],
    dictionaries: [{ id: "dict-1", name: "本地词典", source: "import", count: 1, importedAt: 5 }],
    exportPresets: [{ id: "preset-1", name: "预设", settings: defaultExportSettings(""), createdAt: 1, updatedAt: 2 }],
    quizLibraries: [{ id: "library-1", name: "个人题库", questions: [], createdAt: 1, updatedAt: 2 }],
  };
}

describe("主账户备份解析", () => {
  it("保留学习进度、保存视图、题库与设置，并剥离凭据", () => {
    const parsed = parseBackupCore(JSON.stringify(document()));
    expect(parsed.warnings).toContain("备份中的 API Key 与请求头已忽略，请在本机重新填写");
    expect(parsed.data.books[0].entries[0].srs).toMatchObject({ due: 30, reps: 3 });
    expect(parsed.data.books[0].savedViews?.[0].name).toBe("待复习");
    expect(parsed.data.quizLibraries[0].id).toBe("library-1");
    expect(parsed.data.settings).toMatchObject({ theme: "dark", choiceKeys: ["a", "b", "c", "d"] });
    expect(parsed.data.lookupSources[0].config).toEqual({ model: "test" });
  });

  it("跳过损坏词库与重复 ID，并给出可诊断警告", () => {
    const data = document();
    const original = data.books[0];
    data.books.push({ ...book(), id: "broken", entries: "bad" } as never, original);
    const parsed = parseBackupCore(JSON.stringify(data));
    expect(parsed.data.books).toHaveLength(1);
    expect(parsed.warnings[0]).toContain("已跳过 2 个");
  });

  it("v2 允许零词库账户，v1 保持旧校验", () => {
    const empty = { ...document(), books: [] };
    expect(parseBackupCore(JSON.stringify(empty)).data.books).toEqual([]);
    expect(() => parseBackupCore(JSON.stringify({ ...empty, version: 1 }))).toThrow("没有可用的词库");
  });

  it("迁移旧词库内个人题到用户级题库", () => {
    const data = document();
    const legacy = book();
    legacy.personalQuizBank = [{
      id: "question-1", libraryId: "legacy", word: "retain", kind: "word2def", options: [], answer: "to keep",
      createdAt: 1, updatedAt: 2,
    } as never];
    data.books = [legacy];
    data.quizLibraries = [];
    const parsed = parseBackupCore(JSON.stringify(data));
    expect(parsed.data.books[0].personalQuizBank).toBeUndefined();
    expect(parsed.data.quizLibraries).toHaveLength(1);
  });

  it("拒绝非备份 JSON 与不支持版本", () => {
    expect(() => parseBackupCore("{}")).toThrow("不是有效的");
    expect(() => parseBackupCore(JSON.stringify({ ...document(), version: 99 }))).toThrow("不是有效的");
  });
});
