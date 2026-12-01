"use client";

import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { QuizLibrary } from "@/lib/types";
import { useAppStore } from "@/lib/store";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { Card, EmptyState, SegmentedControl } from "@/components/ui/misc";
import { Dialog, DialogBody, DialogFooter, DialogHeader } from "@/components/ui/overlay";
import type { ChoiceQuizKind } from "@/lib/study/types";
import { QuizQuestionEditor } from "./QuizQuestionEditor";
import { AiQuizGenerator } from "./AiQuizGenerator";
import { QuizCoverageDashboard } from "./QuizCoverageDashboard";
import { cx } from "@/lib/utils";

type WorkspaceView = "coverage" | "generate" | "libraries";

interface GenerationSeed {
  entryIds: string[];
  kinds: ChoiceQuizKind[];
  libraryId?: string;
  nonce: number;
}

function LibraryDetails({ library }: { library: QuizLibrary }) {
  const update = useAppStore((state) => state.updateQuizLibrary);
  const [name, setName] = useState(library.name);
  const [description, setDescription] = useState(library.description ?? "");
  const references = useAppStore((state) => state.books.filter((book) => book.quizLibraryId === library.id).length);
  const dirty = name !== library.name || description !== (library.description ?? "");
  return (
    <Card className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="题库名称"><Input value={name} onChange={(event) => setName(event.target.value)} maxLength={40} /></Field>
        <Field label="说明"><Input value={description} onChange={(event) => setDescription(event.target.value)} maxLength={240} placeholder="例如：四级核心词的个人选择题" /></Field>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="t-label-12 text-gray-700">被 {references} 个词库引用，共 {library.questions.length} 道题。</p>
        <Button size="sm" disabled={!dirty || !name.trim()} onClick={() => {
          update(library.id, { name, description });
          toast.success("题库信息已保存");
        }}>保存题库信息</Button>
      </div>
    </Card>
  );
}

