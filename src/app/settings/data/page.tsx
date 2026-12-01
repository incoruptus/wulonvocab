import { SettingsShell } from "@/components/settings/SettingsShell";
import { BackupSection } from "@/components/settings/BackupSection";

export default function DataSettingsPage() {
  return (
    <SettingsShell title="备份与恢复" desc="完整账户备份导出为 .wvbackup，覆盖词库、学习进度、题库、AI 数据与本地词典；换设备、重装浏览器，原样恢复。旧 JSON 备份仍可导入。">
      <BackupSection />
    </SettingsShell>
  );
}
