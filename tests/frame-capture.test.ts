import test from 'node:test'
import assert from 'node:assert/strict'

import {
  computePaddedBoundingClip,
  isMeaningfulPageContextClip,
  summarizeCaptureFailures,
  summarizePageContextEvidence,
} from '../src/lib/tiktok/frame-capture'

test('summarizePageContextEvidence prioritizes author, caption, counts, and a limited set of comments', () => {
  const result = summarizePageContextEvidence({
    author: '@demo_creator',
    caption: '#pregnantlife update from home',
    likeCount: '1672',
    commentCount: '20',
    comments: ['first comment', 'second comment', 'third comment'],
  })

  assert.equal(
    result,
    'author: @demo_creator ; caption: #pregnantlife update from home ; likes: 1672 ; comments: 20 ; top comments: first comment | second comment',
  )
})

test('summarizePageContextEvidence dedupes and drops empty evidence fields', () => {
  const result = summarizePageContextEvidence({
    author: '   ',
    caption: 'caption text',
    likeCount: null,
    commentCount: null,
    comments: ['repeat', 'repeat', ''],
  })

  assert.equal(result, 'caption: caption text ; top comments: repeat')
})

test('summarizePageContextEvidence returns none when no useful page evidence exists', () => {
  const result = summarizePageContextEvidence({
    author: null,
    caption: null,
    likeCount: null,
    commentCount: null,
    comments: [],
  })

  assert.equal(result, 'none')
})

test('computePaddedBoundingClip expands and clamps a union of page evidence boxes', () => {
  const clip = computePaddedBoundingClip(
    [
      { x: 120, y: 90, width: 100, height: 40 },
      { x: 260, y: 220, width: 140, height: 60 },
    ],
    { width: 500, height: 400 },
    20,
  )

  assert.deepEqual(clip, {
    x: 100,
    y: 70,
    width: 320,
    height: 230,
  })
})

test('computePaddedBoundingClip returns null when there are no boxes', () => {
  assert.equal(computePaddedBoundingClip([], { width: 500, height: 400 }), null)
})

test('summarizeCaptureFailures dedupes and compacts repeated diagnostics', () => {
  const result = summarizeCaptureFailures([
    'locator-screenshot:video[0]:target closed',
    'locator-screenshot:video[0]:target closed',
    'page-clip:video[0]:clip outside viewport',
  ])

  assert.equal(result, 'locator-screenshot:video[0]:target closed | page-clip:video[0]:clip outside viewport')
})
test('isMeaningfulPageContextClip rejects tiny page-context crops', () => {
  assert.equal(
    isMeaningfulPageContextClip(
      { x: 20, y: 20, width: 120, height: 60 },
      { width: 1440, height: 900 },
    ),
    false,
  )
  assert.equal(
    isMeaningfulPageContextClip(
      { x: 900, y: 120, width: 320, height: 260 },
      { width: 1440, height: 900 },
    ),
    true,
  )
})

