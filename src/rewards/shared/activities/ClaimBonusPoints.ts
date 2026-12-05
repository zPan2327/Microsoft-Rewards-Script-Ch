import { pointDelta, pointValue } from '../PointAccounting'
import type { Page } from 'patchright'
import { randomUUID } from 'node:crypto'
import { BrowserTaskPage } from '../../../browser/BrowserTaskPage'
import { URLs } from '../../../constants/urls'
import { buildCookieHeader } from '../../../network/CookieUtils'
import { localeRequestHeaders } from '../../../network/RequestHeaders'
import { activityResult, activityFailure, type ActivityResult } from '../ActivityResult'
import { BaseActivity } from './BaseActivity'
import { ServerActions } from '../http/ServerActions'

export class ClaimBonusPoints extends BaseActivity {
    async run(): Promise<ActivityResult> {
        const operationId = randomUUID()
        let task: BrowserTaskPage | undefined
        try {
            const source = this.bot.activePage
            if (source && !source.isClosed()) task = await BrowserTaskPage.createRewards(source)
            const page = task?.page
            const before = await this.readClaimPage(page)
            const oldBalance = before.balance ?? this.bot.userData.currentPoints
            const expectedPoints = pointValue(before.claimable)
            this.bot.userData.currentPoints = oldBalance
            if (before.claimable === 0) {
                this.bot.logger.info(
                    this.bot.isMobile,
                    'CLAIM-BONUS-POINTS',
                    `Nothing to claim | claimablePoints=0 | pointsGained=0 | currentBalance=${oldBalance}`
                )
                return activityResult('skipped', 'no-claimable-bonus')
            }

            if (expectedPoints === null || expectedPoints <= 0) {
                this.bot.logger.warn(
                    this.bot.isMobile,
                    'CLAIM-BONUS-POINTS',
                    'Claimable bonus points could not be verified; skipping claim request'
                )
                return activityResult('unconfirmed', 'claimable-bonus-unknown')
            }

            this.bot.logger.debug(
                this.bot.isMobile,
                'CLAIM-BONUS-POINTS',
                `Starting ClaimBonusPoints | transport=api | rewardsMode=${this.bot.config.rewardsMode}` +
                    ` | claimablePoints=${before.claimable ?? 'unknown'} | claimableSource=${before.claimableSource ?? 'unknown'}` +
                    ` | currentBalance=${oldBalance}`
            )
            const backgroundActive = this.bot.accountState.backgroundRewardsActive
            const server = new ServerActions(this.bot)
            let response: { status: number; acknowledged: boolean; availablePoints: number | null } | undefined
            try {
                response = await server.reportClaimAllPoints(before.html, page)
            } catch (error) {
                this.bot.signal.throwIfAborted()
                this.bot.logger.warn(
                    this.bot.isMobile,
                    'CLAIM-BONUS-POINTS',
                    `Claim submission uncertain; verifying without resubmitting | ${String(error)}`
                )
            }

            let after: typeof before | undefined
            let verifiedBalance: number | null = response?.availablePoints ?? null
            let balanceDelta: number | null = pointDelta(oldBalance, verifiedBalance)
            const stateConfirmed = () => before.claimable !== null && before.claimable > 0 && after?.claimable === 0
            const balanceConfirmed = () => {
                if (balanceDelta === null || balanceDelta <= 0) return false
                const backgroundRewardsActive = backgroundActive || this.bot.accountState.backgroundRewardsActive
                if (expectedPoints !== null && expectedPoints > 0) {
                    if (balanceDelta < expectedPoints) return false
                    return !backgroundRewardsActive || response?.acknowledged === true || stateConfirmed()
                }
                return !backgroundRewardsActive
            }

            for (let attempt = 0; attempt < 4; attempt++) {
                if (attempt) await this.bot.utils.wait(1500)
                this.bot.signal.throwIfAborted()

                try {
                    after = await this.readClaimPage(page)
                    if (after.balance !== null) verifiedBalance = after.balance
                } catch (error) {
                    this.bot.signal.throwIfAborted()
                    this.bot.logger.warn(
                        this.bot.isMobile,
                        'CLAIM-BONUS-POINTS',
                        `Claim verification read failed | attempt=${attempt + 1} | acknowledged=${response?.acknowledged ?? false}` +
                            ` | message=${error instanceof Error ? error.message : String(error)}`
                    )
                }

                try {
                    const refreshedBalance = await this.bot.rewards.getCurrentPoints()
                    if (Number.isFinite(refreshedBalance)) verifiedBalance = refreshedBalance
                } catch (error) {
                    this.bot.signal.throwIfAborted()
                    this.bot.logger.warn(
                        this.bot.isMobile,
                        'CLAIM-BONUS-POINTS',
                        `Claim balance verification failed | attempt=${attempt + 1}` +
                            ` | message=${error instanceof Error ? error.message : String(error)}`
                    )
                }

                balanceDelta = pointDelta(oldBalance, verifiedBalance)
                this.bot.logger.debug(
                    this.bot.isMobile,
                    'CLAIM-BONUS-POINTS',
                    `Claim verification | attempt=${attempt + 1}/4 | previousBalance=${oldBalance}` +
                        ` | currentBalance=${verifiedBalance ?? 'unknown'} | balanceDelta=${balanceDelta ?? 'unknown'}` +
                        ` | claimableAfter=${after?.claimable ?? 'unknown'} | stateConfirmed=${stateConfirmed()}` +
                        ` | balanceConfirmed=${balanceConfirmed()}`
                )

                if (stateConfirmed() || balanceConfirmed()) break
            }

            const confirmedByState = stateConfirmed()
            const confirmedByBalance = balanceConfirmed()
            const confirmed = confirmedByState || confirmedByBalance
            const failed = !confirmed && response !== undefined && (response.status < 200 || response.status >= 300)
            const newBalance = verifiedBalance ?? after?.balance ?? response?.availablePoints ?? oldBalance

            let gainedPoints: number | null = null
            if (confirmedByState && expectedPoints !== null && expectedPoints > 0) gainedPoints = expectedPoints
            else if (confirmedByBalance && expectedPoints !== null && expectedPoints > 0) gainedPoints = expectedPoints
            else if (confirmedByBalance && balanceDelta !== null) gainedPoints = balanceDelta

            const pointsKnown = gainedPoints !== null
            this.bot.userData.currentPoints = newBalance

            const reason = confirmedByState
                ? 'claim-state-confirmed'
                : confirmedByBalance
                  ? 'claim-balance-confirmed'
                  : failed
                    ? 'claim-request-failed'
                    : 'claim-not-confirmed'
            const message =
                `${confirmed ? 'Completed ClaimBonusPoints' : 'Nothing claimed'}` +
                ` | status=${response?.status ?? 'unknown'} | acknowledged=${response?.acknowledged ?? false}` +
                ` | claimableBefore=${before.claimable ?? 'unknown'} | claimableAfter=${after?.claimable ?? 'unknown'}` +
                ` | previousBalance=${oldBalance} | currentBalance=${newBalance}` +
                ` | balanceDelta=${balanceDelta ?? 'unknown'} | verification=${confirmedByState ? 'claim-state' : confirmedByBalance ? 'balance' : 'unconfirmed'}` +
                ` | pointsGained=${pointsKnown ? gainedPoints : 'unknown'}`
            if (confirmed) this.bot.logger.debug(this.bot.isMobile, 'CLAIM-BONUS-POINTS', message)
            else this.bot.logger.warn(this.bot.isMobile, 'CLAIM-BONUS-POINTS', message)
            return {
                ...activityResult(
                    confirmed ? 'confirmed' : failed ? 'failed' : 'unconfirmed',
                    reason,
                    undefined,
                    gainedPoints
                ),
                operationId,
                pointsKnown,
                balanceBefore: before.balance,
                balanceAfter: verifiedBalance
            }
        } catch (error) {
            this.bot.logger.error(
                this.bot.isMobile,
                'CLAIM-BONUS-POINTS',
                `Error in claimBonusPoints | message=${error instanceof Error ? error.message : String(error)}`
            )
            return activityFailure(error)
        } finally {
            await task?.close()
        }
    }

