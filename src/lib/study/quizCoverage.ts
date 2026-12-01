import type { Entry } from "../types";
import type { AiQuizCandidateRecord } from "./aiQuizTypes";
import { firstDefinition, firstTranslation, validateQuizQuestion } from "./quiz";
import {
  isPersonalQuizQuestion,
  type PersonalQuizQuestion,
  type PublicQuizCoverageSnapshot,
} from "./quizBank";
import {
  isPublicQuizWithdrawn,
  normalizePublicQuizQuestionV2,
  publicQuizSenseMatchesV2,
  publicQuizWithdrawalIndex,
  type PublicQuizQuestionV2,
} from "./publicQuizContract";
import {
  hasQuizSenseSnapshot,
  normalizeQuizWord,
  quizSenseAnchorMatches,
  quizSenseAnchorOf,
  quizSenseId,
} from "./quizIdentity";
import { quizSenseMatches } from "./quizSense";
import type { ChoiceQuizKind } from "./types";

export const QUIZ_COVERAGE_KINDS: ChoiceQuizKind[] = ["word2def", "def2word", "zh2word", "word2zh"];

export type PublicCoverageState = "covered" | "uncertain" | "missing" | "unavailable" | "disabled";

export interface QuizCoverageRow {
  entryId: string;
  word: string;
  pos: string;
  senseId: string;
  translation?: string;
  definition?: string;
  kind: ChoiceQuizKind;
  publicState: PublicCoverageState;
  publicQuestionId?: string;
  personal: boolean;
  candidate: boolean;
  toGenerate: boolean;
}

export interface QuizCoverageSummary {
  total: number;
  covered: number;
  uncertain: number;
  missing: number;
  unavailable: number;
  disabled: number;
  personalOnly: number;
  candidateReady: number;
  toGenerate: number;
  coveragePercent: number;
}

export interface QuizCoverageResult {
  rows: QuizCoverageRow[];
  summary: QuizCoverageSummary;
}

export interface QuizCoverageInput {
  entries: Entry[];
  kinds?: ChoiceQuizKind[];
  personalQuestions?: PersonalQuizQuestion[];
  candidates?: AiQuizCandidateRecord[];
  publicSnapshot?: PublicQuizCoverageSnapshot | null;
  reportedQuestionIds?: ReadonlySet<string>;
}

interface IndexedPublicQuestion {
  raw: Record<string, unknown>;
  normalized?: PublicQuizQuestionV2;
}

function expectation(entry: Entry, kind: ChoiceQuizKind) {
  const translation = firstTranslation(entry);
  const definition = firstDefinition(entry);
  return {
    word: entry.headword.trim(),
    pos: translation?.pos || definition?.pos || "",
    kind,
    translation: translation?.text,
    definition: definition?.text,
  };
}

function indexPublicQuestions(snapshot: PublicQuizCoverageSnapshot | null | undefined): Map<string, IndexedPublicQuestion[]> {
  const index = new Map<string, IndexedPublicQuestion[]>();
  if (!snapshot || snapshot.state === "error" || snapshot.state === "off") return index;
  const withdrawn = publicQuizWithdrawalIndex(snapshot.withdrawals);
  for (const value of snapshot.questions) {
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    const raw = value as Record<string, unknown>;
    if (typeof raw.word !== "string" || typeof raw.id !== "string") continue;
    const revision = typeof raw.revision === "number" ? raw.revision : typeof raw.version === "number" ? raw.version : 1;
    if (isPublicQuizWithdrawn(withdrawn, raw.id, revision)) continue;
    const key = normalizeQuizWord(raw.word);
    const list = index.get(key) ?? [];
    list.push({ raw, ...(snapshot.schemaVersion === 2 ? { normalized: normalizePublicQuizQuestionV2(raw) ?? undefined } : {}) });
    index.set(key, list);
  }
  for (const list of index.values()) {
    list.sort((left, right) => String(right.raw.updatedAt ?? "").localeCompare(String(left.raw.updatedAt ?? ""))
      || Number(right.normalized?.revision ?? right.raw.version ?? 0) - Number(left.normalized?.revision ?? left.raw.version ?? 0));
  }
  return index;
}

