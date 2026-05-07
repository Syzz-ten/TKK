import assert from 'node:assert/strict'
import { join } from 'node:path'
import { describe, it } from 'node:test'

import { getDetachedTsxSpawnSpec } from '@/lib/process'

describe('getDetachedTsxSpawnSpec', () => {
  it('uses the current node executable with the tsx cli entrypoint', () => {
    const spec = getDetachedTsxSpawnSpec('scripts/check-session-state.ts', [
      'session-123',
      'https://www.tiktok.com/',
    ])

    assert.equal(spec.command, process.execPath)
    assert.deepEqual(spec.args, [
      join(process.cwd(), 'node_modules', 'tsx', 'dist', 'cli.mjs'),
      'scripts/check-session-state.ts',
      'session-123',
      'https://www.tiktok.com/',
    ])
  })
})
