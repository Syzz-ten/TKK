import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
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
import { getDb, resetDbForTests } from '../src/lib/db'
import {
  createSessionProfile,
  createSourcingTask,
  getSourcingTaskById,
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
    assert.fail(`Expected a Next redirect, received ${digest}. Message: ${error.message}`)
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
    await new Promise((resolve) => setTimeout(resolve, 250))
    rmSync(tempDirectory, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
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
  getDb()
    .prepare(`
      UPDATE session_profiles
      SET login_state = 'ready',
        login_state_detail = 'search_ready',
        login_state_message = 'Ready for tests.'
      WHERE id = ?
    `)
    .run(result.session.id)
  return result.session
}

function createNoopWorkerRuntime() {
  mkdirSync(join(process.cwd(), 'node_modules', 'tsx', 'dist'), { recursive: true })
  writeFileSync(join(process.cwd(), 'node_modules', 'tsx', 'dist', 'cli.mjs'), 'process.exit(0)\n')
  mkdirSync(join(process.cwd(), 'scripts'), { recursive: true })
  writeFileSync(join(process.cwd(), 'scripts', 'crawl-runner.ts'), '')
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

test('retry-needed active tasks create recovery runs without expanding collected limit', async () => {
  await withTempDatabase(async () => {
    createNoopWorkerRuntime()
    const session = createReadySession()
    const sourcingTaskId = createSourcingTask({
      sessionProfileId: session.id,
      presetId: null,
      keywordText: 'postpartum recovery',
      approvedCountTarget: 20,
      collectedCountLimit: 50,
    })

    getDb()
      .prepare(`
        UPDATE sourcing_tasks
        SET retry_needed_count = 2,
          progress_note = 'Evidence gate blocked by AI invalid JSON.'
        WHERE id = ?
      `)
      .run(sourcingTaskId)

    const beforeTask = getSourcingTaskById(sourcingTaskId)
    assert.equal(beforeTask?.collectedCountLimit, 50)

    let redirectTarget = ''
    try {
      await continueSourcingTaskAction(makeForm({ sourcingTaskId }))
    } catch (error) {
      redirectTarget = getRedirectTarget(error)
    }

    assert.match(redirectTarget, /^\/tasks\?runStarted=1&crawlSessionId=/)
    const crawlSessions = listCrawlSessions()
    assert.equal(crawlSessions.length, 1)
    assert.equal(crawlSessions[0]?.sourcingTaskId, sourcingTaskId)
    assert.equal(crawlSessions[0]?.collectedCountLimit, 50)
    assert.equal(getSourcingTaskById(sourcingTaskId)?.collectedCountLimit, 50)
  })
})

test('collected-limit continuation still expands collected limit before creating a run', async () => {
  await withTempDatabase(async () => {
    createNoopWorkerRuntime()
    const session = createReadySession()
    const sourcingTaskId = createSourcingTask({
      sessionProfileId: session.id,
      presetId: null,
      keywordText: 'pregnancy vlog',
      approvedCountTarget: 20,
      collectedCountLimit: 50,
    })
    updateSourcingTaskStatus(sourcingTaskId, 'collected_limit_reached')

    let redirectTarget = ''
    try {
      await continueSourcingTaskAction(makeForm({ sourcingTaskId }))
    } catch (error) {
      redirectTarget = getRedirectTarget(error)
    }

    assert.match(redirectTarget, /^\/tasks\?runStarted=1&crawlSessionId=/)
    const crawlSessions = listCrawlSessions()
    assert.equal(crawlSessions.length, 1)
    assert.equal(crawlSessions[0]?.sourcingTaskId, sourcingTaskId)
    assert.equal(crawlSessions[0]?.collectedCountLimit, 150)
    assert.equal(getSourcingTaskById(sourcingTaskId)?.collectedCountLimit, 150)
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
