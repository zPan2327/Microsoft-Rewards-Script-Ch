# Microsoft Rewards Script · 中文版（v5.0.0-ch.10）

[![CI](https://github.com/zPan2327/Microsoft-Rewards-Script-Ch/actions/workflows/ci.yml/badge.svg?branch=v5-china)](https://github.com/zPan2327/Microsoft-Rewards-Script-Ch/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/zPan2327/Microsoft-Rewards-Script-Ch?label=release&color=blue)](https://github.com/zPan2327/Microsoft-Rewards-Script-Ch/releases)
[![Container](https://img.shields.io/badge/ghcr.io-microsoft--rewards--script--v5-2496ED?logo=docker&logoColor=white)](https://github.com/zPan2327/Microsoft-Rewards-Script-Ch/pkgs/container/microsoft-rewards-script-v5)
![Node](https://img.shields.io/badge/node-%3E%3D24-green)
[![License](https://img.shields.io/badge/license-GPL--3.0-blue)](LICENSE)
[![Stars](https://img.shields.io/github/stars/zPan2327/Microsoft-Rewards-Script-Ch?style=flat)](https://github.com/zPan2327/Microsoft-Rewards-Script-Ch/stargazers)
[![Forks](https://img.shields.io/github/forks/zPan2327/Microsoft-Rewards-Script-Ch?style=flat)](https://github.com/zPan2327/Microsoft-Rewards-Script-Ch/forks)

基于 [TheNetsky/Microsoft-Rewards-Script](https://github.com/TheNetsky/Microsoft-Rewards-Script) **v5.0.0** 的国内本地化版本。
上游 v5 是一次彻底重构（分层架构 + `api` 任务模式 + 重写 Control API），本版在**不改动其架构**的前提下，
把国内用户最需要的三项能力移植进来，并修掉 v5 在国内网络下的两处硬伤（搜索超时、配额误报，见下文）。

- 上游基线：`TheNetsky/Microsoft-Rewards-Script` 分支 `v5`，commit `eac1718`，版本 5.0.0（2026-10-31）
- 灵感来源：[chiihero/Microsoft-Rewards-Script](https://github.com/chiihero/Microsoft-Rewards-Script)（国内本地化思路与接口契约参考）
- 本版版本：`5.0.0-ch.10`（变更记录见 [CHANGELOG.md](CHANGELOG.md)）
- 许可：GPL-3.0-or-later（与原项目一致，分发修改版需同样开源）

> 与上游的完整差异（逐文件）见 [PATCHES.md](PATCHES.md)；上游同步流程见 [UPSTREAM.md](UPSTREAM.md)。

---

## 这个版本解决了什么

上游 v5 功能最全、维护最活跃，但对国内环境有两处硬伤：**查询词是英文趋势**、**通知只有 Discord/Telegram/ntfy**（另有 `cn.bing.com` 重定向导致的搜索超时，见下文 ch.4 一节）。
中文版（chiihero）功能齐但停在 v4 架构，且存在几处会导致"积分变少 / 配置存不住"的缺陷。
本版把两者合并到 v5 上：

| 能力                   | 上游 v5              | 本版 | 说明                                              |
| ---------------------- | -------------------- | ---- | ------------------------------------------------- |
| 中国热搜查询源         | ❌                   | ✅   | 百度/头条/抖音/微博/知乎，经 gmya.net 聚合        |
| 中文查询词库           | ❌（`local` 仅英文） | ✅   | `src/data/search-queries.json` 新增 `zh`（83 条） |
| PushPlus 微信推送      | ❌                   | ✅   | 支持 `txt/html/markdown` 模板                     |
| Server酱 微信推送      | ❌                   | ✅   | Turbo 版 `sctapi.ftqq.com`                        |
| 中文运行摘要           | ❌                   | ✅   | 每轮/每账户结束额外输出一条中文摘要，可推送       |
| 国内推荐配置           | —                    | ✅   | `config.example.json` 为国内保守档                |
| 国内网络可用性         | ❌ 桌面搜索必然超时  | ✅   | `cn.bing.com` 兼容，见下文 ch.4 说明              |
| 移动搜索配额口径       | ⚠️ 无配额时误报      | ✅   | 记为「未提供（已跳过）」                          |
| Docker 构建走国内源    | ❌                   | ✅   | 可选构建参数 `NPM_REGISTRY`                       |
| `rewardsMode: api`     | ✅                   | ✅   | 原样保留，未改动                                  |
| Control API（28 端点） | ✅                   | ✅   | 原样保留                                          |
| 会话库 / 分层架构      | ✅                   | ✅   | 原样保留                                          |

### ch.9：签到、抓取容错与国区 dapi 回退

ch.9 把上游基线之后的两个修复（#652 / #653）与灵感仓库里经过实测的几处修复一起搬了过来，
并补上 Issue #1 剩下的「验证器代码页被判成邮箱验证码页」：

| 缺陷                                                          | 表现                                            | ch.9 处理                                                                      |
| ------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------ |
| 仪表盘拉取没有整轮重试、cookie 同步无上限（上游 #652）        | 单次请求卡住就跳过全部回退通道，整轮 earn 中止  | 3 轮重试 + cookie 同步限时 5s                                                  |
| 桌面 App 身份读 `/earn` 拿不到 Edge 卡片（上游 #653）         | 激活恒为 `activation-data-unavailable`          | 补一次浏览器身份读取                                                           |
| 用 `last_updated` 判「今日已签到」（上游 #635 / 灵感 v4.3.4） | Bing App 连续签到天天被跳过，连胜停在 `0/7`     | 只认 `complete`，解析 `activity.p` / `isDuplicate`                             |
| `browser.close()` 偶发不返回（上游 #650）                     | Windows 上关闭浏览器后整轮挂住                  | 10s 超时后继续                                                                 |
| ServerChan 域名写成 `sctapi.ft07.com`（灵感 PR #76）          | 配置成功、无报错、收不到消息                    | 改为 `sctapi.ftqq.com`                                                         |
| bootstrap 硬断言 `section#dailyset`（灵感 PR #81）            | 前端改版后整轮中止，尽管 offers 已解析出来      | 「有 dailyset 或解析出 offers」都算成功，抓取重试                              |
| 搜索入口 `goto` 无重试（灵感 PR #85）                         | 一次连接重置丢掉当天整段搜索                    | 入口/重载 3 次退避重试                                                         |
| 空 `role=alert` 视为致命（灵感 v4.3.2.4）                     | 占位容器让账号以空原因失败                      | 空文本只记 debug                                                               |
| 验证器代码页被判成 `OTP_CODE_ENTRY`（Issue #1 续）            | 页面上有 `otc` 却从不填 TOTP，20 多秒后快速失败 | 按副标题判 `2FA_TOTP`，OTP 分支也先尝试 TOTP                                   |
| 国区 bundle 缺 `reportActivity`（灵感 PR #58 / issue #79）    | 每日任务整段跳过、当天 0 分                     | api 模式回退 `dapi/me/activities`（type 101 + offerid），国区账号 3 项实测 +30 |

验证脚本：`npm run verify:login-dom` 新增「验证器代码页」用例（判定应为 `2FA_TOTP`），
`npm test` 新增 `test/checkin.test.cjs`。

### ch.8：登录流程健壮性（[Issue #1](https://github.com/zPan2327/Microsoft-Rewards-Script-Ch/issues/1)）

这条链路上的缺陷**全部继承自上游 v5**（`Login.ts` / `RecoveryEmailLogin.ts` / `Totp2FALogin.ts` 与上游逐字节相同）：

| 缺陷                                                                                                   | 表现                                                                  | ch.8 处理                                         |
| ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------- | ------------------------------------------------- |
| 备用邮箱页只认 `proof-confirmation` 容器                                                               | 判成 `EMAIL_INPUT`，主邮箱被填进验证框 → 微软报「备选电子邮件不匹配」 | 改为「非账号框的邮箱框」+「副标题掩码提示」双特征 |
| 账号框填充含通用 `input[type="email"]`                                                                 | 同上，是填错框的直接原因                                              | 收窄为 `input#usernameEntry:visible`              |
| 登录页是 SPA，切视图不改 URL                                                                           | 过渡期重复提交邮箱                                                    | 提交后等待状态真正离开 `EMAIL_INPUT`              |
| 验证码页无访问次数上限                                                                                 | 在 OTP 页与邮箱页之间空转到 25 轮才报 `Login timeout`                 | 第 3 次出现即快速失败并说明原因                   |
| TOTP 输入框只等 500ms（上游 [#651](https://github.com/TheNetsky/Microsoft-Rewards-Script/issues/651)） | 动画期验证码填进隐藏的 `otc` 域，配了 `totpSecret` 的账号随机失败     | 等待改为 10s                                      |

> **仍需注意**：若账号被微软强制要求邮箱验证码（落到 `OTP_CODE_ENTRY`），脚本没有读信能力，后台 / Docker 下会以明确日志失败，不再空转。这类账号请配 `totpSecret` 走身份验证器，见下文「账号被要求输入邮箱验证码？」。

验证脚本：`npm run verify:login-dom` —— 用复刻 DOM + 真实 Chromium 跑上面 5 种页面形态，不依赖账号；
设置 `UPSTREAM_DIR=/path/to/upstream-v5` 可同时输出上游判定做对比。

**没有移植**的两项（因为上游 v5 已自行修好，移植会制造冲突）：

- 早期在 v4 分支上的「配置写入不落盘」修复：v5 的 `scripts/lib/projectFiles.cjs` 中 `writeJsonAtomic` 已经先做 `fs.realpathSync`，软链接场景天然正确。
- 补丁版的「flyout 兜底永久降级」：v5 已把 `getDashboardData()` 重写为 `userinfo → flyout` 的线性尝试，每次尝试都有独立 deadline，不存在"一次失败污染整轮"的开关。

---

## v5.0.0-ch.4：修掉两个国内环境的真问题

上游 v5 重构动作很大，随之带来两处只在「中国大陆网络 + 中国区账号」下才暴露的问题，ch.4 一并修掉。

### 1. 桌面搜索必然超时（每天每账号损失 60 分）

大陆出口访问 `www.bing.com` 会被 **302 重定向到 `cn.bing.com`**。上游把「是否已进入搜索结果页」写死成
`url.origin === 'https://www.bing.com'`，重定向后 origin 变成 `https://cn.bing.com`，条件永远不成立，
于是一次搜索要等满 `globalTimeout`（50 秒）才超时，再重试 5 次：

```text
warn  SEARCH-BING  Search attempt 1/5 failed; reloading Bing before retry
      | query="伞兵对青稚说我没蛐蛐" | page.waitForURL: Timeout 45120ms exceeded.
```

| 指标         | 修复前（ch.3）                | 修复后（ch.4）             |
| ------------ | ----------------------------- | -------------------------- |
| 结果页判定   | `url.origin === www.bing.com` | `isBingHost(url.hostname)` |
| 单次搜索耗时 | 45120 ms 起（等满超时）       | 约 0.5 s                   |
| 每账号每日   | 5 次重试后判定失败，60 分全丢 | 正常计数、按次记分         |
| 附带损耗     | 每次重试都重新 goto 首页      | 不再重复导航               |

实测（容器内 `patchright` + 真实网络）：请求 `https://www.bing.com` → 落地 `https://cn.bing.com/` →
输入查询词回车 → `submitSearch` **529 ms 通过**，`#b_results` 正常渲染，搜索计数器随记分推进。

真实跑批（容器 ch.4，2026-11-06 18:12）：

```text
18:12:29 INFO  [SEARCH-BING] Searching | search=1 | query="要求新娘借婚房酒店已致歉拒绝退款"
18:13:01 WARN  [SEARCH-RANDOM-CLICK] Skipped optional result visit | page.waitForURL: Timeout 5000ms
18:13:01 INFO  [SEARCH-DELAY] Waiting before next search | waitMs=633319
```

第 1 次搜索**没有**出现 `Search attempt 1/5 failed`，直接进入下一次搜索。其中 `SEARCH-RANDOM-CLICK`
是「随机点击结果」这个可选动作：结果链接在新标签页打开、主页面地址不变，所以固定等 5 秒后跳过，
只影响 5 秒耗时，不影响记分。

> **关键点：没有把网址改成 `cn.bing.com`。** 跳转目标由微软按访问者 IP 决定，写死任何一侧都会在另一种网络下失效；
> 改的是判定条件——只要仍属 `bing.com` 家族、路径是 `/search`、查询词对得上，就算搜完。

### 2. 移动搜索配额「完成状态未确认」（口径问题，不是故障）

`/api/getuserinfo` 返回的 `counters` 只有 `pcSearch` / `activityAndQuiz` / `dailyPoint`，**没有 `mobileSearch`**：
中国区账号本来就没有「移动搜索赚积分」这项活动。上游把「字段缺失」和「字段异常」都记成 `unconfirmed`，
于是每天把整个账户标成「部分完成」。

ch.4 起：`counters.mobileSearch === undefined` 记为 `skipped`（`offer-not-present`），日志显示
`Mobile search quota | unavailable (skipped)`，不再计入未完成项；字段存在但数值异常时仍按原逻辑记 `unconfirmed`。

真实跑批里这一行已从 WARN 变成 INFO：`移动端搜索配额 | 不可用（已跳过） | 获得积分：0`
（面板 `v2.2.0-i18n.12` 渲染），账户结束时也不再把它列进「部分完成」的原因。

> 两条改动的逐文件说明见 [PATCHES.md](PATCHES.md) 第 11、12 节，版本记录见 [CHANGELOG.md](CHANGELOG.md)。

---

## 快速开始

### 环境要求

- **Node.js 24 或更高**（`package.json` 的 `engines` 会在启动时校验，低于 24 会直接退出）
- Windows / Linux / macOS 均可；Docker 方式最省事

### 方式一：Docker（推荐）

```bash
cp env.example .env          # 填入 ACCOUNT_1_EMAIL / ACCOUNT_1_PASSWORD
cp config.example.json config/config.json

docker compose up -d --build
docker compose logs -f
```

不想自己构建的话，可以直接用已发布的镜像（由 GitHub Actions 在每次发版时构建）：

```bash
docker pull ghcr.io/zpan2327/microsoft-rewards-script-v5:5.0.0-ch.10
```

把 `compose.yaml` 里的 `build:` 段换成镜像即可：

```yaml
services:
    microsoft-rewards-script:
        image: ghcr.io/zpan2327/microsoft-rewards-script-v5:5.0.0-ch.10
        # 其余保持不变
```

国内网络下构建 npm 依赖可能很慢，可指定镜像源：

```bash
NPM_REGISTRY=https://registry.npmmirror.com docker compose up -d --build
```

> `config/`、`sessions/`、`diagnostics/` 都是挂载卷，重建容器不丢数据。
> 若 `patchright install chromium` 阶段卡住，给 Docker 配置代理，或先在宿主机执行一次 `npm run install:browser` 再构建。

### 方式二：Windows 本地运行

```powershell
npm ci
npm run install:browser
npm run build
Copy-Item env.example .env
Copy-Item config.example.json config.json
npm start
```

`config.json` 修改后需重新 `npm run build` 再启动（Docker 下改为 `docker compose up -d --build`）。

### 多账户

在 `.env` 里追加编号块即可，编号可以不连续：

```ini
ACCOUNT_1_EMAIL=first@example.com
ACCOUNT_1_PASSWORD=...
ACCOUNT_1_GEO_LOCALE=CN
ACCOUNT_1_LANG_CODE=zh-CN

ACCOUNT_2_EMAIL=second@example.com
ACCOUNT_2_PASSWORD=...
ACCOUNT_2_GEO_LOCALE=CN
ACCOUNT_2_LANG_CODE=zh-CN
```

每个账户支持独立代理（`ACCOUNT_N_PROXY_*`）、TOTP（`ACCOUNT_N_TOTP_SECRET`）、指纹持久化（`ACCOUNT_N_SAVE_FINGERPRINT_*`）。

---

## 配置重点

完整配置项见上游 [docs/usage.md](docs/usage.md)（英文），国内相关部分如下。

### 1. 查询词来源

```json
"searchSettings": {
    "queryEngines": ["china", "local"],
    "chinaApi": { "appkey": "" }
}
```

- `china`：中国热搜（百度/头条/抖音/微博/知乎）。**免费档有限流**，命中后会返回 403「请求过于频繁」；
  到 <https://gmya.net> 申请 appkey 填入 `chinaApi.appkey`（或环境变量 `CONFIG_CHINA_API_APPKEY`）即可解除。
- `local`：本地中文词库（`src/data/search-queries.json` 的 `zh` 段）。

实现要点（`src/rewards/shared/query/QuerySources.ts`）：

- 源顺序每次随机打散，打散后多样性更好、也更难被单一站点限流；
- 有 appkey：并行取 2 个源；无 appkey：只取 1 个源，并在请求之间插入 1.2–2.5 秒随机退避；
- 命中限流后对后续源做 1.5× 指数退避；
- 首选源全部失败时按顺序尝试备用源，拿到数据即停；
- 全部失败只告警、不抛异常，自动回落到其它查询引擎。

### 2. 微信推送

```json
"webhook": {
    "pushplus": {
        "enabled": true,
        "token": "你的 pushplus token",
        "title": "微软奖励脚本",
        "template": "markdown"
    },
    "serverchan": {
        "enabled": true,
        "sendKey": "SCT...",
        "title": "微软奖励脚本"
    }
}
```

两个渠道可同时开启，也可用环境变量：`CONFIG_PUSHPLUS_ENABLED` / `CONFIG_PUSHPLUS_TOKEN` /
`CONFIG_SERVERCHAN_ENABLED` / `CONFIG_SERVERCHAN_SENDKEY`。

> 默认配置下所有日志级别都会被推送（上游行为）。如果只想收到结果，建议开启 Webhook 过滤：
>
> ```json
> "webhookLogFilter": { "enabled": true, "mode": "whitelist", "keywords": ["摘要", "RUN-END", "ERROR"] }
> ```

### 3. 国内默认值

`config.example.json` 用的是**保守档**：搜索间隔 6–12 分钟、串行搜索、随机滚动与随机点击、超时放 50 秒。
这样单账户一轮会比上游默认（30 秒–1 分钟间隔）慢很多，但风控特征更接近真人。
想跑快就改 `searchSettings.searchDelay` / `readDelay` / `parallelSearching`。

代码内置默认值（`src/config/Defaults.ts`）只改了查询源为 `["china", "local"]`，其余时序保持上游，
便于对照上游文档排查问题。

---

## 中文日志的范围（重要）

上游 v5 的日志分散在 200+ 个源文件里，逐条翻译既不可能长期跟上上游，也会让 `grep` 上游文档失效。
本版采取**关键路径中文化**：

- 每轮结束额外输出 `RUN-END-摘要`：状态、账户数、获得积分、运行前后余额、耗时；
- 每个账户结束额外输出 `ACCOUNT-END-摘要`：状态、积分、余额、用时、任务完成统计、失败原因；
- 中国热搜相关的日志（`SEARCH-CHINA`）为英文结构 + 明确字段，便于定位限流；
- 推送标题默认中文。

其余任务级日志保持英文。如果你需要更彻底的中文化，可以在 `consoleLogFilter` / `webhookLogFilter`
里按需筛选，或直接改 `Logger` 调用点——但请注意这会让后续同步上游产生冲突。

---

## 配套仪表盘（推荐）

脚本侧保持英文原文，是刻意的设计：`lib/parser.js` 与各处日志解析都按英文正则匹配，
在**展示层**翻译才不会破坏解析。因此任务级日志的中文化由配套仪表盘完成：

> **[zPan2327/rewards-dashboard-i18n](https://github.com/zPan2327/rewards-dashboard-i18n)** —
> 本仓库的**官方配套仪表盘**（简体中文 / i18n 版）
>
> 日志正文与标题在界面上实时中文化（短语 + 字段名 + 枚举值字典，从机器人源码建库，
> 源码覆盖率 **日志 97% / 错误 92%**，未命中原样回退），另含统一词表消除同词异译；
> 双语可切换：English 模式不出中文、简体中文模式不出英文。
> 数据层（`message` 字段、CSV 导出、parser）仍是英文原文，可直接复制到 issue 里排查。

界面预览（脚本 `5.0.0-ch.10` 的界面与 ch.7 一致，故沿用 ch.7 实机截图 + 面板 `v2.2.0-i18n.12`；深色模式 / 简体中文，账号均为 `ACCOUNT_N` 脱敏）：

![账号页：批量运行、展开状态与活动状态](./docs/images/dashboard-accounts.png)

![实时日志：界面中文、数据层英文，可按级别与关键词过滤](./docs/images/dashboard-logs.png)

两个仓库**配套使用**。版本对应关系：脚本 `5.0.0-ch.10` ↔ 面板 `v2.2.0-i18n.12`
（ch.8 只改登录流程，未新增/改动日志文案，面板沿用 ch.7 对应的版本）；逐版本记录见 [CHANGELOG.md](./CHANGELOG.md)。
仪表盘侧的改动清单见 [rewards-dashboard-i18n 的发布说明](https://github.com/zPan2327/rewards-dashboard-i18n/releases)。

---

## 目录结构（相对上游的变化）

```
src/
  config/                         # + chinaApi、pushplus、serverchan 的类型/默认值/校验/环境变量
  logging/
    PushPlus.ts                   # 新增
    ServerChan.ts                 # 新增
    RunSummaryZh.ts               # 新增：中文摘要文案
    Notifications.ts              # 接入两个新渠道
    Logger.ts                     # 修复 hasWebhook 未包含新渠道的问题
  rewards/shared/query/
    QuerySources.ts               # + getChinaHotTopics()、ChinaApiRateLimitError
    QueryEngine.ts                # + china 处理器
  rewards/shared/data/
    AccountData.ts                # + 旧版 getuserinfo 剔除 _U cookie
  data/search-queries.json        # + zh 词库
config.example.json               # 国内保守档 + 新渠道
env.example                       # 中文注释 + 新环境变量
compose.yaml                      # TZ=Asia/Shanghai、NPM_REGISTRY、国内开关示例
Dockerfile                        # + NPM_REGISTRY 构建参数
```

---

## 验证范围（请务必阅读）

已在真实机器上验证（Linux x86_64，Node **v24.21.0**，Docker **28.5.2** / Compose v2.40.3）：

- ✅ `npm ci` + `npm run build` + `npm run check:api` + `npm run lint` + `npm run format:check` + `npm test` 全部通过
- ✅ `docker build` 成功：Node 24 builder 内编译、`NPM_REGISTRY` 生效、Chromium headless shell（120 MiB）下载并打包
- ✅ `docker compose config` 校验通过（含 `env_file` 长语法与 `NPM_REGISTRY` 构建参数）
- ✅ 容器内 `validateConfig(config.example.json)`：`china` / `chinaApi` / `pushplus` / `serverchan` 均保留，0 条 warning
- ✅ 容器内走真实网络调用 `getChinaHotTopics()`：**50 条热搜、682 ms**
- ✅ 容器内由 entrypoint 生成 `config/config.json`：确认新字段全部落盘（`queryEngines: ["china","local"]`、`chinaApi`、`pushplus`、`serverchan`）
- ✅ Control API `/health` 返回 `{"ok":true,"version":"5.0.0-ch.10",...}`
- ✅ 容器内 `patchright` 真实网络复现 `www.bing.com` → `cn.bing.com` 跳转；修复后 `submitSearch` **529 ms 通过**（修复前 45120 ms 超时）
- ✅ 容器内直连 `/api/getuserinfo`：确认 `counters` 无 `mobileSearch`，ch.4 记为 `unavailable (skipped)`
- ✅ `getChinaHotTopics()` 单元测试 7 项全通过（`npm test`，< 200 ms）

**未做**：真实账号登录与任务执行（需要可用的微软账号）。首次运行请先盯一遍日志。

### 单元测试

```bash
npm run build   # 测试针对 dist/ 运行，必须先编译
npm test        # 或 npm run test:china
```

`test/china-source.test.cjs` 覆盖中国热搜源的关键行为：URL 构造（有无 appkey）、appkey 裁剪、
跨源去重、403 限流后回落备用源、全部源失败返回空数组不抛异常、响应结构异常时按空处理、
标题清洗与来源标记。CI 会在 `build` 之后自动执行。

测试过程中发现并已修正的一个部署风险：上游 compose 使用 `image: microsoft-rewards-script:china` 与
`container_name: microsoft-rewards-script`，如果本机已在跑 V4-china，`docker compose up` 会覆盖它的镜像标签。
本仓库已改为 `microsoft-rewards-script:v5-china` / `microsoft-rewards-script-v5`。

如果你的账号仍在**旧版 Bing Rewards 面板**，本版（与上游 v5 一样）不适用。

---

## 常见问题

**启动即退出，提示 Node 版本不满足？**
`Validator.checkNodeVersion()` 会强制 `engines: >=24`。升级 Node，或在 Docker 内运行。

**热搜一直拿不到？**
先看日志里的 `SEARCH-CHINA`。出现 `rate limited` 就是免费档限流，去申请 appkey；出现超时多半是网络不通，
检查 `proxy.queryEngine` 是否要让查询源走代理。

**微信收不到推送？**
确认 `XX.enabled=true` 且 token/sendKey 非空；`webhookLogFilter` 若开启白名单，关键词必须能匹配到内容。

**改配置后不生效（Docker）？**
`compose.yaml` 里的 `CONFIG_*` 每次启动都会覆盖 `config/config.json`。用面板改配置时，请不要在 compose 里设置同名项。

**登录被要求输入邮箱验证码？**
这是微软对账号侧的强制验证，脚本不会去读邮箱（本仓库不提供收码能力），落到 `OTP_CODE_ENTRY` 会直接失败并写明原因。
该账号应改用身份验证器：account.live.com → 安全 → 高级安全选项 → 添加「身份验证器应用」，把给出的 32 位
Base32 密钥填进 `ACCOUNT_N_TOTP_SECRET`（去掉空格，保持大小写），脚本会在验证码页自动生成并填入 6 位码。
无法绑定身份验证器的账号，只能在常用网络手动登录一次（`npm run manual-login`），再把生成的 `sessions/` 挂进容器复用。

**能和旧的 V4-china 实例并存吗？**
可以，但**必须改名字**。`compose.yaml` 里已经用 `image: microsoft-rewards-script:v5-china` 和
`container_name: microsoft-rewards-script-v5`，不要改回 `microsoft-rewards-script:china` /
`microsoft-rewards-script`——否则会覆盖你现有实例的镜像标签，或在启动时报容器名冲突。
两套实例的 `config/`、`sessions/` 也必须放在不同目录。

**能直接套用中文版 v4 的 `config.json` 吗？**
不能。v5 有 `rewardsMode`、`taskDelay` 等新键，且 `experimental.apiSearch` / `apiSearchOnBing` 已被上游标记为废弃
（搜索传输方式改由 `rewardsMode` 决定），旧配置会被校验器逐项告警并回退。

---

## 上游与致谢

- **上游项目**：[TheNetsky/Microsoft-Rewards-Script](https://github.com/TheNetsky/Microsoft-Rewards-Script)
  （GPL-3.0，作者 Netsky）—— 本项目直接基于其 `v5` 分支 / 5.0.0。
- **灵感来源**：[chiihero/Microsoft-Rewards-Script](https://github.com/chiihero/Microsoft-Rewards-Script)
  —— 国内本地化思路、gmya.net 热搜接口契约、PushPlus / Server酱 渠道设计参考。

本项目仅做架构对齐与国内适配，未改变上游的任务执行逻辑。

## 免责声明

使用自动化脚本操作 Microsoft Rewards **可能导致账号被限制或封禁**。本项目仅供学习与自动化技术研究，
作者不对任何账号处罚承担责任。使用前请自行评估风险，并遵守 Microsoft 服务条款。
