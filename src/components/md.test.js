import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'
import Md from './Md.jsx'

test('markdown tables render as tables', () => {
  const html = renderToStaticMarkup(createElement(Md, null, 'Runs:\n\n| Run | Decoding |\n|---|---|\n| Direct | greedy |\n| CoT | `T=0.7` |\n'))
  expect(html).toContain('<table>')
  expect(html).toContain('<th>Run</th>')
  expect(html).toContain('<td>Direct</td>')
  expect(html).toContain('<code>T=0.7</code>')
})

test('a picture in step text renders as a captioned figure', () => {
  const html = renderToStaticMarkup(createElement(Md, null, 'See below.\n\n![Loss falls as the step shrinks](/figures/gd/descent.svg)'))
  expect(html).toContain('class="md-fig"')
  expect(html).toContain('src="/figures/gd/descent.svg"')
  expect(html).toContain('aria-label="Enlarge: Loss falls as the step shrinks"')
  expect(html).toContain('<span class="md-cap">Loss falls as the step shrinks</span>')
})
