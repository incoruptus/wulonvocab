"use client";

import { useMemo, useRef, useState } from "react";
import { Copy, Download, Eye, Flag, FileUp, FolderInput, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { Entry, QuizLibrary } from "@/lib/types";
import { useAppStore } from "@/lib/store";
import { firstDefinition, firstTranslation, placeCorrectOption, validateQuizQuestion, type QuizOption } from "@/lib/study/quiz";
import { buildPublicQuizBankFile, isPersonalQuizQuestion, type PersonalQuizQuestion } from "@/lib/study/quizBank";
import {
  normalizeQuizContribution,
  quizContributionHasLocalChanges,
  type QuizContributionReportKind,
} from "@/lib/study/quizContribution";
import { quizSenseMatches } from "@/lib/study/quizSense";
import { SAMPLE_QUIZ_QUESTIONS } from "@/lib/study/sampleQuizBank";
import type { ChoiceQuizKind } from "@/lib/study/types";
import { downloadText, uid } from "@/lib/utils";
import { Button, IconButton } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import { Checkbox, Field, Input, Textarea } from "@/components/ui/field";
import { Select } from "@/components/ui/select";
import { Badge, Card, EmptyState } from "@/components/ui/misc";
import { Dialog, DialogBody, DialogFooter, DialogHeader } from "@/components/ui/overlay";

const KIND_LABEL: Record<ChoiceQuizKind, string> = {
  word2def: "看词选英文释义",
  def2word: "看英文释义选英文词",
  zh2word: "看中文释义选英文词",
  word2zh: "看词选中文释义",
};
const KINDS = Object.keys(KIND_LABEL) as ChoiceQuizKind[];
const SOURCE_LABEL: Record<string, string> = { entry: "词条整理", ai: "AI 生成", shared: "公共转存" };
const PUBLICATION_LABEL = { private: "仅自己", published: "已发布", stopped: "停止后续同步" } as const;
const REPORT_KIND_LABEL: Record<QuizContributionReportKind, string> = { correction: "纠错", withdrawal: "撤回" };
const REPORT_STATUS_LABEL = { draft: "草稿", ready: "待提交", submitted: "已提交", resolved: "已处理" } as const;

function draftFor(word: string, kind: ChoiceQuizKind, entry?: Entry): PersonalQuizQuestion {
  const definition = entry ? firstDefinition(entry)?.text ?? "" : "";
  const translation = entry ? firstTranslation(entry)?.text ?? "" : "";
  const answer = kind === "word2def" ? definition : kind === "word2zh" ? translation : word.trim();
  return {
    id: uid(),
    updatedAt: Date.now(),
    word: word.trim(),
    pos: entry ? firstTranslation(entry)?.pos || firstDefinition(entry)?.pos || "" : "",
    kind,
    options: [
      { text: answer, correct: true, role: "correct" },
      { text: "", correct: false, role: "confusable", note: "" },
      { text: "", correct: false, role: "contrast" },
      { text: "", correct: false, role: "contrast" },
    ],
    correctIndex: 0,
    ...(kind === "def2word" ? { clue: definition } : {}),
    ...(kind === "zh2word" ? { clue: translation } : {}),
    ...(definition ? { definition } : {}),
    ...(translation ? { translation } : {}),
    hideWord: kind === "def2word" || kind === "zh2word",
    source: "entry",
  };
}

function cloneQuestion(question: PersonalQuizQuestion): PersonalQuizQuestion {
  return {
    ...question,
    options: question.options.map((option) => ({ ...option })),
    contribution: question.contribution ? { ...question.contribution } : undefined,
    reports: question.reports?.map((report) => ({ ...report })),
  };
}

export function QuizQuestionEditor({ library, entries }: { library: QuizLibrary; entries: Entry[] }) {
  const saveQuestion = useAppStore((s) => s.savePersonalQuizQuestion);
  const deleteQuestion = useAppStore((s) => s.deletePersonalQuizQuestion);
  const importQuestions = useAppStore((s) => s.importPersonalQuizQuestions);
  const moveQuestions = useAppStore((s) => s.movePersonalQuizQuestions);
  const copyQuestions = useAppStore((s) => s.copyPersonalQuizQuestions);
  const addReport = useAppStore((s) => s.addQuizContributionReport);
  const stopContribution = useAppStore((s) => s.stopPersonalQuizContribution);
  const libraries = useAppStore((s) => s.quizLibraries);
  const [query, setQuery] = useState("");
  const [kindFilter, setKindFilter] = useState<"all" | ChoiceQuizKind>("all");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [editing, setEditing] = useState<PersonalQuizQuestion | null>(null);
  const [isNewQuestion, setIsNewQuestion] = useState(false);
  const [previewing, setPreviewing] = useState<PersonalQuizQuestion | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [moveOpen, setMoveOpen] = useState(false);
  const [moveTarget, setMoveTarget] = useState("");
  const [reporting, setReporting] = useState<PersonalQuizQuestion | null>(null);
  const [reportKind, setReportKind] = useState<QuizContributionReportKind>("correction");
  const [reportReason, setReportReason] = useState("");
  const [stopping, setStopping] = useState<PersonalQuizQuestion | null>(null);
  const [publicAuthor, setPublicAuthor] = useState("匿名");
  const [publicLicense, setPublicLicense] = useState<"CC0-1.0" | "CC-BY-4.0">("CC0-1.0");
  const fileRef = useRef<HTMLInputElement>(null);

  const entryByWord = useMemo(() => new Map(entries.map((entry) => [entry.headword.trim().toLowerCase(), entry])), [entries]);
  const filtered = useMemo(() => library.questions.filter((question) => {
    const matchesQuery = !query.trim() || `${question.word} ${KIND_LABEL[question.kind]} ${question.options.map((option) => option.text).join(" ")}`.toLowerCase().includes(query.trim().toLowerCase());
    return matchesQuery && (kindFilter === "all" || question.kind === kindFilter) && (sourceFilter === "all" || question.source === sourceFilter);
  }), [library.questions, query, kindFilter, sourceFilter]);
  const sampleWords = new Set(entries.map((entry) => entry.headword.toLowerCase()));
  const availableSamples = SAMPLE_QUIZ_QUESTIONS.filter((question) => sampleWords.has(question.word.toLowerCase()));
  const publicFileQuestions = library.questions.filter((question) => normalizeQuizContribution(question.contribution).status !== "stopped");
  const selectedIds = [...selected];
  const previewQuestion = previewing
    ? placeCorrectOption(previewing, Math.max(0, previewing.options.findIndex((option) => option.correct)))
    : null;

  const startNew = () => {
    const first = entries[0];
    setIsNewQuestion(true);
    setEditing(draftFor(first?.headword ?? "", "word2def", first));
  };

  const submitQuestion = () => {
    if (!editing) return;
    const word = editing.word.trim();
    const entry = entryByWord.get(word.toLowerCase());
    const translation = entry ? firstTranslation(entry)?.text : editing.translation;
    const definition = entry ? firstDefinition(entry)?.text : editing.definition;
    if (!word) {
      toast.error("请填写单词");
      return;
    }
    if (entry && !quizSenseMatches({ ...editing, translation: editing.translation || translation, definition: editing.definition || definition }, entry)) {
      toast.error("义项快照与当前词条不一致，请重新选择单词或更新义项");
      return;
    }
    const validated = validateQuizQuestion(editing, {
      word,
      pos: editing.pos,
      kind: editing.kind,
      translation,
      definition,
    });
    if (!validated) {
      toast.error("题目未通过校验：检查四个选项、唯一答案、易混项说明与义项是否一致");
      return;
    }
    saveQuestion(library.id, {
      ...editing,
      ...validated,
      word,
      translation: translation ?? "",
      definition: definition ?? "",
    });
    setEditing(null);
    toast.success("个人题目已保存，并随当前用户空间同步");
  };

  const updateOption = (index: number, patchOption: Partial<QuizOption>) => {
    if (!editing) return;
    const options = editing.options.map((option, i) => i === index ? { ...option, ...patchOption } : option);
    if (patchOption.correct) {
      for (let i = 0; i < options.length; i += 1) {
        options[i] = { ...options[i], correct: i === index, role: i === index ? "correct" : options[i].role === "correct" ? "contrast" : options[i].role };
      }
    }
    setEditing({ ...editing, options });
  };

  const importFile = async (file?: File) => {
    if (!file) return;
    try {
      const raw = JSON.parse(await file.text()) as unknown;
      const value = Array.isArray(raw) ? raw : raw && typeof raw === "object" && Array.isArray((raw as { questions?: unknown }).questions)
        ? (raw as { questions: unknown[] }).questions
        : null;
      if (!value) throw new Error("文件中没有 questions 数组");
      const questions = value.filter(isPersonalQuizQuestion);
      if (!questions.length) throw new Error("没有可导入的个人题");
      importQuestions(library.id, questions);
      toast.success(`已导入 ${questions.length} 道个人题`);
    } catch (error) {
      toast.error(`导入失败：${(error as Error).message}`);
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const toggleSelected = (id: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="t-h-16 text-gray-1000">{library.name}</h3>
          <p className="t-label-12 mt-1 text-gray-700">{library.questions.length} 道个人题，可被多个词库共同使用。</p>
        </div>
        <Button size="sm" onClick={startNew}><Plus className="size-3.5" /> 新建题目</Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="筛选单词、题型或选项…" className="h-8 min-w-40 flex-1 text-[13px]" />
        <Select value={kindFilter} onValueChange={(value) => setKindFilter(value as typeof kindFilter)} options={[{ value: "all", label: "全部题型" }, ...KINDS.map((kind) => ({ value: kind, label: KIND_LABEL[kind] }))]} />
        <Select value={sourceFilter} onValueChange={setSourceFilter} options={[{ value: "all", label: "全部来源" }, ...Object.entries(SOURCE_LABEL).map(([value, label]) => ({ value, label }))]} />
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-gray-300 pt-3">
        <Button size="sm" variant="secondary" disabled={!availableSamples.length} onClick={() => {
          importQuestions(library.id, availableSamples);
          toast.success(`已导入 ${availableSamples.length} 道示例题`);
        }}><FileUp className="size-3.5" /> 导入示例题</Button>
        <Button size="sm" variant="secondary" onClick={() => fileRef.current?.click()}><FileUp className="size-3.5" /> 导入文件</Button>
        <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(event) => void importFile(event.target.files?.[0])} />
        <Button size="sm" variant="secondary" disabled={!library.questions.length} onClick={() => {
          downloadText(`${library.name}-个人题库.json`, JSON.stringify({ format: "wulonvocab-personal-quiz-bank", version: 1, questions: library.questions }, null, 2));
        }}><Download className="size-3.5" /> 导出</Button>
        <Button size="sm" variant="secondary" disabled={!publicFileQuestions.length} onClick={() => {
          downloadText("wulonvocab-public-bank.json", JSON.stringify(buildPublicQuizBankFile(publicFileQuestions, { author: publicAuthor, license: publicLicense }, { entries }), null, 2));
          toast.success("公共投稿文件已生成；停止后续同步的题目未写入，生成文件不会改变公开状态");
        }}>生成公共投稿文件</Button>
      </div>

      {selected.size > 0 ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-blue-100/60 p-3">
          <span className="t-label-13 text-blue-900">已选 {selected.size} 道题</span>
          <Button size="sm" variant="secondary" disabled={libraries.length < 2} onClick={() => {
            setMoveTarget(libraries.find((item) => item.id !== library.id)?.id ?? "");
            setMoveOpen(true);
          }}><FolderInput className="size-3.5" /> 移动</Button>
          <Button size="sm" variant="secondary" onClick={() => {
            copyQuestions(library.id, selectedIds);
            setSelected(new Set());
            toast.success(`已复制 ${selectedIds.length} 道题`);
          }}><Copy className="size-3.5" /> 复制</Button>
          <Button size="sm" variant="secondary" onClick={() => {
            selectedIds.forEach((id) => deleteQuestion(library.id, id));
            setSelected(new Set());
            toast.success(`已删除 ${selectedIds.length} 道题`);
          }}><Trash2 className="size-3.5" /> 删除</Button>
        </div>
      ) : null}

      {filtered.length ? (
        <div className="divide-y divide-gray-300 border-t border-gray-300">
          {filtered.map((question) => (
            <div key={question.id} className="flex items-center gap-3 py-3">
              <Checkbox aria-label={`选择 ${question.word} 的${KIND_LABEL[question.kind]}`} checked={selected.has(question.id)} onCheckedChange={() => toggleSelected(question.id)} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="t-label-14 font-medium text-gray-1000">{question.word}</span>
                  <Badge size="sm" variant="blue">{KIND_LABEL[question.kind]}</Badge>
                  {question.source ? <Badge size="sm">{SOURCE_LABEL[question.source] ?? question.source}</Badge> : null}
                  <Badge size="sm" variant={normalizeQuizContribution(question.contribution).status === "published" ? "green" : normalizeQuizContribution(question.contribution).status === "stopped" ? "amber" : "gray"}>
                    {PUBLICATION_LABEL[normalizeQuizContribution(question.contribution).status]}
                  </Badge>
                  <span className="t-label-12 text-gray-700">
                    本机 r{normalizeQuizContribution(question.contribution).revision}
                    {normalizeQuizContribution(question.contribution).publicRevision ? ` · 公共 r${normalizeQuizContribution(question.contribution).publicRevision}` : ""}
                  </span>
                  {quizContributionHasLocalChanges(question) ? <span className="t-label-12 text-amber-900">公共快照后有修改</span> : null}
                  {question.reports?.length ? <Badge size="sm" variant="violet">{question.reports.length} 条记录</Badge> : null}
                </div>
                <p className="t-label-12 mt-1 truncate text-gray-700">{question.kind === "def2word" || question.kind === "zh2word" ? question.clue : question.options.find((option) => option.correct)?.text}</p>
              </div>
              <IconButton label="预览题目" onClick={() => setPreviewing(cloneQuestion(question))}><Eye className="size-3.5" /></IconButton>
              <IconButton label="编辑题目" onClick={() => {
                setIsNewQuestion(false);
                setEditing(cloneQuestion(question));
              }}><Pencil className="size-3.5" /></IconButton>
              <IconButton label={`记录 ${question.word} 的举报或纠错`} onClick={() => {
                setReporting(question);
                setReportKind("correction");
                setReportReason("");
              }}><Flag className="size-3.5" /></IconButton>
              <IconButton label="删除题目" onClick={() => {
                deleteQuestion(library.id, question.id);
                toast.success("个人题目已删除");
              }}><Trash2 className="size-3.5" /></IconButton>
            </div>
          ))}
        </div>
      ) : (
        <EmptyState title={library.questions.length ? "没有匹配的题目" : "这个题库还是空的"} desc="可新建题目、导入个人题库文件，或把内置示例十词的题目导入当前题库。" />
      )}

      <div className="grid gap-3 border-t border-gray-300 pt-3 sm:grid-cols-2">
        <Field label="公共题署名"><Input value={publicAuthor} onChange={(event) => setPublicAuthor(event.target.value)} placeholder="匿名或你的名字" /></Field>
        <Field label="公开许可" hint="生成公共文件时写入每道题，发布后请按所选许可共享。">
          <Select value={publicLicense} onValueChange={(value) => setPublicLicense(value as typeof publicLicense)} options={[{ value: "CC0-1.0", label: "CC0-1.0" }, { value: "CC-BY-4.0", label: "CC-BY-4.0" }]} />
        </Field>
      </div>

      <Dialog open={Boolean(editing)} onOpenChange={(open) => { if (!open) setEditing(null); }} widthClass="max-w-2xl" mobileFull>
        <DialogHeader title={isNewQuestion ? "新建个人题目" : "编辑个人题目"} desc="四个选项、一个正确答案、最多两个易混项；易混项必须写清与答案的关键差异。" />
        <DialogBody>
          {editing ? (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="单词" hint="可选择已有词条，也可直接输入新单词。">
                  <Combobox value={editing.word} allowCustom onValueChange={(word) => {
                    const entry = entryByWord.get(word.trim().toLowerCase());
                    setEditing(entry ? { ...draftFor(word, editing.kind, entry), id: editing.id } : { ...editing, word, translation: "", definition: "", clue: "" });
                  }} options={entries.map((entry) => ({ value: entry.headword, label: entry.headword }))} placeholder="输入或选择单词" />
                </Field>
                <Field label="题型">
                  <Select value={editing.kind} onValueChange={(kind) => {
                    const entry = entryByWord.get(editing.word.toLowerCase());
                    setEditing({ ...draftFor(editing.word, kind as ChoiceQuizKind, entry), id: editing.id });
                  }} options={KINDS.map((kind) => ({ value: kind, label: KIND_LABEL[kind] }))} />
                </Field>
              </div>
              <Field label="词性"><Input value={editing.pos} onChange={(event) => setEditing({ ...editing, pos: event.target.value })} placeholder="v. / adj. / n." /></Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="中文义项快照" hint="没有匹配词条时作为校验依据；词条义项变化后不会静默复用。"><Input value={editing.translation ?? ""} onChange={(event) => setEditing({ ...editing, translation: event.target.value, ...(editing.kind === "zh2word" ? { clue: event.target.value } : {}) })} /></Field>
                <Field label="英文释义快照" hint="没有匹配词条时作为校验依据。"><Input value={editing.definition ?? ""} onChange={(event) => setEditing({ ...editing, definition: event.target.value, ...(editing.kind === "def2word" ? { clue: event.target.value } : {}) })} /></Field>
              </div>
              <div className="space-y-2.5">
                {editing.options.map((option, index) => (
                  <div key={index} className="rounded-lg bg-background-200 p-3">
                    <div className="mb-2 flex flex-wrap items-center gap-2">
                      <span className="t-mono-12 text-gray-700">选项 {index + 1}</span>
                      <Button size="sm" variant={option.correct ? "default" : "secondary"} onClick={() => updateOption(index, { correct: true })}>{option.correct ? "正确答案" : "设为正确"}</Button>
                      {!option.correct ? <Select size="sm" className="w-28" value={option.role} onValueChange={(role) => updateOption(index, { role: role as QuizOption["role"] })} options={[{ value: "confusable", label: "易混项" }, { value: "contrast", label: "对照项" }]} /> : null}
                    </div>
                    <Input value={option.text} onChange={(event) => updateOption(index, { text: event.target.value })} placeholder={editing.kind === "word2def" || editing.kind === "def2word" ? "英文释义或单词" : "中文释义或单词"} />
                    {option.role === "confusable" && !option.correct ? <Input className="mt-2" value={option.note ?? ""} onChange={(event) => updateOption(index, { note: event.target.value })} placeholder="与正确答案的关键差异" /> : null}
                  </div>
                ))}
              </div>
              <div className="space-y-3 rounded-lg border border-gray-300 bg-background-200 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="t-label-14 font-medium text-gray-1000">投稿与版本</p>
                    <p className="t-label-12 mt-1 text-gray-700">
                      {PUBLICATION_LABEL[normalizeQuizContribution(editing.contribution).status]} · 本机 r{normalizeQuizContribution(editing.contribution).revision}
                      {normalizeQuizContribution(editing.contribution).publicRevision ? ` · 公共 r${normalizeQuizContribution(editing.contribution).publicRevision}` : ""}
                    </p>
                  </div>
                  {normalizeQuizContribution(editing.contribution).status === "published" ? (
                    <Button size="sm" variant="secondary" onClick={() => {
                      const current = library.questions.find((question) => question.id === editing.id);
                      setEditing(null);
                      if (current) setStopping(current);
                    }}>停止后续同步</Button>
                  ) : null}
                </div>
                <p className="t-label-12 text-gray-700">个人编辑不会覆盖公共 revision。当前只记录投稿准备与举报，GitHub 授权后再逐题上传。</p>
                {quizContributionHasLocalChanges(editing) ? <p className="t-label-12 text-amber-900">这道题在公共快照之后已有本地修改。</p> : null}
                {editing.reports?.length ? (
                  <div className="space-y-2">
                    {editing.reports.slice(0, 3).map((report) => (
                      <div key={report.id} className="rounded-md bg-background-100 p-2.5">
                        <p className="t-label-12 text-gray-1000">{REPORT_KIND_LABEL[report.kind]} · {REPORT_STATUS_LABEL[report.status]} · 针对 r{report.questionRevision}</p>
                        <p className="mt-1 whitespace-pre-wrap text-[13px] text-gray-700">{report.reason}</p>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={() => setEditing(null)}>取消</Button>
          <Button onClick={submitQuestion}>保存题目</Button>
        </DialogFooter>
      </Dialog>

      <Dialog open={Boolean(previewing)} onOpenChange={(open) => { if (!open) setPreviewing(null); }} widthClass="max-w-lg" mobileFull>
        <DialogHeader title="学习卡预览" desc="选项顺序与正式学习一致，此处只预览，不记录评分。" />
        <DialogBody>
          {previewing ? (
            <div className="wv-card space-y-4 rounded-xl border border-gray-300 bg-background-100 p-5">
              <div className="flex items-center justify-between gap-3">
                <span className="t-label-12 text-gray-700">{KIND_LABEL[previewing.kind]}</span>
                <Badge size="sm" variant="blue">{previewing.hideWord ? "隐藏词头" : previewing.word}</Badge>
              </div>
              <p className="t-h-18 text-gray-1000">{previewing.hideWord ? previewing.clue || "请选择对应单词" : previewing.word}</p>
              <div className="grid gap-2">
                {previewQuestion?.options.map((option, index) => (
                  <div key={index} className="flex items-center gap-3 rounded-lg border border-gray-300 p-3">
                    <span className="t-mono-12 text-gray-700">{String.fromCharCode(65 + index)}</span>
                    <span className="min-w-0 flex-1 text-sm text-gray-1000">{option.text || "空选项"}</span>
                    {option.correct ? <Badge size="sm" variant="green">正确</Badge> : null}
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </DialogBody>
        <DialogFooter><Button onClick={() => setPreviewing(null)}>关闭预览</Button></DialogFooter>
      </Dialog>

      <Dialog open={Boolean(reporting)} onOpenChange={(open) => { if (!open) setReporting(null); }} widthClass="max-w-lg" mobileFull>
        <DialogHeader title="记录举报或纠错" desc="记录会随这道个人题进入加密同步与备份，当前不会上传到公共仓库。" />
        <DialogBody>
          {reporting ? (
            <div className="space-y-4">
              <div className="rounded-lg bg-background-200 p-3">
                <p className="t-label-14 font-medium text-gray-1000">{reporting.word} · {KIND_LABEL[reporting.kind]}</p>
                <p className="t-label-12 mt-1 text-gray-700">针对本机 r{normalizeQuizContribution(reporting.contribution).revision} 记录原因。</p>
              </div>
              <Field label="记录类型">
                <Select value={reportKind} onValueChange={(value) => setReportKind(value as QuizContributionReportKind)} options={[
                  { value: "correction", label: "纠错" },
                  { value: "withdrawal", label: "撤回" },
                ]} />
              </Field>
              <Field label="原因" hint="请写清需要复核或撤回的内容，最多 500 字。">
                <Textarea value={reportReason} onChange={(event) => setReportReason(event.target.value)} maxLength={500} rows={5} placeholder="例如：正确选项与英文释义不一致" />
              </Field>
            </div>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={() => setReporting(null)}>取消</Button>
          <Button disabled={!reportReason.trim()} onClick={() => {
            if (!reporting) return;
            const id = addReport(library.id, reporting.id, reportKind, reportReason);
            if (!id) {
              toast.error("记录失败，请稍后重试");
              return;
            }
            setReporting(null);
            setReportReason("");
            toast.success("举报或纠错记录已保存，并随当前用户空间同步");
          }}>保存记录</Button>
        </DialogFooter>
      </Dialog>

      <Dialog open={Boolean(stopping)} onOpenChange={(open) => { if (!open) setStopping(null); }} widthClass="max-w-md" mobileFull>
        <DialogHeader title="停止后续同步" desc="停止后不再发布这道题的新版本，也不能恢复为仅自己或已发布。已经公开的旧版本不会自动消失。" />
        <DialogBody>
          {stopping ? <p className="text-sm text-gray-700">{stopping.word} 的公共 r{normalizeQuizContribution(stopping.contribution).publicRevision} 会保留为历史快照。</p> : null}
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={() => setStopping(null)}>取消</Button>
          <Button variant="error" onClick={() => {
            if (!stopping) return;
            const ok = stopContribution(library.id, stopping.id);
            setStopping(null);
            if (ok) toast.success("已停止这道题的后续同步");
            else toast.error("状态已变化，请刷新后重试");
          }}>确认停止</Button>
        </DialogFooter>
      </Dialog>

      <Dialog open={moveOpen} onOpenChange={setMoveOpen} widthClass="max-w-md" mobileFull>
        <DialogHeader title="移动个人题目" desc={`把选中的 ${selected.size} 道题移到另一个用户级题库，词库引用不受影响。`} />
        <DialogBody><Field label="目标题库"><Select value={moveTarget} onValueChange={setMoveTarget} options={libraries.filter((item) => item.id !== library.id).map((item) => ({ value: item.id, label: `${item.name}（${item.questions.length} 题）` }))} /></Field></DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={() => setMoveOpen(false)}>取消</Button>
          <Button disabled={!moveTarget} onClick={() => {
            moveQuestions(library.id, moveTarget, selectedIds);
            setMoveOpen(false);
            setSelected(new Set());
            toast.success(`已移动 ${selectedIds.length} 道题`);
          }}>确认移动</Button>
        </DialogFooter>
      </Dialog>
    </Card>
  );
}
