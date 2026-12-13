import { sendJson } from '../http.js'

function readBody(req, limit = 4096) {
    return new Promise((resolve, reject) => {
        let size = 0
        const chunks = []
        req.on('data', chunk => {
            size += chunk.length
            if (size > limit) {
                reject(Object.assign(new Error('Request body too large'), { code: 'PAYLOAD_TOO_LARGE' }))
                req.destroy()
                return
            }
            chunks.push(chunk)
        })
        req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
        req.on('error', reject)
    })
}

/**
 * 人工输入验证码的两条接口：
 *   GET  /prompts        当前等待中的请求（不含验证码）
 *   POST /prompts/:id    提交验证码或取消
 */
export function createPromptRoutes(broker, { allowSimulation = false } = {}) {
    return async (req, res, url, method) => {
        const pathname = url.pathname.replace(/\/+$/, '') || '/'

        if (method === 'POST' && pathname === '/prompts/simulate') {
            if (!allowSimulation) return sendJson(res, 404, { error: 'Simulation disabled', code: 'DISABLED' })

            let body
            try {
                body = JSON.parse((await readBody(req)) || '{}')
            } catch {
                return sendJson(res, 400, { error: 'Invalid JSON', code: 'BAD_JSON' })
            }

            const kind = body.kind === 'email' ? 'email' : 'totp'
            const account = String(body.account ?? 'demo@example.com')
            const timeoutSeconds = Math.max(15, Math.min(3600, Number(body.timeoutSeconds) || 180))
            const waitMode = body.waitMode === 'always' ? 'always' : 'panel-offline-fast-fail'
            // 不指定时留空，让通知回退到事件流上报的语言（与真实 worker 请求一致）
            const locale = body.locale === 'en' ? 'en' : body.locale === 'zh-CN' ? 'zh-CN' : undefined

            const result = await broker.request({ kind, account, timeout: timeoutSeconds * 1000, waitMode, locale })
            return sendJson(res, 200, {
                status: result.status,
                code: result.code ?? null,
                kind,
                account,
                waitMode
            })
        }

        if (method === 'GET' && pathname === '/prompts') {
            return sendJson(res, 200, { prompts: broker.list() })
        }

        if (method === 'POST' && pathname.startsWith('/prompts/')) {
            const id = decodeURIComponent(pathname.slice('/prompts/'.length))
            if (!id) return sendJson(res, 400, { error: 'Missing prompt id', code: 'BAD_REQUEST' })

            let body
            try {
                body = JSON.parse((await readBody(req)) || '{}')
            } catch (error) {
                const code = error?.code === 'PAYLOAD_TOO_LARGE' ? 'PAYLOAD_TOO_LARGE' : 'BAD_JSON'
                return sendJson(res, code === 'PAYLOAD_TOO_LARGE' ? 413 : 400, {
                    error: error instanceof Error ? error.message : 'Invalid JSON',
                    code
                })
            }

            const result = broker.submit(id, {
                action: body.action === 'cancel' ? 'cancel' : 'submit',
                code: body.code
            })
            if (!result.ok) {
                return sendJson(res, result.status, { error: result.code, code: result.code })
            }
            return sendJson(res, 200, { ok: true, attemptsLeft: result.attemptsLeft ?? null })
        }

        return sendJson(res, 404, { error: 'Unknown prompt route', code: 'NOT_FOUND' })
    }
}
