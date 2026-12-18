import { isMastered } from './learner.js'

// The grand climb: one climb whose steps are the learner's climbs.
// Topped climbs are the lower steps, then the rest by how far along they are,
// so the flag stands on the climb closest to its top.
// With { inOrder: true } the climbs keep the order given (a course), and the
// flag stands on the first one not yet topped.
export function grandClimb(tracks, { inOrder = false } = {}) {
  const climbs = tracks
    .filter((t) => t.concepts?.length)
    .map((t, i) => {
      const done = t.concepts.filter(isMastered).length
      return { id: t.id, title: t.title, done, total: t.concepts.length, topped: done === t.concepts.length, i }
    })
    .sort((a, b) => (inOrder ? a.i - b.i : (b.topped - a.topped) || (b.done / b.total - a.done / a.total) || (a.i - b.i)))
    .map(({ i: _i, ...c }) => c)
  const next = climbs.find((c) => !c.topped) ?? null
  return {
    climbs,
    done: climbs.reduce((s, c) => s + c.done, 0),
    total: climbs.reduce((s, c) => s + c.total, 0),
    topped: climbs.filter((c) => c.topped).length,
    next,
  }
}
