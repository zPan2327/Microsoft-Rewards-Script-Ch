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
const loginSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'browser', 'auth', 'Login.ts'), 'utf8')
const totpSrc = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'browser', 'auth', 'methods', 'Totp2FALogin.ts'),
    'utf8'
)
const recoverySrc = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'browser', 'auth', 'methods', 'RecoveryEmailLogin.ts'),
    'utf8'
)

test('邮箱填充选择器兼容 LoginStateDetector 的 input#usernameEntry', () => {
    assert.match(detectorSrc, /emailEntry:\s*'input#usernameEntry'/)
    assert.match(emailLoginSrc, /input#usernameEntry:visible/)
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

test('密码选择器使用 :is 兼容写法，不再只依赖通用 type=', () => {
    assert.match(
        emailLoginSrc,
        /:is\(\[data-testid="passwordEntry"\] input, input\[data-testid="passwordEntry"\], input\[type="password"\]\)/
    )
    assert.match(emailLoginSrc, /:is\(button\[data-testid="primaryButton"\], button\[type="submit"\]\)/)
    assert.doesNotMatch(emailLoginSrc, /locator\(`input\[type="\$\{field\}"\]:visible`\)/)
})

// Issue #1 回归（ch.7 未修掉的那一半）：备用邮箱/身份验证页也提供 input[type="email"]，
// 邮箱分支若保留通用 input[type=email]，locator.first() 会命中验证框，
// 把主邮箱填进去并触发微软「备选电子邮件不匹配，应以 xx 开头」。
test('邮箱分支只填 #usernameEntry，不会命中备用邮箱输入框', () => {
    assert.doesNotMatch(emailLoginSrc, /:is\(input#usernameEntry,\s*input\[type="email"\]\)/)
    assert.doesNotMatch(emailLoginSrc, /input#usernameEntry,\s*input\[type="email"\]/)
})

// Issue #1 回归：检测器只认 [data-testid="proof-confirmation"] 会漏判 —— 实测账号 1 的
// 备用邮箱页没有这个容器，于是被当成 EMAIL_INPUT。必须再加「非 #usernameEntry 的可见
// email 输入框」这一结构性特征，以及副标题掩码提示作为兜底。
test('备用邮箱页特征不依赖 proof-confirmation 容器', () => {
    assert.match(detectorSrc, /const ALTERNATE_EMAIL_HINT/)
    assert.match(detectorSrc, /querySelectorAll<HTMLInputElement>\('input\[type="email"\]'\)/)
    assert.match(detectorSrc, /element\.id !== 'usernameEntry'/)
    assert.match(detectorSrc, /const alternateEmailView\s*=/)
    // 排除逻辑必须发生在优先级选择之前
    const filterIndex = detectorSrc.indexOf("foundStates.filter(state => state !== 'EMAIL_INPUT')")
    const prioritiesIndex = detectorSrc.indexOf('const priorities')
    assert.ok(filterIndex > 0 && prioritiesIndex > 0 && filterIndex < prioritiesIndex)
    // 备用邮箱状态必须优先于需交互 stdin 的验证码状态，保证后台环境能用配置的 recoveryEmail
    const recoveryIndex = detectorSrc.indexOf("'RECOVERY_EMAIL_INPUT',", prioritiesIndex)
    const verificationIndex = detectorSrc.indexOf("'EMAIL_VERIFICATION_INPUT',", prioritiesIndex)
    assert.ok(recoveryIndex > 0 && verificationIndex > 0 && recoveryIndex < verificationIndex)
})

// 检测器判断成 EMAIL_INPUT 但页面没有账号输入框时，Login 必须走备用邮箱流程，
// 而不是继续把主邮箱往验证框里填。
test('EMAIL_INPUT 分支带 #usernameEntry 安全阀并等待视图切换', () => {
    assert.match(loginSrc, /if \(!\(await this\.checkSelector\(page, this\.selectors\.emailEntry\)\)\)/)
    assert.match(loginSrc, /this\.recoveryLogin\.handle\(page, account\?\.recoveryEmail\)/)
    assert.match(loginSrc, /waitForStateToChange\(page, 'EMAIL_INPUT'\)/)
})

// 微软在填错备用邮箱后停在错误提示上，不再退回验证页；此时应重填 recoveryEmail 而不是直接失败。
test('备选电子邮件不匹配时可自愈重试', () => {
    assert.match(loginSrc, /function isAlternateEmailMismatch/)
    assert.match(loginSrc, /recoveryMismatchRetried/)
    assert.match(loginSrc, /isAlternateEmailMismatch\(errorMsg\)/)
})

// Issue #1 账号 2：只能邮箱验证码的账号会在 OTP → 后退 → 邮箱输入之间循环，
// 连续同状态的 sameStateCount 保护抓不到 2 状态循环，必须有访问次数上限快速失败。
test('OTP 状态循环有次数上限，不再空转到迭代上限', () => {
    assert.match(loginSrc, /const stateVisits = new Map<LoginState, number>\(\)/)
    assert.match(loginSrc, /state === 'OTP_CODE_ENTRY' && visits >= 3/)
})

// 备用邮箱页的输入框形态不统一，填充必须按优先级解析：专用选择器 → 非 #usernameEntry 的
// email 框 → 任意 email 框（复用 id 时兜底）。直接 .first() 通用选择器会命中残留的旧账号框。
test('备用邮箱填充按优先级解析输入框', () => {
    assert.match(recoverySrc, /input#proof-confirmation-email-input/)
    assert.match(recoverySrc, /inputSelectorPriority/)
    assert.match(recoverySrc, /'input\[type="email"\]:not\(#usernameEntry\)'/)
    const priorityIndex = recoverySrc.indexOf('inputSelectorPriority = [')
    const dedicatedIndex = recoverySrc.indexOf('proof-confirmation-email-input')
    const notUsernameIndex = recoverySrc.indexOf('input[type="email"]:not(#usernameEntry)')
    const genericIndex = recoverySrc.indexOf('\'input[type="email"]\'')
    assert.ok(priorityIndex > 0 && dedicatedIndex > 0 && notUsernameIndex > 0 && genericIndex > 0)
    assert.ok(dedicatedIndex < notUsernameIndex && notUsernameIndex < genericIndex)
    // 填充不能再直接用 waitFor 的通用选择器 .first()
    assert.doesNotMatch(
        recoverySrc,
        /const input = page\.locator\(`:is\(\$\{this\.textInputSelector\}\):visible`\)\.first\(\)/
    )
})

// 上游 issue #651：验证页在过渡动画期间与账号页同时可见，优先级里 EMAIL_INPUT 排在验证状态
// 之前就会把主邮箱填进验证框。验证状态必须排在 EMAIL_INPUT 之前。
test('验证状态优先级高于 EMAIL_INPUT', () => {
    const prioritiesIndex = detectorSrc.indexOf('const priorities')
    const emailInputIndex = detectorSrc.indexOf("'EMAIL_INPUT',", prioritiesIndex)
    const recoveryIndex = detectorSrc.indexOf("'RECOVERY_EMAIL_INPUT',", prioritiesIndex)
    const verificationIndex = detectorSrc.indexOf("'EMAIL_VERIFICATION_INPUT',", prioritiesIndex)
    assert.ok(emailInputIndex > 0 && recoveryIndex > 0 && verificationIndex > 0)
    assert.ok(recoveryIndex < emailInputIndex)
    assert.ok(verificationIndex < emailInputIndex)
})

// 检测器不能只依赖 proof-confirmation 容器：验证框可能复用 #usernameEntry，
// 此时只能靠副标题的掩码/前缀提示识别（上游 #651 的复现路径）。
test('备用邮箱页识别不依赖 #usernameEntry 缺失', () => {
    assert.match(detectorSrc, /!hasCodeEntry && \(controls\.proofEmailInput \|\| ALTERNATE_EMAIL_HINT\.test/)
    assert.doesNotMatch(
        detectorSrc,
        /ALTERNATE_EMAIL_HINT\.test\(controls\.subtitleText\) && !hasCodeEntry && !controls\.visible\.emailEntry/
    )
})

// 上游 issue #651 第三个问题：TOTP 输入框只等 500ms，动画期间填进隐藏域。
test('TOTP 输入框等待时间足够渲染', () => {
    const totpSrc = fs.readFileSync(
        path.join(__dirname, '..', 'src', 'browser', 'auth', 'methods', 'Totp2FALogin.ts'),
        'utf8'
    )
    assert.match(totpSrc, /findCodeInput\(page, Math\.max\(timeout, 10000\)\)/)
    assert.match(totpSrc, /state: 'visible', timeout/)
    assert.doesNotMatch(totpSrc, /state: 'visible', timeout: 500 \}/)
    assert.doesNotMatch(totpSrc, /page\.\$\(this\.secondairyInputSelector\)/)
})

// 验证器代码页与邮箱验证码页 DOM 相同，只有副标题文案不同。
// 判成 OTP_CODE_ENTRY 时脚本永远不会填 TOTP（issue #1 账号 1 的 24 秒快速失败）。
test('验证器代码页按副标题判定为 2FA_TOTP', () => {
    assert.match(detectorSrc, /const AUTHENTICATOR_CODE_HINT/)
    assert.match(detectorSrc, /const authenticatorCodeView/)
    assert.match(detectorSrc, /controls\.visible\.totpInput && AUTHENTICATOR_CODE_HINT\.test\(controls\.subtitleText\)/)
    assert.match(detectorSrc, /foundStates = foundStates\.filter\(state => state !== 'OTP_CODE_ENTRY'\)/)
})

test('OTP 分支在配置了 TOTP 且有 otc 输入框时先填码', () => {
    assert.match(loginSrc, /account\?\.totpSecret && \(await this\.checkSelector\(page, this\.selectors\.totpInput\)\)/)
    assert.match(loginSrc, /await this\.totp2FALogin\.handle\(page, account\.totpSecret(?:, account\.email)?\)/)
})

// 验证器代码页的提交路径：新版页面「下一步」是 button[data-testid="primaryButton"] type="button"，
// 只认 button[type="submit"] 会点不到，TOTP 直接以「无法提交」失败（Issue #1 账号 1）。
test('验证器提交不再只认 button[type=submit]', () => {
    assert.match(totpSrc, /button\[data-testid="primaryButton"\]/)
    assert.match(totpSrc, /input\[type="submit"\]/)
    assert.match(totpSrc, /idSIButton9/)
})

test('验证器填码后先回车、无响应再点按钮', () => {
    assert.match(totpSrc, /press\('Enter'/)
    assert.match(totpSrc, /waitForInputResponse/)
    assert.match(totpSrc, /回车未触发提交，改为点击下一步按钮/)
})

test('验证器输入框覆盖新版 codeEntry 结构', () => {
    assert.match(totpSrc, /\[data-testid="codeEntry"\] input/)
    assert.match(totpSrc, /\[data-testid="codeInputWrapper"\] input/)
})
