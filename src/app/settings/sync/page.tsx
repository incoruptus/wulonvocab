import { SettingsShell } from "@/components/settings/SettingsShell";
import { SyncSection } from "@/components/sync/SyncSection";

export default function SyncSettingsPage() {
  return (
    <SettingsShell
      title="跨端同步"
      desc="随身随心，随时随地，换台设备也能无缝接着学。登录 GitHub 后会自动为你创建或认领加密 Gist，新设备登录同一账号就能自动认领同一片同步空间。当然，你也可以随时导出离线同步包，或者两台设备面对面直传。原有的手工配对码与 Token 依然保留为备用回退方案。"
    >
      <SyncSection />
    </SettingsShell>
  );
}
