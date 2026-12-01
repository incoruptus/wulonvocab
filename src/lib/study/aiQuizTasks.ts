import { createStore, del, get, keys, set } from "idb-keyval";
import { withSourceCredentials } from "../credentials";
import { LookupError } from "../lookup/types";
import type { LookupSourceConfig } from "../types";
import { uid } from "../utils";
import { aiQuizSemanticKey, readAiQuizCandidate } from "./aiQuizCandidates";
import {
  finishAiQuizRequest,
  getAiQuizBudgetStatus,
  reserveAiQuizRequest,
  setAiQuizCooldown,
} from "./aiQuizBudget";
import {
  AI_QUIZ_MAX_QUESTIONS,
  AI_QUIZ_MAX_REQUESTS,
  AI_QUIZ_MAX_WORDS,
  type AiQuizRequest,
  type AiQuizTask,
  type AiQuizTaskItem,
} from "./aiQuizTypes";
import { generateAiQuizBatch } from "./quizAi";
import type { ChoiceQuizKind } from "./types";

const store = createStore("wulonvocab-ai-quiz-v1", "kv");
const PREFIX = "task:";
const activeTasks = new Map<string, { controller: AbortController; promise: Promise<AiQuizTask> }>();

export interface AiQuizTaskPlanInput {
  name: string;
  mode: AiQuizTask["mode"];
  sourceId: string;
  model: string;
  items: Array<{ request: AiQuizRequest; kinds: ChoiceQuizKind[] }>;
}

export interface AiQuizTaskPlan {
  task: AiQuizTask;
  questionCount: number;
  requestCount: number;
  skippedQuestions: number;
  limited: boolean;
}

function uniqueKinds(kinds: ChoiceQuizKind[]): ChoiceQuizKind[] {
  return [...new Set(kinds)];
}

function taskKey(id: string): string {
  return `${PREFIX}${id}`;
}

async function readTask(id: string): Promise<AiQuizTask | null> {
  return (await get<AiQuizTask>(taskKey(id), store)) ?? null;
}

async function writeTask(task: AiQuizTask): Promise<void> {
  await set(taskKey(task.id), task, store);
}

async function mutateTask(id: string, mutate: (task: AiQuizTask) => AiQuizTask): Promise<AiQuizTask> {
  const current = await readTask(id);
  if (!current) throw new Error("生成任务不存在或已删除");
  const next = { ...mutate(current), updatedAt: Date.now() };
  await writeTask(next);
  return next;
}

function pendingKinds(item: AiQuizTaskItem): ChoiceQuizKind[] {
  const completed = new Set(item.candidateKeys);
  return item.kinds.filter((kind) => !completed.has(aiQuizSemanticKey(item.request, kind)));
}

function isTemporaryRequestError(error: unknown): boolean {
  if (!(error instanceof LookupError)) return false;
  if (error.status != null) return error.status === 408 || error.status === 425 || error.status >= 500;
  return /无法连接|超时|流式连接中断|network|failed to fetch/i.test(error.message);
}

function browserCanStartRequest(): boolean {
  if (typeof navigator === "undefined" || typeof document === "undefined") return true;
  return navigator.onLine !== false && document.visibilityState !== "hidden";
}

