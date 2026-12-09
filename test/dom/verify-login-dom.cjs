'use strict'

/**
 * 登录页 DOM 行为对比探针（不依赖微软账号）。
 *
 * 在复刻的登录页 DOM 上跑「检测器判定」和「填充目标解析」，回答两个问题：
 *   1. 备用邮箱 / 验证码页是否被判成 EMAIL_INPUT（Issue #1 的误判成因）
 *   2. EmailLogin / RecoveryEmailLogin 的填充是否落到正确的输入框
 *
 * 跑法：
 *   npm run build && npm run verify:login-dom      # 只跑本仓库
 *   UPSTREAM_DIR=/path/to/upstream-v5 npm run verify:login-dom   # 同时对比上游
 *
 * 夹具是手写的复刻 DOM，只保留与登录状态判定相关的结构与文案，
 * 不含任何真实账号信息。
 */

const path = require('node:path')
const { existsSync } = require('node:fs')
const { pathToFileURL } = require('node:url')

const ROOT = path.resolve(__dirname, '..', '..')
const FIXTURE_DIR = path.join(__dirname, 'fixtures')

require('ts-node').register({
    transpileOnly: true,
    compilerOptions: { module: 'commonjs', target: 'es2022', esModuleInterop: true }
})

const { chromium } = require('patchright')
const { LoginStateDetector } = require(path.join(ROOT, 'src', 'browser', 'auth', 'LoginStateDetector.ts'))

// 上游源码目录（可选）：默认取仓库旁边的 upstream/，也可用 UPSTREAM_DIR 指定
const UPSTREAM_DIR = process.env.UPSTREAM_DIR || path.join(ROOT, '..', 'upstream')
const upstreamDetectorPath = path.join(UPSTREAM_DIR, 'src', 'browser', 'auth', 'LoginStateDetector.ts')
const hasUpstream = existsSync(upstreamDetectorPath)
const UpstreamDetector = hasUpstream ? require(upstreamDetectorPath).LoginStateDetector : null

// 检测器只用到 bot.signal.throwIfAborted() 与 bot.utils.wait()
const fakeBot = {
    signal: { throwIfAborted() {} },
    utils: { wait: () => new Promise(resolve => setTimeout(resolve, 1)) }
}

const FIXTURES = [
    { file: 'username.html', case: '账号输入页（正常）' },
    { file: 'password.html', case: '输入密码页（正常，回归）' },
    { file: 'proof-reused-id.html', case: '备用邮箱页：复用 #usernameEntry（Issue #1 账号 1）' },
    { file: 'proof-dedicated-id.html', case: '备用邮箱页：专用 id + 旧视图残留（上游 #651）' },
    { file: 'otp-code.html', case: '邮箱验证码页（Issue #1 账号 2 卡死处）' },
    { file: 'authenticator-code.html', case: '验证器代码页（codeEntry + otc，副标题点名 Authenticator）' }
]

// 填充策略对比：上游 / ch.7（修复前）/ 本版
// 账号邮箱用占位值 account@example.com，备用邮箱用 recovery@example.com
const FILL_STRATEGIES = [
    { label: '上游 v5', mode: 'email', selector: 'input[type="email"]:visible' },
    { label: 'ch.7 修复前', mode: 'email', selector: ':is(input#usernameEntry, input[type="email"]):visible' },
    { label: '本版账号框', mode: 'email', selector: 'input#usernameEntry:visible' },
    { label: '本版备用邮箱', mode: 'recovery', selector: 'recovery-priority' }
]

// 与 RecoveryEmailLogin.resolveInput 相同的优先级顺序
const RECOVERY_PRIORITY = [
    'input#proof-confirmation-email-input, input[data-testid="proof-confirmation"], [data-testid="proof-confirmation"] input',
    'input[type="email"]:not(#usernameEntry)',
    'input[type="email"]'
]

async function resolveLocator(page, spec) {
    if (spec.selector !== 'recovery-priority') {
        return page.locator(spec.selector).first()
    }
    for (const selector of RECOVERY_PRIORITY) {
        const candidate = page.locator(`:is(${selector}):visible`).first()
        if (await candidate.count()) return candidate
    }
    return null
}

