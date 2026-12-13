import { sendNotifications } from '../logging/Notifications.js'

/**
 * @typedef {{ kind?: 'totp' | 'email', account?: string, platform?: string }} PromptLike
 * @typedef {{ dashboardUrl?: string }} NoticeOptions
 */

/** 一条「需要人工处理」的通知文案；账号已由 broker 打码，这里不再二次处理。 */
export function buildInterventionNotice(prompt, { dashboardUrl } = /** @type {NoticeOptions} */ ({})) {
    const kind = prompt?.kind === 'email' ? '邮箱或短信验证码' : '验证器（TOTP）代码'
    const account = prompt?.account || '未知账号'
    const platform = prompt?.platform === 'mobile' ? '移动端' : '桌面端'
    const lines = [
        '需要你手动填一次验证码',
        `账号：${account}（${platform}）`,
        `原因：微软这一步要的是${kind}，脚本自己过不去`,
        dashboardUrl ? `面板：${dashboardUrl}` : '面板：打开仪表盘，右下角会弹出输入框',
        '面板没人在看的话，最多等 10 秒就放弃这次登录。'
    ]
    return lines.join('\n')
}

/**
 * 弹出验证码请求时推一条到已启用的通知渠道（Server酱 / ntfy / Telegram / PushPlus / Discord）。
 * 不受 webhookLogFilter 影响：这条是给人看的行为提醒，不是日志。
 */
export async function sendInterventionNotice(webhookConfig, prompt, options = /** @type {NoticeOptions} */ ({})) {
    if (!webhookConfig || webhookConfig.notifyHumanPrompt === false) return false
    const text = buildInterventionNotice(prompt, options)
    await sendNotifications(webhookConfig, text, 'warn')
    return true
}
