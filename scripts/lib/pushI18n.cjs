'use strict'

/**
 * 推送文本本地化（与面板展示层共用同一套词典的离线副本）。
 *
 * 词典文件由仪表盘仓库 `rewards-dashboard/public/i18n/` 同步而来，放在
 * `scripts/lib/i18n/` 下（Docker 运行时会复制 `scripts/lib/`）。
 * 机器人日志正文保持英文原文（解析/搜索仍按英文匹配），只在推送时渲染译文。
 */

const { logTitleLabel } = require('./i18n/logTitles.cjs')
const { translateLogMessage } = require('./i18n/logMessages.cjs')

/** 日志标题 → 语言标签；未收录的标题原样返回。 */
function translateTitle(title, locale) {
    return logTitleLabel(title, locale) || title || ''
}

/** 日志正文 → 语言文本；未命中任何规则时原样返回。 */
function translateMessage(message, locale) {
    return translateLogMessage(message, locale) || message || ''
}

/** 中文版自带的中文摘要日志（`*-摘要`）：英文界面下与面板一致不展示、不推送。 */
function isSummaryOnlyTitle(title) {
    return /-摘要$/.test(String(title || ''))
}

module.exports = { translateTitle, translateMessage, isSummaryOnlyTitle }
