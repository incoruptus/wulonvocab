import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LookupSourceConfig } from "../types";
import { makeEntry } from "../presets";
import { LookupError } from "../lookup/types";
import { aiQuizSemanticKey, writeAiQuizCandidate } from "./aiQuizCandidates";
import { setAiQuizHourlyLimit } from "./aiQuizBudget";
import {
  AI_QUIZ_MAX_QUESTIONS,
  AI_QUIZ_MAX_WORDS,
  type AiQuizCandidateRecord,
  type AiQuizRequest,
} from "./aiQuizTypes";
import {
  createAiQuizTask,
  getAiQuizTask,
  listAiQuizTasks,
  pauseAiQuizTask,
  planAiQuizTask,
  retryAiQuizTask,
  startAiQuizTask,
} from "./aiQuizTasks";
import { buildAiQuizRequest, generateAiQuizBatch } from "./quizAi";
import type { ChoiceQuizKind } from "./types";

const idb = vi.hoisted(() => ({ stores: new Map<string, Map<string, unknown>>() }));

vi.mock("idb-keyval", () => {
  const storeFor = (store: { name: string }) => {
    let data = idb.stores.get(store.name);
    if (!data) {
      data = new Map();
      idb.stores.set(store.name, data);
    }
    return data;
  };
  return {
    createStore: (name: string) => ({ name }),
    get: vi.fn(async (key: string, store: { name: string }) => storeFor(store).get(key)),
    set: vi.fn(async (key: string, value: unknown, store: { name: string }) => { storeFor(store).set(key, value); }),
    del: vi.fn(async (key: string, store: { name: string }) => { storeFor(store).delete(key); }),
    keys: vi.fn(async (store: { name: string }) => [...storeFor(store).keys()]),
    clear: vi.fn(async (store: { name: string }) => { storeFor(store).clear(); }),
  };
});

vi.mock("./quizAi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./quizAi")>();
  return { ...actual, generateAiQuizBatch: vi.fn() };
});

const source: LookupSourceConfig = {
  id: "source-ai",
  kind: "ai",
  label: "测试 AI",
  enabled: true,
  config: { baseUrl: "https://api.example.com/v1", model: "test-model" },
};

function request(word: string): AiQuizRequest {
  return {
    target: { word, pos: "v.", translation: `释义-${word}`, definition: `a test action for ${word}` },
    candidates: [
      { word: "alpha", pos: "v.", translation: "甲" },
      { word: "beta", pos: "v.", translation: "乙" },
      { word: "gamma", pos: "v.", translation: "丙" },
    ],
  };
}

function candidateRecord(input: AiQuizRequest, kind: ChoiceQuizKind): AiQuizCandidateRecord {
  const now = Date.now();
  return {
    key: aiQuizSemanticKey(input, kind),
    question: {
      word: input.target.word,
      kind,
      pos: input.target.pos,
      clue: kind === "def2word" ? input.target.definition : kind === "zh2word" ? input.target.translation : "",
      hideWord: kind === "def2word" || kind === "zh2word",
      correctIndex: 0,
      source: "ai",
      options: [
        { text: input.target.word, correct: true, role: "correct" },
        { text: "alpha", correct: false, role: "confusable", note: "测试差异" },
        { text: "beta", correct: false, role: "contrast" },
        { text: "gamma", correct: false, role: "contrast" },
      ],
    },
    target: input.target,
    promptVersion: "test",
    model: "test-model",
    createdAt: now,
    updatedAt: now,
  };
}

beforeEach(() => {
  idb.stores.clear();
  vi.clearAllMocks();
  vi.mocked(generateAiQuizBatch).mockImplementation(async (input, kinds) => {
    const candidates = kinds.map((kind) => candidateRecord(input, kind));
    await Promise.all(candidates.map(writeAiQuizCandidate));
    return { candidates, failures: [] };
  });
});

describe("AI 选择题任务预检", () => {
  it("只补缺失子型，已有候选计入跳过且不覆盖", async () => {
    const input = request("leak");
    const existing = candidateRecord(input, "word2def");
    await writeAiQuizCandidate(existing);
    const plan = await planAiQuizTask({
      name: "测试任务",
      mode: "missing",
      sourceId: source.id,
      model: source.config.model,
      items: [{ request: input, kinds: ["word2def", "def2word", "zh2word", "word2zh"] }],
    });
    expect(plan.skippedQuestions).toBe(1);
    expect(plan.requestCount).toBe(1);
    expect(plan.task.items[0].kinds).toEqual(["def2word", "zh2word", "word2zh"]);
    expect(plan.task.items[0].candidateKeys).toEqual([existing.key]);
  });

  it("限制单次 20 词与 40 题上限", async () => {
    const plan = await planAiQuizTask({
      name: "超量任务",
      mode: "regenerate",
      sourceId: source.id,
      model: source.config.model,
      items: Array.from({ length: AI_QUIZ_MAX_WORDS + 5 }, (_, index) => ({
        request: request(`word-${index}`),
        kinds: ["word2def", "def2word", "zh2word", "word2zh"] as ChoiceQuizKind[],
      })),
    });
    expect(plan.limited).toBe(true);
    expect(plan.task.items.length).toBeLessThanOrEqual(AI_QUIZ_MAX_WORDS);
    expect(plan.questionCount).toBeLessThanOrEqual(AI_QUIZ_MAX_QUESTIONS);
    expect(plan.requestCount).toBeLessThanOrEqual(20);
  });
});

