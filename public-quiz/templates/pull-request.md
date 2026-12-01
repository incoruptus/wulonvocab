## 变更范围

- 新增或修改的稳定题目 ID：
- 涉及的 senseId 与选择题子型：
- 新增 revision：
- 是否为既有题目生成撤回记录：

## 内容与许可

- 四个选项、唯一答案与易混项差异已逐题检查：
- 题目与词头、词性、中英文义项快照一致：
- 署名与许可已确认：
- 未包含词库、学习记录、设备信息、API Key 或个人笔记：

## 本地验证

- [ ] `npm run quiz:release:build -- --input <bank.json> --output <dist> --base-url <https://...>`
- [ ] `npm run quiz:release:verify -- --manifest <dist/releases/<releaseId>/manifest.json>`
- [ ] `npm test`
- [ ] `npm run typecheck`
- [ ] `npm run lint`

## 审核说明

请维护者核对义项、答案、混淆项、许可与撤回记录。通过后再生成新的不可变 release，并更新 latest 指针。
