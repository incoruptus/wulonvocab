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
          词库与学习进度、个人题库、复习日志、已保存视图、AI 候选与任务、AI 管家会话、题目纠错报告以及本地词典正文，全都整整齐齐地装进完整备份里了。不过恢复数据的时候会把现有的内容全部替换掉，动手之前，请务必先把当前的备份导出一份哟。
        </p>
        <p className="t-label-12 text-gray-700">
          API Key、自定义请求头和 GitHub 令牌是绝对不会放进备份里的，换了新设备也请重新填写或授权一下吧。另外，完整备份没有加密，里面还揣着你的同步配对码，随手乱丢的话可不行呀，请一定要妥善保管。至于旧版 JSON 备份虽然也能恢复，但里面就只有当年存下的主账户数据而已哟。
        </p>
      </Card>

      <Card className="space-y-3">
        <div className="t-h-16">本机复习日志</div>
        <p className="t-label-12 text-gray-700">
          每次评分、题型、用时还有撤销补偿，都像这样诚实地记录下来了，是用来观察你学习过程的重要证据呢。它已经包含在完整备份里，当然也可以单独导出。不过一旦在本机主动清空，其他设备也会跟着一起清空……按下之前请稍微犹豫一下吧。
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
        <p className="t-label-12 text-gray-700">AI 候选、生成任务、请求用量与预算，都已经稳妥地包含在完整备份中了。至于 Cloze 补句、检索结果和公共题库分片，反正是随时都能重新生成的缓存，就不带它们进备份啦。点下面的清理也完全不会伤到已经确认入库的个人题，请放心地动手吧。</p>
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
          desc={`目前已经积攒了 ${logCount ?? 0} 条记录，是路过的风看了都会称赞的程度呢。就算把它们清理掉，你的词条、复习安排和每日统计也丝毫不会受到影响，今天也请继续安心学习吧。`}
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
        <DialogHeader title="清空所有数据" desc="按下这个的话，全部词库、设置与本地词典缓存都会瞬间消失，而且是神也无法恢复的程度……什么啊，真的要从零开始吗？如果已经下定决心的话，请一定先导出一份备份，然后再决绝地按下确认吧。" />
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
