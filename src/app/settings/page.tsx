import Link from "next/link";
import { Archive, ChevronRight, Database, GitFork, GraduationCap, Info, Library, Palette, RefreshCw, Wifi } from "lucide-react";
import { TopNav } from "@/components/app/TopNav";
import { GitHubLoginBanner } from "@/components/app/GitHubLoginBanner";
import { Card } from "@/components/ui/misc";
import { ProfileHeader } from "@/components/settings/ProfileHeader";

/** 我的：账号头部 + 分组入口，具体内容都在二级页（/settings/*） */
const GROUPS = [
  {
    label: "学习与内容",
    items: [
      { href: "/settings/study", icon: GraduationCap, title: "学习", desc: "跨词库通用偏好、选择题键位与退出去向" },
      { href: "/settings/quiz", icon: Library, title: "题库", desc: "官方公共题库、覆盖缺口与个人题库管理" },
      { href: "/settings/sources", icon: Wifi, title: "检索数据源", desc: "在线词典、AI 服务与自定义接口" },
      { href: "/settings/dictionaries", icon: Database, title: "本地词库", desc: "内置离线词典与自行导入的数据集" },
    ],
  },
  {
    label: "账号与数据",
    items: [
      { href: "/settings/sync", icon: RefreshCw, title: "跨端同步", desc: "登录 GitHub 自动对齐，也支持导出同步包或面对面直传" },
      { href: "/settings/identity", icon: GitFork, title: "GitHub 身份", desc: "公开头像、自定义显示名与本机授权状态" },
      { href: "/settings/data", icon: Archive, title: "备份与恢复", desc: "导出完整账户备份、恢复历史或清理缓存" },
    ],
  },
  {
    label: "外观与关于",
    items: [
      { href: "/settings/appearance", icon: Palette, title: "外观", desc: "明暗主题与强调色（仅作为本机偏好保留）" },
      { href: "/settings/about", icon: Info, title: "关于", desc: "版本信息、鸣谢名单与底层原理说明" },
    ],
  },
];

export default function SettingsPage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <TopNav />
      <main className="mx-auto w-full max-w-3xl flex-1 space-y-6 px-4 pb-24 pt-6 sm:px-6 sm:py-8">
        <GitHubLoginBanner />
        <div>
          <h1 className="t-h-24">我的</h1>
          <p className="t-label-13 mt-1 text-gray-800">你的词库与设置都安稳地保存在这台设备上。随身随心，随时随地，登录 GitHub 后就能在多台设备之间自动对齐同一份进度啦。</p>
        </div>

        <ProfileHeader />

        {GROUPS.map((group) => (
          <section key={group.label} className="space-y-2">
            <h2 className="t-label-12 font-medium text-gray-700">{group.label}</h2>
            <Card className="overflow-hidden p-0">
              {group.items.map((item, i) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={
                      "flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-gray-100 " +
                      (i > 0 ? "border-t border-gray-200" : "")
                    }
                  >
                    <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-gray-100 text-gray-900">
                      <Icon className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="t-label-14 block font-medium text-gray-1000">{item.title}</span>
                      <span className="t-label-12 block text-gray-700">{item.desc}</span>
                    </span>
                    <ChevronRight className="size-4 shrink-0 text-gray-700" />
                  </Link>
                );
              })}
            </Card>
          </section>
        ))}
      </main>
    </div>
  );
}
