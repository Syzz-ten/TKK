import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { TasksWorkbenchShell, TASKS_WORKBENCH_TEST_IDS } from '../src/app/tasks/workbench-shell'
import {
  classifyPausedRunState,
  resolveTasksWorkbenchFocus,
  type WorkbenchRunSignals,
} from '../src/lib/runtime/tasks-workbench'
import type { CrawlSession, SourcingTask } from '../src/lib/types'

function makeRun(overrides: Partial<CrawlSession> = {}): CrawlSession {
  return {
    id: 'run-1',
    sourcingTaskId: 'task-1',
    sourcingTaskName: 'Task 1',
    sessionProfileId: 'session-1',
    presetId: 'preset-1',
    sessionProfileName: 'Session',
    presetName: 'Preset',
    keywordText: 'pregnancy',
    approvedCountTarget: 20,
    collectedCountLimit: 100,
    collectedCount: 0,
    approvedCount: 0,
    maxDurationSeconds: 25,
    seenTotalCount: 0,
    discoveredUniqueCount: 0,
    duplicatesCount: 0,
    skippedDurationCount: 0,
    inaccessibleCount: 0,
    status: 'running',
    sourceContext: 'keyword_player',
    progressNote: null,
    lastErrorText: null,
    startedAt: '2026-05-06T09:00:00.000Z',
    finishedAt: null,
    createdAt: '2026-05-06T09:00:00.000Z',
    ...overrides,
  }
}

function makeTask(overrides: Partial<SourcingTask> = {}): SourcingTask {
  return {
    id: 'task-1',
    name: 'Task 1',
    sessionProfileId: 'session-1',
    presetId: 'preset-1',
    sessionProfileName: 'Session',
    presetName: 'Preset',
    keywordText: 'pregnancy',
    approvedCountTarget: 20,
    collectedCountLimit: 100,
    collectedCount: 0,
    queuedCount: 0,
    triagedOutCount: 0,
    enrichingCount: 0,
    readyForReviewCount: 0,
    approvedCount: 0,
    rejectedCount: 0,
    retryNeededCount: 0,
    status: 'active',
    progressNote: 'Active task.',
    startedAt: '2026-05-06T09:00:00.000Z',
    finishedAt: null,
    createdAt: '2026-05-06T09:00:00.000Z',
    updatedAt: '2026-05-06T09:00:00.000Z',
    ...overrides,
  }
}

describe('classifyPausedRunState', () => {
  it('marks recent operator-blocked paused runs as actionable', () => {
    const result = classifyPausedRunState({
      crawlSession: makeRun({
        status: 'paused',
        progressNote: 'Waiting for manual login before continue.',
        createdAt: '2026-05-06T09:00:00.000Z',
      }),
      sourcingTask: makeTask(),
      isHidden: false,
      latestEventType: 'evidence_gate_blocked',
      latestEventCreatedAt: '2026-05-06T09:05:00.000Z',
      hasManualActionEvent: true,
      hasBlockingEvent: false,
      nowIso: '2026-05-06T12:00:00.000Z',
    })

    assert.equal(result.effectivePausedState, 'paused_actionable')
    assert.match(result.reasonCode, /active_task/)
  })

  it('marks stale paused exception runs as historical', () => {
    const result = classifyPausedRunState({
      crawlSession: makeRun({
        status: 'paused',
        progressNote: 'Old attach failed validation run.',
        lastErrorText: 'attach failed on old validation run',
        createdAt: '2026-05-01T09:00:00.000Z',
      }),
      sourcingTask: makeTask({ status: 'collected_limit_reached' }),
      isHidden: false,
      latestEventType: 'attach_failed',
      latestEventCreatedAt: '2026-05-01T09:05:00.000Z',
      hasManualActionEvent: false,
      hasBlockingEvent: true,
      nowIso: '2026-05-06T12:00:00.000Z',
    })

    assert.equal(result.effectivePausedState, 'paused_historical_exception')
  })
})

