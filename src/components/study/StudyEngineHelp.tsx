"use client";

import { useState } from "react";
import { CircleHelp } from "lucide-react";
import { IconButton } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/overlay";

/** 学习首页与词库复习参数页共用同一份机制说明。 */
export function StudyEngineHelp() {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <IconButton label="学习引擎怎么安排？" variant="ghost" className="-mr-1.5 -mt-1.5">
          <CircleHelp className="size-4" />
        </IconButton>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(22rem,calc(100vw-2rem))] p-4">
        <div className="t-label-13 font-medium text-gray-1000">学习引擎怎么安排？</div>
        <div className="t-label-12 mt-2 space-y-2 text-gray-800">
          <p>初次见面的新词会先为你展示完整教学卡，再顺着你的熟悉感分流到不同的验证路线。选「有印象」或「没印象」本身是不算分的，而通过四选一再认验证答对时，最高会为你记作「模糊」。</p>
          <p>复习队列由 FSRS-6 算法按到期时间与记忆强度统一调度。被评为「忘记」的词会在本轮继续留堂回炉，直到你给出更笃定的回答，或者按一下「先放下」主动放过彼此。</p>
          <p>每日计划会按时间预算优先排满到期复习，时间不够用时只会先缩减新词。开启弱词优先后，容易忘的词最多会占到本轮复习量的 20%，而且只是帮它们把出场顺序往前排一排，不会暗中压低你答对时的得分等级。</p>
          <p>选择题为你准备了看词选英义、看英义选词、看中义选词以及看词选中义四种考法，每道题都是限时四选一。不小心超时的话会记作「忘记」，不过在你切去别的页面或者点开弹层时，倒计时也会贴心地自动暂停。</p>
          <p>Cloze 是专门用来在真实例句里把目标词找回来的独立模式。而「混搭」则会按你设定的比例，把熟悉度自评、选择题与 Cloze 揉在一起平滑轮转，连四个选择题子型各自占多少比重都能继续微调。</p>
          <p>R(30) 是顺着你眼下的记忆强度，推算出 30 天之后还能想起这个词的概率。它只是一份基于当下状态的诚实预估，并不等于已经永久掌握，也不代表以后就能彻底免考了哟。</p>
          <p>当某个词反反复复被忘掉、达到了词库设定的次数阈值时，就会被挂上顽固词的标记。这时候你可以先把它搁置几天、去改改卡片内容，或者干脆让它降级重学，系统是不会自作主张帮你直接停考的。</p>
          <p>再认、回忆与产出这三个掌握层次，都是顺着已同步的复习日志为你实时算出来的，每个会话在每一层里只取第一次有效评分。它们能帮你看清自己对这个词究竟是停留在眼熟能认、能凭空回想，还是已经能上手拼写。所有结论都由日志直接推算，不会再额外存一套容易跑偏的同步摘要。</p>
        </div>
      </PopoverContent>
    </Popover>
  );
}
