# 配置 WulonVocab 公共选择题题库

这份指南把一个公开 Gist 配置成 WulonVocab 的匿名只读题库。应用不要求 GitHub Token，也不会把词库、学习记录或 API Key 上传到题库。

## 1. 先在应用里生成公共文件

1. 打开顶栏「题库」或 `/settings/quiz?panel=libraries`，新建一个个人题库；也可以先打开示例十词词库，在「题库」Tab 新建并关联。
2. 点击「导入示例题」。示例词会得到 40 道个人题，每个词覆盖四个选择题子型。
3. 按需要增删或编辑个人题。保存时会检查四个选项、唯一答案、易混项差异说明，以及题目与词条义项是否一致。
4. 在「公共题署名」填写匿名或你的名字，选择 CC0-1.0 或 CC-BY-4.0。
5. 点击「生成公共投稿文件」，下载 `wulonvocab-public-bank.json`。已停止后续同步的题目不会写入，生成文件本身不会把题目标记为已发布。

导出的 v2 文件包含题目、稳定 `senseId`、revision、releaseId、审核状态、时间、署名与义项快照，不包含 SRS、复习日志、词库字段、设备 ID 或凭据。应用仍兼容已部署的 v1 文件。发布前可以用文本编辑器打开文件，确认没有学习数据或凭据。

## 2. 创建公开 Gist

1. 登录 GitHub，打开 <https://gist.github.com/>。
2. 在 Description 中填写例如 `WulonVocab public question bank`。
3. 文件名必须填写为 `wulonvocab-public-bank.json`，注意不是 `.txt`。
4. 用文本编辑器打开刚下载的文件，全选并粘贴到 Gist 编辑框。
5. 选择 **Create public gist**。不要选择 Secret， Secret Gist 不适合作为公共匿名分发地址。
6. 创建后打开该 Gist，点击文件旁的 **Raw**。
7. 复制浏览器地址栏中的 Raw 地址。它应当以 `https://gist.githubusercontent.com/` 开头，打开后直接显示 JSON。应用会自动把带固定 revision 的 Raw 地址规范为最新文件地址，避免个别 revision 链接返回 404。

不要把 `gist.github.com/<user>/<id>` 的网页地址填进应用。应用需要的是 Raw 文件地址。如果 Raw 按钮给出的地址带有额外参数，先去掉参数再测试能否直接得到 JSON。

## 3. 在应用中启用

应用已把本节官方 Gist 作为内置默认公共题库，不需要普通用户手工粘贴地址。

1. 打开任意词库工作区的「题库」。
2. 新安装和没有自定义地址的老用户默认显示「官方公共题库」。点击「刷新官方题库」可立即检查更新。
3. 如果要使用另一个公共 Gist，在「自定义公共题库」粘贴 Raw 地址，点击「保存并启用」。已有自定义地址不会被官方默认静默覆盖。
4. 随时可以点击「一键启用官方题库」切回官方；自定义地址会保留。点击「停用公共题库」则明确关闭公共层。
5. 选择题库分层：
   - **公共题库**：只读取公共层。
   - **个人题库**：只读取当前词库引用的个人题库。
   - **两层（个人优先）**：先命中个人题；没有时再读取公共题。新词库默认这一档；没有关联个人题库时，效果与只读公共层相同。
6. 到「复习参数」把学习模式设为「选择题」或「混搭」，并启用需要的子型。新词库默认启用四个子型；旧词库若关闭了「看词选英文释义」，可点击「启用四子型」。
7. 开始一轮复习。命中公共题时，反馈区会显示公共题来源；没有命中时会按顺序使用内置编辑题、本机已有 AI 题与词条字段。正常学习不会实时请求 AI。新词首学验证固定为看词选中文释义，想验证公共 `word2def` 请对已学词复习或使用「自由练习这批」。

### 3.1 查看覆盖缺口与补题

1. 打开 `/settings/quiz`，默认进入「覆盖缺口」，选择要检查的词库。
2. 页面按词、词性、稳定义项与选择题子型分别显示公共已覆盖、义项待确认、公共缺失、暂不可用或已停用。
3. 个人题只检查当前词库引用的 `QuizLibrary`；AI 候选只检查本机未忽略且重新校验通过的题。
4. 只有公共确实缺失、个人没有且候选没有时才显示「可补题」。点击「批量补题」会进入 AI Tab，并预选缺词与实际缺失子型。
5. 公共源停用、读取失败或分片不完整时不会把这些词判成缺题。先恢复公共源并刷新，再决定是否补题。
6. 词库工作区的「题库」Tab 提供轻量覆盖摘要；编辑个人题、候选和批量生成统一在设置题库工作区进行。

## 4. 更新题库

1. 在统一题库工作区修改个人题，再重新生成公共文件。
2. 打开原 Gist，不要另建一个，替换 `wulonvocab-public-bank.json` 的内容并保存。
3. Raw 地址保持不变，所有用户继续读取同一个地址。
4. 应用会缓存公共清单或分片 24 小时。缓存过期后仍先复用旧题，同时在学习会话开始时用 ETag 后台检查更新；304 表示内容未变，200 表示已替换缓存。
5. 点击「刷新官方题库」或自定义源的「刷新题库」可立即检查，不必等待缓存过期。也可以到备份与恢复页清理可重建缓存。

