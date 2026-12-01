"use client";

import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
  Archive, BookOpen, Brain, FileDown, FileJson, Layers, Pause, Pencil, RotateCcw, Trash2,
} from "lucide-react";
import type { Wordbook } from "@/lib/types";
import { serializeBookDoc } from "@/lib/serializers";
import { studyStateOf } from "@/lib/study/queue";
import { useAppStore } from "@/lib/store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import {
  Dialog, DialogBody, DialogFooter, DialogHeader, DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/overlay";
import { downloadText, slugify } from "@/lib/utils";

/**
 * 词库级操作的唯一菜单：书架卡片与词库工作区共用同一套顺序与文案。
 * extraItems 只用于窄屏工作区，把词条级快捷入口放在同一张菜单顶部。
 */
export function BookActionsMenu({
  book,
  trigger,
  align = "end",
  onOpen,
  onStudy,
  onExportStudio,
  onRequestDelete,
  extraItems,
}: {
  book: Wordbook;
  trigger: ReactNode;
  align?: "start" | "end";
  onOpen: () => void;
  onStudy: () => void;
  onExportStudio: () => void;
  onRequestDelete: () => void;
  extraItems?: ReactNode;
}) {
  const state = studyStateOf(book);
  const active = state === "active";
  const paused = state === "paused";
  const archived = state === "archived";
  const updateBook = useAppStore((s) => s.updateBook);
  const setBookStudyState = useAppStore((s) => s.setBookStudyState);
  const resetBookStudyProgress = useAppStore((s) => s.resetBookStudyProgress);
  const [renameOpen, setRenameOpen] = useState(false);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [name, setName] = useState(book.name);
  const [description, setDescription] = useState(book.description ?? "");
  const [cover, setCover] = useState(book.meta?.coverEmoji ?? "");

  const openRename = () => {
    setName(book.name);
    setDescription(book.description ?? "");
    setCover(book.meta?.coverEmoji ?? "");
    setRenameOpen(true);
  };

  const restore = () => {
    if (archived) {
      setRestoreOpen(true);
      return;
    }
    setBookStudyState(book.id, "active");
    toast.success(`已恢复「${book.name}」的学习`);
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
        <DropdownMenuContent align={align}>
          {extraItems}
          {extraItems ? <DropdownMenuSeparator /> : null}
          {active ? (
            <DropdownMenuItem onSelect={onStudy}>
              <Brain className="size-3.5" /> 开始学习
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem onSelect={onOpen}>
            <BookOpen className="size-3.5" /> 打开词库
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={openRename}>
            <Pencil className="size-3.5" /> 重命名 / 编辑信息
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => {
              useAppStore.getState().duplicateBook(book.id);
              toast.success("已复制成一册新的");
            }}
          >
            <Layers className="size-3.5" /> 复制词库
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onExportStudio}>
            <FileDown className="size-3.5" /> 导出工作室
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => {
              downloadText(`${slugify(book.name)}.json`, serializeBookDoc(book));
              toast.success("已导出 JSON", { description: "包含字段表与全部词条，可再次导入" });
            }}
          >
            <FileJson className="size-3.5" /> 导出 JSON（含字段表）
          </DropdownMenuItem>
          {active ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() => {
                  setBookStudyState(book.id, "paused");
                  toast.success(`已暂停「${book.name}」的学习`);
                }}
              >
                <Pause className="size-3.5" /> 暂停学习
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => {
                  setBookStudyState(book.id, "archived");
                  toast.success(`已归档「${book.name}」`);
                }}
              >
                <Archive className="size-3.5" /> 归档
              </DropdownMenuItem>
            </>
          ) : (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={restore}>
                <RotateCcw className="size-3.5" /> 恢复学习
              </DropdownMenuItem>
              {paused ? (
                <DropdownMenuItem
                  onSelect={() => {
                    setBookStudyState(book.id, "archived");
                    toast.success(`已归档「${book.name}」`);
                  }}
                >
                  <Archive className="size-3.5" /> 归档
                </DropdownMenuItem>
              ) : null}
            </>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem danger onSelect={onRequestDelete}>
            <Trash2 className="size-3.5" /> 删除词库
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={renameOpen} onOpenChange={setRenameOpen}>
        <DialogHeader title="词库信息" desc="名称同时用于封面与导出文件名。" />
        <DialogBody className="space-y-3">
          <div className="space-y-1.5">
            <div className="t-label-13 font-medium text-gray-900">名称</div>
            <Input value={name} onChange={(event) => setName(event.target.value)} autoFocus />
          </div>
          <div className="space-y-1.5">
            <div className="t-label-13 font-medium text-gray-900">描述</div>
            <Input value={description} onChange={(event) => setDescription(event.target.value)} placeholder="一句话说明这个词库" />
          </div>
          <div className="space-y-1.5">
            <div className="t-label-13 font-medium text-gray-900">封面表情</div>
            <Input value={cover} onChange={(event) => setCover(event.target.value)} placeholder="例如 📖" className="w-24" />
          </div>
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={() => setRenameOpen(false)}>取消</Button>
          <Button
            onClick={() => {
              updateBook(book.id, {
                name: name.trim() || book.name,
                description,
                meta: { ...book.meta, coverEmoji: cover },
              });
              setRenameOpen(false);
              toast.success("已保存");
            }}
          >
            保存
          </Button>
        </DialogFooter>
      </Dialog>

      <Dialog open={restoreOpen} onOpenChange={setRestoreOpen}>
        <DialogHeader
          title="恢复词库学习"
          desc={`「${book.name}」目前正处在归档休息的状态。重新唤醒它的时候，你是想顺着原本的记忆进度继续背下去，还是干脆把所有词条都重置成未学状态呢？`}
        />
        <DialogBody>
          <p className="t-label-13 text-gray-800">
            顺着原计划继续的话，之前的到期时间和遗忘记录都会完好地保留下来。要是选择重置，所有词条都会忘掉过去、重新变回新词，之前辛苦攒下的复习进度可就彻底清零了哟。
          </p>
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={() => setRestoreOpen(false)}>取消</Button>
          <Button
            onClick={() => {
              setBookStudyState(book.id, "active");
              toast.success(`已按原计划恢复「${book.name}」`);
              setRestoreOpen(false);
            }}
          >
            按原计划继续
          </Button>
          <Button
            variant="error"
            onClick={() => {
              resetBookStudyProgress(book.id);
              setBookStudyState(book.id, "active");
              toast.success(`已重置「${book.name}」的学习记录`);
              setRestoreOpen(false);
            }}
          >
            重置学习记录
          </Button>
        </DialogFooter>
      </Dialog>
    </>
  );
}
