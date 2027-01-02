import { mergeLearning, syncLearning } from './knowledge.js'
import { validPlaces, validPrefs } from './storage.js'
import { islandOf, newerIslands } from './islands.js'

// A review recorded offline can be newer than an expanded session. Keep the
// newest set of sources and questions, then carry over answers by idea identity.
export function mergeSession(current, incoming) {
  const a = current.reading.many.generatedAt ?? 0
  const b = incoming.reading.many.generatedAt ?? 0
  return a > b ? mergeLearning(current, incoming) : mergeLearning(incoming, current)
}

export function merge(a, b) {
  const deleted = new Map()
  for (const d of [...(a.deleted ?? []), ...(b.deleted ?? [])]) deleted.set(d.id, Math.max(deleted.get(d.id) ?? 0, d.at))
  const tracks = new Map()
  for (const t of [...a.tracks, ...b.tracks]) {
    const have = tracks.get(t.id)
    const newer = !have || (t.updatedAt ?? 0) > (have.updatedAt ?? 0)
    if (have?.reading?.many && t.reading?.many) {
      const combined = newer ? mergeSession(have, t) : mergeSession(t, have)
      tracks.set(t.id, { ...combined, updatedAt: Math.max(t.updatedAt ?? 0, have.updatedAt ?? 0) })
    } else if (newer) tracks.set(t.id, t)
  }
  const kept = [...tracks.values()].filter((t) => !(deleted.has(t.id) && deleted.get(t.id) >= (t.updatedAt ?? 0)))
  kept.sort((x, y) => (y.createdAt ?? 0) - (x.createdAt ?? 0))
  const pa = validPrefs(a.prefs) ?? { at: 0 }
  const pb = validPrefs(b.prefs) ?? { at: 0 }
  // The account's copy of a spot wins when two devices placed the same point,
  // unless only this device's spot is on the link's island as merged.
  const islands = newerIslands(a.islands, b.islands)
  const of = islandOf(islands)
  const pA = validPlaces(a.places), pB = validPlaces(b.places)
  const places = { ...pA, ...pB }
  for (const [id, spot] of Object.entries(pA)) {
    const want = of.get(id.split(':')[0])?.id
    if (want && pB[id] && pB[id].isle !== want && spot.isle === want) places[id] = spot
  }
  return { tracks: syncLearning(kept), deleted: [...deleted].map(([id, at]) => ({ id, at })).slice(-500), prefs: pb.at > pa.at ? pb : pa, places, islands }
}

// Big text goes to the account under its own key (see api/data.js), and the
// synced copy carries only `away`, so the synced data stays small and a saved
// link never runs into its size limit.
export const AWAY_AT = 2000
const textSize = (t) => (t.source?.length ?? 0) + (t.pages ? JSON.stringify(t.pages).length : 0)
export const heavy = (t) => !t.away && textSize(t) > AWAY_AT
export const awayOf = (t) => ({ source: t.source ?? '', ...(t.pages && { pages: t.pages }) })
export function strip(t) {
  if (!heavy(t)) return t
  const { pages, ...rest } = t // eslint-disable-line no-unused-vars
  return { ...rest, source: '', away: true }
}
export function hashOf(value) {
  const s = JSON.stringify(value)
  let h = 5381
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 33) ^ s.charCodeAt(i)) >>> 0
  return `${h.toString(36)}.${s.length}`
}
// After a merge, a track that came back from the account without its text
// takes it from this device's copy; the ids left are fetched from the account.
export function restoreAway(merged, local) {
  const mine = new Map(local.tracks.map((t) => [t.id, t]))
  const missing = []
  const tracks = merged.tracks.map((t) => {
    if (!t.away) return t
    // A copy that came back with its text (written on the server) keeps it.
    if (t.source) return withAway(t, awayOf(t))
    const l = mine.get(t.id)
    if (l && !l.away && l.reading?.many?.generatedAt === t.reading?.many?.generatedAt) {
      const { away, ...rest } = t // eslint-disable-line no-unused-vars
      return { ...rest, source: l.source, ...(l.pages && { pages: l.pages }) }
    }
    missing.push(t.id)
    return t
  })
  return { data: { ...merged, tracks }, missing }
}
export function withAway(t, away) {
  const { away: _flag, ...rest } = t
  return { ...rest, source: away.source ?? '', ...(away.pages && { pages: away.pages }) }
}

const accessCode = () => { try { return globalThis.localStorage?.getItem('stepwise.access') ?? '' } catch { return '' } }
export async function call(path, method = 'GET', body) {
  try {
    const res = await fetch(path, {
      method,
      credentials: 'same-origin',
      // The owner's access code, when this device holds one, marks the account Pro (server/sync.js).
      headers: { ...(body && { 'content-type': 'application/json' }), ...(accessCode() && { 'x-access-code': accessCode() }) },
      body: body ? JSON.stringify(body) : undefined,
    })
    return { status: res.status, data: await res.json().catch(() => ({ error: 'The server didn’t answer properly. Try again in a moment.' })) }
  } catch {
    return { status: 0, data: { error: 'You seem to be offline. Your progress is saved here and will sync when you’re back.' } }
  }
}
