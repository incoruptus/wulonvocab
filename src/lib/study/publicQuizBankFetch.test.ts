import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  cache: new Map<string, { at: number; value: unknown; etag?: string; sha256?: string }>(),
  statuses: [] as Array<Record<string, unknown>>,
  writes: vi.fn(),
}));

vi.mock("./publicQuizBankCache", () => ({
  publicQuizCacheKey: (value: unknown) => JSON.stringify(value),
  readPublicQuizCache: vi.fn(async (key: string) => state.cache.get(key) ?? null),
  writePublicQuizCache: state.writes,
  publishPublicQuizBankStatus: vi.fn((status: Record<string, unknown>) => state.statuses.push(status)),
}));

import { loadPublicQuizCoverage, prefetchPublicQuizBank, shardForWord } from "./quizBank";
import { sha256Hex } from "./publicQuizContract";

const bank = {
  format: "wulonvocab-public-quiz-bank",
  schemaVersion: 1,
  updatedAt: "2026-11-26T00:00:00.000Z",
  questions: [],
};

beforeEach(() => {
  state.cache.clear();
  state.statuses.length = 0;
  state.writes.mockClear();
  state.writes.mockImplementation(async (key: string, value: unknown, etag?: string, sha256?: string) => {
    state.cache.set(key, { at: Date.now(), value, etag, sha256 });
  });
  vi.unstubAllGlobals();
});

describe("公共题库条件更新", () => {
  it("并发预热同一地址只发起一个请求", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(bank), {
      status: 200,
      headers: { ETag: '"v1"' },
    }));
    vi.stubGlobal("fetch", fetchMock);
    await Promise.all([
      prefetchPublicQuizBank("https://example.com/bank.json"),
      prefetchPublicQuizBank("https://example.com/bank.json"),
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
    expect(state.statuses.at(-1)).toMatchObject({ state: "ready", questionCount: 0, wordCount: 0 });
  });

  it("ETag 未变化返回 304 时保留内容并刷新缓存时间", async () => {
    const url = "https://example.com/unchanged.json";
    state.cache.set(JSON.stringify({ bank: "manifest", url }), { at: Date.now(), value: bank, etag: '"v1"' });
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, {
      status: 304,
      headers: { ETag: '"v1"' },
    }));
    vi.stubGlobal("fetch", fetchMock);
    const ok = await prefetchPublicQuizBank(url, { force: true });
    expect(ok).toBe(true);
    expect(fetchMock.mock.calls[0][1].headers).toEqual({ "If-None-Match": '"v1"' });
    expect(state.writes).toHaveBeenCalledTimes(1);
    expect(state.writes).toHaveBeenCalledWith(JSON.stringify({ bank: "manifest", url }), bank, '"v1"', undefined);
    expect(state.statuses.at(-1)).toMatchObject({ state: "cached" });
  });

  it("损坏更新不会覆盖旧缓存", async () => {
    const url = "https://example.com/corrupt.json";
    state.cache.set(JSON.stringify({ bank: "manifest", url }), { at: Date.now(), value: bank, etag: '"v1"' });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ schemaVersion: 1, questions: "invalid" }), { status: 200 })));
    const ok = await prefetchPublicQuizBank(url, { force: true });
    expect(ok).toBe(true);
    expect(state.writes).not.toHaveBeenCalled();
    expect(state.cache.get(JSON.stringify({ bank: "manifest", url }))?.value).toEqual(bank);
    expect(state.statuses.at(-1)).toMatchObject({ state: "cached", error: "更新失败，继续使用本机缓存" });
  });

  it("覆盖页只读取当前词涉及的分片", async () => {
    const manifestUrl = "https://example.com/coverage/manifest.json";
    const shardUrl = "https://example.com/coverage/shard.json";
    const manifest = { schemaVersion: 1, updatedAt: bank.updatedAt, shards: [{ id: shardForWord("leak"), url: shardUrl }] };
    const shard = { schemaVersion: 1, updatedAt: bank.updatedAt, questions: [{ id: "leak-1", word: "leak" }] };
    const fetchMock = vi.fn(async (input: string) => new Response(JSON.stringify(input === manifestUrl ? manifest : shard), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await loadPublicQuizCoverage(manifestUrl, ["leak", "leak"]);
    expect(result).toMatchObject({ state: "ready", schemaVersion: 1, integrity: "unverified" });
    expect(result.questions).toEqual(shard.questions);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("v2 覆盖分片校验失败时返回不完整状态", async () => {
    const manifestUrl = "https://example.com/coverage-v2/manifest.json";
    const shardUrl = "https://example.com/coverage-v2/main.json";
    const file = {
      format: "wulonvocab-public-quiz-bank",
      schemaVersion: 2,
      releaseId: "release-coverage",
      updatedAt: bank.updatedAt,
      withdrawals: [],
      questions: [{ id: "leak-1", word: "leak" }],
    };
    const manifest = {
      format: "wulonvocab-public-quiz-bank",
      schemaVersion: 2,
      releaseId: file.releaseId,
      updatedAt: file.updatedAt,
      files: [{ id: "main", url: shardUrl, sha256: await sha256Hex(JSON.stringify(file)), questionCount: 1, wordCount: 1 }],
      index: { leak: "main" },
      withdrawals: [],
      questionCount: 1,
      wordCount: 1,
    };
    vi.stubGlobal("fetch", vi.fn(async (input: string) => new Response(JSON.stringify(input === manifestUrl ? manifest : { ...file, releaseId: "tampered" }), { status: 200 })));
    const result = await loadPublicQuizCoverage(manifestUrl, ["leak"]);
    expect(result.state).toBe("partial");
    expect(result.questions).toEqual([]);
    expect(result.error).toContain("分片暂不可用");
  });

  it("请求取消后不发布读取失败状态", async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn((_url: string, init: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
    }));
    vi.stubGlobal("fetch", fetchMock);
    const task = prefetchPublicQuizBank("https://example.com/abort.json", { signal: controller.signal });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    controller.abort();
    expect(await task).toBe(false);
    expect(state.statuses.some((status) => status.state === "error")).toBe(false);
  });
});
