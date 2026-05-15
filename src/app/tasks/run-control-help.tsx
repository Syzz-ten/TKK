import type { Locale } from '@/lib/i18n'

export function TaskRunControlHelp({ locale }: { locale: Locale }) {
  if (locale === 'zh-CN') {
    return (
      <details className="tasks-workbench-details tasks-run-control-help">
        <summary>运行控制说明 / 出问题怎么办</summary>
        <div className="tasks-run-control-help-body">
          <p>当前版本没有“用户手动暂停当前任务”的独立按钮。</p>
          <p>异常暂停时，先看当前监控摘要和当前证据里的阻塞原因。</p>
          <p>AI 非 JSON / provider 失败：回首页测试对应 AI 服务。</p>
          <p>会话或登录问题：去会话页刷新状态，必要时重新打开登录。</p>
          <p>需要继续或重试时，使用页面已有的继续补刷/重试/启动新任务入口；当前没有可用入口时，页面会明确显示“当前没有可用的恢复入口”。</p>
        </div>
      </details>
    )
  }

  return (
    <details className="tasks-workbench-details tasks-run-control-help">
      <summary>Run controls / What to do when blocked</summary>
      <div className="tasks-run-control-help-body">
        <p>This version does not have a separate manual pause button for the current task.</p>
        <p>When a task pauses unexpectedly, first check the current summary and evidence blocker.</p>
        <p>AI non-JSON or provider failure: test the matching AI service on the home page.</p>
        <p>Session or login issue: refresh status on the sessions page or reopen login.</p>
        <p>To continue or retry, use the existing continuation/retry/start entry. If none is available, the page should say no recovery entry is currently available.</p>
      </div>
    </details>
  )
}
