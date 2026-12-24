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

// Named grand climbs, in the order their first climb appears, each with its
// climbs in course order. Climbs without one are left out.
export function grandGroups(tracks) {
  const groups = new Map()
  for (const t of tracks) {
    const g = t.grand
    if (!g?.id) continue
    if (!groups.has(g.id)) groups.set(g.id, { id: g.id, title: g.title || g.id, tracks: [] })
    groups.get(g.id).tracks.push(t)
  }
  for (const g of groups.values()) g.tracks.sort((a, b) => (a.grand.order ?? 0) - (b.grand.order ?? 0))
  return [...groups.values()]
}

// Climbs that read as one series ("CS336 2 — Systems", "Personal notebooks:
// memory") get one shelf in the goals list. A named grand climb is a series
// by its own title ("CS336 Lecture 3 — …" belongs to "CS336 Lectures"); otherwise the words before " — " or ": " (less a trailing
// number) name it, and it takes two climbs to make a shelf.
const HEAD = /^(.+?)(?:\s+(\d+))?\s*(?:—|–|\s-\s|:\s)\s*(.+)$/

export function seriesOf(t) {
  const m = (t.title || '').match(HEAD)
  if (t.grand?.id) {
    const title = t.grand.title || t.grand.id
    const head = m?.[1].trim().toLowerCase()
    const name = m && (head === title.toLowerCase() || `${head}s` === title.toLowerCase()) ? m[3] : t.title
    return { key: title.toLowerCase(), title, order: t.grand.order ?? 0, name }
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
    byKey.get(s.key).items.push({ track: t, name: s.name, order: s.order })
  }
  for (const shelf of byKey.values()) shelf.items.sort((a, b) => a.order - b.order)
  return out
}
