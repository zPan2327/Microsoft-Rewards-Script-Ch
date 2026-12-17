# 面板人工输入验证码：方案设计

状态：设计稿（未实现）
分支：`feat/panel-code-input`
关联：[#1](https://github.com/zPan2327/Microsoft-Rewards-Script-Ch/issues/1)（账号 1 被微软强制邮箱验证码）
配套：[rewards-dashboard-i18n](https://github.com/zPan2327/rewards-dashboard-i18n) 同名分支的 `docs/design/panel-code-input-ui.md`

> **定位（先读这条）**：这是**备用通道**，不是主流程。脚本的本分是全自动运行：
> 配了 `totpSecret` 就自己算码，走到任何一步都不该等人。只有当微软把自动通道全部堵死
> （要邮箱/短信码，或验证器通道被风控掐断）时，才轮到面板弹窗。因此：
> ① 有密钥时永远先自动算码，被拒才退面板；② 没有浏览器在看面板时 10 秒内快速失败，
> 无人值守不会因为弹窗白等 3 分钟（想看它等满，把 `promptWaitMode` 设为 `always`）。

## 1. 要解决什么

账号在登录时被微软强制要求「邮箱/短信验证码」或「验证器代码」，而脚本读不到邮件、账号也没配 `totpSecret`。
现在的行为是：Docker 里 `canPromptForInput()` 为 false（stdin 不是 TTY），走到这一步直接失败。

目标：在面板上弹一个输入框，让本人在浏览器里填码，脚本停下来等，拿到后继续登录。

不做的事：

- 不读邮箱（IMAP/API 都不做），不接第三方短信平台；
- 不改微软登录流程本身，只在「需要一串数字」的地方加一个人工输入点；
- 不把验证码落盘、不入日志、不进 SQLite、不进通知推送。

## 2. 现状：谁在等输入

| 位置                                                           | 现在的行为                                   |
| -------------------------------------------------------------- | -------------------------------------------- |
| `src/browser/auth/methods/LoginUtils.ts` `canPromptForInput()` | 只看 `process.stdin.isTTY`，容器内恒为 false |
| `promptInput()` / `waitForInputResponse()`                     | 只服务 TTY 场景，超时后返回 null             |
| `Totp2FALogin.handle()` 无 `totpSecret` 时                     | 走 `promptInput` → 容器内直接抛错            |
| `Login.ts` 的 `OTP_CODE_ENTRY` 分支                            | 点页脚「其他方式」→ 后退 → 第 3 次快速失败   |

也就是说，接入点只有两处，且都已经集中在「等一串数字」这个动作上，改成可插拔的输入源即可。

## 3. 传输方案对比

| 方案                                 | 时延         | 改动面                                          | 安全面                                                      | 跨主机                 | 结论             |
| ------------------------------------ | ------------ | ----------------------------------------------- | ----------------------------------------------------------- | ---------------------- | ---------------- |
| **A. 子进程 IPC + 控制接口 SSE**     | ~50ms        | 中（`processManager` + 路由 + 事件流 + 登录层） | 最好：码只走内存；控制接口已有 Bearer 鉴权                  | 支持（同现有控制接口） | **推荐**         |
| B. 运行进程回环 HTTP 调控制接口      | ~100ms       | 中                                              | 需要把 `API_TOKEN` 传给子进程，等于把管理凭据暴露给运行进程 | 支持                   | 备选             |
| C. 文件队列（`data/prompts/*.json`） | 1–2s（轮询） | 小                                              | 差：验证码落盘，违背「不落盘」                              | 支持                   | 否               |
| D. 独立 WebSocket 服务               | ~30ms        | 大（新进程/新端口/新鉴权）                      | 中                                                          | 支持                   | 否，收益不抵成本 |

选 A 的理由：

1. `processManager` 已经是 `spawn(..., { stdio: [..., 'ipc'] })`，`child.send()` 现成可用，只传控制信号 `__control: 'stop'`；加一对 `__promptRequest/__promptReply` 即可，不需要新端口、不需要给子进程发凭据。
2. 控制接口已经有 `/events` SSE（`log / state / codes / reset`），面板也已经在用 `EventSource`；加一个 `prompt` 事件类型即可复用整条链路。
3. 验证码只在「运行进程内存 → 控制接口内存 → 面板 DOM」之间流动，不经过磁盘。

**集群模式要注意**：`cluster.fork()` 的 worker 与主进程之间是另一条 IPC。链路会变成三跳：

```
worker ──cluster IPC──▶ 主进程 ──child IPC──▶ 控制接口 ──SSE──▶ 面板
   ▲                        │                                  │
   └────── 回填（逆序）──────┴──────── POST /prompts/:id ───────┘
```

主进程需要维护 `promptId → worker` 的路由表；worker 退出时清理。

## 4. 协议

### 4.1 IPC 消息（控制接口 ↔ 运行进程）

```jsonc
// 运行进程 → 控制接口
{ "__promptRequest": { "id": "p_7f3a…", "kind": "totp|email", "account": "a***@qq.com",
                       "platform": "desktop|mobile", "expiresAt": 1765432100000,
                       "attempt": 1, "maxAttempts": 3 } }

// 控制接口 → 运行进程
{ "__promptReply": { "id": "p_7f3a…", "status": "submitted|cancelled|timeout",
                     "code": "123456", "enc": "aes-256-gcm", "iv": "…", "tag": "…" } }
```

约束：`code` 只在 `submitted` 时存在；控制接口发出后立刻从内存删除该 prompt。

### 4.2 控制接口 HTTP

| 方法 | 路径              | 说明                                                                                         |
| ---- | ----------------- | -------------------------------------------------------------------------------------------- |
| GET  | `/prompts`        | 当前等待中的 prompt 列表（不含验证码）                                                       |
| POST | `/prompts/:id`    | 提交验证码或取消；body `{ "action": "submit", "code": "123456" }` / `{ "action": "cancel" }` |
| GET  | `/events`（已有） | 新增 `event: prompt`，payload 同 `/prompts` 单条                                             |

状态码：`404` 已过期/不存在；`409` 已提交过或已取消；`429` 超频；`400` 格式不对（非 6 位数字）。

### 4.3 登录层接入

```ts
// LoginUtils.ts
export interface CodeInputProvider {
    readonly kind: 'stdin' | 'control-api'
    available(): boolean
    request(req: { kind: 'totp' | 'email'; account: string; timeoutMs: number }): Promise<string | null>
}
```

- `StdinProvider`：包装现有 `promptInput`，行为不变；
- `ControlApiProvider`：仅当 `process.send` 存在（被控制接口拉起）时可用；
- 选择顺序：`totpSecret` 自动生成 → `ControlApiProvider` → `StdinProvider` → 失败。

`Totp2FALogin` 与 `Login.ts` 的 `OTP_CODE_ENTRY` 分支各改一处调用点，其余逻辑（提交、错误识别、重试）不动。

## 5. 安全设计

### 5.1 威胁模型

| 威胁                 | 影响               | 缓解                                                                                                    |
| -------------------- | ------------------ | ------------------------------------------------------------------------------------------------------- |
| 局域网嗅探 HTTP 明文 | 拿到验证码 / 令牌  | 强制同宿主或私有网络；跨主机时开 TLS（见 5.2）                                                          |
| 面板账号被盗         | 可提交任意验证码   | 沿用现有 Basic Auth + `API_TOKEN`；prompt 绑定 runId/account，提交仅对该条生效                          |
| 日志/诊断泄漏验证码  | 长期泄露           | 全链路不打印 code；`error.txt`/`dump.html` 生成前对 6 位数字做遮蔽；日志行只留 `已提交验证码（长度=6）` |
| 暴力猜码             | 触发微软锁号       | 每条 prompt 最多 3 次；全局 20 次/分钟；连续失败直接失败并记 `prompt-exhausted`                         |
| 重放旧 prompt        | 无效提交           | `id` 为 16 字节随机，单次有效；提交后立即失效；TTL 180s                                                 |
| 浏览器残留           | 他人可用同一台机器 | 提交后清空输入框、`autocomplete="one-time-code"`、不使用 localStorage/sessionStorage                    |

### 5.2 传输加密

现状是「面板服务端 → 控制接口」走 HTTP + Bearer。两种部署：

1. **同机 / 同一 docker network（默认）**：流量不出宿主，风险可接受；不需要额外加密。
2. **跨主机（多服务器面板）**：必须开 TLS。控制接口用 `node:https` 加载自签证书（`API_TLS_CERT/API_TLS_KEY`），面板侧校验指纹（`CONTROL_API_FINGERPRINT`），不做全局信任。

可选的第二层（防日志/中间件看到明文码）：`PROMPT_E2E_KEY`（32 字节 base64），AES-256-GCM，AAD 绑定 `promptId|accountHash|expiresAt`。**但它不能替代 TLS** —— 令牌本身仍在头部明文传输，拿到令牌一样能提交。所以定位是「纵深防御」，不是主防线。

## 6. 状态机

```
        ┌──────────── 面板未连 / 无 IPC ────────────┐
        ▼                                          │
  [无输入源] ──失败（现有行为，保持）                 │
                                                     │
  [等待验证码] ──submit──▶ [校验中] ──页面接受──▶ [完成]
        │  │                  └──页面拒绝──▶ [重试 ≤3] ──▶ [失败]
        │  └──cancel──▶ [失败 prompt-cancelled]
        └──timeout(180s)──▶ [失败 prompt-timeout]
```

等待期间不发起任何 Playwright 动作，页面保持原状；恢复后先做一次状态识别，避免页面已经跳走还按旧状态填码。

## 7. 失败与降级

| 场景                                        | 行为                                                   |
| ------------------------------------------- | ------------------------------------------------------ |
| 面板没开 / 没连控制接口                     | 与现在一致：直接失败并写明原因，不额外等待             |
| 用户关掉对话框                              | 等价 cancel，账号快速失败，日志 `prompt-cancelled`     |
| 等待超时（默认 180s，`promptTimeout` 可配） | `prompt-timeout`，浏览器正常关闭                       |
| 填错 3 次                                   | `prompt-exhausted`，不再重试，避免锁号                 |
| 提交时 prompt 已过期                        | 404，面板提示「已超时，本轮已跳过」                    |
| 运行被停止                                  | 所有 pending prompt 立即置为 cancelled，面板关闭对话框 |

## 8. 改动清单（预估）

脚本仓库：

- `src/control-api/promptBroker.js`（新）：内存队列、TTL、限流、加密
- `src/control-api/routes/prompts.js`（新）+ `endpoints.js` 登记两条路由
- `src/control-api/eventStream.js`：增加 `prompt` 事件
- `src/control-api/processManager.js`：转发 `__promptRequest` / `__promptReply`
- `src/core/RunCoordinator.ts`：集群 worker ↔ 主进程路由
- `src/browser/auth/methods/LoginUtils.ts`：抽象 `CodeInputProvider`
- `src/browser/auth/methods/Totp2FALogin.ts`、`Login.ts`：替换两处输入调用
- `src/util/ErrorDiagnostic.ts`：6 位数字遮蔽
- 配置：`promptInput: { enabled, timeoutSeconds, maxAttempts }`（默认 `enabled: false`，需显式打开）

面板仓库：

- `public/views/promptDialog.js`（新）+ `style.css` 组件
- `public/app.js`：SSE `prompt` 事件、对话框挂载、标题闪烁提醒
- `server.js`：`/api/prompts`、`/api/prompts/:id` 代理
- 语言键：中英各 8 条

## 9. 风险登记

| 风险                        | 等级 | 说明与缓解                                                |
| --------------------------- | ---- | --------------------------------------------------------- |
| 新增「可注入凭据」的入口    | 高   | 默认关闭；仅控制接口鉴权后可提交；绑定账号与单次 id；限流 |
| 集群三跳死锁                | 中   | 每跳都有超时；worker 退出清理路由；prompt 只等一次        |
| 等待期间页面跳转/超时       | 中   | 恢复后重新识别状态；不依赖等待前的 DOM 快照               |
| 用户不在电脑旁，白等 3 分钟 | 中   | 面板声音/标题闪烁；超时上限可配；也可只对白名单账号启用   |
| 微软风控认为「异常快」      | 低   | 人工输入天然有人类延迟                                    |
| 诊断截图拍到验证码页        | 中   | 现有逻辑对登录域已省略截图；`error.txt` 再做一次数字遮蔽  |

## 10. 验收

1. 未开启 `promptInput.enabled` 时，行为与 ch.10 完全一致（回归）；
2. 开启后，TOTP 无密钥账号能在面板输码并登录成功；
3. 邮箱验证码账号能在面板输码并登录成功；
4. 超时 / 取消 / 连错 3 次，三条失败路径都有明确原因，且浏览器正常释放；
5. 日志、数据库、诊断文件里搜不到 6 位连续数字；
6. 跨主机部署开 TLS 后可正常提交，指纹不匹配时拒绝连接。

## 11. 工作量

| 阶段 | 内容                                   | 预估   |
| ---- | -------------------------------------- | ------ |
| P0   | broker + 路由 + SSE + 一个假登录页打通 | 1.5 天 |
| P1   | TOTP 无密钥路径接入                    | 1 天   |
| P2   | 邮箱验证码路径接入（含重发冷却提示）   | 0.5 天 |
| P3   | 面板对话框 + 提醒                      | 2 天   |
| P4   | 安全加固（TLS/限流/遮蔽）+ 测试与文档  | 1.5 天 |

合计约 6.5 人日，其中 P0 结束即可判断方案是否成立。

## 12. 实现状态（分支 `feat/panel-code-input`）

已在分支上落地 P0–P2，P3（面板 UI）在配套仓库同分支。

**已实现**

| 位置                                     | 内容                                                                                    |
| ---------------------------------------- | --------------------------------------------------------------------------------------- |
| `src/control-api/promptBroker.js`        | 内存队列、TTL、一次性 id、3 次尝试、20 次/分钟限流、`clearAll`                          |
| `src/control-api/routes/prompts.js`      | `GET /prompts`、`POST /prompts/:id`（submit / cancel）                                  |
| `src/control-api/eventStream.js`         | 新增 `prompt`、`prompt-cleared` 事件                                                    |
| `src/control-api/processManager.js`      | 接收 `__promptRequest`、回传 `__promptReply`；运行结束统一取消                          |
| `src/core/RunCoordinator.ts`             | 集群三跳转发（worker → 主进程 → 控制接口）                                              |
| `src/browser/auth/methods/LoginUtils.ts` | `canRequestPanelCode()` / `requestPanelCode()`，只走 `process.send`                     |
| `Totp2FALogin.ts`                        | **有 `totpSecret` 时仍自动算码**；只有没密钥才问面板，最多 3 次                         |
| `Login.ts`                               | `OTP_CODE_ENTRY`：先自动算 TOTP（若配了密钥），被拒才面板输邮箱码，再退回「换登录方式」 |

**开关与参数（环境变量，不进 config.json）**

| 变量                               | 默认                      | 说明                                                                                                   |
| ---------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------ |
| `PROMPT_INPUT_ENABLED`             | 未设置（开启）            | 设 `false` 关闭，恢复 ch.10 行为（直接失败）                                                           |
| 面板在线数                         | `?viewers=N`              | 面板每次连 `/events` 都带上「当前打开的浏览器页数」，0 才算没人在看；缺省按 1 计                       |
| `experimental.promptWaitMode`      | `panel-offline-fast-fail` | `always`：不管面板是否在线都等满 `API_PROMPT_TIMEOUT`；`panel-offline-fast-fail`：面板不在线 10 秒失败 |
| `experimental.promptInputAccounts` | `[]`                      | 允许弹窗的账号邮箱白名单；空数组 = 所有账号                                                            |
| `API_PROMPT_TIMEOUT`               | `180`                     | 秒；控制接口等待面板回填的上限，范围 15–3600                                                           |

没有 `process.send`（例如直接 `npm start`、TTY 手跑）时一律不可用，行为与之前一致。

**验证**

- `npm test` 43/43，其中 `test/prompt-broker.test.cjs`（6 例）覆盖掩码、一次性、取消/超时、限流；
  `test/prompt-relay.test.cjs`（2 例）覆盖「请求 → 面板提交 → IPC 回传」与无 broker 的降级。
- `npm run build`、`check:api`、`lint`、`format:check` 通过。
- 未做真实账号验证：需要等面板 UI 合并后在账号 1 上实测。
