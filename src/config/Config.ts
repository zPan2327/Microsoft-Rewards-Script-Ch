export interface Config {
    sessionPath: string
    headless: boolean
    clusters: number
    rewardsMode: RewardsMode
    errorDiagnostics: boolean
    ensureStreakProtection: boolean
    autoClaimPunchcardRewards: boolean
    continueOnBotWarning: boolean
    skipNonPointTasks: boolean
    accountDelay: ConfigDelay
    taskDelay: ConfigDelay
    workers: ConfigWorkers
    activities: ConfigActivities
    searchOnBingLocalQueries: boolean
    globalTimeout: number | string
    searchSettings: ConfigSearchSettings
    experimental: ConfigExperimental
    debugLogs: boolean
    proxy: ConfigProxy
    consoleLogFilter: LogFilter
    webhook: ConfigWebhook
}

export type RewardsMode = 'api' | 'browser'

export type QueryEngine = 'google' | 'wikipedia' | 'wikirandom' | 'hackernews' | 'reddit' | 'local' | 'china'

export type RssFeedSelector = 'rss' | `rss.${string}`
export type QueryEngineEntry = QueryEngine | RssFeedSelector

export interface ConfigSearchSettings {
    scrollRandomResults: boolean
    clickRandomResults: boolean
    runOnZeroPoints: boolean
    maxBonusSearches: number
    maxSearchOnBingAttempts: number
    parallelSearching: boolean
    clusterSearch: boolean
    useAccountLocale: boolean
    queryEngines: QueryEngineEntry[]
    searchResultVisitTime: number | string
    searchDelay: ConfigDelay
    readDelay: ConfigDelay
    chinaApi?: ConfigChinaApi
}

export interface ConfigChinaApi {
    appkey?: string
}

export interface ConfigDelay {
    min: number | string
    max: number | string
}

export type PromptWaitMode = 'always' | 'panel-offline-fast-fail'

export interface ConfigExperimental {
    blockMedia: boolean
    edgeBrowsing: boolean
    browserSearchApiReport: boolean
    /** 允许弹窗的账号邮箱；空数组表示所有账号都可以。 */
    promptInputAccounts: string[]
    /** always：无论面板是否在线都等满超时；panel-offline-fast-fail：面板不在线 10 秒即失败。 */
    promptWaitMode: PromptWaitMode
}

export interface ConfigProxy {
    queryEngine: boolean
    ignoreCertificateErrors: boolean
}

export interface ConfigWorkers {
    doDailySet: boolean
    doMorePromotions: boolean
    doClaimBonusPoints: boolean
    doPunchCards: boolean
    doAppPromotions: boolean
    doDesktopSearch: boolean
    doMobileSearch: boolean
    doBonusSearches: boolean
    doDailyCheckIn: boolean
    doReadToEarn: boolean
    doActivateSearchPerk: boolean
    doVisualSearch: boolean
}

export interface ConfigActivities {
    urlReward: boolean
    searchOnBing: boolean
}

export interface ConfigWebhook {
    discord?: WebhookDiscordConfig
    ntfy?: WebhookNtfyConfig
    telegram?: WebhookTelegramConfig
    pushplus?: WebhookPushPlusConfig
    serverchan?: WebhookServerChanConfig
    /** 需要人工处理登录时，直接推一条通知（不受日志过滤影响）。 */
    notifyHumanPrompt?: boolean
    webhookLogFilter: LogFilter
}

export interface LogFilter {
    enabled: boolean
    mode: 'whitelist' | 'blacklist'
    levels?: Array<'debug' | 'info' | 'warn' | 'error'>
    keywords?: string[]
    regexPatterns?: string[]
}

export interface WebhookDiscordConfig {
    enabled: boolean
    url: string
}

export interface WebhookNtfyConfig {
    enabled?: boolean
    url: string
    topic?: string
    token?: string
    title?: string
    tags?: string[]
    priority?: 1 | 2 | 3 | 4 | 5 // 5 highest (important)
}

export interface WebhookTelegramConfig {
    enabled?: boolean
    botToken: string
    chatId: string | number
}

/** PushPlus (WeChat) push channel. */
export interface WebhookPushPlusConfig {
    enabled?: boolean
    token: string
    title?: string
    template?: 'txt' | 'html' | 'markdown'
    channel?: string
}

/** ServerChan Turbo (WeChat, sctapi.ftqq.com) push channel. */
export interface WebhookServerChanConfig {
    enabled?: boolean
    sendKey: string
    title?: string
}
