"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import type { Wordbook } from "@/lib/types";
import { studyConfigOf } from "@/lib/study/queue";
import { DEFAULT_STUDY_CONFIG, type ChoiceTimeLimit, type StudyConfig } from "@/lib/study/types";
import { useAppStore } from "@/lib/store";
import { useSyncCommit } from "@/components/app/useSyncCommit";
import { StudyEngineHelp } from "@/components/study/StudyEngineHelp";
import { QuizModeControl } from "@/components/study/QuizModeControl";
import { Button } from "@/components/ui/button";
import { Field, Input, SwitchRow } from "@/components/ui/field";
import { Select } from "@/components/ui/select";
import { Card, CardTitle, SegmentedControl } from "@/components/ui/misc";

const CHOICE_TYPES = [
  { k: "word2def", label: "看词选英文释义", hint: "显示英文词，从四段英文解释中选对应义项" },
  { k: "word2zh", label: "看词选中文释义", hint: "显示单词，四选中文释义" },
  { k: "zh2word", label: "看中文释义选英文词", hint: "题面只展示中文释义，需要你从四个英文单词里挑出对的那一个，在正式作答之前是不会把目标词头露出来的哟。" },
  { k: "def2word", label: "看英文释义选英文词", hint: "题面会给出一句英英释义，让你在四个英文单词里做选择。要是某个词条刚好还没有英文释义，就会识趣地自动跳过这一题型。" },
] as const;
const CHOICE_DURATIONS: ChoiceTimeLimit[] = [10, 15, 20, 25, 30];

function SettingsCard({ title, desc, children }: { title: string; desc: string; children: ReactNode }) {
  return (
    <Card className="space-y-4">
      <CardTitle desc={desc}>{title}</CardTitle>
      <div className="space-y-4 border-t border-gray-300 pt-4">{children}</div>
    </Card>
  );
}

