import { createStore, del, get, keys, set } from "idb-keyval";
import { uid } from "../utils";
import { AI_QUIZ_DEFAULT_HOURLY_LIMIT, type AiQuizBudgetStatus, type AiQuizUsage } from "./aiQuizTypes";

const store = createStore("wulonvocab-ai-quiz-v1", "kv");
const USAGE_PREFIX = "usage:";
const SETTINGS_KEY = "settings:budget";
const COOLDOWN_KEY = "settings:cooldown";
const HOUR = 60 * 60 * 1000;

interface BudgetSettings {
  hourlyLimit: number;
}

async function readLimit(): Promise<number> {
  const settings = await get<BudgetSettings>(SETTINGS_KEY, store);
  const value = settings?.hourlyLimit ?? AI_QUIZ_DEFAULT_HOURLY_LIMIT;
  return Number.isFinite(value) ? Math.max(1, Math.min(100, Math.round(value))) : AI_QUIZ_DEFAULT_HOURLY_LIMIT;
}

async function listUsage(): Promise<AiQuizUsage[]> {
  try {
    const allKeys = (await keys(store)).filter((item): item is string => typeof item === "string" && item.startsWith(USAGE_PREFIX));
    const records = await Promise.all(allKeys.map((key) => get<AiQuizUsage>(key, store)));
    return records.filter((item): item is AiQuizUsage => Boolean(item));
  } catch {
    return [];
  }
}

export async function getAiQuizBudgetStatus(now = Date.now()): Promise<AiQuizBudgetStatus> {
  const hourlyLimit = await readLimit();
  const usage = await listUsage();
  const usedThisHour = usage.filter((item) => now - item.startedAt < HOUR).length;
  const cooldownUntil = (await get<number>(COOLDOWN_KEY, store)) ?? 0;
  return {
    hourlyLimit,
    usedThisHour,
    remaining: Math.max(0, hourlyLimit - usedThisHour),
    resetAt: Math.floor(now / HOUR) * HOUR + HOUR,
    cooldownUntil: cooldownUntil > now ? cooldownUntil : 0,
  };
}

export async function setAiQuizHourlyLimit(value: number): Promise<void> {
  const hourlyLimit = Math.max(1, Math.min(100, Math.round(Number.isFinite(value) ? value : AI_QUIZ_DEFAULT_HOURLY_LIMIT)));
  await set(SETTINGS_KEY, { hourlyLimit } satisfies BudgetSettings, store);
}

/** 请求发出前占额度；失败请求同样计费，因此也保留在用量中。 */
export async function reserveAiQuizRequest(entry: "study" | "batch", model: string, now = Date.now()): Promise<{ usageId: string; budget: AiQuizBudgetStatus } | null> {
  const budget = await getAiQuizBudgetStatus(now);
  if (budget.cooldownUntil || budget.remaining <= 0) return null;
  const usageId = uid();
  await set(`${USAGE_PREFIX}${usageId}`, {
    id: usageId,
    startedAt: now,
    status: "started",
    entry,
    model,
  } satisfies AiQuizUsage, store);
  const stale = (await listUsage()).filter((item) => now - item.startedAt >= 24 * HOUR).sort((a, b) => a.startedAt - b.startedAt).slice(0, 500);
  await Promise.all(stale.map((item) => del(`${USAGE_PREFIX}${item.id}`, store)));
  return { usageId, budget: { ...budget, usedThisHour: budget.usedThisHour + 1, remaining: budget.remaining - 1 } };
}

export async function finishAiQuizRequest(
  usageId: string,
  patch: { status: "success" | "failed" | "cancelled"; durationMs?: number; inputTokens?: number; outputTokens?: number },
): Promise<void> {
  const current = await get<AiQuizUsage>(`${USAGE_PREFIX}${usageId}`, store);
  if (!current) return;
  await set(`${USAGE_PREFIX}${usageId}`, { ...current, ...patch, finishedAt: Date.now() } satisfies AiQuizUsage, store);
}

export async function setAiQuizCooldown(until: number): Promise<void> {
  await set(COOLDOWN_KEY, until, store);
}

export async function clearAiQuizBudgetSettings(): Promise<void> {
  await Promise.all([del(SETTINGS_KEY, store), del(COOLDOWN_KEY, store)]);
}

export async function clearAiQuizTasksAndUsage(): Promise<void> {
  try {
    const allKeys = await keys(store);
    await Promise.all(allKeys
      .filter((item): item is string => typeof item === "string" && (item.startsWith(USAGE_PREFIX) || item.startsWith("task:")))
      .map((key) => del(key, store)));
    await del(COOLDOWN_KEY, store);
  } catch {
    /* ignore */
  }
}
