import { parseHTML } from 'linkedom'
import { Readability } from '@mozilla/readability'

// Turns any article page into clean, Markdown-like text: headings, paragraphs,
// lists, figures, code blocks (indentation kept) and math (once, as $LaTeX$).
// Readability (the library behind Firefox Reader View) picks the article body,
// so this works the same on Substack, Medium, Ghost, Hugo, Jekyll, docs sites
// and hand-written pages, without a rule per site.

const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'SVG', 'NAV', 'FOOTER', 'FORM', 'BUTTON', 'IFRAME', 'TEMPLATE', 'SELECT', 'INPUT', 'TEXTAREA'])
const BLOCK = new Set(['P', 'DIV', 'SECTION', 'ARTICLE', 'MAIN', 'HEADER', 'ASIDE', 'FIGURE', 'DETAILS', 'SUMMARY', 'DL', 'DT', 'DD', 'CENTER'])
const JUNK_IMG = /\.svg(\?|$)|pixel|tracking|avatar|logo|icon|emoji|gravatar|spacer/i

const tex = (s) => s.replace(/\s+/g, ' ').trim()
const NOTE = /(^|\s)(sidenote|marginnote|margin-note|side-note)(\s|$)/i
const MARKER = /^(•|\d+\.)$/
const TAG_ONLY = /^(<\/?[a-z][\w-]*(\s[^<>]*)?>\s*)+$/i
// Anchor marks some sites put inside headings ("# Results", "Results ¶").
const heading = (s) => s.replace(/\s+/g, ' ').replace(/^[#¶§🔗\s]+|[#¶§🔗\s]+$/gu, '').trim()

// The TeX source of a rendered formula: KaTeX and MathJax keep it in an
// annotation; some sites (Hugging Face) put it as bare text inside <math>.
function texOf(el) {
  const note = el.querySelector('annotation[encoding="application/x-tex"]')?.textContent
  if (note?.trim()) return note
  const math = el.tagName === 'MATH' ? el : el.querySelector('math')
  const bare = math ? [...math.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim() : ''
  return bare || math?.getAttribute('alttext') || el.getAttribute('data-tex') || ''
}

// Math and code are rewritten before Readability runs, because Readability and
// the text walk below would otherwise flatten them: KaTeX prints each formula
// three times (MathML, the TeX source, and the visual spans), and code loses
// its indentation.
function preserve(doc) {
  for (const el of [...doc.querySelectorAll('.katex-display, .katex')]) {
    if (!el.isConnected) continue
    const src = texOf(el)
    if (!src) continue
    const display = el.classList.contains('katex-display') || el.closest('.katex-display') === el
    el.replaceWith(doc.createTextNode(display ? `\n\n$$${tex(src)}$$\n\n` : `$${tex(src)}$`))
  }
  for (const el of [...doc.querySelectorAll('script[type^="math/tex"]')]) {
    const display = /mode=display/.test(el.getAttribute('type'))
    el.replaceWith(doc.createTextNode(display ? `\n\n$$${tex(el.textContent)}$$\n\n` : `$${tex(el.textContent)}$`))
  }
  for (const el of [...doc.querySelectorAll('mjx-container, .MathJax, .MathJax_Preview, .MathJax_Display')]) {
    const src = texOf(el)
    el.replaceWith(doc.createTextNode(src ? `$${tex(src)}$` : ''))
  }
  // Math a script draws in the browser: an empty element that keeps the TeX
  // in an attribute (Paradigm's aria-label, data-latex and the like).
  for (const el of [...doc.querySelectorAll('[class*="math"], [class*="katex"], [class*="latex"], [data-latex], [data-tex], [data-math]')]) {
    if (!el.isConnected || el.textContent.trim() || el.querySelector('img')) continue
    const src = el.getAttribute('data-latex') || el.getAttribute('data-tex') || el.getAttribute('data-math') || el.getAttribute('aria-label') || ''
    if (!src.trim()) continue
    const display = /\b(display|block)\b/.test(el.getAttribute('class') ?? '')
    el.replaceWith(doc.createTextNode(display ? `\n\n$$${tex(src)}$$\n\n` : `$${tex(src)}$`))
  }
  for (const el of [...doc.querySelectorAll('math')]) {
    const src = texOf(el)
    el.replaceWith(doc.createTextNode(src ? `$${tex(src)}$` : el.textContent))
  }
  for (const pre of [...doc.querySelectorAll('pre')]) {
    const code = pre.textContent.replace(/\r\n?/g, '\n').replace(/^\n+|\s+$/g, '')
    const lang = (pre.querySelector('code')?.className.match(/language-([\w+-]+)/) ?? pre.className.match(/language-([\w+-]+)/))?.[1] ?? ''
    const box = doc.createElement('pre')
    box.setAttribute('data-code', lang)
    box.textContent = code
    pre.replaceWith(box)
  }
}

function imageLine(img, base) {
  const src = img.getAttribute('data-src') || img.getAttribute('src') || ''
  const w = +img.getAttribute('width') || 0
  if (!src || src.startsWith('data:') || JUNK_IMG.test(src) || (w && w < 120)) return ''
  try {
    return `![${(img.getAttribute('alt') ?? '').replace(/[[\]\n]/g, ' ').trim()}](${new URL(src, base).href})`
  } catch {
    return ''
  }
}

// Walks the article DOM and writes text, putting breaks only where blocks end,
// so inline tags (links, emphasis, inline code) leave no stray spaces.
function toText(root, base) {
  const out = []
  let line = ''
  // A list marker waits for the item's text, even when that text is in a
  // paragraph of its own (footnotes are often <li><p>…</p></li>).
  const flush = () => {
    const t = line.replace(/[ \t\u00a0]+/g, ' ').trim()
    if (MARKER.test(t)) return
    if (t) out.push(t)
    line = ''
  }
  // Children in order. Two elements side by side with nothing between them
  // (a chart's label and value, a flex row) get a space, as a browser shows;
  // text that runs into an element ("un<em>like</em>ly") keeps none.
  const children = (node, ctx) => {
    let afterEl = false
    for (const c of node.childNodes) {
      if (c.nodeType === 1 && afterEl && line && !/[\s([{]$/.test(line) && /^[^\s.,;:!?)\]}%]/.test(c.textContent)) line += ' '
      walk(c, ctx)
      if (c.nodeType === 1) afterEl = true
      else if (c.nodeType === 3 && c.textContent) afterEl = false
    }
  }
  const walk = (node, ctx) => {
    if (node.nodeType === 3) { line += node.textContent.replace(/\s+/g, ' '); return }
    if (node.nodeType !== 1) return
    const tag = node.tagName
    if (SKIP.has(tag) || node.getAttribute('aria-hidden') === 'true' || node.hidden) return
    if (tag === 'BR') { line += '\n'; return }
    if (tag === 'IMG') { const l = imageLine(node, base); if (l) { flush(); out.push(l) } return }
    if (tag === 'PRE') { flush(); const code = node.textContent; if (code.trim()) out.push(`\`\`\`${node.getAttribute('data-code') ?? ''}\n${code}\n\`\`\``); return }
    if (/^H[1-6]$/.test(tag)) { flush(); const t = heading(node.textContent); if (t) out.push(`## ${t}`); return }
    if (NOTE.test(node.getAttribute('class') ?? '') && node.textContent.trim()) { line += ' ('; children(node, ctx); line = `${line.replace(/\s+$/, '')}) `; return }
    if (tag === 'LI') { flush(); line = ctx.ordered ? `${++ctx.n}. ` : '• '; children(node, ctx); flush(); line = ''; return }
    if (tag === 'OL' || tag === 'UL') { flush(); line = ''; const sub = { ordered: tag === 'OL', n: 0 }; children(node, sub); flush(); line = ''; return }
    if (tag === 'TR') { flush(); line = [...node.children].map((c) => c.textContent.replace(/\s+/g, ' ').trim()).join(' | '); flush(); return }
    if (tag === 'BLOCKQUOTE') { flush(); const before = out.length; children(node, ctx); flush(); for (let i = before; i < out.length; i++) out[i] = `> ${out[i]}`; return }
    if (tag === 'FIGCAPTION') { flush(); const t = node.textContent.replace(/\s+/g, ' ').trim(); if (t) out.push(`_${t}_`); return }
    const block = BLOCK.has(tag) || tag === 'TABLE' || tag === 'TBODY' || tag === 'THEAD' || tag === 'HR'
    if (block) flush()
    children(node, ctx)
    if (block) flush()
  }
  walk(root, { ordered: false, n: 0 })
  flush()
  const paras = out.map((p) => (p.startsWith('```') ? p : p.replace(/ *\n */g, '\n').trim())).filter((p) => p && p !== '•' && !TAG_ONLY.test(p))
  // A page that stops on a lone ellipsis shows servers only part of the post.
  const partial = paras.length > 0 && /^(…|\.\.\.)$/.test(paras.at(-1))
  if (partial) paras.pop()
  return { text: paras.join('\n\n'), partial }
}

// Page titles often end with the site's name ("Post | Site", "Post \ Anthropic").
export function cleanTitle(title, site = '') {
  let t = (title ?? '').replace(/\s+/g, ' ').trim()
  if (site) t = t.replace(new RegExp(`\\s*[|\\\\\\-–—·:]\\s*${site.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i'), '')
  const parts = t.split(/\s+[|\\–—·]\s+/)
  return (parts.length > 1 && parts[0].length >= 12 ? parts[0] : t).trim()
}

function meta(doc, ...names) {
  for (const n of names) {
    const v = doc.querySelector(`meta[property="${n}"], meta[name="${n}"]`)?.getAttribute('content')
    if (v?.trim()) return v.trim()
  }
  return ''
}

export function readable(html, base = 'https://example.com/') {
  const page = html.replace(/<!doctype[^>]*>/i, '')
  const { document } = parseHTML(/<body[\s>]/i.test(page) ? page : `<html><head></head><body>${page}</body></html>`)
  preserve(document)
  const site = meta(document, 'og:site_name', 'application-name')
  const rawTitle = meta(document, 'og:title', 'twitter:title') || document.querySelector('title')?.textContent || ''
  let text = ''
  let partial = false
  let byline = ''
  try {
    const clone = parseHTML(`<html><body>${document.body?.innerHTML ?? ''}</body></html>`).document
    const art = new Readability(clone, { charThreshold: 300, keepClasses: true }).parse()
    if (art?.content) {
      ;({ text, partial } = toText(parseHTML(`<html><body>${art.content}</body></html>`).document.body, base))
      byline = art.byline?.trim() ?? ''
    }
  } catch {
    text = ''
  }
  if (text.length < 500 && document.body) {
    const main = document.querySelector('main, [role="main"]') ?? document.body
    const fallback = toText(main, base)
    if (fallback.text.length > text.length) ({ text, partial } = fallback)
  }
  return { title: cleanTitle(rawTitle, site), text, byline, site, partial }
}
