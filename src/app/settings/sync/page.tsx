import { SettingsShell } from "@/components/settings/SettingsShell";
import { SyncSection } from "@/components/sync/SyncSection";

export default function SyncSettingsPage() {
  return (
    <SettingsShell
      title="跨端同步"
      desc="换设备接着学：登录 GitHub 后自动创建或认领加密 Gist，新设备自动认领同一份同步空间；也可以导出同步包或面对面直传。手工配对码与 Token 仅作回退。"
    >
      <SyncSection />
    </SettingsShell>
  );
}