### 4.1 本地版本化发布

应用导出的 v2 单文件可以直接作为小题库分发。公共题目增多后，用本地发布器生成不可变分片，避免每次修改都覆盖旧版本。

1. 先通过 `npm run quiz:release:schema` 生成或核对 `public-quiz/schema/v2.schema.json`。
2. 将已审核的 v2 单文件保存为 `bank.json`，执行：

   ```bash
   npm run quiz:release:build -- --input bank.json --output dist --base-url https://example.com/public-quiz
   ```

3. 发布器默认按 64 个哈希槽分片，只为非空分片生成文件。每个词在 `index` 中指向唯一文件，manifest 记录所有文件的 SHA-256、releaseId、撤回记录和实际计数。
4. 同一 releaseId 已存在时拒绝覆盖。需要发布新版本时，修改题目 revision 或使用新的 `--release-id`，可用 `--previous-release-id` 指向上一个版本。
5. 如有撤回记录，单独保存为 JSON 数组并通过 `--withdrawals withdrawals.json` 传入。撤回对应版本及更旧版本，更高 revision 的已审核修订可以重新进入公共池。
6. 构建完成后执行：

   ```bash
   npm run quiz:release:verify -- --manifest dist/releases/<releaseId>/manifest.json
   ```

7. `dist/latest.json` 是可回滚指针，记录当前 releaseId、manifest 地址和 manifest 的 SHA-256。回滚时先校验旧版本，再更新指针：

   ```bash
   npm run quiz:release:rollback -- --manifest dist/releases/<oldReleaseId>/manifest.json --base-url https://example.com/public-quiz
   ```

8. 发布器会拒绝学习字段、错误 `senseId`、缺失义项快照、无许可署名、重复题目 ID、同 revision 冲突和损坏分片。应用仍会在读取时再次执行本地准入校验。

`base-url` 只是生成地址，不会访问或发布任何外部服务。实际托管地址、公共仓库和 GitHub Actions 镜像流程仍需另行确认。`public-quiz/templates/` 与 `public-quiz/CODEOWNERS` 是未来公共仓库的纠错、撤回、PR 与审核模板，目前未激活。

## 5. 排查读取失败

- 地址必须是 HTTPS，且直接返回 JSON。返回 GitHub 登录页、HTML 页面或 404 都无法读取。
- 单文件格式的顶层应包含 `format: "wulonvocab-public-quiz-bank"`、`schemaVersion` 与 `questions` 数组。v1 继续兼容；v2 新导出还包含 `releaseId`、`withdrawals`，每题包含稳定 ID、`senseId`、revision、审核状态与署名。
- v2 分片清单必须包含 `files`、词到文件 ID 的 `index`、releaseId 与每个文件的 SHA-256。应用只读取当前词涉及的分片；任一必需文件校验失败时，覆盖结果标为暂不可用，不当成空题库。
- 每题必须通过本地准入校验。公共文件生成器会把个人题标记为 `approved`，但应用仍会重新检查选项、答案与义项匹配。
- 一个网络地址短暂失败后，不同选择题子型会共享 30 秒冷却，避免连续等待多个超时。公共读取在后台最多等待 30 秒，失败不会清空当前学习卡片。
- 缓存损坏或新文件格式不合格时保留旧缓存，不把损坏更新直接用于学习。
- 只想验证读取，不必开启 AI。公共题库与个人题库都不需要 API Key。

## 6. 后续公共维护

当前 Gist 是匿名只读分发层。应用已支持 v2 的稳定义项、revision、撤回、不可变文件与 SHA-256 清单，但当前官方 Gist 仍是 v1 单文件，尚未改为分片发布。题目源文件、Issues、Pull Requests、CODEOWNERS、审核记录与纠错流程计划放在单独的公共 GitHub 仓库；应用内直接上传仍需要后续 GitHub App 授权与审核流程。消费端协同可视化题库编辑器属于长期方向，本指南不依赖它。

Gist 的 public / secret 不等于个人题的发布开关。公开 Gist 不能改回 secret，已公开副本也不能靠停止后续同步删除。个人题的「仅自己 / 已发布 / 停止后续同步」已逐题记录并随加密同步与备份传播；本机内容版本与公共版本分离，举报纠错记录也随题保存。公共撤回通过带 revision 的 withdrawals 传播，GitHub 身份上传与公开状态回传仍待后续实施。

### 6.1 GitHub 身份适配层的当前边界

应用已在 `/settings/identity` 实现身份资料、显示名编辑、断开连接、随机 state、S256 PKCE 与授权回调校验。GitHub 数字 ID 和登录名只能来自验证后令牌读取的 `/user` 资料；显示名可自定义，头像使用 GitHub 来源地址。显示名、GitHub ID、登录名、头像来源与连接时间进入同步和备份，访问令牌和刷新令牌只保存在独立本机 IndexedDB。

当前没有注册 GitHub App，没有部署令牌交换服务，也没有创建公共维护仓库。未配置 Client ID、回调地址与交换服务时，连接按钮保持禁用；自动化验收使用注入的模拟传输，不代表真实 GitHub OAuth 已联通。管理员权限仍只能由外部公共仓库的 CODEOWNERS、分支保护和审核规则落实，应用内显示名或本地身份资料都不是管理员凭据。
