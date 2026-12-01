"use client";

import { useState } from "react";
import { Cloud, FileUp, GitFork, KeyRound, RefreshCw, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogFooter, DialogHeader } from "@/components/ui/overlay";
import { Badge } from "@/components/ui/misc";
import { cx } from "@/lib/utils";

/**
 * 同步向导：把「是什么 / 为什么 / 怎么做」讲完的一页式导引。
 * 默认路径是 GitHub 登录后账号派生密钥自动认领；手工配对码与 Token 作为回退。
 */
export function SyncGuideDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const [step, setStep] = useState(0);

  const close = (v: boolean) => {
    if (!v) setStep(0);
    onOpenChange(v);
  };

  const steps = [
    {
      key: "why",
      title: "为什么需要「搬运」",
      body: (
        <div className="space-y-3">
          <p className="t-label-13 text-gray-800">
            词库、学习进度与删除记录默认都保存在这台设备上，所以手机和电脑一开始各记各的。
            跨端同步就是把两边<strong>拼在一起</strong>：学过的记录、删掉的词、改过的设置都会对上，不会「删了又回来」。
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="rounded-lg bg-background-200 p-3">
              <div className="flex items-center gap-2">
                <FileUp className="size-4 text-gray-800" />
                <span className="t-label-13 font-medium text-gray-1000">方式一 · 同步包</span>
                <Badge variant="gray" size="sm">零配置</Badge>
              </div>
              <p className="mt-1.5 t-label-12 text-gray-700">
                导出一个小文件（AirDrop / 微信 / 网盘都能带），在任何一台导入合并。
                偶尔换机、偶尔对账，用它就够了。
              </p>
            </div>
            <div className="rounded-lg bg-background-200 p-3">
              <div className="flex items-center gap-2">
                <Cloud className="size-4 text-gray-800" />
                <span className="t-label-13 font-medium text-gray-1000">方式二 · 自动同步</span>
                <Badge variant="blue" size="sm">推荐</Badge>
              </div>
              <p className="mt-1.5 t-label-12 text-gray-700">
                登录你的 GitHub，应用自动创建或认领一个加密 Gist，设置一次，之后打开应用自动对账。
                内容先加密再上传，中转站看到的只是一串密文。
              </p>
            </div>
          </div>
        </div>
      ),
      footer: "下一步：登录 GitHub",
    },
    {
      key: "auth",
      title: "第 1 步 · 登录 GitHub：授权应用读写同步空间",
      body: (
        <div className="space-y-3">
          <p className="t-label-13 text-gray-800">
            同步空间存在<strong>你的 GitHub 账号</strong>里。登录只是授权应用查找、认领或创建同步 Gist，
            不会读取你的代码与仓库。
          </p>
          <p className="t-label-12 text-gray-700">
            <strong>访问令牌只保存在这台设备</strong>，不随同步传播，也不会进入备份。
          </p>
          <ol className="list-decimal space-y-1.5 pl-5 t-label-13 text-gray-800">
            <li>到「我的 → GitHub 身份」点「连接 GitHub」。</li>
            <li>在 GitHub 页面确认授权，回到应用。</li>
            <li>回到「跨端同步」，已有加密 Gist 会自动认领；没有时，需要你打开「没有中转站时自动创建」才会新建。</li>
          </ol>
          <p className="t-label-12 text-gray-700">
            没有 GitHub 账号也可以使用下面的手工配对码与 Token 配置，只是步骤更多。
          </p>
        </div>
      ),
      footer: "下一步：同步密钥",
    },
    {
      key: "key",
      title: "第 2 步 · 同步密钥：同一账号自动认领",
      body: (
        <div className="space-y-3">
          <p className="t-label-13 text-gray-800">
            登录 GitHub 后，应用会用账号向令牌交换服务换取同一把同步密钥，解开 Gist 里的密钥封装文件。
            新设备不用抄写配对码。
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="rounded-lg bg-background-200 p-3">
              <div className="flex items-center gap-1.5 t-label-12 font-medium text-gray-900">
                <GitFork className="size-3.5" /> GitHub 账号密钥 · 推荐
              </div>
              <p className="mt-1 t-label-12 text-gray-700">同一 GitHub 账号的设备自动拿到同一把密钥，换机只需登录。</p>
            </div>
            <div className="rounded-lg bg-background-200 p-3">
              <div className="flex items-center gap-1.5 t-label-12 font-medium text-gray-900">
                <KeyRound className="size-3.5" /> 手工配对码 · 回退
              </div>
              <p className="mt-1 t-label-12 text-gray-700">没有账号、账号密钥不可用或你使用手工 Token 时，用它解开同一份加密空间。</p>
            </div>
          </div>
          <p className="t-label-13 text-gray-800">走手工回退时：</p>
          <ol className="list-decimal space-y-1.5 pl-5 t-label-13 text-gray-800">
            <li>在这台设备生成或粘贴配对码。</li>
            <li>通过微信 / 备忘录 / 面对面，把码发给要同步的设备。</li>
            <li>每台保存后同步一次。</li>
          </ol>
          <div className="rounded-lg bg-amber-700/10 p-2.5 t-label-12 text-amber-900">
            配对码就是密码，别发到公开群里。账号密钥路径不需要你手抄，只有回退时才需要。
          </div>
        </div>
      ),
      footer: "下一步：完成！",
    },
    {
      key: "done",
      title: "完成 · 之后它会自己动",
      body: (
        <div className="space-y-3">
          <p className="t-label-13 text-gray-800">配好之后（两台、三台……都可以），同步会在这些时机自动发生：</p>
          <ul className="space-y-1.5 t-label-13 text-gray-800">
            <li className="flex items-center gap-2"><Sparkles className="size-3.5 text-gray-800" /> 打开应用约 5 秒后</li>
            <li className="flex items-center gap-2"><RefreshCw className="size-3.5 text-gray-800" /> 切回前台时（距上次超过 10 分钟）、恢复联网时</li>
            <li className="flex items-center gap-2"><KeyRound className="size-3.5 text-gray-800" /> 常驻时每 30 分钟一次；也可以随时点「立即同步」</li>
          </ul>
          <div className="rounded-lg bg-background-200 p-3">
            <div className="t-label-13 font-medium text-gray-1000">合并是怎么算的（覆盖原理）</div>
            <ul className="mt-1.5 space-y-1 t-label-12 text-gray-700">
              <li>· 一边改、一边没动 → 取改过的那一边；<strong>两边都改同一处 → 较新的改动胜</strong>，并提示冲突处数，可在预览里翻转</li>
              <li>· 删除会留「墓碑」随数据传播，不会被其他设备把删掉的词「复活」</li>
              <li>· 学习进度：复习记录取最近一次；每日统计取两边较大值（不会重复累计）</li>
              <li>· <strong>明暗模式与强调色不会同步</strong>，每台设备保留自己的外观；其余设置（数据源、学习参数等）跨端对齐</li>
              <li>· 每次合并前都先留一份<strong>安全快照</strong>；自动同步也是「先拉 → 合并 → 再推回」，不会整包覆盖</li>
            </ul>
          </div>
          <div className="rounded-lg bg-blue-100 p-3">
            <div className="t-label-13 font-medium text-blue-900">三台、五台也可以</div>
            <p className="mt-1 t-label-12 text-blue-900">
              同一个 GitHub 账号（或同一串配对码），在每一台登录或配置一次、都打开自动同步就行。
              每台都会「先拉最新 → 合并 → 再推回去」，像接力棒：一台的改动经另一台传到第三台，最多多等一轮。
              删除也会跟着传播，不会被别的设备「复活」。
            </p>
          </div>
          <p className="t-label-12 text-gray-700">
            合并前会自动留一份安全快照；真正的冲突（两端都改了同一处）按较新一侧，并在提示里计数。
          </p>
        </div>
      ),
      footer: null,
    },
  ];

  const current = steps[step];

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogHeader
        title="跨端同步向导"
        desc="两分钟读完，知道它是怎么在保护你的数据的前提下工作的"
      />
      <DialogBody className="space-y-4">
        <div className="flex items-center gap-1.5">
          {steps.map((s, i) => (
            <span
              key={s.key}
              className={cx("h-1.5 flex-1 rounded-full transition-colors", i <= step ? "bg-gray-1000" : "bg-gray-300")}
            />
          ))}
        </div>
        <div className="space-y-1">
          <div className="t-h-14 text-gray-1000">{current.title}</div>
          {current.body}
        </div>
      </DialogBody>
      <DialogFooter>
        <Button variant="secondary" onClick={() => close(false)}>
          {step === steps.length - 1 ? "完成" : "稍后再说"}
        </Button>
        {step < steps.length - 1 ? (
          <Button onClick={() => setStep((s) => Math.min(s + 1, steps.length - 1))}>{current.footer}</Button>
        ) : (
          <Button onClick={() => close(false)}>开始使用</Button>
        )}
      </DialogFooter>
    </Dialog>
  );
}
