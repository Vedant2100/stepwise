import { gunzipSync } from 'node:zlib'

const NOT_IN_BROWSER = new Set(['torch', 'torchvision', 'torchaudio', 'tensorflow', 'jax', 'jaxlib', 'flax', 'transformers', 'triton', 'flash_attn', 'deepspeed', 'accelerate', 'vllm', 'cupy', 'ray', 'peft', 'trl', 'datasets'])
const STARTER = /^(problem|exercise|starter|template|skeleton|task|question)s?\.py$/i
const SOLUTION = /^(solution|solutions|reference|answer|answers|solved)\.py$/i
const TEST = /^(test_.*|.*_test)\.py$/i

export function parseGitHub(url) {
  const m = String(url).match(/^https?:\/\/(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/(?:tree|blob)\/([^/?#]+)((?:\/[^?#]*)?))?\/?(?:[?#].*)?$/i)
  if (!m) return null
  return { owner: m[1], repo: m[2], ref: m[3] ?? 'HEAD', path: (m[4] ?? '').replace(/^\/+|\/+$/g, '') }
}

export function untar(gz) {
  const buf = gunzipSync(gz)
  const files = []
  let commit = null
  let longName = null
  for (let at = 0; at + 512 <= buf.length;) {
    const head = buf.subarray(at, at + 512)
    if (head.every((b) => b === 0)) break
    const field = (from, len) => head.subarray(from, from + len).toString('utf8').replace(/\0.*$/s, '')
    const size = parseInt(field(124, 12).trim() || '0', 8)
    const type = String.fromCharCode(head[156] || 48)
    const prefix = field(345, 155)
    const body = buf.subarray(at + 512, at + 512 + size)
    let name = longName ?? (prefix ? `${prefix}/${field(0, 100)}` : field(0, 100))
    longName = null
    if (type === 'g') commit = body.toString('utf8').match(/comment=([0-9a-f]{40})/)?.[1] ?? commit
    else if (type === 'x') longName = body.toString('utf8').match(/\d+ path=([^\n]*)\n/)?.[1] ?? null
    else if (type === 'L') longName = body.toString('utf8').replace(/\0.*$/s, '')
    else if (type === '0' || type === '\0') files.push({ path: name.split('/').slice(1).join('/'), text: body.toString('utf8') })
    at += 512 + Math.ceil(size / 512) * 512
  }
  return { commit, files: files.filter((f) => f.path) }
}

function imports(text) {
  return [...text.matchAll(/^\s*(?:from\s+([\w.]+)\s+import|import\s+([\w., ]+))/gm)]
    .flatMap((m) => (m[1] ? [m[1]] : m[2].split(',')))
    .map((s) => s.trim().split(/\s+/)[0].split('.')[0])
    .filter(Boolean)
}

export function testsFrom(text) {
  const tests = []
  let cls = null
  for (const line of text.split('\n')) {
    const c = line.match(/^class\s+(Test\w*)\s*[(:]/)
    if (c) { cls = c[1]; continue }
    if (/^\S/.test(line) && !/^(@|def\s|class\s)/.test(line)) continue
    const top = line.match(/^def\s+(test\w*)\s*\(\s*\)/)
    if (top) { cls = null; tests.push({ name: top[1].replace(/^test_?/, '').replace(/_/g, ' '), call: `${top[1]}()` }); continue }
    if (/^def\s/.test(line)) { cls = null; continue }
    const meth = cls && line.match(/^\s+def\s+(test\w*)\s*\(\s*self\s*\)/)
    if (meth) tests.push({ name: `${cls.replace(/^Test/, '')}: ${meth[1].replace(/^test_?/, '').replace(/_/g, ' ')}`, call: `_t = ${cls}()\nif hasattr(_t, 'setup_method'): _t.setup_method(None)\n_t.${meth[1]}()` })
  }
  return tests
}

const pretty = (s) => s.replace(/^(ex|exercise)?\d+[_-]*/i, '').replace(/[_-]+/g, ' ').replace(/\b[^\WaeiouAEIOU\d]{2,}\b/g, (w) => w.toUpperCase()).replace(/^\w/, (c) => c.toUpperCase()).trim() || s

const esc = (t) => t.replace(/([*\\`])/g, '\\$1')
const GREEK = /^(alpha|beta|gamma|delta|epsilon|eta|theta|lambda|lambd|mu|pi|rho|sigma|tau|phi|psi|omega)$/
const FUNCS = /^(log|exp|sin|cos|tanh|max|min)$/
const words = (s) => `\\text{${s.replace(/_/g, '\\_')}}`
function atom(w) {
  const m = w.match(/^([A-Za-z]+)(?:_(\{[^}]*\}|[A-Za-z0-9]+(?:_[A-Za-z0-9]+)*))?$/)
  if (!m) return w
  const [, head, tail] = m
  const s = tail?.startsWith('{') ? tail.slice(1, -1) : tail
  if (GREEK.test(head)) return `\\${head === 'lambd' ? 'lambda' : head}${s ? `_{${/[a-z]{2}/i.test(s) ? words(s) : s}}` : ''}`
  if (head === 'sigmoid' && !s) return '\\sigma'
  if (FUNCS.test(head) && !s) return `\\${head}`
  if (head.length > 1) return words(s ? `${head}_${s}` : head)
  return s ? `${head}_{${/[a-z]{2}/i.test(s) ? words(s) : s}}` : head
}
const tex = (expr) => expr
  .replace(/[A-Za-z]+(?:_(?:\{[^}]*\}|[A-Za-z0-9]+(?:_[A-Za-z0-9]+)*))?/g, atom)
  .replace(/\s*\*\s*/g, ' \\cdot ')
  .replace(/>=/g, '\\ge ').replace(/<=/g, '\\le ').replace(/!=/g, '\\ne ')
const isFormula = (t) => t.length < 140 && /^[\w\s{}()+\-*/^=<>.,|']+$/.test(t) && /=|sigmoid\(|\blog\b/.test(t) && /[+\-*/]/.test(t) && !/\b(the|and|for|of|is|are|each|with|where|when)\b|[a-z]-[a-z]{2}/i.test(t)
const mathify = (line) => line.replace(/(:\s+)([^:]+?)(?=\.\s|\.$|\s\((?=[a-z]{3,}\s)|;|$)/g, (all, pre, body) => (isFormula(body.trim()) ? `${pre}$${tex(body.trim())}$` : all))
const prose = (t) => mathify(t.replace(/\s*\([\w./-]+\/[\w./-]+\.(?:py|js|ts|cc|cpp|cu)\)/g, '')).split(/(\$[^$]+\$)/).map((part, i) => (i % 2 ? part : esc(part))).join('')

export function docMarkdown(doc) {
  const out = []
  let item = null
  let field = false
  let top = -1
  const flush = () => { if (item) out.push(`${item.nested ? '   ' : ''}${item.marker} ${item.text}`); item = null }
  let skipping = false
  for (const raw of doc.split('\n')) {
    const line = raw.trimEnd()
    const text = line.trim()
    const indent = line.length - line.trimStart().length
    if (!text) { skipping = false; flush(); top = -1; if (out.at(-1) !== '') out.push(''); continue }
    if (/^also see:/i.test(text) || (/^reference:/i.test(text) && /[\w-]+\/[\w./-]+\.(py|js|ts|cc|cpp|cu)\b/.test(text))) { skipping = true; continue }
    if (skipping && indent > 0 && !/^(\d+[.)]|[-*•])\s/.test(text)) continue
    skipping = false
    if (/^exercise\s*\d+\s*[:.-]/i.test(text) || /^(difficulty|framework):/i.test(text) || /^[=~-]{3,}$/.test(text)) continue
    const label = text.match(/^([A-Z][\w /&'()-]{0,40}):$/)
    if (label && /^(background|description|overview|problem|context|summary)$/i.test(label[1])) { flush(); top = -1; field = false; continue }
    if (label) { flush(); top = -1; if (out.length && out.at(-1) !== '') out.push(''); field = /^(args|arguments|parameters|params|returns?|given|inputs?|outputs?|raises|yields)$/i.test(label[1]); out.push(`**${label[1]}**`, ''); continue }
    const listed = text.match(/^(\d+[.)]|[-*•])\s+(.*)$/)
    const named = field && text.match(/^([A-Za-z_]\w*):\s+(.*)$/)
    if (listed || named) {
      const wasItem = Boolean(item)
      flush()
      const nested = top >= 0 && indent > top && (wasItem || /^ {3}|^(\d+\.|-) /.test(out.at(-1) ?? ''))
      if (!nested) top = indent
      item = listed ? { marker: /\d/.test(listed[1]) ? `${parseInt(listed[1], 10)}.` : '-', text: prose(listed[2]), indent, nested } : { marker: '-', text: `\`${named[1]}\`: ${prose(named[2])}`, indent, nested }
      continue
    }
    if (item && indent > item.indent) { item.text += isFormula(text) ? ` $${tex(text)}$` : ` ${prose(text)}`; continue }
    flush()
    top = -1
    const last = out.at(-1)
    if (last && !last.startsWith('**') && !/^(\d+\.|-) /.test(last)) out[out.length - 1] = `${last} ${prose(text)}`
    else out.push(prose(text))
  }
  flush()
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

// A repository's own pictures, for a brief: Markdown and HTML images in a
// README, a docstring or a write-up that point at an image file in the
// repository itself, as raw.githubusercontent.com URLs pinned to the commit
// the pack was read at. Links to other hosts, files the commit lacks and
// anything but png, jpg, gif, svg or webp are left out (an <img> runs no
// script, even in an SVG).
const IMAGE_FILE = /\.(png|jpe?g|gif|svg|webp)$/i
const IMAGE_REF = /!\[([^\]\n]*)\]\(\s*<?([^\s)>]+)>?(?:\s+"[^"\n]*")?\s*\)|<img\b[^>]*>/gi
const attr = (tag, name) => tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'))?.slice(1).find((v) => v !== undefined) ?? ''

export function repoImages(text, dir, paths, source, max = 4) {
  if (!text || !/^[0-9a-f]{40}$/.test(source?.ref ?? '')) return []
  const name = `${source.owner}/${source.repo}`.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const own = new RegExp(`^https://(?:github\\.com/${name}/(?:blob|raw)/[^/]+|raw\\.githubusercontent\\.com/${name}/[^/]+)/`, 'i')
  const out = []
  for (const m of text.matchAll(IMAGE_REF)) {
    const [alt, src] = m[2] !== undefined ? [m[1], m[2]] : [attr(m[0], 'alt'), attr(m[0], 'src')]
    let rel = src.replace(/[?#].*$/, '')
    if (/^[a-z][\w+.-]*:|^\/\//i.test(rel)) {
      if (!own.test(rel)) continue
      rel = `/${rel.replace(own, '')}`
    }
    let at
    try { at = decodeURIComponent(rel) } catch { continue }
    const parts = []
    for (const seg of (at.startsWith('/') ? at : `${dir}/${at}`).split('/')) {
      if (seg === '..') parts.pop()
      else if (seg && seg !== '.') parts.push(seg)
    }
    const path = parts.join('/')
    if (!IMAGE_FILE.test(path) || !paths.has(path)) continue
    const url = `https://raw.githubusercontent.com/${source.owner}/${source.repo}/${source.ref}/${parts.map(encodeURIComponent).join('/')}`
    if (!out.some((x) => x.url === url)) out.push({ alt: alt.replace(/[[\]\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200), url })
    if (out.length >= max) break
  }
  return out
}

const withImages = (brief, images) => [brief, ...images.map((x) => `![${x.alt}](${x.url})`)].filter(Boolean).join('\n\n')

function describedElsewhere(files, title) {
  const needle = `"title": ${JSON.stringify(title)}`
  for (const f of files) {
    if (!/\.(js|mjs|json)$/.test(f.path)) continue
    let at = f.text.indexOf(needle)
    if (at < 0) continue
    let depth = 0
    while (at > 0 && !(f.text[at] === '{' && depth === 0)) { if (f.text[at] === '}') depth++; else if (f.text[at] === '{') depth--; at-- }
    let end = at
    let inString = false
    for (depth = 0; end < f.text.length; end++) {
      const c = f.text[end]
      if (inString) { if (c === '\\') end++; else if (c === '"') inString = false; continue }
      if (c === '"') inString = true
      else if (c === '{') depth++
      else if (c === '}' && --depth === 0) break
    }
    try {
      const o = JSON.parse(f.text.slice(at, end + 1))
      const tasks = Array.isArray(o.tasks) ? o.tasks.filter((t) => typeof t === 'string').map((t, i) => `${i + 1}. ${prose(t.replace(/^task\s*\d+\s*:\s*/i, ''))}`) : []
      const body = [o.context, o.learning_objective].find((t) => typeof t === 'string' && t.trim())
      if (body || tasks.length) return [body && prose(body), tasks.join('\n'), o.paper_ref && `Paper: *${esc(o.paper_ref)}*`].filter(Boolean).join('\n\n')
    } catch {
      continue
    }
  }
  return ''
}

export function buildPack(files, source) {
  const scoped = files.filter((f) => !source.path || f.path === source.path || f.path.startsWith(`${source.path}/`))
  const paths = new Set(files.map((f) => f.path))
  const readmeIn = (dir) => (dir ? files.find((f) => f.path.toLowerCase() === `${dir.toLowerCase()}/readme.md`)?.text ?? '' : '')
  const imagesIn = (dir, ...texts) => repoImages(texts.filter(Boolean).join('\n\n'), dir, paths, source)
  const dirs = new Map()
  for (const f of scoped) {
    const dir = f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : ''
    if (!dirs.has(dir)) dirs.set(dir, [])
    dirs.get(dir).push(f)
  }
  const exercises = []
  for (const [dir, list] of [...dirs].sort(([a], [b]) => a.localeCompare(b))) {
    const base = (f) => f.path.slice(dir ? dir.length + 1 : 0)
    const tests = list.find((f) => TEST.test(base(f)))
    const solution = list.find((f) => SOLUTION.test(base(f)))
    const problem = list.find((f) => STARTER.test(base(f)))
    if (!tests || !solution || !problem) continue
    const doc = problem.text.match(/^\s*(?:#[^\n]*\n\s*)*(?:[rRuU]?)("""|''')([\s\S]*?)\1/)?.[2].replace(/^\n+|\s+$/g, '') ?? ''
    const needs = [...new Set([...imports(problem.text), ...imports(solution.text), ...imports(tests.text)])].filter((m) => NOT_IN_BROWSER.has(m))
    const parts = dir.split('/')
    exercises.push({
      id: dir || base(problem),
      title: (doc.split('\n')[0].replace(/^exercise\s*\d+\s*[:.-]\s*/i, '').replace(/\s*\((?:easy|medium|hard)\b[^)]*\)\s*$/i, '').trim() || pretty(parts.at(-1))).slice(0, 120),
      section: parts.length > 1 ? pretty(parts.at(-2)) : '',
      difficulty: doc.match(/^\s*difficulty:\s*(.+)$/im)?.[1].trim() ?? '',
      brief: withImages(docMarkdown(doc), imagesIn(dir, doc, readmeIn(dir))),
      runtime: needs.length ? 'server' : 'browser',
      needs,
      files: { problem: { path: problem.path, text: problem.text }, solution: { path: solution.path, text: solution.text }, tests: { path: tests.path, text: tests.text } },
      tests: testsFrom(tests.text),
      module: base(solution),
    })
  }
  for (const f of scoped) {
    const cut = f.path.endsWith('.py') && /STUDENT CODE STARTS HERE/.test(f.text) && f.text.match(/^#[ \t]*=+[ \t]*\n#[ \t]*STUDENT CODE ENDS HERE[^\n]*\n(?:#[^\n]*\n)*/m)
    if (!cut) continue
    const testText = `from .solution import *\n\n${f.text.slice(cut.index + cut[0].length).replace(/\n(def run_all_tests\(|if __name__ == )[\s\S]*$/, '').trim()}\n`
    const head = Object.fromEntries([...f.text.matchAll(/^#\s*(Project|Paper|Goal|Compute):\s*(.+)$/gm)].map((m) => [m[1], m[2].trim()]))
    const needs = [...new Set(imports(f.text))].filter((m) => NOT_IN_BROWSER.has(m))
    const parts = f.path.split('/')
    exercises.push({
      id: f.path,
      title: (head.Project || pretty(parts.at(-1).replace(/\.py$/, ''))).slice(0, 120),
      section: parts.length > 1 ? pretty(parts.at(-2)) : '',
      difficulty: '',
      brief: withImages(describedElsewhere(files, head.Project) || ['Paper', 'Goal'].filter((k) => head[k]).map((k) => `${k}: ${esc(head[k])}`).join('\n\n'), imagesIn(parts.slice(0, -1).join('/'), readmeIn(parts.slice(0, -1).join('/')))),
      runtime: needs.length ? 'server' : 'browser',
      needs,
      files: { problem: { path: f.path, text: `${f.text.slice(0, cut.index).trimEnd().replace(/STUDENT CODE STARTS HERE/g, 'YOUR CODE STARTS HERE')}\n` }, solution: null, tests: { path: f.path, text: testText } },
      tests: testsFrom(testText),
      module: 'solution.py',
    })
  }
  const list = files.find((f) => f.path === '.problemSiteData.json')
  if (list && !exercises.length) {
    const byPath = new Map(files.map((f) => [f.path, f.text]))
    for (const p of JSON.parse(list.text).filter((x) => x.neetcode150 && byPath.has(`python/${x.code}.py`))) {
      const slug = p.link.replace(/\/$/, '')
      exercises.push({
        id: `python/${p.code}.py`,
        title: p.problem,
        section: p.pattern,
        difficulty: p.difficulty,
        brief: withImages('', imagesIn('articles', byPath.get(`articles/${slug}.md`))),
        link: `https://leetcode.com/problems/${slug}/`,
        hints: [...(byPath.get(`hints/${slug}.md`) ?? '').matchAll(/<summary>Hint \d+<\/summary>\s*<p>([\s\S]*?)<\/p>/g)].map((m) => m[1].replace(/<code>(.*?)<\/code>/g, '`$1`').replace(/<[^>]+>/g, '').trim()),
        runtime: 'browser',
        needs: [],
        files: { problem: null, solution: { path: `python/${p.code}.py`, text: byPath.get(`python/${p.code}.py`) }, tests: null },
        tests: [],
        module: '',
        write: true,
      })
    }
    return { kind: 'stepwise.exercise-pack', version: 1, source, title: 'NeetCode 150', exercises }
  }
  const readme = files.find((f) => /^readme\.md$/i.test(f.path))?.text ?? ''
  const title = readme.match(/^#\s+(.+)$/m)?.[1].trim() || source.repo
  return { kind: 'stepwise.exercise-pack', version: 1, source, title: source.path ? `${title}: ${pretty(source.path.split('/').at(-1))}` : title, exercises }
}
