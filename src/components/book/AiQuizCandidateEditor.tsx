"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { toast } from "sonner";
import type { AiQuizCandidateRecord } from "@/lib/study/aiQuizTypes";
import { validateQuizQuestion, type QuizOption } from "@/lib/study/quiz";
import type { PersonalQuizQuestion } from "@/lib/study/quizBank";
import { uid } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { Select } from "@/components/ui/select";
import { Dialog, DialogBody, DialogFooter, DialogHeader } from "@/components/ui/overlay";
import { QUIZ_KIND_LABEL } from "./QuizQuestionPreview";

function draftFor(candidate: AiQuizCandidateRecord): PersonalQuizQuestion {
  return {
    ...candidate.question,
    id: uid(),
    updatedAt: Date.now(),
    source: "ai",
    translation: candidate.target.translation,
    definition: candidate.target.definition,
    options: candidate.question.options.map((option) => ({ ...option })),
  };
}

export function AiQuizCandidateEditor({
  candidate,
  onClose,
  onSave,
}: {
  candidate: AiQuizCandidateRecord;
  onClose: () => void;
  onSave: (question: PersonalQuizQuestion) => void;
}) {
  const [draft, setDraft] = useState(() => draftFor(candidate));
  const [error, setError] = useState("");

  const setCorrect = (index: number) => {
    setDraft((current) => ({
      ...current,
      correctIndex: index,
      options: current.options.map((option, optionIndex) => optionIndex === index
        ? { ...option, correct: true, role: "correct" }
        : { ...option, correct: false, role: option.role === "correct" ? "contrast" : option.role }),
    }));
  };

  const updateOption = (index: number, patch: Partial<QuizOption>) => {
    setDraft((current) => ({ ...current, options: current.options.map((option, optionIndex) => optionIndex === index ? { ...option, ...patch } : option) }));
  };

  const submit = () => {
    const validated = validateQuizQuestion(draft, {
      word: candidate.target.word,
      pos: candidate.target.pos,
      kind: candidate.question.kind,
      translation: candidate.target.translation,
      definition: candidate.target.definition,
    });
    if (!validated) {
      const message = "修改后的内容还没能通过规则校验呢：请检查一下是不是有且仅有一个正确答案、凑齐了四个不重复的选项，并且填好了易混项说明与目标义项哟。";
      setError(message);
      toast.error(message);
      return;
    }
    onSave({ ...draft, ...validated, id: draft.id, updatedAt: Date.now(), translation: candidate.target.translation, definition: candidate.target.definition });
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }} widthClass="max-w-2xl" mobileFull>
      <DialogHeader title="编辑 AI 候选" desc={`正在编辑 ${QUIZ_KIND_LABEL[candidate.question.kind]} · ${candidate.target.word}。这里的修改只会作用于即将入库的这一份草稿，不会反过来覆盖掉本机原来的 AI 候选记录。`} />
      <DialogBody className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="单词"><Input value={candidate.target.word} disabled /></Field>
          <Field label="词性"><Input value={candidate.target.pos || "未标注"} disabled /></Field>
        </div>
        {draft.kind === "def2word" || draft.kind === "zh2word" ? (
          <Field label={draft.kind === "def2word" ? "英文线索" : "中文线索"} hint="必须与目标义项一致。">
            <Input value={draft.clue ?? ""} onChange={(event) => setDraft({ ...draft, clue: event.target.value })} />
          </Field>
        ) : null}
        <div className="space-y-2">
          {draft.options.map((option, index) => (
            <div key={index} className="rounded-lg border border-gray-300 p-3">
              <div className="grid items-end gap-2 sm:grid-cols-[auto_1fr_9rem]">
                <Button size="sm" variant={option.correct ? "default" : "secondary"} onClick={() => setCorrect(index)} aria-label={`设选项 ${String.fromCharCode(65 + index)} 为正确答案`}>
                  <Check className="size-3.5" /> {String.fromCharCode(65 + index)}
                </Button>
                <Field label={option.correct ? "正确选项" : `选项 ${String.fromCharCode(65 + index)}`}>
                  <Input value={option.text} onChange={(event) => updateOption(index, { text: event.target.value })} />
                </Field>
                {!option.correct ? (
                  <Field label="角色">
                    <Select
                      size="sm"
                      value={option.role}
                      onValueChange={(role) => updateOption(index, { role: role as QuizOption["role"] })}
                      options={[{ value: "confusable", label: "易混项" }, { value: "contrast", label: "对照项" }]}
                    />
                  </Field>
                ) : <div />}
              </div>
              {!option.correct && option.role === "confusable" ? (
                <Field className="mt-2" label="与正确项的关键差异" hint="必填，避免四个选项都像答案。">
                  <Input value={option.note ?? ""} onChange={(event) => updateOption(index, { note: event.target.value })} placeholder="例如：强调意外发生，而非主动倾倒" />
                </Field>
              ) : null}
            </div>
          ))}
        </div>
        {error ? <p className="t-label-13 text-red-900">{error}</p> : null}
      </DialogBody>
      <DialogFooter>
        <Button variant="secondary" onClick={onClose}>取消</Button>
        <Button onClick={submit}>校验并准备入库</Button>
      </DialogFooter>
    </Dialog>
  );
}
