import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { quizSenseId as appQuizSenseId } from "../src/lib/study/quizIdentity.ts";
import {
  buildLatestPointer,
  buildPublicQuizRelease,
  canonicalJson,
  normalizePublicQuizBank,
  publicQuizV2JsonSchema,
  quizSenseId,
  serializeJson,
  sha256Hex,
  verifyPublicQuizRelease,
} from "./public-quiz-release.mjs";

const execFileAsync = promisify(execFile);
const scriptPath = fileURLToPath(new URL("./public-quiz-release.mjs", import.meta.url));
const now = "2026-11-26T12:00:00.000Z";
const baseUrl = "https://example.com/public-quiz";

function question(overrides = {}) {
  const anchor = {
    word: "cairn",
    pos: "n.",
    translation: "石堆",
    definition: "a stack of stones marking a route",
  };
  return {
    id: "q-cairn-word2def",
    word: anchor.word,
    pos: anchor.pos,
    kind: "word2def",
    options: [
      { text: anchor.definition, correct: true, role: "correct" },
      { text: "a narrow path between hills", correct: false, role: "confusable", note: "石堆是标记物，山间小路是通道" },
      { text: "a shelter made of timber", correct: false, role: "contrast" },
      { text: "a record of local weather", correct: false, role: "contrast" },
    ],
    correctIndex: 0,
    hideWord: false,
    senseId: quizSenseId(anchor),
    revision: 1,
    status: "approved",
    level: "B1",
    attribution: { author: "测试贡献者", license: "CC-BY-4.0", githubLogin: "example-user", githubId: "12345" },
    updatedAt: now,
    translation: anchor.translation,
    definition: anchor.definition,
    ...overrides,
  };
}

function bank(questions = [question()], overrides = {}) {
  return {
    format: "wulonvocab-public-quiz-bank",
    schemaVersion: 2,
    releaseId: "release-test-1",
    updatedAt: now,
    withdrawals: [],
    questions,
    ...overrides,
  };
}

function suppliedFiles(release) {
  return release.files.map((file) => {
    const output = release.outputs.find((item) => item.relativePath.endsWith(`/shard-${file.id}.json`));
    return { id: file.id, text: output.text, value: JSON.parse(output.text) };
  });
}

