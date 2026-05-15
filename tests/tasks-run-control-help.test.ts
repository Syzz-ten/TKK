import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { TaskRunControlHelp } from '../src/app/tasks/run-control-help'

describe('TaskRunControlHelp', () => {
  it('explains current run controls without promising manual pause or resume', () => {
    const html = renderToStaticMarkup(createElement(TaskRunControlHelp, { locale: 'zh-CN' }))

    assert.match(html, /运行控制说明/)
    assert.match(html, /当前版本没有/)
    assert.match(html, /手动暂停当前任务/)
    assert.match(html, /首页测试对应 AI 服务/)
    assert.match(html, /会话页刷新状态/)
    assert.match(html, /当前没有可用的恢复入口/)
    assert.doesNotMatch(html, /恢复按钮/)
  })
})
