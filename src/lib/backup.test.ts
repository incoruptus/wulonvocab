import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { readFullBackup, FULL_BACKUP_FORMAT, FULL_BACKUP_VERSION } from "./backup";
import { createEmptyBook } from "./presets";

const encoder = new TextEncoder();
async function hash(text: string) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(text))), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
function arrayBuffer(buffer: Buffer): ArrayBuffer {
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
}
async function archive(mutate?: (zip: JSZip) => Promise<void> | void): Promise<ArrayBuffer> {
  const zip = new JSZip();
  const files: Record<string, string> = {
    "account.json": JSON.stringify({ format: "wulonvocab-backup", version: 2, exportedAt: "2026-11-27T00:00:00.000Z", books: [createEmptyBook("测试")], settings: {}, lookupSources: [], dictionaries: [], exportPresets: [], quizLibraries: [] }),
    "local.json": JSON.stringify({ reviewEvents: [], viewPrefs: {}, agentChats: {}, quizReports: [], aiCandidates: [], aiTasks: [], aiUsage: [], aiBudget: {} }),
    "sync.json": JSON.stringify({ tombstones: [], gist: null, gistFallback: null, base: null, baseGistId: null, lastSyncAt: null }),
    "dictionaries/dict-1.json": JSON.stringify({ meta: { id: "dict-1", name: "词典", source: "test", count: 1, importedAt: 1 }, rows: [{ w: "retain", entry: { note: "保留" } }] }),
  };
  for (const [path, text] of Object.entries(files)) zip.file(path, text);
  zip.file("manifest.json", JSON.stringify({
    format: FULL_BACKUP_FORMAT, version: FULL_BACKUP_VERSION, createdAt: "2026-11-27T00:00:00.000Z",
    files: await Promise.all(Object.entries(files).map(async ([path, text]) => ({ path, bytes: encoder.encode(text).byteLength, sha256: await hash(text) }))),
    counts: { books: 1, entries: 0, quizLibraries: 0, reviewEvents: 0, agentChats: 0, quizReports: 0, aiCandidates: 0, aiTasks: 0, dictionaries: 1 },
    excluded: [],
  }));
  await mutate?.(zip);
  return arrayBuffer(await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
}

describe("完整备份压缩包", () => {
  it("验证全部文件并读回账户、本机数据、同步数据和词典正文", async () => {
    const result = await readFullBackup(await archive());
    expect(result.manifest.counts.dictionaries).toBe(1);
    expect(result.dictionaries[0].rows[0].entry.note).toBe("保留");
    expect(result.local.aiBudget).toEqual({});
    expect(result.sync.tombstones).toEqual([]);
  });

  it("拒绝被修改但未更新校验和的文件", async () => {
    await expect(readFullBackup(await archive((zip) => { zip.file("account.json", "{}"); }))).rejects.toThrow("校验失败");
  });

  it("拒绝清单未声明的额外文件", async () => {
    await expect(readFullBackup(await archive((zip) => { zip.file("extra.txt", "unexpected"); }))).rejects.toThrow("清单未声明");
  });

  it("拒绝缺失的必需文件", async () => {
    await expect(readFullBackup(await archive((zip) => { zip.remove("local.json"); }))).rejects.toThrow("缺少 local.json");
  });

  it("拒绝错误清单版本", async () => {
    await expect(readFullBackup(await archive((zip) => {
      zip.file("manifest.json", JSON.stringify({ format: FULL_BACKUP_FORMAT, version: 99, files: [] }));
    }))).rejects.toThrow("不是受支持");
  });
});
