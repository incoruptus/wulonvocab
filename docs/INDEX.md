# 文档索引

> 最后核对：2026-12-01。先读这里，再按「当前真源」顺序阅读。
>
> 判断规则：`docs/` 顶层只放仍然有效的约定、决策与操作指南；过期计划与旧截图放入 `archive/`，不能当作现状。

## 1. 接手顺序

1. [`../AGENTS.md`](../AGENTS.md)：工程红线、命令、同步与导出约束。
2. [`HANDOVER.md`](./HANDOVER.md)：当前状态、未完成清单、环境与发布步骤。
3. [`ARCHITECTURE.md`](./ARCHITECTURE.md)：路由、分层、存储、学习、题目供给、同步与导出。
4. [`PRODUCT-LOGIC.md`](./PRODUCT-LOGIC.md)：产品结构与数据边界。
5. [`DECISIONS-PENDING.md`](./DECISIONS-PENDING.md)：已确认口径与外部前置。
6. [`ROADMAP.md`](./ROADMAP.md)：阶段进度与下一步。
7. 要动题型或题库时，再读 [`research/word-quiz-definitions-2026-11.md`](./research/word-quiz-definitions-2026-11.md) 与 [`DECISION-PUBLIC-QUIZ-COVERAGE-2026-11.md`](./DECISION-PUBLIC-QUIZ-COVERAGE-2026-11.md)。

## 2. 当前真源

| 文档 | 内容 | 何时更新 |
| --- | --- | --- |
| [`PRODUCT-LOGIC.md`](./PRODUCT-LOGIC.md) | 页面结构、数据边界、同步、学习、题库与导出规则 | 产品规则或数据边界变化时 |
| [`ARCHITECTURE.md`](./ARCHITECTURE.md) | 当前代码分层、路由、存储与管线 | 新增模块、路由或存储时 |
| [`DECISIONS-PENDING.md`](./DECISIONS-PENDING.md) | 已拍板口径与外部前置 | 龙拍板或前置解除时 |
| [`ROADMAP.md`](./ROADMAP.md) | 阶段进度、已完成与未完成 | 每批交付结束时 |
| [`DATA-FORMAT.md`](./DATA-FORMAT.md) | 词表 JSON 格式与校验入口 | 字段协议变化时 |
| [`EXPORT-GUIDE.md`](./EXPORT-GUIDE.md) | 纸张、装订、打印设置 | 导出能力变化时 |
| [`PUBLIC-QUIZ-GIST.md`](./PUBLIC-QUIZ-GIST.md) | 公共题库 Gist 配置与验证步骤 | 公共源地址或流程变化时 |
| [`ANDROID.md`](./ANDROID.md) | 安卓壳与离线安装路线（定稿，未实施） | 安卓线启动时 |
| [`MAINTENANCE-2026-12.md`](./MAINTENANCE-2026-12.md) | 本次整理记录、健康度与结构债清单 | 每次大整理后 |

## 3. 决策记录

| 文档 | 状态 |
| --- | --- |
| [`DECISION-GITHUB-GIST-MIGRATION-2026-11.md`](./DECISION-GITHUB-GIST-MIGRATION-2026-11.md) | 已实施；GitHub 授权、只读认领、写回核对与回退路径均已上线 |
| [`DECISION-MULTIDEVICE-KEYS-2026-12.md`](./DECISION-MULTIDEVICE-KEYS-2026-12.md) | 已被账号派生密钥取代；仅保留为隐私模式或多设备管理的备选设计 |
| [`DECISION-ACCOUNT-KEY-2026-12.md`](./DECISION-ACCOUNT-KEY-2026-12.md) | 当前方案；2026-12-01 上线并实测零配对码认领 |
| [`DECISION-PUBLIC-QUIZ-COVERAGE-2026-11.md`](./DECISION-PUBLIC-QUIZ-COVERAGE-2026-11.md) | 当前方案；消费端覆盖缺口已实现，外部治理与逐题上传未激活 |
| [`adr/`](./adr/) | 0001 至 0004 为长期有效的架构决策：客户端渲染、确定性分页、动态字段、本地优先 |

