import type { Page } from 'patchright'
import type { LoginContext } from '../LoginContext'
import { browserTimeout } from '../../BrowserTiming'

export class EmailLogin {
    constructor(private readonly bot: LoginContext) {}

    enterEmail(page: Page, email: string): Promise<'ok' | 'error'> {
        return this.submitField(page, 'email', email)
    }

    enterPassword(page: Page, password: string): Promise<'ok' | 'error'> {
        return this.submitField(page, 'password', password)
    }

    private async submitField(page: Page, field: 'email' | 'password', value: string): Promise<'ok' | 'error'> {
        const label = `LOGIN-ENTER-${field.toUpperCase()}`
        try {
            this.bot.signal.throwIfAborted()
            const timeout = browserTimeout(this.bot)
            // 与 LoginStateDetector 的检测口径保持一致：微软登录页的邮箱/密码框可能不带
            // type=email/password 属性，提交按钮也可能不是 type=submit。兼容新旧两种选择器。
            // 注意：密码的 data-testid="passwordEntry" 在新版微软登录页上挂在一个 <div> 容器上，
            // 直接拿它 fill 会报 "Element is not an <input>"。因此所有分支都限定为 input 元素：
            // 容器内的 input / input 自带 data-testid / 传统 input[type=password] 三种情况都覆盖。
            // 邮箱分支只认 input#usernameEntry：备用邮箱/身份验证页同样有 input[type="email"]，
            // 用通用 input[type=email] 会把主邮箱填进验证框并触发微软「备选电子邮件不匹配」（issue #1）。
            const fieldSelector =
                field === 'email'
                    ? 'input#usernameEntry:visible'
                    : ':is([data-testid="passwordEntry"] input, input[data-testid="passwordEntry"], input[type="password"]):visible'
            const input = page.locator(fieldSelector).first()
            await input.waitFor({ state: 'visible', timeout })
            await input.fill(value, { timeout })
            const submit = ':is(button[data-testid="primaryButton"], button[type="submit"]):visible'
            await page.locator(submit).first().waitFor({ state: 'visible', timeout })
            if (!(await this.bot.browser.utils.click(page, submit))) throw new Error(`Could not submit ${field}`)
            this.bot.logger.debug(this.bot.isMobile, label, `${field === 'email' ? 'Email' : 'Password'} submitted`)
            return 'ok'
        } catch (error) {
            this.bot.signal.throwIfAborted()
            this.bot.logger.error(this.bot.isMobile, label, error instanceof Error ? error : String(error))
            return 'error'
        }
    }
}
