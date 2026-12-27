import { describe, expect, it } from 'vitest'
import { cleanTitle, readable } from './readable.js'

const para = (s, n = 4) => `<p>${Array.from({ length: n }, (_, i) => `${s} sentence ${i + 1} explains the method in more detail.`).join(' ')}</p>`

describe('readable', () => {
  it('finds the post on a page whose first <article> is a small card, and drops the site around it', () => {
    const html = `<html><head><title>Illustrating RLHF</title><meta property="og:site_name" content="Hugging Face"></head><body>
      <nav>Models Datasets Spaces</nav>
      <article class="overview-card-wrapper"><a href="/d">Viewer • Updated May 26 • 169k</a></article>
      <main><div class="[&>a]:hidden">
        <a href="/blog">Back to Articles</a><ul class="upvotes"><li></li><li></li><li>+312</li></ul>
        <div class="blog-content">
          <h1>Illustrating RLHF</h1>
          ${para('Reward models')}${para('Policy optimization')}${para('KL penalties')}
          <h2>Further reading</h2>${para('Related work')}
        </div>
        <section class="comments"><form><textarea></textarea><button>Comment</button></form></section>
      </div></main>
      <footer>© Hugging Face</footer></body></html>`
    const { title, text } = readable(html, 'https://huggingface.co/blog/rlhf')
    expect(title).toBe('Illustrating RLHF')
    expect(text).toContain('Reward models sentence 1')
    expect(text).toContain('KL penalties sentence 4')
    expect(text).toContain('## Further reading')
    expect(text).not.toMatch(/Viewer|Updated May|Models Datasets|hidden">|Comment|©/)
  })

  it('writes each formula once as LaTeX, from a KaTeX annotation or from bare TeX inside <math>', () => {
    const katex = (texSrc, shown) => `<span class="katex"><span class="katex-mathml"><math><semantics><mrow><mi>${shown}</mi></mrow><annotation encoding="application/x-tex">${texSrc}</annotation></semantics></math></span><span class="katex-html" aria-hidden="true">${shown}</span></span>`
    const bare = (texSrc, shown) => `<span class="katex"><span class="katex-mathml"><math><mrow><mi>${shown}</mi></mrow>${texSrc}</math></span><span class="katex-html" aria-hidden="true">${shown}</span></span>`
    const html = `<article><h1>Diffusion</h1>${para('Noise')}<p>Let ${bare('q(\\mathbf{x}_0)', 'q(x0)')} be the data distribution and ${katex('\\beta_t', 'βt')} the schedule at step t.</p>${para('Sampling')}</article>`
    const { text } = readable(html)
    expect(text).toContain('Let $q(\\mathbf{x}_0)$ be the data distribution and $\\beta_t$ the schedule at step t.')
    expect(text).not.toContain('q(x0)')
  })

  it('keeps code blocks whole, with their indentation, as fenced code', () => {
    const html = `<article><h1>Code</h1>${para('Helpers')}<pre><code class="language-python"><span class="hljs-keyword">def</span> <span>exists</span>(x):
    <span class="hljs-keyword">return</span> x <span>is not</span> None

<span class="hljs-keyword">def</span> default(val, d):
    if exists(val):
        return val</code></pre>${para('After')}</article>`
    const { text } = readable(html)
    expect(text).toContain('```python\ndef exists(x):\n    return x is not None\n\ndef default(val, d):\n    if exists(val):\n        return val\n```')
  })

  it('leaves no stray spaces where inline tags end, so quotes copied from the post match it', () => {
    const html = `<article><h1>Agents</h1>${para('Patterns')}<p>See <a href="/a">how we built agents</a>, and the <a href="/d">documentation</a>. It uses <code>tools</code> (not <em>frameworks</em>).</p>${para('More')}</article>`
    const { text } = readable(html)
    expect(text).toContain('See how we built agents, and the documentation. It uses tools (not frameworks).')
  })

  it('keeps figures and list structure', () => {
    const html = `<article><h1>Post</h1>${para('Intro')}<figure><img src="/img/chart.png" alt="Loss curve" width="600"><figcaption>Loss falls.</figcaption></figure><img src="/logo.svg"><ol><li>First step</li><li>Second step</li></ol>${para('End')}</article>`
    const { text } = readable(html, 'https://blog.example/p/')
    expect(text).toContain('![Loss curve](https://blog.example/img/chart.png)')
    expect(text).toContain('_Loss falls._')
    expect(text).toContain('1. First step\n\n2. Second step')
    expect(text).not.toContain('logo.svg')
  })

  it('strips the site name from page titles', () => {
    expect(cleanTitle('Building effective AI agents \\ Anthropic')).toBe('Building effective AI agents')
    expect(cleanTitle('Best practices for Claude Code - Claude Code Docs', 'Claude Code Docs')).toBe('Best practices for Claude Code')
    expect(cleanTitle('Why X | My Blog')).toBe('Why X | My Blog')
    expect(cleanTitle('A long enough post title | My Blog')).toBe('A long enough post title')
  })

  it('reads what real posts trip on: script-drawn math, side notes, chart rows, footnotes, heading anchors, stray tags, cut-off pages', () => {
    const html = `<html><body><article><h1>Swarms</h1>${para('Intro')}
      <p>Scaling uses one exponent, <span class="katex-math inline" aria-label="\\lambda = 0.5"></span>, for all runs.</p>
      <p>We ran CheatBench ourselves,<label class="sidenote-number"></label><span class="sidenote">With our own harness.</span> and HoneyBench.</p>
      <div class="row"><span>Inkling Small</span><span>78.8% misbehavior</span><span>, 160 episodes</span></div>
      <h2><a href="#results">#</a>Results</h2>${para('Results')}
      <p>&lt;a id="results-table"&gt;&lt;/a&gt;</p>
      <p>Not <em>un</em>likely, <a href="/x">see here</a>.</p>
      <ol><li><p>See Fallenstein (2015).</p></li><li><p>See here.</p></li></ol>
      <ul><li>an input prompt,</li><li>an action f</li></ul><p>…</p></article></body></html>`
    const { text, partial } = readable(html, 'https://blog.example/p')
    expect(text).toContain('one exponent, $\\lambda = 0.5$, for all runs.')
    expect(text).toContain('ourselves, (With our own harness.) and HoneyBench.')
    expect(text).toContain('Inkling Small 78.8% misbehavior, 160 episodes')
    expect(text).toContain('## Results\n')
    expect(text).not.toContain('results-table')
    expect(text).toContain('Not unlikely, see here.')
    expect(text).toContain('1. See Fallenstein (2015).\n\n2. See here.')
    expect(text.endsWith('• an action f')).toBe(true)
    expect(partial).toBe(true)
    expect(readable(`<article>${para('Whole')}</article>`).partial).toBe(false)
  })
})