/** 词库工作区第三页：按词库生效的学习参数，仍写入同一个 Wordbook.study.config。 */
export function BookStudySettings({ book }: { book: Wordbook }) {
  const setStudyConfig = useAppStore((s) => s.setStudyConfig);
  const { pending, run } = useSyncCommit();
  const cfg = studyConfigOf(book);
  const choiceTimeLimits = cfg.choiceTimeLimits;
  const patch = (value: Partial<StudyConfig>) => run(() => setStudyConfig(book.id, value));

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 p-3 pb-8 sm:p-5">
      <div className="flex items-start justify-between gap-3 px-0.5">
        <div>
          <h2 className="t-h-16 text-gray-1000">复习参数</h2>
          <p className="t-label-13 mt-1 text-gray-800">只对「{book.name}」生效，修改会随词库同步。</p>
        </div>
        <StudyEngineHelp />
      </div>

      <SettingsCard title="学习模式" desc="三种大题型可以单独挑一个专心练，也可以用「混搭」按比例调配在一起。无论怎么选，新词初次见面的三步引入流程都会始终为你保留着。">
        <QuizModeControl cfg={cfg} disabled={pending} onChange={patch} hideLabel />
      </SettingsCard>

      <SettingsCard title="每日计划" desc="每天都会先把到期的复习安排妥当，再按照当天的名额把新词请进来。没排上的词只会乖乖顺延到后面，绝对不会偷偷删掉。">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="每日新词上限" hint="新词首学完成后才占用名额">
            <Select
              value={String(cfg.newPerDay)}
              disabled={pending}
              onValueChange={(v) => patch({ newPerDay: Number(v) })}
              options={[5, 10, 15, 20, 30, 40, 60].map((n) => ({ value: String(n), label: `${n} 个` }))}
            />
          </Field>
          <Field label="每日复习上限" hint="积压不会被删除">
            <Select
              value={String(cfg.reviewPerDay)}
              disabled={pending}
              onValueChange={(v) => patch({ reviewPerDay: Number(v) })}
              options={[20, 50, 100, 150, 200, 300, 500].map((n) => ({ value: String(n), label: `${n} 个` }))}
            />
          </Field>
        </div>
        <SwitchRow
          label="按时间预算规划"
          hint="复习永远排在第一位。要是今天的时间预算不够用了，只会先帮你缩减新词数量，不会乱动老词原本的记忆到期时间。"
          checked={cfg.adaptivePlan !== false}
          loading={pending}
          disabled={pending}
          onCheckedChange={(v) => patch({ adaptivePlan: v })}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="每天可用时间">
            <Select
              value={String(cfg.dailyMinutes ?? 20)}
              disabled={pending}
              onValueChange={(v) => patch({ dailyMinutes: Number(v) })}
              options={[5, 10, 15, 20, 30, 45, 60, 90].map((n) => ({ value: String(n), label: `${n} 分钟` }))}
            />
          </Field>
          <Field label="目标日期（可选）" hint="考试或重要目标前两周会进一步少学新词">
            <Input type="date" value={cfg.examDate ?? ""} disabled={pending} onChange={(e) => patch({ examDate: e.target.value || undefined })} />
          </Field>
        </div>
        <SwitchRow
          label="弱词优先"
          hint="最近刚忘掉、遗忘次数偏多或者记忆强度比较薄弱的词会优先登场，它们最多会占到本轮复习总量的 20%。"
          checked={cfg.weakPriority !== false}
          loading={pending}
          disabled={pending}
          onCheckedChange={(v) => patch({ weakPriority: v })}
        />
      </SettingsCard>

      <SettingsCard title="记忆与顺序" desc="这里的参数只负责调整以后的复习频率和队列顺序，已经保存下来的历史评分是不会被翻旧账改掉的，尽管放心哦。">
        <div className="space-y-1.5">
          <div className="t-label-13 text-gray-900">记忆保持率</div>
          <SegmentedControl
            value={String(cfg.retention)}
            disabled={pending}
            onValueChange={(v) => patch({ retention: Number(v) })}
            options={[
              { value: "0.8", label: "0.80 轻松" },
              { value: "0.85", label: "0.85" },
              { value: "0.9", label: "0.90 推荐" },
              { value: "0.95", label: "0.95 严格" },
            ]}
            grow
          />
          <p className="t-label-12 text-gray-700">期望保持率设得越高，安排复习的频率就会越紧凑。对于大多数日常学习来说，设在 0.90 就已经是相当舒服的黄金比例了呢。</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="新词引入顺序" hint="先排序，再取当天的新词名额">
            <Select
              value={cfg.newOrder}
              disabled={pending}
              onValueChange={(v) => patch({ newOrder: v as StudyConfig["newOrder"] })}
              options={[
                { value: "list", label: "词库顺序" },
                { value: "listDesc", label: "词库倒序" },
                { value: "az", label: "字母 A 到 Z" },
                { value: "azDesc", label: "字母 Z 到 A" },
                { value: "shuffle", label: "每次会话乱序" },
              ]}
            />
          </Field>
          <Field label="复习排序" hint="只改变顺序，不改变到期时间">
            <Select
              value={cfg.reviewOrder}
              disabled={pending}
              onValueChange={(v) => patch({ reviewOrder: v as StudyConfig["reviewOrder"] })}
              options={[
                { value: "due", label: "到期优先" },
                { value: "retrievability", label: "最可能忘的优先" },
              ]}
            />
          </Field>
        </div>
        <Field label="出题顺序">
          <SegmentedControl
            value={cfg.queueOrder}
            disabled={pending}
            onValueChange={(v) => patch({ queueOrder: v as "due" | "shuffle" })}
            options={[
              { value: "due", label: "到期优先" },
              { value: "shuffle", label: "随机乱序" },
            ]}
            grow
          />
        </Field>
      </SettingsCard>

      <SettingsCard title="选择题" desc="四个选择题子型统一采用限时四选一的考法。万一遇到某个词实在凑不齐四个合格选项，就会自动退回熟悉度自评来帮你兜底。">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="t-label-12 text-gray-700">当前启用 {cfg.choiceTypes.length} / 4 个子型；新词首学验证仍固定为看词选中文释义。</p>
          <Button size="sm" variant="secondary" disabled={pending || cfg.choiceTypes.length === 4} onClick={() => patch({ choiceTypes: ["word2def", "word2zh", "zh2word", "def2word"] })}>
            启用四子型
          </Button>
        </div>
        <Field label="推进方式">
          <SegmentedControl
            value={cfg.choiceAdvance}
            disabled={pending || cfg.choiceConfidence}
            onValueChange={(v) => patch({ choiceAdvance: v })}
            options={[
              { value: "auto", label: "自动下一题" },
              { value: "continue", label: "按「继续」推进" },
            ]}
            grow
          />
        </Field>
        <div className="space-y-2">
          <div className="t-label-13 font-medium text-gray-900">启用子型</div>
          <div className="divide-y divide-gray-300/70 rounded-lg bg-background-200 px-3">
            {CHOICE_TYPES.map(({ k, label, hint }) => (
              <SwitchRow
                key={k}
                label={label}
                hint={hint}
                checked={cfg.choiceTypes.includes(k)}
                loading={pending}
                disabled={pending || (cfg.choiceTypes.length === 1 && cfg.choiceTypes.includes(k))}
                onCheckedChange={(v) => patch({ choiceTypes: v ? [...cfg.choiceTypes, k] : cfg.choiceTypes.filter((x) => x !== k) })}
              />
            ))}
          </div>
        </div>
        <div className="space-y-3 rounded-lg bg-background-200 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="t-label-13 font-medium text-gray-900">各子型作答时间</div>
              <p className="t-label-12 mt-1 text-gray-700">四个子型可以分别设定各自的时间上限来调节难度。当你切去别的页面或者点开弹层的时候，倒计时也会贴心地自动暂停。</p>
            </div>
            <Button
              size="sm"
              variant="secondary"
              disabled={pending}
              onClick={() => patch({ choiceTimeLimits: { ...DEFAULT_STUDY_CONFIG.choiceTimeLimits } })}
            >
              恢复默认时长
            </Button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {CHOICE_TYPES.map(({ k, label }) => (
              <Field key={k} label={`${label}时限`}>
                <Select
                  value={String(choiceTimeLimits[k])}
                  disabled={pending}
                  onValueChange={(v) => patch({
                    choiceTimeLimits: { ...choiceTimeLimits, [k]: Number(v) as ChoiceTimeLimit },
                  })}
                  options={CHOICE_DURATIONS.map((seconds) => ({ value: String(seconds), label: `${seconds} 秒` }))}
                />
              </Field>
            ))}
          </div>
        </div>
        <div className="divide-y divide-gray-300/70 rounded-lg bg-background-200 px-3">
          <SwitchRow
            label="答对后询问「稳 / 猜」"
            hint="开启之后，要是凭感觉选中了「猜」并答对，系统会诚实地记为「模糊」，这比不管三七二十一全都记成「记得」要更贴近你真实的记忆状态呢。"
            checked={cfg.choiceConfidence}
            loading={pending}
            disabled={pending}
            onCheckedChange={(v) => patch({ choiceConfidence: v })}
          />
          <SwitchRow
            label="允许使用 AI 候选题"
            hint="这项开关默认是关着的。平时正常学习只会读取本机已经生成并通过校验的 AI 候选题，不会在刷卡中途停下来实时请求 AI，免得打断你的背词节奏。"
            checked={cfg.aiWordQuiz === true}
            loading={pending}
            disabled={pending}
            onCheckedChange={(v) => patch({ aiWordQuiz: v })}
          />
        </div>
        <Link href={`/settings/quiz?book=${encodeURIComponent(book.id)}&panel=generate`} className="t-label-13 inline-block text-blue-900 hover:underline">去题库工作台里批量生成、预览或确认保存 AI 候选题吧。</Link>
      </SettingsCard>

      <SettingsCard title="Cloze" desc="直接从词条自带的真实例句里把目标词挖掉，缺少例句时也可以让 AI 帮忙补写一句。如果实在找不到能用的句子，就会稳妥地退回熟悉度自评。">
        <SwitchRow
          label="启用例句挖空"
          hint="切换到独立 Cloze 模式时会自动帮你打开。要是把它关掉的话，混搭模式里分配给 Cloze 的题量份额也会一并退回成熟悉度自评哟。"
          checked={cfg.clozeEnabled !== false}
          loading={pending}
          disabled={pending}
          onCheckedChange={(v) => patch({ clozeEnabled: v })}
        />
        <SwitchRow
          label="稳定期使用拼写题"
          hint="只有在独立 Cloze 模式且词条进入记忆稳定期后才会启用。你需要看着释义直接把单词完整拼写出来，第一次按下提交就会直接一锤定音了哟。"
          checked={cfg.spellEnabled === true}
          loading={pending}
          disabled={pending || cfg.quizMode !== "cloze"}
          onCheckedChange={(v) => patch({ spellEnabled: v })}
        />
        <SwitchRow
          label="缺例句时允许 AI 补句"
          hint="默认处于关闭状态。只有当 AI 生成的句子顺利通过了短句校验规则后才会端上来给你用，并且会安静地缓存在本机里。"
          checked={cfg.aiCloze === true}
          loading={pending}
          disabled={pending || !cfg.clozeEnabled}
          onCheckedChange={(v) => patch({ aiCloze: v })}
        />
      </SettingsCard>

      <SettingsCard title="辅助规则" desc="帮你把容易混淆的词隔开一点距离，同时也为那些反反复复忘掉的钉子户提供一个清楚的安置入口。">
        <SwitchRow
          label="相似词避让"
          hint="长得像或者意思相近的词会在队列里尽量分开安排。要是哪天正好想把易混词集中特训，在学习首页把「本场允许相似词」打开就好了。"
          checked={cfg.similarityAvoid}
          loading={pending}
          disabled={pending}
          onCheckedChange={(v) => patch({ similarityAvoid: v })}
        />
        <SwitchRow
          label="自动发音"
          hint="熟悉度自评会在卡片刚一露面时就为你朗读发音，而其他需要隐藏答案的题型则会等到判定揭晓之后再开口，绝不提前剧透答案哦。"
          checked={cfg.autoSpeak}
          loading={pending}
          disabled={pending}
          onCheckedChange={(v) => patch({ autoSpeak: v })}
        />
        <Field label="顽固词阈值" hint="当遗忘次数攒到阈值的一半时就会先给你提个醒。等真正撞上阈值之后，是暂时搁置、修改卡片还是降级重学，全都交给你来发落。">
          <Select
            value={String(cfg.leechThreshold)}
            disabled={pending}
            onValueChange={(v) => patch({ leechThreshold: Number(v) })}
            options={[6, 8, 10, 12, 16, 20].map((n) => ({ value: String(n), label: `${n} 次${n === 8 ? "（推荐）" : ""}` }))}
          />
        </Field>
      </SettingsCard>
    </div>
  );
}
