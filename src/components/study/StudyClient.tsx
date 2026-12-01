"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { useAppStore } from "@/lib/store";
import { studyOverview, studyStateOf } from "@/lib/study/queue";
import { batchSelectionFromParams, type BatchIntent, type BatchSelection } from "@/lib/study/batch";
import { StudySession } from "@/components/study/StudySession";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/misc";

export function StudyClient() {
  const searchParams = useSearchParams();
  const id = searchParams.get("id") ?? "";
  const hydrated = useAppStore((s) => s.hydrated);
  const book = useAppStore((s) => s.books.find((b) => b.id === id));
  const setBookStudyState = useAppStore((s) => s.setBookStudyState);
  const batch = batchSelectionFromParams(searchParams);
  const rawIntent = searchParams.get("intent");
  const intent: BatchIntent = rawIntent === "review" || rawIntent === "cram" ? rawIntent : "new";
  const sessionBatch: BatchSelection | null = batch ?? (intent === "cram" ? { dimension: "random", size: 8 } : null);

  if (!hydrated) {
    return <div className="flex h-dvh items-center justify-center text-gray-800">正在载入…</div>;
  }
  if (!book) {
    return (
      <div className="flex h-dvh items-center justify-center">
        <EmptyState
          title="未找到该词库"
          desc="无法开始学习。"
          action={
            <Link href="/books">
              <Button variant="secondary">返回词库列表</Button>
            </Link>
          }
        />
      </div>
    );
  }
  const state = studyStateOf(book);
  if (state !== "active" && intent !== "cram") {
    const due = studyOverview(book).due;
    const paused = state === "paused";
    return (
      <div className="flex h-dvh items-center justify-center px-4">
        <EmptyState
          title={paused ? "这个词库已暂停" : "这个词库已归档"}
          desc={
            paused
              ? `词库暂停期间，任务不会算进你的每日目标里，不过词条本身的记忆到期时间还是会顺着日历自然往前走。${due > 0 ? `目前有 ${due} 个词到期。` : ""}`
              : "归档功能已经为你妥善封存了全部词条内容与学习历史。等哪天打算恢复学习的时候，既可以顺着原来的计划接着背，也能一键重置学习记录从头来过。"
          }
          action={
            <div className="flex flex-wrap justify-center gap-2">
              {paused ? (
                <Button
                  onClick={() => {
                    setBookStudyState(book.id, "active");
                    toast.success(`已恢复「${book.name}」的学习`);
                  }}
                >
                  恢复学习
                </Button>
              ) : (
                <Link href="/books">
                  <Button>去词库列表恢复</Button>
                </Link>
              )}
              <Link href="/books">
                <Button variant="secondary">返回词库列表</Button>
              </Link>
            </div>
          }
        />
      </div>
    );
  }
  return <StudySession book={book} batch={sessionBatch} intent={sessionBatch ? intent : undefined} />;
}
