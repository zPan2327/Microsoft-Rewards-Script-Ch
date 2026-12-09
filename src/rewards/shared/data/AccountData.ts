import { setTimeout as delay } from 'node:timers/promises'
import { HttpError, isTerminalHttpError } from '../../../network/HttpError'
import { browserTimeout } from '../../../browser/BrowserTiming'
import { mapApiDashboard, mapFlyoutDashboard } from './DashboardMapper'
import type { Cookie, Page } from 'patchright'
import type { BotContext } from '../../../core/BotContext'
import { URLs } from '../../../constants/urls'
import type { RewardsState } from '../../types/RewardsState'
import type { AccountDataSource } from '../../types/DataSource'
import { buildCookieHeader } from '../../../network/CookieUtils'
import { mergeRequestHeaders } from '../../../network/HttpClient'
import { localeRequestHeaders } from '../../../network/RequestHeaders'
import type { BrowserRequestResponse } from '../../../browser/BrowserRequestClient'
import { ServerActions } from '../http/ServerActions'
import { mergeAccountInfo } from '../parsers/NormalizeRewards'
import { accountReset } from '../AccountReset'
import { observePunchCard } from '../PunchCardProgress'

type UserDataTransport = 'node-http' | 'in-page'

/**
 * Cookies that break the legacy `/api/getuserinfo` endpoint.
 *
 * `rewards.bing.com/api/getuserinfo` (still the primary dashboard source) answers with a
 * 302 redirect to the sign-in page whenever the `_U` cookie is present, even for a healthy
 * session. The HTML sign-in page then fails the JSON parse and the run silently degrades to
 * the Bing flyout payload, where `punchCards` and `morePromotionsWithoutPromotionalItems`
 * are empty. Filtering `_U` for this single request keeps the full dashboard available;
 * the cookie is harmless for every other Bing request, so nothing else is touched.
 */
const LEGACY_DASHBOARD_BLOCKED_COOKIES = new Set(['_u'])

/**
 * 仪表盘拉取的容错参数（对齐上游 #652）。
 *
 * 单次 `getuserinfo` 卡住会吃掉整段 dashboard 预算，剩余回退通道被直接跳过，
 * 结果整轮 earn 以「数据不可用」中止。这里改成整轮重试：每轮有独立预算，
 * cookie 同步也有上限，超时就用已缓存的 cookie 先发请求。
 */
const DASHBOARD_FETCH_ROUNDS = 3
const DASHBOARD_RETRY_DELAY_MS = 2000
const COOKIE_SYNC_TIMEOUT_MS = 5000

function withoutLegacyBlockedCookies(cookies: readonly Cookie[], url: string): readonly Cookie[] {
    if (url !== URLs.rewards.userInfoApi) return cookies
    return cookies.filter(cookie => !LEGACY_DASHBOARD_BLOCKED_COOKIES.has(cookie.name.toLowerCase()))
}

export class AccountData implements AccountDataSource {
    constructor(
        private readonly bot: BotContext,
        private readonly serverActions: ServerActions
    ) {}

    reset(): void {
        this.serverActions.reset()
    }

    async bootstrap(page: Page): Promise<void> {
        await this.serverActions.bootstrap(page)
    }

    async getDashboardData(): Promise<RewardsState> {
        let lastError: unknown
        for (let round = 1; round <= DASHBOARD_FETCH_ROUNDS; round++) {
            try {
                return await this.getDashboardDataPass(round === DASHBOARD_FETCH_ROUNDS)
            } catch (error) {
                // 中止/限流/关机信号立即上抛，不参与重试
                this.bot.signal.throwIfAborted()
                lastError = error
                if (round === DASHBOARD_FETCH_ROUNDS) break
                this.bot.logger.warn(
                    this.bot.isMobile,
                    'GET-DASHBOARD-DATA',
                    `Dashboard data fetch failed; retrying | round=${round}/${DASHBOARD_FETCH_ROUNDS}` +
                        ` | message=${this.errorMessage(error)}`
                )
                await delay(DASHBOARD_RETRY_DELAY_MS, undefined, { signal: this.bot.signal })
            }
        }
        throw lastError
    }

