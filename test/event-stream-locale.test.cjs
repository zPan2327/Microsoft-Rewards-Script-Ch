'use strict'

// 面板上报的新语言要经事件流回调通知控制接口（用于人工干预通知与推送文案）。

const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const { EventEmitter } = require('node:events')
const { pathToFileURL } = require('node:url')

const dist = path.join(__dirname, '..', 'dist', 'control-api', 'eventStream.js')
const hasDist = fs.existsSync(dist)
const skip = !hasDist && '需要先 npm run build'

function makeClient() {
    const req = new EventEmitter()
    req.headers = {}
    const res = new EventEmitter()
    res.writeHead = () => {}
    res.flushHeaders = () => {}
    res.write = () => true
    res.destroy = () => {}
    res.destroyed = false
    res.writableEnded = false
    res.socket = { setNoDelay() {}, setTimeout() {} }
    return { req, res }
}

test('eventStream：面板上报 locale 变化时触发 onLocaleChange', { skip }, async () => {
    const { createEventStream } = await import(pathToFileURL(dist).href)
    const source = new EventEmitter()
    source.getStatus = () => ({ ok: true })
    source.getLogs = () => ({ logs: [], latestLogId: 0 })

    const seen = []
    const handler = createEventStream(source, 10, { onLocaleChange: locale => seen.push(locale) })

    // 默认 zh-CN 不重复回调
    let client = makeClient()
    handler(client.req, client.res, new URL('http://127.0.0.1/events?locale=zh-CN'))
    assert.deepEqual(seen, [])
    client.res.emit('close')

    client = makeClient()
    handler(client.req, client.res, new URL('http://127.0.0.1/events?locale=en'))
    assert.deepEqual(seen, ['en'])
    client.res.emit('close')

    // 不支持的语言忽略
    client = makeClient()
    handler(client.req, client.res, new URL('http://127.0.0.1/events?locale=fr'))
    assert.deepEqual(seen, ['en'])
    client.res.emit('close')
    assert.equal(handler.locale(), 'en')

    client = makeClient()
    handler(client.req, client.res, new URL('http://127.0.0.1/events?locale=zh-CN'))
    assert.deepEqual(seen, ['en', 'zh-CN'])
    client.res.emit('close')
    assert.equal(handler.locale(), 'zh-CN')
})
