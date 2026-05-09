import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, describe, it } from 'node:test'

import {
  DetachedTsxLaunchError,
  getDetachedTsxSpawnSpec,
  preflightDetachedTsx,
  spawnDetachedTsx,
} from '@/lib/process'

const tempDirs: string[] = []

function createWorkerRuntimeFixture(options?: {
  includeNode?: boolean
  includeTsx?: boolean
  includeScript?: boolean
}) {
  const root = mkdtempSync(join(tmpdir(), 'tkcclto-process-launch-'))
  tempDirs.push(root)

  const nodePath = join(root, process.platform === 'win32' ? 'node.exe' : 'node')
  const tsxPath = join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs')
  const scriptPath = join(root, 'scripts', 'check-session-state.ts')

  if (options?.includeNode !== false) {
    writeFileSync(nodePath, '')
  }

  if (options?.includeTsx !== false) {
    mkdirSync(join(root, 'node_modules', 'tsx', 'dist'), { recursive: true })
    writeFileSync(tsxPath, '')
  }

  if (options?.includeScript !== false) {
    mkdirSync(join(root, 'scripts'), { recursive: true })
    writeFileSync(scriptPath, '')
  }

  return {
    root,
    nodePath,
    tsxPath,
    scriptPath,
    scriptRelativePath: 'scripts/check-session-state.ts',
  }
}

function assertDetachedTsxLaunchError(error: unknown, code: DetachedTsxLaunchError['code']) {
  assert.ok(error instanceof DetachedTsxLaunchError)
  assert.equal(error.code, code)
  assert.match(error.message, new RegExp(code))
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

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

describe('preflightDetachedTsx', () => {
  it('passes when node, tsx, and the worker script are present', () => {
    const fixture = createWorkerRuntimeFixture()

    const result = preflightDetachedTsx(fixture.scriptRelativePath, {
      cwd: fixture.root,
      execPath: fixture.nodePath,
    })

    assert.equal(result.command, fixture.nodePath)
    assert.equal(result.tsxCliPath, fixture.tsxPath)
    assert.equal(result.scriptPath, fixture.scriptPath)
  })

  it('reports node_missing when the node executable path is not a file', () => {
    const fixture = createWorkerRuntimeFixture({ includeNode: false })

    assert.throws(
      () => preflightDetachedTsx(fixture.scriptRelativePath, {
        cwd: fixture.root,
        execPath: fixture.nodePath,
      }),
      (error) => {
        assertDetachedTsxLaunchError(error, 'node_missing')
        return true
      },
    )
  })

  it('reports tsx_missing when the tsx CLI is not present', () => {
    const fixture = createWorkerRuntimeFixture({ includeTsx: false })

    assert.throws(
      () => preflightDetachedTsx(fixture.scriptRelativePath, {
        cwd: fixture.root,
        execPath: fixture.nodePath,
      }),
      (error) => {
        assertDetachedTsxLaunchError(error, 'tsx_missing')
        return true
      },
    )
  })

  it('reports script_missing when the worker script is not present', () => {
    const fixture = createWorkerRuntimeFixture({ includeScript: false })

    assert.throws(
      () => preflightDetachedTsx(fixture.scriptRelativePath, {
        cwd: fixture.root,
        execPath: fixture.nodePath,
      }),
      (error) => {
        assertDetachedTsxLaunchError(error, 'script_missing')
        return true
      },
    )
  })
})

describe('spawnDetachedTsx', () => {
  it('does not call spawn when preflight fails', () => {
    const fixture = createWorkerRuntimeFixture({ includeTsx: false })
    let spawnCalled = false

    assert.throws(
      () => spawnDetachedTsx(fixture.scriptRelativePath, [], {
        cwd: fixture.root,
        execPath: fixture.nodePath,
        spawn: () => {
          spawnCalled = true
          return { unref() {} }
        },
      }),
      (error) => {
        assertDetachedTsxLaunchError(error, 'tsx_missing')
        return true
      },
    )

    assert.equal(spawnCalled, false)
  })

  it('wraps synchronous spawn failures as spawn_failed', () => {
    const fixture = createWorkerRuntimeFixture()

    assert.throws(
      () => spawnDetachedTsx(fixture.scriptRelativePath, [], {
        cwd: fixture.root,
        execPath: fixture.nodePath,
        spawn: () => {
          throw new Error('boom')
        },
      }),
      (error) => {
        assertDetachedTsxLaunchError(error, 'spawn_failed')
        return true
      },
    )
  })
})
