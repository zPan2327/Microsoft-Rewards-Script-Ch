# 相对上游 v5.0.0 的全部改动

基线：`TheNetsky/Microsoft-Rewards-Script` @ `v5` / 5.0.0 / `eac1718`。
本文件是"改了什么、为什么这样改、同步上游后怎么确认还在"的唯一清单。

---

## 1. 新增：中国热搜查询源

**文件**：`src/rewards/shared/query/QuerySources.ts`、`src/rewards/shared/query/QueryEngine.ts`、`src/config/Config.ts`

- `QueryEngine` 联合类型增加 `'china'`；`QueryEngine.ts` 的 `sourceHandlers` 增加对应处理器
  （该表是 `Record<QueryEngineName, …>`，少一个键就编译失败，所以不会漏）。
- `QuerySources.getChinaHotTopics(language, country)`：调用 gmya.net 热门词接口，
  源为 `BaiduHot` / `TouTiaoHot` / `DouYinHot` / `WeiBoHot` / `ZhiHuHot`。
- 接口契约（已实测）：`GET https://api.gmya.net/Api/BaiduHot` →
  `{ code: 200, msg: "请求成功", data: [{ title, hot, url, updatetime }], info }`。
  带 appkey 时 URL 为 `?format=json&appkey=...`，不带 appkey 时无查询串（与中文版 v4 一致）。
- 限流识别：HTTP 403/429、或 `code` 为 `403`/`429`、或 `msg` 含「请求过于频繁」/「appkey」。
  命中后抛 `ChinaApiRateLimitError`，上层据此把退避倍数 ×1.5。
- 调度策略：
    - 源顺序随机打散；
    - 有 appkey：取 2 个源，请求间不等待；
    - 无 appkey：只取 1 个源，请求间 1.2–2.5 秒随机退避；
    - 首选源全失败 → 按顺序试备用源，拿到数据即停；
    - 全部失败 → 仅告警并返回 `[]`，由其它引擎兜底。
- 标题经 `cleanQuery(title, true)` 清洗，按标题去重，`kind: 'trend'`，`source: china.<SourceName>`。

**同步后自检**：`grep -n "getChinaHotTopics" src/rewards/shared/query/QuerySources.ts`

---

## 2. 新增：中文查询词库

**文件**：`src/data/search-queries.json`

上游文件本身就是 `{ "en": [...] }` 结构，`getLocalQueryList()` 支持按语言取段。
本版新增 `zh` 段（83 条日常向查询词），因此 `"queryEngines": ["local"]` 在 `lang=zh` 时能取到中文词。

**同步后自检**：`node -e "console.log(Object.keys(require('./src/data/search-queries.json')))"`

---

## 3. 新增：PushPlus / Server酱 推送

**文件**：`src/logging/PushPlus.ts`（新）、`src/logging/ServerChan.ts`（新）、
`src/logging/Notifications.ts`、`src/logging/Logger.ts`、`src/config/{Config,Defaults,Validator,ConfigEnvOverrides}.ts`

- 两个渠道都复用上游的 `createNotificationQueue` / `enqueueNotification` / `flushQueue`，
  自动获得：并发 1、每秒 2 条限速、429 重试、队列满丢弃告警、摘要优先（`RUN-END`/`ACCOUNT-END` 优先级 10）。
- PushPlus：`POST https://www.pushplus.plus/send`，`{ token, title, content, template, channel? }`，
  标题为 `<标题> · <级别中文>`，`template` 支持 `txt/html/markdown`（默认 markdown）。
- Server酱 Turbo：`POST https://sctapi.ftqq.com/<sendKey>.send`，`{ title, desp, tags }`，
  `tags` 按级别映射为「错误 / 警告」。
- 内容超长会截断（PushPlus 18000 字符、Server酱 30000 字符），避免请求体被服务端拒绝。

**必须注意的两个接入点**（上游扩展渠道的两个坑）：

1. `Logger.hasWebhook` 只判断了 discord/ntfy/telegram —— 不改它，新渠道**永远不会被触发**。已补上 pushplus/serverchan。
2. `Notifications.flushNotifications` 需要把新队列一起 flush，否则进程退出时最后几条会丢。

