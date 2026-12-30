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
export const isUnread = (t) => isReading(t) && t.reading.status === 'unread'
// A source stays unread until the learner reads it, even if a batch has distilled it.
export const isWaiting = (t) => isUnread(t) && !t.reading.consolidatedIn

// Save fetched content in its own source record, never replacing a better capture
// with a shorter extraction. Keep these records separately from any synthesis.
export function keepSourcePages(tracks, pages, now = Date.now()) {
  const next = [...tracks]
  for (const p of pages) {
    if (!postKey(p.url)) continue
    const had = findPost(next, p.url)
    const text = (p.text ?? '').slice(0, READING_TEXT_MAX)
    if (!had) {
      next.unshift({ ...unreadItem({ title: p.title, url: p.url, text }, now), updatedAt: now })
    } else if (isUnread(had) && (text.length > had.source.length || (had.title === had.reading.url && p.title))) {
      next[next.indexOf(had)] = { ...had, title: p.title || had.title, source: text.length > had.source.length ? text : had.source, updatedAt: now, reading: { ...had.reading, ...(text.length > had.source.length && { dreamRetryAt: 0 }) } }
    }
  }
  return next
}

// A batch is a derived object, not a replacement for its source links. Only
// sources actually represented by a verified idea are marked consolidated.
export function keepConsolidation(tracks, item, pages, now = Date.now()) {
  const covered = new Set((item.reading.many?.ideas ?? []).flatMap((idea) => idea.sources ?? []).map((s) => postKey(pages[s.post]?.url)).filter(Boolean))
  const sources = keepSourcePages(tracks, pages, now).map((t) =>
    isWaiting(t) && covered.has(postKey(t.reading.url))
      ? { ...t, updatedAt: now, reading: { ...t.reading, consolidatedIn: item.id } } : t)
  const batch = { ...item, updatedAt: now, reading: { ...item.reading, many: { ...item.reading.many, sourceRegistryVersion: 1 } } }
  return [batch, ...sources.filter((t) => t.id !== item.id)]
}

// The old batch format retained titles and URLs but discarded individual
// source records. Backfill just those known URLs, once per historical session.
// The learner can fetch the original later; never invent its missing text.
export function restoreBatchSources(tracks, now = Date.now()) {
  let next = tracks
  for (const batch of tracks.filter((t) => t.reading?.many && !t.reading.many.sourceRegistryVersion)) {
    const pages = (batch.reading.many.posts ?? []).map((p) => ({ title: p.title, url: p.url, text: '' }))
    next = keepConsolidation(next, batch, pages, now)
  }
  return next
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
