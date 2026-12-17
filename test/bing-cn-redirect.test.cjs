'use strict'

// Issue #4：中国网络下 www.bing.com/search 会 302 到 cn.bing.com/search。
// API 模式的 BingClient 不能把最终落在 cn.bing.com 当成「离开 Bing 会话」，
// reportActivity 也必须留在最终搜索页所在的 Bing host，否则 POST 会降级成 GET。
// 本测试直接对编译产物运行，因此执行前需要先 `npm run build`。

const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')

const { BingClient } = require(path.join(__dirname, '..', 'dist', 'rewards', 'shared', 'http', 'BingClient.js'))
const { BingSearchApi } = require(path.join(__dirname, '..', 'dist', 'rewards', 'api', 'search', 'BingSearchApi.js'))

const IG = 'A'.repeat(32)

function createBot(respond) {
    const requests = []

    const bot = {
        isMobile: 'desktop',
        config: { globalTimeout: '10sec' },
        accountLocale: { acceptLanguage: 'zh-CN' },
        userData: { currentPoints: 100 },
        signal: { throwIfAborted: () => undefined },
        browser: { userAgentManager: { getRequestHeaders: () => ({ 'User-Agent': 'test' }) } },
        logger: {
            debug: () => undefined,
            info: () => undefined,
            warn: () => undefined,
            error: () => undefined,
            success: () => undefined
        },
        sessionState: {
            browserRequest: async config => {
                requests.push(config)
                const result = await respond(config)
                return {
                    data: result.data ?? '',
                    status: result.status ?? 200,
                    statusText: 'OK',
                    headers: {},
                    config,
                    url: result.url,
                    hops: result.hops ?? []
                }
            }
        }
    }

    return { bot, requests }
}

test('BingClient 接受 www.bing.com 请求最终落在 cn.bing.com', async () => {
    const { bot } = createBot(() => ({ url: 'https://cn.bing.com/search?q=test&cvid=abc' }))
    const client = new BingClient(bot)

    const response = await client.request({ url: 'https://www.bing.com/search?q=test&cvid=abc' })

    assert.equal(response.url, 'https://cn.bing.com/search?q=test&cvid=abc')
})

test('BingClient 仍然拒绝离开 Bing 域的最终 URL', async () => {
    const { bot } = createBot(() => ({ url: 'https://login.live.com/login.srf' }))
    const client = new BingClient(bot)

    await assert.rejects(
        client.request({ url: 'https://www.bing.com/search?q=test' }),
        /Bing request left the authenticated Bing session/
    )
})

test('BingClient 仍然拒绝非 Bing 域的初始 URL', async () => {
    const { bot } = createBot(() => ({ url: 'https://www.bing.com/' }))
    const client = new BingClient(bot)

    await assert.rejects(client.request({ url: 'https://login.live.com/login.srf' }), /Expected a Bing request URL/)
})

test('API 搜索在 cn.bing.com 完成搜索与上报，且不在 www/cn 之间降级 POST', async () => {
    const finalSearchUrl = 'https://cn.bing.com/search?q=test&PC=U531&FORM=ANNTA1&cvid=abc'
    const reportBody = JSON.stringify({
        RewardsSessionData: {
            Balance: 110,
            PreviousBalance: 100,
            DailySearchPointsEarned: 5,
            DailySearchPointsLimit: 10
        }
    })
    const { bot, requests } = createBot(config => {
        if (config.method === 'GET') {
            return { data: `<html><script>IG:"${IG}"</script></html>`, url: finalSearchUrl }
        }
        return {
            data: `ModernRewards.ReportActivity(${reportBody});`,
            url: 'https://cn.bing.com/rewardsapp/reportActivity'
        }
    })

    const report = await new BingSearchApi(bot).report('test', { cvid: 'abc' })

    const getRequest = requests.find(request => request.method === 'GET')
    const postRequest = requests.find(request => request.method === 'POST')
    assert.ok(getRequest && postRequest, '应分别发出搜索 GET 与上报 POST')

    assert.equal(new URL(getRequest.url).origin, 'https://www.bing.com', '搜索仍从 www.bing.com 发起')
    assert.equal(new URL(postRequest.url).origin, 'https://cn.bing.com', '上报应留在最终搜索 host')
    assert.match(postRequest.url, /\/rewardsapp\/reportActivity\?/)
    assert.equal(postRequest.headers.Origin, 'https://cn.bing.com')
    assert.equal(postRequest.headers.Referer, finalSearchUrl)

    const body = new URLSearchParams(postRequest.data)
    assert.equal(body.get('url'), finalSearchUrl)
    assert.equal(body.get('V'), 'web')

    assert.equal(report.balance, 110)
    assert.equal(report.sessionBalanceDelta, 10)
})
