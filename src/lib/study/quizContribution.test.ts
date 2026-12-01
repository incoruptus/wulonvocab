import { describe, expect, it } from "vitest";
import { buildPublicQuizBankFile } from "./quizBank";
import {
  addQuizContributionReport,
  applyPersonalQuizContributionEdit,
  mergePersonalQuizContributionData,
  normalizePersonalQuizContribution,
  quizContributionContentHash,
  quizContributionHasLocalChanges,
  transitionQuizContribution,
  type QuizContribution,
} from "./quizContribution";
import { SAMPLE_QUIZ_QUESTIONS } from "./sampleQuizBank";
import type { PersonalQuizQuestion } from "./quizBank";

const now = "2026-11-27T10:00:00.000Z";

function question(patch: Partial<PersonalQuizQuestion> = {}): PersonalQuizQuestion {
  return { ...SAMPLE_QUIZ_QUESTIONS[0], id: "q-cairn", updatedAt: 100, ...patch };
}

describe("逐题贡献状态", () => {
  it("旧个人题规范为仅自己与 revision 1，不改变题目内容", () => {
    const original = question();
    const normalized = normalizePersonalQuizContribution(original);
    expect(normalized.contribution).toEqual({ status: "private", revision: 1 });
    expect(normalized.options).toEqual(original.options);
    expect(normalized.updatedAt).toBe(original.updatedAt);
  });

  it("内容编辑递增本机 revision，举报记录不递增内容 revision", () => {
    const before = question({ contribution: { status: "private", revision: 3 } });
    const unchanged = applyPersonalQuizContributionEdit(before, before);
    expect(unchanged.contribution?.revision).toBe(3);
    const edited = applyPersonalQuizContributionEdit(before, {
      ...before,
      options: before.options.map((option, index) => index === 0 ? { ...option, text: `${option.text}！` } : option),
    });
    expect(edited.contribution?.revision).toBe(4);
    const reported = addQuizContributionReport(edited, { id: "r1", kind: "correction", reason: "选项需要复核", at: 200 });
    expect(reported.contribution?.revision).toBe(4);
    expect(reported.reports?.[0]).toMatchObject({ id: "r1", status: "ready", questionRevision: 4 });
  });

  it("公开状态只能前进，已发布可停止后续同步但不能退回仅自己", () => {
    const privateState: QuizContribution = { status: "private", revision: 1 };
    expect(() => transitionQuizContribution(privateState, "stopped")).toThrow("仅自己");
    const state = transitionQuizContribution(privateState, "published", {
      publicId: "public-q",
      publicRevision: 1,
      publishedAt: now,
      snapshotHash: "0123456789abcdef",
    });
    expect(state.status).toBe("published");
    expect(() => transitionQuizContribution(state, "private")).toThrow("不能");
    expect(transitionQuizContribution(state, "stopped").status).toBe("stopped");
    expect(() => transitionQuizContribution(transitionQuizContribution(state, "stopped"), "published")).toThrow("不能");
  });

  it("已发布快照与个人编辑分离，能识别发布后的本地修改", () => {
    const base = question();
    const state = transitionQuizContribution({ status: "private", revision: 1 }, "published", {
      publicId: "public-q",
      publicRevision: 1,
      publishedAt: now,
      snapshotHash: quizContributionContentHash(base),
    });
    const accepted = question({ contribution: state });
    expect(quizContributionHasLocalChanges(accepted)).toBe(false);
    const edited = applyPersonalQuizContributionEdit(accepted, { ...accepted, pos: "adj." });
    expect(edited.contribution).toMatchObject({ status: "published", revision: 2, publicRevision: 1 });
    expect(quizContributionHasLocalChanges(edited)).toBe(true);
  });

  it("合并保留更高级公开状态，并按 ID 合并两端举报记录", () => {
    const left = question({
      contribution: { status: "stopped", revision: 4 },
      reports: [{ id: "r-left", kind: "correction", reason: "左侧纠错", status: "ready", questionRevision: 3, at: 300 }],
      updatedAt: 100,
    });
    const right = question({
      contribution: { status: "private", revision: 5 },
      reports: [{ id: "r-right", kind: "withdrawal", reason: "右侧撤回", status: "draft", questionRevision: 5, at: 400 }],
      updatedAt: 500,
    });
    const merged = mergePersonalQuizContributionData(left, right);
    expect(merged.contribution).toEqual({ status: "stopped", revision: 5 });
    expect(merged.reports?.map((report) => report.id)).toEqual(["r-right", "r-left"]);
  });

  it("生成公共文件时排除已停止后续同步的题", () => {
    const included = question({
      id: "q-included",
      reports: [{ id: "r-private", kind: "correction", reason: "私人纠错原因", status: "ready", questionRevision: 1, at: 100 }],
    });
    const stopped = question({ id: "q-stopped", contribution: { status: "stopped", revision: 2 } });
    const file = buildPublicQuizBankFile([included, stopped]);
    expect(file.questions.map((item) => item.id)).toEqual(["personal:q-included"]);
    const text = JSON.stringify(file);
    expect(text).not.toContain("私人纠错原因");
    expect(text).not.toContain("contribution");
    expect(text).not.toContain("reports");
  });
});
