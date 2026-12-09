import type { Page } from 'patchright'
import type { BotContext } from '../../core/BotContext'

export type LoginState =
    | 'EMAIL_INPUT'
    | 'PASSWORD_INPUT'
    | 'FOOTER_ACTION'
    | 'SIGN_IN_METHOD_PICKER'
    | 'PASSKEY_ERROR'
    | 'PASSKEY_VIDEO'
    | 'KMSI_PROMPT'
    | 'LOGGED_IN'
    | 'EMAIL_VERIFICATION_INPUT'
    | 'RECOVERY_EMAIL_INPUT'
    | 'ACCOUNT_LOCKED'
    | 'ERROR_ALERT'
    | '2FA_TOTP'
    | 'LOGIN_PASSWORDLESS'
    | 'PASSWORDLESS_SEND_CODE'
    | 'OTP_CODE_ENTRY'
    | 'PAGE_TRANSITION'
    | 'UNKNOWN'
    | 'CHROMEWEBDATA_ERROR'

export type LoginStateSnapshot = {
    state: LoginState
    url: string
}

export const LOGIN_SELECTORS = {
    primaryButton: 'button[data-testid="primaryButton"]',
    secondaryButton: 'button[data-testid="secondaryButton"]',
    footerAction: '[data-testid="viewFooter"] [role="button"]',
    loginSubtitle: '[data-testid="subtitle"], [data-testid="description"], div#oneTimeCodeDescription',
    signInTile: '[data-testid="tile"]',
    emailIconOld: 'img[data-testid="accessibleImg"][src*="picker_verify_email"]',
    passwordlessOptionOld: 'img[data-testid="accessibleImg"][src*="picker_remote_ngc"]',
    recoveryEmail: '[data-testid="proof-confirmation"]',
    emailVerificationInput: 'input#proof-confirmation-email-input',
    accountLocked: '#serviceAbuseLandingTitle',
    errorAlert: 'div[role="alert"]',
    passwordEntry: '[data-testid="passwordEntry"]',
    emailEntry: 'input#usernameEntry',
    kmsiVideo: '[data-testid="kmsiVideo"]',
    passKeyVideo: '[data-testid="biometricVideo"]',
    passKeyError: '[data-testid="registrationImg"]',
    passwordlessCheck: '[data-testid="deviceShieldCheckmarkVideo"]',
    passwordlessNumber: '[data-testid="displaySign"]',
    totpInput: 'input[name="otc"]',
    totpInputOld: 'form[name="OneTimeCodeViewForm"]',
    identityBanner: '[data-testid="identityBanner"]',
    otpCodeEntry: '[data-testid="codeEntry"]',
    backButton: '#back-button',
    bingProfile: '#id_n',
    otpInput: 'div[data-testid="codeEntry"]'
} as const

// 微软的备用邮箱/身份验证页会在副标题里给出掩码提示（`****@qq.com`，或「应以"39"开头」/「should start with」）。
// 这是不依赖 data-testid 的兜底特征：新版 Fluent 登录页上 `[data-testid="proof-confirmation"]`
// 并不一定出现在这个视图里，只按容器选择器判断会漏（issue #1）。
const ALTERNATE_EMAIL_HINT =
    /(?:以\s*[""“”'`]?[\w.*+-]{1,10}[""“”'`]?\s*开头)|(?:starts?\s+with\s+[""“”'`]?[\w.*+-]+)|(?:[\w.*+-]*\*[\w.*+-]*@)|(?:@[\w.*-]*\*)/i

/**
 * 验证器代码页与邮箱/短信验证码页的 DOM 几乎相同（都是 `codeEntry` + `input[name="otc"]`），
 * 唯一稳定的区别是副标题文案。判成 OTP_CODE_ENTRY 会一路走到「脚本读不了邮箱」，
 * 而验证器代码本来就能用 totpSecret 算出来。
 */
const AUTHENTICATOR_CODE_HINT = /authenticat|验证器|驗證器|身份验证|身份驗證|two-?factor|two-?step|双因素|雙因素|令牌/i

export class LoginStateDetector {
    constructor(
        private readonly bot: Pick<BotContext, 'signal' | 'utils'>,
        private readonly passwordlessMethodSelected: boolean
    ) {}

    async detect(page: Page): Promise<LoginStateSnapshot> {
        const deadline = Date.now() + 3000
        do {
            this.bot.signal.throwIfAborted()
            const url = page.url()
            let state: LoginState
            try {
                state = await this.detectPageState(page, new URL(url))
            } catch (error) {
                const message = error instanceof Error ? error.message : String(error)
                if (
                    page.isClosed() ||
                    !/Execution context was destroyed|Cannot find context with specified id/i.test(message)
                )
                    throw error
                state = 'PAGE_TRANSITION'
            }
            if (page.url() === url && state !== 'UNKNOWN' && state !== 'PAGE_TRANSITION') return { state, url }
            await this.bot.utils.wait(100)
        } while (Date.now() < deadline)
        return { state: 'UNKNOWN', url: page.url() }
    }

