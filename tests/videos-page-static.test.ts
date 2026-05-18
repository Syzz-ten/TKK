import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

test('videos page exposes metric refresh, source link, collection timestamps, and primary review metrics', () => {
  const source = readFileSync(join(process.cwd(), 'src', 'app', 'videos', 'page.tsx'), 'utf8')
  const i18n = readFileSync(join(process.cwd(), 'src', 'lib', 'i18n.ts'), 'utf8')

  assert.match(source, /refreshVideoMetricsAction/)
  assert.match(source, /target="_blank"/)
  assert.match(source, /rel="noreferrer"/)
  assert.match(source, /latestSnapshot\?\.url \?\? video\.url/)
  assert.match(source, /className="source-video-link"/)
  assert.match(source, /{sourceVideoUrl}/)
  assert.doesNotMatch(source, /compact-link-button/)
  assert.match(i18n, /刷新指标/)
  assert.match(i18n, /打开源视频/)
  assert.match(i18n, /上次采集/)
  assert.match(i18n, /本次采集/)
  assert.match(i18n, /收藏/)
})
