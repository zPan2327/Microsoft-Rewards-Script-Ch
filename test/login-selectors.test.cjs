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

// Issue #1 回归：微软新版登录页把 data-testid="passwordEntry" 挂在一个 <div> 容器上。
// 若填充选择器直接用裸的 [data-testid="passwordEntry"]，locator.first() 会命中 div，
// fill() 抛 "Element is not an <input>"。因此密码分支的 data-testid 必须以 input 标签限定，
// 或写成容器内后代 input，绝不能是裸属性选择器。
test('密码选择器不会命中非 input 的 passwordEntry 容器', () => {
    assert.match(emailLoginSrc, /\[data-testid="passwordEntry"\] input/)
    assert.match(emailLoginSrc, /input\[data-testid="passwordEntry"\]/)
    // 不允许裸的 :is([data-testid="passwordEntry"], ...) 作为可填充目标
    assert.doesNotMatch(emailLoginSrc, /:is\(\[data-testid="passwordEntry"\],\s*input\[type="password"\]\)/)
})

test('提交按钮兼容 primaryButton 与 type=submit 两种口径', () => {
    assert.match(detectorSrc, /primaryButton:\s*'button\[data-testid="primaryButton"\]'/)
    assert.match(emailLoginSrc, /button\[data-testid="primaryButton"\]/)
    assert.match(emailLoginSrc, /button\[type="submit"\]/)
})

test('选择器使用 :is 兼容写法，不再只依赖通用 type=', () => {
    assert.match(emailLoginSrc, /:is\(input#usernameEntry, input\[type="email"\]\)/)
    assert.match(
        emailLoginSrc,
        /:is\(\[data-testid="passwordEntry"\] input, input\[data-testid="passwordEntry"\], input\[type="password"\]\)/
    )
    assert.match(emailLoginSrc, /:is\(button\[data-testid="primaryButton"\], button\[type="submit"\]\)/)
    assert.doesNotMatch(emailLoginSrc, /locator\(`input\[type="\$\{field\}"\]:visible`\)/)
})

// Issue #1 回归：备用邮箱/邮箱验证页也会暴露 input#usernameEntry，检测器若判为 EMAIL_INPUT，
// Login.ts 会把主邮箱填进备用邮箱框并触发微软「备选电子邮件不匹配」错误。
// 检测到验证页特征时必须确定性地排除 EMAIL_INPUT。
test('备用邮箱验证页出现时排除 EMAIL_INPUT', () => {
    const detector = fs.readFileSync(
        path.join(__dirname, '..', 'src', 'browser', 'auth', 'LoginStateDetector.ts'),
        'utf8'
    )
    assert.match(detector, /recoveryEmail\s*\|\|\s*controls\.visible\.emailVerificationInput/)
    assert.match(detector, /foundStates\.filter\(state => state !== 'EMAIL_INPUT'\)/)
    // 排除逻辑必须发生在优先级选择之前
    const filterIndex = detector.indexOf("foundStates.filter(state => state !== 'EMAIL_INPUT')")
    const prioritiesIndex = detector.indexOf('const priorities')
    assert.ok(filterIndex > 0 && prioritiesIndex > 0 && filterIndex < prioritiesIndex)
    // 备用邮箱状态必须优先于需交互 stdin 的验证码状态，保证后台环境能用配置的 recoveryEmail
    const recoveryIndex = detector.indexOf("'RECOVERY_EMAIL_INPUT',", prioritiesIndex)
    const verificationIndex = detector.indexOf("'EMAIL_VERIFICATION_INPUT',", prioritiesIndex)
    assert.ok(recoveryIndex > 0 && verificationIndex > 0 && recoveryIndex < verificationIndex)
})
