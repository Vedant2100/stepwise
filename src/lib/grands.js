import { BKT } from './learner.js'

export const CS336 = 'grand:cs336'

export const GRANDS = {
  [CS336]: { id: 'cs336', title: 'CS336', load: () => import('./grands/cs336.json').then((m) => m.default) },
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
