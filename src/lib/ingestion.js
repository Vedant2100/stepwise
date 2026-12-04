// The ingestion engine: one post, taken in idea by idea. For each idea you predict first, then read
// the post's own words, then (once every idea is in) recall them all. What you ingested becomes a climb.
import { BKT } from './learner.js'
import { updateQuick } from './reps.js'

export const MIN_IDEAS = 3
const MAX_IDEAS = 7

export const ingestPrompt = (title, text) => `POST: ${title}
"""
${text.slice(0, 60000)}
"""
Help a learner actually take in this post, fast. Pick its ${MIN_IDEAS}–${MAX_IDEAS} most important ideas, in the order the post builds them. Skip intros, asides and promotion.
For each idea:
- "predict": a question asked BEFORE they read, that makes them guess what the post will say or why (a real guess, not trivia). 3–4 short options, one correct by the post.
- "excerpt": 1–3 consecutive sentences copied EXACTLY from the post that answer it.
- "takeaway": the idea in one plain sentence.
- If the excerpt leans on context the reader would not have from it alone (a "this", "it", an unnamed system, a term defined earlier), add "gloss": one plain sentence of at most 18 words that says what the excerpt means on its own, naming the thing it refers to. Natural, not a summary of the post. If the excerpt already stands alone, "gloss" is "".
- "recall": a different question that checks they kept the idea (applied, not word matching). 3–4 short options.
Every question must stand on its own for someone who has NOT read the material: put a "setup" of 1–2 short sentences first that gives the situation and a concrete example, and briefly says what any name, system or term in the question is (e.g. not "MemRSI's manager…" but "MemRSI is a memory agent whose manager model rewrites its own training setup from logs of its mistakes."). Then the question itself in at most 20 words.
Keep options short enough to answer in seconds.
Also, for skimming:
- "flow": how the ideas connect, as links between idea numbers (0-based, in your order): "from" leads to, enables, causes or is refined by "to"; "label" is 2–4 words (e.g. "causes", "fixed by", "generalizes to"). Only real links stated or clearly implied by the post.
- "highlights": up to 8 more sentences worth reading when skimming (evidence, a key number, a definition), spread across the post, each {"text": copied EXACTLY from the post, "gloss": as above}.
Return JSON only: {"title":"short title of the post","ideas":[{"name":"2–6 words","predict":{"setup":"","ask":"","options":[""],"answer":0},"excerpt":"","takeaway":"","gloss":"","recall":{"setup":"","ask":"","options":[""],"answer":0}}],"flow":[{"from":0,"to":1,"label":""}],"highlights":[{"text":"","gloss":""}]}`

const norm = (s) => s.toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^a-z0-9]+/g, ' ').trim()
const okQuestion = (q) => q && typeof q.ask === 'string' && q.ask.trim() && Array.isArray(q.options) && q.options.length >= 2 && q.options.every((o) => typeof o === 'string' && o.trim()) && Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.options.length

// Shuffles options so the answer isn't always first, keeping track of where it went.
function shuffle(q, rand) {
  const order = q.options.map((_, i) => i).sort(() => rand() - 0.5)
  return { setup: typeof q.setup === 'string' ? q.setup.trim() : '', ask: q.ask.trim(), options: order.map((i) => q.options[i].trim()), answer: order.indexOf(q.answer) }
}

// For posts saved before speech bubbles existed: write the bubbles for their key lines only.
export const glossPrompt = (title, text, ideas, highlights) => `POST: ${title}
"""
${text.slice(0, 40000)}
"""
Key lines a learner will read on their own, without the rest of the post:
${[...ideas.map((x) => x.excerpt), ...highlights].map((t, i) => `${i}. ${t}`).join('\n')}
For each line: if it leans on context the reader would not have from it alone (a "this", "it", an unnamed system, a term defined earlier), write one plain sentence of at most 18 words that says what it means on its own, naming the thing it refers to. Natural, not a summary of the post. Otherwise "".
Return JSON only: {"glosses":["", ...]} with one entry per line, in order.`

// A gloss is a short plain sentence that lets a key line stand on its own; anything else is dropped.
export const cleanGloss = (g) => (typeof g === 'string' && g.trim() && g.trim().split(/\s+/).length <= 30 ? g.trim() : '')

