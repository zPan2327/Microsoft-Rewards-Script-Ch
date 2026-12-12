import type { Page } from 'patchright'
import readline from 'node:readline'
import { randomUUID } from 'node:crypto'

export interface PromptOptions {
    question: string
    timeoutSeconds?: number
    validate?: (input: string) => boolean
    transform?: (input: string) => string
}

export type PanelCodeKind = 'totp' | 'email'

type PanelConfigShape = {
    experimental?: {
        promptInputAccounts?: string[]
        promptWaitMode?: 'always' | 'panel-offline-fast-fail'
    }
}

export type PanelWaitMode = 'always' | 'panel-offline-fast-fail'

export type PanelCodeResult = {
    status: 'submitted' | 'cancelled' | 'timeout' | 'unavailable'
    code?: string
}

type PendingPanelRequest = {
    resolve: (result: PanelCodeResult) => void
    timer: NodeJS.Timeout
}

const pendingPanelRequests = new Map<string, PendingPanelRequest>()
let panelListenerAttached = false

/**
 * 面板输入只在被控制接口拉起时可用（process.send 存在），
 * 并且允许用 PROMPT_INPUT_ENABLED=false 关掉，退回原来的失败行为。
 */
export function canRequestPanelCode(): boolean {
    if (process.env.PROMPT_INPUT_ENABLED === 'false') return false
    return typeof process.send === 'function' && process.connected !== false
}

function settleAllPending(result: PanelCodeResult): void {
    for (const [id, pending] of pendingPanelRequests) {
        clearTimeout(pending.timer)
        pendingPanelRequests.delete(id)
        pending.resolve(result)
    }
}

function attachPanelListener(): void {
    if (panelListenerAttached) return
    panelListenerAttached = true

    process.on('message', (message: { __promptReply?: { requestId?: string; status?: string; code?: string } }) => {
        const reply = message?.__promptReply
        if (!reply?.requestId) return
        const pending = pendingPanelRequests.get(reply.requestId)
        if (!pending) return
        clearTimeout(pending.timer)
        pendingPanelRequests.delete(reply.requestId)
        const status =
            reply.status === 'submitted' && reply.code ? 'submitted' : (reply.status as PanelCodeResult['status'])
        pending.resolve({
            status: status === 'cancelled' || status === 'timeout' || status === 'submitted' ? status : 'unavailable',
            code: reply.code
        })
    })

    process.once('disconnect', () => settleAllPending({ status: 'unavailable' }))
}

/**
 * 白名单：配置了 experimental.promptInputAccounts 时，只有名单内的账号允许弹窗。
 * 空数组 = 全部允许，保持「卡住就问」的老行为。
 */
export function panelPromptAllowed(config?: PanelConfigShape, account?: string): boolean {
    if (!canRequestPanelCode()) return false
    const list = config?.experimental?.promptInputAccounts ?? []
    if (!list.length) return true
    const email = (account ?? '').trim().toLowerCase()
    return Boolean(email) && list.some(item => item.trim().toLowerCase() === email)
}

/** 面板不在线时是快速失败，还是照样等满超时。 */
export function panelWaitMode(config?: PanelConfigShape): PanelWaitMode {
    return config?.experimental?.promptWaitMode === 'always' ? 'always' : 'panel-offline-fast-fail'
}

/**
 * 向面板要一串验证码。超时或面板未响应时返回明确状态，调用方据此决定失败原因。
 */
export function requestPanelCode(options: {
    kind: PanelCodeKind
    account?: string
    timeoutSeconds?: number
    waitMode?: PanelWaitMode
}): Promise<PanelCodeResult> {
    if (!canRequestPanelCode()) return Promise.resolve({ status: 'unavailable' })
    attachPanelListener()

    const timeoutSeconds = Math.max(15, options.timeoutSeconds ?? 180)
    const requestId = randomUUID()

    return new Promise(resolve => {
        const timer = setTimeout(() => {
            pendingPanelRequests.delete(requestId)
            resolve({ status: 'timeout' })
        }, timeoutSeconds * 1000)
        timer.unref?.()

        pendingPanelRequests.set(requestId, { resolve, timer })
        try {
            process.send?.({
                __promptRequest: {
                    requestId,
                    kind: options.kind,
                    account: options.account,
                    waitMode: options.waitMode ?? 'panel-offline-fast-fail',
                    timeoutMs: timeoutSeconds * 1000
                }
            })
        } catch {
            clearTimeout(timer)
            pendingPanelRequests.delete(requestId)
            resolve({ status: 'unavailable' })
        }
    })
}

export function canPromptForInput(): boolean {
    return process.stdin.isTTY === true
}

export function promptInput(options: PromptOptions): Promise<string | null> {
    if (!canPromptForInput()) return Promise.resolve(null)

    const { question, timeoutSeconds = 60, validate, transform } = options

    return new Promise(resolve => {
        const rl = readline.createInterface({
            input: process.stdin,
            output: process.stdout
        })

        let resolved = false

        const cleanup = (result: string | null) => {
            if (resolved) return
            resolved = true
            clearTimeout(timer)
            rl.close()
            resolve(result)
        }

        const timer = setTimeout(() => cleanup(null), timeoutSeconds * 1000)

        rl.question(question, answer => {
            let value = answer.trim()
            if (transform) value = transform(value)

            if (validate && !validate(value)) {
                cleanup(null)
                return
            }

            cleanup(value)
        })
    })
}

export async function getSubtitleMessage(page: Page): Promise<string | null> {
    const message = await page
        .waitForSelector('[data-testid="subtitle"], div#oneTimeCodeDescription, [data-testid="description"]', {
            state: 'visible',
            timeout: 1000
        })
        .catch(() => null)

    if (!message) return null

    const text = await message.innerText()
    return text.trim()
}

export async function getErrorMessage(page: Page): Promise<string | null> {
    const errorAlert = await page
        .waitForSelector('div[role="alert"]', { state: 'visible', timeout: 1000 })
        .catch(() => null)

    if (!errorAlert) return null

    const text = await errorAlert.innerText()
    return text.trim()
}

export async function waitForInputResponse(page: Page, selector: string, timeout: number): Promise<void> {
    await page.waitForFunction(
        inputSelector => {
            const visible = (element: Element) => {
                const style = getComputedStyle(element)
                return style.visibility !== 'hidden' && style.display !== 'none' && element.getClientRects().length > 0
            }
            const inputVisible = [...document.querySelectorAll(inputSelector)].some(visible)
            const errorVisible = [...document.querySelectorAll('div[role="alert"]')].some(
                element => visible(element) && Boolean(element.textContent?.trim())
            )
            return !inputVisible || errorVisible
        },
        selector,
        { timeout }
    )
}
