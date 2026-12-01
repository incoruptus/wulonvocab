# Passkey PRF 与零设备码同步：可行性与路线（2026-12 调研）

> **状态更新（2026-12-01）**：本文已被 `docs/DECISION-ACCOUNT-KEY-2026-12.md` 取代。账号派生同步密钥已上线并通过真实账号验收，新设备登录 GitHub 即自动认领，不再需要手工配对码。本文仅保留为未来「隐私模式」或不信任服务端时的备选设计，不代表当前实现。
>
> 目的：评估用 Passkey PRF 取代新设备手工输入配对码的可行性，给出架构、迁移、风险与分阶段计划。本文只做调研与设计，不改代码。
> 写作时现状：GitHub OAuth 登录、Vercel 令牌交换、secret Gist 自动发现、只读认领与首次写回均已真实通过。新设备仍需同一配对码解密，因为配对码是本机秘密，不随同步传播。

## 1. 问题定义

当前同步的密钥结构：

- 配对码（`VWC5-...` 形式的人可抄写串）在每台设备本机生成或录入。
- 同步载荷用配对码经 PBKDF2-SHA256 派生的密钥做 AES-GCM 加密，Gist 中只有密文。
- 访问令牌与刷新令牌只存本机，不进入同步包与备份。

因此新设备即使登录了同一 GitHub 账号，也只能发现密文 Gist，无法解密。零设备码的目标是：登录 GitHub 后，解密密钥可以安全地到达新设备，不需要手工抄写配对码。

要解决的不是身份，而是密钥分发。

## 2. Passkey PRF 能力与边界（2026-08 数据）

WebAuthn PRF 扩展在认证时由认证器对一个 salt 计算确定性的 32 字节输出，可直接作为对称密钥材料。它需要三层同时支持：认证器具备 hmac-secret、操作系统暴露该能力、浏览器正确转发。

### 2.1 平台支持

| 平台 | 浏览器 | 平台认证器 PRF | 备注 |
|---|---|---|---|
| Android | Chrome / Edge / Samsung Internet | 支持 | Google Password Manager 中的 Passkey 默认支持 PRF，覆盖面最广；Firefox 149+ 补齐 |
| Windows 11 24H2 / 25H2（2026 年 2 月更新后） | Chrome / Edge 147+ | 支持 | Windows Hello 在此版本起返回 PRF；Chrome/Edge 146 仅认证可用，创建时不可用 |
| Windows 11（更新前） | 全部 | 不支持 | Windows Hello 缺少 hmac-secret |
| Windows 10 | 全部 | 不支持 | |
| macOS 15+ | Safari 18+ / Chrome 132+ / Firefox 139 | 支持 | 经 iCloud Keychain |
| iOS 18.4+ | Safari / Chrome / Firefox | 支持 | 18.0 至 18.3 作为跨设备认证源存在数据丢失缺陷 |

### 2.2 凭据管理器差异（关键）

| 管理器 | 创建时 PRF | 读取时 PRF | 说明 |
|---|---|---|---|
| Apple Passwords | 支持 | 支持 | 社区测试成功率最高 |
| Google Password Manager | 支持 | 支持 | Android 与 Chrome 桌面互通的主要通道 |
| Windows Hello | 支持 | 支持 | 需新系统与新版浏览器，凭据绑定本机，不跨设备 |
| Microsoft Password Manager（Edge 内置） | 支持 | 不支持 | 读取 PRF 直接失败，这是 Edge 默认路径的硬伤 |
| 1Password | 支持 | 支持 | 跨平台方案中较可靠 |
| Proton Pass / Enpass / Keeper | 支持 | 支持 | 覆盖有限，需逐平台验证 |
| Bitwarden | 部分 | 部分 | 平台差异极大，iOS 与 macOS 上不可用 |
| Dashlane / NordPass | 不支持 | 不支持 | 只服务自家保险库 |
| Samsung Pass | 不支持 | 支持 | 创建阶段拿不到值，只能等下一次认证 |

其他已知限制：

- Chrome 自带的 profile 认证器完全不支持 PRF。
- 能力探测标志 `extension:prf` 只说明浏览器会转发请求，不代表凭据管理器会返回值。必须在真实认证后校验输出。
- 创建与读取是两个独立能力，有的管理器只支持其中一个。

### 2.3 对 WulonVocab 的含义

