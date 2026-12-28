// Ingest audit: reads every post in scripts/ingest-urls.txt the way Stepwise
// does, distills each with the real model (through the live /api/llm), merges
// them as a many-posts session, and reports what came out and where it falls
// short. Run in CI (Ingest audit workflow) or locally:
//   URL=https://trystepwise.vercel.app CODE=... node scripts/ingest-audit.mjs
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { handleIngest, readPage } from '../api/ingest.js'
import { parseJSON } from '../src/lib/llm.js'
import { system } from '../src/lib/prompts.js'
import { distill, mapLimit, postClaims, sections } from '../src/lib/distill.js'
import { normalizeIngest, placeIdeas } from '../src/lib/ingestion.js'
import { comicPrompt, knownFrom, mergePrompt, normalizeComic, normalizeMerge, normalizeWatch, pooledClaims, teachable, watchPrompt } from '../src/lib/many.js'

const { URL: API = 'https://trystepwise.vercel.app', CODE = '', ONLY = '' } = process.env
// A batch file: one URL per line (# starts a comment), then, optionally, a
// line "--- notes" and notes the learner typed beside the links.
const [linkPart, notes = ''] = readFileSync(new globalThis.URL(`./${process.env.LIST || 'ingest-urls.txt'}`, import.meta.url), 'utf8').split(/^--- notes\s*$/m)
const urls = [...new Set(linkPart.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')))].filter((u) => !ONLY || u.includes(ONLY))
const UA = 'Mozilla/5.0 (compatible; StepwiseReader/1.0)'
const out = []
const pages = []
const log = (...a) => console.log(...a)
let calls = 0

const KEY = process.env.ANTHROPIC_API_KEY
const MODELS = { sonnet: process.env.STEPWISE_MODEL || 'claude-sonnet-5-5', haiku: process.env.STEPWISE_HAIKU_MODEL || 'claude-haiku-5-5' }
let viaKey = Boolean(KEY)

// Straight to the model API with the repo's key when there is one (the same
// request /api/llm makes), else through the live site's /api/llm.
async function ask(sys, prompt, share = {}) {
  calls++
  if (viaKey) {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: MODELS[share.model === 'haiku' ? 'haiku' : 'sonnet'], max_tokens: share.long ? 12000 : 4096, system: sys, messages: [{ role: 'user', content: prompt }] }),
      signal: AbortSignal.timeout(180_000),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw Object.assign(new Error(`model API ${res.status}: ${data?.error?.type ?? ''} ${data?.error?.message ?? ''}`), { status: res.status })
    return parseJSON(data.content.map((c) => c.text ?? '').join(''))
  }
  const res = await fetch(`${API}/api/llm`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-access-code': CODE },
    body: JSON.stringify({ system: sys, prompt, model: share.model === 'haiku' ? 'haiku' : 'sonnet', long: Boolean(share.long), cache: share.variant !== undefined ? { variant: share.variant, fresh: share.fresh } : undefined }),
    signal: AbortSignal.timeout(180_000),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(`model HTTP ${res.status}: ${data.error ?? ''}`), { status: res.status })
  return parseJSON(data.text)
}

const tweetId = (u) => u.match(/(?:x|twitter)\.com\/[^/]+\/status\/(\d+)/)?.[1]
const synToken = (id) => ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, '')

// The app reads a PDF in the browser with pdf.js; this does the same in Node.
async function pdfPage(url) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const bytes = new Uint8Array(await (await fetch(url, { headers: { 'user-agent': UA } })).arrayBuffer())
  const doc = await pdfjs.getDocument({ data: bytes }).promise
  const pages = []
  for (let i = 1; i <= doc.numPages; i++) pages.push((await (await doc.getPage(i)).getTextContent()).items.map((x) => x.str + (x.hasEOL ? '\n' : ' ')).join(''))
  return { title: (await doc.getMetadata().catch(() => null))?.info?.Title || url, text: pages.join('\n\n').trim() }
}

async function get(url, accept = 'text/html') {
  const t0 = Date.now()
  const res = await fetch(url, { headers: { 'user-agent': UA, accept }, redirect: 'follow', signal: AbortSignal.timeout(20_000) })
  const body = await res.text()
  return { status: res.status, type: res.headers.get('content-type') ?? '', body, ms: Date.now() - t0, final: res.url }
}

