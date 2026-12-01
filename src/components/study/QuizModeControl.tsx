"use client";

import { RotateCcw } from "lucide-react";
import { DEFAULT_STUDY_CONFIG, type ChoiceMixWeights, type QuizMixWeights, type StudyConfig } from "@/lib/study/types";
import { mixPercentages, quizMixOf, choiceMixOf } from "@/lib/study/quizMix";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/misc";
import { Slider } from "@/components/ui/field";

function WeightSlider({
  label,
  value,
  total,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  total: number;
  disabled?: boolean;
  onChange: (value: number) => void;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-3">
        <span className="t-label-13 text-gray-900">{label}</span>
        <span className="t-mono-12 text-gray-800">{total ? Math.round(value / total * 100) : 0}%</span>
      </div>
      <Slider min={0} max={100} step={5} value={[value]} disabled={disabled} onValueChange={([next]) => onChange(next)} ariaLabel={`${label}占比`} />
    </div>
  );
}

export function QuizMixControls({
  cfg,
  disabled,
  onChange,
}: {
  cfg: StudyConfig;
  disabled?: boolean;
  onChange: (patch: Partial<StudyConfig>) => void;
}) {
  const families = quizMixOf(cfg);
  const familyTotal = families.flip + families.choice + families.cloze;
  const kinds = choiceMixOf(cfg);
  const kindTotal = Object.values(kinds).reduce((sum, value) => sum + value, 0);
  const setFamily = (key: keyof QuizMixWeights, value: number) => onChange({ quizMixWeights: { ...families, [key]: value } });
  const setKind = (key: keyof ChoiceMixWeights, value: number) => onChange({ choiceMixWeights: { ...kinds, [key]: value } });
  const percentages = mixPercentages(families);

  return (
    <div className="space-y-4 rounded-lg bg-background-100 p-3.5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="t-label-13 font-medium text-gray-900">混搭比例</div>
          <p className="t-label-12 mt-0.5 text-gray-700">系统会严格按你设好的比例平滑轮转出题。哪怕某道题因为缺少数据而临时退回自评，也只是这一道题单独退回而已，完全不会打乱后面其他题型的出场安排。</p>
        </div>
        <Button
          size="sm"
          variant="ghost"
          disabled={disabled}
          onClick={() => onChange({ quizMixWeights: { ...DEFAULT_STUDY_CONFIG.quizMixWeights! }, choiceMixWeights: { ...DEFAULT_STUDY_CONFIG.choiceMixWeights! } })}
        >
          <RotateCcw className="size-3.5" /> 重置
        </Button>
      </div>
      <div className="space-y-3">
        <WeightSlider label="熟悉度自评" value={families.flip} total={familyTotal} disabled={disabled} onChange={(v) => setFamily("flip", v)} />
        <WeightSlider label="选择题" value={families.choice} total={familyTotal} disabled={disabled} onChange={(v) => setFamily("choice", v)} />
        <WeightSlider label="Cloze" value={families.cloze} total={familyTotal} disabled={disabled} onChange={(v) => setFamily("cloze", v)} />
      </div>
      {!familyTotal ? <p className="t-label-12 text-amber-900">目前还没有勾选启用任何一种大题型呢，所以实际练习时会全部采用最基础的熟悉度自评来陪你背词。</p> : null}
      <div className="border-t border-gray-300 pt-3.5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="t-label-13 font-medium text-gray-900">选择题内部比例</div>
          <span className="t-label-12 text-gray-700">选择题合计约 {percentages.choice ?? 0}%</span>
        </div>
        <div className="space-y-3">
          <WeightSlider label="看词选英文释义" value={kinds.word2def} total={kindTotal} disabled={disabled} onChange={(v) => setKind("word2def", v)} />
          <WeightSlider label="看英文释义选英文词" value={kinds.def2word} total={kindTotal} disabled={disabled} onChange={(v) => setKind("def2word", v)} />
          <WeightSlider label="看中文释义选英文词" value={kinds.zh2word} total={kindTotal} disabled={disabled} onChange={(v) => setKind("zh2word", v)} />
          <WeightSlider label="看词选中文释义" value={kinds.word2zh} total={kindTotal} disabled={disabled} onChange={(v) => setKind("word2zh", v)} />
        </div>
        {!kindTotal && families.choice > 0 ? <p className="t-label-12 mt-2 text-amber-900">四个选择题子型的权重目前全被调成了 0，实际出题时就会自动借用当前阶段能用的子型来顶上啦。</p> : null}
      </div>
    </div>
  );
}

export function QuizModeControl({
  cfg,
  disabled,
  onChange,
  compact = false,
  hideLabel = false,
}: {
  cfg: StudyConfig;
  disabled?: boolean;
  onChange: (patch: Partial<StudyConfig>) => void;
  compact?: boolean;
  /** 外层卡片已经给出「学习模式」标题时不再重复 */
  hideLabel?: boolean;
}) {
  return (
    <div className="space-y-2.5">
      {hideLabel ? null : <div className="t-label-13 font-medium text-gray-900">学习模式</div>}
      <SegmentedControl<StudyConfig["quizMode"]>
        value={cfg.quizMode}
        disabled={disabled}
        onValueChange={(quizMode) => onChange({ quizMode, ...(quizMode === "cloze" ? { clozeEnabled: true } : {}) })}
        options={[
          { value: "flip", label: "熟悉度自评" },
          { value: "choice", label: "选择题" },
          { value: "cloze", label: "Cloze" },
          { value: "mix", label: "混搭" },
        ]}
        grow
        size={compact ? "sm" : "md"}
        className="max-sm:grid max-sm:grid-cols-2"
      />
      <p className="t-label-12 leading-5 text-gray-700">
        {cfg.quizMode === "flip" ? "先在脑海里回想一遍，再翻开背面核对评级，纯粹又直接，不会受到下面其他题型开关的干扰。" : null}
        {cfg.quizMode === "choice" ? "启用四个选择题子型来进行限时四选一挑战，遇到选项凑不够的词条时会自动退回熟悉度自评。" : null}
        {cfg.quizMode === "cloze" ? "专门通过例句挖空来考察语境掌握度。新词依然会先走三步引入流程，遇到没有例句的词条时则会退回自评模式。" : null}
        {cfg.quizMode === "mix" ? "三大类题型以及四个选择题子型都能由你自由调配比重，在这场练习里按照题序平滑地轮流登场。" : null}
      </p>
      {cfg.quizMode === "mix" ? <QuizMixControls cfg={cfg} disabled={disabled} onChange={onChange} /> : null}
    </div>
  );
}
