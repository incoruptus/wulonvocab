"use client";

import { placeCorrectOption, type QuizQuestion } from "@/lib/study/quiz";
import type { ChoiceQuizKind } from "@/lib/study/types";
import { Badge } from "@/components/ui/misc";

export const QUIZ_KIND_LABEL: Record<ChoiceQuizKind, string> = {
  word2def: "看词选英文释义",
  def2word: "看英文释义选英文词",
  zh2word: "看中文释义选英文词",
  word2zh: "看词选中文释义",
};

export function QuizQuestionPreview({ question }: { question: QuizQuestion }) {
  const preview = placeCorrectOption(question, question.correctIndex);
  return (
    <div className="wv-card space-y-4 rounded-xl border border-gray-300 bg-background-100 p-5">
      <div className="flex items-center justify-between gap-3">
        <span className="t-label-12 text-gray-700">{QUIZ_KIND_LABEL[question.kind]}</span>
        <Badge size="sm" variant="blue">{question.hideWord ? "隐藏词头" : question.word}</Badge>
      </div>
      <p className="t-h-18 text-gray-1000">{question.hideWord ? question.clue || "请选择对应单词" : question.word}</p>
      <div className="grid gap-2">
        {preview.options.map((option, index) => (
          <div key={index} className="flex items-center gap-3 rounded-lg border border-gray-300 p-3">
            <span className="t-mono-12 text-gray-700">{String.fromCharCode(65 + index)}</span>
            <span className="min-w-0 flex-1 text-sm text-gray-1000">{option.text || "空选项"}</span>
            {option.correct ? <Badge size="sm" variant="green">正确</Badge> : null}
          </div>
        ))}
      </div>
    </div>
  );
}
