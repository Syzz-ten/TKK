import { afterEach, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { resetDbForTests } from '@/lib/db'
import { GET } from '@/app/api/runtime-readiness/ocr/route'

let previousCwd: string | null = null
let tempCwd: string | null = null

beforeEach(() => {
  previousCwd = process.cwd()
  tempCwd = mkdtempSync(join(tmpdir(), 'tkcclto-runtime-readiness-route-'))
  process.chdir(tempCwd)
  resetDbForTests()
})

afterEach(() => {
  resetDbForTests()
  if (previousCwd) {
    process.chdir(previousCwd)
  }
  if (tempCwd) {
    rmSync(tempCwd, { recursive: true, force: true })
  }
  previousCwd = null
  tempCwd = null
})

describe('/api/runtime-readiness/ocr', () => {
  it('returns only read-only OCR readiness state', async () => {
    const response = await GET()
    const json = await response.json()

    assert.equal(response.status, 200)
    assert.equal(typeof json.generatedAt, 'string')
    assert.equal(typeof json.ocr.command, 'string')
    assert.equal(typeof json.ocr.language, 'string')
    assert.equal(typeof json.ocr.available, 'boolean')
    assert.equal(typeof json.ocr.detail, 'string')
    assert.equal(Object.prototype.hasOwnProperty.call(json, 'ai'), false)
  })
})
