import type { QuizOption, QuizQuestion } from "./quiz";
import type { ChoiceQuizKind } from "./types";
import {
  hasQuizSenseSnapshot,
  normalizeQuizPos,
  normalizeQuizSenseText,
  normalizeQuizWord,
  quizSenseAnchorMatches,
  quizSenseId,
  type QuizSenseAnchor,
} from "./quizIdentity";

export const PUBLIC_QUIZ_SCHEMA_VERSION = 2 as const;
export const PUBLIC_QUIZ_FORMAT = "wulonvocab-public-quiz-bank" as const;

export interface PublicQuizAttribution {
  author: string;
  license: "CC0-1.0" | "CC-BY-4.0";
  displayName?: string;
  githubLogin?: string;
  githubId?: string;
}

export interface PublicQuizQuestionV2 extends QuizQuestion {
  id: string;
  senseId: string;
  revision: number;
  status: "approved" | "withdrawn";
  level: string;
  attribution: PublicQuizAttribution;
  updatedAt: string;
  translation?: string;
  definition?: string;
}

export interface PublicQuizWithdrawal {
  id: string;
  revision: number;
  at: string;
  reason?: string;
}

export interface PublicQuizBankFileV2 {
  format: typeof PUBLIC_QUIZ_FORMAT;
  schemaVersion: typeof PUBLIC_QUIZ_SCHEMA_VERSION;
  releaseId: string;
  previousReleaseId?: string;
  updatedAt: string;
  withdrawals: PublicQuizWithdrawal[];
  questions: PublicQuizQuestionV2[];
}

export interface PublicQuizReleaseFile {
  id: string;
  url: string;
  sha256: string;
  questionCount: number;
  wordCount: number;
}

export interface PublicQuizManifestV2 {
  format: typeof PUBLIC_QUIZ_FORMAT;
  schemaVersion: typeof PUBLIC_QUIZ_SCHEMA_VERSION;
  releaseId: string;
  previousReleaseId?: string;
  updatedAt: string;
  files: PublicQuizReleaseFile[];
  /** 规范词头到文件 ID 的索引；分片清单必须提供，才能按词无扫描读取。 */
  index: Record<string, string>;
  withdrawals: PublicQuizWithdrawal[];
  questionCount: number;
  wordCount: number;
}

export interface PublicQuizSourceQuestion extends QuizQuestion {
  id: string;
  updatedAt: number;
  translation?: string;
  definition?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function isKind(value: unknown): value is ChoiceQuizKind {
  return value === "word2def" || value === "def2word" || value === "zh2word" || value === "word2zh";
}

function isOptions(value: unknown): value is QuizOption[] {
  return Array.isArray(value) && value.length === 4 && value.every((item) => isRecord(item)
    && typeof item.text === "string"
    && typeof item.correct === "boolean"
    && (item.role === "correct" || item.role === "confusable" || item.role === "contrast"));
}

function isAttribution(value: unknown): value is PublicQuizAttribution {
  if (!isRecord(value)) return false;
  return typeof value.author === "string" && Boolean(value.author.trim())
    && (value.license === "CC0-1.0" || value.license === "CC-BY-4.0")
    && (value.displayName === undefined || typeof value.displayName === "string")
    && (value.githubLogin === undefined || typeof value.githubLogin === "string")
    && (value.githubId === undefined || typeof value.githubId === "string");
}

export function normalizePublicQuizQuestionV2(value: unknown): PublicQuizQuestionV2 | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== "string" || !value.id.trim()) return null;
  if (typeof value.senseId !== "string" || !value.senseId.trim()) return null;
  if (!Number.isInteger(value.revision) || Number(value.revision) < 1) return null;
  if (value.status !== "approved" && value.status !== "withdrawn") return null;
  if (typeof value.word !== "string" || !value.word.trim()) return null;
  if (typeof value.pos !== "string" || !isKind(value.kind)) return null;
  if (!isOptions(value.options) || !Number.isInteger(value.correctIndex)) return null;
  if (Number(value.correctIndex) < 0 || Number(value.correctIndex) > 3) return null;
  if (typeof value.hideWord !== "boolean") return null;
  if (typeof value.level !== "string" || !isAttribution(value.attribution)) return null;
  if (typeof value.updatedAt !== "string" || !Number.isFinite(Date.parse(value.updatedAt))) return null;
  if (value.translation !== undefined && typeof value.translation !== "string") return null;
  if (value.definition !== undefined && typeof value.definition !== "string") return null;
  return {
    ...value,
    id: value.id.trim(),
    senseId: value.senseId.trim(),
    revision: Number(value.revision),
    word: value.word.trim(),
    kind: value.kind,
    options: value.options.map((option) => ({ ...option })),
    correctIndex: Number(value.correctIndex),
    pos: value.pos.trim(),
    level: value.level.trim(),
    attribution: { ...value.attribution },
    updatedAt: value.updatedAt,
  } as PublicQuizQuestionV2;
}

export function publicQuizSenseAnchor(question: PublicQuizQuestionV2): QuizSenseAnchor {
  return {
    word: question.word,
    pos: question.pos,
    translation: question.translation,
    definition: question.definition,
  };
}