**同步后自检**：

```bash
grep -n "pushplus" src/logging/Logger.ts
grep -n "flushPushPlusQueue" src/logging/Notifications.ts
```

---

## 4. 新增：中文运行摘要

**文件**：`src/logging/RunSummaryZh.ts`（新）、`src/logging/RunSummary.ts`

- `RUN-END-摘要`：`本轮结束 | 状态=完成 | 账户=1/1 | 获得积分=42 | 运行前余额=1200 | 当前余额=1242 | 耗时=35.2分钟`
- `ACCOUNT-END-摘要`：`账户结束 | 账户=… | 状态=… | 获得积分=… | 余额=… | 用时=…秒 | 任务: 已完成… 未完成… 不可用… 不适用… | 原因=…`
- 通过 `logger.info()` 输出（**不是** `logger.event()`），因此不会向 Control API 注入新的领域事件，
  也不会打乱 `control-api/logs/apply.js` 对 `RUN-END` / `ACCOUNT-END` 的解析。
- `logRunResult` 的参数类型从 `Pick<Logger,'event'>` 放宽为 `Pick<Logger,'event'|'info'>`。

**不上更重的中文化的原因**：上游日志分散在 200+ 文件，逐条翻译无法长期跟随上游；关键路径摘要已覆盖
"跑完了吗、拿了多少分、为什么失败"三个实际诉求。

**同步后自检**：`grep -n "RUN-END-摘要" src/logging/RunSummary.ts`

---

## 5. 修复：旧版 `getuserinfo` 被 `_U` cookie 打成 302

**文件**：`src/rewards/shared/data/AccountData.ts`
**来源**：早期 v4 分支上的实测定位（8/8 会话复现、二分到单个 `_U` cookie）

- 现象：日志出现 `User data source unavailable | via=node-http | path=/api/getuserinfo`，随后走 flyout 兜底，
  而 flyout 映射出的 `punchCards` / `morePromotionsWithoutPromotionalItems` 为空 → 打卡与促销任务被整段跳过。
- 根因：`rewards.bing.com/api/getuserinfo`（源码注释自标 `// Legacy, avoid!`）在 Cookie 带 `_U` 时 302 跳登录页，
  响应体变 HTML，JSON 解析失败。同一 Cookie 请求 `/earn` 正常，说明会话本身健康。
- 改动：仅对 `URLs.rewards.userInfoApi` 这一个请求过滤 `_u`：
    ```ts
    const LEGACY_DASHBOARD_BLOCKED_COOKIES = new Set(['_u'])
    function withoutLegacyBlockedCookies(cookies, url) {
        if (url !== URLs.rewards.userInfoApi) return cookies
        return cookies.filter(c => !LEGACY_DASHBOARD_BLOCKED_COOKIES.has(c.name.toLowerCase()))
    }
    ```
    其余 Bing 请求（搜索、`/earn` 页面等）的 Cookie 不做任何裁剪。

**与补丁版的差异**：补丁版还把"永久降级开关"改成 60 秒冷却；v5 已经没有这个开关
（`getDashboardData()` 是 `userinfo → flyout` 的线性尝试，每次带独立 deadline），因此这部分无需移植。

**同步后自检**：`grep -n "LEGACY_DASHBOARD_BLOCKED_COOKIES" src/rewards/shared/data/AccountData.ts`

---

## 6. 配置：新增字段与环境变量

**类型/默认值/校验三处同步修改**（这是本仓库最容易漏的地方）：

| 配置路径                                                  | 类型           | 默认值 | 校验                                         | 环境变量                  |
| --------------------------------------------------------- | -------------- | ------ | -------------------------------------------- | ------------------------- |
| `searchSettings.chinaApi.appkey`                          | `string?`      | `''`   | `strictObject({appkey?: string}).optional()` | `CONFIG_CHINA_API_APPKEY` |
| `webhook.pushplus.{enabled,token,title,template,channel}` | 见 `Config.ts` | 关闭   | `strictObject`                               | `CONFIG_PUSHPLUS_*`       |
| `webhook.serverchan.{enabled,sendKey,title}`              | 见 `Config.ts` | 关闭   | `strictObject`                               | `CONFIG_SERVERCHAN_*`     |