/** 生成前只读预检：不写任务、不发请求，也不携带凭据。 */
export async function planAiQuizTask(input: AiQuizTaskPlanInput): Promise<AiQuizTaskPlan> {
  const limited = input.items.length > AI_QUIZ_MAX_WORDS
    || input.items.reduce((sum, item) => sum + uniqueKinds(item.kinds).length, 0) > AI_QUIZ_MAX_QUESTIONS;
  const selected = input.items.slice(0, AI_QUIZ_MAX_WORDS);
  const now = Date.now();
  let questionCount = 0;
  let skippedQuestions = 0;
  const items: AiQuizTaskItem[] = [];
  for (const selectedItem of selected) {
    const kinds = uniqueKinds(selectedItem.kinds);
    questionCount += kinds.length;
    if (questionCount > AI_QUIZ_MAX_QUESTIONS) break;
    const allowedKinds = kinds.slice(0, AI_QUIZ_MAX_QUESTIONS - (questionCount - kinds.length));
    const existingKeys: string[] = [];
    const missingKinds: ChoiceQuizKind[] = [];
    for (const kind of allowedKinds) {
      const key = aiQuizSemanticKey(selectedItem.request, kind);
      const candidate = input.mode === "missing" ? await readAiQuizCandidate(key) : null;
      if (candidate && !candidate.ignored) existingKeys.push(key);
      else missingKinds.push(kind);
    }
    skippedQuestions += existingKeys.length;
    const unavailable = !selectedItem.request.target.word.trim()
      ? "目标单词为空"
      : selectedItem.request.candidates.length < 3 ? "同词性候选词不足 3 个" : "";
    items.push({
      request: selectedItem.request,
      kinds: input.mode === "missing" ? missingKinds : allowedKinds,
      status: unavailable || (input.mode === "missing" && !missingKinds.length) ? "skipped" : "queued",
      attempts: 0,
      candidateKeys: existingKeys,
      ...(unavailable || (input.mode === "missing" && !missingKinds.length)
        ? { error: unavailable || "已有合格候选，跳过" }
        : {}),
    });
    if (items.length >= AI_QUIZ_MAX_REQUESTS) break;
  }
  const requestCount = items.filter((item) => item.status !== "skipped").length;
  const task: AiQuizTask = {
    id: uid(),
    name: input.name.trim() || `AI 选择题 ${new Date(now).toLocaleString("zh-CN")}`,
    status: requestCount ? "queued" : "completed",
    mode: input.mode,
    items,
    model: input.model.trim(),
    sourceId: input.sourceId,
    createdAt: now,
    updatedAt: now,
    requestsUsed: 0,
    ...(!requestCount ? { error: "没有需要生成的题目，可能均已有候选或候选词不足" } : {}),
  };
  return { task, questionCount: items.reduce((sum, item) => sum + item.kinds.length, 0), requestCount, skippedQuestions, limited };
}

export async function createAiQuizTask(input: AiQuizTaskPlanInput): Promise<AiQuizTask> {
  const plan = await planAiQuizTask(input);
  await writeTask(plan.task);
  return plan.task;
}

export async function createAiQuizTaskFromPlan(plan: AiQuizTaskPlan): Promise<AiQuizTask> {
  await writeTask(plan.task);
  return plan.task;
}

async function normalizeInterruptedTask(task: AiQuizTask): Promise<AiQuizTask> {
  if (task.status !== "running" || activeTasks.has(task.id)) return task;
  const next: AiQuizTask = {
    ...task,
    status: "paused",
    updatedAt: Date.now(),
    error: "上次任务因页面关闭而中断，已完成结果保留，可从剩余项目恢复",
    items: task.items.map((item) => item.status === "running" ? { ...item, status: "queued", error: "请求已中断，等待恢复" } : item),
  };
  await writeTask(next);
  return next;
}

export async function getAiQuizTask(id: string): Promise<AiQuizTask | null> {
  const task = await readTask(id);
  return task ? normalizeInterruptedTask(task) : null;
}

export async function listAiQuizTasks(): Promise<AiQuizTask[]> {
  try {
    const allKeys = (await keys(store)).filter((key): key is string => typeof key === "string" && key.startsWith(PREFIX));
    const tasks = await Promise.all(allKeys.map((key) => get<AiQuizTask>(key, store)));
    const normalized = await Promise.all((tasks.filter((task): task is AiQuizTask => Boolean(task))).map(normalizeInterruptedTask));
    return normalized.sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
  } catch {
    return [];
  }
}

export async function deleteAiQuizTask(id: string): Promise<void> {
  if (activeTasks.has(id)) throw new Error("请先取消正在运行的任务");
  await del(taskKey(id), store);
}

export async function pauseAiQuizTask(id: string): Promise<AiQuizTask> {
  activeTasks.get(id)?.controller.abort();
  return mutateTask(id, (task) => task.status === "running" || task.status === "queued"
    ? { ...task, status: "paused", error: "已暂停，当前请求结束后不再开始新请求" }
    : task);
}

export async function cancelAiQuizTask(id: string): Promise<AiQuizTask> {
  activeTasks.get(id)?.controller.abort();
  return mutateTask(id, (task) => task.status === "running" || task.status === "queued" || task.status === "paused"
    ? { ...task, status: "cancelled", error: "任务已取消，已生成候选仍保留" }
    : task);
}

