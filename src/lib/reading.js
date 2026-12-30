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
// A saved link with no title of its own goes by its address, shortened to the
// site and path, so it reads as a name and isn't drawn as a raw link.
export function linkTitle(t) {
  const title = (t.title || '').trim()
  if (!/^https?:\/\//i.test(title)) return t.title
  try {
    const u = new URL(title)
    const host = u.hostname.replace(/^(www|mobile)\./, '')
    // A post on X goes by its author, since its address is a long number.
    const x = /^(x|twitter)\.com$/.test(host) && u.pathname.match(/^\/([\w]{1,15})\/status\/\d+/)
    if (x) return `X post by @${x[1]}`
    return host + u.pathname.replace(/\/+$/, '')
  } catch { return t.title }
}

export const isUnread = (t) => isReading(t) && t.reading.status === 'unread'
// A saved link whose page can't be read from here (X shows it only to signed-in
// browsers, the site turns servers away) waits for its page to be sent from
// the browser, so Home doesn't keep offering it. The page arriving clears this.
export const isStuck = (t) => isUnread(t) && Boolean(t.reading.stuck) && !t.source
export const stuckOn = (t, reason, now = Date.now()) => ({ ...t, reading: { ...t.reading, stuck: { reason, at: now } } })
export function filledIn(t, { title, text }) {
  const { stuck, ...reading } = t.reading // eslint-disable-line no-unused-vars
  return { ...t, title: title && t.title === t.reading.url ? title : t.title, source: text.slice(0, READING_TEXT_MAX), reading }
}
// A saved post taken in with others: it stays in Library, whole, beside the
// session made from it (reading.manyId), which only adds to it.
export const isTaken = (t) => isReading(t) && t.reading.status === 'taken'
export const takenInto = (item, manyId) => ({ ...item, reading: { ...item.reading, status: 'taken', manyId } })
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
