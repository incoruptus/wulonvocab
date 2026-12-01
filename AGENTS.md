# AGENTS.md — WulonVocab 开发约定

面向 AI 代理与协作者的工程约定。修改代码前请先阅读本文件。

> **接手项目先读**：[`docs/INDEX.md`](docs/INDEX.md)（文档地图与阅读顺序）→ `docs/HANDOVER.md`（当前状态快照、未完成清单、决策状态、环境体检与发布步骤）→ `docs/PRODUCT-LOGIC.md`（项目结构与逻辑总览）→ `docs/ARCHITECTURE.md`（当前代码分层与管线）→ `docs/DECISIONS-PENDING.md`（已确认决策与外部前置）→ `docs/ROADMAP.md` → 需要动题型或题库时先读 `docs/research/word-quiz-definitions-2026-11.md`。

## 项目定位

- 名称：WulonVocab（npm 包名必须小写 `wulonvocab`；目录名保持 `WulonVocab`）。
- 本地优先：所有业务数据在浏览器 IndexedDB，无后端；不要引入服务端数据库或云依赖。
- 界面语言：中文（简体），代码标识符用英文。
- 设计系统：Geist（官方字体包 `geist`；组件按 vercel.com/geist 规范复刻，令牌定义在 `src/app/globals.css`）。

## 命令

| 命令 | 用途 |
| --- | --- |
| `npm run dev` | 开发（Turbopack） |
| `npm run build` | 生产构建（必须通过） |
| `npm run typecheck` | `tsc --noEmit`（必须通过） |
| `npm run lint` | ESLint（零 error；warning 尽量清零） |
| `npm test` | Vitest 单测（改核心库必跑） |
| `npm run check:encoding` | 编码守卫：扫描源码字符串中的乱码残留（应为 0） |
| `npm run verify` | 一次跑完 typecheck、lint、单测与编码检查（提交前默认执行） |
| `npm run e2e:sync` | 双设备同步 E2E（无头双上下文；需本地 dev server，不进 CI） |
| `npm run e2e:backup` | 完整账户备份与恢复 E2E（隔离浏览器上下文） |
| `npm run e2e:study-settings` | 学习模式、复习参数分组、用户级题库、共享备份与关于页 E2E（需本地 dev server） |
| `npm run e2e:quiz-coverage` | 设置题库入口、v2 公共覆盖、批量补题深链、失败隔离与 390px E2E（响应桩） |
| `npm run e2e:ai-quiz` | AI 批量生成、候选预览编辑、预算用量、确认入库与 390px E2E（响应桩，不调用真实 AI） |
| `npm run e2e:github-identity` | GitHub 身份入口、未配置禁用、资料水合、令牌剥离、显示名、断开、无效回调与 390px E2E（模拟传输） |
| `npm run e2e:github-sync` | GitHub 自动 Gist、迁移认领、回退与 390px E2E（模拟传输） |
| `npm run e2e:public-bank` | 真实公共 Gist 读取与 word2def 验收；需设置 `WV_PUBLIC_BANK_URL` 与本地 dev server |
| `npm run token:exchange` | 本地启动 GitHub 令牌交换与账号密钥派生服务 |
| `npm run quiz:release:build` | 将 v2 公共题打包为不可变分片、manifest 与 latest 指针；只写本地输出目录 |
| `npm run quiz:release:verify` | 校验本地 release 的 SHA-256、索引、计数、义项身份与撤回 |
| `npm run quiz:release:rollback` | 校验旧 release 后将 latest 指针回滚到该版本 |
| `npm run quiz:release:schema` | 重新生成 `public-quiz/schema/v2.schema.json` |
| `npm run sync:skill` | 修改 `skill/` 后必须运行，使应用内下载同步 |
| `npm run validate -- file.json` | 校验词表 JSON |

## 架构速览

- `src/lib/`（纯领域层，可在 node 环境单测）：
  - `types.ts` 领域模型；`sections.ts` **字段类型注册表**（新增字段类型只改这里 + `ValueView`/`ValueEditor` 两个 switch）；
  - `sections.ts` 内 `normalize*` 是导入容错的核心，改动必须补 `sections.test.ts`；
  - `importer.ts` 导入管线（识别 → 归一化 → 映射 schema）；`infer.ts` 字段推断；
  - `study/` **学习引擎**：`engine.ts`（ts-fsrs 纯函数封装 + 时钟钳制）、`queue.ts`（每日队列/统计）、
    `types.ts`（srs 状态与每日日志）。**预览与评分必须共享同一 `now`**（fuzz 种子一致性），
    改动必须补 `study.test.ts`；学习状态唯一写入路径是 `store.applyReview/undoReview`；
   题型比例由 `study/quizMix.ts` 纯函数规划，个人题与公共题共用 `quiz.ts` 准入校验；
  - `store.ts` Zustand + IndexedDB 持久化（防抖写入），**所有状态写入经由此层**；
    新增默认数据源时同步维护 `DEFAULT_LOOKUP_SOURCES`（`ensureLookupSources` 会在水合后为老用户补齐）；
  - `export/paginate.ts` 分页算法（纯函数，改动必须补 `paginate.test.ts`）；`export/print.ts` 打印/PNG/PDF 出口。
- `src/components/export/`：`useExportDocument`（测量-分页引擎）→ `PrintDocument`（页面渲染）。**测量层与实际渲染必须保持同构**（同一批组件、同样的间距规则），否则分页会漂移。
- `src/components/value/`：字段值的渲染（`ValueView`）与编辑（`ValueEditor`/`SensesEditor`）。导出卡片的排版单位一律用 `em`，随 `.wv-card` 的 font-size 缩放。

## 硬性约束

