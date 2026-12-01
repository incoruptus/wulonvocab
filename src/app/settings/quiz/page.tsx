import { Suspense } from "react";
import { SettingsShell } from "@/components/settings/SettingsShell";
import { QuizWorkspace } from "@/components/book/QuizWorkspace";

export default function QuizSettingsPage() {
  return (
    <SettingsShell
      wide
      title="题库"
      desc="题库独立于词库，跟着你走。取题时个人题优先，缺失时回落到官方公共题库；这里查看词库缺题、按需补题，并管理可选的个人题库。"
    >
      <Suspense fallback={<p className="t-label-13 text-gray-800">正在载入题库…</p>}>
        <QuizWorkspace showIntro={false} />
      </Suspense>
    </SettingsShell>
  );
}
