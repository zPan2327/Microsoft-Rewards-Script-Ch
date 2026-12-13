import { sendNotifications } from '../logging/Notifications.js'

/**
 * @typedef {{ kind?: 'totp' | 'email', account?: string, platform?: string, waitMode?: string, timeoutSeconds?: number }} PromptLike
 * @typedef {{ dashboardUrl?: string, locale?: string }} NoticeOptions
 */

const TEXTS = {
    'zh-CN': {
        title: '需要手动完成一次验证码验证',
        labels: { account: '账号：', reason: '验证原因：', action: '操作方式：', timeout: '超时处理：' },
        platform: { desktop: '桌面端', mobile: '移动端' },
        platformWrap: '（{p}）',
        dashWrap: '（{url}）',
        reason: {
            email: '微软当前要求通过邮箱或短信接收验证码，此步骤暂不支持脚本自动完成。',
            totp: '微软当前要求使用身份验证器（TOTP）进行二次验证，此步骤暂不支持脚本自动完成。'
        },
        action: {
            email: '打开仪表盘{dashboard}，右下角会自动弹出验证码输入框，请手动填写收到的验证码。',
            totp: '打开仪表盘{dashboard}，右下角会自动弹出验证码输入框，请手动填写验证器生成的动态验证码。'
        },
        timeoutFast: '如果 10 秒内无人处理（例如面板无人值守），当前账号将自动放弃本次登录，不再继续等待。',
        timeoutAlways: seconds => `如果 ${seconds} 秒内无人处理，当前账号将自动放弃本次登录，不再继续等待。`
    },
    en: {
        title: 'Manual verification code needed',
        labels: { account: 'Account:', reason: 'Reason:', action: 'Action:', timeout: 'Timeout:' },
        platform: { desktop: 'desktop', mobile: 'mobile' },
        platformWrap: ' ({p})',
        dashWrap: ' ({url})',
        reason: {
            email: 'Microsoft is currently asking for a code sent by email or SMS at this step, which the script cannot complete on its own.',
            totp: 'Microsoft is currently asking for an authenticator (TOTP) code at this step, which the script cannot complete on its own.'
        },
        action: {
            email: 'Open the dashboard{dashboard}. A code input will pop up in the bottom-right corner; enter the code you received.',
            totp: 'Open the dashboard{dashboard}. A code input will pop up in the bottom-right corner; enter the dynamic code from your authenticator.'
        },
        timeoutFast:
            'If no one responds within 10 seconds (for example, the dashboard is unattended), this account will give up the login and stop waiting.',
        timeoutAlways: seconds =>
            `If no one responds within ${seconds} seconds, this account will give up the login and stop waiting.`
    }
}

/**
 * 生成一条「需要人工处理」通知的字段。账号已由 broker 打码，这里不再二次处理。
 * 文案按配置的等待模式区分，不按「当时有没有人看面板」这种临时状态。
 */
function noticeFields(prompt, { dashboardUrl, locale } = /** @type {NoticeOptions} */ ({})) {
    const t = TEXTS[locale] || TEXTS['zh-CN']
    const kind = prompt?.kind === 'email' ? 'email' : 'totp'
    const account = prompt?.account || (locale === 'en' ? 'unknown account' : '未知账号')
    const platform = t.platform[prompt?.platform === 'mobile' ? 'mobile' : 'desktop']
    const waitMode = prompt?.waitMode === 'always' ? 'always' : 'panel-offline-fast-fail'
    const seconds = Math.max(1, Math.round(Number(prompt?.timeoutSeconds) || 180))
    const timeout =
        waitMode === 'panel-offline-fast-fail' ? t.timeoutFast : t.timeoutAlways(seconds)
    const dashboard = dashboardUrl ? t.dashWrap.replace('{url}', dashboardUrl) : ''
    return {
        title: t.title,
        fields: [
            [t.labels.account, `${account}${t.platformWrap.replace('{p}', platform)}`],
            [t.labels.reason, t.reason[kind]],
            [t.labels.action, t.action[kind].replace('{dashboard}', dashboard)],
            [t.labels.timeout, timeout]
        ]
    }
}

/** Markdown 版：Server酱 / PushPlus / Discord 这类能渲染的渠道用。 */
export function buildInterventionNotice(prompt, options = /** @type {NoticeOptions} */ ({})) {
    const { title, fields } = noticeFields(prompt, options)
    return [title.startsWith('**') ? title : `**${title}**`, ...fields.map(([k, v]) => `- **${k}** ${v}`)].join('\n')
}

/** 纯文本版：ntfy / Telegram 这类不解析 Markdown 的渠道用，不会出现裸露的 `**`。 */
export function buildInterventionNoticePlain(prompt, options = /** @type {NoticeOptions} */ ({})) {
    const { title, fields } = noticeFields(prompt, options)
    return [title, ...fields.map(([k, v]) => `${k} ${v}`)].join('\n')
}

/**
 * 弹出验证码请求时推一条到已启用的通知渠道（Server酱 / ntfy / Telegram / PushPlus / Discord）。
 * 不受 webhookLogFilter 影响：这条是给人看的行为提醒，不是日志。
 */
export async function sendInterventionNotice(webhookConfig, prompt, options = /** @type {NoticeOptions} */ ({})) {
    if (!webhookConfig || webhookConfig.notifyHumanPrompt === false) return false
    await sendNotifications(
        webhookConfig,
        {
            markdown: buildInterventionNotice(prompt, options),
            plain: buildInterventionNoticePlain(prompt, options)
        },
        'warn'
    )
    return true
}
