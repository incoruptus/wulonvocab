import { SettingsShell } from "@/components/settings/SettingsShell";
import { SyncSection } from "@/components/sync/SyncSection";

export default function SyncSettingsPage() {
  return (
    <SettingsShell
      title="跨端同步"
      desc="换设备接着学：GitHub 登录负责授权并自动创建或认领同步 Gist；也可以使用配对码与 Token 配置、同步包或面对面直传。"
    >
      <SyncSection />
    </SettingsShell>
  );
}
