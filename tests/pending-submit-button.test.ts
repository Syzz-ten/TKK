import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { PendingSubmitButton } from '../src/components/pending-submit-button'

describe('PendingSubmitButton', () => {
  it('renders a submit button by default', () => {
    const html = renderToStaticMarkup(
      createElement('form', null, createElement(PendingSubmitButton, null, 'Save')),
    )

    assert.match(html, /<button[^>]*type="submit"[^>]*>Save<\/button>/)
  })

  it('passes className, name, and value through to the button element', () => {
    const html = renderToStaticMarkup(
      createElement(
        'form',
        null,
        createElement(
          PendingSubmitButton,
          {
            className: 'secondary-button',
            name: 'evaluationStatus',
            value: 'accepted',
          },
          'Accept',
        ),
      ),
    )

    assert.match(html, /class="secondary-button"/)
    assert.match(html, /name="evaluationStatus"/)
    assert.match(html, /value="accepted"/)
  })

  it('keeps children visible when the form is not pending', () => {
    const html = renderToStaticMarkup(
      createElement(
        'form',
        null,
        createElement(PendingSubmitButton, { pendingLabel: 'Saving...' }, 'Save'),
      ),
    )

    assert.match(html, />Save<\/button>/)
    assert.doesNotMatch(html, /Saving\.\.\./)
  })

  it('preserves multiple submitter names and values in one form', () => {
    const html = renderToStaticMarkup(
      createElement(
        'form',
        null,
        createElement(PendingSubmitButton, { name: 'evaluationStatus', value: 'accepted' }, 'Accept'),
        createElement(PendingSubmitButton, { name: 'evaluationStatus', value: 'rejected' }, 'Reject'),
        createElement(PendingSubmitButton, { name: 'evaluationStatus', value: 'uncertain' }, 'Uncertain'),
      ),
    )

    assert.match(html, /value="accepted"/)
    assert.match(html, /value="rejected"/)
    assert.match(html, /value="uncertain"/)
    assert.equal(html.match(/name="evaluationStatus"/g)?.length, 3)
  })
})
