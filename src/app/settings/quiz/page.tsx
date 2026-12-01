import { Suspense } from "react";
import { SettingsShell } from "@/components/settings/SettingsShell";
import { QuizWorkspace } from "@/components/book/QuizWorkspace";

export default function QuizSettingsPage() {
  return (
    <SettingsShell
      wide
      title="题库"
      desc="先查看当前词库缺哪些公共选择题，再按需用个人题或 AI 候选补齐。公共读取失败不会当成缺题。"
    >
      <Suspense fallback={<p className="t-label-13 text-gray-800">正在载入题库…</p>}>
        <QuizWorkspace />
      </Suspense>
    </SettingsShell>
  );
}