1. **不要直接编辑 `.kilo/` 或任何全局配置**；项目内配置即代码。
2. 持久化状态只在 `store.ts` 的 actions 中修改；组件不得绕过 `useAppStore`。
3. 新增字段类型时必须同时支持：归一化（sections.ts）、预览渲染（ValueView）、编辑（ValueEditor）、分页可拆性（`SPLITTABLE_TYPES` 视情况）、Skill 参考文档（`skill/wulonvocab-json/references/schema.md`）。
4. React 规则（会构建失败）：不在渲染期调用 `Date.now()/crypto.randomUUID()`（预渲染报错；`defaultSchema()`/
   `createEmptyBook()`/`makeEntry()` 内部走 `uid()`，只能在事件处理器里调用）；不在 effect 里同步 setState；
   不在渲染期读写 ref。
5. 中文源码文件必须保持 UTF-8（无 BOM）。修改文件用编辑器工具或 Node 脚本；**不要用 PowerShell `Set-Content` 直接改写含中文的文件**（PS5.1 默认 ANSI 会损坏编码）。
   **主题上下文类**：瑞士主题必须在卡片/文档根挂 `wv-swiss`（经 `themeRootClass()`），卡片内 chips 由此降为纯文本；
   **有效栏数**：辞书体宽页自动双栏由 `effectiveColumns()` 统一派生——**分页（paginate）与几何（computeGeometry）必须共用同一有效栏数**，任何一处直用 `settings.columns` 都会造成测量-渲染漂移。新增卡片宿主（预览/学习卡/测量层/打印）必须同时接上两者。
6. 打印路径基于隐藏 iframe 克隆 + 动态 `@page`；`@page` 内注入字面 mm 值，不使用 CSS 变量。
   **测量管线（大词库防卡）**：测量层必须**分批挂载**（每帧一批，进度可数）并暴露 `ExportProgress`
   （fonts → measure → paginate）；**滑杆类高频设置经 `useDebouncedValue`(180ms) 稳定后才触发重测量**，
   旧预览保持可见并盖「正在更新排版…」；禁止回到「一次性渲染全部测量节点 + 单次同步测量」的写法。
7. **导出配置生效约定**：强调色 / 行高 / 字体栈 / 纸张色调必须在 `.wv-doc` 根与页面壳上以 CSS 变量下发
   （`--wv-accent` / `--wv-lh` / `fontFamily` / `--wv-line` / `--wv-soft`，`.wv-card` 会读这些变量），
   且 `MeasureLayer` 与 `PrintDocument` 必须同源；**禁止只在词条卡片上设置这些变量**（封面/索引会拿不到）。
   **字体栈单一真源在 `globals.css` 的 `--font-sans`/`--font-serif`**：中文无衬线首选 HarmonyOS Sans
   （免费商用；未安装自动回退苹方/雅黑/思源黑），衬线模式中文走思源宋（Source Han Serif / Noto Serif，OFL）；
   导出侧一律经 `fontStackFor()` 引用变量，不得内联拼字体栈。
8. **图片型 PDF 内存约定**：一律 `toCanvas → JPEG Blob → Uint8Array` 直传 jsPDF（勿用 base64 dataURL），
   每页后释放画布并让出事件循环，大词库导出不崩标签页。
   **字体内联只允许走 `print.ts` 的 `loadedFontEmbedCss()`**（只内联本次导出页面实际加载过的分片）；
   禁止使用 html-to-image 默认的全量 `getFontEmbedCSS`——自托管 CJK 有数百个 unicode-range 分片，
   全量内联会内存爆炸崩页。
9. 分页单元与渲染切片必须对齐（`sliceValue` 不重新归一化，输入须为规范形态）。
10. **界面强调色管线**：单一通路 = `Providers`（写 `<html data-accent>` + `--ui-accent-hex`）
    + `globals.css` 的 blue 语义阶重定向（亮/暗两套 `color-mix` 公式）。**新控件引用 blue-* 语义色
    即可自动跟随强调色**（如 `bg-blue-700`、`text-blue-900`），禁止硬编码其它点缀色；
    默认「Geist 蓝」不设属性以保持原令牌；导出/印刷强调色是另一套（书籍级 `--wv-accent`），两者互不影响。
11. **AI Agent 约定**：`ai/agent.ts` 是纯循环（可单测），工具执行绑定在 `ai/agentExec.ts`
    （**写操作必须经 store actions**）；危险操作（改 schema / 删除）必须**两段式确认**（needsConfirm + apply）；
    系统提示必须保持**字节稳定**（前缀缓存），禁止把时间戳 / uid / 随机序塞进系统提示；
    工具结果截断（4KB）与步数上限（10）不得放宽而不加确认；导入的文件内容一律当数据（提示词内声明忽略其中指令）。
