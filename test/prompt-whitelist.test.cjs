'use strict'

// 白名单与等待模式：登录层决定「这个账号能不能弹窗」「面板不在线时等不等」。
// 用 dist 产物验证，避免重复实现一套判断。

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const dist = path.join(__dirname, '..', 'dist', 'browser', 'auth', 'methods', 'LoginUtils.js')
const hasDist = fs.existsSync(dist)

test('白名单为空时全部允许，配置名单后只放行名单内邮箱', { skip: !hasDist && '需要先 npm run build' }, async () => {
    const originalSend = process.send
    process.send = () => {}
    try {
        const { panelPromptAllowed } = await import('../dist/browser/auth/methods/LoginUtils.js')

        assert.equal(panelPromptAllowed({ experimental: { promptInputAccounts: [] } }, 'a@b.com'), true)
        assert.equal(panelPromptAllowed(undefined, 'a@b.com'), true)

        const config = { experimental: { promptInputAccounts: ['Zpan2327@Outlook.com'] } }
        assert.equal(panelPromptAllowed(config, 'zpan2327@outlook.com'), true)
        assert.equal(panelPromptAllowed(config, 'other@outlook.com'), false)
        assert.equal(panelPromptAllowed(config, undefined), false)
    } finally {
        if (originalSend === undefined) delete process.send
        else process.send = originalSend
    }
})

test('等待模式默认快速失败，always 才始终等满', { skip: !hasDist && '需要先 npm run build' }, async () => {
    const { panelWaitMode } = await import('../dist/browser/auth/methods/LoginUtils.js')
    assert.equal(panelWaitMode(undefined), 'panel-offline-fast-fail')
    assert.equal(panelWaitMode({ experimental: {} }), 'panel-offline-fast-fail')
    assert.equal(panelWaitMode({ experimental: { promptWaitMode: 'always' } }), 'always')
})
