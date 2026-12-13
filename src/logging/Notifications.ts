import type { ConfigWebhook } from '../config/Config'
import type { LogLevel } from './Logger'
import { sendDiscord, flushDiscordQueue } from './Discord'
import { sendNtfy, flushNtfyQueue } from './Ntfy'
import { sendTelegram, flushTelegramQueue } from './Telegram'
import { sendPushPlus, flushPushPlusQueue } from './PushPlus'
import { sendServerChan, flushServerChanQueue } from './ServerChan'
import { logSystemMessage } from './LogEvent'
import type { LogColor } from './LogStyle'

/**
 * 推送内容。普通日志直接传字符串；需要人工处理这类消息可同时给出两种格式，
 * 让能渲染 Markdown 的渠道用 markdown，其余渠道用不带 `**` 的纯文本。
 */
export type NotificationContent = string | { markdown: string; plain: string }

/** 日志行为了保持单行会把换行转义成字面 `\n`（见 sanitizeLogMessage）。推送是给人看的，这里还原。 */
function toBody(value: string): string {
    return value.replace(/\\n/g, '\n')
}

export async function sendNotifications(
    config: ConfigWebhook,
    content: NotificationContent,
    level: LogLevel,
    color?: LogColor
): Promise<void> {
    const plain = toBody(typeof content === 'string' ? content : content.plain)
    const markdown = toBody(typeof content === 'string' ? content : content.markdown)

    const requests: Promise<void>[] = []
    if (config.discord?.enabled && config.discord.url)
        requests.push(sendDiscord(config.discord.url, markdown, level, color))
    if (config.ntfy?.enabled && config.ntfy.url) requests.push(sendNtfy(config.ntfy, plain, level))
    if (config.telegram?.enabled && config.telegram.botToken && config.telegram.chatId)
        requests.push(sendTelegram(config.telegram, plain, level))
    if (config.pushplus?.enabled && config.pushplus.token) {
        const template = config.pushplus.template ?? 'markdown'
        requests.push(sendPushPlus(config.pushplus, template === 'markdown' ? markdown : plain, level))
    }
    if (config.serverchan?.enabled && config.serverchan.sendKey)
        requests.push(sendServerChan(config.serverchan, markdown, level))
    for (const result of await Promise.allSettled(requests))
        if (result.status === 'rejected') logSystemMessage('warn', 'NOTIFICATIONS', 'Could not queue notification.')
}

export async function flushNotifications(timeoutMs: number): Promise<void> {
    await Promise.allSettled([
        flushDiscordQueue(timeoutMs),
        flushNtfyQueue(timeoutMs),
        flushTelegramQueue(timeoutMs),
        flushPushPlusQueue(timeoutMs),
        flushServerChanQueue(timeoutMs)
    ])
}
