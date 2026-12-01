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
import { PublicQuizBankSummary } from "@/components/settings/PublicQuizBankSettings";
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
        <h2 className="t-h-16 text-gray-1000">这本词库的取题方式</h2>
        <p className="t-label-13 mt-1 text-gray-800">题库是独立于词库之外的。当两层题库同时启用时，系统会先看你的个人题，个人题里没有再去找官方公共题库。至于这本词库究竟要开启哪几层，就由你在这里拍板啦。</p>
      </div>

      <Card className="space-y-4">
        <CardTitle desc="选中「个人优先」时，会先从个人题库里取题，没找到再去官方公共题库里拿。当然，你也可以选择只单独启用其中一层。">取题顺序</CardTitle>
        <SegmentedControl<NonNullable<StudyConfig["quizBankSource"]>>
          value={cfg.quizBankSource ?? "both"}
          disabled={pending}
          onValueChange={(quizBankSource) => patch({ quizBankSource })}
          options={[
            { value: "public", label: "公共题库" },
            { value: "personal", label: "个人题库" },
            { value: "both", label: "个人优先" },
          ]}
          grow
        />
        <PublicQuizBankSummary />
        <BookQuizCoverageSummary book={book} />
        <div className="t-label-12 leading-5 text-gray-700">
          <p>如果两层题库都没能命中，就会依次请出内置的精选编辑题、本地已校验的 AI 候选，或是直接用词条现有字段来生成题目，正常学习时绝对不会让你干等着实时 AI 出题。</p>
        </div>
      </Card>

      <Card className="space-y-4">
        <CardTitle desc="个人题库是完全可选的，只有当你想让亲自整理的题目优先于公共题出场时才需要挂上它。在这里切换题库引用并不会复制题目本身，想要统一编辑题目的话，请去「我的 → 题库」的个人题库面板里操作哟。">引用个人题库（可选）</CardTitle>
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
          <EmptyState title={quizLibraries.length ? "当前词库还没有关联个人题库" : "还没有用户级个人题库"} desc="可以在这里新建一个个人题库，或者从已有的题库里挑一个关联上。所有题目都会独立保存，不再死死绑在某一本词库身上了。" action={<Button size="sm" onClick={createAndLink}>新建个人题库</Button>} />
        )}
      </Card>
    </div>
  );
}
