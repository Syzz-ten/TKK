import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  continueSourcingTaskAction,
  createMonitoredAccountAction,
  createSessionProfileAction,
  createTaskPresetAction,
  hideSourcingTaskAction,
  launchSessionBrowserAction,
  refreshSessionLoginStateAction,
  saveAnalysisEvaluationAction,
  setActiveSessionProfileAction,
  startCrawlSessionAction,
  updateTaskPresetAction,
} from '../src/lib/actions'
import { resetDbForTests } from '../src/lib/db'
import {
  createSessionProfile,
  createSourcingTask,
  getActiveSessionProfile,
  listCrawlSessions,
  setActiveSessionProfile,
  updateSourcingTaskStatus,
} from '../src/lib/repository'

type RedirectError = Error & { digest?: string }

function makeForm(entries: Record<string, string> = {}) {
  const formData = new FormData()

  for (const [key, value] of Object.entries(entries)) {
    formData.set(key, value)
  }

  return formData
}

function getRedirectTarget(error: unknown) {
  assert.ok(error instanceof Error)
  const digest = (error as RedirectError).digest
  if (!digest?.startsWith('NEXT_REDIRECT;')) {
    assert.fail(`Expected a Next redirect, received ${digest}`)
  }
  return digest.split(';')[2] ?? ''
}

async function expectRedirect(action: () => Promise<unknown>, expectedTarget: string) {
  try {
    await action()
  } catch (error) {
    assert.equal(getRedirectTarget(error), expectedTarget)
    return
  }

  assert.fail(`Expected redirect to ${expectedTarget}`)
}

async function withTempDatabase(fn: () => Promise<void> | void) {
  const previousCwd = process.cwd()
  const tempDirectory = mkdtempSync(join(tmpdir(), 'tkcclto-action-feedback-test-'))

  try {
    process.chdir(tempDirectory)
    resetDbForTests()
    await fn()
  } finally {
    resetDbForTests()
    process.chdir(previousCwd)
    rmSync(tempDirectory, { recursive: true, force: true })
  }
}

function createReadySession() {
  const result = createSessionProfile({
    name: 'Ready session',
    platformUsername: '@ready_session',
    browserEngine: 'chrome',
    notes: '',
  })

  assert.ok(result.session)
  return result.session
}

test('session action failures redirect with visible actionError codes', async () => {
  await withTempDatabase(async () => {
    await expectRedirect(
      () => createSessionProfileAction(makeForm()),
      '/sessions?actionError=missing_session_name',
    )

    await expectRedirect(
      () => refreshSessionLoginStateAction(makeForm()),
      '/sessions?actionError=missing_session_id',
    )

    const session = createReadySession()
    setActiveSessionProfile(session.id)

    await expectRedirect(
      () => setActiveSessionProfileAction(makeForm({ sessionId: 'missing-session' })),
      '/sessions?actionError=session_not_found',
    )
    assert.equal(getActiveSessionProfile()?.id, session.id)
  })
})

test('task preset failures redirect with visible actionError codes', async () => {
  await withTempDatabase(async () => {
    await expectRedirect(
      () => createTaskPresetAction(makeForm()),
      '/tasks?actionError=missing_preset_name',
    )

    await expectRedirect(
      () => updateTaskPresetAction(makeForm({ presetId: 'missing-preset', name: 'Preset' })),
      '/tasks?actionError=preset_not_found',
    )
  })
})

test('task action failures redirect without starting a run', async () => {
  await withTempDatabase(async () => {
    await expectRedirect(
      () => hideSourcingTaskAction(makeForm()),
      '/tasks?actionError=missing_task_id',
    )

    await expectRedirect(
      () => continueSourcingTaskAction(makeForm({ sourcingTaskId: 'missing-task' })),
      '/tasks?actionError=task_not_found',
    )

    await expectRedirect(
      () => startCrawlSessionAction(makeForm()),
      '/tasks?actionError=start_missing_session',
    )

    const session = createReadySession()
    await expectRedirect(
      () => startCrawlSessionAction(makeForm({ sessionId: session.id })),
      '/tasks?actionError=start_missing_keyword',
    )

    assert.equal(listCrawlSessions().length, 0)
  })
})

test('completed tasks report task_already_complete instead of creating continuation runs', async () => {
  await withTempDatabase(async () => {
    const session = createReadySession()
    const sourcingTaskId = createSourcingTask({
      sessionProfileId: session.id,
      presetId: null,
      keywordText: 'pregnancy vlog',
      approvedCountTarget: 20,
      collectedCountLimit: 100,
    })
    updateSourcingTaskStatus(sourcingTaskId, 'completed', { finished: true })

    await expectRedirect(
      () => continueSourcingTaskAction(makeForm({ sourcingTaskId })),
      '/tasks?actionError=task_already_complete',
    )

    assert.equal(listCrawlSessions().length, 0)
  })
})

test('account and evaluation failures redirect with visible actionError codes', async () => {
  await withTempDatabase(async () => {
    await expectRedirect(
      () => createMonitoredAccountAction(makeForm()),
      '/accounts?actionError=missing_account_handle',
    )

    await expectRedirect(
      () => saveAnalysisEvaluationAction(makeForm({ returnTo: '/evaluations?status=unevaluated&provider=local' })),
      '/evaluations?status=unevaluated&provider=local&actionError=evaluation_invalid_submission',
    )
  })
})

test('returnTo accepts only whitelisted local paths', async () => {
  await withTempDatabase(async () => {
    await expectRedirect(
      () => launchSessionBrowserAction(makeForm({ returnTo: '/tasks?crawlSessionId=run-1' })),
      '/tasks?crawlSessionId=run-1&actionError=missing_session_id',
    )

    await expectRedirect(
      () => launchSessionBrowserAction(makeForm({ returnTo: '/not-allowed?x=1' })),
      '/sessions?actionError=missing_session_id',
    )
  })
})

test('returnTo rejects external and unusual redirect targets', async () => {
  await withTempDatabase(async () => {
    const rejectedTargets = [
      'http://tkcclto.local/tasks',
      'https://evil.example/tasks',
      '//evil.example/tasks',
      'javascript:alert(1)',
      '\\tasks',
    ]

    for (const returnTo of rejectedTargets) {
      await expectRedirect(
        () => launchSessionBrowserAction(makeForm({ returnTo })),
        '/sessions?actionError=missing_session_id',
      )
    }
  })
})
