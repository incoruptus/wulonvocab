import type { PersonalQuizQuestion } from "./quizBank";

/** 逐题公开状态。停止后续同步后不允许重新改为仅自己或已发布。 */
export type QuizPublicationStatus = "private" | "published" | "stopped";
export type QuizContributionReportKind = "correction" | "withdrawal";
export type QuizContributionReportStatus = "draft" | "ready" | "submitted" | "resolved";

export interface QuizContribution {
  status: QuizPublicationStatus;
  /** 本机内容修订号；只随题目内容变化递增，不随举报或公开状态变化递增。 */
  revision: number;
  /** 公共端已接受的修订号；个人编辑不会自动推进它。 */
  publicRevision?: number;
  publicId?: string;
  publishedAt?: string;
  /** 公共接受时的内容快照指纹，用于识别发布后仍有本地修改。 */
  snapshotHash?: string;
  sourceUrl?: string;
}

export interface QuizContributionReport {
  id: string;
  kind: QuizContributionReportKind;
  reason: string;
  status: QuizContributionReportStatus;
  /** 举报所针对的个人题修订号。 */
  questionRevision: number;
  publicId?: string;
  at: number;
}

export interface QuizPublicationDetails {
  publicId: string;
  publicRevision: number;
  publishedAt: string;
  snapshotHash: string;
  sourceUrl?: string;
}

const STATUS_RANK: Record<QuizPublicationStatus, number> = { private: 0, published: 1, stopped: 2 };
const REPORT_STATUSES: QuizContributionReportStatus[] = ["draft", "ready", "submitted", "resolved"];
const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));
const isRevision = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 1;
const clean = (value: unknown, max = 500): string => typeof value === "string" ? value.trim().slice(0, max) : "";

