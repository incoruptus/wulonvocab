"use client";

import { useState } from "react";
import { toast } from "sonner";
import { DownloadCloud, Trash2, Upload } from "lucide-react";
import { useAppStore } from "@/lib/store";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/misc";
import { Dialog, DialogFooter, DialogHeader } from "@/components/ui/overlay";
import { downloadBlob, downloadText } from "@/lib/utils";
import { createFullBackup, FULL_BACKUP_EXTENSION, restoreFullBackup } from "@/lib/backup";
import { clearLocalBackupStores } from "@/lib/backupLocal";
import { clearReviewLog, listReviewLog, serializeReviewLog } from "@/lib/study/reviewLog";
import { clearAiClozeCache } from "@/lib/study/clozeAi";
import { clearQuizCache } from "@/lib/study/quizCache";
import { clearPublicQuizCache } from "@/lib/study/publicQuizBankCache";
import { clearAiQuizCandidates } from "@/lib/study/aiQuizCandidates";
import { clearAiQuizBudgetSettings, clearAiQuizTasksAndUsage } from "@/lib/study/aiQuizBudget";
import { clearLookupCache } from "@/lib/lookup/cache";
import { clearSourceCredentials } from "@/lib/credentials";
import { clearGitHubAuth, clearGitHubOAuthSession } from "@/lib/githubOAuth";

/** 备份与恢复：导出 / 恢复 JSON、清空所有数据 */
export function BackupSection() {
  const importBackupJson = useAppStore((s) => s.importBackupJson);
  const exportBackupJson = useAppStore((s) => s.exportBackupJson);
  const [clearOpen, setClearOpen] = useState(false);
  const [logClearOpen, setLogClearOpen] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [logCount, setLogCount] = useState<number | null>(null);
  const refreshLogCount = async () => setLogCount((await listReviewLog()).length);

  return (
    <>
      <Card className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            disabled={backupBusy}
            onClick={async () => {
              setBackupBusy(true);
              try {
                const blob = await createFullBackup(exportBackupJson());
                downloadBlob(`wulonvocab-backup-${Date.now()}${FULL_BACKUP_EXTENSION}`, blob);
                toast.success("完整备份已导出");
              } catch (error) {
                toast.error(`备份失败：${(error as Error).message}`);
              } finally {
                setBackupBusy(false);
              }
            }}
          >
            <DownloadCloud className="size-3.5" /> {backupBusy ? "正在打包…" : "导出完整备份"}
          </Button>
          <label>
            <input
              type="file"
              accept=".wvbackup,.json"
              className="hidden"
              disabled={backupBusy}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                setBackupBusy(true);
                try {
                  const res = file.name.endsWith(FULL_BACKUP_EXTENSION)
                    ? await restoreFullBackup(file, importBackupJson)
                    : await importBackupJson(await file.text());
                  if (res.ok) {
                    toast.success(`备份恢复完成：${res.books} 个词库`, {
                      description: res.warnings?.length ? res.warnings[0] : undefined,
                    });
                  } else {
                    toast.error(`恢复失败：${res.error}`);
                  }
                } catch (error) {
                  toast.error(`恢复失败：${(error as Error).message}`);
                } finally {
                  setBackupBusy(false);
                  e.target.value = "";
                }
              }}
            />
            <span className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-md bg-background-100 px-3.5 text-[14px] font-medium text-gray-1000 shadow-geist-border transition-colors hover:bg-gray-100">
              <Upload className="size-3.5" /> 恢复备份
            </span>
          </label>
          <Button variant="tertiary" className="text-red-900" onClick={() => setClearOpen(true)}>
            <Trash2 className="size-3.5" /> 清空所有数据
          </Button>
        </div>
        <p className="t-label-12 text-gray-700">
          完整备份包含词库与学习进度、个人题库、复习日志、已保存视图、AI 候选与任务、AI 管家会话、题目纠错报告和本地词典正文。恢复会替换这些数据，建议先导出当前备份。
        </p>
        <p className="t-label-12 text-gray-700">
          API Key、自定义请求头和 GitHub 令牌不会进入备份，换机后需重新填写或授权。完整备份未加密且包含同步配对码，请妥善保管。旧版 JSON 备份仍可恢复，但只有当时已包含的主账户数据。
        </p>
      </Card>

      <Card className="space-y-3">
        <div className="t-h-16">本机复习日志</div>
        <p className="t-label-12 text-gray-700">
          记录每次评分、题型、用时与撤销补偿，用来观察学习过程。它已包含在完整备份中，也可单独导出；本机主动清空会同步到其他设备。
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            onClick={async () => {
              const events = await listReviewLog();
              setLogCount(events.length);
              downloadText(`wulonvocab-review-log-${Date.now()}.json`, serializeReviewLog(events));
              toast.success(`已导出 ${events.length} 条本机记录`);
            }}
          >
            <DownloadCloud className="size-3.5" /> 导出复习日志
          </Button>
          <Button
            variant="tertiary"
            onClick={async () => {
              await refreshLogCount();
              setLogClearOpen(true);
            }}
          >
            查看 / 清理
          </Button>
        </div>
      </Card>

      <Card className="space-y-3">
        <div className="t-h-16">AI 与题库本机数据</div>
        <p className="t-label-12 text-gray-700">AI 候选、生成任务、请求用量与预算已包含在完整备份中。Cloze 补句、检索结果与公共题库分片属于可重建缓存，不进入备份；下方清理不会删除已确认入库的个人题。</p>
        <Button
          variant="tertiary"
          onClick={async () => {
            await Promise.all([clearLookupCache(), clearAiClozeCache(), clearQuizCache(), clearPublicQuizCache(), clearAiQuizCandidates(), clearAiQuizTasksAndUsage(), clearAiQuizBudgetSettings()]);
            toast.success("AI 与题库本机数据已清理");
          }}
        >
          清理 AI 与题库缓存
        </Button>
      </Card>

      <Dialog open={logClearOpen} onOpenChange={setLogClearOpen}>
        <DialogHeader
          title="清理本机复习日志"
          desc={`当前有 ${logCount ?? 0} 条记录。清理不会改变词条、复习安排或每日统计。`}
        />
        <DialogFooter>
          <Button variant="secondary" onClick={() => setLogClearOpen(false)}>
            取消
          </Button>
          <Button
            variant="error"
            onClick={async () => {
              await clearReviewLog();
              setLogCount(0);
              setLogClearOpen(false);
              toast.success("本机复习日志已清理");
            }}
          >
            确认清理
          </Button>
        </DialogFooter>
      </Dialog>

      <Dialog open={clearOpen} onOpenChange={setClearOpen}>
        <DialogHeader title="清空所有数据" desc="将删除全部词库、设置与本地词库缓存，且不可恢复。建议先导出备份。" />
        <DialogFooter>
          <Button variant="secondary" onClick={() => setClearOpen(false)}>
            取消
          </Button>
          <Button
            variant="error"
            onClick={async () => {
              try {
                const { clear } = await import("idb-keyval");
                await clear();
                await clearLocalBackupStores();
                await Promise.all([clearSourceCredentials(), clearGitHubAuth()]);
                clearGitHubOAuthSession();
              } catch {
                /* ignore */
              }
              localStorage.removeItem("wulonvocab-v1");
              localStorage.removeItem("wv-theme");
              location.reload();
            }}
          >
            确认清空
          </Button>
        </DialogFooter>
      </Dialog>
    </>
  );
}