> `WebhookSchema` 与 `searchSettings` 都是 `z.strictObject`：**只加类型不加 schema，会被静默剥离**。
> 中文版 v4 的 `webhook.serverchan` 正是这样失效的（配置写进去、运行时被删掉、日志毫无提示）。

默认值改动只有一处：`searchSettings.queryEngines` 由 `['google','local','wikipedia','rss.googleNews']`
改为 `['china','local']`，其余时序默认值保持上游，便于对照上游文档。

---

## 7. 部署：国内可用性

| 文件                  | 改动                                                                                                                                                                                                                                                     |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `config.example.json` | 国内保守档：`queryEngines: ["china","local"]`、搜索间隔 6–12 分钟、阅读间隔 6–11 分钟、串行搜索、随机滚动/点击、`globalTimeout: 50sec`、`searchResultVisitTime: 20sec`、`doVisualSearch: false`、`proxy.queryEngine: false`；新增 pushplus/serverchan 段 |
| `env.example`         | 中文注释；账户示例固定 `GEO_LOCALE=CN` / `LANG_CODE=zh-CN`；新增 `CONFIG_CHINA_API_APPKEY`、`CONFIG_PUSHPLUS_*`、`CONFIG_SERVERCHAN_*` 说明                                                                                                              |
| `compose.yaml`        | `TZ: Asia/Shanghai`、镜像名 `microsoft-rewards-script:v5-china`、容器名 `microsoft-rewards-script-v5`（避免与 V4-china 实例冲突）、构建参数 `NPM_REGISTRY`、国内相关开关的注释示例                                                                       |
| `Dockerfile`          | 新增 `ARG NPM_REGISTRY`（非空时 `npm config set registry`）与 `ARG PLAYWRIGHT_DOWNLOAD_HOST`（可选，用于加速 Chromium 下载）；`patchright install` 改为 `--only-shell`，只装 headless shell                                                              |
| `package.json`        | `version: 5.0.0-ch.1`、描述与 keywords 增加 china/zh-CN/wechat/pushplus/serverchan                                                                                                                                                                       |

---

## 8. 明确**未**移植的上游历史问题

| 补丁版的补丁                                     | 为什么没移植                                                                                               |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| 补丁 2：`writeConfigAtomic` 写入穿透软链接       | 上游 v5 的 `scripts/lib/projectFiles.cjs::writeJsonAtomic` 已先执行 `fs.realpathSync(requested)`，行为正确 |
| 补丁 1 的"永久降级开关"                          | 上游 v5 已重写 `getDashboardData()`，不存在该开关                                                          |
| 补丁 3：`WebhookSchema` 漏 `serverchan`          | 本版是从零新增 `serverchan`，schema 一开始就声明了，不存在剥离问题                                         |
| 中文版 v4 的 ClawBot（微信 iLink）推送           | 依赖未公开接口 + 扫码登录凭证文件，稳定性无法保证；本次范围不含                                            |
| 中文版 v4 的 `humanize`（静默时段/目标比例随机） | 与 v5 的 `TaskPacing` / `SearchProgress` 逻辑耦合，改动面大；建议作为独立 PR 评估                          |

---

## 9. 已做的验证

本机（Windows / Node 22）与真实 Linux 服务器（Node **v24.21.0**、Docker **28.5.2**、Compose v2.40.3）双端验证：

```bash
npm ci --ignore-scripts        # Node 22 与 24 均通过；运行仍需 Node ≥ 24
npm run build                  # tsc 全量类型检查
npm run check:api              # control-api 单独 tsconfig
npm run lint                   # eslint
npm run format:check           # prettier
docker build --build-arg NPM_REGISTRY=https://registry.npmmirror.com -t <tag> .
docker compose config -q
```

- 配置层：`validateConfig(config.example.json)` → 新字段保留、0 warning；缺省 `chinaApi` 被补齐；
  `appkey` 不被剥离；非法引擎 `["china","nope"]` 回退为 `["china","local"]`。
