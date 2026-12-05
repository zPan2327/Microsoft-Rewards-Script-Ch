import { appPromotionType } from './AppPromotion'
import { activityResult } from '../shared/ActivityResult'
import type { BotContext } from '../../core/BotContext'
import type { AppDashboardData, Promotion } from './types/AppDashboardData'
import type { AppEarnablePoints } from '../types/Points'
import { HttpError } from '../../network/HttpError'

export interface PreparedAppActivities {
    data: AppDashboardData | null
    earnable: AppEarnablePoints | null
    dailyCheckIn?: Promotion
    readToEarn?: Promotion
}

export class AppActivityRunner {
    constructor(private readonly bot: BotContext) {}

    async prepare(): Promise<PreparedAppActivities> {
        const workers = this.bot.config.workers
        const enabled = workers.doDailyCheckIn || workers.doAppPromotions || workers.doReadToEarn
        const prepared: PreparedAppActivities = { data: null, earnable: null }
        if (!enabled) return prepared

        if (this.bot.accessTokens.mobile) {
            const maxAttempts = 3
            for (let attempt = 1; attempt <= maxAttempts; attempt++) {
                this.bot.signal.throwIfAborted()
                try {
                    prepared.data = await this.bot.appPlatform.getDashboard()
                    prepared.earnable = await this.bot.appPlatform.getEarnablePoints(prepared.data)
                    break
                } catch (error) {
                    const isUnauthorized = error instanceof HttpError && error.status === 401
                    if (isUnauthorized) this.bot.accessTokens.mobile = ''
                    this.bot.signal.throwIfAborted()
                    const message = error instanceof Error ? error.message : String(error)
                    if (attempt < maxAttempts && !isUnauthorized) {
                        this.bot.logger.debug(
                            this.bot.isMobile,
                            'LOGIN-APP',
                            `App data read failed, retrying | attempt=${attempt}/${maxAttempts} | ${message}`
                        )
                        await this.bot.utils.wait(1000 * attempt)
                        continue
                    }
                    this.bot.logger.warn(
                        this.bot.isMobile,
                        'LOGIN-APP',
                        `App data unavailable; skipping app activities | attempts=${attempt}/${maxAttempts}` +
                            (isUnauthorized ? ' | token rejected' : '') +
                            ` | ${message}`
                    )
                    prepared.data = null
                    prepared.earnable = null
                    break
                }
            }
        }
        if (!this.bot.accessTokens.mobile || !prepared.data) {
            this.bot.logger.event('main', 'POINTS', 'App points unavailable', {
                kind: 'quota',
                app: null,
                appState: 'unavailable'
            })
            this.bot.recordActivity('app-data', activityResult('unconfirmed', 'app-data-unavailable'))
            return prepared
        }

        this.bot.recordActivity('app-data', activityResult('confirmed', 'app-data-loaded'))
        this.bot.logger.event(
            'main',
            'POINTS',
            `App points available: ${prepared.earnable!.totalEarnablePoints ?? 'unknown'}`,
            {
                kind: 'quota',
                app: prepared.earnable!.totalEarnablePoints,
                appState: 'available'
            }
        )
        prepared.dailyCheckIn = prepared.data.response.promotions.find(
            promotion => appPromotionType(promotion) === 'checkin'
        )
        prepared.readToEarn = prepared.data.response.promotions.find(
            promotion => appPromotionType(promotion) === 'msnreadearn'
        )
        if (workers.doDailyCheckIn && !prepared.dailyCheckIn) {
            this.bot.logger.debug('main', 'DAILY-CHECK-IN', 'No Daily Check-In promotion is available; skipping')
        }
        if (workers.doReadToEarn && !prepared.readToEarn) {
            this.bot.logger.debug('main', 'READ-TO-EARN', 'No Read to Earn promotion is available; skipping')
        }
        return prepared
    }

    async run(prepared: PreparedAppActivities): Promise<void> {
        if (!this.bot.accessTokens.mobile || !prepared.data) return
        const workers = this.bot.config.workers
        if (workers.doDailyCheckIn && prepared.dailyCheckIn)
            await this.bot.activities.dailyCheckIn(prepared.dailyCheckIn)
        if (workers.doAppPromotions) await this.bot.activities.runAppPromotions(prepared.data)
        if (workers.doReadToEarn && prepared.readToEarn) await this.bot.activities.readToEarn(prepared.readToEarn)
    }
}
