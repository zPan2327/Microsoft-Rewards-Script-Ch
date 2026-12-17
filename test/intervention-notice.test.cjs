'use strict'

// 需要人工填码时，除了面板弹窗，还要推一条到用户已配置的渠道。
// 这里只验文案与开关，不真的发请求。

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const dist = path.join(__dirname, '..', 'dist', 'control-api', 'interventionNotice.js')
const hasDist = fs.existsSync(dist)

test('人工干预通知按等待模式给出不同的超时说明', { skip: !hasDist && '需要先 npm run build' }, async () => {
    const { buildInterventionNotice } = await import('../dist/control-api/interventionNotice.js')

    // 面板离线快速失败：10 秒，并说明是无人值守场景
    const email = buildInterventionNotice(
        {
            kind: 'email',
            account: 'zp***@outlook.com',
            platform: 'desktop',
            waitMode: 'panel-offline-fast-fail',
            timeoutSeconds: 180
        },
        { dashboardUrl: 'http://192.168.1.10:8890' }
    )
    assert.match(email, /需要手动完成一次验证码验证/)
    assert.match(email, /\*\*账号：\*\* zp\*\*\*@outlook\.com（桌面端）/)
    assert.match(email, /邮箱或短信接收验证码/)
    assert.match(email, /10 秒内无人处理（例如面板无人值守）/)
    assert.ok(email.includes('http://192.168.1.10:8890'))

    // 始终等满超时：180 秒，不带「无人值守」那句
    const totp = buildInterventionNotice({
        kind: 'totp',
        account: 'a***@qq.com',
        platform: 'mobile',
        waitMode: 'always',
        timeoutSeconds: 180
    })
    assert.match(totp, /身份验证器（TOTP）进行二次验证/)
    assert.match(totp, /验证器生成的动态验证码/)
    assert.match(totp, /移动端/)
    assert.match(totp, /180 秒内无人处理/)
    assert.ok(!totp.includes('例如面板无人值守'))
})

test('英文文案跟随 locale，标题与字段都是英文', { skip: !hasDist && '需要先 npm run build' }, async () => {
    const { buildInterventionNotice } = await import('../dist/control-api/interventionNotice.js')
    const en = buildInterventionNotice(
        { kind: 'totp', account: 'us***@outlook.com', platform: 'desktop', waitMode: 'panel-offline-fast-fail' },
        { locale: 'en' }
    )
    assert.match(en, /\*\*Manual verification code needed\*\*/)
    assert.match(en, /\*\*Account:\*\* us\*\*\*@outlook\.com \(desktop\)/)
    assert.match(en, /authenticator \(TOTP\) code/)
    assert.match(en, /within 10 seconds/)
    assert.ok(!/验证码/.test(en))
})

test('纯文本版不含裸露的 Markdown 加粗标记', { skip: !hasDist && '需要先 npm run build' }, async () => {
    const { buildInterventionNoticePlain } = await import('../dist/control-api/interventionNotice.js')
    const zh = buildInterventionNoticePlain({
        kind: 'email',
        account: 'zp***@outlook.com',
        platform: 'desktop',
        waitMode: 'always',
        timeoutSeconds: 180
    })
    assert.ok(!/\*\*[^*]+\*\*/.test(zh), '纯文本不应出现 **加粗** 标记')
    assert.ok(!/^- \*\*/m.test(zh), '纯文本不应出现 - ** 列表标记')
    assert.match(zh, /需要手动完成一次验证码验证/)
    assert.match(zh, /账号： zp\*\*\*@outlook\.com（桌面端）/)

    const en = buildInterventionNoticePlain(
        { kind: 'email', account: 'a***@qq.com', waitMode: 'panel-offline-fast-fail' },
        { locale: 'en' }
    )
    assert.ok(!/\*\*[^*]+\*\*/.test(en), '纯文本不应出现 **加粗** 标记')
    assert.ok(!/^- \*\*/m.test(en), '纯文本不应出现 - ** 列表标记')
    assert.match(en, /Manual verification code needed/)
    assert.match(en, /Account: a\*\*\*@qq\.com/)
})

test('未指定语言时默认中文', { skip: !hasDist && '需要先 npm run build' }, async () => {
    const { buildInterventionNotice } = await import('../dist/control-api/interventionNotice.js')
    const text = buildInterventionNotice({ kind: 'totp', account: 'a@b.com' })
    assert.match(text, /需要手动完成一次验证码验证/)
})

test('关闭 notifyHumanPrompt 后不再推送', { skip: !hasDist && '需要先 npm run build' }, async () => {
    const { sendInterventionNotice } = await import('../dist/control-api/interventionNotice.js')
    assert.equal(await sendInterventionNotice({ notifyHumanPrompt: false }, { kind: 'email' }), false)
    assert.equal(await sendInterventionNotice(null, { kind: 'email' }), false)
})