    private async getDashboardDataPass(reportFailure = true): Promise<RewardsState> {
        const errors: unknown[] = []
        const failures: string[] = []
        const deadline = Date.now() + browserTimeout(this.bot)
        const transports: UserDataTransport[] = this.bot.activePage ? ['node-http', 'in-page'] : ['node-http']
        const attempts = transports.flatMap(via => [
            { via, url: URLs.rewards.userInfoApi, map: mapApiDashboard },
            { via, url: URLs.bing.rewardsFlyoutUserInfo, map: mapFlyoutDashboard }
        ])

        for (const [index, { via, url, map }] of attempts.entries()) {
            this.bot.signal.throwIfAborted()
            if (Date.now() >= deadline) break
            const started = Date.now()
            const attemptDeadline = started + Math.max(1, Math.floor((deadline - started) / (attempts.length - index)))
            try {
                return await this.fetchDashboard(url, map as (payload: unknown) => RewardsState, via, attemptDeadline)
            } catch (error) {
                this.bot.signal.throwIfAborted()
                errors.push(error)
                failures.push(`${via}/${new URL(url).pathname}=${this.errorMessage(error)}`)
                this.bot.logger.warn(
                    this.bot.isMobile,
                    'GET-DASHBOARD-DATA',
                    `User data source unavailable | via=${via} | path=${new URL(url).pathname}` +
                        ` | attempt=${index + 1}/${attempts.length} | elapsedMs=${Date.now() - started}` +
                        ` | remainingMs=${Math.max(0, deadline - Date.now())} | message=${this.errorMessage(error)}`
                )
            }
        }

        const message = `Rewards user data unavailable | ${failures.join(' | ')}`
        if (reportFailure) this.bot.logger.error(this.bot.isMobile, 'GET-DASHBOARD-DATA', message)
        throw new AggregateError(errors, message)
    }

    private async fetchDashboard<T>(
        url: string,
        map: (payload: T) => RewardsState,
        via: UserDataTransport,
        deadline: number
    ): Promise<RewardsState> {
        if (via === 'node-http' && this.bot.activePage) {
            // cookie 同步没有上限时，一次卡住就会耗尽本轮预算（上游 #652）。
            // 超时后用已缓存的 cookie 继续请求，同步任务留在后台完成。
            const syncTimeout = Math.min(COOKIE_SYNC_TIMEOUT_MS, Math.max(250, deadline - Date.now()))
            await Promise.race([
                this.bot.sessionState.synchronize('GET-DASHBOARD-DATA'),
                delay(syncTimeout, undefined, { signal: this.bot.signal }).then(() => false)
            ]).catch(() => false)
        }
        this.bot.signal.throwIfAborted()
        const origin = new URL(url).origin
        const headers = {
            ...localeRequestHeaders(this.bot.accountLocale.acceptLanguage),
            Accept: 'application/json',
            'Cache-Control': 'no-cache',
            Referer: `${origin}/`,
            Origin: origin,
            Cookie: buildCookieHeader(
                withoutLegacyBlockedCookies(this.bot.sessionState.getCachedCookies(undefined, url), url)
            )
        }
        let response: BrowserRequestResponse<T>
        if (via === 'node-http') {
            const httpResponse = await this.bot.sessionState.browserRequest<T>({
                url,
                method: 'GET',
                headers: mergeRequestHeaders(
                    headers,
                    this.bot.browser.userAgentManager.getRequestHeaders(this.bot.isMobile)
                ),
                responseType: 'json',
                retries: 0,
                deadline
            })
            response = { ...httpResponse, via }
            this.bot.signal.throwIfAborted()
        } else {
            response = await this.bot.requestClient.request<T>({
                url,
                method: 'GET',
                headers,
                pageOwnership: 'background',
                allowNodeFallback: false,
                timeout: Math.max(1, deadline - Date.now())
            })
        }
        this.bot.signal.throwIfAborted()
        if (response.status < 200 || response.status >= 300) {
            if (response.status === 429) this.bot.accountState.defer('Service rate limit while reading account data')
            throw new HttpError(response.status, response)
        }
        this.rejectHtmlResponse(response.data, response.status)

        const data = map(response.data)
        data.account = mergeAccountInfo(data.account, this.bot.reactSnapshot?.account)
        data.dashboard.userStatus.level ??= data.account.level
        this.bot.userData.currentPoints = data.dashboard.userStatus.availablePoints
        this.bot.accountState.observe(data, this.bot.config)
        this.bot.userData.initialPoints = this.bot.accountState.initialBalance!
        for (const card of data.dashboard.punchCards) {
            const parent = card.parentPromotion
            observePunchCard(
                this.bot,
                parent,
                card.childPromotions.length
                    ? card.childPromotions.map(child => ({
                          complete: child.complete,
                          locked: child.exclusiveLockedFeatureStatus.toLowerCase() === 'locked'
                      }))
                    : undefined,
                parent
            )
        }
        this.bot.logger.event(
            this.bot.isMobile,
            'ACCOUNT-INFO',
            `Account information observed | level=${data.account.level} | pointsProgress=${data.account.pointsProgress}` +
                ` | pointsRemaining=${data.account.pointsRemaining} | lifetimeEarn=${data.account.lifetimeEarn}`,
            {
                kind: 'account-info',
                ...data.account,
                ...accountReset(this.bot.reactSnapshot?.streaks ?? [], this.bot.userData.timezone)
            }
        )
        this.bot.logger.event(
            this.bot.isMobile,
            'ACCOUNT-BALANCE',
            `Account balance observed | currentBalance=${data.dashboard.userStatus.availablePoints} | initialPoints=${this.bot.userData.initialPoints}`,
            {
                kind: 'balance',
                currentBalance: data.dashboard.userStatus.availablePoints,
                initialPoints: this.bot.userData.initialPoints
            }
        )
        const missingWarnings = data.sourceInfo.missingSections.includes('userWarnings')
        this.bot.logger.debug(
            this.bot.isMobile,
            'GET-DASHBOARD-DATA',
            `User data received | source=${data.sourceInfo.source} | via=${response.via} | session=${this.bot.isMobile ? 'mobile' : 'desktop'}` +
                ` | currentBalance=${data.dashboard.userStatus.availablePoints}` +
                ` | warnings=${data.dashboard.userWarnings.map(warning => warning.name).join(',') || (missingWarnings ? 'unavailable' : 'none')}`
        )
        return data
    }

