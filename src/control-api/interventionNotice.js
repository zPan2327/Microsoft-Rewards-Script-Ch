import { sendNotifications } from '../logging/Notifications.js'

/**
 * @typedef {{ kind?: 'totp' | 'email', account?: string, platform?: string, timeoutSeconds?: number }} PromptLike
 * @typedef {{ dashboardUrl?: string }} NoticeOptions
 */

const REASON = {
    email: '微软当前要求通过邮箱或短信接收验证码，此步骤暂不支持脚本自动完成。',
    totp: '微软当前要求使用身份验证器（TOTP）进行二次验证，此步骤暂不支持脚本自动完成。'
}
const CODE_HINT = {
    email: '请手动填写收到的验证码。',
    totp: '请手动填写验证器生成的动态验证码。'
}

/** 一条「需要人工处理」的通知文案；账号已由 broker 打码，这里不再二次处理。 */
export function buildInterventionNotice(prompt, { dashboardUrl } = /** @type {NoticeOptions} */ ({})) {
    const kind = prompt?.kind === 'email' ? 'email' : 'totp'
    const account = prompt?.account || '未知账号'
    const platform = prompt?.platform === 'mobile' ? '移动端' : '桌面端'
    // 文案按配置的等待模式区分，不按「当时有没有人看面板」这种临时状态：
    // 快速失败模式统一写 10 秒（说明是无人值守场景），等满模式写实际超时（默认 180 秒）。
    const waitMode = prompt?.waitMode === 'always' ? 'always' : 'panel-offline-fast-fail'
    const seconds = Math.max(1, Math.round(Number(prompt?.timeoutSeconds) || 180))
    const timeoutLine = waitMode === 'panel-offline-fast-fail'
        ? '- **超时处理：** 如果 10 秒内无人处理（例如面板无人值守），当前账号将自动放弃本次登录，不再继续等待。'
        : `- **超时处理：** 如果 ${seconds} 秒内无人处理，当前账号将自动放弃本次登录，不再继续等待。`
    const dashboard = dashboardUrl ? `（${dashboardUrl}）` : ''
    return [
        '**需要手动完成一次验证码验证**',
        `- **账号：** ${account}（${platform}）`,
        `- **验证原因：** ${REASON[kind]}`,
        `- **操作方式：** 打开仪表盘${dashboard}，右下角会自动弹出验证码输入框，${CODE_HINT[kind]}`,
        timeoutLine
    ].join('\n')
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
