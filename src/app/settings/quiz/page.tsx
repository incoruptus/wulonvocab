import { Suspense } from "react";
import { SettingsShell } from "@/components/settings/SettingsShell";
import { QuizWorkspace } from "@/components/book/QuizWorkspace";

export default function QuizSettingsPage() {
  return (
    <SettingsShell
      wide
      title="题库"
      desc="个人题库已经完全独立于词库，像随身资产一样跟着你走。平时练习抽题时会优先从你的个人题库里挑，没命中的时候再自然回落到官方公共题库。你可以在这里检查各本词库的公共覆盖缺口、按需批量补题，或是统一打理你的个人题库。"
    >
      <Suspense fallback={<p className="t-label-13 text-gray-800">正在载入题库…</p>}>
        <QuizWorkspace showIntro={false} />
      </Suspense>
    </SettingsShell>
  );
}
