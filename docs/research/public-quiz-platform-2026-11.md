# 公共选择题题库平台：调研与分阶段建议

> 日期：2026-11-26
> 状态：方向研究与实施建议原稿。截至 2026-11-26，路线中的本地供给、用户级题库与 AI 候选阶段已完成，公共内容治理尚未开工。本文仍保留调研时的判断，其中个人题库归属已被后续拍板改为用户级实体，词库只保存引用；当前状态见 `docs/ROADMAP.md` 与 `docs/PLAN-QUIZ-SUPPLY-2026-11.md`。
> 范围：公共 Word Quiz 题库的维护、审核、分发、贡献与纠错；不改变个人题库归属、学习硬规则和本地优先边界。
> 方法：先核对现行代码与真实 Gist，再查 GitHub、Creative Commons 与开放教育资源的一手资料。下文把「现状」「来源事实」「建议」「待验证」分开标注。

## 1. 结论先行

**建议把下一阶段的产品重心定为「公共内容底座 + 可视化贡献台」，而不是先做完整的多人在线编辑器，也不是立刻做应用内 OAuth 上传。**

原因不是可视化编辑器没有价值，而是当前公共题库已经有 40 道题和稳定读取链路，下一步的真正瓶颈是：

1. 公共题目的身份、义项、版本、审核和撤回规则还没有形成独立契约；
2. 贡献与举报仍以本地 JSON 下载为主，没有进入维护者的审核工作流；
3. 公共文件由个人题直接生成，部分字段仍然是个人题运行时字段，不能直接承担长期社区真源；
4. 当前静态站点不能安全实现需要 `client_secret` 的 GitHub OAuth 网页授权流程；
5. 在贡献量与审核需求被验证前建设实时协同，会增加后端、账号和冲突处理成本，却不会直接改善题目质量。

因此建议按三个阶段推进：

- **Now：先把公共题库变成可治理、可复现、可撤回的内容供应链，同时提供可视化浏览、预览、编辑、校验和贡献包。**
- **Next：用最小权限的 GitHub App 授权接上 Issue / PR 上传与状态回流，仍不引入自有数据库。**
- **Later：在出现稳定外部贡献与并行纠错后，再做建议补丁式协同编辑、举报申诉和贡献者信誉。**

这条路线继续遵循已经拍板的「公共仓库维护、Gist 只读分发、Actions 生成清单与分片」，不是推翻重来。

## 2. 核对后的现状

### 2.1 已经可复用的能力

| 能力 | 当前实现 | 平台可以怎样复用 |
|---|---|---|
| 四子型与准入 | `quiz.ts` 检查四选项、唯一答案、1–2 个易混项及差异说明 | 浏览器编辑器、贡献检查与 CI 使用同一套语义规则 |
| 个人题库 | `QuizLibrary.questions`，稳定 ID、同步与墓碑；旧 `Wordbook.personalQuizBank` 仅迁移兼容 | 作为贡献草稿来源，不把个人学习状态带进公共题 |
| 公共读取 | 单文件或清单分片、匿名读取、24 小时缓存、失败冷却 | 保留消费端离线体验，只升级分发格式 |
| 贡献包 | 生成单题 JSON，要求署名与 CC0 / CC-BY-4.0 | 扩成新增、纠错、撤回三类包 |
| 举报隔离 | 本机按题目 key 屏蔽 | 增加版本感知，并接公共撤回清单 |
| 公共文件生成 | 个人题一键生成单文件 Gist 内容 | 保留给自管题库；社区 approved 文件改由审核流水线生成 |
| 示例内容 | 10 词、四子型共 40 题 | 作为首批迁移与契约测试样本 |

### 2.2 本次核对发现的具体差距

以下均来自当前代码或 2026-11-26 读取的真实 Gist，不是推测：

