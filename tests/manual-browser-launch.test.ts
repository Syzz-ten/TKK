import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import {
  buildManualBrowserLaunchArgs,
  clearSessionDebugPortFile,
  getSessionDebugPort,
  inspectSessionDebugPortFile,
} from '../src/lib/browser/manual-launch'

test('buildManualBrowserLaunchArgs opens a normal browser window with a dedicated user data dir and remote debugging port', () => {
  const args = buildManualBrowserLaunchArgs(
    'C:/Users/test/AppData/Local/TKCCLTO/browser-profiles/example',
    'https://www.tiktok.com/',
    43123,
  )

  assert.deepEqual(args, [
    '--user-data-dir=C:/Users/test/AppData/Local/TKCCLTO/browser-profiles/example',
    '--profile-directory=Default',
    '--remote-debugging-port=43123',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-sync',
    '--new-window',
    'https://www.tiktok.com/',
  ])
})

test('getSessionDebugPort is stable for the same session id', () => {
  assert.equal(getSessionDebugPort('sample-session-alpha'), getSessionDebugPort('sample-session-alpha'))
  assert.notEqual(getSessionDebugPort('sample-session-alpha'), getSessionDebugPort('sample-session-beta'))
})

test('inspectSessionDebugPortFile distinguishes missing, invalid, and present DevToolsActivePort files', () => {
  const profilePath = mkdtempSync(join(tmpdir(), 'tkcclto-devtools-port-'))

  assert.deepEqual(inspectSessionDebugPortFile(profilePath), {
    fileState: 'missing',
    port: null,
  })

  writeFileSync(join(profilePath, 'DevToolsActivePort'), 'not-a-port\n/devtools/browser/123', 'utf8')
  assert.deepEqual(inspectSessionDebugPortFile(profilePath), {
    fileState: 'invalid',
    port: null,
  })

  writeFileSync(join(profilePath, 'DevToolsActivePort'), '45678\n/devtools/browser/123', 'utf8')
  assert.deepEqual(inspectSessionDebugPortFile(profilePath), {
    fileState: 'present',
    port: 45678,
  })

  clearSessionDebugPortFile(profilePath)
  assert.deepEqual(inspectSessionDebugPortFile(profilePath), {
    fileState: 'missing',
    port: null,
  })
})
