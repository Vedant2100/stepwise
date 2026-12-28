import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'
import SortWorkspace from './SortWorkspace.jsx'

test('sort items and bucket names render their Markdown; labels for screen readers read the plain words', () => {
  const buckets = renderToStaticMarkup(<SortWorkspace onDone={() => {}} exercise={{ mode: 'buckets', prompt: 'Sort them.', buckets: [{ name: '**Prefill**', items: ['Reads `past_kv`'] }, { name: 'Decode', items: ['Full **attention**'] }] }} />)
  expect(buckets).toContain('<b><strong>Prefill</strong></b>')
  expect(buckets).toContain('Reads <code>past_kv</code>')
  expect(buckets).toContain('Full <strong>attention</strong>')
  const order = renderToStaticMarkup(<SortWorkspace onDone={() => {}} exercise={{ mode: 'order', prompt: 'Order them.', items: ['Tokenize the **prompt**', 'Run `prefill`', 'Decode'] }} />)
  expect(order).toContain('<span class="grow">Tokenize the <strong>prompt</strong></span>')
  expect(order).toContain('aria-label="Move Tokenize the prompt up"')
  expect(order).toContain('aria-label="Move Run prefill down"')
  expect(order).not.toContain('aria-label="Move Run `prefill`')
})
