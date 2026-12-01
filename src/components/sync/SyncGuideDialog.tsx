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
      title: "为什么数据需要「搬家与对账」",
      body: (
        <div className="space-y-3">
          <p className="t-label-13 text-gray-800">
            你的词库、学习进度与删除记录，默认都安稳地保存在当前这台设备的浏览器里，所以手机和电脑一开始其实是各记各的账。跨端同步要做的，就是把两边的记忆<strong>温柔地拼成同一份</strong>：背过的进度、改过的设置还有删掉的词条都会自动对齐，绝对不会发生「明明已经删掉的词又莫名其妙复活回来」的灵异事件哟。
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="rounded-lg bg-background-200 p-3">
              <div className="flex items-center gap-2">
                <FileUp className="size-4 text-gray-800" />
                <span className="t-label-13 font-medium text-gray-1000">方式一 · 同步包</span>
                <Badge variant="gray" size="sm">零配置</Badge>
              </div>
              <p className="mt-1.5 t-label-12 text-gray-700">
                导出一份轻巧的同步包文件（不管是走 AirDrop、微信还是网盘传过去都很方便），拿到另一台设备上导入就能预览合并。平时如果只是偶尔换台设备、偶尔对一次账，用它就已经相当省心了。
              </p>
            </div>
            <div className="rounded-lg bg-background-200 p-3">
              <div className="flex items-center gap-2">
                <Cloud className="size-4 text-gray-800" />
                <span className="t-label-13 font-medium text-gray-1000">方式二 · 自动同步</span>
                <Badge variant="blue" size="sm">推荐</Badge>
              </div>
              <p className="mt-1.5 t-label-12 text-gray-700">
                登录你的 GitHub 账号后，应用会自动为你创建或认领一个专属的加密 Gist。只要设置好这一次，以后每次打开应用都会在后台自动对账。所有内容在本机锁成密文之后才会上传，云端中转站看到的永远只是一串天书般的乱码。
              </p>
            </div>
          </div>
        </div>
      ),
      footer: "下一步：登录 GitHub",
    },
    {
      key: "auth",
      title: "第 1 步 · 登录 GitHub：授权应用打理同步空间",
      body: (
        <div className="space-y-3">
          <p className="t-label-13 text-gray-800">
            你的加密同步空间就安顿在<strong>你自己的 GitHub 账号</strong>下。登录授权只是为了让应用能够帮你查找、认领或创建专属的同步 Gist，绝对不会去偷看你的代码和私人仓库，尽管放心哦。
          </p>
          <p className="t-label-12 text-gray-700">
            <strong>授权拿到的访问令牌只会严密地锁在这台设备本地</strong>，既不会跟着同步四处传播，也不会写进备份文件里。
          </p>
          <ol className="list-decimal space-y-1.5 pl-5 t-label-13 text-gray-800">
            <li>前往「我的 → GitHub 身份」，点击「连接 GitHub」。</li>
            <li>在跳出的 GitHub 官方页面上确认授权，随后自动回到应用里。</li>
            <li>再回到「跨端同步」页面，如果账号下已经有现成的加密 Gist 就会自动为你认领回来。要是还没有的话，只要手动打开「没有中转站时自动创建」开关，首次同步时就会帮你建好新家啦。</li>
          </ol>
          <p className="t-label-12 text-gray-700">
            如果手头暂时没有 GitHub 账号，或者更习惯手动掌控一切，也依然可以使用下方的手工配对码与 Token 方案来配置，只是步骤稍微多一点点而已。
          </p>
        </div>
      ),
      footer: "下一步：认识同步密钥",
    },
    {
      key: "key",
      title: "第 2 步 · 同步密钥：同一账号自动认领",
      body: (
        <div className="space-y-3">
          <p className="t-label-13 text-gray-800">
            当你登录 GitHub 之后，应用会通过你的账号数字 ID 向轻量令牌交换服务派生出同一把专属密钥，直接解开 Gist 里的密钥封装文件。这样一来，换新设备时就再也不用苦哈哈地手抄配对码啦。
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="rounded-lg bg-background-200 p-3">
              <div className="flex items-center gap-1.5 t-label-12 font-medium text-gray-900">
                <GitFork className="size-3.5" /> GitHub 账号密钥 · 推荐
              </div>
              <p className="mt-1 t-label-12 text-gray-700">只要登录的是同一个 GitHub 账号，所有设备都会自动拿到同一把钥匙，换机同步就像呼吸一样自然。</p>
            </div>
            <div className="rounded-lg bg-background-200 p-3">
              <div className="flex items-center gap-1.5 t-label-12 font-medium text-gray-900">
                <KeyRound className="size-3.5" /> 手工配对码 · 回退
              </div>
              <p className="mt-1 t-label-12 text-gray-700">当你没有登录账号、账号密钥服务暂未启用，或是选择手动配置 Token 时，就可以派这串配对码上场，用它来解开同一片加密空间。</p>
            </div>
          </div>
          <p className="t-label-13 text-gray-800">走手工回退路线时：</p>
          <ol className="list-decimal space-y-1.5 pl-5 t-label-13 text-gray-800">
            <li>先在这台设备上生成一串新配对码，或者把已有的配对码粘贴进来。</li>
            <li>借用微信、备忘录或是面对面扫码的方式，把这串暗号传给另一台想要同步的设备。</li>
            <li>在每一台设备上保存好配对码并执行一次同步，大家就正式接上头啦。</li>
          </ol>
          <div className="rounded-lg bg-amber-700/10 p-2.5 t-label-12 text-amber-900">
            配对码本身就是解开你词库密文的唯一钥匙，可千万别随手发到公开的群聊里呀。走默认的 GitHub 账号密钥路线时完全不需要你手抄它，只有走手工回退路线时才用得上哟。
          </div>
        </div>
      ),
      footer: "下一步：大功告成！",
    },
    {
      key: "done",
      title: "配置完成 · 接下来交给它自己打理就好了",
      body: (
        <div className="space-y-3">
          <p className="t-label-13 text-gray-800">一旦牵线成功（不管是两台、三台还是更多设备），自动同步就会在这些时刻默契地在幕后为你运转：</p>
          <ul className="space-y-1.5 t-label-13 text-gray-800">
            <li className="flex items-center gap-2"><Sparkles className="size-3.5 text-gray-800" /> 刚打开应用大约 5 秒之后</li>
            <li className="flex items-center gap-2"><RefreshCw className="size-3.5 text-gray-800" /> 重新切回前台（且距离上次同步已超过 10 分钟）或是网络刚刚恢复连接的时候</li>
            <li className="flex items-center gap-2"><KeyRound className="size-3.5 text-gray-800" /> 应用常驻打开时每满 30 分钟自动巡检一次，当然你也可以随时手动按下「立即同步」</li>
          </ul>
          <div className="rounded-lg bg-background-200 p-3">
            <div className="t-label-13 font-medium text-gray-1000">合并是怎么算的（为什么不会粗暴覆盖）</div>
            <ul className="mt-1.5 space-y-1 t-label-12 text-gray-700">
              <li>· 只有一边改过而另一边没动时，会顺理成章地采纳修改过的那一边。要是两边恰好改了同一个地方，就会让较新的改动胜出，同时贴心地提示冲突数量，你随时可以在预览里手动把结果翻转过来。</li>
              <li>· 删掉的内容都会留下一枚「墓碑」跟着数据一起传播，彻底杜绝了被其他旧设备把删掉的词又重新带回来的尴尬。</li>
              <li>· 学习进度的合并也格外稳妥：单条复习记录会采纳较晚的那次结果，而每日统计则会逐项取两边的较大值，绝对不会傻乎乎地重复累加。</li>
              <li>· <strong>明暗模式与界面强调色不会参与同步</strong>，让每台设备都能保留自己顺眼的外观。至于数据源、学习参数、保存视图与个人题库这些核心家当，则会在所有设备间整整齐齐地对齐。</li>
              <li>· 每次合并动手前都会先在本机为你留存一份<strong>安全快照</strong>。自动同步走的也是「先拉取最新、在本机温和合并、最后再推回云端」的稳健路线，永远不会粗暴地整包覆盖。</li>
            </ul>
          </div>
          <div className="rounded-lg bg-blue-100 p-3">
            <div className="t-label-13 font-medium text-blue-900">三台、五台也可以</div>
            <p className="mt-1 t-label-12 text-blue-900">
              哪怕手里有三台、五台设备也完全没问题：只要登录同一个 GitHub 账号（或填好同一串配对码），并把每台设备的自动同步开关打开就好了。每一台设备都会像传接力棒一样先拉取、再合并、最后推回，第一台设备上的改动经过第二台传给第三台，最多也只需要多等一轮同步。删除标记同样会跟着接力棒传遍全场，谁都不会把已经删掉的词复活回来。
            </p>
          </div>
          <p className="t-label-12 text-gray-700">
            每次合并前都会自动留好安全快照兜底，遇到真正的双边同处修改时则会按较新一侧裁决并在提示里清楚计数，请安心地把同步交给它吧！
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
        title="跨端同步小向导"
        desc="花两分钟读完它，就能明白数据是如何在严密保护下实现随身随心、随时随地的"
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
