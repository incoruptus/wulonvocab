# GitHub 登录后的自动 Gist：迁移与安全决策

日期：2026-11-27  
更新：2026-11-30

## 目标

GitHub 登录并授予 Gist 写权限后，应用代表用户查找、验证并复用当前配对的中转站；没有可用中转站时，经用户显式开启自动同步再创建。用户不再需要手工创建 Gist 或粘贴 Token。

Gist 仍是加密同步数据的存储载体。GitHub 登录替代的是授权与 Token 管理，不是同步本身，也不会改变现有学习数据模型。

## 当前边界

当前代码已具备 GitHub OAuth 网页授权、PKCE、令牌交换与刷新、身份资料和本机令牌存储，并已把只读迁移检查接入跨端同步页与全局自动调度。主账号 `incoruptus` 已完成真实 OAuth 登录；OAuth App 的 `gist` scope 已验证能列出 secret 同步 Gist，跨端同步页也已成功只读认领唯一目标（3 本词库、545 个词条）。正式写回对账尚未完成。

本文定义实现与验收约束。只读认领通过不等于自动同步已经可用。

## 不可破坏的约束

- 新链路默认关闭，只有用户显式开启后才使用 GitHub 本机授权。
- GitHub 用户令牌只在内存中作为传输凭据使用，不写入 `SyncMeta`、主 store、同步载荷或备份。
- 旧手工 Token、旧 Gist 和旧配置保留；不删除、不清空、不重置任何学习进度。
- 发现候选不等于认领。必须同时满足：当前 GitHub 账号可见、带同步主文件、能用当前配对码成功解密、信封校验通过。
- 已有明确旧 Gist 时只验证该 Gist，不趁机改认其他候选。
- 没有旧 Gist 时，若发现多个可解密候选则停止迁移并提示歧义，不擅自选择。
- 任何鉴权、解密、分片校验、合并、写回校验失败都保留旧活动配置。
- 龙已明确授权使用主账号 `incoruptus` 推进，不创建测试账号；真实演练仍须先保留完整核心备份，未获明确授权不创建、修改或删除外部 Gist。

## 令牌提供者

同步引擎接受一个可选的 GitHub 本机访问上下文：

- `githubId`：GitHub 数字 ID，用于确认授权账号边界。
- `login`：当前登录名，仅用于状态展示。
- `accessToken`：短期用户令牌，只存在于本次同步调用。
- `expiresAt`：过期时间；已过期则停止，不尝试用旧 Token 写入。

现有手工 Token 配置继续可用。`SyncGistConfig.tokenSource` 区分 `manual` 与 `github-app`；前者仍保存原 Token，后者不在同步元数据中保存 Token。

授权适配层已实现刷新令牌流程：访问令牌临近过期时，使用本机刷新令牌向交换服务请求轮换；只有 GitHub 数字 ID 不变时才写回新令牌。刷新失败或账号变化时要求重新连接，不以静默失败或反复写入代替刷新。

## 只读迁移检查

自动 Gist 同步前执行只读检查，输出以下计划之一：

1. `reuse-current`：现有 `gistId` 在账号内可见且可解密，继续使用同一中转站。
2. `reuse-candidate`：没有现有 `gistId`，只发现一个可解密候选，复用它。
3. `create-new`：没有现有 `gistId`，也没有任何可解密候选，且已允许创建。
4. `blocked`：账号无权限、旧 Gist 不可见、配对码不匹配、内容损坏、候选歧义、授权过期或未允许创建。

检查阶段只调用列表与读取接口，不调用创建或更新接口。计划记录目标 Gist、远端修订、载荷指纹和词书/词条统计，供写回对账使用。

## 本地界面与调度接线

跨端同步页在本机存在有效 GitHub 授权时显示「使用 GitHub 登录授权」。点击后先执行只读检查，并展示继续使用、认领候选、创建或阻塞结果；确认前不写云端。没有候选时，「允许自动创建同步 Gist」默认关闭，必须由用户显式打开。

确认切换只写本机同步元数据：活动配置改为 `github-app`，清空旧 base 与 base 目标，并把切换前的手工 Token、Gist、base 和 base 目标保存为 `gistFallback`。用户可随时恢复该回退配置。GitHub 用户令牌不进入 `gistFallback` 或活动配置。

全局自动调度与手动同步共用 `loadGitHubSyncOptions`：只有活动来源为 `github-app` 时才读取本机授权，并把短期访问令牌作为单次调用参数传给引擎。授权缺失或过期时停止同步并提示重新连接，不回退到静默空 Token 写入。

## 令牌交换服务

仓库内提供 `services/github-token-exchange/worker.mjs`，同一处理器可在本地 Node 服务或边缘 Worker 运行。它只接收公开 Client ID、授权码、PKCE verifier 或刷新令牌，Client Secret 仅从服务端环境变量读取。

本地启动前设置以下环境变量，不要把真实值写入仓库。内部变量名暂时保留 `GITHUB_APP_*` 以兼容现有部署脚本，但值来自 OAuth App **WulonVocab-Auth**：

- `GITHUB_APP_CLIENT_ID`
- `GITHUB_APP_CLIENT_SECRET`
- `ALLOWED_ORIGINS`：逗号分隔，本地测试为 `http://localhost:3000,http://127.0.0.1:3000`
- `ALLOWED_REDIRECT_URIS`：逗号分隔，必须与 OAuth App 回调完全一致
- `GITHUB_REPOSITORY_ID`：可选；当前 Gist 同步不配置
- `PORT`：可选，默认 `8787`