    /**
     * The mobile /dashboard RSC payload sometimes omits `pointClaim` entirely.
     * Fall back to the Rewards user-data API, where the same value is exposed
     * through the claim banner promotion, instead of silently skipping the claim.
     */
    private async claimablePointsFromApi(): Promise<number | null> {
        try {
            const data = await this.bot.rewards.getDashboardData()
            const banner = data.dashboard.pointClaimBannerPromotion
            if (!banner) {
                // 数据源读取成功但没有领取横幅：说明服务端本次未提供可领取奖励，
                // 按 0 处理（正常跳过），不要再把它记成「无法确认/部分完成」。
                this.bot.logger.debug(
                    this.bot.isMobile,
                    'CLAIM-BONUS-POINTS',
                    `No point-claim banner in ${data.sourceInfo.source} data; treating claimable as 0`
                )
                return 0
            }

            const max = banner.pointProgressMaxKnown === false ? null : pointValue(banner.pointProgressMax)
            const progress = banner.pointProgressKnown === false ? null : pointValue(banner.pointProgress)
            let claimable = max !== null && progress !== null ? Math.max(0, max - progress) : null
            if (claimable === null) {
                for (const key of ['points', 'claimable', 'claimablePoints']) {
                    claimable = pointValue(banner.attributes?.[key])
                    if (claimable !== null) break
                }
            }
            return claimable !== null && Number.isSafeInteger(claimable) ? claimable : null
        } catch (error) {
            this.bot.signal.throwIfAborted()
            this.bot.logger.debug(
                this.bot.isMobile,
                'CLAIM-BONUS-POINTS',
                `Claimable bonus API fallback unavailable | ${error instanceof Error ? error.message : String(error)}`
            )
            return null
        }
    }

    private async readClaimPage(page?: Page) {
        const url = URLs.rewards.dashboard
        const response = await this.bot.requestClient.request<string>(
            {
                url,
                method: 'GET',
                responseType: 'text',
                pageOwnership: 'own',
                headers: {
                    ...localeRequestHeaders(this.bot.accountLocale.acceptLanguage),
                    'Cache-Control': 'no-cache',
                    Referer: url,
                    Cookie: buildCookieHeader(this.bot.sessionState.getCachedCookies(undefined, url))
                },
                allowNodeFallback: this.bot.mode.allowClosedBrowserHttp
            },
            page
        )
        if (response.via !== 'in-page')
            await this.bot.sessionState.applyResponseCookies(url, response.headers['set-cookie'])
        if (response.status < 200 || response.status >= 300)
            throw new Error(`Claim state request failed | status=${response?.status ?? 'unknown'}`)

        let claimable = this.bot.pageParser.claimablePointsFromPayload(response.data)
        let claimableSource = claimable === null ? null : 'dashboard-payload'
        if (claimable === null) {
            const fallback = await this.claimablePointsFromApi()
            if (fallback !== null) {
                claimable = fallback
                claimableSource = 'rewards-api'
                this.bot.logger.debug(
                    this.bot.isMobile,
                    'CLAIM-BONUS-POINTS',
                    `Claimable bonus resolved from API fallback | claimablePoints=${fallback}`
                )
            }
        }
        return {
            html: response.data,
            claimable,
            claimableSource,
            balance: this.bot.pageParser.availablePointsFromPayload(response.data)
        }
    }
}