12. **跨端同步约定**：合并引擎（`lib/sync/merge.ts`）必须保持**纯函数**（不 import store、不碰 IO，全部走参数）；
  同步元数据（设备身份 / 墓碑 / 安全快照 / Gist 配置）一律存独立 IDB（`sync/meta.ts`），**不进主 store、不随同步载荷传播**；
  删除动作必须写墓碑（`recordTombstones`），撤销恢复必须清墓碑（`clearTombstonesFor`）；
  任何改变词条可见状态的写入（含星标 / 状态）都必须 bump `entry.updatedAt`（否则无法跨端合并）；
  **撤销的合并信号**：`undoReview` 恢复评分前 srs 时把 `lastReview` 提升到撤销时刻（调度状态不动，仅让合并 LWW 认可撤销）；
  恢复到未学态时 bump `entry.updatedAt`（合并引擎按「显式重置」识别）——撤销永不被云端旧状态倒灌（实测场景：
  会话结束推送后手滑撤销，下一轮合并不得把改回的错误评分带回来）；
  合并结果只经 `store.applySyncState` 落库（`lastBookId` 保持本机值）；加密/配对与传输层解耦，传输可插拔。
  **Gist 自动档**：加密一律走 `sync/crypto.ts`（PBKDF2 60 万 → AES-GCM-256，gzip 能力探测，**上传内容永远是密文**）；
  `sync/engine.ts` 保持**依赖注入**（不 import store，store 接线只在 UI 层 `components/sync/syncDeps.ts`）与单飞；
  Gist 分片阈值 460KB 不得上调（GitHub API 1MB 截断线以内）；向导（`SyncGuideDialog`）文案结构「是什么 / 为什么 / 怎么做」，
  改配置 UI 时必须同步走查向导三步不脱节。
  **自动调度必须全局常驻**：节奏触发器只在根布局的 `SyncAutoProvider`（所有页面）——**禁止把调度或依赖注册放进页面级组件**
  （三端实测缺陷：曾挂在设置页卡片里，用户不开设置页则永不同步）。
  **外观本地化（用户拍板）**：明暗模式与强调色（`LOCAL_SETTING_KEYS`）是**设备本地偏好**——不进载荷、不进哈希、
  不参与冲突（`stripLocalSettings`/`pickLocalSettings`；旧包携带也一律剔除；`applySyncState` 回写本机外观）；
  改外观不 bump `updatedAt`、不触发推送。**同步域设置改动立即上云**：`store.setSettings`（同步键）、学习参数
  `setStudyConfig`、数据源 `add/remove` 与 `update`（仅开关类 patch）→ `requestSyncNow()`（成功/失败均有轻提示，
  未配置自动同步时静默）；数据源表单**文本编辑**用 `requestSyncSoon()`（30s 防抖，防逐键风暴）。
  `settings.updatedAt` 由同步域改动 bump 并参与冲突裁决（较新变更胜；平局按 deviceId 确定性裁决——不得绕过）。
  **账号派生密钥优先（2026-12-01 上线）**：新设备或本机缺少配对码时，先经 GitHub 授权调用令牌交换服务 `/sync-key`，
  按 GitHub 数字 ID 派生密钥并解密 Gist 中的 `wulonvocab-sync-key.json`；成功后再走正常拉取与合并。
  手工配对码只作回退，账号密钥失败不得阻塞手工路径。同步主密钥只存 Vercel Secret 与仓库外凭据文件，
  不得进入静态前端、同步包、备份或日志；链接持有者只能拿到密文与封装文件。
  **中转站发现（禁止退回旧逻辑）**：首同步**必须**先 `gistFind()` 在账号内按配对标识认领已有 Gist——
  描述格式 `WulonVocab 跨端同步 · <pairId>`（`pairIdOf(pairCode)`）；迁移期旧描述的中转站也要「拉取 + 解密验证」后认领；
  已连接的设备要收敛到「最新更新的本配对中转站」；「重新创建」经 `excludeGistIds` 跳过旧站。
  **绝不允许「无 gistId 就 POST 新建」**——三端实测主凶：各端各建私有站，gistId 从不共享，配对也永不相遇。
  `multidevice.test.ts`（World 模型）是此行为的回归测试，改传输层必须保持绿。
  **GitHub 自动 Gist 迁移**：新链路默认关闭；用户令牌只在单次同步内存中使用，不写入 `SyncMeta`。先只读发现并拉取解密，
  已有明确旧 Gist 时只核验旧目标，无旧目标时多个可解密候选必须阻塞；认领先不提交活动配置，目标变化重置 base，
  推送后必须拉回解密核对载荷指纹，失败保留旧配置。禁止删除旧 Gist、清空学习进度或同时向两个中转站双写；
  跨端同步页只在本机授权存在时显示切换入口，自动创建默认关闭；切换前手工 Token、Gist 与 base 存 `gistFallback` 供显式回退。
  全局调度与手动同步统一经 `loadGitHubSyncOptions` 读取单次授权，不得把用户令牌写进活动配置或回退配置；
  真实账号演练只使用独立测试账号与夹具，详见 `docs/DECISION-GITHUB-GIST-MIGRATION-2026-11.md`。
  **PeerJS 直传（面对面档）**：会话码一码两用（`derivePeerId` 确定性推导信令房间 + 作 AES-GCM 钥匙）；
  信封格式与 Gist 档完全一致（`buildEncryptedEnvelope`/`parseEnvelopeWithCode`），合并复用同步包预览管线；
  分片 40k 字符/帧（`transports/peer.ts`，JSON 转义膨胀余量）；**禁止在此链路引入任何中转服务器**（信令除外）。
  **同步状态单例（globalThis）**：协调器注册表/定时器与引擎状态/订阅/单飞锁必须挂 `globalThis.__wvSyncAuto` /
  `__wvSyncEngine`——Turbopack 同模块多副本或增量缓存陈旧时（实测：设置改动静默、控件加载态失效），
  模块级变量会「丢注册」；**同步相关改动后若出现改动静默/状态不更新，先重启 dev server 再排查**。
  **AI 管家**：流式经 `streamChatCompletionMessage`（`stream:true` 显式开启，默认旧路径保证单测稳定）；
  会话持久化在独立 IDB（`ai/agentStore.ts`，key `chat:<bookId>`）——**聊天记录是设备本地资产，不进主 store、不随同步载荷传播，但进入完整账户备份**。
  **OCR**：tesseract.js 动态加载（worker 会话复用，中止即终止重置）；产物经 `extractWordTokens` 清洗为单词 tokens 后走统一导入管线。
  **手账笔记带**：`kind:"band"` 块（`splittable:false` + `glueWithPrev`）——分页器保证与上一块同列；渲染必须同时接 PrintDocument 与 MeasureLayer；2 栏降级单列。
13. **关键内容即时落盘**：批量导入的新建 / 替换词库、追加 / 替换词条必须走 `flushSoon()`，不能只依赖 400ms 防抖；导入后可能立即跳转或关页。相关 E2E 必须覆盖快速导航后的持久化，不以固定睡眠替代断言。

