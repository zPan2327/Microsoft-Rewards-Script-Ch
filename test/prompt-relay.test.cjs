'use strict'

// 运行进程要验证码时，控制接口应把它排进 broker，并把面板的回复沿原 IPC 送回。
// 这里用假 child 模拟子进程，验证「登记 → 面板提交 → 回传」这条链路没有断。

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// 走 dist：processManager 依赖编译后的 LogStyle.js，源码目录里没有这个文件。
const dist = path.join(__dirname, '..', 'dist', 'control-api')
const hasDist = fs.existsSync(path.join(dist, 'processManager.js'))

test('控制接口把面板提交的验证码回传给运行进程', { skip: !hasDist && '需要先 npm run build' }, async () => {
    const { createPromptBroker } = await import('../dist/control-api/promptBroker.js')
    const { ProcessManager } = await import('../dist/control-api/processManager.js')

    const broker = createPromptBroker({ timeoutMs: 1000, minTimeoutMs: 10 })
    const pm = new ProcessManager({
        command: process.execPath,
        args: ['-e', ''],
        cwd: process.cwd(),
        stopTimeoutMs: 1000,
        logBufferSize: 10,
        historySize: 1,
        name: 'test',
        version: '0.0.0'
    })
    pm.attachPromptBroker(broker)

    const sent = []
    const fakeChild = { connected: true, send: message => sent.push(message) }
    pm.child = fakeChild

    pm._handlePromptRequest(fakeChild, {
        requestId: 'r1',
        kind: 'totp',
        account: 'someone@qq.com',
        platform: 'desktop'
    })

    const pending = broker.list()
    assert.equal(pending.length, 1)
    assert.equal(pending[0].account, 'so***@qq.com')

    broker.submit(pending[0].id, { code: '654321' })
    await new Promise(resolve => setImmediate(resolve))

    assert.deepEqual(sent, [{ __promptReply: { requestId: 'r1', status: 'submitted', code: '654321' } }])
})

test('没有 broker 时回复 unavailable，运行进程按失败处理', { skip: !hasDist && '需要先 npm run build' }, async () => {
    const { ProcessManager } = await import('../dist/control-api/processManager.js')
    const pm = new ProcessManager({
        command: process.execPath,
        args: ['-e', ''],
        cwd: process.cwd(),
        stopTimeoutMs: 1000,
        logBufferSize: 10,
        historySize: 1,
        name: 'test',
        version: '0.0.0'
    })

    const sent = []
    const fakeChild = { connected: true, send: message => sent.push(message) }
    pm.child = fakeChild
    pm._handlePromptRequest(fakeChild, { requestId: 'r2', kind: 'email', account: 'a@b.com' })

    assert.deepEqual(sent, [{ __promptReply: { requestId: 'r2', status: 'unavailable' } }])
})

test('模拟接口默认关闭，开启后可制造一次等待', { skip: !hasDist && '需要先 npm run build' }, async () => {
    const { createPromptBroker } = await import('../dist/control-api/promptBroker.js')
    const { createPromptRoutes } = await import('../dist/control-api/routes/prompts.js')

    const makeRes = () => {
        const out = { statusCode: 0, body: '' }
        out.setHeader = () => {}
        out.writeHead = code => (out.statusCode = code)
        out.end = chunk => {
            if (chunk) out.body += chunk
        }
        return out
    }

    const off = createPromptRoutes(createPromptBroker({ minTimeoutMs: 10 }), { allowSimulation: false })
    const res1 = makeRes()
    await off({ method: 'POST', on: () => {} }, res1, new URL('http://x/prompts/simulate'), 'POST', '/prompts/simulate')
    assert.equal(res1.statusCode, 404)

    const broker = createPromptBroker({ minTimeoutMs: 10, timeoutMs: 500 })
    const on = createPromptRoutes(broker, { allowSimulation: true })
    const req = { method: 'POST', on: (event, cb) => event === 'end' && setImmediate(cb) }
    const res2 = makeRes()
    const pending = on(req, res2, new URL('http://x/prompts/simulate'), 'POST', '/prompts/simulate')

    await new Promise(resolve => setTimeout(resolve, 20))
    const prompt = broker.list()[0]
    assert.ok(prompt, '应该有一个等待中的 prompt')
    broker.submit(prompt.id, { code: '112233' })
    await pending

    assert.equal(res2.statusCode, 200)
    assert.match(res2.body, /112233/)
})

test('模拟接口默认关闭，开启后可制造一次等待', { skip: !hasDist && '需要先 npm run build' }, async () => {
    const { createPromptBroker } = await import('../dist/control-api/promptBroker.js')
    const { createPromptRoutes } = await import('../dist/control-api/routes/prompts.js')

    const makeRes = () => {
        const out = { statusCode: 0, body: '' }
        out.setHeader = () => {}
        out.writeHead = code => (out.statusCode = code)
        out.end = chunk => {
            if (chunk) out.body += chunk
        }
        return out
    }

    const off = createPromptRoutes(createPromptBroker({ minTimeoutMs: 10 }), { allowSimulation: false })
    const res1 = makeRes()
    await off({ method: 'POST', on: () => {} }, res1, new URL('http://x/prompts/simulate'), 'POST', '/prompts/simulate')
    assert.equal(res1.statusCode, 404)

    const broker = createPromptBroker({ minTimeoutMs: 10, timeoutMs: 500 })
    const on = createPromptRoutes(broker, { allowSimulation: true })
    const req = { method: 'POST', on: (event, cb) => event === 'end' && setImmediate(cb) }
    const res2 = makeRes()
    const pending = on(req, res2, new URL('http://x/prompts/simulate'), 'POST', '/prompts/simulate')

    await new Promise(resolve => setTimeout(resolve, 20))
    const prompt = broker.list()[0]
    assert.ok(prompt, '应该有一个等待中的 prompt')
    broker.submit(prompt.id, { code: '112233' })
    await pending

    assert.equal(res2.statusCode, 200)
    assert.match(res2.body, /112233/)
})