- PRF 输出只在同一枚 Passkey 凭据上稳定。凭据是否跨设备，取决于它存在哪里：
  - 存在 Google Password Manager 或 iCloud Keychain：可跨设备同步，PRF 输出一致，能做到登录即解密。
  - 存在 Windows Hello 或设备本地：每台设备是不同凭据，PRF 输出互不相同，新设备仍需单独引导。
- 因此「登录完就自动同步」成立的前提是：用户各设备使用同一个同步型凭据管理器，且该管理器支持 PRF 读取。
- 在龙的实际组合（Windows 笔记本与台式、Android 手机、日常用 Edge）上，最可能的障碍是 Edge 默认的 Microsoft Password Manager 读取 PRF 失败，以及 Windows Hello 凭据不跨设备。

## 3. 架构建议：信封密钥 + 多种解封方式

不直接把配对码换成 PRF，而是引入一层信封密钥，让配对码与 Passkey 都成为解封方式。

### 3.1 密钥结构

- 生成随机 32 字节的主密钥 `K`，同步载荷改用由 `K` 派生的密钥加密（HKDF）。
- 在 Gist 中新增 `wulonvocab-keyring.json`，只存 `K` 的封装结果，不存明文 `K`。
- 封装条目（wrappers）可并存：
  1. `passcode`：配对码经 PBKDF2 派生 KEK 封装。兼容现有用户与恢复路径。
  2. `prf`：Passkey PRF 输出经 HKDF 派生 KEK 封装，附带凭据 ID、salt、创建设备与时间。
  3. `transfer`：设备间 ECDH 一次性封装，用于没有 PRF 或凭据不同步的场景。
- 任何一条 wrapper 成功解封，都得到同一个 `K`，无需重新加密历史数据。

### 3.2 新设备流程

1. GitHub 登录授权，只读发现现有 Gist。
2. 下载 `keyring`，列出可用解封方式。
3. 优先尝试 `prf`：若浏览器能力探测通过，发起认证，拿到 PRF 输出，尝试解封。
4. PRF 不可用或解封失败时：提示输入配对码（现有路径）。
5. 两者都不可用时：发起设备间授权（见 3.3）。
6. 解封成功后，`K` 进入本机凭据库，后续同步不再需要配对码；本机可追加自己的 `prf` wrapper。

### 3.3 设备间授权（无 PRF 的兜底）

- 新设备生成临时 ECDH 密钥对，把公钥与一次性挑战写入 Gist 的 `keyring.pending`。
- 已授权设备看到新设备请求，用 `K` 与对方公钥派生共享密钥封装 `K`，写回 Gist。
- 新设备轮询取回并解封。有效期 10 分钟，一次性使用。
- 代价是新老设备需要同时在线，但没有手工抄写，也不依赖 Passkey 生态。

### 3.4 安全边界

- Gist 泄露：攻击者只有密文与封装，没有配对码或 Passkey，无法解封。
- GitHub 账号被冒用：攻击者可删除或替换 Gist，属于破坏而非解密。需要用本地备份与历史版本恢复，密钥本身不暴露。
- Passkey 丢失或设备重置：只要有 `passcode` wrapper 与配对码备份，就能恢复。配对码永不删除，作为最后恢复手段。
- PRF 输出不离开浏览器，不上传服务器；Vercel 函数不参与密钥分发。
- 每台设备可以撤销自己的 wrapper；撤销后该设备无法再解封，但不影响其他设备。

## 4. 迁移方案

1. 现有同步保持不变，先上线 `keyring` 写入：设备在已有 `K`（由配对码派生）时，生成随机 `K`，用配对码封装写入，并把同步加密切换到 `K`，重新推送一次全量。
2. 旧设备升级后自动完成第 1 步；旧客户端只认配对码密文，需要在发布说明里要求各设备升级后再同步，避免新旧格式互读。
3. 设备在支持 PRF 且用户显式开启时，追加 `prf` wrapper，并提示「以后新设备可以免配对码」。
4. 新设备按 3.2 流程优先 PRF，失败回退配对码。
5. 第二阶段再加入设备间授权。

## 5. 风险与未决问题

