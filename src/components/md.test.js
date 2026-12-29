import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'
import Md, { StepText } from './Md.jsx'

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

test('a mermaid fence becomes a diagram spot, never a blank, and other fences stay code', () => {
  const html = renderToStaticMarkup(createElement(Md, null, 'Flow:\n\n```mermaid\ngraph LR\n  A --> B\n```\n\n```python\nprint(1)\n```'))
  expect(html).toContain('<div class="md-mermaid wait" aria-busy="true"><p class="md-note">Drawing the diagram…</p></div>')
  expect(html).not.toContain('language-mermaid')
  expect(html).toContain('<pre><code class="language-python">print(1)\n</code></pre>')
})

test('a mermaid fence in inline text is still a diagram', () => {
  const html = renderToStaticMarkup(createElement(Md, { inline: true }, '```mermaid\ngraph TD\n  A --> B\n```'))
  expect(html).toContain('class="md-mermaid wait"')
})

test('step text hides its source line; a chat message or Ask answer keeps a Source: line as written', () => {
  const text = 'Do the step.\n\n**Official source:** [A1 handout](https://example.com/a1) · `train_bpe`'
  const step = renderToStaticMarkup(createElement(StepText.Provider, { value: true }, createElement(Md, null, text)))
  expect(step).toContain('Do the step.')
  expect(step).not.toContain('A1 handout')
  const said = 'My notes.\n\nSource: my professor, week 3'
  const chat = renderToStaticMarkup(createElement(Md, null, said))
  expect(chat).toContain('Source: my professor, week 3')
  expect(renderToStaticMarkup(createElement(Md, null, text))).toContain('A1 handout')
})