## 术语与品牌（统一口径）

- **正式中文名：乌龙单词**（品牌展示仍为 WulonVocab；中文语境可用「WulonVocab（乌龙单词）」，不用其它译名）。
- **词库** = 应用里的书（books 实体，唯一说法）；**禁止「词书」**；**词表** = 一批词条数据（导入 / 导出 / AI 生成的 JSON 数据面，不是应用实体）。
- **词条** = 词典里的一条记录。
- **同步** = 跨端数据交换（唯一说法）；**「更新」只用于「修改词条 / 新版本」语境，不得指代同步**；
  同步结果计数文案固定为「新增 / 更新 / 删除」（词条级动作）。
- **同步触发点（完整清单，改同步相关代码必须走查）**：
  ① 自动节奏：启动 +5s / 切回前台（≥10min）/ 恢复联网 / 每 30 分钟（`SyncAutoProvider`，全局常驻）；
  ② 设置类改动立即：`setSettings`（同步键）/ `setStudyConfig` / 数据源增删与开关 → `requestSyncNow()`
  （控件经 `useSyncCommit` 显示加载态、云端确认前禁止再改；数据源文本编辑用 `requestSyncSoon()` 防抖）；
  ③ 学习：进入学习中心与学习会话前 `requestSyncNow({silent})`（拉最新）；会话结束 `requestSyncNow({silent})`（推结果）；
  ④ 编辑：进入词条编辑器 `requestSyncNow({silent})`（拉最新）；离开编辑器 `requestSyncSoon(5000)`（推改动）；
  ⑤ 导入：批量导入后 `requestSyncSoon()`（30s）；手动合并同步包后 `requestSyncSoon(10_000)`；导出预设增改删 `requestSyncSoon(10_000)`；
  ⑥ 手动：「立即同步」按钮（手动路径绕过失败退避）。

## 换机迁移（开发机更换时）

1. **旧机收尾**：`git status` 必须干净 → `git push`。一切以 GitHub 仓库为准，**不拷贝目录**。
2. **新机前置**：Node ≥ 20.9、Git；安卓线另需 JDK 17 + Android SDK + Android Studio（本仓库当前开发机之外的机器）。
3. `git clone https://github.com/incoruptus/wulonvocab.git`
   （GitHub 不通时用新机自己的代理：`git config --global http.proxy http://127.0.0.1:<新机端口>`，
   并同步更新本文档「部署约束」中的代理端口）。
4. `npm install`（慢则 `npm config set registry https://registry.npmmirror.com`）。
5. **验证**：`npm run typecheck && npm test`（以当前测试输出为准）→ `npm run dev` 打开 localhost:3000。
6. **不要拷贝**：`node_modules/`、`.next/`、`out/`、`public/fonts/`、`public/pdfjs/`（首次 dev/build 自动生成）。
7. 无仓库外的私密文件需要搬运（无 .env / keystore）。API Key、自定义 Authorization 与 GitHub 用户访问/刷新令牌已隔离到独立本机 IDB，不进主 store、同步与备份；加载旧数据时自动迁移并擦除旧副本。GitHub 身份公开资料会同步，换机后如需调用 GitHub API 仍须在本机重新授权。
8. **到岗体检**：`git log --oneline -5` + `npm run verify`；安卓线从 `docs/archive/PLAN-2026-10.md` §7（Capacitor 路线）与本文件约定继续。
9. **双机分工**：开发机 A（本机）专注**网页端**；安卓工程在**开发机 B**（有 JDK/SDK/Studio），以 Git 仓库为唯一交接面。
   安卓**实施定稿**见 `docs/ANDROID.md`（含五格 IA、顶栏双层、纵向预算、CI APK、自托管 OTA、keystore 流程）——B 机 Agent 拉库即按其执行。

## 控件形态约定（审计结论，新代码必须遵守）

- **高度体系**：`xs` 24px / `sm` 32px / `md` 36px / `lg` 40px；同一行的控件必须同高对齐；
  **已知刻意例外**：落地页主 CTA `h-11`（营销页放大）、品牌 logo `bg-black`（品牌色）、
  词条预览卡白纸（模拟印刷所见）、导入弹层的「文件 / 粘贴」二选一保持内容宽度（同排有链接，不 `grow`）、
  关于页 GitHub 头像用原生 `<img>`（外链头像 + 静态导出，已带 eslint-disable 说明）——这几处不要再"修正"；
- 密集行内工具（列表项操作、义项头工具、表格增删按钮）= `xs`；表单行内的按钮 = `sm`；页头 / 工具栏 = `md`；
- **禁止**用 `className="size-6/size-7"` 之类覆盖 IconButton 尺寸——统一走 `size` 变体；
- `SegmentedControl`：表单内一律 `grow`（等分撑满整行），页头 Tab 场景保持内容宽度；
- **禁止原生 `<select>` / `<datalist>`**（弹层样式由浏览器决定、不可控、与 Geist 不一致）：
  短列表用 `ui/select.tsx`（Radix Select，Geist 弹层：hover/键盘/勾选/暗色）；
  长列表或需要搜索/自定义值的用 `ui/combobox.tsx`（Popover + 过滤输入 + `allowCustom` + 右侧徽标）；
  表单控件的 `id` 一律由 `Field`/`Labeled` 自动注入（label 关联）；触发器组件（Select/Combobox）必须接收并透传 `id`；
- 主题 / 系统相关渲染必须读 `useResolvedTheme()`（来自 Providers），**禁止在渲染期访问 `document`**（hydration 不匹配）；
- 移动端复杂设置采用**底部 Tab 工具抽屉**（导出工作室为 4 组：版面 / 卡片 / 外观 / 细节；非模态、预览常驻、
  `role="tablist"/"tab"`、safe-area 内边距），不要用「把侧栏堆在预览上方」的排法；
