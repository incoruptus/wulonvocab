"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AlertCircle, Check, Clock, Database, Eye, Pencil, Play, RefreshCw, Save, Square, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import type { Entry } from "@/lib/types";
import { useAppStore } from "@/lib/store";
import { uid } from "@/lib/utils";
import type { AiQuizCandidateRecord, AiQuizTask, AiQuizTaskItemStatus, AiQuizTaskStatus } from "@/lib/study/aiQuizTypes";
import { ignoreAiQuizCandidate, writeAiQuizCandidate } from "@/lib/study/aiQuizCandidates";
import { getAiQuizBudgetStatus, setAiQuizHourlyLimit } from "@/lib/study/aiQuizBudget";
import {
  cancelAiQuizTask,
  createAiQuizTaskFromPlan,
  deleteAiQuizTask,
  listAiQuizTasks,
  pauseAiQuizTask,
  planAiQuizTask,
  retryAiQuizTask,
  startAiQuizTask,
  type AiQuizTaskPlan,
} from "@/lib/study/aiQuizTasks";
import { listAiQuizCandidates } from "@/lib/study/aiQuizCandidates";
import { buildAiQuizRequest } from "@/lib/study/quizAi";
import { validateQuizQuestion, firstDefinition, firstTranslation } from "@/lib/study/quiz";
import type { PersonalQuizQuestion } from "@/lib/study/quizBank";
import { quizSenseMatches } from "@/lib/study/quizSense";
import type { ChoiceQuizKind } from "@/lib/study/types";
import { Button, IconButton } from "@/components/ui/button";
import { Checkbox, Field, Input } from "@/components/ui/field";
import { Select } from "@/components/ui/select";
import { Badge, Card, EmptyState, SegmentedControl } from "@/components/ui/misc";
import { Dialog, DialogBody, DialogFooter, DialogHeader } from "@/components/ui/overlay";
import { QUIZ_KIND_LABEL, QuizQuestionPreview } from "./QuizQuestionPreview";
import { AiQuizCandidateEditor } from "./AiQuizCandidateEditor";

const KINDS = Object.keys(QUIZ_KIND_LABEL) as ChoiceQuizKind[];
const TASK_STATUS_LABEL: Record<AiQuizTaskStatus, string> = {
  queued: "等待中",
  running: "生成中",
  paused: "已暂停",
  completed: "已完成",
  cancelled: "已取消",
};
const TASK_STATUS_VARIANT: Record<AiQuizTaskStatus, "gray" | "blue" | "amber" | "green" | "red"> = {
  queued: "gray",
  running: "blue",
  paused: "amber",
  completed: "green",
  cancelled: "red",
};
const ITEM_STATUS_LABEL: Record<AiQuizTaskItemStatus, string> = {
  queued: "等待中",
  running: "生成中",
  success: "已通过",
  partial: "部分成功",
  failed: "失败",
  skipped: "已跳过",
};
const ITEM_STATUS_VARIANT: Record<AiQuizTaskItemStatus, "gray" | "blue" | "amber" | "green" | "red"> = {
  queued: "gray",
  running: "blue",
  success: "green",
  partial: "amber",
  failed: "red",
  skipped: "gray",
};

type Tab = "generate" | "candidates" | "tasks";
type Scope = "filtered" | "all" | "selected";

