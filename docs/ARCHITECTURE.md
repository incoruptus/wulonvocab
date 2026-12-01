# 架构说明（2026-12 现状）

> 本文只描述当前代码结构，过期方案不再保留。产品规则与数据边界见 [`PRODUCT-LOGIC.md`](./PRODUCT-LOGIC.md)；工程红线见 [`../AGENTS.md`](../AGENTS.md)。
>
> 上一版写于 2026-10，使用 `/book/[id]` 动态路由并只列到导出与设置。当前站点为静态导出，页面通过查询串传参，例如 `/book?id=…`、`/study?id=…`、`/book/export?id=…`。

## 1. 形态

- 纯静态 Next.js 站点，没有自有业务后端，没有数据库。
- 所有用户数据在浏览器 IndexedDB，按设备本地保存；刷新页面不丢，换浏览器或清站点数据会丢，因此提供同步与完整备份。
- 跨端同步只借用用户自己的 GitHub Gist 或 PeerJS WebRTC；加密与合并在本机完成，服务端只做令牌交换与账号密钥派生。
- 页面全部客户端渲染，静态产物部署在 GitHub Pages，子路径 `/wulonvocab`。

## 2. 路由

| 路由 | 作用 |
| --- | --- |
| `/` | 首页与最近词库入口 |
| `/books` | 词库架：打开、学习、搜索、操作菜单 |
| `/book?id=` | 词库工作区：词条列表、详情编辑、字段设计、题库、复习参数 |
| `/book/export?id=` | 导出工作室：版式、纸张、预览、打印与图片 / PDF |
| `/import` | 导入向导：文件、粘贴、词典、OCR、AI 生成词库 |
| `/learn` | 学习中心：负载建议、预排、热力图、正确率 |
| `/study?id=` | 学习会话：自评、选择题、Cloze 或混搭 |
| `/skill` | AI Skill 说明与下载 |
| `/settings` | 「我的」：账号头部、学习与内容、账号与数据、外观与关于 |
| `/settings/study` | 跨词库通用学习偏好 |
| `/settings/quiz` | 题库主入口：公共覆盖缺口、批量补题、个人题库、AI 候选 |
| `/settings/sources` | 在线检索与 AI 数据源 |
| `/settings/dictionaries` | 本地词典导入与管理 |
| `/settings/sync` | 跨端同步：自动同步、同步空间、其他传输、这台设备 |
| `/settings/identity` | GitHub 身份与本机授权 |
| `/settings/data` | 完整账户备份、恢复、本地缓存清理 |
| `/settings/appearance` | 主题、强调色、界面密度 |
| `/settings/about` | 原理说明、鸣谢与技术栈 |
| `/quiz-libraries` | 旧题库深链兼容入口，跳转到 `/settings/quiz` |

## 3. 代码分层

```
src/app/                 路由与页面壳
src/components/
  app/                   顶栏、底部导航、命令面板、主题与同步常驻 Provider
  ui/                    Geist 风格原语：按钮、输入、弹层、选择器、标签等
  value/                 字段值渲染与编辑（ValueView / ValueEditor）
  book/                  词库工作区、词条列表、字段设计器、题库与覆盖缺口
  study/                 学习会话、题型组件、掌握证据
  learn/                 学习中心、计划与热力图
  export/                测量、分页预览与打印文档
  import/                导入向导与多模态解析
  lookup/                在线检索面板
  ai/                    AI 管家与候选审核
  sync/                  同步页、配对与 GitHub 授权、全局自动调度
  settings/              我的、通用设置、题库工作台、身份与数据页
src/lib/                 纯领域层，可单测，不依赖 React
  types.ts               领域模型
  sections.ts            字段类型注册表与归一化
  presets.ts             模板、示例词库与默认导出设置
  importer.ts / infer.ts 导入管线与字段推断
  store.ts               Zustand + IndexedDB 主状态，所有写入经由此层
  viewPrefs.ts           设备本地列表视图偏好与保存视图合并
  backup*.ts             完整账户备份、校验与恢复
  githubIdentity.ts      公开身份资料模型
  githubOAuth.ts         PKCE 授权、回调与本机令牌
  study/                 学习引擎、队列、题型、题库供给、掌握与日志
  export/                分页算法、打印、主题
  lookup/                多源检索与本地词典
  sync/                  合并、加密封装、引擎、元数据、传输与账号密钥
src/lib/ai/              AI 客户端、候选库、任务与预算
src/lib/import/          文件文本提取
services/github-token-exchange/  可选 Vercel 轻服务，仅令牌交换与账号密钥派生
skill/wulonvocab-json/   AI 词表格式的唯一真源，改动后跑 npm run sync:skill
```

