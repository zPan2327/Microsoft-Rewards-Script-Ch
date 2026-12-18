# Changelog

本项目遵循「上游版本 + 中文本地化序号」的版本号规则，例如 `5.0.0-ch.1` 表示基于上游 `5.0.0` 的第一个中文版。

配套仪表盘：**[zPan2327/rewards-dashboard-i18n](https://github.com/zPan2327/rewards-dashboard-i18n)** —
任务级日志的中文化在仪表盘展示层完成（本仓库保持日志原文，以免破坏解析）。

## [5.0.0-ch.13] - 2026-12-18

主题：**修复 error 诊断包在普通页面不再保存 DOM 与截图的问题（Issue #4 后续）**。

### 修复

- `unknown-login-page` 仅在真正的微软登录域（`live.com` / `microsoftonline.com` / `account.microsoft.com`）
  省略页面内容与截图；页面停在 `cn.bing.com`、`rewards.bing.com` 等普通页面时，仍生成脱敏后的
  `dump.html` 与打码 `screenshot.png`，便于排查脚本卡在哪个页面。
- `ErrorDiagnostic.ts` 通过 Prettier 格式检查，CI 全绿。

配套面板：`rewards-dashboard-i18n v2.4.0-i18n.2`。

## [5.0.0-ch.12] - 2026-12-17

主题：**推送通知文案跟随面板语言中英切换，并修复 CI 遗留检查**。

配套面板请同步升级到
[rewards-dashboard-i18n `v2.2.0-i18n.14`](https://github.com/zPan2327/rewards-dashboard-i18n/releases)，
两侧同时升级后推送语言才会跟随面板右上角语言。

### 新增

- 推送通知中英双语：控制接口事件流识别面板上报的 `?locale=`，变化时经环境变量与 IPC 实时同步给
  脚本进程及集群 worker；中文界面调用与面板一致的日志词典（`scripts/lib/i18n/`）生成中文推送标题与正文，
  英文界面保持英文原文。
- 中文摘要（`*-摘要`）仅中文界面推送，英文界面跳过，与面板展示逻辑一致。
- 新增 `test/push-i18n.test.cjs`、`test/event-stream-locale.test.cjs` 覆盖语言切换与摘要筛选。

### 修复（CI）

- `config.example.json` 补齐 `experimental.promptInputAccounts`、`experimental.promptWaitMode`、
  `webhook.notifyHumanPrompt`，`Config schema check` 不再告警。
- 格式化 4 个遗留文件（`docs/design/panel-code-input.md`、`src/config/Validator.ts`、
  `src/control-api/interventionNotice.js`、`test/intervention-notice.test.cjs`），`format:check` 通过。

## [5.0.0-ch.11] - 2026-12-17

主题：**正式版：面板人工输入验证码转正，并修复中国网络下 API 搜索被误判离开 Bing 会话（Issue #4）**。

本版把 `ch.10-beta.1 ~ beta.12` 整条预发布线转正为稳定版。配套面板请升级到
[rewards-dashboard-i18n `v2.2.0-i18n.13`](https://github.com/zPan2327/rewards-dashboard-i18n/releases)，
两侧需同时升级。

### 新增（beta 线转正）

- 面板人工输入验证码（TOTP / 邮箱）：卡码时可在面板弹窗填码，支持等待模式与账号白名单；
  需要人工处理时可向 Server酱 / ntfy / Telegram / PushPlus / Discord 推送通知，并按渠道能力区分 Markdown 与纯文本。
- 通知文案与界面语言联动：面板经事件流上报当前语言，英文界面推英文文案；面板离线时保留上次语言。
- 浏览器在线数由面板连接数统计，无人在线时快速失败，不再长时间空等。

### 修复

- `BingClient` 不再要求搜索响应必须来自 `www.bing.com`。中国网络下 `www.bing.com/search`
  会 302 到 `cn.bing.com/search`，现在仍按 Bing host 接受；`login.live.com` 等非 Bing 跳转继续拒绝。
- `BingSearchApi` 的 `reportActivity` 改为使用搜索响应最终所在的 Bing host。
  避免上报 POST 再从 `www.bing.com` 跳到 `cn.bing.com` 时被降级成 GET，导致请求体丢失、搜索不上分。
- 新增 `test/bing-cn-redirect.test.cjs`：锁定 `www -> cn` 接受、非 Bing 域拒绝、上报留在 `cn.bing.com`。

## [5.0.0-ch.10-beta.12] - 2026-12-14

主题：**修正通知语言回退逻辑**。

### 修复

- beta.11 里调试接口固定给 prompt 塞了默认 `zh-CN`，把事件流上报的语言盖掉，
  导致切到英文后面板语言不生效。现在未显式指定语言时留空，正确回退到事件流缓存。

## [5.0.0-ch.10-beta.11] - 2026-12-14

主题：**人工干预通知支持中英双语，并按渠道能力区分 Markdown 与纯文本**。

### 新增

- 通知文案跟随仪表盘右上角语言：面板经事件流上报当前语言，控制接口缓存并在弹窗时选用。
  面板离线时保留上次语言，不会突然跳回默认中文。
- 英文界面下推送英文文案（账号、原因、操作、超时各行对应翻译）。

### 修复

- Markdown 只发给能渲染的渠道（Server酱 / PushPlus / Discord）；ntfy 与 Telegram 改发纯文本，
  不再出现裸露的 `**加粗**` 标记。PushPlus 模板设为非 markdown 时也走纯文本。

## [5.0.0-ch.10-beta.10] - 2026-12-14

主题：**修正推送文案的超时判断依据**。

### 修复

- beta.9 按「当时面板有没有人看」算出的实际等待时长写文案，面板开着时快速失败模式也会写 180 秒，跟配置选项对不上。
- 现在直接按 `experimental.promptWaitMode` 区分：快速失败写 10 秒并注明无人值守场景，始终等满写实际超时（默认 180 秒）。

### 验证

- `npm test` 51/51：快速失败模式即使传入 180 秒也仍写 10 秒。

## [5.0.0-ch.10-beta.9] - 2026-12-14

主题：**推送文案按等待模式区分**。

### 改动

- 人工干预通知改成 Markdown 分段格式：**需要手动完成一次验证码验证**、账号、验证原因、操作方式、超时处理。账号依然打码，验证码不落盘、不进日志。
- 「超时处理」按实际等待时长生成：面板离线快速失败写 10 秒（附「例如面板无人值守」），等满模式写实际秒数（默认 180 秒）。时长由 broker 按 `waitMode` 与面板在线数算出，不再写死。
- 邮箱/短信码和 TOTP 分别给对应的原因与填码提示；设了 `DASHBOARD_URL` 时操作方式里带上地址。
- 调试接口 `POST /prompts/simulate` 接受 `waitMode` 参数，便于本机验证两种文案（默认仍是快速失败）。

### 验证

- `npm test` 51/51（新增两种超时文案断言，broker 对外暴露等待时长）。

## [5.0.0-ch.10-beta.8] - 2026-12-14

主题：**需要人工处理时主动推送**。卡在验证码页不只在面板上弹窗，还会往已配置的通知渠道（Server酱 / ntfy / Telegram / PushPlus / Discord）推一条，面板没开着也能知道。

### 新增

- **人工干预通知**（`src/control-api/interventionNotice.js`）
  控制接口收到 `prompt` 请求时，直接调 `sendNotifications` 推一条：账号（已打码）、平台、原因（邮箱/短信码 或 验证器代码），并提示打开面板。
  这条不经过 `webhookLogFilter`，不会被日志白名单挡掉；也不依赖面板在线。
- **`webhook.notifyHumanPrompt`**（默认 `true`，配置页 → WEBHOOK 分组）
  关掉后只弹面板、不推送。环境变量 `CONFIG_WEBHOOK_NOTIFY_HUMAN_PROMPT`。
- 可选 `DASHBOARD_URL` 环境变量：推送里带上面板地址，省得自己找。

### 验证

- `npm test` 51/51（新增通知文案、开关关闭两条用例）
- 本机实测：容器内把 ntfy 指向宿主机一个假接收端，触发一次 `email` 等待，收到推送（账号、原因、面板提示齐全）；关掉开关后再触发，不再收到。

## [5.0.0-ch.10-beta.7] - 2026-12-13

主题：**验证码人工兜底（TOTP / 邮箱）**。定位是备用通道：配了 `totpSecret` 的账号照常自动算码，
只有微软把自动通道堵死（验证器码被拒、只给邮箱/短信码）时才弹窗，由人在面板里填一次。

配套仪表盘 `v2.2.0-i18n.12-beta.7`，两边必须同时升级，旧面板没有弹窗、旧脚本也不会发请求。

### 新增

- **验证码请求中转**（`src/control-api/promptBroker.js`、`routes/prompts.js`）
  运行进程通过 IPC 发 `__promptRequest`，控制接口排队并推 SSE `prompt`；面板 POST `/prompts/:id`
  回填后按原路返回。集群模式下走 worker → 主进程 → 控制接口 三跳转发。
  验证码只在内存里停留一次：提交即出队，不落盘、不进日志、不进 SQLite；面板上账号打码显示。
- **登录侧接入**（`LoginUtils.ts`、`Totp2FALogin.ts`、`Login.ts`、`GetACodeLogin.ts`）
  TOTP 没配密钥时问面板；OTP 页与「选择登录方式 → 邮件验证码」两条路径也接了面板。
  有 `totpSecret` 时仍然先自动算码，被拒后才发现「它要的是邮箱码」，再退面板。
- **两个实验性开关**（配置页 → 实验性功能）
  `experimental.promptWaitMode`：`always` 不管有没有人在看都等满超时；
  `panel-offline-fast-fail`（默认）没有浏览器看面板时 10 秒失败。
  `experimental.promptInputAccounts`：按邮箱白名单，只有名单内账号允许弹窗，空数组表示全部允许。
  同样支持 `CONFIG_EXPERIMENTAL_PROMPT_WAIT_MODE` / `CONFIG_EXPERIMENTAL_PROMPT_INPUT_ACCOUNTS`。

### 修复

- 校验器 `strictObject` 未收录上述两个键，写配置会被当未知键丢掉。
- 在线判定原来只看「有没有 SSE 连接」；面板容器一直连着，快速失败永不触发。
  现在面板每次连 `/events` 带 `?viewers=N`（打开的浏览器页数），0 才算没人在看。
- 直连 `/events` 不带 `viewers` 时按 1 计，避免脚本 / curl 被误判为无人。

### 验证

- `npm test` 49/49：新增 broker 的等待模式、一次性、限流用例，白名单与等待模式判断，IPC 回传链路。
- 本机 Docker 双容器实测：面板停掉时 10.0 秒判超时；面板开着且有页面时等满设定值。
- 未做真实账号登录实测；`always` 模式的线上表现也未实测（调试接口不传等待模式）。

### 升级

```yaml
services:
    microsoft-rewards-script-v5:
        image: ghcr.io/zpan2327/microsoft-rewards-script-v5:5.0.0-ch.10-beta.7
    rewards-dashboard:
        image: ghcr.io/zpan2327/rewards-dashboard-i18n:v2.2.0-i18n.12-beta.7
```

`docker compose pull && docker compose up -d`，数据卷不动。不需要这套兜底时可用
`PROMPT_INPUT_ENABLED=false` 整体关掉，行为回到 ch.10。

## [5.0.0-ch.10] - 2026-12-10

主题：**验证器（TOTP）代码页提交链路修复 + 日志中文化**。
解决 ch.9 后仍存在的「判定对了 `2FA_TOTP`，但代码填进去、页面没反应」这一最后一段。
配套仪表盘 `v2.2.0-i18n.12`（登录状态枚举与实机日志残留英文补齐）。

### 修复

- **验证器代码输入框覆盖四种页面形态**（`src/browser/auth/methods/Totp2FALogin.ts`）
  原选择器只认旧版 `form[name="OneTimeCodeViewForm"]` 与 `#floatingLabelInput5`；
  新版 Fluent 页面用的是 `[data-testid="codeEntry"] input` 与 `[data-testid="codeInputWrapper"] input`，
  于是页面上明明有输入框，脚本却判「找不到」，TOTP 账号在 ch.9 之后仍会在这里失败。
  现在四种形态一起匹配，且只认可见元素；填入前先 `ghostClick`，避免 Fluent 覆盖层吞掉输入。
- **提交方式改为「回车优先、按钮兜底」**（同上）
  原实现只点 `button[type="submit"]`，但新版页面的「下一步」是
  `button[data-testid="primaryButton"][type="button"]`，永远点不到，随后 `networkidle` 静默超时，
  日志只留一句失败。现在先按 `Enter` 并监听输入框响应（`waitForInputResponse`），
  无响应再依次尝试 `button[type=submit]` / `input[type=submit]` / `button[data-testid="primaryButton"]` / `#idSIButton9`；
  两者都无响应时明确抛 `无法提交验证器代码（页面没有响应）`，不再报「验证失败」误导排查方向。
- **日志中文化**（同上）
  TOTP 全流程的 debug/warn/error 文案改为中文（开始验证 / 已填码 / 回车未触发提交 / 代码被拒 / 校验通过 等），
  交互式提示也改中文；`开始验证器代码验证 | subtitle=…` 会打印页面副标题，便于区分
  「验证器码页」与「邮箱码页」——这两者 DOM 相同，只有副标题不同。

### 验证

- `npm test` 35/35（`test/login-selectors.test.cjs` 增加 3 条：输入框多形态、提交按钮兜底、回车提交）
- `npm run verify:totp-submit` 3 个用例（回车提交 / 仅按钮 / 页面拒绝）全部通过
- `npm run verify:login-dom` 6 个复刻页面通过（验证器码页仍判 `2FA_TOTP`，无回归）
- **未做实机验证**：TOTP 提交行为需真实账号复测（避免触发风控），由 issue 反馈者复测确认

## [5.0.0-ch.9] - 2026-12-10

主题：**同步上游两个修复 + 签到误跳过 + 国区 dapi 回退 + 一批登录/抓取容错**。
本版不含新配置项，升级后行为变化集中在「本来该做却没做」的路径上。

### 修复

- **仪表盘拉取整轮重试**（同步上游 #652，`src/rewards/shared/data/AccountData.ts`）
  单次 `getuserinfo` 卡住会吃掉整段 dashboard 预算，剩余回退通道被跳过，整轮 earn 直接中止。
  现在整轮最多 3 次、每次都有独立预算；cookie 同步限时 `min(5s, 剩余预算)`，超时先用缓存 cookie 继续；
  `error` 级「数据不可用」只在最后一轮输出，避免瞬时抖动触发告警。
- **Edge 浏览激活状态加浏览器身份回退**（同步上游 #653，`src/rewards/shared/edge/EdgeBrowsing.ts`）
  桌面 App 身份请求 `/earn` 时页面不给 Edge 连续浏览卡片，激活发现恒为 `activation-data-unavailable`；
  现补一次普通浏览器身份读取，确认激活时同样回退。
- **Bing App 连续签到不再被 `last_updated` 误跳过**（上游 #635 / 灵感仓库 v4.3.4）
  `last_updated` 是服务端刷新时间，几乎恒等于「今天」，原逻辑因此每天把签到判成「已签到」，
  `bingapp` 连胜长期停在 `0/7`。现在只在 `attributes.complete === 'true'` 时跳过；
  解析提交响应里的 `activity.p` / `activity.type` / `isDuplicate`，按 `p>0` → 余额差 → `isDuplicate` 的顺序确认，
  「今日可赚」里同样的 `last_updated` 折算也一并去掉。
- **Windows 关闭浏览器不再挂住整轮**（上游 #650，`src/browser/BrowserManager.ts`）
  `browser.close()` 偶发不返回，导致下一个账号永远不启动；现在 10s 超时后记录告警并继续。
- **ServerChan 推送域名修正**（灵感仓库 PR #76，`src/logging/ServerChan.ts`）
  `sctapi.ft07.com` 不是有效地址（Turbo 是 `sctapi.ftqq.com`，Server酱³ 才是 `{uid}.push.ft07.com/send/...`），
  原配置表现为「保存成功、没有报错、收不到消息」。
- **bootstrap 不再硬依赖 `section#dailyset`**（灵感仓库 PR #81，`src/rewards/shared/http/ServerActions.ts`）
  前端改版去掉该 section 时，原断言会把已经解析出 offers 的整轮流程直接中止。现在「有 dailyset 或解析出 offers」
  都算渲染成功；抓取改为 45s × 3 次并要求 RSC 负载（`__next_f` / `<section`），`/earn` 首次导航超时 30s → 60s。
- **搜索入口导航容错**（灵感仓库 PR #85，`src/rewards/browser/search/BingSearchPage.ts`）
  入口 `goto` 一次 `ERR_CONNECTION_RESET` 会让当天整段搜索归零；现在入口/重载做 3 次退避（5s / 15s），
  第 3 次仍失败才上抛原错误。
- **空 `role=alert` 容器不再判致命**（灵感仓库 v4.3.2.4，`src/browser/auth/Login.ts`）
  占位用的空 alert 会让账号以一个「原因为空」的错误失败；现在空文本只记 debug 并继续等待。
- **验证器代码页按副标题判 `2FA_TOTP`**（Issue #1 续，`src/browser/auth/LoginStateDetector.ts` / `Login.ts`）
  新版验证器页与邮箱码页 DOM 相同（`codeEntry` + `input[name="otc"]`），原先被判成 `OTP_CODE_ENTRY`，
  而 OTP 分支从不填 TOTP，结果 20 多秒后快速失败。现在副标题含 `Authenticator` / `验证器` 等关键字即判 `2FA_TOTP`；
  若副标题没命中但页面有 `otc` 且账号配了 `totpSecret`，OTP 分支也会先填 TOTP。
- **`reportActivity` 缺失时回退 App dapi 上报**（灵感仓库 PR #58 / issue #79，`src/rewards/api/actions/ApiUrlReward.ts`）
  国区前端改版后 bundle 可能没有 `reportActivity`，原逻辑直接跳过整个每日任务。现在回退到
  `dapi/me/activities`（`type: 101` + `attributes.offerid` + `channel: SAAndroid`），用登录阶段取得的 App token；
  成功以响应里的 `activity.p` 为准，`isDuplicate` 记为已做过，未确认时再走原有的 offer 校验。

### 验证

- `npm test` 32/32（新增 `test/checkin.test.cjs` 与验证器判定断言）
- `npm run verify:login-dom` 6 个复刻页面：邮箱码页 → `OTP_CODE_ENTRY`，验证器码页 → `2FA_TOTP`
- 国区账号 dapi 实测（2026-12-10 00:20，NAS 容器内隔离副本，账号 `7265***@qq.com` / geo=CN）：
  在 action id 缺失的分支上连续上报 3 个 Daily Set 子项，均返回
  `status=200 | activityP=10 | activityType=101 | isDuplicate=false`，
  余额 `10995 → 11005 → 11015 → 11025`（+30），随后快照确认 `offer-complete`。
- 同一次运行里签到提交为 `type=103 | channel=SAIOS | activityP=0 | isDuplicate=false`，
  回读未完成 → 记 `offer-progress-unchanged`（当日重跑的正常表现，不再被 `last_updated` 误跳过）。

## [5.0.0-ch.8] - 2026-12-08

主题：**登录流程健壮性补齐** —— 备用邮箱页识别不再依赖单一容器、提交后等待视图真正切换、
验证码页快速失败；并修复继承自上游的 TOTP 输入框 500ms 等待问题。

> 说明：ch.8 的改动针对 [Issue #1](https://github.com/zPan2327/Microsoft-Rewards-Script-Ch/issues/1)
> 中「脚本把账号邮箱填进备用邮箱框」这一**代码缺陷**。该 issue 中两个账号最终卡住的
> 「微软强制邮箱验证码」属于账号侧风控，脚本无读信能力，不在本版修复范围（见文末）。

### 修复

- **备用邮箱 / 验证页识别改用双特征**（`src/browser/auth/LoginStateDetector.ts`）
  原实现只认 `[data-testid="proof-confirmation"]` 容器，但新版 Fluent 视图并不带这个容器，
  于是验证页被判成 `EMAIL_INPUT`。现改为两个独立信号取并集：
  ① 存在可见的邮箱输入框且不是账号框（`input#proof-confirmation-email-input` / 非 `#usernameEntry` 的
  `input[type="email"]`）；② 副标题出现掩码提示（`以"39"开头` / `starts with` / `****@qq.com`）。
  同时用「页面存在验证码输入框」门控副标题信号，避免把「已向 xxx 发送代码」的 OTP 页误判成验证页。
  优先级上把 `RECOVERY_EMAIL_INPUT` 提到 `EMAIL_VERIFICATION_INPUT` 与 `EMAIL_INPUT` 之前，
  保证后台 / Docker 环境能用配置的 `recoveryEmail` 自动填写，而不落到需要交互 stdin 的验证码分支。
- **账号邮箱框只按 `#usernameEntry` 填充**（`src/browser/auth/methods/EmailLogin.ts`）
  邮箱分支由 `:is(input#usernameEntry, input[type="email"]):visible` 收窄为 `input#usernameEntry:visible`。
  这是 Issue #1 里「主邮箱被填进备用邮箱框」的直接原因：验证页可能复用同一个 `id`，
  但绝不会让两个 `#usernameEntry` 同时可见。
- **登录循环增加安全阀与自愈**（`src/browser/auth/Login.ts`）
  ① `EMAIL_INPUT` 分支先确认页面确实存在 `#usernameEntry`，不存在则不填主邮箱、转走备用邮箱流程；
  ② 提交邮箱后等待视图真正离开 `EMAIL_INPUT`（新版登录页是 SPA，切视图不改 URL，原先的 URL 比较过渡判断失效）；
  ③ `ERROR_ALERT` 遇到「备选电子邮件不匹配」时用 `recoveryEmail` 自愈重填一次，而非直接判账号失败；
  ④ 新增 `stateVisits` 记录各状态出现次数，`OTP_CODE_ENTRY` 第 3 次出现即快速失败并给出明确原因，
  不再从 OTP 页退回邮箱页反复空转到 `maxIterations = 25` 才报 `Login timeout`（Issue #1 账号 2 的表现）。
- **备用邮箱填写目标按优先级解析**（`src/browser/auth/methods/RecoveryEmailLogin.ts`）
  改为三级解析：专用 id → 非账号 email 框 → 任意可见 email 框。过渡期旧视图残留在 DOM 中时，
  直接用 `input[type="email"]` 兜底会把备用邮箱填进登录账号框，按优先级可避开。
- **TOTP 输入框等待 500ms → 10s**（`src/browser/auth/methods/Totp2FALogin.ts`）
  该行与上游 `v5` 完全一致（`waitForSelector(..., { timeout: 500 })`）。动画期间输入框尚未可见时，
  验证码会填进隐藏的 `otc` 域，导致所有配置了 `totpSecret` 的账号随机失败。上游同款问题见
  [TheNetsky/Microsoft-Rewards-Script#651](https://github.com/TheNetsky/Microsoft-Rewards-Script/issues/651)。

### 验证

- `npm run build` / `check:api` / `lint` / `format:check` 通过；`npm test` 27/27
- `test/login-selectors.test.cjs` 更新 2 条、新增 6 条回归断言（验证页双特征识别、账号框收窄、
  安全阀、视图切换等待、OTP 快速失败、TOTP 等待时长）
- 复刻 DOM 行为对比（`npm run verify:login-dom`，脚本 `test/dom/verify-login-dom.cjs`）：
  用真实 Chromium 把上游检测器与本版检测器跑在同一页面上，
  覆盖「验证页复用 `#usernameEntry`」「验证页专用 id + 旧视图残留」「账号页」「密码页」「OTP 页」五种形态。
  前两种形态下上游判 `EMAIL_INPUT` 并把账号邮箱填入验证框，本版判 `RECOVERY_EMAIL_INPUT` 并填入备用邮箱；
  账号页与密码页判定不变（无回归）。
- **未做实机验证**：本版未使用真实账号跑完整登录（会触发微软风控 / 锁号风险）。

### 已知未解决

- **账号侧强制邮箱验证码**：登录落到 `OTP_CODE_ENTRY` 时脚本无法读取邮件，Docker / 后台环境下
  `canPromptForInput()` 为 false，会直接失败。本版只保证**不再空转 25 轮**，并以明确日志说明失败原因。
  **不计划加入邮件读码能力**——这类账号请改用身份验证器：配置 `totpSecret`（环境变量
  `ACCOUNT_N_TOTP_SECRET`），脚本会在验证码页自动生成并填入 6 位码。无法绑定身份验证器的账号，
  只能在常用网络手动登录一次（`npm run manual-login`）后复用 `sessions/`。

## [5.0.0-ch.7] - 2026-12-07

主题：**修复 Issue #1 追测发现的登录选择器回归，以及备用邮箱验证页误判导致的填错邮箱**。

### 修复

- **密码框选择器回归**（`src/browser/auth/methods/EmailLogin.ts`）
  ch.5 为对齐检测器把密码选择器改成 `:is([data-testid="passwordEntry"], input[type="password"])`，
  但新版微软登录页上 `data-testid="passwordEntry"` 挂在一个 `<div>` 容器上，`fill()` 命中 div 后报
  `Element is not an <input>`。现改为全部分支限定 `input` 标签（容器内 input / input 自带 data-testid /
  传统 `input[type=password]`），不再命中容器。
- **备用邮箱验证页误判**（`src/browser/auth/LoginStateDetector.ts`）
  验证页有时同时暴露 `input#usernameEntry`，原优先级把 `EMAIL_INPUT` 排在验证类状态之前，导致把主邮箱
  填进备用邮箱框并触发微软「备选电子邮件不匹配」错误。现遇到备用邮箱/验证页特征时确定性地排除
  `EMAIL_INPUT`；并把 `RECOVERY_EMAIL_INPUT` 提到 `EMAIL_VERIFICATION_INPUT` 之前，保证后台/Docker 下
  能用配置的 `recoveryEmail` 自动填写，而非落到需交互 stdin 的验证码流程。

### 验证

- `npm test` 19/19、`npm run test:china` 7/7、`tsc --noEmit` / ESLint / Prettier 通过
- `test/login-selectors.test.cjs` 新增两条回归断言（密码选择器不命中 div、验证页排除 EMAIL_INPUT）

详见 [Issue #1](https://github.com/zPan2327/Microsoft-Rewards-Script-Ch/issues/1)。

## [5.0.0-ch.6] - 2026-12-05

主题：**修复移动端可领取奖励积分静默漏领、OAuth / App 数据读取缺少重试**，并配套仪表盘文案。

### 修复

- **可领取积分接口回退**（`src/rewards/shared/activities/ClaimBonusPoints.ts`）
  移动端 `/dashboard` 的 RSC payload 有时不含 `pointClaim`，原逻辑直接跳过领取。现在先读
  rewards 用户数据的 `pointClaimBannerPromotion`，用 `pointProgressMax - pointProgress` 计算可领取积分；
  日志新增 `claimableSource` 标明来源（dashboard-payload / rewards-api）。
  当用户数据读取成功但确实没有领取横幅时按 0 处理（正常跳过），不再误报「部分完成」。
- **OAuth code 解析重试**（`src/browser/auth/methods/MobileAccessLogin.ts`）
  由 1 次改为最多 2 次（间隔 1.5 秒），避免 token 尚未就绪就跳过全部 App 活动。
- **App 数据读取重试**（`src/rewards/app/AppActivityRunner.ts`）
  `getDashboard()` 最多 3 次（间隔 1s / 2s）；401 立即清 token 停止，其他错误重试后才记
  `app-data-unavailable`。

### 配套仪表盘

对应 [rewards-dashboard-i18n](https://github.com/zPan2327/rewards-dashboard-i18n) `v2.2.0-i18n.11`：
新增日志译文（接口回退 / OAuth 重试 / 无领取横幅）、App 分组与「可赚积分」文案、日志多行摘要正常换行显示。

### 验证

- `tsc --noEmit` / ESLint / Prettier 通过；`npm test` 17/17
- 单账号实机运行：移动端 token 与 App 数据读取正常，可领取积分按 0 正常跳过

## [5.0.0-ch.5] - 2026-12-05

主题：**修复登录阶段输入框定位器与页面实际选择器不一致导致的登录超时**。

### 修复

- **登录输入框 / 提交按钮选择器对齐**（`src/browser/auth/methods/EmailLogin.ts`）
  状态检测器 `LoginStateDetector` 用 `input#usernameEntry`（邮箱）、`[data-testid="passwordEntry"]`（密码）、
  `button[data-testid="primaryButton"]`（提交）判断微软登录页状态，但填充逻辑 `EmailLogin.submitField`
  却用通用的 `input[type="email"]` / `input[type="password"]` / `button[type="submit"]`。
  微软新版登录页的邮箱框不带 `type="email"` 属性，导致检测器识别到 `EMAIL_INPUT`、
  填充却永远匹配不到元素，等满 `globalTimeout`（180s）后抛出
  `locator.fill: Timeout 180000ms exceeded` 并报 `Login failed or aborted at state: EMAIL_INPUT`。
  三处选择器改为 `:is()` 兼容写法，同时覆盖新旧两种页面结构；与 J1900 等硬件性能无关。
- 新增 `test/login-selectors.test.cjs` 静态测试，锁定填充选择器与状态检测器口径一致，防止回归。

### 验证

- `tsc` / `eslint` / `prettier` 检查通过，`npm run build` 构建成功
- `npm test` 17/17、`npm run test:china` 7/7 全部通过

详见 [Issue #1](https://github.com/zPan2327/Microsoft-Rewards-Script-Ch/issues/1)。

## [5.0.0-ch.4] - 2026-11-06

主题：**修复中国大陆环境下桌面搜索必然超时**。

### 修复

- **Bing 搜索兼容 `cn.bing.com`**（`src/constants/urls.ts`、`src/rewards/browser/search/*`、
  `src/rewards/browser/actions/BrowserRewardNavigator.ts`）
  中国大陆出口访问 `www.bing.com` 会被 302 重定向到 `cn.bing.com`。v5 把「是否已进入搜索结果页」
  写成 `url.origin === URLs.bing.origin`（即 `https://www.bing.com`），重定向后 origin 变成
  `https://cn.bing.com`，条件永不成立 —— 每次搜索都要等满 `globalTimeout`（50s）再重试 5 次：

    ```
    warn  第 1/5 次搜索失败，重试前重新加载 Bing | page.waitForURL：超时 45120ms
    ```

    代价是单账号每天白烧约 4 分钟，且 60 分桌面搜索积分全部拿不到（页面其实已经出结果、
    计数器也已经记分，只是脚本认不出来）。

    新增 `isBingHost(hostname)`：按主机名后缀匹配 `bing.com` / `*.bing.com`，并排除
    `rewards.bing.com`（后台域，不是搜索页）。以下位置改用该判断：
    `HumanTyping.submitSearch`（等待结果页）、`BingSearchPage.prepare/recover`（避免每次重试都
    重新 goto 首页）、`BrowserSearchOnBing`（判断当前页是否为可用搜索页）、
    `BrowserRewardNavigator`（监听 `reportActivity` 上报，否则 `cn.bing.com` 上的上报会被漏掉，
    导致「完成状态未确认」）。

- **移动搜索配额缺失时不再误报未完成**（`src/rewards/shared/search/SearchManager.ts`）
  `Mobile search quota | completion not confirmed | quota unavailable` 的根因是账号数据里
  根本没有该计数：`/api/getuserinfo` 返回的 `counters` 只有 `pcSearch` / `activityAndQuiz` /
  `dailyPoint`，没有 `mobileSearch`。中国大陆账号不被提供移动搜索活动，这是账号事实而不是抓取失败。
  原实现把「字段缺失」与「字段异常」都记成 `unconfirmed`，于是每天把账户标记成「部分完成」。

    现在 `counters.mobileSearch === undefined` 记为 `skipped`（reason `offer-not-present`），
    日志显示为 `unavailable (skipped)`，不再计入未完成项；字段存在但数值异常时仍按原逻辑
    记为 `unconfirmed`。

### 测试

- `npm run build`、`npm run check:api`、`npm run lint`、`npm run format:check` 全部通过，
  `npm test` 13 项通过。
- 实机验证：容器内用 `patchright` 复现 `www.bing.com` → `cn.bing.com` 跳转，搜索结果页
  `#b_results` 正常渲染；修复后 `waitForURL` 立即命中，不再 5 连超时。

### 升级

- 镜像：`ghcr.io/zpan2327/microsoft-rewards-script-v5:5.0.0-ch.4`
- 配套仪表盘同步升级到 `v2.0.1-i18n.7`（新增「未提供移动搜索活动」原因的中文文案）。

## [5.0.0-ch.3] - 2026-11-04

主题：**完成推送改为单条聚合摘要**。

### 变更

- **运行摘要改为单条聚合**（`src/logging/RunSummaryZh.ts`）
  以前是 1 条总览 + 每账户 1 条明细，分开发送；现在把账户明细拼进同一条消息，
  一次通知就能看完整轮结果：

    ```
    奖励运行｜11-04 14:51｜部分完成
    3/3 账户｜共 +219 分｜余额 38425→38644｜307.0 分钟
    zpan2327@outlook.com +73（19046→19119）部分完成
    zpan23456@gmail.com +73（10127→10200）部分完成
    ```

- **状态口径修正**：总览状态不再只看 `success` 布尔值，改为与明细同一口径
  （任一账户不是「完成」则整轮标记「部分完成」），避免出现「总览完成、明细部分完成」的矛盾。

- **推送还原换行**（`src/logging/Notifications.ts`）
  日志行为了保持单行会把 `\n` 转义成字面量，推送侧现在还原成真实换行，
  多行摘要才不会挤成一坨。

- **摘要推送去掉日志前缀**（`src/logging/Logger.ts`）
  `RUN-END-摘要` 推送只发正文，不再带 `[时间] [MAIN] [INFO] MAIN [标题]` 前缀。

- **示例配置默认只推摘要与错误**（`config.example.json`）
  `webhookLogFilter` 改为 `enabled: true` + 白名单关键词 `RUN-END`，并保留 `error` 级别。
  原先 `enabled: false` 会把每一条 info 日志都推出去。

### 测试

- 新增 `test/run-summary-zh.test.cjs`（6 项）：聚合完整性、状态口径一致性、
  中断标记、积分未知、全中文校验。`npm test` 共 13 项。

## [5.0.0-ch.2] - 2026-11-03

主题：**工程化与可验证性**。不改变运行时行为，补齐测试、CI、发布流水线与配套说明。

### 新增

- **中国热搜源单元测试**（`test/china-source.test.cjs`，7 项）：URL 构造、appkey 裁剪、跨源去重、
  403 限流回落备用源、全源失败、响应结构异常、标题清洗与来源标记。
  `npm test` / `npm run test:china`，CI 在构建后自动执行。
- **CI 流水线**（`.github/workflows/ci.yml`）：lint + 单元测试。
- **GHCR 镜像发布工作流**（`.github/workflows/docker-publish.yml`）：打 tag / 发 Release 即自动构建推送
  `ghcr.io/zpan2327/microsoft-rewards-script-v5`，同时产出带 `v` / 不带 `v` 的版本标签、`latest` 与 `v5-china`。
- **配套仪表盘说明**：README 新增「配套仪表盘」章节，与
  [rewards-dashboard-i18n](https://github.com/zPan2327/rewards-dashboard-i18n) 互相链接。
- **发布说明**：`docs/release-notes-v5.0.0-ch.2.md`。

### 构建

- Chromium 下载源改为可选参数 `ARG PLAYWRIGHT_DOWNLOAD_HOST`（默认走官方 CDN）。
  原先硬编码 npmmirror 会 404：该镜像只同步到 chromium revision 1200，而 patchright 1.64.2 需要 1248。
  国内构建可显式传 `PLAYWRIGHT_DOWNLOAD_HOST`，仅在镜像站已同步对应 revision 时使用。
- 镜像包名改为 `microsoft-rewards-script-v5`：旧包由已删除的旧仓库创建，新仓库的 `GITHUB_TOKEN` 对同名包无写权限。

### 安全

- 所有示例配置（`env.example` / `config.example.json`）均为占位符，仓库内不含任何账号、
  密码、TOTP 密钥、API token 或推送密钥；`.env` 已在 `.gitignore` 中。

> 说明：`v5.0.0-ch.1` 标签在上述部分工程化提交之后才打下，因此这几项构建改动已包含在 `5.0.0-ch.1`
> 镜像里；本次把它们连同单元测试与配套文档一并归档为 `5.0.0-ch.2`。

## [5.0.0-ch.1] - 2026-11-02

首个面向上游 **v5.0.0**（commit `eac1718`，2026-10-31）的中文本地化版本，新建 `v5-china` 分支与既有 `V4-china` 并行维护。

### 新增

- **中国热搜查询源**（`queryEngines` 支持 `china`）：经 gmya.net 聚合百度/头条/抖音/微博/知乎热搜。
    - 源顺序随机打散；有 appkey 时取 2 个源，无 appkey 时取 1 个源并在请求间插入 1.2–2.5 秒随机退避；
    - 命中限流（HTTP 403/429 或 `code=403` 或「请求过于频繁」）后按 1.5× 指数退避；
    - 首选源全部失败时按顺序尝试备用源；全部失败仅告警并回落其它查询引擎，不影响整轮运行。
- **中文查询词库**：`src/data/search-queries.json` 新增 `zh` 段（83 条日常查询词）。
- **PushPlus 推送**（微信）：支持 `txt` / `html` / `markdown` 模板，标题自动附加中文级别。
- **Server酱 Turbo 推送**（微信）：`sctapi.ft07.com`，`sendKey` 直接可用。
- **中文运行摘要**：每轮与每个账户结束额外输出 `RUN-END-摘要` / `ACCOUNT-END-摘要`，控制台与微信推送都能直接读懂结果。
- 配置项与环境变量：`searchSettings.chinaApi.appkey`、`webhook.pushplus.*`、`webhook.serverchan.*`，
  对应 `CONFIG_CHINA_API_APPKEY`、`CONFIG_PUSHPLUS_*`、`CONFIG_SERVERCHAN_*`。

### 修复

- **旧版 `/api/getuserinfo` 被 `_U` cookie 打成 302**：该接口带 `_U` 时会跳登录页，导致 dashboard 降级到
  Bing flyout（`punchCards` / `morePromotionsWithoutPromotionalItems` 为空），打卡与促销任务被整段跳过、实际少拿积分。
  现仅对这一个请求剔除 `_u`，其它 Bing 请求的 cookie 不做改动。
- **`Logger.hasWebhook` 漏判新渠道**：原先只检查 discord/ntfy/telegram，即使配置了 PushPlus / Server酱 也不会发送通知。

### 部署

- `config.example.json` 调整为国内保守档：`queryEngines: ["china","local"]`、搜索间隔 6–12 分钟、
  阅读间隔 6–11 分钟、串行搜索、随机滚动/点击、`globalTimeout: 50sec`、`searchResultVisitTime: 20sec`。
- `compose.yaml`：`TZ=Asia/Shanghai`、镜像名 `microsoft-rewards-script:v5-china`、
  容器名 `microsoft-rewards-script-v5`（避免与本机已运行的 V4-china 实例冲突）、构建参数 `NPM_REGISTRY`。
- `Dockerfile`：新增 `ARG NPM_REGISTRY`，国内构建可走 `https://registry.npmmirror.com`。
- `env.example` 全量中文注释，账户示例固定 `GEO_LOCALE=CN` / `LANG_CODE=zh-CN`。

### 未移植（上游 v5 已自行修复，移植只会制造冲突）

- 配置写入穿透软链接：v5 的 `scripts/lib/projectFiles.cjs::writeJsonAtomic` 已先执行 `fs.realpathSync`。
- flyout 兜底永久降级：v5 已把 `getDashboardData()` 重写为 `userinfo → flyout` 的线性尝试，每次尝试独立 deadline。

### 暂不支持

- 微信 ClawBot（腾讯 iLink 灰度接口）推送：依赖未公开接口与扫码凭证，稳定性无法保证。
- `humanize` 拟人化策略（静默时段 / 目标完成度随机）：与 v5 的 `TaskPacing`、`SearchProgress` 耦合，需单独评估。

### 验证

Linux x86_64 + Node 24.21.0 + Docker 28.5.2 实机验证：`npm ci` / `build` / `check:api` / `lint` / `format:check` 全通过；
`docker build` 成功；`docker compose config` 通过；容器内 50 条热搜 682 ms；
entrypoint 生成的 `config/config.json` 含全部新字段；Control API `/health` 返回 `5.0.0-ch.1`。
**未验证**：真实账号登录与任务执行。