- 运行时：容器内由 entrypoint 生成的 `config/config.json` 中，`queryEngines` 为 `["china","local"]`，
  `chinaApi` / `pushplus` / `serverchan` 三段完整存在（说明 `Defaults.ts` 与 `Validator.ts` 一致，没有被剥离）。
- 网络：容器内 `getChinaHotTopics()` 实跑 **50 条 / 682 ms**；`api.gmya.net/Api/BaiduHot` 返回 `code:200` + 51 条 `data[].title`。
- Control API：`/health` 返回 `{"ok":true,"name":"microsoft-rewards-script","version":"5.0.0-ch.1","state":"idle"}`。
- 构建：Chrome Headless Shell 156.0.8078.4（playwright chromium-headless-shell v1248）随镜像打包成功。
- **未做**：真实账号登录与任务执行。

### 测试中发现并修正的问题

上游 `compose.yaml` 使用 `image: microsoft-rewards-script:china` 与 `container_name: microsoft-rewards-script`。
如果宿主机已在运行 V4-china 实例，直接 `docker compose up` 会覆盖其镜像标签、并在容器名上冲突。
本仓库已改为 `image: microsoft-rewards-script:v5-china` / `container_name: microsoft-rewards-script-v5`。

---

## 10. 新增：中国热搜源单元测试

**文件**：`test/china-source.test.cjs`（新）、`package.json`、`.github/workflows/ci.yml`、`eslint.config.mjs`

- 使用 Node 内置 `node --test`，不引入新依赖；直接针对编译产物 `dist/` 运行，因此需先 `npm run build`。
- 用桩 `bot`（`config` / `userData` / `accountLocale` / `logger` / `http.request`）驱动 `QuerySources.getChinaHotTopics()`，
  HTTP 层返回预置 payload，无需真实网络。
- 7 项覆盖：无 appkey 只请 1 源且 URL 无查询串、有 appkey 请 2 源且带 `format=json&appkey`、appkey 裁剪、
  403 限流回落备用源、全源失败返回 `[]` 且只告警、`data` 非数组时按空处理、标题去空格/丢空/来源与 `kind` 标记。
- `package.json` 新增 `test` / `test:china` 脚本；CI 在 `format:check` 之后执行 `npm test`。
- `eslint.config.mjs` 把 `test/**/*.cjs` 加入 `no-require-imports` 豁免（CJS 测试文件必然用 `require`）。

**同步后自检**：`npm run build && npm test` 应输出 `# pass 7`。

---

## 11. 修复：`cn.bing.com` 重定向导致桌面搜索必然超时

**文件**：`src/constants/urls.ts`、`src/rewards/browser/search/HumanTyping.ts`、
`src/rewards/browser/search/BingSearchPage.ts`、`src/rewards/browser/search/BrowserSearchOnBing.ts`、
`src/rewards/browser/actions/BrowserRewardNavigator.ts`

- 现象：搜索阶段第 1 次就失败并连续 5 次，日志 `page.waitForURL: Timeout 45xxx ms exceeded.`；
  但浏览器其实已经拿到结果页、计数器也在涨——脚本「搜到了却认不出来」。
- 根因：`submitSearch()` 的 `waitForURL` 断言写成 `url.origin === URLs.bing.origin`（即 `https://www.bing.com`）。
  大陆出口访问 `www.bing.com` 会被 302 到 `cn.bing.com`，origin 不匹配 → 断言永不成立 → 等满 `globalTimeout`。
  同款全等判断还散落在 `prepare()` / `recover()` / Search on Bing / `reportActivity` 上报监听里。
- 改动：新增主机名判定，替换所有「是不是 Bing 页面」的比较：

    ```ts
    export function isBingHost(hostname: string): boolean {
        const host = hostname.toLowerCase()
        if (host === 'rewards.bing.com') return false
        return host === 'bing.com' || host.endsWith('.bing.com')
    }
    ```

    | 调用点                                  | 原判断                            | 现判断                     |
    | --------------------------------------- | --------------------------------- | -------------------------- |
    | `HumanTyping.submitSearch`              | `url.origin === URLs.bing.origin` | `isBingHost(url.hostname)` |
    | `BingSearchPage.prepare` / `recover`    | 同上                              | `isBingHost(...)`          |
    | `BrowserSearchOnBing`（当前页能否复用） | 同上                              | `isBingHost(...)`          |
    | `BrowserRewardNavigator`（监听上报）    | 同上                              | `isBingHost(...)`          |

    `BingSearchPage.open()` 仍然 `goto('https://www.bing.com')`：入口不变，跳转由微软按 IP 决定。

