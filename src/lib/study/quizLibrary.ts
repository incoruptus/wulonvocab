import type { Entry, QuizLibrary, Wordbook } from "../types";
import { firstDefinition, firstTranslation } from "./quiz";
import { isPersonalQuizQuestion, mergePersonalQuizQuestions, type PersonalQuizQuestion } from "./quizBank";

export function legacyQuizLibraryId(bookId: string): string {
  return `legacy-book:${bookId}`;
}

export function isQuizLibrary(value: unknown): value is QuizLibrary {
  if (!value || typeof value !== "object") return false;
  const library = value as Partial<QuizLibrary>;
  return typeof library.id === "string" && Boolean(library.id)
    && typeof library.name === "string"
    && Array.isArray(library.questions)
    && typeof library.createdAt === "number" && Number.isFinite(library.createdAt)
    && typeof library.updatedAt === "number" && Number.isFinite(library.updatedAt);
}

function normalizedQuestion(question: PersonalQuizQuestion, entry?: Entry): PersonalQuizQuestion {
  if (!entry || (question.translation !== undefined && question.definition !== undefined)) return question;
  const translation = firstTranslation(entry)?.text;
  const definition = firstDefinition(entry)?.text;
  return {
    ...question,
    ...(question.translation === undefined && translation ? { translation } : {}),
    ...(question.definition === undefined && definition ? { definition } : {}),
  };
}

function normalizeLibraries(libraries: QuizLibrary[]): QuizLibrary[] {
  const byId = new Map<string, QuizLibrary>();
  for (const raw of libraries) {
    if (!isQuizLibrary(raw)) continue;
    const questions = mergePersonalQuizQuestions([], raw.questions.filter(isPersonalQuizQuestion));
    const previous = byId.get(raw.id);
    const library: QuizLibrary = {
      ...(previous && previous.updatedAt > raw.updatedAt ? previous : raw),
      name: (previous && previous.updatedAt > raw.updatedAt ? previous.name : raw.name).trim() || "个人题库",
      questions: mergePersonalQuizQuestions(previous?.questions ?? [], questions),
      updatedAt: Math.max(previous?.updatedAt ?? 0, raw.updatedAt, ...questions.map((question) => question.updatedAt), 0),
    };
    byId.set(raw.id, library);
  }
  return [...byId.values()].sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
}

export interface QuizLibraryMigration {
  books: Wordbook[];
  quizLibraries: QuizLibrary[];
  changed: boolean;
}

/**
 * 把旧词库内个人题折叠为用户级题库。迁移 ID 由 bookId 推导，重复执行不会新建副本。
 * 旧 personalQuizBank 只在此处与旧端合并入口读取，不再是新数据的真源。
 */
export function migrateQuizLibraries(books: Wordbook[], inputLibraries: QuizLibrary[]): QuizLibraryMigration {
  const libraries = normalizeLibraries(inputLibraries);
  const byId = new Map(libraries.map((library) => [library.id, library]));
  let changed = JSON.stringify(libraries) !== JSON.stringify(inputLibraries);
  const nextBooks = books.map((book) => {
    const legacyQuestions = (book.personalQuizBank ?? []).filter(isPersonalQuizQuestion);
    let libraryId = book.quizLibraryId;
    let library = libraryId ? byId.get(libraryId) : undefined;

    if (legacyQuestions.length) {
      libraryId ||= legacyQuizLibraryId(book.id);
      library = byId.get(libraryId);
      const entries = new Map(book.entries.map((entry) => [entry.headword.trim().toLowerCase(), entry]));
      const questions = mergePersonalQuizQuestions(library?.questions ?? [], legacyQuestions)
        .map((question) => normalizedQuestion(question, entries.get(question.word.trim().toLowerCase())));
      const timestamp = Math.max(book.createdAt, ...questions.map((question) => question.updatedAt), 0);
      library = {
        id: libraryId,
        name: library?.name ?? `${book.name}的个人题库`,
        description: library?.description,
        originBookId: library?.originBookId ?? book.id,
        questions,
        createdAt: library?.createdAt ?? timestamp,
        updatedAt: Math.max(library?.updatedAt ?? 0, timestamp),
      };
      byId.set(libraryId, library);
      changed = true;
    }

    if (!libraryId || !byId.has(libraryId)) {
      if (book.quizLibraryId || book.personalQuizBank !== undefined) changed = true;
      const { personalQuizBank: _legacy, quizLibraryId: _invalid, ...rest } = book;
      void _legacy;
      void _invalid;
      return rest;
    }
    if (book.personalQuizBank !== undefined) changed = true;
    const { personalQuizBank: _legacy, ...rest } = book;
    void _legacy;
    return { ...rest, quizLibraryId: libraryId };
  });

  const quizLibraries = normalizeLibraries([...byId.values()]);
  return { books: nextBooks, quizLibraries, changed };
}

export function questionsForBook(book: Wordbook, libraries: QuizLibrary[]): PersonalQuizQuestion[] {
  const library = book.quizLibraryId ? libraries.find((item) => item.id === book.quizLibraryId) : undefined;
  if (library) return library.questions;
  return (book.personalQuizBank ?? []).filter(isPersonalQuizQuestion);
}
