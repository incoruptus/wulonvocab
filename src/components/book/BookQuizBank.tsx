"use client";

import Link from "next/link";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import type { Wordbook } from "@/lib/types";
import { useAppStore } from "@/lib/store";
import { useSyncCommit } from "@/components/app/useSyncCommit";
import { studyConfigOf } from "@/lib/study/queue";
import type { StudyConfig } from "@/lib/study/types";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import { Field } from "@/components/ui/field";
import { Card, CardTitle, EmptyState, SegmentedControl } from "@/components/ui/misc";
import { PublicQuizBankSettings } from "@/components/settings/PublicQuizBankSettings";
import { BookQuizCoverageSummary } from "@/components/book/BookQuizCoverageSummary";

export function BookQuizBank({ book }: { book: Wordbook }) {
  const setStudyConfig = useAppStore((s) => s.setStudyConfig);
  const quizLibraries = useAppStore((s) => s.quizLibraries);
  const createQuizLibrary = useAppStore((s) => s.createQuizLibrary);
  const setBookQuizLibrary = useAppStore((s) => s.setBookQuizLibrary);
  const { pending, run } = useSyncCommit();
  const cfg = studyConfigOf(book);
  const library = quizLibraries.find((item) => item.id === book.quizLibraryId);
  const patch = (value: Partial<StudyConfig>) => run(() => setStudyConfig(book.id, value));

  const createAndLink = () => {
    const id = createQuizLibrary(`${book.name}的个人题库`);
    setBookQuizLibrary(book.id, id);
    toast.success("已创建并关联用户级个人题库");
  };

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 p-3 pb-8 sm:p-5">
      <div>
        <h2 className="t-h-16 text-gray-1000">选择题题库</h2>
        <p className="t-label-13 mt-1 text-gray-800">公共题库匿名只读；个人题库归你所有，可被多个词库引用并随用户空间同步。</p>
      </div>

      <Card className="space-y-4">
        <CardTitle desc="决定当前词库先从哪一层取题。个人优先时，个人题命中后会使用个人版本。">题库分层</CardTitle>
        <SegmentedControl<NonNullable<StudyConfig["quizBankSource"]>>
          value={cfg.quizBankSource ?? "public"}
          disabled={pending}
          onValueChange={(quizBankSource) => patch({ quizBankSource })}
          options={[
            { value: "public", label: "公共题库" },
            { value: "personal", label: "个人题库" },
            { value: "both", label: "两层（个人优先）" },
          ]}
          grow
        />
        <PublicQuizBankSettings />
        <BookQuizCoverageSummary book={book} />
        <div className="t-label-12 leading-5 text-gray-700">
          <p>没有命中题目时，再使用内置编辑题与词条现有内容。正常学习不会等待实时 AI。</p>
        </div>
      </Card>

      <Card className="space-y-4">
        <CardTitle desc="切换引用不会复制题目；覆盖情况与统一编辑已移到设置题库工作台。">当前词库的个人题库</CardTitle>
        <div className="grid items-end gap-3 sm:grid-cols-[1fr_auto]">
          <Field label="引用的用户级题库">
            <Combobox
              value={library?.id ?? ""}
              onValueChange={(id) => setBookQuizLibrary(book.id, id)}
              options={quizLibraries.map((item) => ({ value: item.id, label: `${item.name}（${item.questions.length} 题）` }))}
              placeholder="选择一个个人题库"
            />
          </Field>
          <Button size="sm" variant="secondary" onClick={createAndLink}><Plus className="size-3.5" /> 新建并关联</Button>
        </div>
        {library ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-background-200 p-3">
            <div>
              <p className="t-label-13 font-medium text-gray-900">{library.name}</p>
              <p className="t-label-12 mt-1 text-gray-700">{library.questions.length} 道题，编辑后对所有引用词库生效。</p>
            </div>
            <Link href="/settings/quiz?panel=libraries" className="t-label-13 text-blue-900 hover:underline">管理个人题库</Link>
          </div>
        ) : (
          <EmptyState title={quizLibraries.length ? "当前词库还没有关联个人题库" : "还没有用户级个人题库"} desc="新建一个题库，或从已有题库中选择。题目独立保存，不再属于某一本词库。" action={<Button size="sm" onClick={createAndLink}>新建个人题库</Button>} />
        )}
      </Card>
    </div>
  );
}