describe("AI 选择题批量调度", () => {
  it("同任务单飞，暂停会中止当前请求并保留任务", async () => {
    vi.mocked(generateAiQuizBatch).mockImplementation((_input, _kinds, _config, opts) => new Promise((_resolve, reject) => {
      opts?.signal?.addEventListener("abort", () => reject(new Error("cancelled")), { once: true });
    }));
    const task = await createAiQuizTask({
      name: "暂停测试",
      mode: "regenerate",
      sourceId: source.id,
      model: source.config.model,
      items: [{ request: request("leak"), kinds: ["word2def"] }],
    });
    const running = startAiQuizTask(task.id, source);
    expect(startAiQuizTask(task.id, source)).toBe(running);
    await vi.waitFor(() => expect(generateAiQuizBatch).toHaveBeenCalledTimes(1));
    await pauseAiQuizTask(task.id);
    await running;
    const paused = await getAiQuizTask(task.id);
    expect(paused?.status).toBe("paused");
    expect(paused?.items[0].status).toBe("queued");
    expect(generateAiQuizBatch).toHaveBeenCalledTimes(1);
  });

  it("部分成功独立保存，显式重试只补缺失子型", async () => {
    vi.mocked(generateAiQuizBatch).mockImplementationOnce(async (input, kinds) => {
      const candidate = candidateRecord(input, kinds[0]);
      await writeAiQuizCandidate(candidate);
      return { candidates: [candidate], failures: [{ kind: kinds[1], error: "语义校验失败" }] };
    });
    const task = await createAiQuizTask({
      name: "部分成功",
      mode: "regenerate",
      sourceId: source.id,
      model: source.config.model,
      items: [{ request: request("leak"), kinds: ["word2def", "def2word"] }],
    });
    await startAiQuizTask(task.id, source);
    const partial = await getAiQuizTask(task.id);
    expect(partial?.status).toBe("completed");
    expect(partial?.items[0].status).toBe("partial");
    expect(partial?.items[0].candidateKeys).toHaveLength(1);

    await retryAiQuizTask(task.id, [0]);
    await startAiQuizTask(task.id, source);
    const complete = await getAiQuizTask(task.id);
    expect(complete?.items[0].status).toBe("success");
    expect(complete?.items[0].candidateKeys).toHaveLength(2);
    expect(vi.mocked(generateAiQuizBatch).mock.calls[1][1]).toEqual(["def2word"]);
  });

  it("共享小时预算耗尽后暂停，已完成词不丢失", async () => {
    await setAiQuizHourlyLimit(1);
    const task = await createAiQuizTask({
      name: "预算测试",
      mode: "regenerate",
      sourceId: source.id,
      model: source.config.model,
      items: [
        { request: request("leak"), kinds: ["word2def"] },
        { request: request("pour"), kinds: ["word2def"] },
      ],
    });
    await startAiQuizTask(task.id, source);
    const paused = await getAiQuizTask(task.id);
    expect(paused?.status).toBe("paused");
    expect(paused?.items.map((item) => item.status)).toEqual(["success", "queued"]);
    expect(paused?.requestsUsed).toBe(1);
    expect(paused?.error).toContain("预算");
  });

  it("429 遵守 Retry-After 并暂停，不自动重试", async () => {
    vi.mocked(generateAiQuizBatch).mockRejectedValue(new LookupError("rate limited", { status: 429, retryAfterMs: 120_000 }));
    const task = await createAiQuizTask({
      name: "限流测试",
      mode: "regenerate",
      sourceId: source.id,
      model: source.config.model,
      items: [{ request: request("leak"), kinds: ["word2def"] }],
    });
    await startAiQuizTask(task.id, source);
    const paused = await getAiQuizTask(task.id);
    expect(paused?.status).toBe("paused");
    expect(paused?.items[0].status).toBe("queued");
    expect(paused?.items[0].attempts).toBe(1);
    expect(paused?.error).toContain("限流");
    expect(generateAiQuizBatch).toHaveBeenCalledTimes(1);
  });

  it("重新打开后把中断任务恢复为可继续的暂停状态", async () => {
    const task = await createAiQuizTask({
      name: "中断测试",
      mode: "regenerate",
      sourceId: source.id,
      model: source.config.model,
      items: [{ request: request("leak"), kinds: ["word2def"] }],
    });
    const data = idb.stores.get("wulonvocab-ai-quiz-v1")!;
    data.set(`task:${task.id}`, { ...task, status: "running", items: [{ ...task.items[0], status: "running" }] });
    const tasks = await listAiQuizTasks();
    expect(tasks[0].status).toBe("paused");
    expect(tasks[0].items[0].status).toBe("queued");
    expect(tasks[0].error).toContain("页面关闭");
  });
});

describe("AI 请求候选词", () => {
  it("默认最多 12 个候选，兼容旧缓存时可取 24 个", () => {
    const pool = Array.from({ length: 30 }, (_, index) => makeEntry({
      id: `entry-${index}`,
      headword: `word${index}`,
      values: { senses: [{ id: `sense-${index}`, pos: "v.", translation: `释义${index}`, definition: `definition ${index}`, examples: [], usage: "", patterns: [], synonyms: [], antonyms: [], collocations: [], notes: "" }] },
    }));
    const target = makeEntry({ id: "target", headword: "target", values: { senses: [{ id: "target-sense", pos: "v.", translation: "目标", definition: "a target action", examples: [], usage: "", patterns: [], synonyms: [], antonyms: [], collocations: [], notes: "" }] } });
    expect(buildAiQuizRequest(target, pool).candidates).toHaveLength(12);
    expect(buildAiQuizRequest(target, pool, 24).candidates).toHaveLength(24);
  });
});