function publicStateFor(
  entry: Entry,
  kind: ChoiceQuizKind,
  candidates: IndexedPublicQuestion[],
  snapshot: PublicQuizCoverageSnapshot | null | undefined,
  reported: ReadonlySet<string>,
): Pick<QuizCoverageRow, "publicState" | "publicQuestionId"> {
  const expected = expectation(entry, kind);
  const anchor = quizSenseAnchorOf(entry);
  let uncertainId: string | undefined;
  for (const candidate of candidates) {
    const raw = candidate.raw;
    const approved = snapshot?.schemaVersion === 2 ? raw.status === "approved" : raw.status === undefined || raw.status === "approved";
    if (!approved || raw.kind !== kind || reported.has(String(raw.id))) continue;
    if (snapshot?.schemaVersion === 2) {
      if (!candidate.normalized || !publicQuizSenseMatchesV2(candidate.normalized, anchor)) continue;
    } else {
      const hasSnapshot = (typeof raw.translation === "string" && Boolean(raw.translation.trim()))
        || (typeof raw.definition === "string" && Boolean(raw.definition.trim()));
      if (hasSnapshot && !quizSenseAnchorMatches({
        word: expected.word,
        pos: expected.pos,
        translation: typeof raw.translation === "string" ? raw.translation : undefined,
        definition: typeof raw.definition === "string" ? raw.definition : undefined,
      }, anchor)) continue;
    }
    if (!validateQuizQuestion(raw, expected)) continue;
    if (snapshot?.schemaVersion === 2 || hasQuizSenseSnapshot({
      word: expected.word,
      pos: expected.pos,
      translation: typeof raw.translation === "string" ? raw.translation : undefined,
      definition: typeof raw.definition === "string" ? raw.definition : undefined,
    })) return { publicState: "covered", publicQuestionId: String(raw.id) };
    uncertainId ??= String(raw.id);
  }
  if (uncertainId) return { publicState: "uncertain", publicQuestionId: uncertainId };
  if (!snapshot) return { publicState: "unavailable" };
  if (snapshot.state === "off") return { publicState: "disabled" };
  if (snapshot.state === "error" || snapshot.state === "partial") return { publicState: "unavailable" };
  return { publicState: "missing" };
}

function hasPersonalQuestion(entry: Entry, kind: ChoiceQuizKind, questions: PersonalQuizQuestion[]): boolean {
  const expected = expectation(entry, kind);
  return questions.some((question) => isPersonalQuizQuestion(question)
    && normalizeQuizWord(question.word) === normalizeQuizWord(entry.headword)
    && question.kind === kind
    && quizSenseMatches(question, entry)
    && Boolean(validateQuizQuestion(question, expected)));
}

function hasCandidateQuestion(entry: Entry, kind: ChoiceQuizKind, candidates: AiQuizCandidateRecord[]): boolean {
  const expected = expectation(entry, kind);
  const anchor = quizSenseAnchorOf(entry);
  return candidates.some((candidate) => !candidate.ignored
    && candidate.question.kind === kind
    && normalizeQuizWord(candidate.target.word) === normalizeQuizWord(entry.headword)
    && quizSenseAnchorMatches(candidate.target, anchor)
    && hasQuizSenseSnapshot(candidate.target)
    && Boolean(validateQuizQuestion(candidate.question, expected)));
}

export function analyzeQuizCoverage(input: QuizCoverageInput): QuizCoverageResult {
  const kinds = input.kinds?.length ? input.kinds : QUIZ_COVERAGE_KINDS;
  const publicIndex = indexPublicQuestions(input.publicSnapshot);
  const reported = input.reportedQuestionIds ?? new Set<string>();
  const rows: QuizCoverageRow[] = [];
  for (const entry of input.entries) {
    const anchor = quizSenseAnchorOf(entry);
    for (const kind of kinds) {
      const publicState = publicStateFor(entry, kind, publicIndex.get(normalizeQuizWord(entry.headword)) ?? [], input.publicSnapshot, reported);
      const personal = hasPersonalQuestion(entry, kind, input.personalQuestions ?? []);
      const candidate = hasCandidateQuestion(entry, kind, input.candidates ?? []);
      rows.push({
        entryId: entry.id,
        word: entry.headword.trim(),
        pos: anchor.pos,
        senseId: quizSenseId(anchor),
        translation: anchor.translation,
        definition: anchor.definition,
        kind,
        ...publicState,
        personal,
        candidate,
        toGenerate: publicState.publicState === "missing" && !personal && !candidate,
      });
    }
  }
  const summary: QuizCoverageSummary = {
    total: rows.length,
    covered: rows.filter((row) => row.publicState === "covered").length,
    uncertain: rows.filter((row) => row.publicState === "uncertain").length,
    missing: rows.filter((row) => row.publicState === "missing").length,
    unavailable: rows.filter((row) => row.publicState === "unavailable").length,
    disabled: rows.filter((row) => row.publicState === "disabled").length,
    personalOnly: rows.filter((row) => row.publicState !== "covered" && row.personal).length,
    candidateReady: rows.filter((row) => row.publicState !== "covered" && row.candidate).length,
    toGenerate: rows.filter((row) => row.toGenerate).length,
    coveragePercent: 0,
  };
  const assessable = summary.covered + summary.uncertain + summary.missing;
  summary.coveragePercent = assessable ? Math.round(summary.covered / assessable * 100) : 0;
  return { rows, summary };
}