- 实测：容器内 `patchright` 请求 `www.bing.com` → 落地 `cn.bing.com`；修复后 `submitSearch` 529 ms 通过、
  `#b_results` 正常渲染；修复前同场景 45120 ms 超时。
- **不要**改成写死 `cn.bing.com`：海外出口会反向跳回 `www.bing.com`，写死任一侧都会在另一种网络下失效。

**同步后自检**：`grep -rln "isBingHost" src/` 应能看到 `constants/urls.ts` 与 4 个调用文件。

---

## 12. 修正：移动搜索配额缺失时的完成状态口径

**文件**：`src/rewards/shared/search/SearchManager.ts`

- 现象：每轮都出现 `Mobile search quota | completion not confirmed | quota unavailable`，
  账户因此被判定为「部分完成」。
- 依据：`/api/getuserinfo` 的 `counters` 只有 `pcSearch` / `activityAndQuiz` / `dailyPoint`，没有 `mobileSearch`。
  中国区账号不被提供移动搜索活动，这是账号事实，不是抓取失败。原实现把「字段缺失」与「字段异常」
  都记成 `unconfirmed`，于是每天误报。
- 改动：

    ```ts
    const mobileNotOffered = counters.mobileSearch === undefined
    // mobile-search-quota: notOffered ? skipped/offer-not-present : confirmed|unconfirmed
    ```

    字段存在但数值异常（`summarize()` 返回 `available: false`）时仍记 `unconfirmed`，不掩盖真实异常。

- 效果：日志变为 `Mobile search quota | unavailable (skipped) | points earned: 0`，不再进入未完成项。

**同步后自检**：`grep -n "mobileNotOffered" src/rewards/shared/search/SearchManager.ts`

## 13. 修复：登录流程的备用邮箱页识别与空转（Issue #1 / 上游 #651）

**文件**：`src/browser/auth/LoginStateDetector.ts`、`src/browser/auth/Login.ts`、
`src/browser/auth/methods/EmailLogin.ts`、`src/browser/auth/methods/RecoveryEmailLogin.ts`、
`src/browser/auth/methods/Totp2FALogin.ts`

上游 `v5` 的 `Login.ts` / `RecoveryEmailLogin.ts` / `Totp2FALogin.ts` 与本仓库**逐字节相同**，
以下缺陷全部继承自上游，不是本地化引入的。

- 现象（Issue #1 账号 1）：邮箱提交后进入「请输入与此帐户关联的备选电子邮件」页，脚本仍判为
  `EMAIL_INPUT`，把主邮箱 `xxx@126.com` 填进验证框，微软回「备选电子邮件不匹配，正确的应以"39"开头」，
  账号直接失败。
- 现象（Issue #1 账号 2）：登录落到邮箱验证码页 `OTP_CODE_ENTRY`，脚本点 footer / 后退退回邮箱页，
  再填邮箱又回到验证码页；`sameStateCount` 只统计**连续**同状态，抓不到 A↔B 交替，于是空转到
  `maxIterations = 25` 才报 `Login timeout`。
- 根因：① 验证页识别只认 `[data-testid="proof-confirmation"]` 容器，新版 Fluent 视图不带该容器；
  ② 账号框填充选择器含通用 `input[type="email"]`，会命中验证框；③ 登录页是 SPA，切视图不改 URL，
  原「URL 变了才算切页」的过渡判断失效；④ 无任何状态出现次数上限。
