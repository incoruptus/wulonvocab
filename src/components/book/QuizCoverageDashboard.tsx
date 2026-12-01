"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AlertCircle, ArrowUpRight, Check, ChevronDown, RefreshCw, Sparkles } from "lucide-react";
import type { Wordbook } from "@/lib/types";
import { useAppStore } from "@/lib/store";
import { listAiQuizCandidates } from "@/lib/study/aiQuizCandidates";
import { resolvePublicQuizBank } from "@/lib/study/publicQuizBankProvider";
import { loadPublicQuizCoverage, type PublicQuizCoverageSnapshot } from "@/lib/study/quizBank";
import { analyzeQuizCoverage, QUIZ_COVERAGE_KINDS, type PublicCoverageState, type QuizCoverageRow } from "@/lib/study/quizCoverage";
import { listQuizReports } from "@/lib/study/quizReports";
import type { ChoiceQuizKind } from "@/lib/study/types";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input } from "@/components/ui/field";
import { Select } from "@/components/ui/select";
import { Card, EmptyState } from "@/components/ui/misc";
import { PublicQuizBankSettings, PublicQuizBankSummary } from "@/components/settings/PublicQuizBankSettings";
import { QUIZ_KIND_LABEL } from "./QuizQuestionPreview";
import { cx } from "@/lib/utils";

const PUBLIC_STATE_LABEL: Record<PublicCoverageState, string> = {
  covered: "公共已覆盖",
  uncertain: "义项待确认",
  missing: "公共缺失",
  unavailable: "暂不可用",
  disabled: "公共已停用",
};

const PUBLIC_STATE_DOT: Record<PublicCoverageState, string> = {
  covered: "bg-green-700",
  uncertain: "bg-amber-700",
  missing: "bg-red-700",
  unavailable: "bg-gray-500",
  disabled: "bg-gray-500",
};

const KIND_SHORT_LABEL: Record<ChoiceQuizKind, string> = {
  word2def: "看词选英义",
  def2word: "看英义选词",
  zh2word: "看中文选词",
  word2zh: "看词选中文",
};

type CoverageFilter = "all" | "missing" | "generate" | "personal" | "candidate";

function matchesFilter(row: QuizCoverageRow, filter: CoverageFilter): boolean {
  if (filter === "missing") return row.publicState === "missing" || row.publicState === "uncertain";
  if (filter === "generate") return row.toGenerate;
  if (filter === "personal") return row.personal;
  if (filter === "candidate") return row.candidate;
  return true;
}

