import { SettingsShell } from "@/components/settings/SettingsShell";
import { DictionarySection } from "@/components/settings/DictionarySection";

export default function DictionariesSettingsPage() {
  return (
    <SettingsShell
      title="本地词库"
      desc="离线词典只要安顿在这台设备上，平时查词就完全不需要联网了。只有第一次下载内置的 ECDICT 子集或是 OCR 语言包时才需要连一下网。当然，如果你手头有自己攒下的 OALD 或 ECDICT 等 JSON、CSV 数据集，也可以直接导进来当本地词典用哟。"
    >
      <DictionarySection />
    </SettingsShell>
  );
}
