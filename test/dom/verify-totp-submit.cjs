'use strict'

/* global document */ // page.evaluate 的回调在浏览器里执行，eslint 看不到这个全局

/**
 * 验证器代码页「能不能真的提交」探针（不依赖微软账号）。
 *
 * verify-login-dom 只验证「判定对不对」，本脚本验证第二步：
 * 判定为 2FA_TOTP 之后，代码能否填进输入框、能否真的提交出去。
 *
 * 覆盖三种页面行为：
 *   enter  —— 输入框回车即提交（Fluent 常见行为）
 *   button —— 回车无效，只有点「下一步」才提交（本版需要能自动回退到点击）
 *   reject —— 页面拒绝代码，必须被识别为失败而不是当成成功
 *
 * 跑法：npm run verify:totp-submit
 */

const path = require('node:path')
const { pathToFileURL } = require('node:url')

const ROOT = path.resolve(__dirname, '..', '..')
const FIXTURE = path.join(__dirname, 'fixtures', 'authenticator-code.html')

require('ts-node').register({
    transpileOnly: true,
    compilerOptions: { module: 'commonjs', target: 'es2022', esModuleInterop: true }
})

const { chromium } = require('patchright')
const { TotpLogin } = require(path.join(ROOT, 'src', 'browser', 'auth', 'methods', 'Totp2FALogin.ts'))

// 总在变化的 6 位代码被拒绝，用来验证「失败一定不会被当成成功」
const REJECT_SECRET = 'JBSWY3DPEHPK3PXP'
const GOOD_SECRET = 'JBSWY3DPEBLW64TMMQ======'

function createFakeBot() {
    const logs = []
    const record =
        level =>
        (...args) => {
            logs.push({ level, tag: args[1], message: String(args[2] ?? '') })
        }
    // ghostClick 会把这个对象当 AbortSignal 传给 Playwright，必须是真信号
    const controller = new AbortController()
    return {
        logs,
        bot: {
            isMobile: false,
            signal: controller.signal,
            config: { globalTimeout: '30sec' },
            utils: { wait: ms => new Promise(resolve => setTimeout(resolve, ms)) },
            logger: { debug: record('debug'), info: record('info'), warn: record('warn'), error: record('error') },
            browser: {
                utils: {
                    async click(page, selector) {
                        const target = page.locator(selector).first()
                        if (!(await target.count()) || !(await target.isVisible().catch(() => false))) return false
                        return target
                            .click({ timeout: 2000 })
                            .then(() => true)
                            .catch(() => false)
                    }
                }
            }
        }
    }
}

const CASES = [
    { label: '回车即提交', query: 'submit=enter', secret: GOOD_SECRET, expectFailure: false },
    { label: '只认按钮点击', query: 'submit=button', secret: GOOD_SECRET, expectFailure: false },
    { label: '页面拒绝代码', query: 'submit=enter&expect=000000', secret: REJECT_SECRET, expectFailure: true }
]

async function main() {
    const browser = await chromium.launch({ headless: true })
    const page = await browser.newPage()
    const failures = []

    for (const testCase of CASES) {
        const { bot, logs } = createFakeBot()
        const url = `${pathToFileURL(FIXTURE).href}?${testCase.query}`
        await page.goto(url)
        await page.waitForLoadState('domcontentloaded')

        let threw = null
        try {
            await new TotpLogin(bot).handle(page, testCase.secret)
        } catch (error) {
            threw = error instanceof Error ? error.message : String(error)
        }

        const state = await page.evaluate(() => ({
            submitCount: Number(document.body.dataset.submitCount) || 0,
            submittedCode: document.body.dataset.submittedCode || null,
            lastResult: document.body.dataset.lastResult || null,
            alert: document.querySelector('div[role="alert"]')?.textContent?.trim() || null,
            codeEntryLeft: Boolean(document.querySelector('[data-testid="codeEntry"]'))
        }))

        const failed = Boolean(threw)
        const ok = failed === testCase.expectFailure
        console.log(`\n${testCase.label}`)
        console.log(
            `  提交次数: ${state.submitCount} | 页面收到代码: ${state.submittedCode ?? '(无)'} | 页面判定: ${state.lastResult ?? '(无)'}`
        )
        console.log(`  代码框已消失: ${state.codeEntryLeft ? '否' : '是'} | 页面报错: ${state.alert ?? '(无)'}`)
        console.log(`  结果: ${failed ? `抛出「${threw}」` : '判定成功'}`)
        if (!ok) {
            failures.push(
                `${testCase.label}: 期望${testCase.expectFailure ? '失败' : '成功'}，实际${failed ? '失败' : '成功'}`
            )
        }
        if (!testCase.expectFailure && (state.lastResult !== 'accepted' || state.submitCount < 1)) {
            failures.push(`${testCase.label}: 页面没有收到有效提交 -> ${JSON.stringify(state)}`)
        }
        if (testCase.expectFailure && failed && !String(threw).includes('TOTP authentication failed')) {
            failures.push(`${testCase.label}: 抛错没有走「页面报错」分支 -> ${threw}`)
        }
        const errorLogs = logs.filter(entry => entry.level === 'error')
        if (!testCase.expectFailure && errorLogs.length) {
            failures.push(`${testCase.label}: 成功路径出现 error 日志 -> ${errorLogs.map(e => e.message).join('; ')}`)
        }
    }

    await browser.close()

    console.log('')
    if (failures.length) {
        console.error('================ 断言失败 ================')
        failures.forEach(item => console.error(`  - ${item}`))
        process.exitCode = 1
        return
    }
    console.log('================ 断言通过：验证器代码可填入并提交（含按钮回退与拒绝识别） ================')
}

main().catch(error => {
    console.error(error)
    process.exit(1)
})
