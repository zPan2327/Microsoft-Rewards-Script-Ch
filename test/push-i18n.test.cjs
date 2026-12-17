'use strict'

// 推送文案跟随面板右上角语言：zh-CN 用面板同款词典汉化，en 保持英文原文；
// 中文摘要（`*-摘要`）只在中文界面推送。

const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')

const dist = path.join(__dirname, '..', 'dist', 'logging', 'PushI18n.js')
const hasDist = fs.existsSync(dist)
const skip = !hasDist && '需要先 npm run build'

const startInput = {
    ts: '2026-12-16T10:24:01.727Z',
    user: 'zpan2327@outlook.com',
    level: 'info',
    platform: 'MAIN',
    title: 'ACCOUNT-START',
    message: 'Starting account: zpan2327@outlook.com | geoLocale: CN | locale: zh-CN',
    englishLine:
        '[2026-12-16T10:24:01.727Z] [zpan2327@outlook.com] [INFO] MAIN [ACCOUNT-START] Starting account: zpan2327@outlook.com | geoLocale: CN | locale: zh-CN',
    bare: false
}

const endInput = {
    ts: '2026-12-16T15:56:19.686Z',
    user: 'MAIN',
    level: 'warn',
    platform: 'MAIN',
    title: 'RUN-END',
    message:
        'Completed all accounts | accountsProcessed=3 | pointsGained=296 | previousBalance=41579 | currentBalance=41875 | runtimeMinutes=332.3 | status=partial',
    englishLine:
        '[2026-12-16T15:56:19.686Z] [MAIN] [WARN] MAIN [RUN-END] Completed all accounts | accountsProcessed=3 | pointsGained=296 | previousBalance=41579 | currentBalance=41875 | runtimeMinutes=332.3 | status=partial',
    bare: false
}

test('zh-CN：ACCOUNT-START 推送正文与标题汉化', { skip }, () => {
    const { buildPushContent } = require('../dist/logging/PushI18n.js')
    const result = buildPushContent(startInput, 'zh-CN')
    assert.equal(result.skip, false)
    assert.match(result.content, /\[开始处理账号\]/)
    assert.match(result.content, /开始处理账号：zpan2327@outlook\.com/)
    assert.match(result.content, /地区：CN/)
    assert.match(result.content, /语言：zh-CN/)
    assert.ok(!result.content.includes('Starting account'))
})

test('zh-CN：RUN-END 推送正文与标题汉化', { skip }, () => {
    const { buildPushContent } = require('../dist/logging/PushI18n.js')
    const result = buildPushContent(endInput, 'zh-CN')
    assert.equal(result.skip, false)
    assert.match(result.content, /\[运行结束\]/)
    assert.match(result.content, /所有账号处理完成/)
    assert.match(result.content, /状态=部分完成/)
    assert.ok(result.content.includes('[WARN] MAIN'))
})

test('en：保持英文原文不变', { skip }, () => {
    const { buildPushContent } = require('../dist/logging/PushI18n.js')
    assert.deepEqual(buildPushContent(startInput, 'en'), { skip: false, content: startInput.englishLine })
    assert.deepEqual(buildPushContent(endInput, 'en'), { skip: false, content: endInput.englishLine })
})

test('中文摘要：zh-CN 只推正文，en 跳过', { skip }, () => {
    const { buildPushContent } = require('../dist/logging/PushI18n.js')
    const summary = {
        ts: '2026-12-16T15:56:20.000Z',
        user: 'MAIN',
        level: 'info',
        platform: 'MAIN',
        title: 'RUN-END-摘要',
        message: '奖励运行｜12-16 15:56｜部分完成\n3/3 账户｜共 +296 分',
        englishLine: '[ts] [MAIN] [INFO] MAIN [RUN-END-摘要] 奖励运行｜12-16 15:56｜部分完成',
        bare: true
    }
    const zh = buildPushContent(summary, 'zh-CN')
    assert.deepEqual(zh, { skip: false, content: summary.message })

    assert.equal(buildPushContent(summary, 'en').skip, true)
    // 非 bare 的中文摘要（ACCOUNT-END-摘要）在英文界面同样跳过
    assert.equal(buildPushContent({ ...startInput, title: 'ACCOUNT-END-摘要', bare: false }, 'en').skip, true)
})

test('setPushLocale 切换默认语言并同步环境变量', { skip }, () => {
    const mod = require('../dist/logging/PushI18n.js')
    try {
        mod.setPushLocale('en')
        assert.equal(mod.getPushLocale(), 'en')
        assert.equal(mod.buildPushContent(startInput).content, startInput.englishLine)

        mod.setPushLocale('zh-CN')
        assert.equal(mod.getPushLocale(), 'zh-CN')
        assert.match(mod.buildPushContent(startInput).content, /开始处理账号/)
    } finally {
        mod.setPushLocale('zh-CN')
    }
})

test('未收录标题/未命中词条时原样回退，不产生空值', { skip }, () => {
    const { buildPushContent } = require('../dist/logging/PushI18n.js')
    const result = buildPushContent(
        {
            ...startInput,
            title: 'SOME-UNKNOWN-TITLE',
            message: 'Untranslated raw message | foo=bar'
        },
        'zh-CN'
    )
    assert.equal(result.skip, false)
    assert.match(result.content, /\[SOME-UNKNOWN-TITLE\]/)
    assert.match(result.content, /Untranslated raw message/)
})
