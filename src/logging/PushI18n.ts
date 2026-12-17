import cluster from 'node:cluster'
import { translateTitle, translateMessage, isSummaryOnlyTitle } from '../../scripts/lib/pushI18n.cjs'

export type PushLocale = 'zh-CN' | 'en'

export interface PushLogInput {
    ts: string
    user: string
    level: string
    platform: string
    title: string
    /** 已 sanitize 的日志正文（英文原文） */
    message: string
    /** 英文完整日志行：`[ts] [user] [LEVEL] PLATFORM [title] message` */
    englishLine: string
    /** 该标题在推送时是否只发正文（中文摘要） */
    bare: boolean
}

export interface PushPayload {
    skip: boolean
    content: string
}

function normalizeLocale(value: unknown): PushLocale | null {
    if (value === 'en') return 'en'
    if (value === 'zh-CN') return 'zh-CN'
    return null
}

// 控制接口以 DASHBOARD_LOCALE 环境变量下发初始值；面板切换语言后经 IPC
// `{ __dashboardLocale }` 实时更新（与人工干预通知使用同一个事件流缓存值）。
let currentLocale: PushLocale = normalizeLocale(process.env.DASHBOARD_LOCALE) ?? 'zh-CN'

export function getPushLocale(): PushLocale {
    return currentLocale
}

export function setPushLocale(value: unknown): void {
    const next = normalizeLocale(value)
    if (!next || next === currentLocale) return
    currentLocale = next
    // 后续 cluster.fork 的 worker 通过环境变量继承最新语言
    process.env.DASHBOARD_LOCALE = next
    if (!cluster.isPrimary) return
    // 已经在跑的 worker 也要立刻切语言（日志由 worker 生成后经 IPC 交给主进程推送）
    for (const worker of Object.values(cluster.workers ?? {})) {
        if (!worker) continue
        try {
            worker.send({ __dashboardLocale: next })
        } catch {
            // worker 已退出，忽略
        }
    }
}

// 仅在存在 IPC 通道时监听（由控制接口 spawn 的脚本进程 / cluster worker）。
if (typeof process.send === 'function') {
    process.on('message', (message: unknown) => {
        if (!message || typeof message !== 'object') return
        const payload = message as { __dashboardLocale?: unknown }
        if (payload.__dashboardLocale !== undefined) setPushLocale(payload.__dashboardLocale)
    })
}

function formatLocalizedLine(input: PushLogInput, title: string, message: string): string {
    return `[${input.ts}] [${input.user}] [${input.level.toUpperCase()}] ${input.platform} [${title}] ${message}`
}

/**
 * 生成推送文本。
 *  - zh-CN：标题与正文按面板同一套词典汉化；中文摘要保持原样（只发正文）。
 *  - en：保持英文原文；中文摘要类日志（`-摘要`）跳过推送，与面板英文界面隐藏它们一致。
 */
export function buildPushContent(input: PushLogInput, locale: PushLocale = currentLocale): PushPayload {
    if (locale === 'en') {
        if (isSummaryOnlyTitle(input.title)) return { skip: true, content: '' }
        return { skip: false, content: input.bare ? input.message : input.englishLine }
    }
    if (input.bare) return { skip: false, content: input.message }
    const title = translateTitle(input.title, locale)
    const message = translateMessage(input.message, locale)
    return { skip: false, content: formatLocalizedLine(input, title, message) }
}
