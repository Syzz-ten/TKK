import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { FrameLightboxGallery } from '../src/components/frame-lightbox-gallery'

const frame = {
  id: 'frame-1',
  imageUrl: '/api/frame-captures?path=frame-1.png',
  alt: 'Frame 1',
  label: 'frame_1',
  meta: ['t=1s', 'success'],
  thumbnailWidth: 92,
  thumbnailHeight: 164,
}

describe('FrameLightboxGallery', () => {
  it('renders an empty state when there are no frames', () => {
    const html = renderToStaticMarkup(
      createElement(FrameLightboxGallery, {
        title: 'Screenshots',
        emptyLabel: 'No frames',
        frames: [],
      }),
    )

    assert.match(html, /No frames/)
  })

  it('renders a thumbnail button for a single frame', () => {
    const html = renderToStaticMarkup(
      createElement(FrameLightboxGallery, {
        title: 'Screenshots',
        emptyLabel: 'No frames',
        frames: [frame],
      }),
    )

    assert.match(html, /type="button"/)
    assert.match(html, /Frame 1/)
    assert.doesNotMatch(html, /role="dialog"/)
  })

  it('renders multiple thumbnail buttons without dropping frame labels', () => {
    const html = renderToStaticMarkup(
      createElement(FrameLightboxGallery, {
        title: 'Screenshots',
        emptyLabel: 'No frames',
        frames: [
          frame,
          {
            ...frame,
            id: 'frame-2',
            imageUrl: '/api/frame-captures?path=frame-2.png',
            alt: 'Frame 2',
            label: 'frame_2',
          },
        ],
      }),
    )

    assert.match(html, /Frame 1/)
    assert.match(html, /Frame 2/)
  })

  it('renders dialog semantics when a frame is active', () => {
    const html = renderToStaticMarkup(
      createElement(FrameLightboxGallery, {
        title: 'Screenshots',
        emptyLabel: 'No frames',
        frames: [frame],
        initialActiveIndex: 0,
      }),
    )

    assert.match(html, /role="dialog"/)
    assert.match(html, /aria-modal="true"/)
    assert.match(html, /data-testid="frame-lightbox"/)
    assert.match(html, /frame_1/)
    assert.match(html, /Close/)
  })
})