1. **公共文件仍保留个人题派生字段。** 当前题目包含 `correctIndex`、`hideWord`、`source: "entry"` 和 `personal:` 前缀 ID。其中 `correctIndex` 与 `hideWord` 可由选项及子型推导，`source` 属于运行时供给来源，不宜成为社区真源字段。
2. **题目时间不是可靠的审核时间。** 40 道示例题从固定样本数据继承了 `1970-01-01T00:00:00.001Z`，而文件顶层 `updatedAt` 是生成时间。平台不能用前者表达题目首次发布或最后审核时间。
3. **「已审核」目前是生成器直接写入。** `buildPublicQuizBankFile` 把个人题标成 `approved`。这适合用户自行发布一个题库，但不能冒充社区审核已经发生。
4. **举报没有保存题目版本。** `QuizReport` 有 `sharedId`，没有 `version` 或 `revision`；当前实现会在新版本到来后继续按同一 ID 屏蔽，和「版本明确变化后可重新评估」的目标不一致。
5. **贡献包的时限固定为 15 秒。** 产品已经支持四子型独立计时，但 `buildQuizContribution` 仍固定 `timeLimit: 15`。公共元数据应记录题目建议难度，消费端实际时限继续以用户设置为准。
6. **文档中的「64 分片」与实现不是同一口径。** `shardForWord` 返回 FNV 哈希的 base36 字符串，并非 `0–63` 的固定 64 个编号。当前真实 Gist 仍是单文件，因此还没有线上分片迁移负担，正好在平台启动前统一。
7. **义项身份尚未进入公共契约。** 现行查重口径包含 sense，但数据里没有稳定义项键。仅按单词与词性无法区分同一词的多个义项。

这些差距不阻塞当前学习，但会阻塞长期社区维护。建议把它们列入平台第一里程碑的验收项。

### 2.3 当前真实公共题库

- Gist：<https://gist.github.com/incoruptus/2446bf2794a4c2ff5de271ec7feb9e67>
- 当前 Raw：<https://gist.githubusercontent.com/incoruptus/2446bf2794a4c2ff5de271ec7feb9e67/raw/wulonvocab-public-bank.json>
- 2026-11-26 读取结果：40 道题、10 个词，四个子型各 10 道。
- 文件顶层为 `format: "wulonvocab-public-quiz-bank"`、`schemaVersion: 1`、`questions`。
- 抽样字段未发现 `bookId`、SRS、deviceId、API Key 或 Token。

## 3. 广泛调研得到的设计依据

### 3.1 GitHub 适合承担治理，不适合充当题库数据库

**来源事实：**