// What a server can see of an X post, by each route that needs no sign-in.
async function probeX(url) {
  const id = tweetId(url)
  const r = { direct: null, syndication: null, oembed: null }
  try { const g = await get(url); r.direct = { status: g.status, chars: g.body.length, text: readPage(g.body, url).text.slice(0, 300) } } catch (e) { r.direct = { error: e.message } }
  try {
    const g = await get(`https://cdn.syndication.twimg.com/tweet-result?id=${id}&token=${synToken(id)}&lang=en`, 'application/json')
    let j = null
    try { j = JSON.parse(g.body) } catch {}
    r.syndication = { status: g.status, keys: j ? Object.keys(j) : [], text: j?.text ?? j?.note_tweet?.text ?? '', article: j?.article ?? null, urls: (j?.entities?.urls ?? []).map((x) => x.expanded_url), quoted: j?.quoted_tweet?.text ?? '', raw: g.body.slice(0, 1500) }
  } catch (e) { r.syndication = { error: e.message } }
  try {
    const g = await get(`https://publish.twitter.com/oembed?omit_script=1&url=${encodeURIComponent(url)}`, 'application/json')
    let j = null
    try { j = JSON.parse(g.body) } catch {}
    r.oembed = { status: g.status, html: (j?.html ?? g.body).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 600) }
    const links = [...new Set((j?.html ?? '').match(/https:\/\/t\.co\/\w+/g) ?? [])]
    r.links = []
    for (const l of links) {
      try {
        const t = await get(l)
        const read = t.type.includes('html') ? readPage(t.body, t.final) : { title: '', text: '' }
        r.links.push({ tco: l, final: t.final, status: t.status, title: read.title, chars: read.text.length, head: read.text.slice(0, 200) })
      } catch (e) { r.links.push({ tco: l, error: e.message }) }
    }
  } catch (e) { r.oembed = { error: e.message } }
  return r
}