    private async detectPageState(page: Page, url: URL): Promise<LoginState> {
        const hostname = url.hostname.toLowerCase()

        if (hostname === 'chromewebdata') {
            return 'CHROMEWEBDATA_ERROR'
        }

        const controls = await page.evaluate(selectors => {
            const visible: Record<string, boolean> = {}
            const isVisible = (element: Element | null): boolean => {
                if (!element) return false
                const style = getComputedStyle(element)
                return style.visibility !== 'hidden' && style.display !== 'none' && element.getClientRects().length > 0
            }
            let footerText = ''
            let subtitleText = ''
            for (const [name, selector] of Object.entries(selectors)) {
                const element = document.querySelector<HTMLElement>(selector)
                const style = element ? getComputedStyle(element) : null
                visible[name] = Boolean(
                    element &&
                    style?.visibility !== 'hidden' &&
                    style?.display !== 'none' &&
                    element.getClientRects().length
                )
                if (name === 'footerAction') footerText = element?.innerText ?? ''
                if (name === 'loginSubtitle' && element && isVisible(element)) subtitleText = element.innerText ?? ''
            }
            // 备用邮箱/身份验证页会复用 input[type="email"]，但不会复用 id="usernameEntry"。
            // 「存在可见的 type=email 输入框且它不是账号输入框」即可确定当前不是账号输入视图（issue #1）。
            const proofEmailInput = Array.from(document.querySelectorAll<HTMLInputElement>('input[type="email"]')).some(
                element => element.id !== 'usernameEntry' && isVisible(element)
            )
            return { visible, footerText, subtitleText, proofEmailInput }
        }, LOGIN_SELECTORS)
        const isLocked = controls.visible.accountLocked
        if (page.url() !== url.href) return 'PAGE_TRANSITION'
        if (isLocked) {
            return 'ACCOUNT_LOCKED'
        }

        if (hostname === 'bing.com' || hostname.endsWith('.bing.com') || hostname === 'account.microsoft.com') {
            return 'LOGGED_IN'
        }

        // Page/state selectors are checked together; page-specific routing is resolved below by priority
        const stateChecks: Array<[string, LoginState]> = [
            [LOGIN_SELECTORS.errorAlert, 'ERROR_ALERT'],
            [LOGIN_SELECTORS.passwordEntry, 'PASSWORD_INPUT'],
            [LOGIN_SELECTORS.emailEntry, 'EMAIL_INPUT'],
            [LOGIN_SELECTORS.recoveryEmail, 'RECOVERY_EMAIL_INPUT'],
            [LOGIN_SELECTORS.emailVerificationInput, 'EMAIL_VERIFICATION_INPUT'],
            [LOGIN_SELECTORS.kmsiVideo, 'KMSI_PROMPT'],
            [LOGIN_SELECTORS.passKeyVideo, 'PASSKEY_VIDEO'],
            [LOGIN_SELECTORS.passKeyError, 'PASSKEY_ERROR'],
            [LOGIN_SELECTORS.signInTile, 'SIGN_IN_METHOD_PICKER'],
            [LOGIN_SELECTORS.passwordlessOptionOld, 'SIGN_IN_METHOD_PICKER'],
            [LOGIN_SELECTORS.emailIconOld, 'SIGN_IN_METHOD_PICKER'],
            [LOGIN_SELECTORS.passwordlessCheck, 'LOGIN_PASSWORDLESS'],
            [LOGIN_SELECTORS.passwordlessNumber, 'LOGIN_PASSWORDLESS'],
            [LOGIN_SELECTORS.totpInput, '2FA_TOTP'],
            [LOGIN_SELECTORS.totpInputOld, '2FA_TOTP'],
            [LOGIN_SELECTORS.otpCodeEntry, 'OTP_CODE_ENTRY'],
            [LOGIN_SELECTORS.otpInput, 'OTP_CODE_ENTRY']
        ]

        const visibleBySelector = new Map<string, boolean | undefined>(
            Object.entries(LOGIN_SELECTORS).map(([name, selector]) => [selector, controls.visible[name]])
        )
        const results = stateChecks.map(([selector, state]) => (visibleBySelector.get(selector) ? state : null))
        const { identityBanner, primaryButton, passwordEntry, footerAction } = controls.visible
        const footerActionText = controls.footerText

        if (page.url() !== url.href) return 'PAGE_TRANSITION'

        // Get a sign-in request - distinguish a generic methods footer from a direct email/phone fallback
        if (
            identityBanner &&
            primaryButton &&
            !passwordEntry &&
            !results.includes('2FA_TOTP') &&
            !results.includes('RECOVERY_EMAIL_INPUT') &&
            !results.includes('EMAIL_VERIFICATION_INPUT')
        ) {
            const normalizedFooterAction = footerActionText.replace(/\s+/g, ' ').trim()
            // Detect email or masked phone proof destinations without relying on localized footer text
            const footerTargetsSpecificProof =
                /[\w.+*-]+@[\w.*-]+\.[a-z]{2,}/i.test(normalizedFooterAction) ||
                /(?:\+?\d|[*xX])(?:[\d\s().*xX-]{4,})(?:\d|[*xX])/.test(normalizedFooterAction)

            if (footerAction && !footerTargetsSpecificProof && !this.passwordlessMethodSelected) {
                results.push('FOOTER_ACTION')
            } else {
                results.push('PASSWORDLESS_SEND_CODE')
            }
        }

        // 备用邮箱/身份验证视图：只认 [data-testid="proof-confirmation"] 会漏（新版 Fluent 视图不一定带这个容器，
        // 实测 issue #1 的账号 1 就漏了；上游 issue #651 确认是同一处误判）。
        // 这里接受两个不依赖该容器的信号：
        //   a) 「可见的 type=email 输入框且不是 #usernameEntry」——验证框换了 id 的情况；
        //   b) 副标题里的掩码/前缀提示（`****@qq.com`、`以"39"开头`、`starts with`）——验证框直接
        //      复用 #usernameEntry 的情况（上游 #651 描述的「页面还在动画中就切到验证页」）。
        // 出现验证码输入框时两个信号都不算，因为「已向 xxx@yy 发送代码」的 OTP 页也带掩码地址。
        const hasCodeEntry = Boolean(
            controls.visible.otpCodeEntry || controls.visible.otpInput || controls.visible.totpInput
        )
        const alternateEmailView =
            !hasCodeEntry && (controls.proofEmailInput || ALTERNATE_EMAIL_HINT.test(controls.subtitleText))
        if (alternateEmailView) {
            results.push('RECOVERY_EMAIL_INPUT')
        }

        // 新版验证器代码页：`codeEntry` 容器里放的是 `input[name="otc"]`，副标题会点名 Authenticator。
        // 这种情况必须按 TOTP 处理，否则 OTP 分支只会点 footer/返回，永远不填码（issue #1 账号 1）。
        const authenticatorCodeView =
            !alternateEmailView && controls.visible.totpInput && AUTHENTICATOR_CODE_HINT.test(controls.subtitleText)
        if (authenticatorCodeView) {
            results.push('2FA_TOTP')
        }

        let foundStates = results.filter((s): s is LoginState => s !== null)
        if (authenticatorCodeView) {
            foundStates = foundStates.filter(state => state !== 'OTP_CODE_ENTRY')
        }

        // 微软备用邮箱/邮箱验证页有时也会暴露 input#usernameEntry 或 input[type=email]，
        // 若仍按 EMAIL_INPUT 处理，Login.ts 会把主邮箱填进备用邮箱框，触发微软前端
        // 「备选电子邮件不匹配，应以 xx 开头」错误（issue #1）。
        // 只要出现验证页特征（proof-confirmation 容器或专用输入框、非账号框的 email 输入框、掩码提示），
        // 就确定性地排除 EMAIL_INPUT，交给 RECOVERY_EMAIL_INPUT / EMAIL_VERIFICATION_INPUT 流程处理。
        if (controls.visible.recoveryEmail || controls.visible.emailVerificationInput || alternateEmailView) {
            foundStates = foundStates.filter(state => state !== 'EMAIL_INPUT')
        }

        if (foundStates.length === 0) {
            return 'UNKNOWN'
        }

        if (foundStates.includes('ERROR_ALERT')) {
            if (hostname === 'login.live.com') {
                const errorIsReal = !foundStates.includes('2FA_TOTP')
                if (errorIsReal) return 'ERROR_ALERT'
            }
            foundStates = foundStates.filter(s => s !== 'ERROR_ALERT')
        }

        if (foundStates.length === 0) {
            return 'UNKNOWN'
        }

        const priorities: LoginState[] = [
            'ACCOUNT_LOCKED',
            'PASSKEY_VIDEO',
            'PASSKEY_ERROR',
            'KMSI_PROMPT',
            'LOGIN_PASSWORDLESS',
            'PASSWORD_INPUT',
            // 备用邮箱/验证页必须排在 EMAIL_INPUT 之前（上游 #651 的临时补丁也是这么调整的）：
            // 页面在动画过渡时两个视图会同时可见，此时按 EMAIL_INPUT 处理就会把主邮箱填进验证框。
            // 备用邮箱页两个状态同时可见时，优先走能用配置 recoveryEmail 自动填写的
            // RECOVERY_EMAIL_INPUT，避免落到需要交互 stdin 的 EMAIL_VERIFICATION_INPUT
            // 而在后台/Docker 环境失败（issue #1）。
            'RECOVERY_EMAIL_INPUT',
            'EMAIL_VERIFICATION_INPUT',
            'EMAIL_INPUT',
            'SIGN_IN_METHOD_PICKER',
            'OTP_CODE_ENTRY',
            'FOOTER_ACTION',
            'PASSWORDLESS_SEND_CODE',
            '2FA_TOTP'
        ]

        for (const priority of priorities) {
            if (foundStates.includes(priority)) {
                return priority
            }
        }
        return foundStates[0] ?? 'UNKNOWN'
    }
}