describe("公共题库不可变版本发布", () => {
  it("发布器与应用使用同一稳定义项身份", () => {
    const value = question();
    expect(appQuizSenseId({ word: value.word, pos: value.pos, translation: value.translation, definition: value.definition })).toBe(value.senseId);
    expect(canonicalJson({ b: 2, a: 1 })).toBe(canonicalJson({ a: 1, b: 2 }));
    expect(sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("检查入仓 JSON Schema 与发布器定义一致", async () => {
    const schemaPath = fileURLToPath(new URL("../public-quiz/schema/v2.schema.json", import.meta.url));
    expect(JSON.parse(await readFile(schemaPath, "utf8"))).toEqual(publicQuizV2JsonSchema);
  });

  it("生成不可变分片、词索引、SHA-256 清单与 latest 指针", async () => {
    const second = question({
      id: "q-ember-word2zh",
      word: "ember",
      pos: "n.",
      kind: "word2zh",
      translation: "余烬",
      definition: "a small piece of glowing material",
      options: [
        { text: "余烬", correct: true, role: "correct" },
        { text: "石堆", correct: false, role: "confusable", note: "余烬有发光属性，石堆没有" },
        { text: "山间小路", correct: false, role: "contrast" },
        { text: "天气记录", correct: false, role: "contrast" },
      ],
      hideWord: false,
    });
    second.senseId = quizSenseId(second);
    const release = await buildPublicQuizRelease(bank([question(), second]), { baseUrl, now });
    expect(release.files.length).toBeGreaterThan(0);
    expect(release.files.length).toBeLessThanOrEqual(2);
    expect(release.manifest.index.cairn).toMatch(/^\d{2}$/);
    expect(release.manifest.files.every((file) => file.url.startsWith(`${baseUrl}/releases/release-test-1/`))).toBe(true);
    expect(release.latest.manifestSha256).toMatch(/^[a-f0-9]{64}$/);
    const verified = await verifyPublicQuizRelease(release.manifest, suppliedFiles(release));
    expect(verified).toMatchObject({ ok: true, questionCount: 2, wordCount: 2 });
  });

  it("同覆盖键取最高 revision，撤回只影响对应及更旧版本", async () => {
    const first = question();
    const second = question({ id: "q-cairn-word2def-r2", revision: 2, updatedAt: "2026-11-26T13:00:00.000Z" });
    const release = await buildPublicQuizRelease(bank([first, second]), {
      baseUrl,
      now,
      withdrawals: [{ id: first.id, revision: 1, at: now, reason: "旧版问题" }],
    });
    expect(release.questionCount).toBe(1);
    const files = suppliedFiles(release);
    expect(files.flatMap((file) => file.value.questions).map((item) => item.id)).toEqual([second.id]);
    const removed = await buildPublicQuizRelease(bank([second]), {
      baseUrl,
      now,
      withdrawals: [{ id: second.id, revision: 2, at: now }],
    });
    expect(removed.questionCount).toBe(0);
    expect(removed.manifest.files).toEqual([]);
  });

  it("拒绝学习字段、错误 senseId、同 revision 冲突与不安全地址", async () => {
    expect(normalizePublicQuizBank(bank([question({ srs: { reps: 2 } })])).value).toBeNull();
    expect(normalizePublicQuizBank(bank([question({ senseId: "sense-v1-0000000000000000" })])).value).toBeNull();
    await expect(buildPublicQuizRelease(bank([question(), question({ id: "duplicate-key" })]), { baseUrl, now })).rejects.toThrow("同 revision");
    await expect(buildPublicQuizRelease(bank(), { baseUrl: "http://example.com/public-quiz", now })).rejects.toThrow("HTTPS");
  });

  it("校验器发现内容损坏、索引错位和清单缺文件", async () => {
    const release = await buildPublicQuizRelease(bank(), { baseUrl, now });
    const files = suppliedFiles(release);
    const tampered = files.map((file) => ({ ...file, value: { ...file.value, questions: file.value.questions.map((item) => ({ ...item, level: "B2" })) } }));
    expect((await verifyPublicQuizRelease(release.manifest, tampered)).ok).toBe(false);
    const wrongIndex = { ...release.manifest, index: { cairn: "missing" } };
    expect((await verifyPublicQuizRelease(wrongIndex, files)).ok).toBe(false);
    expect((await verifyPublicQuizRelease(release.manifest, [])).ok).toBe(false);
  });

  it("相同输入与时间生成确定性产物，latest 可回滚到旧版本", async () => {
    const first = await buildPublicQuizRelease(bank(), { baseUrl, now });
    const second = await buildPublicQuizRelease(bank(), { baseUrl, now });
    expect(second.outputs).toEqual(first.outputs);
    const pointer = buildLatestPointer(first.manifest, baseUrl, "2026-11-26T14:00:00.000Z");
    expect(pointer).toMatchObject({ releaseId: "release-test-1", updatedAt: "2026-11-26T14:00:00.000Z" });
    expect(serializeJson(pointer)).toContain("manifestSha256");
  });

  it("拒绝 previousReleaseId 自引用", async () => {
    expect(normalizePublicQuizBank(bank([question()], { previousReleaseId: "release-test-1" })).value).toBeNull();
    await expect(buildPublicQuizRelease(bank(), {
      baseUrl,
      now,
      previousReleaseId: "release-test-1",
    })).rejects.toThrow("previousReleaseId 无效或指向当前版本");
  });

  it("CLI 在读取分片前拒绝路径穿越 file ID", async () => {
    const release = await buildPublicQuizRelease(bank(), { baseUrl, now });
    const directory = await mkdtemp(path.join(os.tmpdir(), "wulonvocab-quiz-traversal-"));
    try {
      const manifest = {
        ...release.manifest,
        files: release.manifest.files.map((file) => ({
          ...file,
          id: "../../escape",
          url: `${baseUrl}/releases/release-test-1/shard-../../escape.json`,
        })),
        index: { cairn: "../../escape" },
      };
      const manifestPath = path.join(directory, "manifest.json");
      await writeFile(manifestPath, serializeJson(manifest), "utf8");
      await expect(execFileAsync(process.execPath, [
        scriptPath,
        "verify",
        "--manifest",
        manifestPath,
      ])).rejects.toThrow("manifest 校验失败");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("CLI 可构建、校验、回滚，且拒绝覆盖不可变版本", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "wulonvocab-quiz-release-"));
    try {
      const input = path.join(directory, "bank.json");
      const output = path.join(directory, "dist");
      await writeFile(input, serializeJson(bank()), "utf8");
      const buildArgs = [scriptPath, "build", "--input", input, "--output", output, "--base-url", baseUrl];
      await execFileAsync(process.execPath, buildArgs);
      const manifestPath = path.join(output, "releases", "release-test-1", "manifest.json");
      await execFileAsync(process.execPath, [scriptPath, "verify", "--manifest", manifestPath]);
      await execFileAsync(process.execPath, [scriptPath, "rollback", "--manifest", manifestPath, "--base-url", baseUrl, "--now", "2026-11-26T14:00:00.000Z"]);
      const latest = JSON.parse(await readFile(path.join(output, "latest.json"), "utf8"));
      expect(latest.releaseId).toBe("release-test-1");
      await expect(execFileAsync(process.execPath, buildArgs)).rejects.toThrow("不可变版本已存在");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
