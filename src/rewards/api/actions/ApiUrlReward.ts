import { randomUUID } from 'node:crypto'
import {
    activityResult,
    activityFailure,
    nonReportableOfferResult,
    type ActivityResult
} from '../../shared/ActivityResult'
import { URLs } from '../../../constants/urls'
import type { BasePromotion } from '../../types/RewardsState'
import { BaseActivity } from '../../shared/activities/BaseActivity'
import { isSkippedOffer } from '../../shared/PromotionEligibility'
import { FlyoutActivityReport } from './FlyoutActivityReport'
import { OfferVerifier } from '../../shared/OfferVerifier'
import { pointValue } from '../../shared/PointAccounting'

export class ApiUrlReward extends BaseActivity {
    async run(promotion: BasePromotion): Promise<ActivityResult> {
        const offerId = promotion.offerId
        if (isSkippedOffer(offerId, promotion.destinationUrl)) {
            this.bot.logger.debug(this.bot.isMobile, 'URL-REWARD-API', `Permanently skipped offer | offerId=${offerId}`)
            return activityResult('skipped', 'offer-excluded', offerId)
        }
        const live = await this.bot.rewards.resolveOffer(offerId)
        if (!live) {
            // 国区账号经常在 dashboard 里查不到这些 offer，只能走 flyout；flyout 拿不到确认时，
            // 若还有 App token，再试一次 dapi（无序 action id 的场景大多落在这里）。
            const flyout = await this.reportThroughFlyout(promotion)
            if (flyout.status !== 'unconfirmed' || !this.dapiToken()) return flyout
            this.bot.logger.info(
                this.bot.isMobile,
                'URL-REWARD-API',
                `Offer not resolvable and flyout unconfirmed; trying dapi activities | offerId=${offerId}`
            )
            return this.reportThroughDapi(promotion, this.verifier(offerId))
        }
        if (!live.reportable) {
            this.bot.logger.debug(
                this.bot.isMobile,
                'URL-REWARD-API',
                `Offer cannot currently be reported | offerId=${offerId}`
            )
            return nonReportableOfferResult(live)
        }
        if (this.bot.config.skipNonPointTasks && live.points <= 0) {
            this.bot.logger.debug(
                this.bot.isMobile,
                'URL-REWARD-API',
                `Skipping ${offerId}: awards no points and skipNonPointTasks=true`
            )
            return activityResult('skipped', 'no-points', offerId)
        }

        const verifier = this.verifier(offerId)
        if (await verifier.capture()) return activityResult('skipped', 'already-complete', offerId)

        const actionId = this.bot.nextActions.reportActivity
        if (!actionId) {
            // 国区前端改版后 bundle 里可能没有 `reportActivity`（灵感仓库 issue #79），
            // 直接跳过会让每日任务整段归零。回退到 App 的 dapi 通道上报。
            return this.reportThroughDapi(promotion, verifier)
        }

        const oldBalance = this.bot.userData.currentPoints
        const dashboardActivityType = Number(promotion.activityType)
        const activityType =
            live.activityType ??
            (Number.isInteger(dashboardActivityType) && dashboardActivityType > 0 ? dashboardActivityType : 11)

        this.bot.logger.debug(
            this.bot.isMobile,
            'URL-REWARD-API',
            `Reporting Rewards offer | offerId=${offerId} | currentBalance=${oldBalance}`
        )

        let outcome: ActivityResult
        try {
            const result = await this.bot.rewards.reportServerAction(
                actionId,
                [
                    live.hash,
                    activityType,
                    {
                        offerid: offerId,
                        isPromotional: live.isPromotional ? true : '$undefined',
                        timezoneOffset: this.bot.userData.timezoneOffset
                    }
                ],
                {
                    url: URLs.rewards.earn,
                    referer: URLs.rewards.earn,
                    routerStateTree: this.bot.pageParser.routerStateTree('earn')
                }
            )

            if (result.availablePoints !== null) this.bot.userData.currentPoints = result.availablePoints
            outcome = {
                ...activityResult(
                    'unconfirmed',
                    result.acknowledged ? 'server-acknowledged' : 'server-not-acknowledged',
                    offerId
                ),
                pointsKnown: false
            }
            this.bot.logger.debug(
                this.bot.isMobile,
                'URL-REWARD-API',
                `Offer response | offerId=${offerId} | status=${result.status} | acknowledged=${result.acknowledged}`
            )
        } catch (error) {
            this.bot.logger.error(
                this.bot.isMobile,
                'URL-REWARD-API',
                `API offer failed | offerId=${offerId} | ${error instanceof Error ? error.message : String(error)}`
            )
            outcome = { ...activityFailure(error, offerId), pointsKnown: false }
        }

        const verified = await verifier.verify(outcome)
        const details =
            `offerId=${offerId} | pointsGained=${verified.pointsKnown === false ? 'unknown' : verified.pointsGained}` +
            ` | currentBalance=${this.bot.userData.currentPoints} | previousBalance=${oldBalance} | reason=${verified.reason}`
        if (verified.status === 'confirmed') {
            this.bot.logger.debug(this.bot.isMobile, 'URL-REWARD-API', `Completed API offer | ${details}`)
        } else {
            this.bot.logger.warn(this.bot.isMobile, 'URL-REWARD-API', `API offer was not confirmed | ${details}`)
        }
        return verified
    }

