import { BKT } from './learner.js'
import { DEMOS } from './demos.js'
import { GRANDS } from './grands.js'

// A grand climb or the demo is copied into the learner's data when they start
// it, so later fixes to its steps (new visuals, clearer text, new steps) would
// never reach them. These keep a started copy in step with the shipped one:
// the shipped steps and exercises replace the copy's, and the learner's own
// progress on each step (mastery, attempts, reviews) stays as it was.
const PROGRESS = ['pL', 'attempts', 'misses', 'review']

const sigs = new WeakMap()
export function signature(climb) {
  if (sigs.has(climb)) return sigs.get(climb)
  const s = JSON.stringify([climb.concepts, climb.seeded, climb.seededReps ?? null])
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  const sig = `${s.length.toString(36)}.${(h >>> 0).toString(36)}`
  sigs.set(climb, sig)
  return sig
}

// climb: { concepts, seeded, seededReps? } as shipped. Returns the same track
// when it already matches.
export function refreshTrack(track, climb, sig = signature(climb)) {
  if (track.seededRev === sig) return track
  const had = new Map(track.concepts.map((c) => [c.id, c]))
  const shipped = new Set(climb.concepts.map((c) => c.id))
  const concepts = [
    ...climb.concepts.map((c) => {
      const old = had.get(c.id)
      const progress = old ? Object.fromEntries(PROGRESS.filter((k) => k in old).map((k) => [k, old[k]])) : { pL: BKT.init, attempts: 0, misses: 0, review: null }
      return { ...(old ?? {}), ...c, ...progress }
    }),
    ...track.concepts.filter((c) => !shipped.has(c.id)),
  ]
  const next = { ...track, concepts, seeded: climb.seeded, seededRev: sig }
  if (climb.seededReps?.length) next.seededReps = climb.seededReps
  else delete next.seededReps
  return next
}

// The shipped climb a started track came from, or null.
export async function shippedClimb(track) {
  if (track.grand?.id) {
    const def = Object.values(GRANDS).find((g) => g.id === track.grand.id)
    if (!def) return null
    const climbs = (await def.load()).climbs
    return climbs.find((c) => c.title === track.title) ?? climbs[(track.grand.order ?? 0) - 1] ?? null
  }
  const demo = DEMOS[track.objective]
  if (demo && demo.title === track.title && track.seeded) return { concepts: demo.concepts, seeded: demo.exercises }
  return null
}

export const refreshable = (t) => Boolean(t.grand?.id || (DEMOS[t.objective] && t.seeded))
