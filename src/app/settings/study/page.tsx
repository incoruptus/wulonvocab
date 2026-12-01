import { Suspense } from "react";
import { SettingsShell } from "@/components/settings/SettingsShell";
import { StudySettings } from "@/components/settings/StudySettings";

export default function StudySettingsPage() {
  return (
    <SettingsShell title="学习" desc="这里集中管理跨词库通用的学习偏好、选择题快捷键以及公共题库源。如果想单独调整某一本词库的复习节奏，请去那本词库自己的工作区里修改吧。">
      <Suspense fallback={<div className="t-label-13 text-gray-800">正在载入…</div>}>
        <StudySettings />
      </Suspense>
    </SettingsShell>
  );
}