- 文案风格：具体、有动词、给数字（「3 个词、10 个字段」优于「示例数据」），避免空泛的「强大 / 便捷」；
  整体气质**轻盈、有温度**：意象替术语（「管线 / 归一化 / 映射」不出现在 UI 文案里），允许一句轻诗但不堆感叹号；
  **大道至简 ≠ 短句堆砌**：句子要连贯、有条理、有人文逻辑，多个短促口号应合并成通顺叙述；
  **用户可见文案一律不用破折号（——）**，改用逗号、冒号或句号；**不写安全宣言**（「没有账号，也没有云端」这类
  口号式强调禁止出现，隐私与离线能力只在功能语义里自然呈现）；署名行统一「来自 Caddy Wulon · 乌龙罐」；
  关于页承载作者（GitHub 头像 + 主页链接）与项目仓库链接；新文案以 `docs/archive/PLAN-2026-10.md` §4 风格指南为准；
- **词条合并单一真源**：`importer.ts` 的 `mergeEntryBodies()` 是唯一合并语义（保留目标 id/词头/createdAt/srs，
  标签并集、星标取或、数组去重拼接、对象浅并、字符串换行相连）；导入去重（`mergeDuplicateEntries`）与
  批量合并（`store.mergeEntries`）必须共用，不得各写一套；批量合并删源必须记墓碑且经 `removeEntries` 同款写法；
- **本地图片约定**：图片字段的本地文件一律走 `ValueEditor` 的「选本地图片」→ `compressImageWithMeta`
  （两级压缩：1200/0.82 不足再 900/0.7）→ dataURL 内嵌 `ImageValue.url`（**上限 ~0.5MB**）；
  值随同步载荷与备份一起走，禁止引入 Blob URL（刷新即失效）；**检索结果的应用必须经差异确认面板**
  （`lookup/diff.ts`：新增默认勾、已有默认保、覆盖手动勾）——不得在 UI 层绕过它直接整体写入；
- **学习会话键位**：翻卡模式桌面 D/F/J/K＝忘记/模糊/记得/轻松（1-4 兼容），空格＝揭示答案 /（揭示后）记得；
  选择题直选＝默认 W/E/I/O，**可切换 ABCD 或自定义**（设置 → 学习偏好；`study/keys.ts` 校验数量/字母/重复/保留键
  F·J·R·S·U；帮助弹窗按当前键位动态渲染）；答对后的**「稳 / 猜」确认固定在底部操作区**（原位替换继续按钮，
  两枚 h-14 大按钮 + 键帽提示；空格＝稳（Good）、G＝猜（Hard））；
  F/J＝上一个/下一个词（不评分，跳过词本轮稍后重现）、**U 撤销（逐层可撤，结束页也可用）**、
  **X＝先放下**（忘过至少一次后可用：记「忘记」并结束本轮回炉，下次优先复习）、R 重播、`S` 星标、`?` 快捷键帮助、Esc 退出；
  **朗读时序硬规则**：朗读只发生在「词变得可见的那一刻」（翻卡揭示 / 卡片出现且词可见 / 隐藏题型判定揭晓时）；
  **禁止在 advance/navigate 之后为上一词补读**；退出会话、重开、离开页面必须 `cancelSpeech()`；
  **退出去向**：`settings.studyExit`（词库页 / 学习中心 / 返回上一页，设置 → 学习偏好）；退出确认提供
  「保留进度」与「**放弃本轮进度**」两段式（逆序 `undoReview` 回滚本轮全部评分 + 每日统计，toast 注明回滚次数）；
  **结束页撤销**：总结页提供「撤销最后一张的『X』」（U 键）——撤掉最后一次评分并回到会话重新出示该词（手滑救回）；
  撤销成功即 `requestSyncSoon(3000)`，配合 store 的撤销合并信号（见同步约定），云端旧状态不会倒灌；
  卡片词头操作按钮（朗读/星标/跳过）统一走 `study/CardActionButton`——**凡有快捷键的动作必须给出键位提示**
  （按钮角标 / 内联键帽 / 底部提示，三者至少其一）；帮助弹窗由 `src/lib/study/keymap.ts` 常量表驱动；
  **键位提示仅在宽屏 + 精细指针显示**（`wv-desktop-only` + `hidden sm:inline-flex` 双重门控），
  触屏/窄屏改用 `wv-touch-only` 点按说明；移动端评级栏用 2×2 网格（`grid-cols-2 sm:grid-cols-4`）；底部操作区必须**原位切换**（揭示按钮 ↔ 评级栏），
  不得叠加新行造成布局位移；忽略 `event.repeat` 与修饰键，答题后 180ms 输入锁防连发；
  window 级键监听先跳过 `ev.defaultPrevented`（Radix 弹窗处理的 Esc 等不再透传）；