/** v2 必须同时匹配稳定身份与已有义项快照；不能用同词头冒充同一义项。 */
export function publicQuizSenseMatchesV2(question: PublicQuizQuestionV2, expected: QuizSenseAnchor): boolean {
  const actual = publicQuizSenseAnchor(question);
  return question.senseId === quizSenseId(expected)
    && quizSenseAnchorMatches(actual, expected)
    && hasQuizSenseSnapshot(actual)
    && hasQuizSenseSnapshot(expected);
}

export function isPublicQuizWithdrawal(value: unknown): value is PublicQuizWithdrawal {
  if (!isRecord(value)) return false;
  return typeof value.id === "string" && Boolean(value.id.trim())
    && Number.isInteger(value.revision) && Number(value.revision) >= 1
    && typeof value.at === "string" && Number.isFinite(Date.parse(value.at))
    && (value.reason === undefined || typeof value.reason === "string");
}

export function isPublicQuizBankFileV2(value: unknown): value is PublicQuizBankFileV2 {
  if (!isRecord(value)) return false;
  return value.format === PUBLIC_QUIZ_FORMAT
    && value.schemaVersion === PUBLIC_QUIZ_SCHEMA_VERSION
    && typeof value.releaseId === "string" && Boolean(value.releaseId.trim())
    && (value.previousReleaseId === undefined || (typeof value.previousReleaseId === "string" && Boolean(value.previousReleaseId.trim())))
    && typeof value.updatedAt === "string" && Number.isFinite(Date.parse(value.updatedAt))
    && Array.isArray(value.questions)
    && Array.isArray(value.withdrawals)
    && value.withdrawals.every(isPublicQuizWithdrawal);
}

export function isPublicQuizManifestV2(value: unknown): value is PublicQuizManifestV2 {
  if (!isRecord(value)) return false;
  if (value.format !== PUBLIC_QUIZ_FORMAT || value.schemaVersion !== PUBLIC_QUIZ_SCHEMA_VERSION) return false;
  if (typeof value.releaseId !== "string" || !value.releaseId.trim()) return false;
  if (typeof value.updatedAt !== "string" || !Number.isFinite(Date.parse(value.updatedAt))) return false;
  if (!Array.isArray(value.files) || !Array.isArray(value.withdrawals) || !value.withdrawals.every(isPublicQuizWithdrawal)) return false;
  const fileIds = new Set<string>();
  for (const file of value.files) {
    if (!isRecord(file)
      || typeof file.id !== "string" || !file.id.trim() || fileIds.has(file.id)
      || typeof file.url !== "string"
      || (() => { try { return new URL(file.url).protocol !== "https:"; } catch { return true; } })()
      || typeof file.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(file.sha256)
      || !Number.isInteger(file.questionCount) || Number(file.questionCount) < 0
      || !Number.isInteger(file.wordCount) || Number(file.wordCount) < 0) return false;
    fileIds.add(file.id);
  }
  if (!Number.isInteger(value.questionCount) || Number(value.questionCount) < 0) return false;
  if (!Number.isInteger(value.wordCount) || Number(value.wordCount) < 0) return false;
  if (value.previousReleaseId !== undefined && (typeof value.previousReleaseId !== "string" || !value.previousReleaseId.trim())) return false;
  if (!isRecord(value.index)) return false;
  return Object.entries(value.index).every(([word, id]) => Boolean(word.trim()) && typeof id === "string" && fileIds.has(id));
}

export function publicQuizWithdrawalIndex(withdrawals: PublicQuizWithdrawal[] | undefined): Map<string, number> {
  const index = new Map<string, number>();
  for (const item of withdrawals ?? []) index.set(item.id, Math.max(index.get(item.id) ?? 0, item.revision));
  return index;
}

/** 撤回对应版本及更旧版本；更高 revision 的已审核修订可以重新进入公共池。 */
export function isPublicQuizWithdrawn(index: ReadonlyMap<string, number>, id: string, revision: number): boolean {
  return revision <= (index.get(id) ?? 0);
}

export function publicQuizQuestionKey(question: Pick<PublicQuizQuestionV2, "word" | "pos" | "senseId" | "kind">): string {
  return [normalizeQuizWord(question.word), normalizeQuizPos(question.pos), question.senseId, question.kind].join("\u001f");
}

export function buildPublicQuizQuestionV2(
  question: PublicQuizSourceQuestion,
  anchor: QuizSenseAnchor,
  attribution: PublicQuizAttribution,
): PublicQuizQuestionV2 {
  const updatedAt = new Date(question.updatedAt).toISOString();
  return {
    word: question.word,
    kind: question.kind,
    options: question.options.map((option) => ({ ...option })),
    correctIndex: question.correctIndex,
    pos: question.pos,
    ...(question.clue !== undefined ? { clue: question.clue } : {}),
    hideWord: question.hideWord,
    ...(question.source !== undefined ? { source: question.source } : {}),
    ...(question.sharedId !== undefined ? { sharedId: question.sharedId } : {}),
    id: `personal:${question.id}`,
    senseId: quizSenseId(anchor),
    revision: 1,
    status: "approved",
    level: "B1",
    updatedAt,
    attribution,
    translation: normalizeQuizSenseText(anchor.translation),
    definition: normalizeQuizSenseText(anchor.definition),
  };
}

/** 规范化 JSON 的 SHA-256，键排序但保留数组顺序，用于不可变发布文件。 */
export async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (isRecord(value)) {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}