async function main() {
    const browser = await chromium.launch({ headless: true })
    const page = await browser.newPage()
    const rows = []

    if (!hasUpstream) {
        console.log(`\n[提示] 未找到上游源码（${upstreamDetectorPath}），仅输出本版判定结果。`)
        console.log('       需要对比时设置 UPSTREAM_DIR=/path/to/upstream-v5。')
    }

    for (const fixture of FIXTURES) {
        const url = pathToFileURL(path.join(FIXTURE_DIR, fixture.file)).href
        const row = { case: fixture.case, upstream: null, patched: null, fills: [] }

        // 每次检测前重新加载，避免上一次判定的副作用
        await page.goto(url)
        row.patched = (await new LoginStateDetector(fakeBot, false).detect(page)).state
        if (UpstreamDetector) {
            await page.goto(url)
            row.upstream = (await new UpstreamDetector(fakeBot, false).detect(page)).state
        }

        for (const spec of FILL_STRATEGIES) {
            await page.goto(url)
            const locator = await resolveLocator(page, spec)
            if (!locator || !(await locator.count())) {
                row.fills.push({ label: spec.label, target: '(无匹配元素)', value: null })
                continue
            }
            const kind = await locator.getAttribute('data-kind')
            let value
            try {
                await locator.fill(spec.mode === 'email' ? 'account@example.com' : 'recovery@example.com', {
                    timeout: 3000
                })
                value = await locator.inputValue()
            } catch (error) {
                value = `fill 失败: ${String(error.message).split('\n')[0]}`
            }
            row.fills.push({ label: spec.label, target: kind ?? '(无 data-kind)', value })
        }

        rows.push(row)
    }

    await browser.close()

    console.log('\n================ 检测器判定 ================')
    for (const row of rows) {
        const diff = row.upstream && row.upstream !== row.patched ? '  <== 判定不同' : ''
        console.log(`${row.case}`)
        if (row.upstream) console.log(`  上游: ${row.upstream}`)
        console.log(`  本版: ${row.patched}${diff}\n`)
    }

    console.log('================ 填充目标 ================')
    console.log('（「本版账号框」一栏只说明"若判成 EMAIL_INPUT 会填到哪"；实际流程中这些页面判为')
    console.log('  RECOVERY_EMAIL_INPUT，走的是「本版备用邮箱」那条三级优先级解析。）')
    for (const row of rows) {
        console.log(`\n${row.case}`)
        for (const fill of row.fills) {
            console.log(`  ${fill.label.padEnd(14)} -> ${String(fill.target).padEnd(18)} 填入: ${fill.value}`)
        }
    }

    // 判定：验证页必须判 RECOVERY_EMAIL_INPUT，且备用邮箱必须填进验证框
    const failures = []
    for (const row of rows) {
        if (row.case.startsWith('备用邮箱页') && row.patched !== 'RECOVERY_EMAIL_INPUT') {
            failures.push(`${row.case}: 本版判定为 ${row.patched}，应为 RECOVERY_EMAIL_INPUT`)
        }
        if (row.case.startsWith('账号输入页') && row.patched !== 'EMAIL_INPUT') {
            failures.push(`${row.case}: 本版判定为 ${row.patched}，应为 EMAIL_INPUT`)
        }
        if (row.case.startsWith('输入密码页') && row.patched !== 'PASSWORD_INPUT') {
            failures.push(`${row.case}: 本版判定为 ${row.patched}，应为 PASSWORD_INPUT`)
        }
        if (row.case.startsWith('邮箱验证码页') && row.patched !== 'OTP_CODE_ENTRY') {
            failures.push(`${row.case}: 本版判定为 ${row.patched}，应为 OTP_CODE_ENTRY（不能填 TOTP）`)
        }
        if (row.case.startsWith('验证器代码页') && row.patched !== '2FA_TOTP') {
            failures.push(`${row.case}: 本版判定为 ${row.patched}，应为 2FA_TOTP（否则永远不会填 TOTP）`)
        }
        const recovery = row.fills.find(f => f.label === '本版备用邮箱')
        if (row.case.startsWith('备用邮箱页') && recovery && recovery.value !== 'recovery@example.com') {
            failures.push(`${row.case}: 备用邮箱填入 ${recovery.value}（应填入验证框）`)
        }
    }

    console.log('')
    if (failures.length) {
        console.error('================ 断言失败 ================')
        failures.forEach(f => console.error(`  - ${f}`))
        process.exitCode = 1
        return
    }
    console.log('================ 断言通过：验证页判定与填充目标均正确 ================')
}

main().catch(error => {
    console.error(error)
    process.exit(1)
})