// Keeps only ideas whose excerpt really appears in the post, so everything shown is the author's words.
export function normalizeIngest(raw, text, rand = Math.random) {
  const body = norm(text)
  const ideas = (Array.isArray(raw?.ideas) ? raw.ideas : [])
    .map((x, src) => ({ x, src }))
    .filter(({ x }) => typeof x?.name === 'string' && typeof x.excerpt === 'string' && typeof x.takeaway === 'string' && okQuestion(x.predict) && okQuestion(x.recall))
    .filter(({ x }) => norm(x.excerpt).length > 20 && body.includes(norm(x.excerpt)))
    .slice(0, MAX_IDEAS)
    .map(({ x, src }) => ({ src, name: x.name.trim(), excerpt: x.excerpt.trim(), takeaway: x.takeaway.trim(), gloss: cleanGloss(x.gloss), predict: shuffle(x.predict, rand), recall: shuffle(x.recall, rand) }))
  // Links refer to the model's numbering; keep those whose ends both survived, by idea name.
  const bySrc = new Map(ideas.map((x) => [x.src, x.name]))
  const flow = (Array.isArray(raw?.flow) ? raw.flow : [])
    .filter((l) => bySrc.has(l?.from) && bySrc.has(l?.to) && l.from !== l.to && typeof l.label === 'string')
    .map((l) => ({ from: bySrc.get(l.from), to: bySrc.get(l.to), label: l.label.trim().slice(0, 40) }))
  // Highlights may come as plain strings or as {text, gloss}; only ones really in the post are kept.
  const glosses = {}
  const highlights = (Array.isArray(raw?.highlights) ? raw.highlights : [])
    .map((h) => (typeof h === 'string' ? { text: h } : h))
    .filter((h) => typeof h?.text === 'string' && norm(h.text).length > 20 && body.includes(norm(h.text)))
    .slice(0, 8)
    .map((h) => { const t = h.text.trim(); const g = cleanGloss(h.gloss); if (g) glosses[t] = g; return t })
  return { title: typeof raw?.title === 'string' && raw.title.trim() ? raw.title.trim() : '', ideas, flow, highlights, glosses }
}

const slug = (s, i) => `${s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'idea'}-${i + 1}`

// What a guess or a recall says about mastery: nothing yet, a right guess, a right recall.
const pLFor = (r = {}) => [r.predicted, r.recalled].filter((x) => x !== undefined).reduce((p, ok) => updateQuick(p, ok), BKT.init)

// One step per idea of a post, chained in the post's order. `prefix` keeps ids apart across posts.
export function ingestConcepts(ideas, results = [], prefix = '') {
  const id = (x, i) => prefix + slug(x.name, i)
  return ideas.map((x, i) => ({ id: id(x, i), name: x.name, type: 'absorb', summary: x.takeaway, prereqs: i ? [id(ideas[i - 1], i - 1)] : [], quote: x.excerpt, grounded: true, pL: pLFor(results[i]), attempts: 0, misses: 0, review: null }))
}

// Updates a post's steps as you go, so stopping early keeps what you took in.
export function withIngestResults(track, ideas, results, prefix = '') {
  const ids = new Map(ingestConcepts(ideas, results, prefix).map((c) => [c.id, c.pL]))
  return { ...track, concepts: track.concepts.map((c) => (ids.has(c.id) ? { ...c, pL: Math.max(c.pL, ids.get(c.id)) } : c)) }
}

// Adds another post's ideas to a reading climb; its first idea follows the previous post's last.
export function addPost(track, { title, url, text, ideas }, prefix) {
  const added = ingestConcepts(ideas, [], prefix)
  const last = track.concepts.at(-1)
  if (last) added[0] = { ...added[0], prereqs: [last.id] }
  return { ...track, concepts: [...track.concepts, ...added], source: `${track.source}\n\n## ${title}\n${url ?? ''}\n\n${text}`.slice(0, 120000) }
}

// The post becomes a climb: one step per idea, grounded in the post, already partly learned from the pass.
export function ingestedTrack({ title, url, text, ideas, results }, now = Date.now(), prefix = '') {
  const concepts = ingestConcepts(ideas, results, prefix)
  const recalled = results.filter((r) => r?.recalled).length
  return {
    id: crypto.randomUUID(),
    objective: `Take in “${title}”`,
    title,
    source: `## ${title}\n${url ?? ''}\n\n${text}`.slice(0, 60000),
    concepts,
    log: [{ conceptId: concepts[0].id, env: 'ingest', defaultEnv: 'ingest', mode: 'ingest', score: Math.round((recalled / ideas.length) * 100), at: now, ms: 0 }],
    createdAt: now,
  }
}

// The post as paragraphs, with each idea placed where its passage is, so questions sit right before it.
export function placeIdeas(text, ideas) {
  let paras = text.split(/\n\s*\n/).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean)
  if (paras.length < 3) paras = text.split(/\n/).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean)
  const normed = paras.map(norm)
  const at = ideas.map((x) => {
    const head = norm(x.excerpt).split(' ').slice(0, 8).join(' ')
    const i = normed.findIndex((p) => p.includes(head))
    return i < 0 ? -1 : i
  })
  const placed = ideas.map((x, k) => ({ ...x, para: at[k] })).filter((x) => x.para >= 0).sort((a, b) => a.para - b.para)
  return { paras, ideas: placed }
}

// Every marked span in a paragraph: idea passages (numbered) and skim highlights, in order, not overlapping.
export function marksIn(para, ideas, highlights) {
  const spans = []
  ideas.forEach((x, k) => { const s = findExcerpt(para, x.excerpt); if (s) spans.push({ start: s[0], end: s[1], idea: k }) })
  for (const h of highlights) { const s = findExcerpt(para, h); if (s) spans.push({ start: s[0], end: s[1], idea: -1 }) }
  spans.sort((a, b) => a.start - b.start || b.end - a.end)
  const out = []
  for (const s of spans) if (!out.length || s.start >= out.at(-1).end) out.push(s)
  return out
}

// Where the excerpt sits inside its paragraph, for highlighting; null when whitespace or quotes differ.
export function findExcerpt(para, excerpt) {
  const i = para.indexOf(excerpt.replace(/\s+/g, ' ').trim())
  return i < 0 ? null : [i, i + excerpt.replace(/\s+/g, ' ').trim().length]
}
