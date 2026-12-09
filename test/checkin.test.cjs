'use strict'

// 签到判定回归（上游 #635 / 灵感仓库 v4.3.4）。
// `last_updated` 是服务端刷新时间，几乎恒等于「今天」，拿它判断已签到会让每日签到
// 天天被误跳过；只能认 attributes.complete，并用响应里的 activity.p / isDuplicate 记账。

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const checkInSrc = fs.readFileSync(path.join(root, 'src', 'rewards', 'app', 'actions', 'DailyCheckIn.ts'), 'utf8')
const clientSrc = fs.readFileSync(path.join(root, 'src', 'rewards', 'app', 'AppPlatformClient.ts'), 'utf8')
const responsesSrc = fs.readFileSync(path.join(root, 'src', 'rewards', 'app', 'AppResponses.ts'), 'utf8')

test('签到不再用 last_updated 判“今日已签到”', () => {
    assert.doesNotMatch(checkInSrc, /formatDate\(lastUpdated/)
    assert.doesNotMatch(clientSrc, /alreadyCheckedIn/)
    assert.match(checkInSrc, /isAppPromotionComplete\(before\)/)
})

test('签到响应解析 activity.p 与 isDuplicate', () => {
    assert.match(responsesSrc, /activity: z/)
    assert.match(responsesSrc, /p: z\.number\(\)\.finite\(\)\.optional\(\)/)
    assert.match(responsesSrc, /isDuplicate: z\.boolean\(\)\.optional\(\)/)
    assert.match(checkInSrc, /gainedFromResponse/)
    assert.match(checkInSrc, /check-in-response-confirmed/)
    assert.match(checkInSrc, /duplicate = submission\.data\?\.response\?\.isDuplicate === true/)
})

test('签到提交只认 complete=true 时跳过', () => {
    assert.match(
        checkInSrc,
        /if \(isAppPromotionComplete\(before\)\) return activityResult\('skipped', 'already-complete'/
    )
    assert.doesNotMatch(checkInSrc, /last_updated \?\? ''/)
})
