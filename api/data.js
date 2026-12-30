import { sharedStore } from '../server/store.js'
import { getSession } from '../server/auth.js'
import { vercel } from '../server/http.js'
import { load, save } from '../server/sync.js'

const store = sharedStore()

// A track's big text (a saved post's or a goal's source, the pages behind it)
// is kept under its own key, outside the synced data and its size limit, so
// saving a link never runs into that limit. The synced copy carries `away`.
export const AWAY_MAX = 2_000_000
const ITEM_ID = /^[\w-]{1,80}$/
export const awayKey = (userId, id) => `away:${userId}:${id}`

async function handleAway({ method, body, id }, userId, db) {
  if (!ITEM_ID.test(id)) return { status: 400, data: { error: 'That is not a saved item.' } }
  if (method === 'GET') {
    const kept = await db.get(awayKey(userId, id))
    return kept ? { status: 200, data: { away: kept.away } } : { status: 404, data: { error: 'Nothing kept for that item.' } }
  }
  if (method === 'PUT') {
    const away = body?.away
    if (!away || typeof away !== 'object' || typeof away.source !== 'string') return { status: 400, data: { error: 'Send the text to keep.' } }
    if (JSON.stringify(away).length > AWAY_MAX) return { status: 413, data: { error: 'That item’s text is too long to keep in your account. It stays on this device.' } }
    await db.set(awayKey(userId, id), { away: { source: away.source, ...(Array.isArray(away.pages) && { pages: away.pages }) }, at: Date.now() })
    return { status: 200, data: { ok: true } }
  }
  return { status: 405, data: { error: 'GET or PUT only.' } }
}

export async function handleData({ method, body, cookie, query = {} }, db = store) {
  const s = await getSession(db, cookie)
  if (!s) return { status: 401, data: { error: 'Sign in to sync your progress.' } }
  if (query.away !== undefined) return handleAway({ method, body, id: String(query.away) }, s.userId, db)
  if (method === 'GET') return { status: 200, data: await load(db, s.userId) }
  if (method === 'PUT') return save(db, s.userId, body)
  return { status: 405, data: { error: 'GET or PUT only.' } }
}

export default vercel((r) => handleData(r))