- GitHub 规则集可以要求 PR、状态检查与 CODEOWNERS 审查，并可阻止强制推送。公共仓库也能使用规则集。参见 [管理和标准化拉取请求](https://docs.github.com/zh/pull-requests/reference/managing-and-standardizing-pull-requests) 与 [规则集的可用规则](https://docs.github.com/zh/enterprise-server@3.21/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets)。
- Issue Forms、PR 模板、行为准则、评论 moderation 与屏蔽工具已经构成基本社区治理入口。参见 [创建社区文档](https://docs.github.com/zh/communities)。
- GitHub REST API 支持创建 Issue、PR 与评论，但有速率限制和分页，不适合每个学习会话实时查询。参见 [REST API 入门](https://docs.github.com/zh/rest/using-the-rest-api/getting-started-with-the-rest-api)。

**对 WulonVocab 的含义：**

GitHub 应承载提交、讨论、审核、版本与处置记录；应用读取的是审核后生成的静态分发文件。不要在答题时查询 Issue 状态，也不要把 GitHub Issue 列表当成线上题库数据库。

### 3.2 纯静态客户端不能直接使用网页 OAuth 流程

**来源事实：**

- OAuth 网页流程交换授权码时，`client_secret` 是必需项；`state` 与 PKCE 被强烈建议。参见 [Authorizing OAuth apps](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps)。
- Device Flow 只需公开的 `client_id`，不需要 `client_secret`；默认验证码 15 分钟、轮询间隔 5 秒，并需遵守 `slow_down`。参见同一官方文档的 Device Flow 章节。
- GitHub 官方建议优先考虑 GitHub App。它支持细粒度权限、选定仓库与短期用户令牌；用户令牌默认 8 小时，可配置刷新令牌。参见 [GitHub App 用户访问令牌](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app)。

**建议：**

1. 当前没有自有后端，因此不把 `client_secret`、不把 PAT、也不把长期 GitHub Token 写进前端或同步包。
2. 应用内上传未来优先评估 **GitHub App + Device Flow + `repository_id` 限定公共仓库**，而不是沿用宽泛 OAuth scope 的方案。
3. 官方对 Device Flow 的主要定位是无头应用。静态网页使用它属于可行但需前置验证的方案，必须先做最小 Spike：验证 CORS、错误响应格式、刷新、撤销、用户令牌权限与公共仓库 PR 创建，再承诺上线。
4. 若 Spike 不通过，保持「下载贡献包 + 打开 GitHub 提交」的手工路径，不自建后端，也不伪造上传成功。

这是对旧「注册 OAuth Application 后开放上传」方案的技术修正建议，尚未替换既有决策。

### 3.3 公共仓库自动化要按不可信输入处理

**来源事实：**

- `pull_request_target` 与 `workflow_run` 配合不可信 PR checkout 可能危及仓库。
- 推荐最小权限、将不可信字段通过环境变量传递、避免特权工作流执行 PR 自带代码。
- 第三方 Action 应使用依赖锁文件或完整 commit SHA。参见 [Actions 安全使用指南](https://docs.github.com/en/actions/reference/security/secure-use)。

**建议：**

- PR 校验使用 `pull_request`，默认 `contents: read`，不访问 Secrets。
- 只运行受信任仓库自带的校验器，把 PR 的 JSON 当数据处理；不执行贡献包内任何脚本，不做 `npm install` 于不可信 PR 内容。
- 发布工作流只在受保护的 `main` 推送后运行，使用独立的最小权限 Gist 更新凭据。
- 使用 GitHub Hosted Runner，固定 Action commit，开启 concurrency 与失败告警。
- 不在 MVP 使用 `pull_request_target` 去自动执行外部贡献内容。

### 3.4 内容质量不能只靠格式校验

**来源事实：**

- 开放教育资源研究把准确性、教学设计、可复用性、元数据与持续改进视为不同质量维度，单纯格式通过不等于教学质量通过。参见 [A Review of Reviews on Open Educational Resources](https://openpraxis.org/articles/10.55982/openpraxis.17.2.851)。
- 社区协作材料强调明确标准、 constructive feedback 与持续修订，而不是要求贡献一次就完美。参见 [How to Promote the Use of Open Educational Resources](https://openpraxis.org/articles/10.55982/openpraxis.13.4.264)。

**建议把准入拆成两层：**

- **机器准入**：结构、四选项、唯一答案、词形泄露、易混项说明、许可、大小、ID 与版本。
- **人工审核**：释义是否准确、义项是否匹配、选项是否真的互斥、易混项是否确实易混、语言是否自然、是否有版权风险。

AI 可以生成草稿和提示风险，但不能替代人工批准；正确率、投票数或下载量也不能替代语言审核。

### 3.5 许可与署名是内容身份的一部分

**来源事实：**

- CC0 是公共领域贡献工具；CC BY 要求署名。改编与再利用时需要保留相应许可信息。参见 [Creative Commons 许可类型](https://creativecommons.org/course/cc-cert-edu/unit-3-anatomy-of-a-cc-license/3-3-license-types/) 与 [CC0 FAQ](https://wiki.creativecommons.org/index.php?oldid=20676&title=CC0_FAQ)。
- 选择 CC0 不代表贡献者自动拥有第三方内容的所有权利。AI 辅助内容的权利归属也因服务条款与司法辖区而异。

**建议：**

- 每道题明确记录作者署名与 CC0-1.0 / CC-BY-4.0。
- 纠错保留原作者、修改者与原题 ID，不因为内容变更就重新占有整道题。
- 不允许贡献者把他人的 CC BY 内容单方面改成 CC0。
- 上传前要求贡献者确认拥有发布权利；AI 只标为生成方式，不自动替用户做权利保证。
- 对词典原文、题库转载与大段例句保持保守，优先使用自撰释义。

## 4. 产品定位：平台不是一套新的账号系统

建议把「题库管理平台」理解为三个相互衔接的面，而不是一次性建设完整 SaaS：

1. **消费端公共浏览**：无需登录，搜索某词是否已有题，查看四子型覆盖、答案与审核版本。
2. **消费端贡献台**：从个人题或空白草稿开始，复用现有编辑器，边编辑边校验，预览学习卡，下载新增 / 纠错 / 举报包。
3. **维护端审核台**：第一阶段直接使用 GitHub Issues / PR / Checks / CODEOWNERS；第二阶段把状态摘要呈现在应用内。

MVP 不包含：

- 自有后端、数据库或账号密码；
- 实时多人同时编辑；
- 公开学习者排行榜；
- 把个人错题、复习日志或词库上传到社区；
- 自动把 AI 生成题标为 approved；
- 用点赞数决定题目质量；
- 在静态前端保存 OAuth client secret；
- CRDT。项目已经明确不上 CRDT，后续协同应使用建议补丁与版本冲突处理。

## 5. 推荐架构

```text
WulonVocab 浏览器
  ├─ 个人题库：IndexedDB / 随词库同步
  ├─ 公共浏览与贡献草稿：静态页面 + 本机草稿
  └─ 公共读取：manifest → 单个分片 → 本地校验 → 24h 缓存
                         ↑
公共 GitHub 仓库：维护真源
  ├─ questions / submissions / withdrawals
  ├─ Issue Forms：举报、纠错、申诉
  ├─ Pull Requests：新增、修改、撤回
  ├─ Checks：schema + 语义准入 + 变更范围
  └─ Ruleset / CODEOWNERS：人工审核与 main 保护
                         │ 审核合并后
                         ▼
GitHub Actions：可复现构建
  ├─ 校验与迁移
  ├─ catalog-index.json
  ├─ manifest.json + 64 个版本化分片 + checksums
  └─ 更新公共 Gist 分发镜像
```

### 5.1 仓库分工

建议公共仓库只承担题库内容与治理，不承担应用源码：

- 题库仓库：schema、题目、贡献模板、举报表单、审核记录、发布脚本。
- WulonVocab 仓库：学习与消费端、编辑器、贡献台、公共读取器。
- 公共 Gist：匿名只读分发，不是审核真源。
- 现有同步 Gist：保持加密个人同步用途，不与公共题库混用。

仓库名称、账号与公开范围仍属于外部前置。在龙明确授权前，不创建、不发布、不改名或删除任何外部仓库与 Gist。

### 5.2 契约单一真源

建议以 **JSON Schema 为跨仓库机器契约**，以共享测试语料保证应用 TS 校验器与 CI 校验器一致。早期不急着发布 npm 包，避免为一个小契约引入新的依赖维护面。

建议的公共题目逻辑字段：

```ts
interface PublicQuizQuestionV2 {
  id: string;                 // 跨修订稳定
  revision: number;           // 同 ID 单调递增
  word: string;
  pos: string;
  senseId: string;            // 题库内稳定义项身份，不绑定 bookId
  kind: "word2def" | "def2word" | "zh2word" | "word2zh";
  clue?: string;
  options: Array<{
    text: string;
    correct: boolean;
    role: "correct" | "confusable" | "contrast";
    note?: string;            // confusable 必填
  }>;
  level: "A1" | "A2" | "B1" | "B2" | "C1" | "C2";
  difficulty: "easy" | "normal" | "hard";
  suggestedTimeLimit: 10 | 15 | 20 | 25 | 30;
  attribution: {
    author: string;
    license: "CC0-1.0" | "CC-BY-4.0";
    sourceUrl?: string;
  };
  provenance: {
    method: "human" | "ai-assisted";
  };
  changeSummary: string;
}
```

分发文件另含 `status: "approved"`、`publishedAt` 与审核版本；贡献文件使用 `status: "pending"`。`correctIndex`、`hideWord`、`source`、SRS、词库字段、设备 ID、凭据、个人笔记均不进入公共真源。

`senseId` 由题库维护，不用某个词库内的 SenseItem ID。首版只收能明确对应唯一义项的题；暂时无法判断多义项时不强行收录。应用消费端也需在选题时校验义项，而不是只看单词。

### 5.3 ID、版本与迁移

- 现有 40 题的 `sharedId` 保持不变，避免已有举报键失效；`personal:` 前缀可以保留为历史 ID，不为了美观强制迁移。
- 新题使用独立公共 ID，不再从个人题 ID 直接派生为永久社区身份。
- 同 ID 的修订递增 `revision`；读取时选择最高有效 revision，不以 `updatedAt` 字典序作为主排序。
- 首次迁移把样本的 1970 时间标记为 `migratedAt` 或迁移记录，不伪造原始审核日期。
- 迁移测试必须逐题比较 word、pos、kind、clue、四个选项、correct、role、note、署名与许可。
- 现有单文件读取器继续可用；新分片格式用新的 manifest 地址灰度切换，不直接覆盖旧 Raw 文件内容。

### 5.4 固定 64 分片

建议采用：

```text
normalizedWord = trim(word).toLowerCase()
shardIndex = (FNV-1a(normalizedWord) >>> 0) % 64
shardId = "00" ... "63"
```

- 固定为 64 个编号，比把完整 base36 哈希当分片 ID 更便于监控、补数与验证。
- 每个分片设置目标大小预算，超过时先增加分片数，不能靠调大客户端上限掩盖问题。
- 消费端仍只取当前单词的一个分片，不一次下载全库。
- 单词到分片的映射必须有跨语言实现一致的固定测试向量。

### 5.5 可回滚发布

每次审核合并生成一个不可变 `releaseId`，建议使用 commit SHA：

- `manifest.json`：当前 release、schema、分片地址、撤回清单、校验值。
- `releases/<releaseId>/shard-00.json`：版本化分片。
- `catalog-index.json`：只读浏览与覆盖率索引，不含学习数据。
- `checksums.json`：每个发布文件的 SHA-256。
- `withdrawals.json`：题目 ID、最低有效 revision、原因分类、时间与替代题。

Gist 文件使用版本化名称，避免「清单已更新、分片还是上一版」的混合读取。默认保留当前与前两份发布，覆盖 24 小时缓存及重叠期；三份 64 分片加少量元数据仍低于 300 文件上限。回滚只切换 manifest 指向，不重写题目历史。

GitHub 官方说明，Gist API 单文件最多返回 1 MB 内容，文件总数超过 300 时列表可能截断。参见 [Gists REST API](https://docs.github.com/zh/rest/gists/gists)。因此发布前必须检查文件数、单文件大小与客户端 2 MB 上限，项目继续以 460 KB 作为分片安全阈值。若未来需要更长保留期或更多分片，不可无限叠加版本文件；应把不可变发布包放到现有 Pages，Gist 只保存 manifest，或者重新设计分发层。这是扩容预案，不是 MVP 的新云依赖。

### 5.6 举报与紧急撤回

建议形成两条路径：

- **普通举报**：本机立即隔离，同时生成带 ID、revision、原因与说明的包；用户确认后提交 Issue。
- **严重错误紧急撤回**：维护者发起撤回 PR，合并后 Actions 把 ID 写入撤回清单，新清单不再分发该 revision。应用定期读取 manifest，缓存期内仍可能短暂命中，因此本机举报隔离必须保留。

举报命中新 revision 时不能永久沿用旧屏蔽。建议本地记录 `blockedThroughRevision`；若新版本内容发生明确变化，提示用户重新评估，而不是自动恢复或自动继续屏蔽。

## 6. 第一个里程碑应该做什么

### M1A：公共内容底座

**目标：40 道现有题进入可治理的公共仓库与可复现发布流水线。**

交付物：

1. 题目 JSON Schema、语义校验器、固定测试向量与迁移脚本；
2. 公共仓库目录、CONTRIBUTING、CODE_OF_CONDUCT、Issue Forms、PR 模板；
3. main 的 ruleset、必要状态检查与 CODEOWNERS；
4. 新增、纠错、撤回、重复题四类变更的 CI 规则；
5. manifest、64 分片、catalog index、checksums 与版本化发布；
6. Gist 自动更新和上一版回滚手册；
7. 40 道示例题的无损迁移与内容复核。

这一阶段可以不新增消费端页面，先证明「仓库里的一道题如何稳定抵达学习者」。

### M1B：可视化贡献台

**目标：不登录也能浏览、编辑、校验并准备好一次可信贡献。**

建议入口为应用内 `/quiz-bank`，不另起一套账号和设计系统：

- 搜索单词、词性、子型与 CEFR 级别；
- 查看某词四子型覆盖矩阵，明确标出「无题」，不把有题误判为高质量；
- 学习卡预览与审核视图切换，审核视图显示 role、note、义项、版本和许可；
- 从个人题带入，或从空白开始创建；
- 字段级错误定位，保存草稿到本机；
- 贡献前检查清单：唯一答案、义项、易混项、语言、版权、署名、许可；
- 下载新增包、纠错包、举报包与对应 Markdown 说明；
- 用户主动点击后打开 GitHub 提交页，不自动发 Issue 或 PR；
- 公共贡献待发件与举报记录进入既有同步，作为已知产品差距的补齐。

MVP 的「协同」只到生成清晰的变更包，不做同时编辑。

### M1 明确不做

- 应用内直接上传；
- GitHub 自动批准或自动合并；
- 公开错题图；
- 信誉、徽章、投票与排行榜；
- 实时聊天与多人光标；
- 公共题库后台管理系统；
- 从学习日志自动生成公开题目。

## 7. Next：最小权限上传与状态回流

只有 M1 的贡献流被真实使用后，才进入这一阶段。

### 7.1 授权方案

优先验证 GitHub App Device Flow：

- 只安装到公共题库仓库；
- 只申请 contents / pull requests / issues 的实际必要权限；
- 请求令牌时传 `repository_id`，限制到题库仓库；
- access token 与 refresh token 存入独立本机凭据库，不进同步、备份与贡献包；
- 显示「撤销授权」和当前仓库，不提供无限期隐式授权；
- 令牌失败时回退到手工下载，不阻塞已经准备好的贡献。

### 7.2 推荐上传路径

**新增与纠错走 PR：**

1. 从 `main` 创建随机分支名；
2. 写入 `submissions/<contribution-id>.json`；
3. 创建 PR，正文含变更摘要、原版本、许可与校验结果；
4. CI 给出机器准入结果；
5. 维护者人工审核；
6. 合并后自动发布。

**举报先走 Issue：**

1. 创建带稳定 ID、revision、原因与说明的 Issue；
2. 本机立即隔离；
3. 维护者 triage；
4. 需要修改时再开撤回或纠错 PR。

不建议 MVP 让客户端直接写 `main`，也不建议把公共 Gist 当贡献收件箱。

### 7.3 状态回流

应用可以显示：

- 待提交；
- 已提交，PR / Issue 链接；
- 机器检查通过 / 需修改；
- 审核中；
- 已合并并发布；
- 已撤回；
- 提交失败，可重试。

状态读取使用低频、按需和缓存，不进入答题热路径。GitHub 的 PR 状态不是题目真源，发布后的 manifest 才是。

## 8. Later：什么时候才值得做协同可视化编辑器

建议用触发条件而不是日历决定：

- 连续四周每周有至少 10 个外部贡献；
- 至少 3 位贡献者重复参与；
- 同一题出现并行纠错，单靠 Issue 已经难以维持上下文；
- 维护者愿意长期承担审核，而不是只依赖一次性热情。

满足后再建设：

- 基于公共 revision 的建议补丁；
- 三方内容比较与冲突提示；
- 行级或字段级评论；
- 审核任务分配与申诉；
- 贡献者信誉只用于降低重复审核成本，不用于决定题目正确性；
- 可选的聚合质量统计，不上传个人学习轨迹。

仍不建议引入 CRDT。题库审核是「提议、审阅、接受 / 拒绝」语义，Git 风格版本与补丁更匹配。

## 9. 治理规则建议

### 9.1 角色与权限

- **维护者**：题库范围、schema、许可冲突、撤回与最终合并。
- **审核者**：语言与义项审核，给出可执行修改建议。
- **贡献者**：提交新增、纠错与举报，不直接发布 approved 内容。
- **学习者**：匿名读取、本机举报，不需要社区账号也能学习。

第一位维护者阶段不设置形式上的「两人批准」门槛。出现第二位真实审核者后，再对答案变化、许可变化、删除与撤回要求双人复核。

### 9.2 变更分级

| 变更 | 机器检查 | 人工审核 | 发布策略 |
|---|---|---|---|
| 明显错别字、格式 | 必须 | 可抽样 | 下一发布 |
| 释义、答案、选项变化 | 必须 | 必须 | 下一发布，revision +1 |
| 许可、作者、义项身份 | 必须 | 维护者必须 | 下一发布，保留来源 |
| 多解、错误答案、泄底、权利风险 | 必须 | 维护者必须 | 紧急撤回 |
| 新词新题 | 必须 | 必须 | 下一发布 |

### 9.3 审核检查单

1. 目标词、词性与义项是否一致；
2. 一句话释义是否只解释一个义项；
3. 是否出现目标词及常见派生形；
4. 四个选项是否同质且确实只有一个最佳答案；
5. 易混项是否真易混，差异说明是否具体；
6. 中文线索与选项是否与目标义项一致；
7. 语言是否自然，是否依赖专有名词或时效信息；
8. 是否抄袭或不当使用第三方内容；
9. 作者与许可是否明确；
10. 修订是否基于最新公共版本。

### 9.4 社区处置

- 公开贡献指南、行为准则、举报入口与申诉方式；
- 不公开贡献者的邮箱或设备信息；
- 对垃圾信息、骚扰与恶意破坏使用 GitHub 自带屏蔽和 moderation；
- 维护者定期公布待审核数量与处理结果，但不承诺无法保证的 SLA；
- 不把拒绝贡献等同于否定贡献者；说明具体语言或义项问题。

## 10. 验证指标

### 10.1 当前基线

只记录已核实的数据：

- 公共词数：10；
- 公共题目：40；
- 示例词四子型完整率：10 / 10；
- 社区仓库：尚未创建；
- 外部贡献者：尚无可用数据；
- 应用内上传：尚未实现。

不把示例集的 100% 子型覆盖率外推为整个词库的覆盖率。

### 10.2 M1 验收门槛

- 40 / 40 题迁移后语义字段无损；
- 100% 公共题通过 schema 与语义校验；
- 新增、纠错、重复、撤回、非法许可、多解候选各至少一组正反测试；
- 无效题 100% 被 CI 拒绝；
- 同一输入重复构建得到相同题目、分片与校验值；
- 阅读器只请求当前词的一个分片；
- 旧缓存与当前 manifest 混合时不会因分片覆盖而随机读错版本；
- 离线时可使用最近一次已下载题目；
- 一次回滚在演练中 10 分钟内完成；
- 公共载荷中 `bookId`、SRS、review log、deviceId、API Key、Token、个人笔记均为 0；
- 390px 与桌面视口下可完成浏览、预览、编辑、校验与下载；
- 真机触控继续作为独立发布验收项。

### 10.3 后续观察指标

- 供给：approved 词数、完整四子型词数、各子型覆盖率；
- 流动：新增 / 纠错提交数、机器通过率、待审核年龄、合并到发布时长；
- 质量：抽样缺陷率、每千次公共题展示的举报数、紧急撤回次数；
- 健康：重复贡献者数、维护者审核负担、无维护者时的最长间隔；
- 可靠性：发布成功率、回滚次数、分片大小、读取失败率。

「每千次展示举报数」需要显式的匿名聚合机制，MVP 不采集；不得把个人答题明细默认上传。

## 11. 与其他方向的优先级

| 方向 | 建议优先级 | 理由 | 依赖与边界 |
|---|---|---|---|
| 公共内容底座与贡献台 | P0，现在 | 直接解决选择题内容供给与质量瓶颈，复用 0.3.0 投资 | 仓库名称与公开范围需授权；先治理后协同 |
| 真混淆项与人工确认 | P1，与平台一起 | 是题目质量核心，应进入贡献台审核视图 | 个人错题图后置，不公开个人日志 |
| Android 首发 | P1，并行线 | 已有定稿和开发机 B 分工，不占用 A 机内容平台工作 | 继续挂 0.1.0 版本线，独立 CI |
| 真机触控与视觉验收 | 持续发布门槛 | 自动浏览器测试不能替代真实设备 | 不把它当产品重心，但每次相关发布都要补 |
| 统计档 FSRS 优化 | P2，门槛触发 | 当前缺真实日志，提前建设价值有限 | 本机复习日志 ≥2000 条 |
| 听音题型 | P2 | 有价值，但当前选择题供给与治理更紧迫 | 先保证已有学习闭环稳定 |
| PWA / 离线安装 | P2 | 能改善使用，但不解决内容质量 | 可随 Android 与公共缓存一起评估 |
| 多语言界面 | P3 | 当前中文产品与题库治理尚未稳定 | 公共 schema 需尽早考虑语言扩展 |

**重心判断：开发机 A 做公共题库平台，开发机 B 继续 Android，两者不必二选一。** 统计档保持数据门槛，不因为新方向有趣就提前启动。

## 12. Now / Next / Later

### Now：下一到两个可交付批次

1. M1A 公共内容底座：契约、迁移、仓库治理、CI、版本化 Gist 分发；
2. M1B 可视化贡献台：浏览、覆盖矩阵、审核预览、字段级校验、新增 / 纠错 / 举报包；
3. 贡献待发件与举报记录同步，举报增加 revision 感知；
4. 40 题迁移、离线读取、回滚与真机验收。

### Next：贡献真正进入社区之后

1. GitHub App Device Flow 最小 Spike；
2. Issue / PR 直接上传；
3. 审核状态与发布状态回流；
4. 公共撤回清单与 revision 解除屏蔽提示；
5. 维护者队列的只读摘要，不做重型后台。

### Later：出现稳定外部协作之后

1. 建议补丁式协同编辑与字段评论；
2. 申诉、维护者分工与审核质量校准；
3. 聚合质量指标与覆盖优先队列；
4. 经明确授权的匿名社区统计，不采集个人学习明细。

估算仅用于范围比较，不作为日期承诺：M1A 约 8–12 人日，M1B 约 8–12 人日，Next 授权与上传约 8–12 人日。若 M1A 的 schema 与发布流水线反复返工，应先停下修契约，不继续叠加 UI。

## 13. 主要风险与对策

| 风险 | 表现 | 对策 |
|---|---|---|
| 先 UI 后治理 | 编辑器很好用，但题目无法审核、撤回或迁移 | M1A 未通过不进入协同 |
| 静态 OAuth 误判 | 前端泄露 secret，或把 PAT 当长期方案 | 不自建 secret 通道，先验证 Device Flow |
| AI 题被自动批准 | 格式正确但释义多解、易混项不成立 | 机器准入与人工审核分离 |
| 公共题与个人词义冲突 | 同词不同义项被误用 | 引入 senseId，消费端校验义项 |
| 分片混合版本 | 清单与分片来自不同发布 | 版本化文件与 commit releaseId |
| Gist 分发单点 | 更新失败或暂时不可读 | 缓存、上一版回滚、失败不阻塞学习 |
| 审核无人负责 | 贡献积压，社区失去信任 | 控制范围、公开处理结果、设置 Later 触发条件 |
| 许可证冲突 | 修改他人题目或误用第三方内容 | 保留来源、作者与许可，维护者复核 |
| 公共举报泄露隐私 | Issue 中出现个人词库或学习记录 | 贡献包字段白名单与提交前预览 |
| 过度建设 | 为小题库引入数据库、账号与实时协同 | 坚持 GitHub 维护、静态分发、按数据触发扩展 |

## 14. 已确认与仍待拍板的边界

### 已确认，不需要重新讨论

- 公共题按单词共享，不绑定任何词库；
- 个人题仍属于词库并随词库同步；
- 三大题型、四子型与学习硬规则不变；
- 公共仓库维护、Gist 分发、Actions 生成是既定方向；
- 本地优先，不引入自有数据库；
- 公共贡献只含用户确认发布的题目与署名；
- CRDT 明确不做。

### 本报告的建议，尚未拍板

- 先做内容底座，再直接上传，最后协同；
- 使用 JSON Schema 作为跨仓库机器契约；
- 固定 64 个编号分片与版本化发布；
- 引入 senseId、revision 与 withdrawals；
- 未来优先 GitHub App Device Flow，而非把 OAuth client secret 放入静态前端；
- 公共仓库名、账号、公开范围与运营责任；
- M1 两个批次的具体范围与版本号。

这些建议不修改现有 ROADMAP 或 PRODUCT-LOGIC。若龙选择采用，再分别落文档、开工与验收。

## 15. 来源清单

- [GitHub：管理和标准化拉取请求](https://docs.github.com/zh/pull-requests/reference/managing-and-standardizing-pull-requests)
- [GitHub：规则集的可用规则](https://docs.github.com/zh/enterprise-server@3.21/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets)
- [GitHub：创建社区文档](https://docs.github.com/zh/communities)
- [GitHub：REST API 入门](https://docs.github.com/zh/rest/using-the-rest-api/getting-started-with-the-rest-api)
- [GitHub：授权 OAuth 应用，含 Device Flow](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps)
- [GitHub：GitHub App 用户访问令牌](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app)
- [GitHub：Actions 安全使用指南](https://docs.github.com/en/actions/reference/security/secure-use)
- [GitHub：安全使用 pull_request_target](https://docs.github.com/en/actions/reference/security/securely-using-pull_request_target)
- [GitHub：Gists REST API 与截断限制](https://docs.github.com/zh/rest/gists/gists)
- [Creative Commons：许可类型](https://creativecommons.org/course/cc-cert-edu/unit-3-anatomy-of-a-cc-license/3-3-license-types/)
- [Creative Commons：CC0 FAQ](https://wiki.creativecommons.org/index.php?oldid=20676&title=CC0_FAQ)
- [OpenPraxis：A Review of Reviews on Open Educational Resources](https://openpraxis.org/articles/10.55982/openpraxis.17.2.851)
- [OpenPraxis：How to Promote the Use of Open Educational Resources](https://openpraxis.org/articles/10.55982/openpraxis.13.4.264)
- [WulonVocab 当前公共 Gist Raw](https://gist.githubusercontent.com/incoruptus/2446bf2794a4c2ff5de271ec7feb9e67/raw/wulonvocab-public-bank.json)
