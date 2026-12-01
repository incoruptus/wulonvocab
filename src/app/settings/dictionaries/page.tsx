import { SettingsShell } from "@/components/settings/SettingsShell";
import { DictionarySection } from "@/components/settings/DictionarySection";

export default function DictionariesSettingsPage() {
  return (
    <SettingsShell
      title="本地词库"
      desc="离线词典放在这台设备上，查词时不联网。首次下载 ECDICT 子集或 OCR 语言包仍需联网；也可以导入 OALD / ECDICT 等 JSON、CSV 数据集。"
    >
      <DictionarySection />
    </SettingsShell>
  );
}
