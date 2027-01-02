import { FEATURED } from './featured.js'
import { addPost, ingestedTrack } from './ingestion.js'

export const READING_TEXT_MAX = 40000
export const READING_CLAIMS_MAX = 60
export const isReading = (t) => t?.kind === 'reading'
export const isGoal = (t) => !isReading(t)

const squash = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

// A saved post keeps the whole text when it is short. A long one keeps the
// paragraphs its ideas, highlights and claims come from (with the heading
// above each), in order, so the reading view still places every idea and the
// learner's storage doesn't fill up with posts they will never reread.
export function keptText(text, quotes, max = READING_TEXT_MAX) {
  if (text.length <= max) return text
  const paras = text.split(/\n\s*\n/)
  const heads = quotes.map((q) => squash(q).split(' ').slice(0, 8).join(' ')).filter((h) => h.length > 12)
  const keep = new Set()
  let heading = -1
  paras.forEach((p, i) => {
    if (p.startsWith('## ')) heading = i
    const sp = squash(p)
    if (heads.some((h) => sp.includes(h))) { keep.add(i); if (heading >= 0) keep.add(heading) }
  })
  let out = ''
  for (const i of [...keep].sort((a, b) => a - b)) {
    if (out.length + paras[i].length + 2 > max) break
    out += `${out ? '\n\n' : ''}${paras[i]}`
  }
  return out || text.slice(0, max)
}

export function readingItem({ title, url, text, ideas, flow = [], highlights = [], glosses = {}, claims = [] }, now = Date.now()) {
  const kept = claims.slice(0, READING_CLAIMS_MAX)
  return {
    id: crypto.randomUUID(),
    kind: 'reading',
    objective: url || title,
    title,
    source: keptText(text, [...ideas.map((x) => x.excerpt), ...highlights, ...kept.map((c) => c.quote)]),
    concepts: [],
    log: [],
    createdAt: now,
    reading: { url: url || '', ideas: ideas.map(({ src, ...x }) => x), flow, highlights, glosses, claims: kept, status: 'read', goalId: null }, // eslint-disable-line no-unused-vars
  }
}

// The same post: the same address apart from its #fragment, a trailing slash,
// www. and tracking parameters.
const TRACKING = /^(utm_\w+|ref|ref_src|ref_url|fbclid|gclid|mc_cid|mc_eid|s|t)$/i
export function postKey(url = '') {
  try {
    const u = new URL(url)
    if (!/^https?:$/.test(u.protocol)) return ''
    for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k)
    u.searchParams.sort()
    const q = u.searchParams.toString()
    return `${u.hostname.replace(/^www\./, '')}${u.pathname.replace(/\/+$/, '')}${q ? `?${q}` : ''}`
  } catch {
    return ''
  }
}
// A post already in Library, whether read, made a climb or added to a goal.
export const findPost = (tracks, url) => {
  const k = postKey(url)
  return k ? tracks.find((t) => t.reading && !t.reading.many && postKey(t.reading.url) === k) ?? null : null
}

