import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

const root = process.cwd()

function readProjectFile(path: string) {
  return readFileSync(join(root, path), 'utf8')
}

function extractQuickStartBlock(tasksPage: string) {
  const start = tasksPage.indexOf('<article className="tasks-workbench-quickstart-card">')
  assert.notEqual(start, -1, 'quick start article should exist')
  const end = tasksPage.indexOf('<article className="tasks-workbench-progress-card">', start)
  assert.notEqual(end, -1, 'progress card should follow quick start')
  return tasksPage.slice(start, end)
}

test('tasks quick start defaults to no preset and a neutral keyword placeholder', () => {
  const tasksPage = readProjectFile('src/app/tasks/page.tsx')
  const i18n = readProjectFile('src/lib/i18n.ts')

  assert.match(
    tasksPage,
    /<select id="quickPresetId" name="presetId" defaultValue="">/,
    'quick start preset select should default to the explicit no-preset option',
  )
  assert.doesNotMatch(
    tasksPage,
    /defaultValue=\{presets\[0\]\?\.id \?\? ''\}/,
    'quick start should not auto-select the first historical preset',
  )
  assert.match(i18n, /keyword: '输入本次要搜索的关键词或短语'/)
  assert.doesNotMatch(i18n, /keyword: 'pregnancy'/)
  assert.match(tasksPage, /'隐藏此预设'/)
  assert.doesNotMatch(tasksPage, /删除并隐藏此预设/)
})

test('tasks quick start stays lightweight while profile management stays in detailed settings', () => {
  const tasksPage = readProjectFile('src/app/tasks/page.tsx')
  const quickStart = extractQuickStartBlock(tasksPage)

  assert.match(tasksPage, /快速开始任务|Quick start task/)
  assert.doesNotMatch(quickStart, /管理判断依据|Manage analysis profiles/)
  assert.doesNotMatch(quickStart, /name="analysisProfileId"/)
  assert.doesNotMatch(
    quickStart,
    /name=\{ANALYSIS_PROFILE_FIELD_NAMES\.(promptInstructions|jsonSchemaHint|acceptanceNotes)\}|name="promptInstructions"|name="jsonSchemaHint"|name="acceptanceNotes"/,
  )
  assert.match(tasksPage, /管理判断依据|Manage analysis profiles/)
  assert.match(tasksPage, /name="analysisProfileId"/)
})

test('tasks quick start renders a read-only analysis profile hint without changing submitted fields', () => {
  const tasksPage = readProjectFile('src/app/tasks/page.tsx')
  const quickStart = extractQuickStartBlock(tasksPage)
  const hint = readProjectFile('src/app/tasks/quick-analysis-profile-hint.tsx')

  assert.match(quickStart, /<QuickAnalysisProfileHint/)
  assert.match(hint, /当前判断依据|Current analysis profile/)
  assert.match(hint, /默认真人素材判断 \/ Default Real-Footage Review/)
  assert.doesNotMatch(hint, /name="analysisProfileId"/)
  assert.doesNotMatch(hint, /startCrawlSessionAction|createAnalysisProfileAction|updateAnalysisProfileAction/)
})