describe('resolveTasksWorkbenchFocus', () => {
  const nowIso = '2026-05-06T12:00:00.000Z'

  it('focuses an explicitly requested visible run only', () => {
    const result = resolveTasksWorkbenchFocus({
      requestedCrawlSessionId: 'run-requested',
      visibleCrawlSessions: [
        makeRun({ id: 'run-requested', status: 'completed' }),
        makeRun({ id: 'run-other', status: 'running', createdAt: '2026-05-06T10:00:00.000Z' }),
      ],
      visibleSourcingTasks: [makeTask()],
      nowIso,
    })

    assert.equal(result.focusState, 'requested_run')
    assert.equal(result.focusedCrawlSessionId, 'run-requested')
  })

  it('reports missing requested runs without fallback', () => {
    const result = resolveTasksWorkbenchFocus({
      requestedCrawlSessionId: 'run-missing',
      visibleCrawlSessions: [makeRun({ id: 'run-other', status: 'running' })],
      visibleSourcingTasks: [makeTask()],
      nowIso,
    })

    assert.equal(result.focusState, 'requested_run_missing')
    assert.equal(result.focusedCrawlSessionId, null)
    assert.equal(result.missingRequestedRun, true)
  })

  it('prefers active runs over older failed and stale paused runs', () => {
    const signals: Record<string, WorkbenchRunSignals> = {
      'run-paused-old': {
        latestEventType: 'attach_failed',
        latestAuditableEventType: null,
        latestEventCreatedAt: '2026-05-01T09:05:00.000Z',
        latestAuditableEventCreatedAt: null,
        hasManualActionEvent: false,
        hasBlockingEvent: true,
      },
    }
    const result = resolveTasksWorkbenchFocus({
      requestedCrawlSessionId: null,
      visibleCrawlSessions: [
        makeRun({ id: 'run-failed-old', status: 'failed', createdAt: '2026-05-02T09:00:00.000Z' }),
        makeRun({
          id: 'run-paused-old',
          status: 'paused',
          progressNote: 'Old attach failed validation run.',
          lastErrorText: 'attach failed',
          createdAt: '2026-05-01T09:00:00.000Z',
        }),
        makeRun({ id: 'run-active', status: 'running', createdAt: '2026-05-06T11:00:00.000Z' }),
      ],
      visibleSourcingTasks: [makeTask()],
      runSignalsById: signals,
      nowIso,
    })

    assert.equal(result.focusState, 'active_run')
    assert.equal(result.focusedCrawlSessionId, 'run-active')
  })

  it('falls back to an active task empty state when no visible run exists', () => {
    const result = resolveTasksWorkbenchFocus({
      requestedCrawlSessionId: null,
      visibleCrawlSessions: [],
      visibleSourcingTasks: [makeTask({ id: 'task-empty', createdAt: '2026-05-06T11:00:00.000Z' })],
      nowIso,
    })

    assert.equal(result.focusState, 'active_task_empty')
    assert.equal(result.focusedSourcingTaskId, 'task-empty')
  })

  it('falls back to the most recent completed run and never to failed', () => {
    const result = resolveTasksWorkbenchFocus({
      requestedCrawlSessionId: null,
      visibleCrawlSessions: [
        makeRun({ id: 'run-failed', status: 'failed', createdAt: '2026-05-06T11:00:00.000Z' }),
        makeRun({ id: 'run-completed', status: 'completed', createdAt: '2026-05-06T10:30:00.000Z' }),
      ],
      visibleSourcingTasks: [],
      nowIso,
    })

    assert.equal(result.focusState, 'recent_completed_run')
    assert.equal(result.focusedCrawlSessionId, 'run-completed')
  })
})

describe('TasksWorkbenchShell', () => {
  it('renders stable workbench test ids for regression checks', () => {
    const html = renderToStaticMarkup(
      TasksWorkbenchShell({
        stickyBar: 'sticky',
        mainPanel: 'main',
        evidencePanel: 'evidence',
        controlsPanel: 'controls',
        runListPanel: 'runs',
      }),
    )

    const eventStreamHook = `data-testid="${TASKS_WORKBENCH_TEST_IDS.eventStream}"`
    const htmlWithEventStream = renderToStaticMarkup(
      TasksWorkbenchShell({
        stickyBar: 'sticky',
        mainPanel: [
          'main',
          createElement('div', {
            key: 'event-stream',
            'data-testid': TASKS_WORKBENCH_TEST_IDS.eventStream,
          }, 'events'),
        ],
        evidencePanel: 'evidence',
        controlsPanel: 'controls',
        runListPanel: 'runs',
      }),
    )

    for (const testId of [
      TASKS_WORKBENCH_TEST_IDS.stickyBar,
      TASKS_WORKBENCH_TEST_IDS.mainPanel,
      TASKS_WORKBENCH_TEST_IDS.evidencePanel,
      TASKS_WORKBENCH_TEST_IDS.controls,
      TASKS_WORKBENCH_TEST_IDS.runList,
    ]) {
      assert.match(html, new RegExp(`data-testid="${testId}"`))
    }
    assert.match(htmlWithEventStream, new RegExp(eventStreamHook))
  })
})
