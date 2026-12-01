import { SettingsShell } from "@/components/settings/SettingsShell";
import { BackupSection } from "@/components/settings/BackupSection";

export default function DataSettingsPage() {
  return (
    <SettingsShell title="备份与恢复" desc="完整账户备份会打包导出为一份 .wvbackup 文件，把你的词库、学习进度、个人题库、AI 候选数据还有本地离线词典全都稳妥地兜在里面。不管是换新设备还是重装浏览器，导进去就能原样恢复。以前留下的旧版 JSON 备份也依然兼容可导入哟。">
      <BackupSection />
    </SettingsShell>
  );
}
