import { ghostClick } from '../../GhostClick'
import { browserTimeout } from '../../BrowserTiming'
import type { Page } from 'patchright'
import * as OTPAuth from 'otpauth'
import type { LoginContext } from '../LoginContext'
import {
    canPromptForInput,
    panelPromptAllowed,
    panelWaitMode,
    getErrorMessage,
    getSubtitleMessage,
    promptInput,
    requestPanelCode,
    waitForInputResponse
} from './LoginUtils'

export class TotpLogin {
    // 验证器代码页有三种形态：旧版 OneTimeCodeViewForm、新版 data-testid="codeEntry"、
    // 以及 Fluent 的 floatingLabelInput5。全部纳入，避免页面上有输入框却判定为「找不到」。
    private readonly codeInputSelector =
        '[data-testid="codeEntry"] input, input[data-testid="codeEntry"], [data-testid="codeInputWrapper"] input, form[name="OneTimeCodeViewForm"] input[type="text"], input#floatingLabelInput5, input#otc-confirmation-input, input[name="otc"]'
    // 新版页面的「下一步」是 button[data-testid="primaryButton"] type="button"，
    // 只认 button[type="submit"] 会点不到（Issue #1 账号 1 的失败点之一）。
    private readonly submitButtonSelector =
        'button[type="submit"], input[type="submit"], button[data-testid="primaryButton"], #idSIButton9'
    private readonly maxManualSeconds = 60
    private readonly maxManualAttempts = 5

    constructor(private bot: LoginContext) {}

    private async findCodeInput(page: Page, timeout: number) {
        const inputs = page.locator(`:is(${this.codeInputSelector}):visible`)
        const found = await inputs
            .first()
            .waitFor({ state: 'visible', timeout })
            .then(() => true)
            .catch(() => false)
        return found ? inputs.first() : null
    }

    private async fillCode(page: Page, code: string): Promise<boolean> {
        try {
            this.bot.signal.throwIfAborted()
            const timeout = browserTimeout(this.bot)
            // 500ms 太短：视图切换动画期间输入框还没渲染出来，代码会被填进隐藏的
            // otc 输入框，TOTP 步骤直接失败（上游 issue #651 实测）。这里给足渲染时间。
            const input = await this.findCodeInput(page, Math.max(timeout, 10000))
            if (!input) {
                this.bot.logger.warn(this.bot.isMobile, 'LOGIN-TOTP', '验证器代码输入框未出现')
                return false
            }
            await ghostClick(page, input, timeout, this.bot.signal)
            await input.fill(code, { timeout })
            this.bot.logger.debug(this.bot.isMobile, 'LOGIN-TOTP', '已填入验证器代码')
            return true
        } catch (error) {
            this.bot.signal.throwIfAborted()
            this.bot.logger.warn(
                this.bot.isMobile,
                'LOGIN-TOTP',
                `填入验证器代码失败：${error instanceof Error ? error.message : String(error)}`
            )
            return false
        }
    }

    private async waitForResponse(page: Page, timeout: number): Promise<boolean> {
        return waitForInputResponse(page, this.codeInputSelector, timeout)
            .then(() => true)
            .catch(() => false)
    }

    // 提交顺序：先按 Enter（Fluent 表单在输入框回车即可提交），没反应再点按钮。
    // 返回错误文案；返回 null 表示页面已响应且没有报错。
    private async submitCode(page: Page): Promise<string | null> {
        await this.bot.utils.wait(300)
        const timeout = Math.min(browserTimeout(this.bot), 15000)
        const input = page.locator(`:is(${this.codeInputSelector}):visible`).first()
        if (await input.isVisible().catch(() => false)) {
            await input.press('Enter', { timeout: 2000 }).catch(() => undefined)
        }

        let responded = await this.waitForResponse(page, timeout)
        if (!responded) {
            this.bot.logger.debug(this.bot.isMobile, 'LOGIN-TOTP', '回车未触发提交，改为点击下一步按钮')
            if (await this.bot.browser.utils.click(page, this.submitButtonSelector)) {
                responded = await this.waitForResponse(page, timeout)
            }
        }

        if (!responded) throw new Error('无法提交验证器代码（页面没有响应）')
        return getErrorMessage(page)
    }

