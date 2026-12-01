import { describe, expect, it } from "vitest";
import type { QuizLibrary, Wordbook } from "../types";
import { createEmptyBook, makeEntry } from "../presets";
import { firstTranslation } from "./quiz";
import { loadPersonalWordQuiz } from "./quizBank";
import { legacyQuizLibraryId, migrateQuizLibraries, questionsForBook } from "./quizLibrary";
import { SAMPLE_QUIZ_QUESTIONS } from "./sampleQuizBank";

function book(id: string): Wordbook {
  const base = createEmptyBook(`词库-${id}`);
  return {
    ...base,
    id,
    createdAt: 10,
    updatedAt: 20,
    personalQuizBank: [{ ...SAMPLE_QUIZ_QUESTIONS[0], id: `q-${id}`, updatedAt: 30 }],
  };
}

describe("用户级题库迁移", () => {
  it("旧词库题迁为同名用户库，保留题目 ID、时间与来源书", () => {
    const original = book("b1");
    const result = migrateQuizLibraries([original], []);
    const library = result.quizLibraries[0];
    expect(library.id).toBe(legacyQuizLibraryId("b1"));
    expect(library.name).toBe("词库-b1的个人题库");
    expect(library.originBookId).toBe("b1");
    expect(library.questions[0].id).toBe("q-b1");
    expect(library.questions[0].updatedAt).toBe(30);
    expect(result.books[0].quizLibraryId).toBe(library.id);
    expect(result.books[0].personalQuizBank).toBeUndefined();
  });

  it("重复迁移幂等，不复制题目", () => {
    const first = migrateQuizLibraries([book("b1")], []);
    const second = migrateQuizLibraries(first.books, first.quizLibraries);
    expect(second.changed).toBe(false);
    expect(second.quizLibraries).toEqual(first.quizLibraries);
    expect(second.books).toEqual(first.books);
  });

  it("多个词库可引用同一题库，编辑一次共同生效", () => {
    const library: QuizLibrary = {
      id: "shared", name: "我的选择题", createdAt: 1, updatedAt: 40,
      questions: [{ ...SAMPLE_QUIZ_QUESTIONS[0], id: "q-shared", updatedAt: 40 }],
    };
    const a = { ...createEmptyBook("甲"), id: "a", quizLibraryId: "shared" };
    const b = { ...createEmptyBook("乙"), id: "b", quizLibraryId: "shared" };
    const result = migrateQuizLibraries([a, b], [library]);
    expect(questionsForBook(result.books[0], result.quizLibraries)).toMatchObject([library.questions[0]]);
    expect(questionsForBook(result.books[1], result.quizLibraries)).toMatchObject([library.questions[0]]);
  });

  it("旧端回流的题目按 ID 合并到已引用题库，不新建第二真源", () => {
    const library: QuizLibrary = {
      id: "shared", name: "我的选择题", createdAt: 1, updatedAt: 20,
      questions: [{ ...SAMPLE_QUIZ_QUESTIONS[0], id: "q-a", updatedAt: 20 }],
    };
    const b = {
      ...createEmptyBook("甲"), id: "b1", quizLibraryId: "shared",
      personalQuizBank: [{ ...SAMPLE_QUIZ_QUESTIONS[1], id: "q-b", updatedAt: 30 }],
    };
    const result = migrateQuizLibraries([b], [library]);
    expect(result.quizLibraries).toHaveLength(1);
    expect(result.quizLibraries[0].questions.map((question) => question.id)).toEqual(["q-b", "q-a"]);
    expect(result.books[0].personalQuizBank).toBeUndefined();
  });

  it("同词头但义项快照不兼容的个人题不会被学习复用", () => {
    const original = { ...book("b1"), entries: [makeEntry({ headword: "sample", values: { senses: [{ id: "sense", pos: "n.", translation: "样本", definition: "a small example", examples: [], usage: "", patterns: [], synonyms: [], antonyms: [], collocations: [], notes: "" }] } })] };
    const entry = original.entries[0];
    const question = {
      ...SAMPLE_QUIZ_QUESTIONS[0], id: "q-sense", word: entry.headword,
      pos: firstTranslation(entry)?.pos ?? "", translation: "完全不同的中文义项", updatedAt: 50,
    };
    expect(loadPersonalWordQuiz(entry, [question.kind], [question])).toBeNull();
  });
});
