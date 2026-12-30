import { sharedStore } from '../server/store.js'
import { getSession } from '../server/auth.js'
import { vercel } from '../server/http.js'
import { load, save } from '../server/sync.js'

const store = sharedStore()

// The whole text of a page saved in Library is kept here, one key per item,
// apart from the synced data (which has a size limit), so it outlives any
// trimming, reading or taking in on the device.
export const SOURCE_MAX = 600_000
const SOURCE_ID = /^[\w-]{1,80}$/
export const sourceKey = (userId, id) => `source:${userId}:${id}`

async function handleSource({ method, body, id }, userId, db) {
  if (!SOURCE_ID.test(id)) return { status: 400, data: { error: 'That is not a Library item.' } }
  if (method === 'GET') {
    const kept = await db.get(sourceKey(userId, id))
    return kept?.text ? { status: 200, data: { text: kept.text } } : { status: 404, data: { error: 'No saved text for that item.' } }
  }
  if (method === 'PUT') {
    const text = body?.text
    if (typeof text !== 'string' || !text.trim()) return { status: 400, data: { error: 'Send the text to keep.' } }
    const kept = await db.get(sourceKey(userId, id))
    // A longer copy already kept stays: a shorter one never replaces it.
    if ((kept?.text?.length ?? 0) >= Math.min(text.length, SOURCE_MAX)) return { status: 200, data: { kept: kept.text.length } }
    await db.set(sourceKey(userId, id), { text: text.slice(0, SOURCE_MAX), at: Date.now() })
    return { status: 200, data: { kept: Math.min(text.length, SOURCE_MAX) } }
  }
  return { status: 405, data: { error: 'GET or PUT only.' } }
}

export async function handleData({ method, body, cookie, query = {} }, db = store) {
  const s = await getSession(db, cookie)
  if (!s) return { status: 401, data: { error: 'Sign in to sync your progress.' } }
  if (query.source !== undefined) return handleSource({ method, body, id: String(query.source) }, s.userId, db)
  if (method === 'GET') return { status: 200, data: await load(db, s.userId) }
  if (method === 'PUT') return save(db, s.userId, body)
  return { status: 405, data: { error: 'GET or PUT only.' } }
}

export default vercel((r) => handleData(r))
