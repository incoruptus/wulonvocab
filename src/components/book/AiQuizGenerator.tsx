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
          <p className="t-label-13 mt-1 max-w-[72ch] text-gray-800">日常学习与批量生成共用的是同一个本机 AI 候选库。AI 生成出来的题目不会自作主张直接写进你的个人题库，一定要等你亲自预览或编辑、点头确认入库之后，才会正式进入个人题库并跟随同步。</p>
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
              <Field label="AI 数据源" hint="这里只会调用你已经启用的 AI 数据源，而 API Key 等凭据只会在请求真正发出的那一刻才在本机注入。">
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
                {filteredEntries.length > 100 ? <p className="t-label-12 bg-gray-100 p-3 text-gray-700">下方列表默认只为你展示前 100 个匹配的词条。要是想一口气处理更多，配合上面的筛选器或者点击「选择当前筛选」就能把它们全部兜进来啦。</p> : null}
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
              <p className="t-label-12 leading-5 text-gray-700">每个单词只发一次请求，一口气最多为你生成四个子型的题目。就算同一批里某个子型没能通过校验，其余校验合格的题目也依然会完好地保存下来。</p>
            </div>

            <div className="grid gap-3 border-t border-gray-300 pt-4 sm:grid-cols-[1fr_auto]">
              <Field label="每小时请求预算" hint="日常学习与批量出题共享同一份每小时请求预算。请求在发出的那一刻就会占用额度，就算中途失败也会计入次数，默认每小时上限是 30 次哟。">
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
              <p className="t-label-12 max-w-[60ch] leading-5 text-gray-700">请求时只会把目标词、义项和最多 12 个同词性的候选干扰词发给 AI，像你的复习记录、标签、个人笔记、设备标识还有 API Key 是绝对不会发出去的。</p>
              <Button loading={planning} disabled={planning || !generationEntries.length || !kinds.length} onClick={() => void openPlan()}><Play className="size-3.5" /> 预览生成计划</Button>
            </div>
          </div>
        ) : null}

        {tab === "candidates" ? (
          <div className="space-y-4">
            <div className="grid items-end gap-3 sm:grid-cols-[1fr_auto]">
              <Field label="确认入库的目标题库" hint="AI 候选题本身只安静地留在本机独立数据库里，不参与日常跨端同步，但会稳妥地装进完整账户备份中。只有被你挑中并确认保存的题目，才会正式进入个人题库。">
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
              <EmptyState icon={<Database className="size-5" />} title={candidates.length ? "没有匹配的候选" : "还没有本机 AI 候选"} desc="无论是批量生成出来的，还是平时学习时命中的 AI 题，都会整整齐齐地汇集在这里。你可以慢慢预览、修改或忽略它们，觉得满意的再确认收进个人题库就好了。" action={<Button size="sm" variant="secondary" onClick={() => setTab("generate")}>去批量生成</Button>} />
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
              <EmptyState icon={<Clock className="size-5" />} title="还没有生成任务" desc="批量生成任务会实时保存在本机。就算中途暂停或者不小心关掉了页面，已经生成的成果也全都留着，下次回来随时能接着剩下的词继续跑。" action={<Button size="sm" variant="secondary" onClick={() => setTab("generate")}>创建生成任务</Button>} />
            )}
          </div>
        ) : null}
      </Card>

      <Dialog open={Boolean(plan)} onOpenChange={(open) => { if (!open && !busyTaskId) setPlan(null); }} widthClass="max-w-xl" mobileFull>
        <DialogHeader title="确认生成计划" desc="这一步会向你配置的 AI 服务商发起付费网络请求，等你按下确认之后，才会正式创建任务并开始生成哟。" />
        <DialogBody className="space-y-4">
          {plan ? (
            <>
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-lg bg-gray-100 p-3"><p className="t-label-12 text-gray-700">处理单词</p><p className="t-h-18 text-gray-1000">{plan.task.items.length}</p></div>
                <div className="rounded-lg bg-gray-100 p-3"><p className="t-label-12 text-gray-700">待生成题</p><p className="t-h-18 text-gray-1000">{plan.questionCount}</p></div>
                <div className="rounded-lg bg-gray-100 p-3"><p className="t-label-12 text-gray-700">最多请求</p><p className="t-h-18 text-gray-1000">{plan.requestCount}</p></div>
              </div>
              {plan.limited ? <p className="t-label-13 text-amber-900">勾选的数量超出了单次批量上限呢，这一轮会先帮你处理前 20 个词（最多生成 40 道题）。</p> : null}
              <div className="space-y-2 t-label-13 text-gray-800">
                <p>数据源：{selectedSource?.label} · {plan.task.model}</p>
                <p>已有候选跳过：{plan.skippedQuestions} 道题。如果遇到同词性候选干扰词不够、或者还没有填写释义的词条，系统会自动帮你跳过，不会白白浪费请求额度的。</p>
                <p>实际发送的数据范围仅限：目标词头、词性、中英文义项，以及最多 12 个同词性的候选词。</p>
                <p>生成出来的结果会先作为本机候选妥善存好，虽然不走日常同步，但会包含在完整账户备份里。只有等你后续确认入库变成了个人题，它才会跟着同步走。</p>
                <p>实际产生的费用请以你的 AI 服务商账单为准。生成期间随时可以点暂停，系统会在当前这一个单词的请求跑完后立刻停手，不再发起新请求。</p>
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
        <DialogHeader title="学习卡预览" desc="这里的选项排列顺序和正式学习时一模一样，不过在这儿点选纯粹是为了让你预览手感，不会记入真实评分的，随便点点看吧。" />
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
              <p className="t-label-13 leading-6 text-gray-800">确认之后会为它分配稳定的题目 ID 并拍下义项快照，接着随你的个人题库一起跨端同步。原本的本机候选依然会留在原地，不会被覆盖或删掉。</p>
              {pendingDuplicateCount ? (
                <div className="flex gap-2 rounded-lg bg-amber-700/10 p-3 text-sm text-amber-900">
                  <AlertCircle className="mt-0.5 size-4 shrink-0" />
                  <p>该题库层已经有 {pendingDuplicateCount} 道同词同子型的题目了呢。确认之后依然会为你另存为一道新题，绝对不会粗暴地覆盖掉你原来的题目。</p>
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