function formatTime(value: number): string {
  return new Date(value).toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function personalQuestionFor(candidate: AiQuizCandidateRecord): PersonalQuizQuestion {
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

function duplicateKey(word: string, kind: ChoiceQuizKind): string {
  return `${word.trim().toLowerCase()}|${kind}`;
}

export function AiQuizGenerator({
  entries,
  initialEntryIds,
  initialKinds,
  initialLibraryId,
}: {
  entries: Entry[];
  initialEntryIds?: string[];
  initialKinds?: ChoiceQuizKind[];
  initialLibraryId?: string;
}) {
  const sources = useAppStore((state) => state.lookupSources);
  const libraries = useAppStore((state) => state.quizLibraries);
  const savePersonalQuestion = useAppStore((state) => state.savePersonalQuizQuestion);
  const [tab, setTab] = useState<Tab>("generate");
  const [tasks, setTasks] = useState<AiQuizTask[]>([]);
  const [candidates, setCandidates] = useState<AiQuizCandidateRecord[]>([]);
  const [budget, setBudget] = useState<Awaited<ReturnType<typeof getAiQuizBudgetStatus>> | null>(null);
  const [budgetDraft, setBudgetDraft] = useState("30");
  const budgetDirty = useRef(false);
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);
  const [planning, setPlanning] = useState(false);
  const [plan, setPlan] = useState<AiQuizTaskPlan | null>(null);
  const runningIds = useRef(new Set<string>());

  const [scope, setScope] = useState<Scope>(initialEntryIds?.length ? "selected" : "filtered");
  const [query, setQuery] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set(initialEntryIds ?? []));
  const [kinds, setKinds] = useState<ChoiceQuizKind[]>(initialKinds?.length ? [...initialKinds] : [...KINDS]);
  const [mode, setMode] = useState<"missing" | "regenerate">("missing");
  const [sourceId, setSourceId] = useState("");
  const [targetLibraryId, setTargetLibraryId] = useState(initialLibraryId ?? "");
  const [candidateQuery, setCandidateQuery] = useState("");
  const [candidateKind, setCandidateKind] = useState<"all" | ChoiceQuizKind>("all");
  const [showIgnored, setShowIgnored] = useState(false);
  const [previewing, setPreviewing] = useState<PersonalQuizQuestion | null>(null);
  const [editing, setEditing] = useState<AiQuizCandidateRecord | null>(null);
  const [pendingSave, setPendingSave] = useState<PersonalQuizQuestion | null>(null);
  const [saveError, setSaveError] = useState("");

  const refresh = useCallback(async () => {
    const [nextTasks, nextCandidates, nextBudget] = await Promise.all([
      listAiQuizTasks(),
      listAiQuizCandidates(),
      getAiQuizBudgetStatus(),
    ]);
    setTasks(nextTasks);
    setCandidates(nextCandidates);
    setBudget(nextBudget);
    if (!budgetDirty.current) setBudgetDraft(String(nextBudget.hourlyLimit));
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => { void refresh(); }, 0);
    return () => window.clearTimeout(timer);
  }, [refresh]);
  useEffect(() => {
    if (!tasks.some((task) => task.status === "running")) return;
    const timer = window.setInterval(() => { void refresh(); }, 1200);
    return () => window.clearInterval(timer);
  }, [tasks, refresh]);
  useEffect(() => () => {
    for (const id of runningIds.current) void pauseAiQuizTask(id);
  }, []);

  const aiSources = useMemo(() => sources.filter((source) => source.kind === "ai"), [sources]);
  const selectedSource = aiSources.find((source) => source.id === sourceId)
    ?? aiSources.find((source) => source.enabled)
    ?? aiSources[0];

  const targetLibrary = libraries.find((library) => library.id === targetLibraryId) ?? libraries[0];

  const uniqueEntries = useMemo(() => {
    const seen = new Set<string>();
    return entries.filter((entry) => {
      const translation = firstTranslation(entry);
      const definition = firstDefinition(entry);
      const key = [entry.headword.trim().toLowerCase(), translation?.pos || definition?.pos || "", translation?.text ?? "", definition?.text ?? ""].join("|");
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [entries]);
  const filteredEntries = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return keyword ? uniqueEntries.filter((entry) => entry.headword.toLowerCase().includes(keyword)) : uniqueEntries;
  }, [uniqueEntries, query]);
  const manualEntries = useMemo(() => uniqueEntries.filter((entry) => selectedIds.has(entry.id)), [uniqueEntries, selectedIds]);
  const generationEntries = scope === "filtered" ? filteredEntries : scope === "all" ? uniqueEntries : manualEntries;
  const entryByWord = useMemo(() => new Map(uniqueEntries.map((entry) => [entry.headword.trim().toLowerCase(), entry])), [uniqueEntries]);
  const personalCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const library of libraries) {
      for (const question of library.questions) {
        const key = duplicateKey(question.word, question.kind);
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
    return counts;
  }, [libraries]);

  const visibleCandidates = useMemo(() => candidates.filter((candidate) => {
    if (!showIgnored && candidate.ignored) return false;
    const keyword = candidateQuery.trim().toLowerCase();
    return (!keyword || candidate.target.word.toLowerCase().includes(keyword))
      && (candidateKind === "all" || candidate.question.kind === candidateKind);
  }), [candidates, candidateQuery, candidateKind, showIgnored]);

  const candidateIssue = useCallback((candidate: AiQuizCandidateRecord): string => {
    const validated = validateQuizQuestion(candidate.question, {
      word: candidate.target.word,
      pos: candidate.target.pos,
      kind: candidate.question.kind,
      translation: candidate.target.translation,
      definition: candidate.target.definition,
    });
    if (!validated) return "未通过当前校验";
    const entry = entryByWord.get(candidate.target.word.trim().toLowerCase());
    if (entry && !quizSenseMatches({ ...candidate.question, id: "candidate", updatedAt: 0, translation: candidate.target.translation, definition: candidate.target.definition }, entry)) {
      return "词条义项已变化";
    }
    return "";
  }, [entryByWord]);

  const taskSource = (task: AiQuizTask) => aiSources.find((source) => source.id === task.sourceId);
  const canRunTask = (task: AiQuizTask) => {
    const source = taskSource(task);
    return Boolean(source?.enabled && source.config.model?.trim() === task.model && source.config.baseUrl?.trim());
  };

  const startTask = async (task: AiQuizTask) => {
    const source = taskSource(task);
    if (!source) {
      toast.error("任务对应的 AI 数据源已不存在，请新建生成任务");
      return;
    }
    if (!canRunTask(task)) {
      toast.error("请先启用该 AI 数据源，并确认模型与 Base URL 未变化");
      return;
    }
    runningIds.current.add(task.id);
    setBusyTaskId(task.id);
    try {
      const finalTask = await startAiQuizTask(task.id, source);
      toast.success(finalTask.status === "completed" ? "批量任务已完成，候选可在候选页查看" : `任务已${TASK_STATUS_LABEL[finalTask.status]}`);
      await refresh();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      runningIds.current.delete(task.id);
      setBusyTaskId(null);
    }
  };

  const openPlan = async () => {
    if (!selectedSource?.enabled) {
      toast.error("请选择并启用一个 AI 数据源");
      return;
    }
    if (!selectedSource.config.baseUrl?.trim() || !selectedSource.config.model?.trim()) {
      toast.error("请先配置 AI 数据源的 Base URL 与模型");
      return;
    }
    if (!generationEntries.length || !kinds.length) {
      toast.error("请选择至少一个单词和一个子型");
      return;
    }
    setPlanning(true);
    try {
      const nextPlan = await planAiQuizTask({
        name: `${selectedSource.label} · ${mode === "missing" ? "补缺失" : "重新生成"}`,
        mode,
        sourceId: selectedSource.id,
        model: selectedSource.config.model,
        items: generationEntries.map((entry) => ({ request: buildAiQuizRequest(entry, uniqueEntries), kinds })),
      });
      setPlan(nextPlan);
    } catch (error) {
      toast.error(`预检失败：${(error as Error).message}`);
    } finally {
      setPlanning(false);
    }
  };

  const confirmPlan = async () => {
    if (!plan || !selectedSource) return;
    if (!canRunTask(plan.task)) {
      toast.error("AI 数据源状态或模型已变化，请关闭计划并重新预检");
      return;
    }
    setBusyTaskId(plan.task.id);
    runningIds.current.add(plan.task.id);
    try {
      const task = await createAiQuizTaskFromPlan(plan);
      setPlan(null);
      setTab("tasks");
      await startTask(task);
    } finally {
      runningIds.current.delete(plan.task.id);
      setBusyTaskId(null);
    }
  };

  const requestSave = (question: PersonalQuizQuestion) => {
    setEditing(null);
    setSaveError("");
    setPendingSave(question);
  };

  const confirmSave = () => {
    if (!pendingSave || !targetLibrary) return;
    const validated = validateQuizQuestion(pendingSave, {
      word: pendingSave.word,
      pos: pendingSave.pos,
      kind: pendingSave.kind,
      translation: pendingSave.translation,
      definition: pendingSave.definition,
    });
    const entry = entryByWord.get(pendingSave.word.trim().toLowerCase());
    if (!validated || (entry && !quizSenseMatches(pendingSave, entry))) {
      setSaveError("题目未通过当前校验，或词条义项已变化。请返回编辑后再保存。");
      return;
    }
    savePersonalQuestion(targetLibrary.id, { ...pendingSave, ...validated, updatedAt: Date.now() });
    setPendingSave(null);
    toast.success(`已保存到「${targetLibrary.name}」，将随用户空间同步`);
  };

  const toggleKind = (kind: ChoiceQuizKind) => {
    setKinds((current) => current.includes(kind) ? current.filter((item) => item !== kind) : [...current, kind]);
  };
  const toggleWord = (id: string) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const activeTaskCount = tasks.filter((task) => task.status === "running" || task.status === "queued").length;
  const activeCandidateCount = candidates.filter((candidate) => !candidate.ignored).length;
  const pendingDuplicateCount = pendingSave ? personalCounts.get(duplicateKey(pendingSave.word, pendingSave.kind)) ?? 0 : 0;

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="t-h-20 text-gray-1000">AI 生成选择题</h2>
          <p className="t-label-13 mt-1 max-w-[72ch] text-gray-800">学习与批量生成共用本机候选。生成不会直接改写个人题库，预览或编辑并确认后才入库同步。</p>
        </div>
        <Button size="sm" variant="secondary" loading={planning} disabled={planning} onClick={() => void refresh()}><RefreshCw className="size-3.5" /> 刷新本机状态</Button>
      </div>

      <Card className="space-y-4">
        <SegmentedControl<Tab>
          value={tab}
          onValueChange={setTab}
          grow
          options={[
            { value: "generate", label: "批量生成" },
            { value: "candidates", label: `本机候选 ${activeCandidateCount}` },
            { value: "tasks", label: `生成任务 ${activeTaskCount ? `· ${activeTaskCount}` : ""}` },
          ]}
        />

        {tab === "generate" ? (
          <div className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="AI 数据源" hint="只使用已启用的 AI 源，凭据仅在请求发出时注入。">
                <Select
                  value={selectedSource?.id ?? ""}
                  onValueChange={setSourceId}
                  placeholder="选择 AI 数据源"
                  options={aiSources.map((source) => ({ value: source.id, label: `${source.label}${source.enabled ? "" : "（已停用）"}`, disabled: !source.enabled }))}
                />
              </Field>
              <Field label="生成方式">
                <SegmentedControl<"missing" | "regenerate">
                  value={mode}
                  onValueChange={setMode}
                  grow
                  options={[{ value: "missing", label: "只补缺失" }, { value: "regenerate", label: "重新生成" }]}
                />
              </Field>
            </div>
            {!aiSources.some((source) => source.enabled) ? (
              <div className="rounded-lg bg-amber-700/10 p-3 text-sm text-amber-900">
                还没有启用的 AI 数据源。<Link href="/settings/sources" className="font-medium underline">前往配置</Link>
              </div>
            ) : null}

            <div className="space-y-3 border-t border-gray-300 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="t-h-14 text-gray-1000">选择单词</h3>
                <SegmentedControl<Scope>
                  size="sm"
                  value={scope}
                  onValueChange={setScope}
                  options={[
                    { value: "filtered", label: "筛选结果" },
                    { value: "all", label: "全部词条" },
                    { value: "selected", label: `手动选择 ${selectedIds.size}` },
                  ]}
                />
              </div>
              <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="输入单词筛选…" />
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="secondary" onClick={() => setSelectedIds(new Set(filteredEntries.map((entry) => entry.id)))}>选择当前筛选</Button>
                <Button size="sm" variant="ghost" onClick={() => setSelectedIds(new Set())}>清空选择</Button>
                <span className="t-label-12 text-gray-700">本次将处理 {generationEntries.length} 个词，单次最多取前 20 个。</span>
              </div>
              <div className="max-h-64 divide-y divide-gray-300 overflow-y-auto rounded-lg border border-gray-300 scroll-thin">
                {filteredEntries.slice(0, 100).map((entry) => (
                  <label key={entry.id} className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-gray-100">
                    <Checkbox checked={selectedIds.has(entry.id)} onCheckedChange={() => toggleWord(entry.id)} aria-label={`选择 ${entry.headword}`} />
                    <span className="min-w-0 flex-1 truncate text-sm text-gray-1000">{entry.headword}</span>
                    <span className="t-label-12 text-gray-700">{entry.values["senses"] ? "已有义项" : "缺少义项"}</span>
                  </label>
                ))}
                {!filteredEntries.length ? <EmptyState title="没有匹配的词条" desc="换个关键词，或先在词库中添加单词。" /> : null}
                {filteredEntries.length > 100 ? <p className="t-label-12 bg-gray-100 p-3 text-gray-700">列表仅显示前 100 个匹配词；使用筛选或“选择当前筛选”可处理全部结果。</p> : null}
              </div>
            </div>

            <div className="space-y-3 border-t border-gray-300 pt-4">
              <h3 className="t-h-14 text-gray-1000">选择题子型</h3>
              <div className="grid gap-2 sm:grid-cols-2">
                {KINDS.map((kind) => (
                  <label key={kind} className="flex cursor-pointer items-center gap-3 rounded-lg border border-gray-300 p-3">
                    <Checkbox checked={kinds.includes(kind)} onCheckedChange={() => toggleKind(kind)} aria-label={QUIZ_KIND_LABEL[kind]} />
                    <span className="text-sm text-gray-1000">{QUIZ_KIND_LABEL[kind]}</span>
                  </label>
                ))}
              </div>
              <p className="t-label-12 leading-5 text-gray-700">一个词一次请求，最多四题。同批中某个子型不合法时，其他成功结果仍会保存。</p>
            </div>

            <div className="grid gap-3 border-t border-gray-300 pt-4 sm:grid-cols-[1fr_auto]">
              <Field label="每小时请求预算" hint="学习与批量共享。请求发出前占额度，失败也计入；默认 30 次。">
                <Input type="number" min={1} max={100} value={budgetDraft} onChange={(event) => { budgetDirty.current = true; setBudgetDraft(event.target.value); }} />
              </Field>
              <Button size="sm" variant="secondary" className="self-end" onClick={() => {
                const value = Number(budgetDraft);
                if (!Number.isFinite(value)) { toast.error("请输入有效预算"); return; }
                budgetDirty.current = false;
                void setAiQuizHourlyLimit(value).then(refresh).then(() => toast.success("每小时请求预算已保存"));
              }}>保存预算</Button>
            </div>
            {budget ? (
              <div className="flex flex-wrap gap-x-6 gap-y-2 rounded-lg bg-gray-100 p-3 t-label-12 text-gray-800">
                <span>本小时已用 {budget.usedThisHour} / {budget.hourlyLimit} 次</span>
                <span>剩余 {budget.remaining} 次</span>
                <span>{new Date(budget.resetAt).toLocaleTimeString("zh-CN")} 重置</span>
                {budget.cooldownUntil ? <span className="text-amber-900">冷却至 {new Date(budget.cooldownUntil).toLocaleTimeString("zh-CN")}</span> : null}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-300 pt-4">
              <p className="t-label-12 max-w-[60ch] leading-5 text-gray-700">只发送目标词、义项与最多 12 个同词性候选词，不发送复习记录、标签、笔记、设备标识或 API Key。</p>
              <Button loading={planning} disabled={planning || !generationEntries.length || !kinds.length} onClick={() => void openPlan()}><Play className="size-3.5" /> 预览生成计划</Button>
            </div>
          </div>
        ) : null}

        {tab === "candidates" ? (
          <div className="space-y-4">
            <div className="grid items-end gap-3 sm:grid-cols-[1fr_auto]">
              <Field label="确认入库的目标题库" hint="候选本身只在本机，不会同步，但会进入完整账户备份；保存后才会进入个人题库。">
                <Select
                  value={targetLibrary?.id ?? ""}
                  onValueChange={setTargetLibraryId}
                  placeholder="选择个人题库"
                  options={libraries.map((library) => ({ value: library.id, label: `${library.name}（${library.questions.length} 题）` }))}
                />
              </Field>
              {!libraries.length ? <Link href="/settings/quiz?panel=libraries" className="t-label-13 text-blue-900 hover:underline">先新建题库</Link> : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Input value={candidateQuery} onChange={(event) => setCandidateQuery(event.target.value)} placeholder="筛选候选单词…" className="h-8 min-w-40 flex-1 text-[13px]" />
              <Select size="sm" value={candidateKind} onValueChange={(value) => setCandidateKind(value as typeof candidateKind)} options={[{ value: "all", label: "全部子型" }, ...KINDS.map((kind) => ({ value: kind, label: QUIZ_KIND_LABEL[kind] }))]} />
              <label className="flex items-center gap-2 text-[13px] text-gray-800"><Checkbox checked={showIgnored} onCheckedChange={(checked) => setShowIgnored(checked === true)} aria-label="显示已忽略" /> 显示已忽略</label>
            </div>
            {visibleCandidates.length ? (
              <div className="divide-y divide-gray-300 border-t border-gray-300">
                {visibleCandidates.map((candidate) => {
                  const issue = candidateIssue(candidate);
                  const duplicates = personalCounts.get(duplicateKey(candidate.target.word, candidate.question.kind)) ?? 0;
                  return (
                    <div key={candidate.key} className="space-y-3 py-4">
                      <div className="flex flex-wrap items-start gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="t-label-14 font-medium text-gray-1000">{candidate.target.word}</span>
                            <Badge size="sm" variant="blue">{QUIZ_KIND_LABEL[candidate.question.kind]}</Badge>
                            {candidate.ignored ? <Badge size="sm">已忽略</Badge> : null}
                            {issue ? <Badge size="sm" variant="red">{issue}</Badge> : <Badge size="sm" variant="green">校验通过</Badge>}
                            {duplicates ? <Badge size="sm" variant="amber">已有 {duplicates} 道同词同子型个人题</Badge> : null}
                          </div>
                          <p className="t-label-12 mt-1 text-gray-700">{candidate.model} · {formatTime(candidate.updatedAt)}</p>
                        </div>
                        <div className="flex shrink-0 gap-1">
                          <IconButton size="sm" label="预览候选" onClick={() => setPreviewing(personalQuestionFor(candidate))}><Eye className="size-3.5" /></IconButton>
                          <IconButton size="sm" label="编辑候选" onClick={() => setEditing(candidate)}><Pencil className="size-3.5" /></IconButton>
                          <IconButton size="sm" label={candidate.ignored ? "恢复候选" : "忽略候选"} onClick={() => void (candidate.ignored
                            ? writeAiQuizCandidate({ ...candidate, ignored: false, updatedAt: Date.now() })
                            : ignoreAiQuizCandidate(candidate.key)).then(refresh).then(() => toast.success(candidate.ignored ? "候选已恢复" : "候选已忽略"))}>
                            {candidate.ignored ? <RefreshCw className="size-3.5" /> : <X className="size-3.5" />}
                          </IconButton>
                        </div>
                      </div>
                      <p className="line-clamp-2 text-sm text-gray-800">{candidate.question.kind === "def2word" || candidate.question.kind === "zh2word" ? candidate.question.clue : candidate.question.options.find((option) => option.correct)?.text}</p>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="t-label-12 text-gray-700">目标：{targetLibrary?.name ?? "尚未选择题库"}</span>
                        <Button size="sm" disabled={!targetLibrary || Boolean(issue) || candidate.ignored} onClick={() => requestSave(personalQuestionFor(candidate))}><Save className="size-3.5" /> 保存为个人题</Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <EmptyState icon={<Database className="size-5" />} title={candidates.length ? "没有匹配的候选" : "还没有本机 AI 候选"} desc="批量生成或学习命中的 AI 题会出现在这里。候选可预览、编辑、忽略，确认后保存到个人题库。" action={<Button size="sm" variant="secondary" onClick={() => setTab("generate")}>去批量生成</Button>} />
            )}
          </div>
        ) : null}

        {tab === "tasks" ? (
          <div className="space-y-3">
            {tasks.length ? tasks.map((task) => {
              const done = task.items.filter((item) => ["success", "partial", "failed", "skipped"].includes(item.status)).length;
              const retryable = task.items.map((item, index) => ({ item, index })).filter(({ item }) => item.status === "failed" || item.status === "partial" || (task.status !== "running" && task.status !== "paused" && item.status === "queued"));
              return (
                <div key={task.id} className="space-y-3 rounded-xl border border-gray-300 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="t-label-14 font-medium text-gray-1000">{task.name}</h3>
                        <Badge size="sm" variant={TASK_STATUS_VARIANT[task.status]}>{TASK_STATUS_LABEL[task.status]}</Badge>
                      </div>
                      <p className="t-label-12 mt-1 text-gray-700">{task.model} · {formatTime(task.createdAt)} · 已请求 {task.requestsUsed ?? 0} 次</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {task.status === "running" ? <Button size="sm" variant="secondary" loading={busyTaskId === task.id} onClick={() => void pauseAiQuizTask(task.id).then(refresh)}>暂停</Button> : null}
                      {task.status === "queued" || task.status === "paused" ? <Button size="sm" loading={busyTaskId === task.id} onClick={() => void startTask(task)}><Play className="size-3.5" /> {task.status === "paused" ? "继续" : "开始"}</Button> : null}
                      {task.status === "paused" || task.status === "cancelled" ? <Button size="sm" variant="secondary" onClick={() => void cancelAiQuizTask(task.id).then(refresh)}><Square className="size-3.5" /> 取消</Button> : null}
                      {retryable.length && task.status !== "running" && task.status !== "queued" ? <Button size="sm" variant="secondary" onClick={() => void retryAiQuizTask(task.id, retryable.map(({ index }) => index)).then(() => startTask({ ...task, status: "queued" }))}><RefreshCw className="size-3.5" /> 重试失败项</Button> : null}
                      {task.status !== "running" ? <IconButton size="sm" label="删除任务记录" onClick={() => void deleteAiQuizTask(task.id).then(refresh).then(() => toast.success("任务记录已删除，候选仍保留"))}><Trash2 className="size-3.5" /></IconButton> : null}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-gray-300"><div className="h-full bg-blue-700" style={{ width: `${task.items.length ? done / task.items.length * 100 : 100}%` }} /></div>
                    <span className="t-label-12 text-gray-700">{done} / {task.items.length} 词</span>
                  </div>
                  {task.error ? <p className="t-label-13 text-amber-900">{task.error}</p> : null}
                  <div className="divide-y divide-gray-300 border-t border-gray-300">
                    {task.items.map((item, index) => (
                      <div key={`${item.request.target.word}-${index}`} className="flex flex-wrap items-center gap-2 py-2">
                        <span className="min-w-24 flex-1 text-sm text-gray-1000">{item.request.target.word}</span>
                        <span className="t-label-12 text-gray-700">{item.kinds.length ? item.kinds.map((kind) => QUIZ_KIND_LABEL[kind]).join("、") : "已有候选"}</span>
                        <Badge size="sm" variant={ITEM_STATUS_VARIANT[item.status]}>{ITEM_STATUS_LABEL[item.status]}</Badge>
                        {item.error ? <span className="w-full text-[12px] leading-5 text-gray-700">{item.error}</span> : null}
                      </div>
                    ))}
                  </div>
                </div>
              );
            }) : (
              <EmptyState icon={<Clock className="size-5" />} title="还没有生成任务" desc="生成任务会保存在本机。暂停或关闭页面后，已完成结果保留，可从剩余项目继续。" action={<Button size="sm" variant="secondary" onClick={() => setTab("generate")}>创建生成任务</Button>} />
            )}
          </div>
        ) : null}
      </Card>

      <Dialog open={Boolean(plan)} onOpenChange={(open) => { if (!open && !busyTaskId) setPlan(null); }} widthClass="max-w-xl" mobileFull>
        <DialogHeader title="确认生成计划" desc="这是付费网络请求。确认后才会创建任务并开始生成。" />
        <DialogBody className="space-y-4">
          {plan ? (
            <>
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-lg bg-gray-100 p-3"><p className="t-label-12 text-gray-700">处理单词</p><p className="t-h-18 text-gray-1000">{plan.task.items.length}</p></div>
                <div className="rounded-lg bg-gray-100 p-3"><p className="t-label-12 text-gray-700">待生成题</p><p className="t-h-18 text-gray-1000">{plan.questionCount}</p></div>
                <div className="rounded-lg bg-gray-100 p-3"><p className="t-label-12 text-gray-700">最多请求</p><p className="t-h-18 text-gray-1000">{plan.requestCount}</p></div>
              </div>
              {plan.limited ? <p className="t-label-13 text-amber-900">选择超过单次上限，本次只处理前 20 个词与最多 40 道题。</p> : null}
              <div className="space-y-2 t-label-13 text-gray-800">
                <p>数据源：{selectedSource?.label} · {plan.task.model}</p>
                <p>已有候选跳过：{plan.skippedQuestions} 题。候选词不足或目标为空的词也会跳过，不消耗请求。</p>
                <p>发送范围：目标词、词性、中英文义项，以及最多 12 个同词性候选词。</p>
                <p>结果先保存为本机候选，不同步，但会进入完整账户备份。只有后续确认入库的个人题才会同步。</p>
                <p>具体费用以服务商账单为准。可暂停后续任务，当前请求结束后不再开新请求。</p>
              </div>
            </>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" disabled={Boolean(busyTaskId)} onClick={() => setPlan(null)}>取消</Button>
          <Button loading={Boolean(busyTaskId)} disabled={!plan?.requestCount} onClick={() => void confirmPlan()}><Play className="size-3.5" /> 确认并开始</Button>
        </DialogFooter>
      </Dialog>

      <Dialog open={Boolean(previewing)} onOpenChange={(open) => { if (!open) setPreviewing(null); }} widthClass="max-w-lg" mobileFull>
        <DialogHeader title="学习卡预览" desc="选项顺序与正式学习一致，此处只预览，不记录评分。" />
        <DialogBody>{previewing ? <QuizQuestionPreview question={previewing} /> : null}</DialogBody>
        <DialogFooter><Button onClick={() => setPreviewing(null)}>关闭预览</Button></DialogFooter>
      </Dialog>

      {editing ? <AiQuizCandidateEditor key={editing.key} candidate={editing} onClose={() => setEditing(null)} onSave={requestSave} /> : null}

      <Dialog open={Boolean(pendingSave)} onOpenChange={(open) => { if (!open) { setPendingSave(null); setSaveError(""); } }} widthClass="max-w-md" mobileFull>
        <DialogHeader title="确认保存为个人题" desc={`目标题库：${targetLibrary?.name ?? "未选择"}`} />
        <DialogBody className="space-y-3">
          {pendingSave ? (
            <>
              <p className="t-label-14 text-gray-1000">{pendingSave.word} · {QUIZ_KIND_LABEL[pendingSave.kind]}</p>
              <p className="t-label-13 leading-6 text-gray-800">将创建稳定题目 ID 与义项快照，并随当前用户空间同步。本机候选保留，不会被覆盖或删除。</p>
              {pendingDuplicateCount ? (
                <div className="flex gap-2 rounded-lg bg-amber-700/10 p-3 text-sm text-amber-900">
                  <AlertCircle className="mt-0.5 size-4 shrink-0" />
                  <p>该题库层已有 {pendingDuplicateCount} 道同词同子型题。确认后仍会另存为新题，不覆盖原题。</p>
                </div>
              ) : null}
              {saveError ? <p className="t-label-13 text-red-900">{saveError}</p> : null}
            </>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={() => { setPendingSave(null); setSaveError(""); }}>取消</Button>
          <Button disabled={!targetLibrary} onClick={confirmSave}><Check className="size-3.5" /> 确认入库</Button>
        </DialogFooter>
      </Dialog>
    </section>
  );
}
