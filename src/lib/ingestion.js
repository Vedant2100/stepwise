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
- "recall": a different question that checks they kept the idea (applied, not word matching). 3–4 short options.
Keep every question and option short enough to answer in seconds.
Return JSON only: {"title":"short title of the post","ideas":[{"name":"2–6 words","predict":{"ask":"","options":[""],"answer":0},"excerpt":"","takeaway":"","recall":{"ask":"","options":[""],"answer":0}}]}`

const norm = (s) => s.toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^a-z0-9]+/g, ' ').trim()
const okQuestion = (q) => q && typeof q.ask === 'string' && q.ask.trim() && Array.isArray(q.options) && q.options.length >= 2 && q.options.every((o) => typeof o === 'string' && o.trim()) && Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.options.length

// Shuffles options so the answer isn't always first, keeping track of where it went.
function shuffle(q, rand) {
  const order = q.options.map((_, i) => i).sort(() => rand() - 0.5)
  return { ask: q.ask.trim(), options: order.map((i) => q.options[i].trim()), answer: order.indexOf(q.answer) }
}

// Keeps only ideas whose excerpt really appears in the post, so everything shown is the author's words.
export function normalizeIngest(raw, text, rand = Math.random) {
  const body = norm(text)
  const ideas = (Array.isArray(raw?.ideas) ? raw.ideas : [])
    .filter((x) => typeof x?.name === 'string' && typeof x.excerpt === 'string' && typeof x.takeaway === 'string' && okQuestion(x.predict) && okQuestion(x.recall))
    .filter((x) => norm(x.excerpt).length > 20 && body.includes(norm(x.excerpt)))
    .slice(0, MAX_IDEAS)
    .map((x) => ({ name: x.name.trim(), excerpt: x.excerpt.trim(), takeaway: x.takeaway.trim(), predict: shuffle(x.predict, rand), recall: shuffle(x.recall, rand) }))
  return { title: typeof raw?.title === 'string' && raw.title.trim() ? raw.title.trim() : '', ideas }
}

const slug = (s, i) => `${s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'idea'}-${i + 1}`

// The post becomes a climb: one step per idea, grounded in the post, already partly learned from the pass.
export function ingestedTrack({ title, url, text, ideas, results }, now = Date.now()) {
  const concepts = ideas.map((x, i) => {
    const r = results[i] ?? {}
    const pL = [r.predicted, r.recalled].reduce((p, ok) => updateQuick(p, Boolean(ok)), BKT.init)
    return { id: slug(x.name, i), name: x.name, type: 'absorb', summary: x.takeaway, prereqs: i ? [slug(ideas[i - 1].name, i - 1)] : [], quote: x.excerpt, grounded: true, pL, attempts: 0, misses: 0, review: null }
  })
  const recalled = results.filter((r) => r.recalled).length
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

// Where the excerpt sits inside its paragraph, for highlighting; null when whitespace or quotes differ.
export function findExcerpt(para, excerpt) {
  const i = para.indexOf(excerpt.replace(/\s+/g, ' ').trim())
  return i < 0 ? null : [i, i + excerpt.replace(/\s+/g, ' ').trim().length]
}