function safeSourceUrl(value: unknown): string | undefined {
  const raw = clean(value, 2000);
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && !url.username && !url.password ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

/** 双 32 位 FNV-1a，仅用于识别本机内容快照，不作为安全摘要。 */
export function quizContributionContentHash(question: Pick<PersonalQuizQuestion,
  "word" | "pos" | "kind" | "options" | "correctIndex" | "hideWord" | "clue" | "translation" | "definition" | "source" | "sharedId"
>): string {
  const material = JSON.stringify({
    word: question.word,
    pos: question.pos,
    kind: question.kind,
    options: question.options.map((option) => ({ text: option.text, correct: option.correct, role: option.role, note: option.note ?? "" })),
    correctIndex: question.correctIndex,
    hideWord: question.hideWord,
    clue: question.clue ?? "",
    translation: question.translation ?? "",
    definition: question.definition ?? "",
    source: question.source ?? "",
    sharedId: question.sharedId ?? "",
  });
  let first = 2166136261;
  let second = 2246822507;
  for (let index = 0; index < material.length; index += 1) {
    const code = material.charCodeAt(index);
    first = Math.imul(first ^ code, 16777619);
    second = Math.imul(second ^ code, 3266489909);
  }
  return `${(first >>> 0).toString(16).padStart(8, "0")}${(second >>> 0).toString(16).padStart(8, "0")}`;
}

export function normalizeQuizContribution(value: unknown): QuizContribution {
  const raw = isRecord(value) ? value : {};
  const status: QuizPublicationStatus = raw.status === "published" || raw.status === "stopped" ? raw.status : "private";
  const contribution: QuizContribution = {
    status,
    revision: isRevision(raw.revision) ? raw.revision : 1,
  };
  if (isRevision(raw.publicRevision)) contribution.publicRevision = raw.publicRevision;
  const publicId = clean(raw.publicId, 200);
  if (publicId) contribution.publicId = publicId;
  const publishedAt = clean(raw.publishedAt, 100);
  if (publishedAt && Number.isFinite(Date.parse(publishedAt))) contribution.publishedAt = publishedAt;
  const snapshotHash = clean(raw.snapshotHash, 32);
  if (/^[a-f0-9]{16}$/.test(snapshotHash)) contribution.snapshotHash = snapshotHash;
  const sourceUrl = safeSourceUrl(raw.sourceUrl);
  if (sourceUrl) contribution.sourceUrl = sourceUrl;
  return contribution;
}

export function normalizeQuizContributionReport(value: unknown): QuizContributionReport | null {
  if (!isRecord(value)) return null;
  const id = clean(value.id, 200);
  const reason = clean(value.reason);
  if (!id || !reason || (value.kind !== "correction" && value.kind !== "withdrawal")) return null;
  if (!REPORT_STATUSES.includes(value.status as QuizContributionReportStatus)) return null;
  if (!isRevision(value.questionRevision) || typeof value.at !== "number" || !Number.isFinite(value.at)) return null;
  const publicId = clean(value.publicId, 200);
  return {
    id,
    kind: value.kind,
    reason,
    status: value.status as QuizContributionReportStatus,
    questionRevision: value.questionRevision,
    ...(publicId ? { publicId } : {}),
    at: value.at,
  };
}

export function normalizeQuizContributionReports(value: unknown): QuizContributionReport[] {
  if (!Array.isArray(value)) return [];
  const byId = new Map<string, QuizContributionReport>();
  for (const item of value) {
    const report = normalizeQuizContributionReport(item);
    if (report) byId.set(report.id, report);
  }
  return [...byId.values()].sort((a, b) => b.at - a.at || a.id.localeCompare(b.id)).slice(0, 50);
}

export function mergeQuizContribution(left: QuizContribution, right: QuizContribution): QuizContribution {
  const a = normalizeQuizContribution(left);
  const b = normalizeQuizContribution(right);
  const advanced = STATUS_RANK[a.status] >= STATUS_RANK[b.status] ? a : b;
  const publicSource = (b.publicRevision ?? 0) > (a.publicRevision ?? 0)
    || ((b.publicRevision ?? 0) === (a.publicRevision ?? 0) && (b.publishedAt ?? "") > (a.publishedAt ?? "")) ? b : a;
  return {
    status: advanced.status,
    revision: Math.max(a.revision, b.revision),
    ...(publicSource.publicRevision ? { publicRevision: publicSource.publicRevision } : {}),
    ...(publicSource.publicId ? { publicId: publicSource.publicId } : {}),
    ...(publicSource.publishedAt ? { publishedAt: publicSource.publishedAt } : {}),
    ...(publicSource.snapshotHash ? { snapshotHash: publicSource.snapshotHash } : {}),
    ...(publicSource.sourceUrl ? { sourceUrl: publicSource.sourceUrl } : {}),
  };
}

/** 状态只能前进；已发布可继续记录更高公共 revision，但不能再回到仅自己。 */
export function transitionQuizContribution(
  current: QuizContribution,
  target: QuizPublicationStatus,
  details: Partial<QuizPublicationDetails> = {},
): QuizContribution {
  const from = normalizeQuizContribution(current);
  if (STATUS_RANK[target] < STATUS_RANK[from.status]) throw new Error("公开状态不能从已发布或停止后续同步退回仅自己");
  if (target === "private") return from;
  if (target === "stopped") {
    if (from.status === "private") throw new Error("仅自己的题目不能直接停止后续同步");
    return { ...from, status: "stopped" };
  }
  if (target === "published") {
    if (!details.publicId || !isRevision(details.publicRevision) || !details.publishedAt || !Number.isFinite(Date.parse(details.publishedAt)) || !/^[a-f0-9]{16}$/.test(details.snapshotHash ?? "")) {
      throw new Error("已发布状态需要公共 ID、公共 revision、发布时间与内容快照");
    }
    return {
      ...from,
      status: "published",
      publicId: details.publicId.trim().slice(0, 200),
      publicRevision: details.publicRevision,
      publishedAt: details.publishedAt,
      snapshotHash: details.snapshotHash,
      ...(safeSourceUrl(details.sourceUrl) ? { sourceUrl: safeSourceUrl(details.sourceUrl) } : {}),
    };
  }
  return from;
}

export function quizContributionHasLocalChanges(question: PersonalQuizQuestion): boolean {
  const contribution = normalizeQuizContribution(question.contribution);
  return Boolean(contribution.snapshotHash && contribution.snapshotHash !== quizContributionContentHash(question));
}

export type NormalizedPersonalQuizQuestion = PersonalQuizQuestion & { contribution: QuizContribution };

export function normalizePersonalQuizContribution(question: PersonalQuizQuestion): NormalizedPersonalQuizQuestion {
  const reports = normalizeQuizContributionReports(question.reports);
  return {
    ...question,
    contribution: normalizeQuizContribution(question.contribution),
    ...(reports.length ? { reports } : {}),
  };
}

/** 保存个人题时以已有公开状态为真源，避免编辑表单或旧数据把状态倒退。 */
export function applyPersonalQuizContributionEdit(previous: PersonalQuizQuestion | undefined, next: PersonalQuizQuestion): PersonalQuizQuestion {
  const normalized = normalizePersonalQuizContribution(next);
  if (!previous) return normalized;
  const before = normalizePersonalQuizContribution(previous);
  const changed = quizContributionContentHash(before) !== quizContributionContentHash(normalized);
  return {
    ...normalized,
    contribution: { ...before.contribution, revision: before.contribution.revision + (changed ? 1 : 0) },
    ...(before.reports?.length ? { reports: before.reports } : {}),
  };
}

export function mergePersonalQuizContributionData(left: PersonalQuizQuestion, right: PersonalQuizQuestion): PersonalQuizQuestion {
  const newer = right.updatedAt > left.updatedAt ? right : left;
  const a = normalizePersonalQuizContribution(left);
  const b = normalizePersonalQuizContribution(right);
  const reports = normalizeQuizContributionReports([...(a.reports ?? []), ...(b.reports ?? [])]);
  return {
    ...newer,
    contribution: mergeQuizContribution(a.contribution, b.contribution),
    ...(reports.length ? { reports } : {}),
  };
}

export function addQuizContributionReport(
  question: PersonalQuizQuestion,
  input: { id: string; kind: QuizContributionReportKind; reason: string; at: number },
): PersonalQuizQuestion {
  const normalized = normalizePersonalQuizContribution(question);
  const reason = clean(input.reason);
  if (!reason) throw new Error("请填写举报或纠错原因");
  const report = normalizeQuizContributionReport({
    ...input,
    status: "ready",
    questionRevision: normalized.contribution.revision,
    ...(normalized.contribution.publicId ? { publicId: normalized.contribution.publicId } : {}),
  });
  if (!report) throw new Error("举报记录无效");
  return {
    ...normalized,
    reports: normalizeQuizContributionReports([report, ...(normalized.reports ?? [])]),
  };
}
