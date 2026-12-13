'use strict'

// 人工输入验证码的中转站：验证码只在内存里走一趟，提交即失效。
// 这里锁住四条边界：不下发验证码、一次性、取消/超时、限流。

const test = require('node:test')
const assert = require('node:assert/strict')

async function broker(options = {}) {
    const { createPromptBroker } = await import('../src/control-api/promptBroker.js')
    return createPromptBroker(options)
}

test('请求只在面板侧露出掩码账号，不含验证码', async () => {
    const b = await broker({ timeoutMs: 1000, minTimeoutMs: 10 })
    const seen = []
    b.on('prompt', p => seen.push(p))

    void b.request({ kind: 'totp', account: 'someone@qq.com', platform: 'desktop' })

    assert.equal(seen.length, 1)
    assert.equal(seen[0].account, 'so***@qq.com')
    assert.equal(seen[0].kind, 'totp')
    assert.equal(seen[0].waitMode, 'panel-offline-fast-fail')
    assert.equal(seen[0].timeoutSeconds, 1)
    assert.equal(seen[0].code, undefined)
    assert.equal(b.list().length, 1)
    b.clearAll()
})

test('提交一次后立即失效，重复提交返回 404', async () => {
    const b = await broker({ timeoutMs: 1000, minTimeoutMs: 10 })
    const pending = b.request({ kind: 'email', account: 'a@b.com' })
    const id = b.list()[0].id

    assert.deepEqual(b.submit(id, { code: '123456' }), { ok: true, status: 200, attemptsLeft: 2 })
    assert.deepEqual(await pending, { status: 'submitted', code: '123456' })

    const again = b.submit(id, { code: '123456' })
    assert.equal(again.ok, false)
    assert.equal(again.status, 404)
    assert.equal(b.list().length, 0)
})

test('取消与非法格式分别返回 cancelled / 400', async () => {
    const b = await broker({ timeoutMs: 1000, minTimeoutMs: 10 })
    const pending = b.request({ kind: 'totp', account: 'a@b.com' })
    const id = b.list()[0].id

    assert.equal(b.submit(id, { code: 'abc' }).status, 400)
    assert.equal(b.submit(id, { action: 'cancel' }).ok, true)
    assert.deepEqual(await pending, { status: 'cancelled' })
})

test('超时后自动结束并清空队列', async () => {
    const b = await broker({ timeoutMs: 20, minTimeoutMs: 10 })
    const pending = b.request({ kind: 'totp', account: 'a@b.com' })
    assert.deepEqual(await pending, { status: 'timeout' })
    assert.equal(b.list().length, 0)
})

test('运行结束时 clearAll 把等待中的请求判为 cancelled', async () => {
    const b = await broker({ timeoutMs: 5000, minTimeoutMs: 10 })
    const first = b.request({ kind: 'totp', account: 'a@b.com' })
    const second = b.request({ kind: 'email', account: 'c@d.com' })

    b.clearAll()
    assert.deepEqual(await first, { status: 'cancelled' })
    assert.deepEqual(await second, { status: 'cancelled' })
    assert.equal(b.list().length, 0)
})

test('一分钟内超过 20 次提交会被限流', async () => {
    const b = await broker({ timeoutMs: 5000, minTimeoutMs: 10 })
    let limited = null

    for (let i = 0; i < 21; i += 1) {
        const pending = b.request({ kind: 'totp', account: 'a@b.com' })
        const id = b.list()[0].id
        const result = b.submit(id, { code: '123456' })
        if (!result.ok) limited = result
        await pending
    }

    assert.ok(limited, '第 21 次提交应被限流')
    assert.equal(limited.status, 429)
})

test('没有面板在线时只等宽限期，然后按 timeout 结束', async () => {
    const b = await broker({ timeoutMs: 5000, minTimeoutMs: 10, noAudienceGraceMs: 20 })
    b.setAudience(() => false)
    const pending = b.request({ kind: 'totp', account: 'a@b.com' })
    const started = Date.now()
    assert.deepEqual(await pending, { status: 'timeout' })
    assert.ok(Date.now() - started < 1000, '应很快结束，而不是等满 5 秒')
})

test('waitMode=always 时即使没有面板在线也等满超时', async () => {
    const b = await broker({ timeoutMs: 120, minTimeoutMs: 10, noAudienceGraceMs: 10 })
    b.setAudience(() => false)
    const started = Date.now()
    const pending = b.request({ kind: 'totp', account: 'a@b.com', waitMode: 'always', timeout: 120 })
    const result = await Promise.race([
        pending,
        new Promise(resolve => setTimeout(() => resolve({ status: 'still-waiting' }), 60))
    ])
    assert.equal(result.status, 'still-waiting', '不应在 10ms 宽限期就失败')
    assert.deepEqual(await pending, { status: 'timeout' })
    assert.ok(Date.now() - started >= 100)
})