// A post saved the moment it arrives, before Stepwise has read it, so closing
// Stepwise mid-read keeps it. Reading it fills in this same item.
// A saved link whose page hasn't been read yet has only its address for a title.
// Name it from the last part of its path when that reads as words
// ("2021-07-11-diffusion-models/" → "Diffusion models"); otherwise show the
// address without its scheme.
const BARE = new Set(['index', 'post', 'posts', 'blog', 'article', 'articles', 'p', 'status', 'watch', 'html'])
const ACRONYMS = new Set(['ai', 'ml', 'rl', 'llm', 'gpt', 'rag', 'nlp', 'gpu', 'tpu', 'cpu', 'api', 'ui', 'ux', 'rlhf', 'rlvr', 'dpo', 'ppo', 'grpo', 'vit', 'cnn', 'rnn', 'gnn', 'mlp', 'lstm', 'moe', 'sql', 'css', 'html', 'js', 'mcp', 'kv', 'sft', 'gan', 'vae', 'sae', 'dqn', 'pca', 'svm', 'ocr', 'asr', 'tts', 'agi'])
// An acronym, or its plural ("rnns" → "RNNs"), in capitals; null for other words.
const acronym = (low) => (ACRONYMS.has(low) ? low.toUpperCase() : low.length > 2 && low.endsWith('s') && ACRONYMS.has(low.slice(0, -1)) ? `${low.slice(0, -1).toUpperCase()}s` : null)
const plainPart = (p) => { try { return decodeURIComponent(p) } catch { return p } }
export function linkTitle(t) {
  const title = (t.title || '').trim()
  if (!/^https?:\/\//i.test(title)) return t.title
  // A post Stepwise ships already read goes by its own title, not the last word
  // of its address ("…/2023-06-23-agent/" is "LLM-powered autonomous agents", not "Agent").
  const known = Object.values(FEATURED).find((f) => postKey(f.url) === postKey(title))
  if (known) return known.title
  let u
  try { u = new URL(title) } catch { return title.replace(/^https?:\/\//i, '') }
  const host = u.hostname.replace(/^(www|mobile)\./, '')
  // A post on X goes by its author, since its address is a long number.
  const x = /^(x|twitter)\.com$/.test(host) && u.pathname.match(/^\/([\w]{1,15})\/status\/\d+/)
  if (x) return `X post by @${x[1]}`
  const address = host + plainPart(u.pathname).replace(/\/+$/, '')
  const last = plainPart(u.pathname.split('/').filter(Boolean).pop() || '')
    .replace(/\.(html?|php|aspx?|md|pdf)$/i, '').replace(/^\d{4}[-_]\d{1,2}[-_]\d{1,2}[-_]?/, '')
  const words = last.split(/[-_+\s]+/).filter((w) => w && !/^(?=.*\d)[0-9a-f]{8,}$/i.test(w))
  if (!words.length || BARE.has(last.toLowerCase()) || !words.some((w) => /\p{L}{3,}|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]{2,}/u.test(w) || acronym(w.toLowerCase()))) return address
  const name = words.map((w, i) => {
    const low = w.toLowerCase()
    if (acronym(low)) return acronym(low)
    // A word the address already capitalizes (Karpathy, BERT, PageRank) keeps its own case.
    if (w !== low) return w
    return i === 0 ? low[0].toUpperCase() + low.slice(1) : low
  })
  return name.join(' ')
}

// A page's own title, without what the site adds around it: an unread count
// ("(1) "), and the site's own name after a bar or dash ("… | Letta" on
// letta.com), or an X post's "Name on X: “…”" frame. A dash before anything
// that isn't the site's name ("Part 2", "explained") stays.
const letters = (t) => t.toLowerCase().replace(/[^a-z0-9]/g, '')
export function tidyTitle(raw = '', url = '') {
  let host = ''
  try { host = new URL(url).hostname.replace(/^(www|mobile)\./, '') } catch {}
  let t = String(raw).replace(/\s+/g, ' ').trim().replace(/^\(\d+\)\s*/, '')
  if (/^(x|twitter)\.com$/.test(host)) {
    t = t.replace(/\s+\/\s+X$/, '')
    const x = t.match(/^.{1,60}? on (?:X|Twitter): ["“](.+?)["”]?$/)
    if (x) t = x[1].trim()
  }
  const site = t.match(/^(.{3,}?)\s+[|–—-]\s+([^|–—-]{1,40})$/)
  const name = site && letters(site[2])
  const domain = letters(host.split('.').slice(-2, -1)[0] || '')
  if (name && host && (letters(host).includes(name) || (domain.length >= 3 && name.includes(domain)))) t = site[1].trim()
  return t
}

export const isUnread = (t) => isReading(t) && t.reading.status === 'unread'
// A saved link whose page can't be read from here (X shows it only to signed-in
// browsers, the site turns servers away) waits for its page to be sent from
// the browser, so Home doesn't keep offering it. The page arriving clears this.
export const isStuck = (t) => isUnread(t) && Boolean(t.reading.stuck) && !t.source
export const stuckOn = (t, reason, now = Date.now()) => ({ ...t, reading: { ...t.reading, stuck: { reason, at: now } } })
export function filledIn(t, { title, text }) {
  const { stuck, processing, ...reading } = t.reading // eslint-disable-line no-unused-vars
  return { ...t, title: title && t.title === t.reading.url ? tidyTitle(title, t.reading.url) : t.title, source: text.slice(0, READING_TEXT_MAX), reading }
}
// A saved post taken in with others: it stays in Library, whole, beside the
// session made from it (reading.manyId), which only adds to it.
export const isTaken = (t) => isReading(t) && t.reading.status === 'taken'
export const takenInto = (item, manyId, at = Date.now()) => ({ ...item, reading: { ...item.reading, status: 'taken', manyId, processing: { status: 'processed', at } } })

export function processingFailed(item, at = Date.now()) {
  if (!isUnread(item)) return item
  return { ...item, reading: { ...item.reading, processing: { status: 'failed', at, reason: 'Open the post to try again.' } } }
}

// Removing a distillation leaves its original posts available for another read.
export function removeReading(tracks, id) {
  return tracks.filter(t => t.id !== id).map(t => {
    if (t.reading?.manyId !== id) return t
    const { manyId, processing, ...reading } = t.reading // eslint-disable-line no-unused-vars
    return { ...t, reading: { ...reading, status: 'unread' } }
  })
}
export function unreadItem({ title, url, text }, now = Date.now()) {
  return {
    id: crypto.randomUUID(),
    kind: 'reading',
    objective: url || title || 'A post',
    title: title || url || 'A post',
    source: text,
    concepts: [],
    log: [],
    createdAt: now,
    reading: { url: url || '', ideas: [], flow: [], highlights: [], glosses: {}, claims: [], status: 'unread', goalId: null },
  }
}

const post = (item) => ({ title: item.title, url: item.reading.url, text: item.source, ideas: item.reading.ideas })

export function remembered(item, results = [], now = Date.now()) {
  const t = ingestedTrack({ ...post(item), results }, now)
  return { ...t, id: item.id, kind: undefined, createdAt: item.createdAt, reading: { ...item.reading, status: 'remembered' }, log: [] }
}

export function addedTo(goal, item) {
  const prefix = `r${item.id.slice(0, 6)}-`
  if (goal.concepts.some((c) => c.id.startsWith(prefix))) return { goal, item }
  return { goal: addPost(goal, post(item), prefix), item: { ...item, reading: { ...item.reading, status: 'added', goalId: goal.id } } }
}

const norm = (s = '') => s.toLowerCase().replace(/\s+/g, ' ').trim()
const touched = (t) => t.log.length + t.concepts.reduce((n, c) => n + c.attempts, 0)

export function dropDuplicateGoals(tracks) {
  const best = new Map()
  for (const t of tracks.filter(isGoal)) {
    const k = norm(t.objective)
    const b = best.get(k)
    if (!b || touched(t) > touched(b) || (touched(t) === touched(b) && (t.createdAt ?? 0) < (b.createdAt ?? 0))) best.set(k, t)
  }
  return tracks.filter((t) => !isGoal(t) || best.get(norm(t.objective)) === t || touched(t) > 0)
}
