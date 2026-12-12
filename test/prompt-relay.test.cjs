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