    private rejectHtmlResponse(data: unknown, status: number): void {
        if (typeof data !== 'string') return
        const isSignIn =
            /<base\b[^>]*\bhref\s*=\s*["']https:\/\/(?:login\.live\.com|login\.microsoftonline\.com|login\.windows\.net)[/"']/i.test(
                data
            ) || /<title\b[^>]*>\s*Sign in to Microsoft(?: Rewards| account)?\s*<\/title>/i.test(data)
        if (isSignIn) {
            throw new Error(
                'Microsoft sign-in HTML returned instead of user data JSON; the request has no authenticated Rewards session'
            )
        }
        throw new Error(`User data request returned text or HTML instead of JSON | status=${status}`)
    }

    private errorMessage(error: unknown): string {
        return error instanceof Error ? error.message : String(error)
    }

    async getPageHtml(url: string, route: string): Promise<string | null> {
        this.bot.signal.throwIfAborted()
        try {
            const finalHeaders: Record<string, string> = {
                ...localeRequestHeaders(this.bot.accountLocale.acceptLanguage),
                Cookie: buildCookieHeader(this.bot.sessionState.getCachedCookies(undefined, url)),
                Referer: URLs.rewards.referer,
                'Cache-Control': 'no-cache',
                Pragma: 'no-cache',
                Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
            }

            const response = await this.bot.requestClient.request<string>({
                url,
                method: 'GET',
                headers: finalHeaders,
                responseType: 'text',
                pageOwnership: 'observe',
                allowNodeFallback: this.bot.mode.allowClosedBrowserHttp
            })

            this.bot.signal.throwIfAborted()
            if (response.via !== 'in-page') {
                await this.bot.sessionState.applyResponseCookies(url, response.headers['set-cookie'])
            }
            if (response.status < 200 || response.status >= 300) throw new HttpError(response.status, response)
            return typeof response.data === 'string' ? response.data : null
        } catch (error) {
            this.bot.signal.throwIfAborted()
            if (isTerminalHttpError(error)) throw error
            this.bot.logger.debug(
                this.bot.isMobile,
                'EARN-SNAPSHOT',
                `Failed to fetch ${route} over http | ${error instanceof Error ? error.message : String(error)}`
            )
            return null
        }
    }
}