## 4. 状态与存储

| 存储 | key | 内容 |
| --- | --- | --- |
| 主状态 | `wulonvocab-v1`（idb-keyval `keyval-store`） | 词库、词条、字段、设置、用户级题库、保存视图、公共题库配置等 |
| 复习日志 | `wulonvocab-review-log-v1` | 本机复习事件、撤销补偿与掌握证据来源 |
| 视图偏好 | `wulonvocab-view-prefs` | 每本词库的排序、筛选、折叠与列表显示开关 |
| AI 数据 | `wulonvocab-ai-v1` | 候选、批量任务、用量与预算 |
| AI 会话 | `wulonvocab-agent-v1` | AI 管家聊天记录 |
| 同步元数据 | `wulonvocab-sync-meta-v1` | 设备 ID、墓碑、安全快照、Gist 配置与账号密钥封装状态 |
| 本机凭据 | `wulonvocab-credentials-v1` | 数据源 API Key、请求头 |
| GitHub 授权 | 独立 IndexedDB | 访问令牌、刷新令牌 |
| 公共题库缓存 | `wulonvocab-public-quiz-cache-v1` | 最后成功读取的公共题与 ETag |
| 本地词典 | `wulonvocab-dicts` 等 | 词典行数据，仅本机 |

主状态由 `store.ts` 统一写入并防抖持久化。凭据、令牌、设备身份与可重建缓存不进入主状态。

## 5. 学习引擎

- `study/engine.ts` 封装 ts-fsrs，提供纯函数评分与时钟钳制。
- `study/queue.ts` 生成每日新词与复习队列，处理学习状态、暂停 / 归档与顽固词。
- 学习状态唯一写入路径是 `store.applyReview` 与 `store.undoReview`。
- 评分会写复习日志；日志派生掌握层次（再认 / 回忆 / 产出）与 R(30) 指标，只在本机计算。
- 题型由 `study/quizMix.ts` 规划。`flip`、`choice`、`cloze` 可单独使用，也可按权重混搭。
- 选择题内部有四子型，各自可设时限；选项不足时只回退该题。

## 6. 题目供给

题目按以下顺序取用，前面的层优先：

1. 用户选中的个人题库；
2. 用户选中的公共题库；
3. 应用内置并经过编辑的官方题；
4. 本机已生成且重新校验通过的 AI 候选；
5. 词条自身字段生成的兜底题。

个人层与公共层同时启用时保持个人优先。公共读取失败不等于缺题：覆盖缺口页只把真实缺口送入批量补题，缓存命中时立即出题，冷缓存先本地回退。

## 7. 同步

- 同步载荷先序列化主状态、保存视图、题库与复习事件，再用 AES-GCM-256 加密，Gist 中只有密文。
- 密钥材料是底层配对码派生的密钥。新设备登录 GitHub 后，`/sync-key` 按 GitHub 数字 ID 派生同一把密钥，读取 Gist 中的 `wulonvocab-sync-key.json` 封装文件后自动认领；手工配对码保留为回退。
- GitHub 授权走网页授权码与 S256 PKCE。访问令牌与刷新令牌只存本机，服务端不保存用户令牌。
- 合并引擎 `sync/merge.ts` 是纯函数：词条按 `(updatedAt, deviceId)` 最后写入胜出，学习状态独立合并，删除写墓碑，保存视图按稳定 ID 与更新时间合并。
- 自动调度常驻根布局，启动后约 5 秒、切回前台、恢复联网与每 30 分钟触发；离散改动立即或短防抖同步。
- 同步包与 PeerJS 直传复用同一信封格式与合并管线。

## 8. 导出

- 测量层与实际打印层使用同一批 React 组件，保证预览、打印与图片一致。
- 分页是纯函数：块测量后贪心装箱，可拆块按单元跨列续排，续页重复小节标题。
- 打印走隐藏 iframe 克隆与动态 `@page`；PDF 保留矢量文字，PNG 按像素比达到 300 DPI 以上。
- 大词库测量必须分批挂载，滑杆设置经防抖后才触发重测量。

## 9. 已知结构债

- `components/study/StudySession.tsx`、`lib/store.ts`、`lib/sections.ts`、`components/book/EntryList.tsx` 均超过 40KB，修改时需要格外小心。
- 同步同时保留账号密钥、手工配对码、GitHub OAuth 与 PeerJS 四条路径，概念多、测试面大。
- 公共题库发布器、治理模板与逐题上传仍处于「本地可用、外部未激活」状态。
- 文档曾多轮并行更新，历史计划与当前事实容易混淆。先看 [`INDEX.md`](./INDEX.md) 再读具体文档。