- 凭据管理器组合：需要实测龙的三台设备分别在 Edge、Chrome、手机浏览器上的 PRF 可用性与输出一致性。
- Edge 默认管理器：若坚持用 Edge 日常浏览，需要确认能否把 Passkey 提供方切换为 Google Password Manager 或其他支持 PRF 的管理器；否则零设备码只能靠设备间授权。
- 操作系统版本：Windows 需 24H2/25H2 且安装 2026 年 2 月更新；旧系统直接回退。
- 格式升级：`keyring` 与新的加密格式需要版本号与迁移测试，避免用户设备混用导致读不出数据。
- 恢复教育：配对码必须继续离线保存，产品文案不能让用户以为启用了 Passkey 就可以丢弃配对码。

## 6. 分阶段路线

- P0 能力探测（不写数据）：在笔记本与手机上运行 PRF 演示，记录浏览器、凭据管理器、创建与读取是否成功、两次输出是否一致。
- P1 密钥环与 PRF 封装（可选开启）：实现 `keyring`、随机 `K`、格式迁移、单设备 PRF wrapper 与解封。
- P2 新设备免码接入：只读发现后优先 PRF 解封，失败回退配对码；补充自动化测试与恢复路径测试。
- P3 设备间授权：ECDH 一次性封装，覆盖无 PRF 或凭据不同步的设备组合。
- P4 体验收口：身份页状态区分、同步向导文案、撤销设备与审计入口。

## 7. 结论

Passkey PRF 值得做，但它不是「登录即解密」的万能钥匙。它能把体验提升到零输入，前提是同一枚可跨设备的 Passkey。对当前设备组合，最稳妥的产品形态是：配对码保底，Passkey 优先，设备间授权补位。建议先做 P0 实测，再决定 P1 的投入与范围。

## 8. 附：其他跨设备做法对比

先给结论：这不是技巧不够，而是密钥分发的基本约束。要让新设备拿到解密密钥，同时不把密钥交给第三方，下面三件事最多满足两件：

- 新设备上零输入；
- 旧设备不在场；
- 密钥不经过第三方托管。

因此「登录完就自动解密」只有在把密钥存进一个会跨设备同步的密钥容器时才成立，容器的候选就是 Passkey 管理器。不依赖容器的方案，必然要求旧设备参与，或者要求手动输入一次。

| 方案 | 新设备操作 | 旧设备要求 | 第三方托管 | 适用场景 |
|---|---|---|---|---|
| 配对码（现状） | 抄写一次串 | 不需要 | 否 | 通用兜底，永远保留 |
| 恢复短语（如 12 词） | 输入一次短语 | 不需要 | 否 | 更友好的兜底，可替代难抄的配对码 |
| Passkey PRF | 无 | 不需要 | 取决于凭据管理器 | 各设备同一枚同步 Passkey 时体验最好 |
| 设备间批准（ECDH 经 Gist） | 点一次「请求授权」 | 需在线并点一次批准 | 否，Gist 只放封装 | 远程换机，两台设备不同时同框 |
| 面对面扫码直传 | 扫一次码 | 需在场 | 否 | 换新手机、两台设备都在手边 |
| 密钥文件导入导出 | 选一次文件 | 不需要 | 用户自选的网盘 | 极客与灾备 |
| 第三方托管（1Password 式） | 登录第三方 | 不需要 | 是，放弃端到端边界 | 与本地优先冲突，不采用 |

产品上的推荐组合以 `docs/DECISION-MULTIDEVICE-KEYS-2026-12.md` 为准。该决策稿把 Passkey PRF 定为 P5 增强，主路径改为信封密钥加每设备密钥对，接入走老设备批准或扫码，配对码与恢复短语保底。本文的三角约束与支持矩阵作为该决策的技术依据保留。

## 来源

- [Passkeys & WebAuthn PRF for End-to-End Encryption (Corbado, 2026-09 更新)](https://www.corbado.com/blog/passkeys-prf-webauthn)
- [WebAuthn PRF Demo（社区实测）](https://webauthn-passkeys-prf-demo.explore.corbado.com/)
- [WebAuthn Level 3 新特性概览](https://guptadeepak.com/webauthn-level-3-whats-new-in-the-passkey-standard/)
- [Microsoft: Create and save a passkey](https://support.microsoft.com/windows/save-a-passkey-in-windows-e92cd3e0-11fa-4630-a5ea-3ccc0396b3d9)
- [Microsoft: Troubleshoot signing in with a passkey](https://support.office.com/en-us/accounts-billing/security/troubleshoot-signing-in-with-a-passkey)
- [GOV.UK: Using a passkey to sign in](https://www.gov.uk/guidance/using-a-passkey-to-sign-in-to-govuk-one-login)
