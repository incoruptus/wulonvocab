"use client";

import { useAppStore } from "@/lib/store";
import { SettingsShell } from "@/components/settings/SettingsShell";
import { AccentPicker, Card, SegmentedControl } from "@/components/ui/misc";

export default function AppearanceSettingsPage() {
  const settings = useAppStore((s) => s.settings);
  const setSettings = useAppStore((s) => s.setSettings);
  return (
    <SettingsShell title="外观" desc="明暗模式与界面强调色都属于这台设备自己的本地小癖好，不会跟着跨端同步去擅自改动你其他设备上的外观。">
      <Card className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <div className="t-label-13 font-medium text-gray-900">明暗模式</div>
            <SegmentedControl
              value={settings.theme}
              onValueChange={(v) => setSettings({ theme: v })}
              options={[
                { value: "light", label: "浅色" },
                { value: "dark", label: "深色" },
                { value: "system", label: "跟随系统" },
              ]}
              grow
            />
          </div>
          <div className="space-y-1.5">
            <div className="t-label-13 font-medium text-gray-900">强调色</div>
            <AccentPicker value={settings.accent} onChange={(v) => setSettings({ accent: v })} />
            <p className="t-label-12 text-gray-700">
              这里的颜色只用来装点应用界面的按钮和点缀。至于导出打印卡片上的强调色，可以在导出工作室里单独调配，两边井水不犯河水、互不干扰哟。
            </p>
          </div>
        </div>
      </Card>
    </SettingsShell>
  );
}