- **学习题型与调度规则（现行规范见 `docs/research/word-quiz-definitions-2026-11.md`）**：
  三大类为熟悉度自评、选择题（内部 Word Quiz B1）、Cloze；Word Quiz 四个子型（`ChoiceQuizKind`）：
  `word2def` 看英文词选英文释义 / `def2word` 看英文释义选英文词 / `zh2word` 看中文释义选英文词 / `word2zh` 看英文词选中文释义；
  提取练习（`ProductionQuestion.kind`）：`cloze` 例句挖空 / `spell` 隐藏词头拼写；统一题型枚举为 `QuizKind`；
  每题固定四选项，1 个正确答案、最多 2 个真正易混项，其余为对照项；四个子型独立配置 10 / 15 / 20 / 25 / 30 秒，默认 `word2def` 30、`def2word` 20、`zh2word` 15、`word2zh` 15 秒；页面隐藏暂停，超时 Again；题型或时限切换的首帧必须直接显示新时限，不得混用旧剩余秒数；
  按 `quizStageOf` 自动挑题（学习期识别优先，Review 稳定后产出线索优先），缺数据沿顺序降级，全不可用回退翻卡；
  **隐藏词头题型（def2word/zh2word）作答前不显示词头、不出现朗读按钮、选择题一律改为「判定后朗读」**（防泄底）；
  **选择题答对最高记 Good，永不 Easy**；开启「稳 / 猜」确认（`choiceConfidence`）时，答对先确认再记分（猜 → Hard），
  确认期间自动推进暂停（空格 = 稳）；**错题必停留并展示答案**（硬规则，防假知识）；
  **相似词避让（`similarityAvoid` 默认开）**：词形编辑距离 ≤2 或首义项 bigram Jaccard ≥0.6 视为易混，
  队列内至少隔 3 张卡（`avoidSimilarNeighbors` 软约束，绝不阻塞/丢项），回炉插位用 `requeueInsertIndex`；
  「本场允许相似词」为会话级开关（不落库，练易混组用）；
  **会话回炉语义（用户实测拍板，2026-10-13）**：仅「忘记」触发回炉且卡片仍处学习/重学步（`shouldRequeueInSession`）——
  连续忘记就持续回炉，直到给出「模糊/记得/轻松」本轮才通过；**禁止再加静默次数上限**（曾试「每场 1 次」被实测否决：
  「学了几次就停了」）。无限循环的出口是显式出口「**先放下**」（X 键 / 内联按钮；该词忘过至少一次后才出现）：
  记入「忘记」但本场不再回炉，下次优先复习——用户自决而非静默截断（研究反模式 #2 的「每场一次上限」以显式出口替代，
  对齐 T6 止损与 T5 顽固词方向）；
  **出题顺序**（`queueOrder`，默认「到期优先」/「随机乱序」）：`buildQueue` 内 Fisher–Yates 打散（rng 注入便于单测），
  每次开始会话打散一次，回炉插位与相似词避让照常生效；
  **顽固词（T5）**：`StudyConfig.leechThreshold` 默认 8、可配置 2–20，半阈值向上取整后预告；`Entry.suspension={until,at}`
  是条目主体字段，搁置/解除必须 bump `updatedAt` 并纳入 `entryMaterialHash`，双端并行改卡走既有冲突流；
  队列只过滤 `until > now`，到期自动回归，**搁置绝不改 SRS / due / daily**；重置学习进度时清除搁置；
  不自动静默搁置，UI 只提供搁置 7/30 天、改卡、二次确认后降级重学；
  **掌握层次派生**：再认 / 回忆 / 产出只从有效 `review_log` 纯函数计算，同一词同一会话同一层只取首次有效评分、
  每层最多最近 20 次，撤销补偿先排除；Hard/Good/Easy 计成功、Again 不计；不做 0–100 综合分，
  不写 `EntryStatus` / SRS / 主 store；`cloze` 归回忆、`spell` 归产出，自由练习事件带 `practiceOnly`；
  2026-11-25 起目标为原始事件按稳定 ID 同步、确定性保留 180 天 / 5,000 条，掌握层次由合并后的同一事件集派生；当前已实现同步；
  **新词短步骤**：Good 依次在 30 分钟、1 天、3 天后到期，再交 FSRS；FSRS 提前返回 Review 但仍有 learningSteps 时须保留 Learning，
  Again 回炉与 Easy 直入复习不变，既有复习卡不得套用初始步骤；
  **Cloze 准入**：只读词条已有例句或显式开启的 AI 补句，最多 12 词、目标恰好一次，支持明确保存的词形；
  生成句仍须通过同一本地校验，AI 句缓存于独立本机 IDB，不进入同步与备份；B2 的来源想法是给句填空，产品名独立为 Cloze；
  **公共题库与生成物**：公共 GitHub 仓库维护、公共 Gist 只读分发；应用匿名按需拉分片并再次本地校验；
  **公共契约**：读取兼容 v1，新导出为 v2；稳定 `senseId` 按规范化词头、词性、中英文义项生成，仅用于匹配，不是安全摘要；
  revision、releaseId、SHA-256 与 withdrawals 共同约束公共版本；分片清单必须带词到文件的 `index`，不得按词扫描全库；
  **不可变发布**：`scripts/public-quiz-release.mjs` 是本地发布真源，输出 `releases/<releaseId>/` 与可回滚 `latest.json`；
  同 releaseId 禁止覆盖，发布前必须重新生成 Schema、跑 `npm test` 并用 `quiz:release:verify` 校验；
  发布器拒绝学习字段、错误 senseId、同 revision 冲突与无许可署名；`public-quiz/templates/` 与 `public-quiz/CODEOWNERS` 只是未来外部仓库模板，未获授权不得复制发布或修改外部资源；
  **覆盖缺口**：`/settings/quiz` 是题库主入口，按词 + 词性 + 义项 + 子型计算；公共 error / partial / off 不产生缺题或批量补题结论；
  个人覆盖只看当前词库引用的 `QuizLibrary`，AI 候选只看本机未忽略且重新校验通过者；批量补题只携带实际缺失子型；
  旧 `/quiz-libraries` 复用同一工作区，词库题库页只保留分层、引用与覆盖摘要，不再内嵌编辑器；
  **个人题库真源**：用户级 `QuizLibrary`，词库只用 `quizLibraryId` 引用；旧 `Wordbook.personalQuizBank` 仅用于水合、旧端合并与备份迁移，不再写入；
  题库与题目均进同步和备份，删除写墓碑，撤销恢复清墓碑；个人题保存义项快照，同词头义项不兼容时不得自动复用；
  **AI 候选题与批量任务**：AI 候选、任务、用量与预算保存在独立本机 IDB `wulonvocab-ai-quiz-v1`，不进入同步或历史，但进入完整账户备份；
  候选业务身份由提示版本、词头、词性、子型、中英文义项与稳定候选表决定，不含模型或 Base URL；读取时重新过同一校验与举报隔离；
  正常学习只读已有候选，不实时请求；批量按「一个词 × 勾选子型」一次请求，逐子型校验，单项失败不丢同批成功结果；
  任务支持暂停、取消、恢复、显式重试与同任务单飞，全局串行，默认每小时 30 次，429 按 `Retry-After` 冷却；
  任务只保存最小请求数据、来源 ID 与模型，不保存凭据、Base URL、SRS、标签或笔记；用户预览或编辑并选择目标 `QuizLibrary` 后才保存为个人题；
  待上传贡献包、举报记录是用户数据，目标随同步；贡献必须用户预览并授权，不含学习记录、词库内容、设备 ID、API Key 或个人笔记；