## 4. 调研档案

`research/` 是决策依据，不是当前实现说明。文中「现状」可能停留在写作日期，是否需要采信先看文档头部的状态行。

| 主题 | 文档 |
| --- | --- |
| 学习科学与自适应 | [`adaptive-learning-2026-11.md`](./research/adaptive-learning-2026-11.md)、[`learning-science-2026-10.md`](./research/learning-science-2026-10.md)、[`learning-science-2026-11.md`](./research/learning-science-2026-11.md) |
| 题型与题库 | [`word-quiz-definitions-2026-11.md`](./research/word-quiz-definitions-2026-11.md)、[`ai-quiz-supply-2026-11.md`](./research/ai-quiz-supply-2026-11.md)、[`public-quiz-platform-2026-11.md`](./research/public-quiz-platform-2026-11.md)、[`official-quiz-bank-preset-2026-11.md`](./research/official-quiz-bank-preset-2026-11.md) |
| 同步与身份 | [`sync-2026-10.md`](./research/sync-2026-10.md)、[`passkey-prf-2026-12.md`](./research/passkey-prf-2026-12.md) |
| 词典与检索 | [`dicts-ecdict-2026-10.md`](./research/dicts-ecdict-2026-10.md) |
| AI 与多模态 | [`ai-providers-2026-10.md`](./research/ai-providers-2026-10.md)、[`agent-multimodal-2026-10.md`](./research/agent-multimodal-2026-10.md) |
| 导出与干扰项 | [`themes-2026-10.md`](./research/themes-2026-10.md)、[`distractors-confusable-2026-10.md`](./research/distractors-confusable-2026-10.md) |
| 竞品与本地审计 | [`competitor-features-2026-11.md`](./research/competitor-features-2026-11.md)、[`local-audit-2026-11.md`](./research/local-audit-2026-11.md) |
| 早期汇总 | [`RESEARCH.md`](./RESEARCH.md)（2026-10 摘要） |

## 5. 交付记录

| 文档 | 说明 |
| --- | --- |
| [`PLAN-2026-11.md`](./PLAN-2026-11.md) | 2026-11 学习线三批施工与验收记录，含当时的测试数字 |
| [`PLAN-QUIZ-SUPPLY-2026-11.md`](./PLAN-QUIZ-SUPPLY-2026-11.md) | 题库供给六个阶段的施工图与交付记录 |
| [`全新文案.md`](./全新文案.md) | 2026-12 全站文案真源，已按页面落地到界面并持续校准 |
| [`COPY-INVENTORY-2026-12.md`](./COPY-INVENTORY-2026-12.md) | 文案升级前的界面长文案清点（历史稿），含当时的事实偏差与全量附录 |
| [`../CHANGELOG.md`](../CHANGELOG.md) | 面向使用者的变更日志，按版本累计 |

这些文档保留历史数字，不代表当前基线。当前测试基线以 `HANDOVER.md` 与最近一次本地验收为准。

## 6. 归档

[`archive/`](./archive/) 存放已失效的计划与截图：

- `archive/PLAN-2026-10.md`：0.1 时期的调研与方案推敲。
- `archive/screenshots/`：2026-10 至 2026-11 的 66 张旧版界面截图，已从 git 跟踪移除，仅保留在本机，换机克隆不会带过去。

需要历史证据时再进去看，不要把归档内容当作当前事实。

## 7. 维护规则

- 当前事实变化时，先改 `PRODUCT-LOGIC.md` / `ARCHITECTURE.md`，再同步 `HANDOVER.md` 与 `ROADMAP.md`。
- 一次性调研与批次计划写完后，把结论收进决策文档；过期后移入 `archive/`。
- 不新增「状态快照」类文档，状态统一写在 `HANDOVER.md`，避免多处数字互相打架。
- 截图只保留最近一轮真实验收所需的少量图片，并放入 `test-fixtures/` 或归档，不默认进 `docs/`。