启动命令为 `npm run token:exchange`。前端公开配置对应 `NEXT_PUBLIC_GITHUB_APP_CLIENT_ID`、`NEXT_PUBLIC_GITHUB_REDIRECT_URI`、`NEXT_PUBLIC_GITHUB_TOKEN_EXCHANGE_URL` 与可选的 `NEXT_PUBLIC_GITHUB_REPOSITORY_ID`，其中交换地址本地为 `http://localhost:8787/exchange`。授权范围固定请求 `gist offline_access`；`gist` 用于发现和读写 secret Gist，`offline_access` 用于获取刷新令牌。

服务提供 `POST /exchange`、`POST /refresh` 与 `GET /health`，带 Origin 白名单、JSON 大小限制、15 秒超时、`no-store` 和净化错误。刷新接口按 GitHub 官方流程发送 `grant_type=refresh_token`；客户端只在 `/user` 返回相同 GitHub 数字 ID 时写回轮换令牌，账号改名可接受，账号切换拒绝。

线上令牌交换部署为 Vercel Serverless Function，Vercel 项目为 `wulonvocab-auth`，生产地址为 `https://wulonvocab-auth.vercel.app`，公开路径为 `/exchange`、`/refresh` 与 `/health`。函数不连接数据库，不持久化用户令牌；Client Secret 只通过 Vercel Secret 注入。已验证健康检查、线上 Origin CORS 预检和无效请求校验。

最初创建的 GitHub App **WulonVocab** 保留不删，但诊断确认其用户令牌无法在 `GET /gists` 列表中看到 secret Gist，因此不再作为同步主链路。当前使用 OAuth App **WulonVocab-Auth**，公开 Client ID 为 `Ov23li5CsvRcX0qfecsU`，回调同时保留 `http://localhost:3000/settings/identity` 与线上 `https://incoruptus.github.io/wulonvocab/settings/identity`，启用短期访问令牌。Client Secret 只保存在仓库外 `github-oauth-credentials.json` 与服务端密钥存储中，不写入仓库、记忆、备份或日志。

GitHub Pages 由 `.github/workflows/deploy-pages.yml` 在推送到 `main` 后构建并发布，工作流内注入上述三个公开 `NEXT_PUBLIC_*` 配置与 `/wulonvocab` 前缀，因此线上产物包含可用的 GitHub 授权入口。

## 合并与游标

目标中转站变化时，不复用旧目标的 base 指纹和 `lastSyncAt`。首次对新目标采用保守合并：

- 以完整快照为输入。
- 保留本地与远端较新的实体和墓碑。
- 不把“新目标中暂时没有”解释为旧目标刚刚删除。
- 合并完成并成功推送后，才把新目标 ID 与新的 base 一起提交。

同一目标内继续使用原有三方合并，既有冲突裁决与墓碑语义不变。

## 顺序迁移，不做双写

“双跑对账”采用顺序核验，不让旧、新两个中转站同时接受写入：

1. 旧配置与本地状态保持可用，写入迁移前安全快照。
2. 使用 GitHub 用户令牌只读发现、拉取并解密目标。
3. 执行现有三方合并并落库。
4. 推送完整加密快照。
5. 立即从目标拉回，重新解密，核对载荷指纹。
6. 仅在写回校验成功后提交目标 ID、base 目标和推送指纹。
7. 旧 Gist 保留原样，作为回退资料；不自动删除。

若写回校验失败，不提交新活动配置。若复用同一 Gist，则旧配置仍指向同一份数据；若使用新候选，旧 Gist 不会被覆盖或删除。

## 回退

- 迁移前：旧配置完全未改。
- 合并后、推送前：安全快照可恢复迁移前本地状态；旧 Gist 未改。
- 推送后、校验前：不提交新活动配置；旧 Gist 仍可用于重新同步。
- 校验成功后：新配置成为活动配置；旧配置资料仍保留供人工回退。
- 自动同步连续失败沿用现有退避策略，不通过删除 Gist、清空配对码或重置学习数据“修复”。

## 主账号演练清单

龙已明确授权使用主账号 `incoruptus`，不创建测试账号。当前进度如下：

1. 已完成：两份核心备份、线上数据隔离恢复验证、唯一同步 Gist 清理与逐条对账。
2. 已完成：OAuth App 真实登录、令牌交换、身份资料水合和 StrictMode 回调回归。
3. 已完成：`gist` scope 验证，secret 同步 Gist 出现在 `GET /gists` 列表中。
4. 已完成：跨端同步页只读认领，目标为 `9252eb23244b4c4d69c365806d270bde`，远端 3 本词库、545 个词条，当前配对码解密成功。
5. 待完成：在线上真实数据 origin 确认切换，执行保守合并、推送和写回解密对账。
6. 待完成：刷新令牌轮换与过期恢复验证。
7. 待完成：第二台设备登录同一 GitHub 账号后的自动发现、解密与收敛验证。
8. 待完成：正式写回后的回滚演练与旧 Gist 保留检查。
9. 全程断言旧 Gist 未被删除或覆盖，主 store 与备份中无 GitHub 访问或刷新令牌。

## 上线门槛

localhost 与线上 origin 的 IndexedDB 完全隔离。localhost 只用于授权、发现和只读认领验收，不得在空数据环境确认切换或推送。只有 mock 传输回归、浏览器验收、线上真实数据写回对账、刷新令牌和回滚步骤全部通过，才可标记自动同步可用。