export function QuizCoverageDashboard({
  books,
  initialBookId,
  onGenerate,
}: {
  books: Wordbook[];
  initialBookId?: string;
  onGenerate: (entryIds: string[], kinds: ChoiceQuizKind[], bookId: string) => void;
}) {
  const settings = useAppStore((state) => state.settings);
  const libraries = useAppStore((state) => state.quizLibraries);
  const resolved = useMemo(() => resolvePublicQuizBank(settings), [settings]);
  const [selectedBookId, setSelectedBookId] = useState(initialBookId ?? books[0]?.id ?? "");
  const selectedBook = books.find((book) => book.id === selectedBookId) ?? books[0];
  const selectedLibrary = libraries.find((library) => library.id === selectedBook?.quizLibraryId);
  const [snapshot, setSnapshot] = useState<PublicQuizCoverageSnapshot | null>(null);
  const [candidates, setCandidates] = useState<Awaited<ReturnType<typeof listAiQuizCandidates>>>([]);
  const [reportedIds, setReportedIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<CoverageFilter>("all");
  const [kindFilter, setKindFilter] = useState<"all" | ChoiceQuizKind>("all");
  const [query, setQuery] = useState("");
  const [visibleCount, setVisibleCount] = useState(100);
  const [selectedEntries, setSelectedEntries] = useState<Set<string>>(new Set());
  const [expandedEntries, setExpandedEntries] = useState<Set<string>>(new Set());
  const [sourceOpen, setSourceOpen] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);

  const load = useCallback(async (force = false) => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setLoading(true);
    try {
      const [nextCandidates, reports] = await Promise.all([listAiQuizCandidates(), listQuizReports()]);
      if (controller.signal.aborted) return;
      setCandidates(nextCandidates);
      setReportedIds(new Set(reports.map((report) => report.sharedId).filter((id): id is string => Boolean(id))));
      if (!selectedBook) return;
      if (resolved.mode === "off") {
        setSnapshot({ state: "off", checkedAt: Date.now(), questions: [], withdrawals: [], integrity: "unverified" });
        return;
      }
      if (!resolved.url) {
        setSnapshot({ state: "error", checkedAt: Date.now(), questions: [], withdrawals: [], integrity: "unverified", error: "公共题库地址无效" });
        return;
      }
      const nextSnapshot = await loadPublicQuizCoverage(resolved.url, selectedBook.entries.map((entry) => entry.headword), {
        force,
        signal: controller.signal,
      });
      if (!controller.signal.aborted) setSnapshot(nextSnapshot);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [resolved.mode, resolved.url, selectedBook]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => {
      window.clearTimeout(timer);
      controllerRef.current?.abort();
    };
  }, [load]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setVisibleCount(100);
      setSelectedEntries(new Set());
      setExpandedEntries(new Set());
    }, 0);
    return () => window.clearTimeout(timer);
  }, [selectedBookId, filter, kindFilter, query]);

  const result = useMemo(() => analyzeQuizCoverage({
    entries: selectedBook?.entries ?? [],
    personalQuestions: selectedLibrary?.questions ?? [],
    candidates,
    publicSnapshot: snapshot,
    reportedQuestionIds: reportedIds,
  }), [selectedBook, selectedLibrary, candidates, snapshot, reportedIds]);

  const filteredRows = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return result.rows.filter((row) => matchesFilter(row, filter)
      && (kindFilter === "all" || row.kind === kindFilter)
      && (!keyword || `${row.word} ${row.translation ?? ""} ${row.definition ?? ""}`.toLowerCase().includes(keyword)));
  }, [result.rows, filter, kindFilter, query]);

  const groupedRows = useMemo(() => {
    const groups = new Map<string, QuizCoverageRow[]>();
    for (const row of filteredRows) {
      const list = groups.get(row.entryId) ?? [];
      list.push(row);
      groups.set(row.entryId, list);
    }
    return [...groups.values()];
  }, [filteredRows]);

  const generationRows = result.rows.filter((row) => row.toGenerate && (kindFilter === "all" || row.kind === kindFilter));
  const generationWords = new Set(generationRows.map((row) => row.entryId));
  const generationKinds = QUIZ_COVERAGE_KINDS.filter((kind) => generationRows.some((row) => row.kind === kind));
  const selectableGroups = groupedRows.filter((rows) => rows.some((row) => row.toGenerate));
  const selectableIds = new Set(selectableGroups.map((rows) => rows[0].entryId));
  const selectedSelectableCount = [...selectedEntries].filter((id) => selectableIds.has(id)).length;
  const allSelected = selectableGroups.length > 0 && selectedSelectableCount === selectableGroups.length;
  const selectedGenerationRows = result.rows.filter((row) => selectedEntries.has(row.entryId) && row.toGenerate
    && (kindFilter === "all" || row.kind === kindFilter));
  const selectedGenerationWords = new Set(selectedGenerationRows.map((row) => row.entryId));
  const selectedGenerationKinds = QUIZ_COVERAGE_KINDS.filter((kind) => selectedGenerationRows.some((row) => row.kind === kind));
  const summary = result.summary;
  const coverageLabel = summary.disabled === summary.total && summary.total > 0
    ? "未计算"
    : summary.unavailable === summary.total && summary.total > 0
      ? "待读取"
      : `${summary.coveragePercent}%`;

  const toggleEntry = (entryId: string) => {
    if (!selectableIds.has(entryId)) return;
    setSelectedEntries((previous) => {
      const next = new Set(previous);
      if (next.has(entryId)) next.delete(entryId);
      else next.add(entryId);
      return next;
    });
  };

  const toggleAll = () => {
    setSelectedEntries(allSelected ? new Set() : new Set(selectableIds));
  };

  const toggleExpanded = (entryId: string) => {
    setExpandedEntries((previous) => {
      const next = new Set(previous);
      if (next.has(entryId)) next.delete(entryId);
      else next.add(entryId);
      return next;
    });
  };

  if (!books.length) {
    return <Card><EmptyState title="还没有可检查的词库" desc="先去创建一本词库，回来就能一眼看清它和公共选择题题库之间还有多少覆盖缺口啦。" action={<Link href="/books" className="text-blue-900 hover:underline">前往词库</Link>} /></Card>;
  }

  return (
    <div className="space-y-4" data-testid="quiz-coverage">
      <Card className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <Field label="检查词库">
            <Select
              value={selectedBook?.id ?? ""}
              onValueChange={setSelectedBookId}
              options={books.map((book) => ({ value: book.id, label: `${book.name}（${book.entries.length} 词）` }))}
            />
          </Field>
          <Button size="sm" variant="secondary" disabled={loading} onClick={() => { void load(true); }}>
            <RefreshCw className={loading ? "size-3.5 animate-spin" : "size-3.5"} /> 刷新覆盖
          </Button>
        </div>
        <div className="rounded-lg bg-background-200 p-3">
          <PublicQuizBankSummary showManageLink={false} />
        </div>
        <Card className="grid grid-cols-2 gap-px overflow-hidden bg-gray-300 p-0 lg:grid-cols-4" data-testid="coverage-summary">
          <SummaryCell label="公共精确覆盖" value={coverageLabel} hint={`${summary.covered} / ${summary.total} 个子型`} />
          <SummaryCell label="公共缺失" value={summary.missing} hint={`${summary.uncertain} 个待确认`} />
          <SummaryCell label="已有候选" value={summary.candidateReady} hint="可预览后入库" />
          <SummaryCell label="可批量补题" value={generationWords.size} hint="按词去重" />
        </Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-300 pt-4">
          <div className="min-w-0">
            <p className="t-label-13 font-medium text-gray-900">当前公共源：{resolved.label}</p>
            <p className="t-label-12 mt-1 text-gray-700">
              个人覆盖按「{selectedBook?.name ?? "当前词库"}」引用的题库计算{selectedLibrary ? `：${selectedLibrary.name}` : "：尚未关联"}。
            </p>
          </div>
          <Button disabled={!generationWords.size || loading} onClick={() => selectedBook && onGenerate([...generationWords], generationKinds, selectedBook.id)}>
            <Sparkles className="size-4" /> 批量补题{generationWords.size ? `（${generationWords.size} 词）` : ""}
          </Button>
        </div>
        {snapshot?.error ? (
          <div className="flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-amber-900" role="status">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <p className="t-label-12 leading-5">{snapshot.error}。此时不会把读取失败当成公共缺题。</p>
          </div>
        ) : null}
      </Card>

      <Card className="overflow-hidden p-0">
        <button
          type="button"
          aria-expanded={sourceOpen}
          onClick={() => setSourceOpen((open) => !open)}
          className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-gray-100"
        >
          <span className="min-w-0 flex-1">
            <span className="t-label-13 block font-medium text-gray-900">管理公共题库来源</span>
            <span className="t-label-12 mt-0.5 block text-gray-700">无论你是选用官方源、自定义源还是暂时停用公共题库读取，都不会影响到你自己的个人题库。</span>
          </span>
          <ChevronDown className={cx("size-4 shrink-0 text-gray-700 transition-transform", sourceOpen && "rotate-180")} />
        </button>
        {sourceOpen ? <div className="border-t border-gray-300 p-4"><PublicQuizBankSettings /></div> : null}
      </Card>

      <Card className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-[1fr_180px_180px]">
          <Field label="搜索缺口">
            <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索单词、中文或英文释义" aria-label="搜索覆盖缺口" />
          </Field>
          <Field label="覆盖状态">
            <Select value={filter} onValueChange={(value) => setFilter(value as CoverageFilter)} options={[
              { value: "all", label: "全部覆盖状态" },
              { value: "missing", label: "公共缺失与待确认" },
              { value: "generate", label: "可直接补题" },
              { value: "personal", label: "个人题已覆盖" },
              { value: "candidate", label: "已有 AI 候选" },
            ]} />
          </Field>
          <Field label="选择题子型">
            <Select value={kindFilter} onValueChange={(value) => setKindFilter(value as typeof kindFilter)} options={[
              { value: "all", label: "全部选择题子型" },
              ...QUIZ_COVERAGE_KINDS.map((kind) => ({ value: kind, label: QUIZ_KIND_LABEL[kind] })),
            ]} />
          </Field>
        </div>

        {selectedSelectableCount > 0 ? (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-blue-400 bg-blue-100 p-3">
            <span className="t-label-13 font-medium text-blue-900">已选 {selectedSelectableCount} 个词</span>
            <Button
              size="sm"
              disabled={!selectedGenerationWords.size || loading}
              onClick={() => selectedBook && onGenerate([...selectedGenerationWords], selectedGenerationKinds, selectedBook.id)}
            >
              <Sparkles className="size-3.5" /> 补选中词（{selectedGenerationWords.size}）
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSelectedEntries(new Set())}>清空选择</Button>
          </div>
        ) : null}

        {loading && !snapshot ? <p className="t-label-13 text-gray-800">正在读取公共题库并计算覆盖…</p> : null}
        {!groupedRows.length ? (
          <EmptyState title="没有符合筛选的题目" desc="换一个覆盖状态或者题型子型再看看吧。当公共题库源读取失败的时候，系统只会诚实显示暂不可用，不会瞎报成真实缺题来吓唬你的。" />
        ) : (
          <>
            <Card className="hidden overflow-hidden p-0 lg:block" data-coverage-list>
              <table className="w-full table-fixed">
                <colgroup>
                  <col className="w-10" />
                  <col className="w-[23%]" />
                  {QUIZ_COVERAGE_KINDS.map((kind) => <col key={kind} className="w-[17%]" />)}
                  <col className="w-12" />
                </colgroup>
                <thead className="bg-background-200 text-left">
                  <tr className="border-b border-gray-300">
                    <th className="px-3 py-2.5">
                      <Checkbox
                        checked={allSelected ? true : selectedSelectableCount > 0 ? "indeterminate" : false}
                        onCheckedChange={toggleAll}
                        disabled={!selectableGroups.length}
                        aria-label="选择全部可补题单词"
                      />
                    </th>
                    <th className="px-2 py-2.5 t-label-12 font-medium text-gray-700">单词</th>
                    {QUIZ_COVERAGE_KINDS.map((kind) => (
                      <th key={kind} className={cx("px-3 py-2.5 t-label-12 font-medium text-gray-700", kindFilter === kind && "bg-blue-100")}>{KIND_SHORT_LABEL[kind]}</th>
                    ))}
                    <th className="px-2 py-2.5"><span className="sr-only">操作</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-300">
                  {groupedRows.slice(0, visibleCount).map((rows) => {
                    const first = rows[0];
                    const selectable = rows.some((row) => row.toGenerate);
                    return (
                      <tr key={first.entryId} data-testid="coverage-word" className={cx("align-top", selectedEntries.has(first.entryId) && "bg-blue-100/40")}>
                        <td className="px-3 py-3">
                          <Checkbox
                            checked={selectedEntries.has(first.entryId)}
                            onCheckedChange={() => toggleEntry(first.entryId)}
                            disabled={!selectable}
                            aria-label={`选择 ${first.word} 的缺失子型`}
                          />
                        </td>
                        <td className="px-2 py-3">
                          <p className="t-label-14 font-medium text-gray-1000">{first.word}{first.pos ? <span className="ml-1.5 text-gray-700">{first.pos}</span> : null}</p>
                          <p className="t-label-12 mt-1 line-clamp-2 text-gray-700">{first.translation || "暂无中文义项"}</p>
                        </td>
                        {QUIZ_COVERAGE_KINDS.map((kind) => {
                          const row = rows.find((item) => item.kind === kind);
                          return (
                            <td key={kind} className={cx("px-3 py-3", kindFilter === kind && "bg-blue-100/30")}>
                              {row ? <CoverageCell row={row} onGenerate={onGenerate} bookId={selectedBook?.id ?? ""} /> : null}
                            </td>
                          );
                        })}
                        <td className="px-2 py-3">
                          <Link href={`/book?id=${encodeURIComponent(selectedBook?.id ?? "")}`} aria-label={`查看 ${first.word} 词条`} className="inline-grid size-8 place-items-center rounded-md text-gray-700 transition-colors hover:bg-gray-100 hover:text-gray-1000">
                            <ArrowUpRight className="size-4" />
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </Card>

            <Card className="overflow-hidden p-0 lg:hidden">
              {groupedRows.slice(0, visibleCount).map((rows) => {
                const first = rows[0];
                const selectable = rows.some((row) => row.toGenerate);
                const expanded = expandedEntries.has(first.entryId);
                const covered = rows.filter((row) => row.publicState === "covered").length;
                const missing = rows.filter((row) => row.publicState === "missing" || row.publicState === "uncertain").length;
                return (
                  <div key={first.entryId} className="border-b border-gray-300 last:border-b-0">
                    <div className="flex items-start gap-3 p-3">
                      <Checkbox
                        checked={selectedEntries.has(first.entryId)}
                        onCheckedChange={() => toggleEntry(first.entryId)}
                        disabled={!selectable}
                        aria-label={`选择 ${first.word} 的缺失子型`}
                      />
                      <button type="button" aria-expanded={expanded} onClick={() => toggleExpanded(first.entryId)} className="min-w-0 flex-1 text-left">
                        <span className="t-label-14 block font-medium text-gray-1000">{first.word}{first.pos ? <span className="ml-1.5 text-gray-700">{first.pos}</span> : null}</span>
                        <span className="t-label-12 mt-1 block text-gray-700">{first.translation || "暂无中文义项"}</span>
                        <span className="t-label-12 mt-1 block text-gray-700">公共覆盖 {covered}/{rows.length} 个子型{missing ? ` · ${missing} 个缺失或待确认` : ""}</span>
                      </button>
                      <button type="button" aria-label={`${expanded ? "收起" : "展开"} ${first.word} 的覆盖详情`} onClick={() => toggleExpanded(first.entryId)} className="grid size-8 shrink-0 place-items-center rounded-md text-gray-700 hover:bg-gray-100">
                        <ChevronDown className={cx("size-4 transition-transform", expanded && "rotate-180")} />
                      </button>
                    </div>
                    {expanded ? (
                      <div className="grid gap-2 border-t border-gray-300 bg-background-200 p-3 sm:grid-cols-2">
                        {rows.map((row) => <CoverageCell key={row.kind} row={row} onGenerate={onGenerate} bookId={selectedBook?.id ?? ""} />)}
                        <Link href={`/book?id=${encodeURIComponent(selectedBook?.id ?? "")}`} className="t-label-12 inline-flex items-center gap-1 text-blue-900 hover:underline sm:col-span-2">
                          查看词条 <ArrowUpRight className="size-3.5" />
                        </Link>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </Card>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="t-label-12 text-gray-700">显示 {Math.min(visibleCount, groupedRows.length)} / {groupedRows.length} 个词</p>
              {groupedRows.length > visibleCount ? <Button variant="secondary" onClick={() => setVisibleCount((count) => count + 100)}>再显示 {Math.min(100, groupedRows.length - visibleCount)} 个词</Button> : null}
            </div>
          </>
        )}
      </Card>
    </div>
  );
}

function SummaryCell({ label, value, hint }: { label: string; value: string | number; hint: string }) {
  return <div className="bg-background-200 p-3"><p className="t-label-12 text-gray-700">{label}</p><p className="t-h-20 mt-1 text-gray-1000">{value}</p><p className="t-label-12 mt-1 text-gray-700">{hint}</p></div>;
}

function CoverageCell({ row, onGenerate, bookId }: { row: QuizCoverageRow; onGenerate: (entryIds: string[], kinds: ChoiceQuizKind[], bookId: string) => void; bookId: string }) {
  return (
    <div className="min-w-0 space-y-1.5">
      <div className="flex items-center gap-1.5">
        <span aria-hidden className={cx("size-1.5 shrink-0 rounded-full", PUBLIC_STATE_DOT[row.publicState])} />
        <span className="t-label-12 text-gray-800">{PUBLIC_STATE_LABEL[row.publicState]}</span>
      </div>
      <div className="flex flex-wrap gap-x-2 gap-y-1 t-label-12 text-gray-700">
        {row.personal ? <span className="inline-flex items-center gap-1"><Check className="size-3" />个人</span> : null}
        {row.candidate ? <span className="inline-flex items-center gap-1"><Check className="size-3" />候选</span> : null}
      </div>
      {row.toGenerate ? (
        <button type="button" onClick={() => onGenerate([row.entryId], [row.kind], bookId)} className="inline-flex items-center gap-1 t-label-12 font-medium text-blue-900 hover:underline">
          <Sparkles className="size-3" /> 补题
        </button>
      ) : null}
    </div>
  );
}