- 改动：

    ```ts
    // LoginStateDetector：双特征识别 + 验证码框门控 + 优先级前置
    const hasCodeEntry = otpCodeEntry || otpInput || totpInput
    const alternateEmailView =
        (!hasCodeEntry && proofEmailInput) || (ALTERNATE_EMAIL_HINT.test(subtitleText) && !hasCodeEntry && !emailEntry)

    // EmailLogin：账号框只认 #usernameEntry
    const fieldSelector = 'input#usernameEntry:visible'

    // Login：提交后等视图离开 + 状态出现次数上限
    await this.waitForStateToChange(page, 'EMAIL_INPUT', 8000)
    if (this.stateVisits.get('OTP_CODE_ENTRY') >= 3) throw new Error('...verification code required...')
    ```

    `RecoveryEmailLogin` 的填写目标改为三级优先级：专用 id → 非账号 email 框 → 任意可见 email 框
    （过渡期旧视图残留时，直接用 `input[type="email"]` 会把备用邮箱填进账号框）。
    `Totp2FALogin.fillCode()` 的等待由 `500ms` 改为 `10000ms`（上游 #651 同款：动画期验证码会填进隐藏的 `otc` 域）。

- 效果：验证页判 `RECOVERY_EMAIL_INPUT` 并用 `recoveryEmail` 自动填写；验证码页第 3 次出现即快速失败，
  日志说明「需要邮箱/短信验证码」，不再空转 25 轮。
- 未解决：「微软强制邮箱验证码」是账号侧风控，脚本没有读信能力，也**不计划**加入（不做 IMAP 收码）。
  这类账号请配 `totpSecret` 走身份验证器，见 README「账号被要求输入邮箱验证码？」。

**同步后自检**：`npm run verify:login-dom`（真实 Chromium 跑 5 个复刻页面，对比上游与本版判定；
需先 `npm run install:browser`；对比上游时设置 `UPSTREAM_DIR`），
`grep -n "stateVisits" src/browser/auth/Login.ts`，`grep -n 'timeout: 500' src/browser/auth/methods/Totp2FALogin.ts`
（应为无输出）。

---

## 14. ch.9：上游 #652/#653、签到误跳过、国区 dapi 回退与容错

本节的改动来源有三类：上游 `v5` 基线之后的两个 commit、灵感仓库（V4-china）已验证的修复、
以及 Issue #1 剩下的登录状态分流。

### 14.1 同步上游

| 上游      | 文件                                      | 改动                                                                                                                        |
| --------- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `ecfb5f3` | `src/rewards/shared/data/AccountData.ts`  | `getDashboardData()` 外层 3 轮重试（2s 可中断退避）；每轮 cookie 同步限时 `min(5s, 剩余预算)`；`error` 日志只在最后一轮输出 |
| `bbfd47a` | `src/rewards/shared/edge/EdgeBrowsing.ts` | 新增 `readBrowserActivationSnapshot()`，激活发现与确认各回退一次浏览器身份读取                                              |

### 14.2 签到判定（上游 #635 / 灵感仓库 v4.3.4）

- `src/rewards/app/actions/DailyCheckIn.ts`：删掉 `last_updated == 今天 → 已签到`；
  解析 `response.activity.p` / `activity.type` / `isDuplicate`，判定顺序 `p>0` → 余额差 → `isDuplicate` → 回读 `complete`。
- `src/rewards/app/AppResponses.ts`：`ActivitySchema` 增加 `activity { p, type }` 与 `isDuplicate`。
- `src/rewards/app/AppPlatformClient.ts`：`getEarnablePoints()` 的签到剩余额度同样只认 `complete`。

### 14.3 浏览器关闭超时（上游 #650）

`src/browser/BrowserManager.ts`：`closeBrowserProcess()` 用 10s `Promise.race`，超时记 warn 并继续。

### 14.4 通知与抓取容错（灵感仓库）

- `src/logging/ServerChan.ts`：`sctapi.ft07.com` → `sctapi.ftqq.com`（Turbo 正确域名；
  Server酱³ 才是 `{uid}.push.ft07.com/send/{sendkey}.send`）。
- `src/rewards/shared/http/ServerActions.ts`：bootstrap 断言放宽为「有 `section#dailyset` 或解析出 offers」；
  `fetchBootstrapHtml` 45s × 3 次且要求 RSC 负载（`__next_f` / `<section`）；`/earn` 导航超时 60s。
