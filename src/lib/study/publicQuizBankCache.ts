import { createStore, del, get, keys, set } from "idb-keyval";
import { quizCacheKey } from "./quizCache";

const store = createStore("wulonvocab-public-quiz-cache-v1", "kv");
const STATUS_KEY = "public-quiz-bank:status";
const TTL_MS = 24 * 60 * 60 * 1000;
const MAX_ENTRIES = 500;

export interface PublicQuizCacheRecord<T> {
  at: number;
  value: T;
  etag?: string;
  sha256?: string;
}

export interface PublicQuizBankStatus {
  url: string;
  state: "idle" | "loading" | "ready" | "cached" | "error" | "off";
  checkedAt: number | null;
  updatedAt?: string;
  questionCount?: number;
  wordCount?: number;
  error?: string;
}

const listeners = new Set<() => void>();
let memoryStatus: PublicQuizBankStatus | null = null;
let loaded = false;

export function publicQuizCacheKey(value: unknown): string {
  return quizCacheKey(value);
}

/** 过期缓存仍可离线复用；stale 只用于决定是否后台更新，不阻止出题。 */
export async function readPublicQuizCache<T>(key: string): Promise<{ value: T; at: number; etag?: string; sha256?: string; stale: boolean } | null> {
  try {
    const record = await get<PublicQuizCacheRecord<T>>(key, store);
    if (!record) return null;
    return { value: record.value, at: record.at, etag: record.etag, sha256: record.sha256, stale: Date.now() - record.at > TTL_MS };
  } catch {
    return null;
  }
}

export async function writePublicQuizCache<T>(key: string, value: T, etag?: string, sha256?: string): Promise<void> {
  try {
    await set(key, { at: Date.now(), value, etag, sha256 } satisfies PublicQuizCacheRecord<T>, store);
    const allKeys = (await keys(store)).filter((item): item is string => typeof item === "string" && item !== STATUS_KEY);
    if (allKeys.length <= MAX_ENTRIES) return;
    const records = await Promise.all(allKeys.map(async (key) => ({ key, record: await get<PublicQuizCacheRecord<T>>(key, store) })));
    const stale = records
      .filter((item) => item.record)
      .sort((a, b) => (a.record?.at ?? 0) - (b.record?.at ?? 0))
      .slice(0, allKeys.length - MAX_ENTRIES);
    await Promise.all(stale.map((item) => del(item.key, store)));
  } catch {
    /* 公共缓存失败不阻塞学习 */
  }
}

export async function clearPublicQuizCache(): Promise<void> {
  try {
    const allKeys = await keys(store);
    await Promise.all(allKeys.map((item) => del(item, store)));
    memoryStatus = null;
    loaded = true;
    listeners.forEach((listener) => listener());
  } catch {
    /* ignore */
  }
}

export async function getPublicQuizBankStatus(): Promise<PublicQuizBankStatus | null> {
  if (loaded) return memoryStatus;
  try {
    memoryStatus = (await get<PublicQuizBankStatus>(STATUS_KEY, store)) ?? null;
  } catch {
    memoryStatus = null;
  }
  loaded = true;
  return memoryStatus;
}

export function publishPublicQuizBankStatus(status: PublicQuizBankStatus): void {
  memoryStatus = status;
  loaded = true;
  listeners.forEach((listener) => listener());
  void set(STATUS_KEY, status, store).catch(() => {
    /* 状态仅用于本机反馈，写失败不影响题库 */
  });
}

export function subscribePublicQuizBankStatus(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
