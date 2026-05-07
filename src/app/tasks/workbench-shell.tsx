import type { ReactNode } from 'react'

export const TASKS_WORKBENCH_TEST_IDS = {
  stickyBar: 'tasks-workbench-sticky-bar',
  mainPanel: 'tasks-workbench-main-panel',
  evidencePanel: 'tasks-workbench-evidence-panel',
  eventStream: 'tasks-workbench-event-stream',
  runList: 'tasks-workbench-run-list',
  controls: 'tasks-workbench-controls',
} as const

export function TasksWorkbenchShell(props: {
  stickyBar: ReactNode
  mainPanel: ReactNode
  evidencePanel: ReactNode
  controlsPanel: ReactNode
  runListPanel: ReactNode
}) {
  return (
    <section className="tasks-workbench">
      <div
        className="surface-card section-card tasks-workbench-sticky-bar"
        data-testid={TASKS_WORKBENCH_TEST_IDS.stickyBar}
      >
        {props.stickyBar}
      </div>

      <div className="tasks-workbench-grid">
        <section
          className="surface-card section-card tasks-workbench-main-panel"
          data-testid={TASKS_WORKBENCH_TEST_IDS.mainPanel}
        >
          {props.mainPanel}
        </section>

        <aside
          className="surface-card section-card tasks-workbench-evidence-panel"
          data-testid={TASKS_WORKBENCH_TEST_IDS.evidencePanel}
        >
          {props.evidencePanel}
        </aside>
      </div>

      <section
        className="surface-card section-card tasks-workbench-controls"
        data-testid={TASKS_WORKBENCH_TEST_IDS.controls}
      >
        {props.controlsPanel}
      </section>

      <section
        className="surface-card section-card tasks-workbench-run-list"
        data-testid={TASKS_WORKBENCH_TEST_IDS.runList}
      >
        {props.runListPanel}
      </section>
    </section>
  )
}
