import { validPrefs } from './storage.js'

export function merge(a, b) {
  const deleted = new Map()
  for (const d of [...(a.deleted ?? []), ...(b.deleted ?? [])]) deleted.set(d.id, Math.max(deleted.get(d.id) ?? 0, d.at))
  const tracks = new Map()
  for (const t of [...a.tracks, ...b.tracks]) {
    const have = tracks.get(t.id)
    if (!have || (t.updatedAt ?? 0) > (have.updatedAt ?? 0)) tracks.set(t.id, t)
  }
  const kept = [...tracks.values()].filter((t) => !(deleted.has(t.id) && deleted.get(t.id) >= (t.updatedAt ?? 0)))
  kept.sort((x, y) => (y.createdAt ?? 0) - (x.createdAt ?? 0))
  const pa = validPrefs(a.prefs) ?? { at: 0 }
  const pb = validPrefs(b.prefs) ?? { at: 0 }
  return { tracks: kept, deleted: [...deleted].map(([id, at]) => ({ id, at })).slice(-500), prefs: pb.at > pa.at ? pb : pa }
}

export async function call(path, method = 'GET', body) {
  try {
    const res = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    })
    return { status: res.status, data: await res.json().catch(() => ({ error: 'The server didn’t answer properly. Try again in a moment.' })) }
  } catch {
    return { status: 0, data: { error: 'You seem to be offline. Your progress is saved here and will sync when you’re back.' } }
  }
}
