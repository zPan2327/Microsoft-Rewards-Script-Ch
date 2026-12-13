'use strict'

// 需要人工填码时，除了面板弹窗，还要推一条到用户已配置的渠道。
// 这里只验文案与开关，不真的发请求。

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const dist = path.join(__dirname, '..', 'dist', 'control-api', 'interventionNotice.js')
const hasDist = fs.existsSync(dist)

test('人工干预通知文案带上账号、原因和面板提示', { skip: !hasDist && '需要先 npm run build' }, async () => {
    const { buildInterventionNotice } = await import('../dist/control-api/interventionNotice.js')

    const email = buildInterventionNotice(
        { kind: 'email', account: 'zp***@outlook.com', platform: 'desktop' },
        { dashboardUrl: 'http://192.168.1.10:8890' }
    )
    assert.match(email, /需要你手动填一次验证码/)
    assert.match(email, /zp\*\*\*@outlook\.com/)
    assert.match(email, /邮箱或短信验证码/)
    assert.ok(email.includes('http://192.168.1.10:8890'))

    const totp = buildInterventionNotice({ kind: 'totp', account: 'a***@qq.com', platform: 'mobile' })
    assert.match(totp, /验证器（TOTP）代码/)
    assert.match(totp, /移动端/)
    assert.match(totp, /打开仪表盘/)
})

test('关闭 notifyHumanPrompt 后不再推送', { skip: !hasDist && '需要先 npm run build' }, async () => {
    const { sendInterventionNotice } = await import('../dist/control-api/interventionNotice.js')
    assert.equal(await sendInterventionNotice({ notifyHumanPrompt: false }, { kind: 'email' }), false)
    assert.equal(await sendInterventionNotice(null, { kind: 'email' }), false)
})
