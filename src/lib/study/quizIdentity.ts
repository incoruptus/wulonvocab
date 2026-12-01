import type { Entry } from "../types";
import { firstDefinition, firstTranslation } from "./quiz";

export interface QuizSenseAnchor {
  word: string;
  pos: string;
  translation?: string;
  definition?: string;
}

export function normalizeQuizWord(value: string): string {
  return value.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
}

export function normalizeQuizPos(value: string): string {
  return value.normalize("NFKC").trim().toLowerCase().replace(/[^a-z]/g, "");
}

export function normalizeQuizSenseText(value: string | undefined): string {
  return (value ?? "").normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
}

/** 双 32 位 FNV-1a，输出稳定的 16 位十六进制身份前缀。仅用于本机匹配，不是安全摘要。 */
function stableHash(value: string): string {
  let first = 2166136261;
  let second = 2246822507;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    first = Math.imul(first ^ code, 16777619);
    second = Math.imul(second ^ code, 3266489909);
  }
  return `${(first >>> 0).toString(16).padStart(8, "0")}${(second >>> 0).toString(16).padStart(8, "0")}`;
}

export function quizSenseKey(anchor: QuizSenseAnchor): string {
  return [
    normalizeQuizWord(anchor.word),
    normalizeQuizPos(anchor.pos),
    normalizeQuizSenseText(anchor.translation),
    normalizeQuizSenseText(anchor.definition),
  ].join("\u001f");
}

/**
 * 稳定义项 ID 由词头、词性与中英文义项快照推导。
 * 缺少义项时仍可生成保守身份，但公共发布与精确覆盖要求至少有一个义项快照。
 */
export function quizSenseId(anchor: QuizSenseAnchor): string {
  return `sense-v1-${stableHash(quizSenseKey(anchor))}`;
}

export function quizSenseAnchorOf(entry: Entry): QuizSenseAnchor {
  const translation = firstTranslation(entry);
  const definition = firstDefinition(entry);
  return {
    word: entry.headword,
    pos: translation?.pos || definition?.pos || "",
    translation: translation?.text,
    definition: definition?.text,
  };
}

export function quizSenseAnchorMatches(left: QuizSenseAnchor, right: QuizSenseAnchor): boolean {
  if (normalizeQuizWord(left.word) !== normalizeQuizWord(right.word)) return false;
  if (normalizeQuizPos(left.pos) !== normalizeQuizPos(right.pos)) return false;
  const leftTranslation = normalizeQuizSenseText(left.translation);
  const rightTranslation = normalizeQuizSenseText(right.translation);
  const leftDefinition = normalizeQuizSenseText(left.definition);
  const rightDefinition = normalizeQuizSenseText(right.definition);
  if (leftTranslation && rightTranslation && leftTranslation !== rightTranslation) return false;
  if (leftDefinition && rightDefinition && leftDefinition !== rightDefinition) return false;
  return true;
}

export function hasQuizSenseSnapshot(anchor: QuizSenseAnchor): boolean {
  return Boolean(normalizeQuizSenseText(anchor.translation) || normalizeQuizSenseText(anchor.definition));
}
