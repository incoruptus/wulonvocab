import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeEntry } from "../presets";
import { streamChatCompletionMessage } from "../lookup/ai";
import { aiQuizSemanticKey, writeAiQuizCandidate } from "./aiQuizCandidates";
import { isQuestionReported } from "./quizReports";
import { buildAiQuizRequest, generateAiQuizBatch } from "./quizAi";
import type { ChoiceQuizKind } from "./types";

vi.mock("../lookup/ai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lookup/ai")>();
  return { ...actual, streamChatCompletionMessage: vi.fn() };
});

vi.mock("./aiQuizCandidates", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./aiQuizCandidates")>();
  return { ...actual, writeAiQuizCandidate: vi.fn() };
});

vi.mock("./quizReports", () => ({ isQuestionReported: vi.fn() }));

function entry(id: string, headword: string, translation: string, definition: string) {
  return makeEntry({
    id,
    headword,
    values: {
      senses: [{
        id: `sense-${id}`,
        pos: "adj.",
        translation,
        definition,
        examples: [],
        usage: "",
        patterns: [],
        synonyms: [],
        antonyms: [],
        collocations: [],
        notes: "",
      }],
    },
  });
}

function question(kind: ChoiceQuizKind) {
  const correct = kind === "word2def"
    ? "based on experiments or experience rather than ideas or theories"
    : kind === "word2zh" ? "基于实验的" : "empirical";
  return {
    kind,
    clue: kind === "def2word" ? "based on experiments or experience rather than ideas or theories" : kind === "zh2word" ? "基于实验的" : "",
    options: [
      { text: correct, correct: true, role: "correct" },
      { text: kind === "word2def" ? "derived from careful observation" : kind === "word2zh" ? "理论上的" : "theoretical", correct: false, role: "confusable", note: "强调的来源不同" },
      { text: kind === "word2def" ? "designed for practical use" : kind === "word2zh" ? "实用的" : "practical", correct: false, role: "contrast" },
      { text: kind === "word2def" ? "accepted without questioning" : kind === "word2zh" ? "公认的" : "established", correct: false, role: "contrast" },
    ],
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(isQuestionReported).mockResolvedValue(false);
});

describe("AI 选择题批量生成", () => {
  it("一个词一次请求，逐子型校验并隔离单项失败", async () => {
    const target = entry("target", "empirical", "基于实验的", "based on experiments or experience rather than ideas or theories");
    const pool = [
      target,
      entry("theory", "theoretical", "理论上的", "concerned mainly with ideas"),
      entry("practice", "practical", "实用的", "useful in real situations"),
      entry("established", "established", "公认的", "accepted over a long period"),
      entry("observed", "observed", "观察到的", "seen or measured directly"),
    ];
    const invalid = question("def2word");
    invalid.options[1].correct = true;
    vi.mocked(streamChatCompletionMessage).mockResolvedValue({
      content: JSON.stringify({ questions: [question("word2def"), invalid, question("zh2word"), question("word2zh")] }),
      toolCalls: [],
      usage: { inputTokens: 100, outputTokens: 80 },
    });
    const request = buildAiQuizRequest(target, pool);
    const result = await generateAiQuizBatch(request, ["word2def", "def2word", "zh2word", "word2zh"], {
      baseUrl: "https://api.example.com/v1",
      model: "test-model",
    });
    expect(streamChatCompletionMessage).toHaveBeenCalledTimes(1);
    expect(result.candidates.map((candidate) => candidate.question.kind)).toEqual(["word2def", "zh2word", "word2zh"]);
    expect(result.failures).toEqual([{ kind: "def2word", error: "未返回该子型或未通过唯一答案、义项与选项校验" }]);
    expect(writeAiQuizCandidate).toHaveBeenCalledTimes(3);
    expect(result.usage).toEqual({ inputTokens: 100, outputTokens: 80 });
  });

  it("半截 JSON 不写入任何候选", async () => {
    vi.mocked(streamChatCompletionMessage).mockResolvedValue({
      content: '{"questions":[{"kind":"word2def"',
      toolCalls: [],
    });
    const target = entry("target", "empirical", "基于实验的", "based on experiments or experience");
    const pool = [target, entry("a", "alpha", "甲", "first"), entry("b", "beta", "乙", "second"), entry("c", "gamma", "丙", "third")];
    await expect(generateAiQuizBatch(buildAiQuizRequest(target, pool), ["word2def"], {
      baseUrl: "https://api.example.com/v1",
      model: "test-model",
    })).rejects.toThrow("不是完整 JSON");
    expect(writeAiQuizCandidate).not.toHaveBeenCalled();
  });

  it("本机举报隔离的候选不写入", async () => {
    vi.mocked(isQuestionReported).mockResolvedValue(true);
    vi.mocked(streamChatCompletionMessage).mockResolvedValue({
      content: JSON.stringify({ questions: [question("word2def")] }),
      toolCalls: [],
    });
    const target = entry("target", "empirical", "基于实验的", "based on experiments or experience");
    const pool = [target, entry("a", "alpha", "甲", "first"), entry("b", "beta", "乙", "second"), entry("c", "gamma", "丙", "third")];
    const result = await generateAiQuizBatch(buildAiQuizRequest(target, pool), ["word2def"], {
      baseUrl: "https://api.example.com/v1",
      model: "test-model",
    });
    expect(result.candidates).toHaveLength(0);
    expect(result.failures[0].error).toContain("举报隔离");
    expect(writeAiQuizCandidate).not.toHaveBeenCalled();
  });

  it("语义身份不受候选顺序影响，也不包含模型", () => {
    const target = entry("target", "empirical", "基于实验的", "based on experiments or experience");
    const pool = [target, entry("a", "alpha", "甲", "first"), entry("b", "beta", "乙", "second")];
    const first = buildAiQuizRequest(target, pool);
    const second = buildAiQuizRequest(target, [...pool].reverse());
    expect(aiQuizSemanticKey(first, "word2def")).toBe(aiQuizSemanticKey(second, "word2def"));
  });
});
