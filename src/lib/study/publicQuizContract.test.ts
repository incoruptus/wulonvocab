import { describe, expect, it } from "vitest";
import { SAMPLE_QUIZ_QUESTIONS } from "./sampleQuizBank";
import {
  buildPublicQuizQuestionV2,
  canonicalJson,
  isPublicQuizBankFileV2,
  isPublicQuizManifestV2,
  isPublicQuizWithdrawn,
  normalizePublicQuizQuestionV2,
  publicQuizSenseMatchesV2,
  publicQuizWithdrawalIndex,
  sha256Hex,
} from "./publicQuizContract";
import { quizSenseAnchorOf } from "./quizIdentity";
import { createSampleBook } from "../presets";

const entry = createSampleBook().entries[0];
const source = SAMPLE_QUIZ_QUESTIONS.find((question) => question.word === entry.headword)!;
const attribution = { author: "测试者", displayName: "龙", githubLogin: "incoruptus", githubId: "79634150", license: "CC-BY-4.0" as const };

describe("公共题库 v2 契约", () => {
  it("生成稳定义项、revision 与署名，不带学习数据", () => {
    const question = buildPublicQuizQuestionV2(source, quizSenseAnchorOf(entry), attribution);
    expect(question).toMatchObject({ id: `personal:${source.id}`, revision: 1, status: "approved" });
    expect(question.senseId).toMatch(/^sense-v1-/);
    expect(question.attribution.githubId).toBe("79634150");
    expect(JSON.stringify(question)).not.toMatch(/srs|reviewLog|apiKey|deviceId/);
    expect(normalizePublicQuizQuestionV2(question)).toEqual(question);
  });

  it("同词不同义项不能通过 v2 匹配", () => {
    const question = buildPublicQuizQuestionV2(source, quizSenseAnchorOf(entry), attribution);
    expect(publicQuizSenseMatchesV2(question, quizSenseAnchorOf(entry))).toBe(true);
    expect(publicQuizSenseMatchesV2(question, { ...quizSenseAnchorOf(entry), translation: "另一个义项" })).toBe(false);
    expect(publicQuizSenseMatchesV2({ ...question, senseId: "sense-v1-wrong" }, quizSenseAnchorOf(entry))).toBe(false);
  });

  it("拒绝缺失身份、非法 revision 与不完整清单", () => {
    const question = buildPublicQuizQuestionV2(source, quizSenseAnchorOf(entry), attribution);
    expect(normalizePublicQuizQuestionV2({ ...question, senseId: "" })).toBeNull();
    expect(normalizePublicQuizQuestionV2({ ...question, revision: 0 })).toBeNull();
    expect(isPublicQuizManifestV2({
      format: "wulonvocab-public-quiz-bank",
      schemaVersion: 2,
      releaseId: "release-1",
      updatedAt: new Date().toISOString(),
      files: [{ id: "a", url: "https://example.com/a.json", sha256: "bad", questionCount: 1, wordCount: 1 }],
      withdrawals: [],
      questionCount: 1,
      wordCount: 1,
    })).toBe(false);
  });

  it("撤回按 revision 生效，更高修订可重新进入公共池", () => {
    const index = publicQuizWithdrawalIndex([{ id: "q1", revision: 2, at: "2026-11-26T00:00:00.000Z" }]);
    expect(isPublicQuizWithdrawn(index, "q1", 1)).toBe(true);
    expect(isPublicQuizWithdrawn(index, "q1", 2)).toBe(true);
    expect(isPublicQuizWithdrawn(index, "q1", 3)).toBe(false);
  });

  it("单文件与多文件清单通过结构校验，SHA-256 与规范化 JSON 稳定", async () => {
    const question = buildPublicQuizQuestionV2(source, quizSenseAnchorOf(entry), attribution);
    const file = {
      format: "wulonvocab-public-quiz-bank",
      schemaVersion: 2,
      releaseId: "release-1",
      updatedAt: new Date().toISOString(),
      withdrawals: [],
      questions: [question],
    };
    expect(isPublicQuizBankFileV2(file)).toBe(true);
    const checksum = await sha256Hex(canonicalJson(file.questions));
    expect(checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(await sha256Hex(canonicalJson({ b: 2, a: 1 }))).toBe(await sha256Hex(canonicalJson({ a: 1, b: 2 })));
    const manifest = {
      ...file,
      questions: undefined,
      files: [{ id: "main", url: "https://example.com/main.json", sha256: checksum, questionCount: 1, wordCount: 1 }],
      index: { [entry.headword.toLowerCase()]: "main" },
      questionCount: 1,
      wordCount: 1,
    };
    expect(isPublicQuizManifestV2(manifest)).toBe(true);
    expect(isPublicQuizManifestV2({ ...manifest, index: undefined })).toBe(false);
    expect(isPublicQuizManifestV2({ ...manifest, index: { [entry.headword.toLowerCase()]: "missing" } })).toBe(false);
  });
});
