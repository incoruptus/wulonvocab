# 2026-12 项目整理与结构债报告

> 日期：2026-12-01。范围：仓库结构、文档一致性、静态检查与回归验证。本文记录本次整理做了什么、发现了什么、哪些问题留到后续。
>
> 这不是产品路线图。功能进度看 [`ROADMAP.md`](./ROADMAP.md)，当前状态看 [`HANDOVER.md`](./HANDOVER.md)。

## 1. 本次已处理

### 1.1 文档

- 新增 [`INDEX.md`](./INDEX.md)：文档地图、接手顺序、当前真源 / 历史 / 调研 / 归档分层。
- 重写 [`ARCHITECTURE.md`](./ARCHITECTURE.md)：从 2026-10 的 `/book/[id]` 时代更新到当前静态导出、查询串路由、学习引擎、题目供给、同步与导出管线。
- 校准 [`PRODUCT-LOGIC.md`](./PRODUCT-LOGIC.md)：
  - 账号派生同步密钥取代「新设备仍靠配对码」的旧描述；
  - AI 候选、任务、用量与预算进入完整账户备份，不再写「不备份」；
  - AI 管家聊天记录标注为进入备份；
  - 数据页改为完整账户备份。
- 校准 [`HANDOVER.md`](./HANDOVER.md)：测试基线、同步 Gist 验收状态、截图与文档路径。
- 校准 [`ROADMAP.md`](./ROADMAP.md)：增加 2026-12 当前重点，把 2026-11 结构整理标为背景。
- 校准 [`DECISIONS-PENDING.md`](./DECISIONS-PENDING.md)：补充账号派生密钥已上线。
- 在 [`../AGENTS.md`](../AGENTS.md) 增加账号派生密钥优先、同步主密钥保管与 `npm run verify` 约定。
- 在 [`research/passkey-prf-2026-12.md`](./research/passkey-prf-2026-12.md) 标注已被账号密钥方案取代。
- 在 [`RESEARCH.md`](./RESEARCH.md) 标注为 2026-10 历史摘要。

### 1.2 归档

- `docs/PLAN-2026-10.md` 移至 `docs/archive/`。
- 66 张 2026-10 至 2026-11 的旧界面截图移入 `docs/archive/screenshots/`，并从 git 跟踪移除，只保留本地副本；新克隆不再携带。
- 新增 [`archive/README.md`](./archive/README.md) 说明归档规则。

### 1.3 代码与 CI

- 修复 2 个 ESLint error 与 5 个 warning，恢复到零告警：
  - GitHub 身份显示名改为以资料为键的子组件，去掉 effect 内同步 setState；
  - Gist 同步的账号密钥维护函数移到调用点之前，消除提前引用；
  - 清理未使用导入。
- 新增 `npm run verify`，一次跑完 typecheck、lint、单测与编码检查。
- Pages 部署工作流在构建前执行 `npm run verify`，不再只依赖构建成功。
- 首次 CI 运行暴露 `goals.test.ts` 依赖本机 +08 时区的问题；改用本地时间构造后，UTC 与 +08 都通过。

## 2. 当前健康度

| 项 | 结果 |
| --- | --- |
| 类型检查 | 通过 |
| ESLint | 0 error / 0 warning |
| 单元测试 | 463 / 463 |
| 编码守卫 | 0 条乱码嫌疑 |
| 生产构建 | 通过 |
| E2E | 同步 15/15、学习设置 45/45、覆盖缺口 14/14、GitHub 身份 13/13、GitHub 同步 10/10、AI 题库 16/16、公共 Gist 8/8、完整备份 20/20 |
| 生产依赖审计 | 未完成：当前 npm 镜像不提供 audit 接口，需切官方 registry 或 CI 环境补做 |

## 3. 仍存在的结构债

### 高

| 问题 | 现状 | 建议 |
| --- | --- | --- |
| 超大单文件 | `components/study/StudySession.tsx` 约 90KB；`lib/store.ts` 68KB；`lib/sections.ts` 46KB；`EntryList.tsx` 44KB；`presets.ts` 44KB | 只做「按职责拆文件」的机械拆分，不改行为；每次拆分后跑 `npm run verify` 与对应 E2E |
| 同步概念矩阵 | 账号密钥、手工配对码、GitHub OAuth、PeerJS 四条路径并存 | 保持文档与 UI 文案同步；新增同步能力前先补状态图与回归测试，不叠加第五条路径 |
| 真机验收缺口 | 0.3.0 的真机触控、真实视口与视觉验收仍未做 | 用一个真实手机走一遍词库架、工作区、学习、同步与导出 |
| 回滚与设备移除 | 刷新轮换与封装自愈已验收；回滚演练与移除设备未做 | 在真实账号上做一次回滚演练，明确「移除设备不阻止解密，只能撤销 GitHub 授权」 |

### 中

| 问题 | 现状 | 建议 |
| --- | --- | --- |
| 公共题库外部治理 | 本地发布器、Schema、CODEOWNERS 模板可用；公共仓库、审核与逐题上传未激活 | 外部前置解除后再做，不在应用内先造管理员权限 |
| E2E 依赖本地 dev server | 多数 E2E 需要先起 `npm run dev`，不进 CI | 保持为发布前手动回归；若进 CI，用静态导出预览服务，避免 Playwright 与 dev server 互相卡住 |
| 文档体量 | `CHANGELOG.md` 约 60KB，`HANDOVER.md` 约 56KB，历史计划较长 | 下次发版时把已发布段落折叠为版本摘要，细节留在 git 历史 |
| 历史截图不可重建 | `test-fixtures/` 被 git 忽略，旧截图又已归档 | 当前验收截图按批次随交付说明保存，不再默认提交 |

### 低

| 问题 | 建议 |
| --- | --- |
| 截图与临时产物目录 | 继续使用 `test-fixtures/` 并在交付时说明，不新增第二套目录 |
| 依赖审计 | 在官方 npm registry 或 CI 中补 `npm audit --omit=dev`，不在镜像 registry 上判断安全状态 |
| 文档链接检查 | 可在后续加一个轻量脚本扫描相对链接，当前人工核对 |

## 4. 维护规则

- 当前事实只写在 `PRODUCT-LOGIC.md`、`ARCHITECTURE.md` 与 `HANDOVER.md`，其他文档引用它们，不复制数字。
- 一次性计划完成后把结论收进决策文档，原文留在 `PLAN-*` 或移入 `archive/`。
- 新增或修改同步、备份、学习评分逻辑时，先跑 `npm run verify`，再跑对应 E2E。
- 提交前默认执行 `npm run verify`；部署前工作流也会执行同一套检查。