export function QuizWorkspace({ defaultView = "coverage", showIntro = true }: { defaultView?: WorkspaceView; showIntro?: boolean }) {
  const hydrated = useAppStore((state) => state.hydrated);
  const libraries = useAppStore((state) => state.quizLibraries);
  const books = useAppStore((state) => state.books);
  const createLibrary = useAppStore((state) => state.createQuizLibrary);
  const deleteLibrary = useAppStore((state) => state.deleteQuizLibrary);
  const searchParams = useSearchParams();
  const requestedView = searchParams.get("panel");
  const initialView: WorkspaceView = requestedView === "coverage" || requestedView === "generate" || requestedView === "libraries"
    ? requestedView
    : defaultView;
  const initialBookId = searchParams.get("book") ?? undefined;
  const initialLibraryId = searchParams.get("library") ?? undefined;
  const [view, setView] = useState<WorkspaceView>(initialView);
  const [selectedId, setSelectedId] = useState<string | null>(initialLibraryId ?? null);
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [deleting, setDeleting] = useState<QuizLibrary | null>(null);
  const [generationSeed, setGenerationSeed] = useState<GenerationSeed | null>(null);
  const selected = libraries.find((library) => library.id === selectedId) ?? libraries[0];
  const entries = useMemo(() => books.flatMap((book) => book.entries), [books]);
  const questionCount = libraries.reduce((sum, library) => sum + library.questions.length, 0);

  const startGeneration = (entryIds: string[], kinds: ChoiceQuizKind[], bookId: string) => {
    const book = books.find((item) => item.id === bookId) ?? books[0];
    setGenerationSeed({ entryIds, kinds, libraryId: book?.quizLibraryId, nonce: Date.now() });
    setView("generate");
  };

  return (
    <div className="space-y-6">
      {showIntro ? (
        <section>
          <h2 className="t-h-20">题库</h2>
          <p className="t-label-13 mt-1 max-w-[68ch] text-gray-800">题库独立于词库之外，始终跟着你的账户走。抽题时默认个人题优先，缺失的部分再由官方公共题库补上。大多数日常学习只要开着官方公共题库就足够用了，个人题库只在你想自己动手补题、或者想覆盖掉某道公共题时才需要出马。</p>
        </section>
      ) : null}

      <SegmentedControl<WorkspaceView>
        value={view}
        onValueChange={setView}
        options={[
          { value: "coverage", label: "公共题库" },
          { value: "libraries", label: "个人题库" },
          { value: "generate", label: "AI 补题" },
        ]}
        grow
      />

      {view === "coverage" ? <QuizCoverageDashboard books={books} initialBookId={initialBookId} onGenerate={startGeneration} /> : null}
      {view === "generate" ? (
        <AiQuizGenerator
          key={generationSeed?.nonce ?? "generate"}
          entries={entries}
          initialEntryIds={generationSeed?.entryIds}
          initialKinds={generationSeed?.kinds}
          initialLibraryId={generationSeed?.libraryId}
        />
      ) : null}

      {view === "libraries" ? (
        <>
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Card><p className="t-label-12 text-gray-700">个人题库</p><p className="t-h-20 mt-1 text-gray-1000">{libraries.length}</p></Card>
            <Card><p className="t-label-12 text-gray-700">个人题目</p><p className="t-h-20 mt-1 text-gray-1000">{questionCount}</p></Card>
            <Card className="col-span-2 sm:col-span-1"><p className="t-label-12 text-gray-700">可用词条</p><p className="t-h-20 mt-1 text-gray-1000">{entries.length}</p></Card>
          </section>

          {!hydrated ? <p className="t-label-13 text-gray-800">正在载入题库…</p> : libraries.length ? (
            <>
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="t-h-20">我的题库</h3>
                  <div className="flex items-center gap-2">
                    <button type="button" className="t-label-13 text-blue-900 hover:underline" onClick={() => setView("coverage")}>查看公共覆盖缺口</button>
                    <Button size="sm" onClick={() => { setNewName(""); setCreateOpen(true); }}><Plus className="size-3.5" /> 新建题库</Button>
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {libraries.map((library) => {
                    const references = books.filter((book) => book.quizLibraryId === library.id).length;
                    return (
                      <button
                        key={library.id}
                        type="button"
                        onClick={() => setSelectedId(library.id)}
                        className={cx("rounded-xl border bg-background-200 p-4 text-left transition-colors hover:bg-gray-100", selected?.id === library.id ? "border-blue-700 shadow-[0_0_0_1px_var(--ds-focus-color)]" : "border-gray-300 shadow-geist-border")}
                      >
                        <span className="t-label-14 block font-medium text-gray-1000">{library.name}</span>
                        <span className="t-label-12 mt-1 block text-gray-700">{library.questions.length} 道题 · {references} 个词库引用</span>
                      </button>
                    );
                  })}
                </div>
              </section>

              {selected ? (
                <section className="space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="t-h-20">题库工作区</h3>
                    <Button size="sm" variant="secondary" onClick={() => setDeleting(selected)}><Trash2 className="size-3.5" /> 删除题库</Button>
                  </div>
                  <LibraryDetails key={`library-details-${selected.id}`} library={selected} />
                  <QuizQuestionEditor key={`library-editor-${selected.id}`} library={selected} entries={entries} />
                </section>
              ) : null}
            </>
          ) : (
            <Card><EmptyState title="还没有个人题库" desc="新建一个个人题库来整理你的专属选择题吧。以前旧版词库里自带的个人题，在载入时都会自动为你平滑迁移过来。" action={<Button size="sm" onClick={() => setCreateOpen(true)}>新建题库</Button>} /></Card>
          )}
        </>
      ) : null}

      <Dialog open={createOpen} onOpenChange={setCreateOpen} widthClass="max-w-md" mobileFull>
        <DialogHeader title="新建个人题库" desc="个人题库创建之后就完全归你所有啦，去任何一本词库的工作区里都能随时关联引用它。" />
        <DialogBody><Field label="题库名称"><Input autoFocus value={newName} onChange={(event) => setNewName(event.target.value)} maxLength={40} placeholder="例如：我的四级选择题" /></Field></DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={() => setCreateOpen(false)}>取消</Button>
          <Button disabled={!newName.trim()} onClick={() => {
            const id = createLibrary(newName);
            setSelectedId(id);
            setCreateOpen(false);
            setView("libraries");
            toast.success("个人题库已创建");
          }}>创建题库</Button>
        </DialogFooter>
      </Dialog>

      <Dialog open={Boolean(deleting)} onOpenChange={(open) => { if (!open) setDeleting(null); }} widthClass="max-w-md" mobileFull>
        <DialogHeader title="删除个人题库" desc={`即将删除「${deleting?.name ?? ""}」以及里面的 ${deleting?.questions.length ?? 0} 道题目，同时解除所有词库对它的引用。如果是一时手滑，删掉之后还可以点撤销找回来哟。`} />
        <DialogBody><p className="t-label-13 leading-6 text-gray-800">删掉题库并不会影响你的词条内容和学习进度。如果只是不想让某本词库继续用它，去那本词库的题库页里切换一下引用就好了，不必把整个题库都删掉哦。</p></DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={() => setDeleting(null)}>取消</Button>
          <Button variant="error" onClick={() => {
            if (!deleting) return;
            deleteLibrary(deleting.id);
            setSelectedId(null);
            setDeleting(null);
            toast.success("个人题库已删除，可使用全局撤销恢复");
          }}>确认删除</Button>
        </DialogFooter>
      </Dialog>
    </div>
  );
}
