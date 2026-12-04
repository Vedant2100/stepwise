// Reading and goals are kept apart. A post you skim is filed under Reading; it becomes practice only
// when you choose to remember it (its own climb) or add it to a goal you already have. Reading items
// live in the same synced list as goals, marked kind: 'reading', with no steps of their own.
import { addPost, ingestedTrack } from './ingestion.js'

export const READING_TEXT_MAX = 20000 // keeps synced data well under its size limit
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

// The post becomes its own climb, keeping its id so the Reading entry and the climb are one thing.
export function remembered(item, results = [], now = Date.now()) {
  const t = ingestedTrack({ ...post(item), results }, now)
  return { ...t, id: item.id, kind: undefined, createdAt: item.createdAt, reading: { ...item.reading, status: 'remembered' }, log: [] }
}

// The post's ideas join an existing goal; the Reading entry stays and remembers where they went.
export function addedTo(goal, item) {
  const prefix = `r${item.id.slice(0, 6)}-`
  if (goal.concepts.some((c) => c.id.startsWith(prefix))) return { goal, item }
  return { goal: addPost(goal, post(item), prefix), item: { ...item, reading: { ...item.reading, status: 'added', goalId: goal.id } } }
}

const norm = (s = '') => s.toLowerCase().replace(/\s+/g, ' ').trim()
const touched = (t) => (t.log?.length ?? 0) + (t.concepts ?? []).reduce((n, c) => n + (c.attempts ?? 0), 0)

// Copies of the same goal (same objective) that were never practiced are dropped; the one with the
// most practice stays. Copies with their own practice are both kept, since that work is the learner's.
export function dropDuplicateGoals(tracks) {
  const best = new Map()
  for (const t of tracks.filter(isGoal)) {
    const k = norm(t.objective)
    const b = best.get(k)
    if (!b || touched(t) > touched(b) || (touched(t) === touched(b) && (t.createdAt ?? 0) < (b.createdAt ?? 0))) best.set(k, t)
  }
  return tracks.filter((t) => !isGoal(t) || best.get(norm(t.objective)) === t || touched(t) > 0)
}
