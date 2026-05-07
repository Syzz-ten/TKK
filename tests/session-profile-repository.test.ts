import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { resetDbForTests } from '../src/lib/db'
import { createSessionProfile, listSessionProfiles } from '../src/lib/repository'

function withTempDatabase(fn: () => void) {
  const previousCwd = process.cwd()
  const tempDirectory = mkdtempSync(join(tmpdir(), 'tkcclto-session-profile-test-'))

  try {
    process.chdir(tempDirectory)
    resetDbForTests()
    fn()
  } finally {
    resetDbForTests()
    process.chdir(previousCwd)
    rmSync(tempDirectory, { recursive: true, force: true })
  }
}

test('createSessionProfile inserts a reusable browser session profile', () => {
  withTempDatabase(() => {
    const result = createSessionProfile({
      name: 'TikTok Chrome Login',
      platformUsername: '@Creator_Name',
      browserEngine: 'chrome',
      notes: 'Manual login profile',
    })

    assert.equal(result.reusedExisting, false)
    assert.equal(result.session?.name, 'TikTok Chrome Login')
    assert.equal(result.session?.platformUsername, 'creator_name')
    assert.equal(result.session?.browserEngine, 'chrome')
    assert.equal(result.session?.notes, 'Manual login profile')
    assert.equal(result.session?.isActive, false)
    assert.equal(result.session?.loginState, 'unknown')
    assert.equal(result.session?.loginStateDetail, null)
    assert.match(result.session?.profileDirName ?? '', /^tiktok-chrome-login-/)
    assert.match(result.session?.loginStateMessage ?? '', /@creator_name/)

    const sessions = listSessionProfiles()
    assert.equal(sessions.length, 1)
    assert.equal(sessions[0]?.id, result.session?.id)
  })
})

test('createSessionProfile reuses an existing profile for the same platform account', () => {
  withTempDatabase(() => {
    const first = createSessionProfile({
      name: 'Primary Login',
      platformUsername: '@Creator_Name',
      browserEngine: 'chrome',
      notes: '',
    })
    const second = createSessionProfile({
      name: 'Duplicate Login',
      platformUsername: 'creator_name',
      browserEngine: 'msedge',
      notes: 'Should not create another row',
    })

    assert.equal(first.reusedExisting, false)
    assert.equal(second.reusedExisting, true)
    assert.equal(second.session?.id, first.session?.id)
    assert.equal(second.session?.name, 'Primary Login')
    assert.equal(listSessionProfiles().length, 1)
  })
})