/** 显式重试失败项或部分成功项；只补候选字典中仍缺少的子型。 */
export async function retryAiQuizTask(id: string, indexes?: number[]): Promise<AiQuizTask> {
  if (activeTasks.has(id)) throw new Error("任务正在运行，请先暂停");
  const selected = indexes ? new Set(indexes) : null;
  return mutateTask(id, (task) => {
    if (task.status === "running" || task.status === "queued") return task;
    let changed = false;
    const items = task.items.map((item, index) => {
      if (selected && !selected.has(index)) return item;
      if (item.status !== "failed" && item.status !== "partial" && item.status !== "queued") return item;
      changed = true;
      return { ...item, status: "queued" as const, attempts: 0, error: undefined };
    });
    return changed ? { ...task, items, status: "queued", error: undefined, requestsUsed: 0 } : task;
  });
}

async function runTask(id: string, source: LookupSourceConfig, controller: AbortController): Promise<AiQuizTask> {
  let consecutiveFailures = 0;
  try {
    for (;;) {
      const current = await getAiQuizTask(id);
      if (!current || current.status !== "running") break;
      if (!browserCanStartRequest()) {
        await mutateTask(id, (task) => ({ ...task, status: "paused", error: "页面不可见或当前离线，已暂停新请求" }));
        break;
      }
      const index = current.items.findIndex((item) => item.status === "queued" || item.status === "running");
      if (index < 0) {
        await mutateTask(id, (task) => ({ ...task, status: "completed", error: undefined }));
        break;
      }
      const item = current.items[index];
      if (item.status === "running") {
        await mutateTask(id, (task) => ({
          ...task,
          items: task.items.map((entry, itemIndex) => itemIndex === index
            ? { ...entry, status: "queued", error: "上次请求未完成，已放回队列" }
            : entry),
        }));
        continue;
      }
      const kinds = pendingKinds(item);
      if (!kinds.length) {
        await mutateTask(id, (task) => ({
          ...task,
          items: task.items.map((entry, itemIndex) => itemIndex === index ? { ...entry, status: "skipped" } : entry),
        }));
        continue;
      }
      if ((current.requestsUsed ?? 0) >= AI_QUIZ_MAX_REQUESTS) {
        await mutateTask(id, (task) => ({ ...task, status: "paused", error: `已达到本任务 ${AI_QUIZ_MAX_REQUESTS} 次请求上限` }));
        break;
      }
      if (source.kind !== "ai" || !source.enabled || source.id !== current.sourceId || source.config.model?.trim() !== current.model) {
        await mutateTask(id, (task) => ({ ...task, status: "paused", error: "AI 数据源已停用、已更换或模型不匹配，请检查后恢复" }));
        break;
      }
      const runtime = await withSourceCredentials(source);
      if (!runtime.config.baseUrl?.trim()) {
        await mutateTask(id, (task) => ({ ...task, status: "paused", error: "AI 数据源缺少 Base URL，请配置后恢复" }));
        break;
      }
      const budget = await getAiQuizBudgetStatus();
      if (budget.cooldownUntil || budget.remaining <= 0) {
        await mutateTask(id, (task) => ({
          ...task,
          status: "paused",
          error: budget.cooldownUntil
            ? `请求冷却中，${new Date(budget.cooldownUntil).toLocaleTimeString("zh-CN")} 后可恢复`
            : `本小时请求预算已用完，${new Date(budget.resetAt).toLocaleTimeString("zh-CN")} 后重置`,
        }));
        break;
      }
      await mutateTask(id, (task) => ({
        ...task,
        items: task.items.map((entry, itemIndex) => itemIndex === index
          ? { ...entry, status: "running", attempts: entry.attempts + 1, error: undefined }
          : entry),
      }));
      const reserved = await reserveAiQuizRequest("batch", current.model);
      if (!reserved) {
        await mutateTask(id, (task) => ({
          ...task,
          status: "paused",
          error: "请求预算或冷却状态刚刚发生变化，任务已暂停",
          items: task.items.map((entry, itemIndex) => itemIndex === index ? { ...entry, status: "queued" } : entry),
        }));
        break;
      }
      await mutateTask(id, (task) => ({ ...task, requestsUsed: (task.requestsUsed ?? 0) + 1 }));
      const startedAt = Date.now();
      try {
        const generated = await generateAiQuizBatch(item.request, kinds, {
          baseUrl: runtime.config.baseUrl,
          apiKey: runtime.config.apiKey,
          model: current.model,
        }, { signal: controller.signal, timeoutMs: 90_000 });
        await finishAiQuizRequest(reserved.usageId, {
          status: generated.candidates.length ? "success" : "failed",
          durationMs: Date.now() - startedAt,
          ...generated.usage,
        });
        const remaining = kinds.length - generated.candidates.length;
        consecutiveFailures = remaining === kinds.length ? consecutiveFailures + 1 : 0;
        await mutateTask(id, (task) => ({
          ...task,
          items: task.items.map((entry, itemIndex) => {
            if (itemIndex !== index) return entry;
            const candidateKeys = [...new Set([...entry.candidateKeys, ...generated.candidates.map((candidate) => candidate.key)])];
            const stillMissing = entry.kinds.filter((kind) => !candidateKeys.includes(aiQuizSemanticKey(entry.request, kind)));
            return {
              ...entry,
              candidateKeys,
              status: stillMissing.length ? "partial" : "success",
              error: generated.failures.length ? generated.failures.map((failure) => `${failure.kind}：${failure.error}`).join("；") : undefined,
            };
          }),
        }));
      } catch (error) {
        const cancelled = controller.signal.aborted;
        await finishAiQuizRequest(reserved.usageId, {
          status: cancelled ? "cancelled" : "failed",
          durationMs: Date.now() - startedAt,
        });
        const message = error instanceof Error ? error.message : "生成失败";
        if (cancelled) {
          await mutateTask(id, (task) => ({
            ...task,
            items: task.items.map((entry, itemIndex) => itemIndex === index ? { ...entry, status: "queued", error: "请求已取消，等待恢复" } : entry),
          }));
          break;
        }
        if (error instanceof LookupError && error.status === 429) {
          const until = Date.now() + (error.retryAfterMs ?? 60_000);
          await setAiQuizCooldown(until);
          await mutateTask(id, (task) => ({
            ...task,
            status: "paused",
            error: `服务商限流，${new Date(until).toLocaleTimeString("zh-CN")} 后可恢复`,
            items: task.items.map((entry, itemIndex) => itemIndex === index ? { ...entry, status: "queued", error: message } : entry),
          }));
          break;
        }
        consecutiveFailures += 1;
        const retryOnce = isTemporaryRequestError(error) && item.attempts <= 1;
        await mutateTask(id, (task) => ({
          ...task,
          items: task.items.map((entry, itemIndex) => itemIndex === index
            ? { ...entry, status: retryOnce ? "queued" : "failed", error: retryOnce ? `临时失败，将自动重试一次：${message}` : message }
            : entry),
        }));
        if (consecutiveFailures >= 3) {
          const until = Date.now() + 5 * 60_000;
          await setAiQuizCooldown(until);
          await mutateTask(id, (task) => ({ ...task, status: "paused", error: `连续失败，已暂停 5 分钟；${new Date(until).toLocaleTimeString("zh-CN")} 后可恢复` }));
          break;
        }
      }
    }
  } catch (error) {
    await mutateTask(id, (task) => task.status === "cancelled" || task.status === "paused"
      ? task
      : { ...task, status: "paused", error: error instanceof Error ? error.message : "任务执行失败" });
  }
  const finalTask = await getAiQuizTask(id);
  if (!finalTask) throw new Error("生成任务不存在或已删除");
  return finalTask;
}

/** 同一页面内同任务单飞；不同批量任务全局串行。 */
export function startAiQuizTask(id: string, source: LookupSourceConfig): Promise<AiQuizTask> {
  const active = activeTasks.get(id);
  if (active) return active.promise;
  if (activeTasks.size) return Promise.reject(new Error("已有批量任务正在运行，请先暂停或取消"));
  const controller = new AbortController();
  const promise = (async () => {
    const current = await getAiQuizTask(id);
    if (!current) throw new Error("生成任务不存在或已删除");
    if (current.status === "completed" || current.status === "cancelled") return current;
    await mutateTask(id, (task) => ({ ...task, status: "running", error: undefined }));
    return runTask(id, source, controller);
  })().finally(() => {
    const active = activeTasks.get(id);
    if (active?.controller === controller) activeTasks.delete(id);
  });
  activeTasks.set(id, { controller, promise });
  return promise;
}

export function isAiQuizTaskRunning(id: string): boolean {
  return activeTasks.has(id);
}