function junk(text) {
  const lines = text.split('\n\n')
  const seen = new Map()
  for (const l of lines) seen.set(l, (seen.get(l) ?? 0) + 1)
  return {
    strays: (text.match(/\w [.,;:)!?]/g) ?? []).length,
    repeats: [...seen.entries()].filter(([l, n]) => n > 1 && l.length > 20).map(([l, n]) => `${n}× ${l.slice(0, 60)}`).slice(0, 5),
    chrome: (text.match(/\b(subscribe|sign in|sign up|log in|cookie|newsletter|share this|all rights reserved|privacy policy|related posts|comments)\b/gi) ?? []).slice(0, 10),
    math: (text.match(/\$[^$\n]{1,80}\$/g) ?? []).length,
    code: (text.match(/```/g) ?? []).length / 2,
    images: (text.match(/!\[[^\]]*\]\(/g) ?? []).length,
  }
}

await mapLimit(urls, 4, async (url) => {
  const row = { url }
  out.push(row)
  if (tweetId(url)) {
    // The same path the app takes for an X link (api/ingest.js).
    const mem = new Map()
    const store = { get: async (k) => mem.get(k) ?? null, set: async (k, v) => void mem.set(k, v) }
    const r = await handleIngest({ url }, '', { ANTHROPIC_API_KEY: KEY || 'none' }, store)
    row.server = { status: r.status, code: r.data.code ?? '', error: r.data.error ?? '', title: r.data.title ?? '', chars: r.data.text?.length ?? 0, via: r.data.via ?? null }
    if (r.status === 200 && r.data.text?.length >= 500) pages.push({ title: r.data.title, text: r.data.text, url })
    if (process.env.PROBE_X) row.x = await probeX(url)
    return
  }
  try {
    const g = await get(url)
    row.fetch = { status: g.status, type: g.type, ms: g.ms, htmlChars: g.body.length, final: g.final }
    const t0 = Date.now()
    if (process.env.DUMP) console.log(`DUMP ${url} ${gzipSync(g.body).toString('base64')}`)
    const page = g.type.includes('html') ? readPage(g.body, url) : g.type.includes('pdf') ? await pdfPage(url) : { title: url, text: g.body }
    row.read = { ms: Date.now() - t0, title: page.title, partial: Boolean(page.partial), chars: page.text.length, words: (page.text.match(/\S+/g) ?? []).length, sections: sections(page.text).length, head: page.text.slice(0, 400), tail: page.text.slice(-300), ...junk(page.text) }
    if (page.text.length >= 500) pages.push({ ...page, url })
    else {
      const mem = new Map()
      const r = await handleIngest({ url }, '', { ANTHROPIC_API_KEY: KEY || 'none' }, { get: async (k) => mem.get(k) ?? null, set: async (k, v) => void mem.set(k, v) })
      row.server = { status: r.status, code: r.data.code ?? '', error: r.data.error ?? '', title: r.data.title ?? '', chars: r.data.text?.length ?? 0, via: null }
      if (r.status === 200 && r.data.text?.length >= 500) pages.push({ title: r.data.title, text: r.data.text, url })
    }
  } catch (e) { row.error = e.message }
})

if (notes.trim()) { pages.push({ title: 'Your notes', url: 'notes', text: notes.trim() }); out.push({ url: 'notes', read: { title: 'Your notes', chars: notes.trim().length, words: notes.trim().split(/\s+/).length, sections: 1, head: '', tail: '', strays: 0, repeats: [], chrome: [], math: 0, code: 0, images: 0 } }) }

if (CODE || KEY) {
  try { await ask('Reply with JSON only.', 'Return {"ok":true}', { model: 'haiku' }) } catch (e) { log(`direct model key: ${e.message}`); viaKey = false }
  try { await ask('Reply with JSON only.', 'Return {"ok":true}', { model: 'haiku' }); log(`model reachable ${viaKey ? 'with the repo key' : 'through ' + API}`) } catch (e) { log(`model unreachable: ${e.message}`) }
  await mapLimit(pages, 2, async (page) => {
    const row = out.find((r) => r.url === page.url)
    const t0 = Date.now()
    try {
      const { raw, claims } = await distill(page, ask, { system: system() })
      const got = normalizeIngest(raw, page.text, () => 0.5)
      const placed = placeIdeas(page.text, got.ideas)
      const at = (x) => Math.round((100 * page.text.indexOf(x.excerpt.slice(0, 40))) / page.text.length)
      row.distill = { ms: Date.now() - t0, claims: claims?.length ?? null, proposed: raw?.ideas?.length ?? 0, kept: got.ideas.length, placed: placed.ideas.length, title: got.title,
        ideas: got.ideas.map((x) => ({ name: x.name, takeaway: x.takeaway, at: at(x), predict: x.predict.ask, setup: x.predict.setup })), highlights: got.highlights.length }
    } catch (e) { row.distillError = e.message; row.distill = { ms: Date.now() - t0 } }
  })
  if (pages.length > 1) {
    const t0 = Date.now()
    try {
      const per = (await mapLimit(pages, 2, (p) => postClaims(p, ask, { system: system() }))).map((r) => (r.status === 'fulfilled' ? r.value : []))
      const claims = pooledClaims(per)
      // A failed call or a reply that isn't valid JSON is asked again, up to
      // three tries in all (the app shows a Try again button instead).
      const twice = async (f) => { for (let i = 1; ; i++) { try { return await f() } catch (e) { if (i === 3) throw e; log(`try ${i} failed, asking again: ${e.message.slice(0, 120)}`); await new Promise((r) => setTimeout(r, 15000)) } } }
      const merged = normalizeMerge(await twice(() => ask(system(), mergePrompt(pages.map((p) => ({ title: p.title, url: p.url })), claims, knownFrom([])), { variant: 0, long: true })), claims, pages.length)
      const posts = pages.map((p) => ({ title: p.title, url: p.url }))
      const ideas = teachable(merged.ideas)
      out.push({ posts })
      const modes = (process.env.MODES || 'comic,watch').split(',')
      let comic = null
      if (modes.includes('comic')) try { comic = normalizeComic(await ask(system(), comicPrompt(posts, ideas, merged.tensions), { variant: 0, long: true }), posts, ideas, merged.tensions) } catch (e) { comic = { error: e.message } }
      if (comic) out.push({ comic })
      let watch = null
      if (modes.includes('watch')) try { watch = normalizeWatch(await twice(() => ask(system(), watchPrompt(posts, ideas, merged.threads, merged.assumes), { variant: 0, long: true })), ideas) } catch (e) { watch = { error: e.message } }
      if (watch) out.push({ watch })
      out.push({ many: { ms: Date.now() - t0, posts: pages.length, claims: claims.length, perPost: per.map((c) => c.length), theme: merged.theme, threads: merged.threads, aside: merged.aside, tensions: merged.tensions.map((t) => `${t.on} [P${[...new Set(t.sources.map((x) => x.post))].join(' vs P')}]`), ideas: merged.ideas.map((x) => ({ claim: x.claim, thread: x.thread, words: x.claim.split(/\s+/).length, check: x.check, posts: [...new Set(x.sources.map((s) => s.post))], status: x.status })), assumes: merged.assumes.map((a) => a.term) } })
    } catch (e) { out.push({ manyError: e.message, ms: Date.now() - t0 }) }
  }
}

writeFileSync('ingest-audit.json', JSON.stringify({ calls, out }, null, 2))
for (const r of out) {
  if (r.many) { log(`\n## MANY: ${r.many.posts} posts, ${r.many.claims} claims (${r.many.perPost.join(',')}), ${Math.round(r.many.ms / 1000)}s, theme "${r.many.theme}"`); r.many.threads.forEach((t, i) => log(`  THREAD ${i} ${t.name}: ${t.link}`)); r.many.aside.forEach((a) => log(`  ASIDE P${a.post}: ${a.why}`)); r.many.tensions.forEach((t) => log(`  TENSION ${t}`)); log(`  POSTS: ${pages.map((p, i) => `P${i} ${p.title}`).join(' | ')}`); r.many.ideas.forEach((x, i) => log(`  ${i}. [${x.status}] T${x.thread} P${x.posts.join('+P')} (${x.words}w): ${x.claim}\n       CHECK: ${x.check.setup} ${x.check.ask} [${x.check.options.join(' / ')}] -> ${x.check.answer}`)); log(`  assumes: ${r.many.assumes.join('; ')}`); continue }
  if (r.comic) {
    if (r.comic.error) { log(`\n## COMIC ERROR: ${r.comic.error}`); continue }
    log(`\n## COMIC: ${r.comic.strips.length} strips, missing ${r.comic.missing.join(',') || 'none'}, cast ${r.comic.cast.join(' | ')}`)
    const who = (w) => (w === 'you' ? 'You' : r.comic.cast[w])
    for (const s of r.comic.strips) {
      log(`  [${s.idea}] ${s.title}`)
      for (const p of s.panels) log(`     ${who(p.who)} (${p.face}, ${p.prop}): ${p.says}`)
      log(`     GUESS: ${s.guess.ask} [${s.guess.options.join(' / ')}] -> ${s.guess.answer}`)
      log(`     LAST ${who(s.last.who)} (${s.last.face}, ${s.last.prop}): ${s.last.says}`)
    }
    continue
  }
  if (r.watch) {
    if (r.watch.error) { log(`\n## WATCH ERROR: ${r.watch.error}`); continue }
    log(`\n## WATCH: ${r.watch.scenes.length} scenes, missing ${r.watch.missing.join(',') || 'none'}`)
    for (const sc of r.watch.scenes) {
      log(`  ${sc.kind.toUpperCase()} "${sc.title}" ideas ${sc.ideas.join(',')}${sc.kind === 'trend' ? ` x="${sc.x}" y="${sc.y}" lines ${sc.lines.map((l) => `${l.id}:${l.label}(${l.shape})`).join(', ')}` : ` nodes ${sc.nodes.map((n) => `${n.id}:${n.label}@${n.row},${n.col}`).join(', ')} edges ${sc.edges.map((e) => `${e.from}->${e.to}${e.label ? `(${e.label})` : ''}`).join(', ')}`}`)
      sc.steps.forEach((st, i) => log(`     ${i + 1}. [${st.show.join(',')}] ${st.says}${st.idea ? ` (${st.idea})` : ''}`))
    }
    continue
  }
  if (r.manyError) { log(`\n## MANY ERROR: ${r.manyError}`); continue }
  log(`\n## ${r.url}`)
  if (r.error) log(`  ERROR ${r.error}`)
  if (r.server) log(`  server ${r.server.status} ${r.server.code} "${r.server.title}" ${r.server.chars} chars${r.server.via ? ` via post: ${r.server.via.post.slice(0, 120)}` : ''}${r.server.error ? `\n  says: ${r.server.error}` : ''}`)
  if (r.x) log(`  X direct: ${JSON.stringify(r.x.direct).slice(0, 200)}\n  X syndication: ${r.x.syndication?.status}\n  X oembed: ${JSON.stringify(r.x.oembed)}\n  X links: ${JSON.stringify(r.x.links)}`)
  if (r.fetch) log(`  fetch ${r.fetch.status} ${r.fetch.type} ${r.fetch.htmlChars} chars in ${r.fetch.ms}ms -> ${r.fetch.final}`)
  if (r.read) log(`  read "${r.read.title}"${r.read.partial ? ' (PARTIAL)' : ''} ${r.read.chars} chars / ${r.read.words} words / ${r.read.sections} sections in ${r.read.ms}ms; strays ${r.read.strays}, math ${r.read.math}, code ${r.read.code}, images ${r.read.images}\n  chrome: ${r.read.chrome.join(', ')}\n  repeats: ${r.read.repeats.join(' | ')}\n  HEAD: ${JSON.stringify(r.read.head)}\n  TAIL: ${JSON.stringify(r.read.tail)}`)
  if (r.distill) log(`  distill ${Math.round(r.distill.ms / 1000)}s claims ${r.distill.claims} proposed ${r.distill.proposed} kept ${r.distill.kept} placed ${r.distill.placed}${r.distillError ? ` ERROR ${r.distillError}` : ''}`)
  for (const x of r.distill?.ideas ?? []) log(`    @${x.at}% ${x.name}: ${x.takeaway}\n        Q: ${x.setup} ${x.predict}`)
}
log(`\nmodel calls: ${calls}`)
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `Ingest audit: ${out.length} rows, ${calls} model calls. See the log and the ingest-audit artifact.\n`)