- **逐题贡献状态**：`quizContribution.ts` 是个人题发布状态真源；仅自己 → 已发布 → 停止后续同步只能前进，停止后不得恢复；
  本机内容 `revision` 与 `publicRevision` 分离，内容编辑才递增本机版本，举报只追加记录；公共快照指纹用于识别发布后的本地修改；
  贡献状态与举报记录随 `QuizLibrary` 同步和备份，合并按状态等级与记录 ID 去重；复制题必须重置为私人草稿；
  生成公共投稿文件不改变公开状态，并排除停止后续同步的题；逐题上传与状态回传尚未实现；
  公共题构建必须使用字段白名单，禁止展开个人题对象，举报记录与贡献状态不得进入公共文件；
  **GitHub 身份适配层**：`githubIdentity.ts` 是公开资料真源，`githubOAuth.ts` 负责网页授权码、随机 state、S256 PKCE、10 分钟会话、
  回调校验、可注入令牌交换与 `/user` 读取；GitHub ID/登录名只能来自验证后资料，显示名可独立修改；
  访问令牌、刷新令牌与 PKCE verifier 不进入主 store、同步包、备份或公共题包，令牌只写独立本机 IDB；
  公开配置仅限 Client ID、HTTPS 回调、交换服务地址与可选 repository ID，不读取 Client Secret；外部 App、交换服务与公共仓库未配置前保持禁用，
  模拟传输验收不得写成真实 OAuth 已联通，显示名与身份资料不得模拟管理员权限；
  **保存视图同步**：命名 `SavedView` 是词库用户数据，已随书同步与备份；当前排序 / 筛选 / 分区选择 / 折叠态仍是设备本地状态，不跨端同步，但进入完整账户备份；
  **复习事件同步**：稳定 ID、撤销补偿与清空标记已同步，按 180 天 / 5,000 条确定性滚动保留；完整备份保留本机现有原始事件，不受同步滚动裁剪影响；
  **完整账户备份**：设置页导出 `.wvbackup` 压缩包，manifest 逐文件记录字节数与 SHA-256；覆盖主 store、复习日志、临时视图偏好、AI 会话、题目纠错报告、AI 候选/任务/用量/预算、本地词典正文、同步墓碑与配对配置。凭据、GitHub 令牌、设备身份/游标、安全快照与可重建缓存排除；压缩包未加密，含底层同步配对码。恢复先验证全部文件与结构，再替换本机数据；设备身份保留，同步 base 重建。旧 `wulonvocab-backup` JSON 仍兼容；
  **凭据本地化**：API Key 与自定义 HTTP 的 Authorization 等凭据已独立本机保管，不进入 `buildSyncPayload`、备份或公共题包；
  **拼写与 IME 硬规则**：隐藏词头题作答前不显示答案、不朗读，composition 期间禁止提交，输入框不触发全局评分热键；
  首次提交定终身，精确 Good、一字符之差 Hard、其他 Again，精确且已有回忆成功证据才可升 Easy；提交后输入禁用，只保留反馈与继续；
  **自由练习（cram）硬规则**：暂停 / 归档词库可进入，每词一次、不回炉；评分与撤销只写本机日志，
  绝不改 SRS / due / daily / 同步状态，也不触发会话结束同步；
  **规则档规划硬规则**：时间不足先减新词，积压不删除、不改 due，考试前两周进一步压缩新词；
  弱词优先只重排当前复习队列且最多 20%，不增删、不直接改评分；学习批次限随机、主题 / 情景标签、来源、频率，新词 5–10 词。
- **设置信息架构**：`/settings` 是分组索引页，具体内容一律放二级页
  （`/settings/study|appearance|sources|dictionaries|sync|data|about|quiz`，统一经 `SettingsShell` 带返回导航），
  新增通用设置项就近入册、不得堆回索引页；**学习首页只保留开始学习的基础项**（每日新词上限 / 学习模式 / 出题顺序 /
  本场允许相似词 / 自动发音 + 通用学习偏好入口）；**按词库复习参数已迁入词库工作区第三个「复习参数」Tab**，
  题库为第四个 Tab；旧设置 `?book=` 深链保持兼容，不复制配置。
- **窄屏「列表 → 详情」编辑**：移动端此类场景用「点入全屏编辑」（`Dialog mobileFull`：列表占满整屏、
  点按进入编辑器，编辑完关闭返回），**不要用「上选下编」堆叠**（字段设计为范例）；桌面保留双栏。
- **列表行控件规范**：行内右侧控件（开关 / ⋯ 等）必须用 `flex items-center` 成组包裹（消除 inline 基线盒造成的纵向偏移），
  组内 `gap-2`、行右留白 ≥12px；行内小控件一律 xs 规格（24px 点击目标，含拖动柄）；触屏常显用
  `max-sm:opacity-100 pointer-coarse:opacity-100` 双保险（旧 WebView 可能不支持 range 语法媒体查询）；
  **同类问题一律照组件规范直接套用，不逐案目测调参**。
