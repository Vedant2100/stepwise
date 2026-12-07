import { addPost, ingestedTrack } from './ingestion.js'

export const READING_TEXT_MAX = 20000
export const isReading = (t) => t?.kind === 'reading'
export const isGoal = (t) => !isReading(t)

export function readingItem({ title, url, text, ideas, flow = [], highlights = [], glosses = {} }, now = Date.now()) {
  return {
    id: crypto.randomUUID(),
    kind: 'reading',
    objective: url || title,
    title,
    source: text.slice(0, READING_TEXT_MAX),
    concepts: [],
    log: [],
    createdAt: now,
    reading: { url: url || '', ideas: ideas.map(({ src, ...x }) => x), flow, highlights, glosses, status: 'read', goalId: null }, // eslint-disable-line no-unused-vars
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
