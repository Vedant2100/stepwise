import { validIslands } from './islands.js'
const KEY = 'stepwise.v1'

// Where each idea and saved link sits on World, synced with the account so
// every device draws the same islands, and so the server can place new links
// while Stepwise is closed. An older app kept it on the device alone.
export const MAX_PLACES = 8_000
const OLD_PLACES = 'stepwise.places.v3'
export function validPlaces(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return {}
  const out = {}
  // A saved link's spot names the island it was placed on, so it moves when its island changes.
  for (const [k, v] of Object.entries(p).slice(0, MAX_PLACES)) if (k.length <= 200 && isNum(v?.x) && isNum(v?.z)) out[k] = { x: Math.round(v.x * 100) / 100, z: Math.round(v.z * 100) / 100, ...(typeof v.isle === 'string' && v.isle.length <= 220 && { isle: v.isle }) }
  return out
}
const oldPlaces = () => { try { return validPlaces(JSON.parse(localStorage.getItem(OLD_PLACES) || '{}')) } catch { return {} } }

export function load() {
  const fresh = { tracks: [], deleted: [], prefs: { at: 0 }, places: oldPlaces(), sync: { version: 0, username: null } }
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (!raw) return fresh
    return {
      tracks: parseData(JSON.stringify(raw)).tracks,
      deleted: Array.isArray(raw.deleted) ? raw.deleted.filter((d) => typeof d?.id === 'string' && isNum(d.at)) : [],
      prefs: validPrefs(raw.prefs) ?? { at: 0 },
      places: { ...oldPlaces(), ...validPlaces(raw.places) },
      islands: validIslands(raw.islands),
      sync: { version: Number.isInteger(raw.sync?.version) ? raw.sync.version : 0, username: typeof raw.sync?.username === 'string' ? raw.sync.username : null },
    }
  } catch {
    return fresh
  }
}

export const FONTS = ['literata', 'baskerville', 'garamond', 'sans', 'dyslexic']
export function validPrefs(p) {
  if (!p || typeof p !== 'object') return null
  const out = { at: isNum(p.at) ? p.at : 0 }
  if (['', 'light', 'dark'].includes(p.theme)) out.theme = p.theme
  if (isNum(p.size) && p.size >= 14 && p.size <= 26) out.size = p.size
  if (FONTS.includes(p.font)) out.font = p.font
  return out
}

// Returns false when the device has no room left. The cache of the model that
// places ideas on World can be rebuilt, so it is cleared first to make room.
export const EMBED_CACHE = 'stepwise.embed'
export function save(data) {
  const text = JSON.stringify(data)
  try {
    localStorage.setItem(KEY, text)
    return true
  } catch {
    try {
      localStorage.removeItem(EMBED_CACHE)
      localStorage.setItem(KEY, text)
      return true
    } catch {
      return false
    }
  }
}

const isNum = (x) => typeof x === 'number' && Number.isFinite(x)
export const validTracks = (tracks) =>
  Array.isArray(tracks) && tracks.every((t) =>
    typeof t?.id === 'string' && typeof t.objective === 'string' && typeof t.title === 'string' &&
    typeof t.source === 'string' && Array.isArray(t.log) && Array.isArray(t.concepts) && t.concepts.every((c) =>
      typeof c?.id === 'string' && typeof c.name === 'string' && typeof c.type === 'string' &&
      Array.isArray(c.prereqs) && isNum(c.pL) && c.pL >= 0 && c.pL <= 1 && isNum(c.attempts) &&
      (c.review === null || (isNum(c.review?.due) && isNum(c.review.interval) && isNum(c.review.ease) && isNum(c.review.reps)))) &&
    (t.updatedAt === undefined || isNum(t.updatedAt)))

export function parseData(text) {
  const data = JSON.parse(text)
  if (!validTracks(data?.tracks)) throw new Error('This file is not a Stepwise export.')
  return { tracks: data.tracks }
}

export function download(data) {
  const url = URL.createObjectURL(new Blob([JSON.stringify({ tracks: data.tracks }, null, 2)], { type: 'application/json' }))
  const a = Object.assign(document.createElement('a'), { href: url, download: `stepwise-${new Date().toISOString().slice(0, 10)}.json` })
  a.click()
  URL.revokeObjectURL(url)
}