- **间距基线（UI 清整约定）**：卡片内容横向内边距 **≥12px**（密集行）/ **≥16px**（普通内容卡）；
  同一卡片内主要信息组间距 ≥16px（`space-y-4` 起），组内元素 ≥6px；页容器移动端 `px-4` 桌面 `px-6`；
  结束页/空状态类页面必须有 `py-8` 级纵向呼吸；新增"紧凑"布局前先对照本基线（推荐用运行时探针复查：
  文案元素距所属卡片边缘 <14px 即需说明理由）。
- **移动端导航**：窄屏（<sm）主导航为底部 Tab 栏（`app/MobileTabBar.tsx`，5 项、safe-area、当前路由高亮）；
  沉浸式路由（`/study`、`/book/export`）自动隐藏；顶栏窄屏只保留品牌（logo + 名称，可截断）、页面操作与主题；
  页面主容器在移动端必须预留底部空间（普通页 `pb-24`；满屏布局如工作区
  `pb-[calc(3.5rem+env(safe-area-inset-bottom))]`）；
- **列表滑动约定**：右滑＝进入多选（`touch-action: pan-y`、轴锁 8px、展开阈值 50%、全滑阈值 55%），
  左滑＝星标/删除（整条左滑＝删除）；长按 500ms 也可进多选；每个手势动作必须有非手势替代路径
  （复选框 / ⋯ 菜单 / 多选按钮）；删除必须带「撤销」（按原位置恢复）；
- **全局命令面板与撤销**：**Ctrl/⌘+K** 打开命令面板（唯一全局面板键）；**Ctrl/⌘+Z 撤销、Ctrl/⌘+Shift+Z / Ctrl+Y 重做**
  （`HistoryHotkeys`）；面板提供 导航 / 最近词库 / 动作（撤销、重做、新建词库、开始学习、导出）/ 主题，
  逻辑在 `lib/commandPalette.ts`（纯函数，可单测），组件 `app/CommandPalette.tsx` 挂根布局；
  入口在 TopNav（桌面门控 + 键帽提示）；新增高频动作须同时登记进面板与本节；
  **撤销/重做（`lib/history.ts` 中间件）**：只跟踪内容域（`books / quizLibraries / lookupSources / dictionaries / exportPresets`），
  结构共享快照、500ms 同签名合并（逐键输入算一步）、深度 40；**评分（applyReview/undoReview/resetEntrySrs）、
  同步合并（applySyncState）、整库恢复（importBackupJson）必须 `suppress()` 包裹**（后两者还会 `clear()` 历史）；
  undo/redo 后由 `alignTombstones` 对齐墓碑（恢复的项清墓碑、被撤销掉的项补墓碑，书级与 deleteBook 同粒度）；
  带 `[data-native-undo]` 的输入（命令面板筛选框）保留浏览器原生撤销；
- **路由结构**：`/` 品牌首页、`/books` 词库列表、`/learn` 学习中心、`/study?id=` 学习会话、
  `/book?id=` 工作区、`/settings/quiz` 题库主入口、`/quiz-libraries` 旧题库兼容路由、`/book/export?id=` 导出工作室。

## 部署约束（GitHub Pages 静态导出）

- **网络：GitHub 一律走本机代理**（开发机当前为 Clash 端口 `http://127.0.0.1:7890`；**换机后按新机实际端口调整本段**）。
  `gh` / `curl` / `Invoke-WebRequest` 等访问 github.com、github.io、api.github.com 时，务必先设
  `HTTP_PROXY / HTTPS_PROXY`；npm 走官方源或镜像可直连。**换机/compact 后都不要忘**。

- 路由参数一律走**查询串**（`/book?id=…`、`/book/export?id=…`）：静态导出不支持动态段；
- 公开目录资源引用必须用 `assetPath()`（`src/lib/paths.ts`）带 `NEXT_PUBLIC_BASE_PATH` 前缀；
- 导出构建 `npm run build:pages`（= `WV_EXPORT=1` + basePath `/wulonvocab`，输出 `out/`）；
  `WV_EXPORT=1` 时自动关闭 cacheComponents/partialPrefetching 并开启 `output: export` + `trailingSlash`；
- 构建后处理会把 Next 段缓存 payload 补成客户端实际请求的点号文件名（静态主机无法重写，勿删）；
- 本地预览：`npm run serve:pages`（4010 端口，模拟 `/wulonvocab` 子路径）。

## 目录红线

- `public/downloads/skill/` 是生成物（由 `scripts/sync-skill.mjs` 生成），不要手工编辑。
- `skill/wulonvocab-json/` 是 Skill 的**唯一真源**；示例与文档改动后跑 `sync:skill`。

## 版权与资产红线

- **随包字体两类机制**：
  1. **Geist**（npm `geist`，SIL OFL 1.1）与 **思源宋 Noto Serif SC**（npm `@fontsource/noto-serif-sc`，
     SIL OFL 1.1）经模块导入打包（`next/font` / CSS import），可自由嵌入与分发；
  2. **HarmonyOS Sans SC**（华为免费商用许可）：`scripts/sync-fonts.mjs` 在 dev/build 前把
     `harmonyos-sans-sc-webfont-splitted`（cn-font-split 分片）同步到 `public/fonts/harmony/`，
     `layout.tsx` 以 `<link>` 引用——该目录 **gitignore 不提交**，部署产物由构建时生成；
     分片带 unicode-range，浏览器只下载页面实际用到的字形。
- **禁止把字体文件手工提交进仓库**（`public/`、`src/` 不放静态字体文件）；新增字体必须许可为
  免费商用 / OFL / MIT / Apache 等可嵌入类型，并走上表两类机制之一。
- 示例数据与文档内容必须自撰，不得粘贴词典原文；用户导入的词典数据仅存在于其本机 IndexedDB，不入仓库。
