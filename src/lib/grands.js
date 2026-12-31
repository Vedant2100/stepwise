import { BKT } from './learner.js'

export const CS336 = 'grand:cs336'
export const CS336_LECTURES = 'grand:cs336-lectures'

export const GRANDS = {
  [CS336]: { id: 'cs336', title: 'CS336', load: () => import('./grands/cs336.json').then((m) => m.default) },
  [CS336_LECTURES]: { id: 'cs336-lectures', title: 'CS336 Lectures', load: () => import('./grands/cs336-lectures.json').then((m) => m.default) },
}

export const isGrandStarter = (s) => Object.hasOwn(GRANDS, s)

// A grand climb is a set of whole climbs: each keeps its own steps and
// progress, and carries { id, title, order } so the app can group them.
export function grandTracks(def, now = Date.now()) {
  return def.climbs.map((c, i) => ({
    id: crypto.randomUUID(),
    objective: c.objective,
    source: c.source,
    title: c.title,
    concepts: c.concepts.map((x) => ({ ...x, pL: BKT.init, attempts: 0, misses: 0, review: null })),
    seeded: c.seeded,
    ...(c.seededReps?.length ? { seededReps: c.seededReps } : {}),
    grand: { id: def.id, title: def.title, order: i + 1 },
    log: [],
    createdAt: now - i,
  }))
}

// Climbs that read as one series ("CS336 2 — Systems", "Personal notebooks:
// memory") get one shelf in the goals list. A named grand climb is a series
// by its own title ("CS336 Lecture 3 — …" belongs to "CS336 Lectures"); otherwise the words before " — " or ": " (less a trailing
// number) name it, and it takes two climbs to make a shelf. A course's
// lectures share the course's shelf: "CS336 Lectures" and "CS336" are one
// course, so the goals list shows one CS336, not two.
const HEAD = /^(.+?)(?:\s+(\d+))?\s*(?:—|–|\s-\s|:\s)\s*(.+)$/
const LECTURES = /\s+lectures?$/i

export function seriesOf(t) {
  const m = (t.title || '').match(HEAD)
  if (t.grand?.id) {
    const title = t.grand.title || t.grand.id
    const head = m?.[1].trim().toLowerCase()
    const name = m && (head === title.toLowerCase() || `${head}s` === title.toLowerCase()) ? m[3] : t.title
    const course = title.replace(LECTURES, '')
    const lecture = course !== title
    return { key: course.toLowerCase(), title: course, order: t.grand.order ?? 0, name, ...(lecture && { part: 'Lecture', full: title }) }
  }
  if (!m) return null
  return { key: m[1].trim().toLowerCase(), title: m[1].trim(), order: m[2] ? Number(m[2]) : 0, name: m[3].trim() }
}

// The goals list in order: a climb on its own, or a shelf where its first
// climb appears, holding its climbs in series order.
export function shelves(tracks) {
  const of = new Map(tracks.map((t) => [t, seriesOf(t)]))
  const count = new Map()
  for (const s of of.values()) if (s) count.set(s.key, (count.get(s.key) ?? 0) + 1)
  const out = []
  const byKey = new Map()
  for (const t of tracks) {
    const s = of.get(t)
    if (!s || count.get(s.key) < 2) { out.push({ track: t }); continue }
    if (!byKey.has(s.key)) { const shelf = { key: s.key, title: s.title, items: [] }; byKey.set(s.key, shelf); out.push(shelf) }
    byKey.get(s.key).items.push({ track: t, name: s.name, order: s.order, ...(s.part && { part: s.part, full: s.full }) })
  }
  for (const shelf of byKey.values()) {
    // A shelf holding a course and its lectures lists the course's climbs, then
    // the lectures by number, each named as a lecture so the two read apart.
    // Lectures alone keep their own title ("CS336 Lectures").
    const lectures = shelf.items.filter((i) => i.part)
    shelf.items.sort((a, b) => Boolean(a.part) - Boolean(b.part) || a.order - b.order)
    if (lectures.length === shelf.items.length) shelf.title = lectures[0].full
    else for (const i of lectures) i.name = `${i.part} ${i.order} — ${i.name}`
  }
  return out
}
