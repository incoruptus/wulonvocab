import type { ChoiceQuizKind } from "./types";
import type { QuizQuestion } from "./quiz";

export const AI_QUIZ_PROMPT_VERSION = "wq-ai-batch-2026-11-26-v1";
export const AI_QUIZ_MAX_WORDS = 20;
export const AI_QUIZ_MAX_QUESTIONS = 40;
export const AI_QUIZ_MAX_REQUESTS = 20;
export const AI_QUIZ_DEFAULT_HOURLY_LIMIT = 30;
export const AI_QUIZ_MAX_CANDIDATES = 1000;

export interface AiQuizTarget {
  word: string;
  pos: string;
  translation?: string;
  definition?: string;
}

export interface AiQuizCandidateWord {
  word: string;
  pos: string;
  translation?: string;
  definition?: string;
}

export interface AiQuizRequest {
  target: AiQuizTarget;
  candidates: AiQuizCandidateWord[];
}

export interface AiQuizCandidateRecord {
  key: string;
  question: QuizQuestion;
  target: AiQuizTarget;
  promptVersion: string;
  model: string;
  createdAt: number;
  updatedAt: number;
  ignored?: boolean;
}

export type AiQuizTaskStatus = "queued" | "running" | "paused" | "completed" | "cancelled";
export type AiQuizTaskItemStatus = "queued" | "running" | "success" | "partial" | "failed" | "skipped";

export interface AiQuizTaskItem {
  request: AiQuizRequest;
  kinds: ChoiceQuizKind[];
  status: AiQuizTaskItemStatus;
  attempts: number;
  candidateKeys: string[];
  error?: string;
}

export interface AiQuizTask {
  id: string;
  name: string;
  status: AiQuizTaskStatus;
  mode: "missing" | "regenerate";
  items: AiQuizTaskItem[];
  model: string;
  sourceId: string;
  createdAt: number;
  updatedAt: number;
  requestsUsed?: number;
  error?: string;
}

export interface AiQuizUsage {
  id: string;
  startedAt: number;
  finishedAt?: number;
  status: "started" | "success" | "failed" | "cancelled";
  entry: "study" | "batch";
  model: string;
  durationMs?: number;
  inputTokens?: number;
  outputTokens?: number;
}

export interface AiQuizBudgetStatus {
  hourlyLimit: number;
  usedThisHour: number;
  remaining: number;
  resetAt: number;
  cooldownUntil: number;
}