    /**
     * 走 App 的 `dapi/me/activities` 通道上报（type 101 + attributes.offerid）。
     *
     * 页面 bundle 里拿不到 `reportActivity` 时使用。凭据是登录阶段取得的
     * MBI_SSL App token，请求身份与 App 端一致（SAAndroid）。
     */
    private dapiToken(): string {
        // 桌面会话只取到 desktop token，移动会话取到 mobile token；两者都是 MBI_SSL scope，
        // dapi 的 activities 接口对哪一种都接受。
        return this.bot.accessTokens.mobile || this.bot.accessTokens.desktop
    }

    private async reportThroughDapi(promotion: BasePromotion, verifier: OfferVerifier): Promise<ActivityResult> {
        const offerId = promotion.offerId
        const token = this.dapiToken()
        if (!token) {
            this.bot.logger.warn(
                this.bot.isMobile,
                'URL-REWARD-API',
                `Skipping ${offerId}: "reportActivity" was not discovered and no App token is available`
            )
            return activityResult('unconfirmed', 'action-id-unavailable', offerId)
        }

        this.bot.logger.info(
            this.bot.isMobile,
            'URL-REWARD-API',
            `reportActivity unavailable; reporting through dapi activities | offerId=${offerId}`
        )

        const oldBalance = this.bot.userData.currentPoints
        let outcome: ActivityResult
        try {
            const submission = await this.bot.appPlatform.submitActivity(
                {
                    attributes: { offerid: offerId },
                    amount: 1,
                    type: 101,
                    risk_context: {},
                    channel: 'SAAndroid',
                    id: randomUUID(),
                    country: this.bot.userData.geoLocale
                },
                { Authorization: `Bearer ${token}` }
            )
            const response = submission.data?.response
            const gained = pointValue(response?.activity?.p)
            const duplicate = response?.isDuplicate === true
            const balance = pointValue(response?.balance)
            if (balance !== null) this.bot.userData.currentPoints = balance

            this.bot.logger.info(
                this.bot.isMobile,
                'URL-REWARD-API',
                `dapi activity reported | offerId=${offerId} | status=${submission.status}` +
                    ` | activityP=${response?.activity?.p ?? 'unknown'} | activityType=${response?.activity?.type ?? 'unknown'}` +
                    ` | isDuplicate=${duplicate} | previousBalance=${oldBalance}` +
                    ` | currentBalance=${this.bot.userData.currentPoints}`
            )

            if (gained !== null && gained > 0) {
                outcome = activityResult('confirmed', 'dapi-response-confirmed', offerId, gained)
            } else if (duplicate) {
                outcome = activityResult('skipped', 'already-complete', offerId)
            } else {
                outcome = {
                    ...activityResult('unconfirmed', 'dapi-not-confirmed', offerId),
                    pointsKnown: false
                }
            }
        } catch (error) {
            this.bot.logger.warn(
                this.bot.isMobile,
                'URL-REWARD-API',
                `dapi activity report failed | offerId=${offerId} | ${error instanceof Error ? error.message : String(error)}`
            )
            outcome = { ...activityFailure(error, offerId), pointsKnown: false }
        }

        const verified = await verifier.verify(outcome)
        const details =
            `offerId=${offerId} | pointsGained=${verified.pointsKnown === false ? 'unknown' : verified.pointsGained}` +
            ` | currentBalance=${this.bot.userData.currentPoints} | previousBalance=${oldBalance} | reason=${verified.reason}`
        this.bot.logger[verified.status === 'confirmed' ? 'debug' : 'warn'](
            this.bot.isMobile,
            'URL-REWARD-API',
            `dapi offer ${verified.status} | ${details}`
        )
        return verified
    }

    private async reportThroughFlyout(promotion: BasePromotion): Promise<ActivityResult> {
        const offerId = promotion.offerId
        if (promotion.complete) return activityResult('skipped', 'already-complete', offerId)
        const verifier = this.verifier(offerId)
        if (await verifier.capture()) return activityResult('skipped', 'already-complete', offerId)
        let outcome: ActivityResult
        let report
        try {
            report = await new FlyoutActivityReport(this.bot).report(promotion)
            outcome = activityResult(
                'unconfirmed',
                report?.accepted ? 'flyout-acknowledged' : 'flyout-not-acknowledged',
                offerId
            )
        } catch (error) {
            outcome = activityFailure(error, offerId)
        }
        const verified = await verifier.verify(outcome, report ?? undefined)
        this.bot.logger.debug(
            this.bot.isMobile,
            'URL-REWARD-API',
            `Flyout offer verified | offerId=${offerId} | status=${verified.status}` +
                ` | pointsGained=${verified.pointsKnown ? verified.pointsGained : 'unknown'}` +
                ` | currentBalance=${this.bot.userData.currentPoints}`
        )
        return verified
    }

    private verifier(offerId: string): OfferVerifier {
        return new OfferVerifier(this.bot, offerId, async () => {
            const snapshot = await this.bot.rewards.refreshEarnSnapshot()
            const offer = snapshot?.offers.find(item => item.offerId === offerId)
            return offer
                ? {
                      complete: offer.isCompleted,
                      progress: pointValue(offer.pointProgress),
                      maximum: pointValue(offer.points)
                  }
                : undefined
        })
    }
}
