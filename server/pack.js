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

export function buildPack(files, source) {
  const scoped = files.filter((f) => !source.path || f.path === source.path || f.path.startsWith(`${source.path}/`))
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
      title: (doc.split('\n')[0].replace(/^exercise\s*\d+\s*[:.-]\s*/i, '').trim() || pretty(parts.at(-1))).slice(0, 120),
      section: parts.length > 1 ? pretty(parts.at(-2)) : '',
      difficulty: doc.match(/^\s*difficulty:\s*(.+)$/im)?.[1].trim() ?? '',
      brief: doc,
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
      brief: ['Paper', 'Goal', 'Compute'].filter((k) => head[k]).map((k) => `${k}: ${head[k]}`).join('\n\n'),
      runtime: needs.length ? 'server' : 'browser',
      needs,
      files: { problem: { path: f.path, text: `${f.text.slice(0, cut.index).trimEnd()}\n` }, solution: null, tests: { path: f.path, text: testText } },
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
        brief: '',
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
