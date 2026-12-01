import { describe, expect, it } from "vitest";
import type { Entry, SenseItem } from "../types";
import { createSampleBook } from "../presets";
import type { AiQuizCandidateRecord } from "./aiQuizTypes";
import { buildPublicQuizQuestionV2, type PublicQuizQuestionV2 } from "./publicQuizContract";
import { quizSenseAnchorOf } from "./quizIdentity";
import { analyzeQuizCoverage, QUIZ_COVERAGE_KINDS } from "./quizCoverage";
import { SAMPLE_QUIZ_QUESTIONS } from "./sampleQuizBank";
import { firstDefinition, firstTranslation, validateQuizQuestion } from "./quiz";
import { quizSenseMatches } from "./quizSense";
import type { PublicQuizCoverageSnapshot } from "./quizBank";

const book = createSampleBook();
const entry = book.entries[0];
const anchor = quizSenseAnchorOf(entry);

function v2Question(kind: PublicQuizQuestionV2["kind"] = "word2zh"): PublicQuizQuestionV2 {
  const source = SAMPLE_QUIZ_QUESTIONS.find((question) => question.word === entry.headword && question.kind === kind)!;
  return buildPublicQuizQuestionV2(source, anchor, { author: "测试", license: "CC0-1.0" });
}

function snapshot(questions: unknown[], overrides: Partial<PublicQuizCoverageSnapshot> = {}): PublicQuizCoverageSnapshot {
  return {
    state: "ready",
    schemaVersion: 2,
    releaseId: "release-test",
    updatedAt: "2026-11-26T00:00:00.000Z",
    checkedAt: Date.now(),
    questions,
    withdrawals: [],
    integrity: "verified",
    ...overrides,
  };
}

function candidate(kind: PublicQuizQuestionV2["kind"] = "word2zh"): AiQuizCandidateRecord {
  const source = SAMPLE_QUIZ_QUESTIONS.find((question) => question.word === entry.headword && question.kind === kind)!;
  return {
    key: `candidate-${kind}`,
    question: source,
    target: { ...anchor },
    promptVersion: "test",
    model: "test",
    createdAt: 1,
    updatedAt: 1,
  };
}

describe("词库公共覆盖分析", () => {
  it("四个子型按稳定义项分别计算精确覆盖", () => {
    const result = analyzeQuizCoverage({
      entries: [entry],
      publicSnapshot: snapshot(QUIZ_COVERAGE_KINDS.map((kind) => v2Question(kind))),
    });
    expect(result.summary).toMatchObject({ total: 4, covered: 4, missing: 0, coveragePercent: 100, toGenerate: 0 });
  });

  it("同词不同义项不会误报公共覆盖", () => {
    const other: Entry = {
      ...entry,
      id: "other-sense",
      values: {
        ...entry.values,
        senses: [{ ...(entry.values.senses as SenseItem[])[0], id: "other", translation: "另一个义项", definition: "another meaning" }],
      },
    };
    const result = analyzeQuizCoverage({ entries: [other], kinds: ["word2zh"], publicSnapshot: snapshot([v2Question()]) });
    expect(result.rows[0].publicState).toBe("missing");
    expect(result.rows[0].toGenerate).toBe(true);
  });

  it("v1 没有义项快照时显示待确认，不计为精确覆盖", () => {
    const raw = { ...v2Question(), schemaVersion: undefined, senseId: undefined, revision: undefined, translation: undefined, definition: undefined };
    expect(validateQuizQuestion(raw, {
      word: entry.headword,
      pos: anchor.pos,
      kind: "word2zh",
      translation: firstTranslation(entry)?.text,
      definition: firstDefinition(entry)?.text,
    })).not.toBeNull();
    const result = analyzeQuizCoverage({ entries: [entry], kinds: ["word2zh"], publicSnapshot: snapshot([raw], { schemaVersion: 1 }) });
    expect(result.rows[0].publicState).toBe("uncertain");
    expect(result.rows[0].toGenerate).toBe(false);
  });

  it("旧版 v1 未带审核状态时继续按待确认兼容读取", () => {
    const raw = { ...v2Question(), status: undefined, schemaVersion: undefined, senseId: undefined, revision: undefined, translation: undefined, definition: undefined };
    const result = analyzeQuizCoverage({ entries: [entry], kinds: ["word2zh"], publicSnapshot: snapshot([raw], { schemaVersion: 1 }) });
    expect(result.rows[0].publicState).toBe("uncertain");
    expect(result.rows[0].toGenerate).toBe(false);
  });

  it("个人题与候选分别命中，已忽略候选不算可用", () => {
    const source = SAMPLE_QUIZ_QUESTIONS.find((question) => question.word === entry.headword && question.kind === "word2zh")!;
    const personalQuestion = { ...source, translation: anchor.translation, definition: anchor.definition };
    expect(quizSenseMatches(personalQuestion, entry)).toBe(true);
    expect(validateQuizQuestion(personalQuestion, {
      word: entry.headword,
      pos: anchor.pos,
      kind: "word2zh",
      translation: firstTranslation(entry)?.text,
      definition: firstDefinition(entry)?.text,
    })).not.toBeNull();
    const personal = analyzeQuizCoverage({ entries: [entry], kinds: ["word2zh"], personalQuestions: [personalQuestion], publicSnapshot: snapshot([]) });
    expect(personal.rows[0]).toMatchObject({ publicState: "missing", personal: true, toGenerate: false });
    const ready = analyzeQuizCoverage({ entries: [entry], kinds: ["word2zh"], candidates: [candidate()], publicSnapshot: snapshot([]) });
    expect(ready.rows[0]).toMatchObject({ candidate: true, toGenerate: false });
    const ignored = analyzeQuizCoverage({ entries: [entry], kinds: ["word2zh"], candidates: [{ ...candidate(), ignored: true }], publicSnapshot: snapshot([]) });
    expect(ignored.rows[0]).toMatchObject({ candidate: false, toGenerate: true });
  });

  it("公共源失败或分片不完整时不产生虚假缺题结论", () => {
    for (const state of ["error", "partial"] as const) {
      const result = analyzeQuizCoverage({ entries: [entry], publicSnapshot: snapshot([], { state }) });
      expect(result.rows[0].publicState).toBe("unavailable");
      expect(result.rows[0].toGenerate).toBe(false);
    }
    const off = analyzeQuizCoverage({ entries: [entry], publicSnapshot: snapshot([], { state: "off" }) });
    expect(off.rows[0].publicState).toBe("disabled");
  });

  it("公共撤回对应版本及更旧版本，不屏蔽更高 revision", () => {
    const question = v2Question();
    const withdrawals = [{ id: question.id, revision: 1, at: "2026-11-26T00:00:00.000Z" }];
    const old = analyzeQuizCoverage({ entries: [entry], kinds: ["word2zh"], publicSnapshot: snapshot([question], { withdrawals }) });
    expect(old.rows[0].publicState).toBe("missing");
    const restored = analyzeQuizCoverage({
      entries: [entry],
      kinds: ["word2zh"],
      publicSnapshot: snapshot([{ ...question, revision: 2 }], { withdrawals }),
    });
    expect(restored.rows[0].publicState).toBe("covered");
  });

  it("本机举报的公共题不算覆盖", () => {
    const question = v2Question();
    const result = analyzeQuizCoverage({
      entries: [entry],
      kinds: ["word2zh"],
      publicSnapshot: snapshot([question]),
      reportedQuestionIds: new Set([question.id]),
    });
    expect(result.rows[0].publicState).toBe("missing");
  });
});
