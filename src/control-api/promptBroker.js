import { EventEmitter } from 'node:events'
import { randomBytes } from 'node:crypto'

/**
 * 人工输入验证码的中转站：运行进程发请求 → 面板填码 → 运行进程拿到码。
 *
 * 验证码只在本进程内存里停留一次：提交后立刻从队列删除，只通过 resolve
 * 交给等待方；不落盘、不进日志、不进 SQLite。
 */

/**
 * @typedef {{ kind: 'totp' | 'email', account?: string, platform?: string, timeout?: number, waitMode?: 'always' | 'panel-offline-fast-fail', locale?: string }} PromptRequest
 * @typedef {{ action?: 'submit' | 'cancel', code?: string }} PromptSubmission
 * @typedef {{ status: 'submitted' | 'cancelled' | 'timeout' | 'unavailable', code?: string }} PromptResult
 */

const DEFAULT_TIMEOUT_MS = 180_000
const NO_AUDIENCE_GRACE_MS = 10_000
const MAX_ATTEMPTS = 3
const RATE_WINDOW_MS = 60_000
const RATE_MAX = 20

function maskEmail(value) {
    const email = String(value ?? '')
    const at = email.indexOf('@')
    if (at <= 0) return email ? '***' : ''
    const name = email.slice(0, at)
    const keep = name.length <= 2 ? 1 : 2
    return `${name.slice(0, keep)}***${email.slice(at)}`
}

/** 面板可见的字段，绝不包含验证码。 */
function publicView(entry) {
    return {
        id: entry.id,
        kind: entry.kind,
        account: entry.account,
        platform: entry.platform,
        createdAt: entry.createdAt,
        expiresAt: entry.expiresAt,
        attempts: entry.attempts,
        maxAttempts: entry.maxAttempts,
        // 通知文案按实际等待时长区分（10s 快速失败 / 180s 等满），不是敏感信息。
        waitMode: entry.waitMode,
        locale: entry.locale,
        timeoutSeconds: Math.max(1, Math.round((entry.expiresAt - entry.createdAt) / 1000))
    }
}

export function createPromptBroker({
    timeoutMs = DEFAULT_TIMEOUT_MS,
    maxAttempts = MAX_ATTEMPTS,
    minTimeoutMs = 15_000,
    noAudienceGraceMs = NO_AUDIENCE_GRACE_MS
} = {}) {
    const pending = new Map()
    const emitter = new EventEmitter()
    let submissions = []
    // 没有面板在线时只等 10s：无人值守时不白等 3 分钟，尽快失败继续跑下一个账号
    let audience = () => true

    function settle(entry, status, code) {
        if (entry.settled) return
        entry.settled = true
        clearTimeout(entry.timer)
        pending.delete(entry.id)
        emitter.emit('prompt-cleared', { id: entry.id, status })
        entry.resolve(code ? { status, code } : { status })
    }

    function pruneRateWindow() {
        const cutoff = Date.now() - RATE_WINDOW_MS
        submissions = submissions.filter(ts => ts > cutoff)
    }

    /**
     * 发起一次等待。调用方必须处理 status：
     * submitted（含 code）/ cancelled / timeout / unavailable。
     */
    /** @param {PromptRequest} options */
    function request(options) {
        const {
            kind,
            account,
            platform = 'desktop',
            timeout = timeoutMs,
            waitMode = 'panel-offline-fast-fail',
            locale = undefined
        } = /** @type {PromptRequest} */ (options || {})
        if (kind !== 'totp' && kind !== 'email') {
            return Promise.resolve({ status: 'unavailable' })
        }

        const id = `p_${randomBytes(8).toString('hex')}`
        const now = Date.now()
        // always：用户要求「不管面板是否在线都等满超时」，跳过在线判断
        const hasAudience = waitMode === 'always' ? true : audience()
        const effectiveTimeout = hasAudience
            ? Number(timeout) || timeoutMs
            : Math.min(noAudienceGraceMs, Number(timeout) || timeoutMs)
        return new Promise(resolve => {
            const entry = {
                id,
                kind,
                account: maskEmail(account),
                platform,
                createdAt: now,
                expiresAt: now + Math.max(hasAudience ? minTimeoutMs : 1, effectiveTimeout),
                attempts: 0,
                maxAttempts,
                waitMode,
                locale,
                settled: false,
                resolve
            }
            // 不 unref：等待中的请求本身就应该撑住事件循环，直到有人回填或超时
            entry.timer = setTimeout(() => settle(entry, 'timeout'), entry.expiresAt - now)
            pending.set(id, entry)
            emitter.emit('prompt', publicView(entry))
        })
    }

    /** @param {string} id @param {PromptSubmission} [options] */
    function submit(id, options = {}) {
        const { action = 'submit', code } = options
        const entry = pending.get(id)
        if (!entry) return { ok: false, code: 'NOT_FOUND', status: 404 }

        pruneRateWindow()
        if (submissions.length >= RATE_MAX) return { ok: false, code: 'RATE_LIMITED', status: 429 }

        if (action === 'cancel') {
            settle(entry, 'cancelled')
            return { ok: true, status: 200 }
        }

        const value = String(code ?? '').trim()
        if (!/^\d{4,8}$/.test(value)) return { ok: false, code: 'INVALID_CODE', status: 400 }

        entry.attempts += 1
        submissions.push(Date.now())
        settle(entry, 'submitted', value)
        return { ok: true, status: 200, attemptsLeft: Math.max(0, entry.maxAttempts - entry.attempts) }
    }

    /** 运行结束/被停止时，把还在等的一律判为 cancelled，免得面板挂着。 */
    function clearAll(status = 'cancelled') {
        for (const entry of [...pending.values()]) settle(entry, status)
    }

    /** 面板在线数变化时由控制接口注入；没人看就别等满 3 分钟。 @param {() => boolean} fn */
    function setAudience(fn) {
        if (typeof fn === 'function') audience = fn
    }

    function list() {
        return [...pending.values()].map(publicView)
    }

    return {
        request,
        submit,
        clearAll,
        setAudience,
        list,
        on: (event, fn) => emitter.on(event, fn),
        off: (event, fn) => emitter.off(event, fn)
    }
}

export const PROMPT_DEFAULTS = { timeoutMs: DEFAULT_TIMEOUT_MS, maxAttempts: MAX_ATTEMPTS }
