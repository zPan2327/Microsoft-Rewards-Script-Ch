'use strict'

// 登录选择器一致性测试。
// Issue #1：EmailLogin.submitField 用通用 input[type=email/password] 填值，
// 而 LoginStateDetector 用微软登录页实际选择器（#usernameEntry / [data-testid=passwordEntry]）
// 判断登录状态，两者不一致会让邮箱/密码阶段永远匹配不到输入框而超时。
// 本测试锁定：填充选择器必须兼容检测器的口径，且提交按钮也要兼容 primaryButton。

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const emailLoginSrc = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'browser', 'auth', 'methods', 'EmailLogin.ts'),
    'utf8'
)
const detectorSrc = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'browser', 'auth', 'LoginStateDetector.ts'),
    'utf8'
)

test('邮箱填充选择器兼容 LoginStateDetector 的 input#usernameEntry', () => {
    assert.match(detectorSrc, /emailEntry:\s*'input#usernameEntry'/)
    assert.match(emailLoginSrc, /input#usernameEntry/)
    assert.match(emailLoginSrc, /input\[type="email"\]/)
})

test('密码填充选择器兼容 LoginStateDetector 的 passwordEntry', () => {
    assert.match(detectorSrc, /passwordEntry:\s*'\[data-testid="passwordEntry"\]'/)
    assert.match(emailLoginSrc, /\[data-testid="passwordEntry"\]/)
    assert.match(emailLoginSrc, /input\[type="password"\]/)
})

test('提交按钮兼容 primaryButton 与 type=submit 两种口径', () => {
    assert.match(detectorSrc, /primaryButton:\s*'button\[data-testid="primaryButton"\]'/)
    assert.match(emailLoginSrc, /button\[data-testid="primaryButton"\]/)
    assert.match(emailLoginSrc, /button\[type="submit"\]/)
})

test('选择器使用 :is 兼容写法，不再只依赖通用 type=', () => {
    assert.match(emailLoginSrc, /:is\(input#usernameEntry, input\[type="email"\]\)/)
    assert.match(emailLoginSrc, /:is\(\[data-testid="passwordEntry"\], input\[type="password"\]\)/)
    assert.match(emailLoginSrc, /:is\(button\[data-testid="primaryButton"\], button\[type="submit"\]\)/)
    assert.doesNotMatch(emailLoginSrc, /locator\(`input\[type="\$\{field\}"\]:visible`\)/)
})