- `src/rewards/browser/search/BingSearchPage.ts`：`open()` 增加 3 次退避重试（5s / 15s）。
- `src/browser/auth/Login.ts`：空 `role=alert` 只记 debug，不再抛「原因为空」的登录错误。

### 14.5 登录状态：验证器代码页（Issue #1 续）

- `src/browser/auth/LoginStateDetector.ts`：新增 `AUTHENTICATOR_CODE_HINT`；
  当可见 `input[name="otc"]` 且副标题含 Authenticator / 验证器 / 2FA 等关键字时判 `2FA_TOTP`，
  并从候选状态里剔除 `OTP_CODE_ENTRY`。
- `src/browser/auth/Login.ts`：`OTP_CODE_ENTRY` 分支若账号有 `totpSecret` 且页面有 `otc`，先填 TOTP 再谈返回。
- `test/dom/fixtures/authenticator-code.html` + `test/dom/verify-login-dom.cjs`：新增页面形态与断言
  （邮箱码页必须仍是 `OTP_CODE_ENTRY`，验证器页必须是 `2FA_TOTP`）。

### 14.6 国区 dapi 回退

`src/rewards/api/actions/ApiUrlReward.ts`：`reportActivity` action id 缺失时不再直接跳过，
改走 `dapi/me/activities`（`type: 101` + `attributes.offerid` + `channel: SAAndroid`），
token 取 `accessTokens.mobile || accessTokens.desktop`；成功以 `activity.p > 0` 为准，
`isDuplicate === true` 记为已做过。

> 注意：dapi 回退依赖登录阶段取得的 MBI_SSL token。api 模式下如果所有 app 类 worker 都关闭
> （`doDailyCheckIn` / `doAppPromotions` / `doReadToEarn` 全 false），桌面阶段没有 token，回退会记
> `action-id-unavailable` 并跳过 —— 与行为预期一致。

### 14.7 同步后自检

```bash
npm test                                  # 32/32（含 checkin 与验证器判定）
npm run verify:login-dom                  # 6 个页面：邮箱码页 OTP / 验证器页 TOTP
grep -n "alreadyCheckedIn" src/rewards/app/AppPlatformClient.ts    # 应无输出
grep -n "sctapi.ft07.com" src/logging/ServerChan.ts                # 应无输出
grep -n "section#dailyset" src/rewards/shared/http/ServerActions.ts # 只应出现在正则里
```

## 15. ch.10：验证器代码页提交链路 + 日志中文化

### 15.1 输入框与提交按钮的选择器

`src/browser/auth/methods/Totp2FALogin.ts` 原先只认旧版表单，新版 Fluent 页面（`data-testid="codeEntry"`）
完全匹配不到；提交只点 `button[type=submit]`，而新版「下一步」是 `primaryButton[type=button]`。
现在：

- 输入框：`[data-testid="codeEntry"] input` / `input[data-testid="codeEntry"]` /
  `[data-testid="codeInputWrapper"] input` / `OneTimeCodeViewForm` / `#floatingLabelInput5` /
  `#otc-confirmation-input` / `input[name="otc"]`，只取可见元素；
- 提交：先 `press('Enter')` 并 `waitForInputResponse`，无响应再点
  `button[type=submit]` → `input[type=submit]` → `button[data-testid="primaryButton"]` → `#idSIButton9`；
- 两路都无响应时抛「无法提交验证器代码（页面没有响应）」，与「代码被拒绝」区分开。

### 15.2 日志中文化边界

脚本侧只中文化**本版本新增/改动文件**的日志（`Totp2FALogin.ts`）；其余日志保持英文原文，
由仪表盘 `v2.2.0-i18n.12` 在展示层翻译（`docs/i18n.md` 的三层字典）。原因是 `lib/parser.js`、
日志搜索与 CSV 导出都按英文关键词匹配，源码直接改中文会让这些功能退化。

### 15.3 同步后自检

```bash
npm test                 # 32/32
npm run verify:totp-submit   # 3 例：回车提交 / 仅按钮 / 页面拒绝
npm run verify:login-dom     # 6 个页面，验证器页仍判 2FA_TOTP
```