    async handle(page: Page, totpSecret?: string, accountEmail?: string): Promise<void> {
        try {
            const subtitle = await getSubtitleMessage(page)
            this.bot.logger.debug(
                this.bot.isMobile,
                'LOGIN-TOTP',
                `开始验证器代码验证 | subtitle=${subtitle ?? 'unknown'}`
            )

            if (totpSecret) {
                const code = new OTPAuth.TOTP({ secret: totpSecret, digits: 6 }).generate()
                this.bot.logger.debug(this.bot.isMobile, 'LOGIN-TOTP', '已根据密钥生成验证器代码')

                const filled = await this.fillCode(page, code)
                if (!filled) {
                    this.bot.logger.error(this.bot.isMobile, 'LOGIN-TOTP', '验证器代码输入框不可用')
                    throw new Error('TOTP input field not found')
                }

                const errorMessage = await this.submitCode(page)
                if (errorMessage) {
                    this.bot.logger.error(this.bot.isMobile, 'LOGIN-TOTP', `验证器代码被拒绝：${errorMessage}`)
                    throw new Error(`TOTP authentication failed: ${errorMessage}`)
                }

                this.bot.logger.debug(this.bot.isMobile, 'LOGIN-TOTP', '验证器代码验证通过')
                return
            }

            // 没配 totpSecret：先问面板要（浏览器里填），退而求其次才用 stdin。
            if (panelPromptAllowed(this.bot.config, accountEmail)) {
                for (let attempt = 1; attempt <= this.maxManualAttempts; attempt++) {
                    this.bot.logger.info(
                        this.bot.isMobile,
                        'LOGIN-TOTP',
                        `未配置验证器密钥，等待面板输入（第 ${attempt}/${this.maxManualAttempts} 次）`
                    )
                    const result = await requestPanelCode({
                        kind: 'totp',
                        account: accountEmail,
                        waitMode: panelWaitMode(this.bot.config)
                    })

                    if (result.status !== 'submitted' || !result.code) {
                        const reason =
                            result.status === 'cancelled'
                                ? '面板已取消输入'
                                : result.status === 'timeout'
                                  ? '等待面板输入超时'
                                  : '面板不可用'
                        this.bot.logger.warn(this.bot.isMobile, 'LOGIN-TOTP', `验证器代码未获取：${reason}`)
                        throw new Error(`TOTP code unavailable: ${result.status}`)
                    }

                    const filled = await this.fillCode(page, result.code)
                    if (!filled) {
                        this.bot.logger.error(
                            this.bot.isMobile,
                            'LOGIN-TOTP',
                            `无法填入验证器代码（第 ${attempt}/${this.maxManualAttempts} 次）`
                        )
                        if (attempt === this.maxManualAttempts) throw new Error('TOTP input field not found')
                        continue
                    }

                    const errorMessage = await this.submitCode(page)
                    if (errorMessage) {
                        this.bot.logger.warn(
                            this.bot.isMobile,
                            'LOGIN-TOTP',
                            `验证器代码被拒绝：${errorMessage}（第 ${attempt}/${this.maxManualAttempts} 次）`
                        )
                        if (attempt === this.maxManualAttempts) {
                            throw new Error(`Maximum attempts reached: ${errorMessage}`)
                        }
                        continue
                    }

                    this.bot.logger.debug(this.bot.isMobile, 'LOGIN-TOTP', '验证器代码验证通过')
                    return
                }
                throw new Error('TOTP input failed after panel attempts')
            }

            if (!canPromptForInput()) {
                throw new Error('TOTP secret is required because interactive stdin is unavailable')
            }

            this.bot.logger.info(this.bot.isMobile, 'LOGIN-TOTP', '未配置验证器密钥，等待手动输入')

            for (let attempt = 1; attempt <= this.maxManualAttempts; attempt++) {
                const code = await promptInput({
                    question: `请输入 6 位验证器代码（等待 ${this.maxManualSeconds} 秒）：`,
                    timeoutSeconds: this.maxManualSeconds,
                    validate: code => /^\d{6}$/.test(code)
                })

                if (!code || !/^\d{6}$/.test(code)) {
                    this.bot.logger.warn(
                        this.bot.isMobile,
                        'LOGIN-TOTP',
                        `代码无效或未输入（第 ${attempt}/${this.maxManualAttempts} 次） | 输入长度=${code?.length}`
                    )

                    if (attempt === this.maxManualAttempts) {
                        throw new Error('Manual TOTP input failed or timed out')
                    }
                    continue
                }

                const filled = await this.fillCode(page, code)
                if (!filled) {
                    this.bot.logger.error(
                        this.bot.isMobile,
                        'LOGIN-TOTP',
                        `无法填入验证器代码（第 ${attempt}/${this.maxManualAttempts} 次）`
                    )

                    if (attempt === this.maxManualAttempts) {
                        throw new Error('TOTP input field not found')
                    }
                    continue
                }

                const errorMessage = await this.submitCode(page)
                if (errorMessage) {
                    this.bot.logger.warn(
                        this.bot.isMobile,
                        'LOGIN-TOTP',
                        `代码不正确：${errorMessage}（第 ${attempt}/${this.maxManualAttempts} 次）`
                    )

                    if (attempt === this.maxManualAttempts) {
                        throw new Error(`Maximum attempts reached: ${errorMessage}`)
                    }
                    continue
                }

                this.bot.logger.debug(this.bot.isMobile, 'LOGIN-TOTP', '验证器代码验证通过')
                return
            }

            throw new Error(`TOTP input failed after ${this.maxManualAttempts} attempts`)
        } catch (error) {
            this.bot.logger.error(
                this.bot.isMobile,
                'LOGIN-TOTP',
                `验证器代码验证出错：${error instanceof Error ? error.message : String(error)}`
            )
            throw error
        }
    }
}
