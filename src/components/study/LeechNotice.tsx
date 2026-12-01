"use client";

import { useEffect, useState } from "react";
import { CalendarClock, PenLine, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import type { Entry, Wordbook } from "@/lib/types";
import { useAppStore } from "@/lib/store";
import { studyConfigOf } from "@/lib/study/queue";
import { leechInfoOf } from "@/lib/study/leech";
import { cx, formatDateTime } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogFooter, DialogHeader } from "@/components/ui/overlay";

/** 顽固词半阈值预告、正式标记与三种处置入口。 */
export function LeechNotice({
  book,
  entry,
  onEdit,
}: {
  book: Wordbook;
  entry: Entry;
  onEdit?: () => void;
}) {
  const setEntrySuspension = useAppStore((s) => s.setEntrySuspension);
  const resetEntrySrs = useAppStore((s) => s.resetEntrySrs);
  const [now, setNow] = useState(0);
  const [resetOpen, setResetOpen] = useState(false);
  useEffect(() => {
    const raf = requestAnimationFrame(() => setNow(Date.now()));
    return () => cancelAnimationFrame(raf);
  }, []);

  const info = leechInfoOf(entry, now, studyConfigOf(book).leechThreshold);
  if (info.level === "none") return null;

  const suspended = info.level === "suspended";
  const leech = info.level === "leech";
  const title = suspended
    ? "这个词已暂时搁置"
    : leech
      ? `顽固词 · 已忘记 ${info.lapses} 次`
      : `易忘词小提醒 · 这个词已经累计忘掉 ${info.lapses}/${info.threshold} 次了呢`;

  const suspend = (days: 7 | 30) => {
    setEntrySuspension(book.id, entry.id, days);
    toast.success(`已搁置 ${days} 天，学习记录保持不变`);
  };

  return (
    <section
      aria-label="顽固词提醒"
      className={cx(
        "space-y-3 rounded-xl border p-3.5",
        leech ? "border-red-300 bg-red-700/5" : "border-amber-300 bg-amber-700/5",
      )}
    >
      <div>
        <div className={cx("t-label-13 font-medium", leech ? "text-red-900" : "text-amber-900")}>{title}</div>
        <p className="t-label-12 mt-1 text-gray-800">
          {suspended
            ? `它会在 ${formatDateTime(info.until!)} 后自动回到原来的复习队列里。在这段冷静期里，既不会改动它原有的到期时间，也不会抹掉你以前攒下的学习记录。`
            : leech
              ? "碰上硬骨头就先别硬磕啦。你可以把它暂时搁置几天冷静一下，或者去改改卡片、给单次要记的信息减减肥，再不然干脆让它降级重新学起也很不错哟。"
              : `再忘掉 ${Math.max(0, info.threshold - info.lapses)} 次，这个词就要正式荣升为顽固词了哟。趁现在先去调整一下卡片内容，或者亲手为它补一条印象深刻的例句吧。`}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {suspended ? (
          <Button
            size="sm"
            onClick={() => {
              setEntrySuspension(book.id, entry.id, null);
              toast.success("已解除搁置，按原计划继续");
            }}
          >
            <RotateCcw className="size-3.5" /> 立即恢复
          </Button>
        ) : leech ? (
          <>
            <Button size="sm" variant="secondary" onClick={() => suspend(7)}>
              <CalendarClock className="size-3.5" /> 搁置 7 天
            </Button>
            <Button size="sm" variant="secondary" onClick={() => suspend(30)}>
              <CalendarClock className="size-3.5" /> 搁置 30 天
            </Button>
          </>
        ) : null}
        {onEdit ? (
          <Button size="sm" variant="tertiary" onClick={onEdit}>
            <PenLine className="size-3.5" /> 改卡
          </Button>
        ) : null}
        {leech ? (
          <Button size="sm" variant="tertiary" onClick={() => setResetOpen(true)}>
            降级重学
          </Button>
        ) : null}
      </div>

      <Dialog open={resetOpen} onOpenChange={setResetOpen}>
        <DialogHeader title="降级为未学？" desc="这样做会完好留住词条本身的内容、标签与星标，只把挂在它身上的学习记录和搁置状态清理干净。" />
        <DialogBody>
          <p className="t-label-13 text-gray-800">清理过后，它就会像初次见面一样重新陪你走一遍新词三步流程。当然，之前在这个词上攒下的 R(30)、复习次数与遗忘次数也会一并归零，干干净净地从头开始。</p>
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={() => setResetOpen(false)}>
            取消
          </Button>
          <Button
            onClick={() => {
              resetEntrySrs(book.id, entry.id);
              setResetOpen(false);
              toast.success("已降级为未学，内容已保留");
            }}
          >
            确认降级重学
          </Button>
        </DialogFooter>
      </Dialog>
    </section>
  );
}
