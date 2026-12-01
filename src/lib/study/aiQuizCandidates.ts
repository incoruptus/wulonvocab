import { createStore, del, get, keys, set } from "idb-keyval";
import type { ChoiceQuizKind } from "./types";
import {
  AI_QUIZ_MAX_CANDIDATES,
  AI_QUIZ_PROMPT_VERSION,
  type AiQuizCandidateRecord,
  type AiQuizRequest,
} from "./aiQuizTypes";

const store = createStore("wulonvocab-ai-quiz-v1", "kv");
const PREFIX = "candidate:";

function stableValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableValue);
  if (value && typeof value === "object") {
    const input = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(input).sort()) {
      if (input[key] !== undefined) out[key] = stableValue(input[key]);
    }
    return out;
  }
  return value;
}

function hashText(text: string): string {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

/** 业务语义身份不包含模型或 Base URL；切换模型仍优先复用已有合格候选。 */
export function aiQuizSemanticKey(request: AiQuizRequest, kind: ChoiceQuizKind): string {
  const candidates = request.candidates
    .map((item) => ({ word: item.word.trim().toLowerCase(), pos: item.pos.trim().toLowerCase(), translation: item.translation?.trim() ?? "", definition: item.definition?.trim() ?? "" }))
    .sort((a, b) => a.word.localeCompare(b.word));
  return `aiq:${hashText(JSON.stringify(stableValue({
    promptVersion: AI_QUIZ_PROMPT_VERSION,
    word: request.target.word.trim().toLowerCase(),
    pos: request.target.pos.trim().toLowerCase(),
    kind,
    translation: request.target.translation?.trim() ?? "",
    definition: request.target.definition?.trim() ?? "",
    candidates,
  })))}`;
}

export async function readAiQuizCandidate(key: string): Promise<AiQuizCandidateRecord | null> {
  try {
    return await get<AiQuizCandidateRecord>(`${PREFIX}${key}`, store) ?? null;
  } catch {
    return null;
  }
}

export async function writeAiQuizCandidate(candidate: AiQuizCandidateRecord): Promise<void> {
  try {
    await set(`${PREFIX}${candidate.key}`, candidate, store);
    const allKeys = (await keys(store)).filter((item): item is string => typeof item === "string" && item.startsWith(PREFIX));
    if (allKeys.length <= AI_QUIZ_MAX_CANDIDATES) return;
    const records = await Promise.all(allKeys.map(async (key) => ({ key, record: await get<AiQuizCandidateRecord>(key, store) })));
    const oldest = records
      .filter((item) => item.record && !item.record.ignored)
      .sort((a, b) => (a.record?.updatedAt ?? 0) - (b.record?.updatedAt ?? 0))
      .slice(0, allKeys.length - AI_QUIZ_MAX_CANDIDATES);
    await Promise.all(oldest.map((item) => del(item.key, store)));
  } catch {
    /* 候选写入失败不阻塞已完成的请求，界面会显示未保存 */
  }
}

export async function listAiQuizCandidates(): Promise<AiQuizCandidateRecord[]> {
  try {
    const allKeys = (await keys(store)).filter((item): item is string => typeof item === "string" && item.startsWith(PREFIX));
    const records = await Promise.all(allKeys.map((key) => get<AiQuizCandidateRecord>(key, store)));
    return records
      .filter((item): item is AiQuizCandidateRecord => Boolean(item))
      .sort((a, b) => b.updatedAt - a.updatedAt || a.key.localeCompare(b.key));
  } catch {
    return [];
  }
}

export async function ignoreAiQuizCandidate(key: string): Promise<void> {
  const candidate = await readAiQuizCandidate(key);
  if (!candidate) return;
  await writeAiQuizCandidate({ ...candidate, ignored: true, updatedAt: Date.now() });
}

export async function clearAiQuizCandidates(): Promise<void> {
  try {
    const allKeys = await keys(store);
    await Promise.all(allKeys
      .filter((item): item is string => typeof item === "string" && item.startsWith(PREFIX))
      .map((key) => del(key, store)));
  } catch {
    /* ignore */
  }
}
