"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { Wordbook } from "@/lib/types";
import { useAppStore } from "@/lib/store";
import { listAiQuizCandidates } from "@/lib/study/aiQuizCandidates";
import { resolvePublicQuizBank } from "@/lib/study/publicQuizBankProvider";
import { loadPublicQuizCoverage, type PublicQuizCoverageSnapshot } from "@/lib/study/quizBank";
import { analyzeQuizCoverage } from "@/lib/study/quizCoverage";
import { listQuizReports } from "@/lib/study/quizReports";

export function BookQuizCoverageSummary({ book }: { book: Wordbook }) {
  const settings = useAppStore((state) => state.settings);
  const library = useAppStore((state) => state.quizLibraries.find((item) => item.id === book.quizLibraryId));
  const resolved = useMemo(() => resolvePublicQuizBank(settings), [settings]);
  const [snapshot, setSnapshot] = useState<PublicQuizCoverageSnapshot | null>(null);
  const [candidates, setCandidates] = useState<Awaited<ReturnType<typeof listAiQuizCandidates>>>([]);
  const [reportedIds, setReportedIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const [nextCandidates, reports] = await Promise.all([listAiQuizCandidates(), listQuizReports()]);
          if (controller.signal.aborted) return;
          setCandidates(nextCandidates);
          setReportedIds(new Set(reports.map((report) => report.sharedId).filter((id): id is string => Boolean(id))));
          if (resolved.mode === "off") {
            setSnapshot({ state: "off", checkedAt: Date.now(), questions: [], withdrawals: [], integrity: "unverified" });
          } else if (resolved.url) {
            const nextSnapshot = await loadPublicQuizCoverage(resolved.url, book.entries.map((entry) => entry.headword), { signal: controller.signal });
            if (!controller.signal.aborted) setSnapshot(nextSnapshot);
          }
        } finally {
          if (!controller.signal.aborted) setLoading(false);
        }
      })();
    }, 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [book, resolved.mode, resolved.url]);

  const result = useMemo(() => analyzeQuizCoverage({
    entries: book.entries,
    personalQuestions: library?.questions ?? [],
    candidates,
    publicSnapshot: snapshot,
    reportedQuestionIds: reportedIds,
  }), [book.entries, library, candidates, snapshot, reportedIds]);
  const summary = result.summary;
  const unknown = !snapshot || summary.unavailable > 0 || summary.disabled > 0;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-background-200 p-3" data-testid="book-quiz-coverage-summary">
      <div>
        <p className="t-label-13 font-medium text-gray-900">公共覆盖{loading ? "正在计算…" : unknown ? "暂无法完整计算" : ` ${summary.coveragePercent}%`}</p>
        <p className="t-label-12 mt-1 text-gray-700">
          {unknown ? "读取失败或公共源停用时不会误报缺题。" : `目前还有 ${summary.missing} 个子型缺题，${summary.uncertain} 个子型尚待确认，另有 ${summary.toGenerate} 个子型已经就绪、可以直接补题啦。`}
        </p>
      </div>
      <Link href={`/settings/quiz?book=${encodeURIComponent(book.id)}`} className="t-label-13 text-blue-900 hover:underline">查看覆盖缺口</Link>
    </div>
  );
}
