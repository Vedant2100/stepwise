import { attachment } from '../server/pdf.js'
import { sharedStore } from '../server/store.js'
import { getSession } from '../server/auth.js'
import { vercel } from '../server/http.js'
import { awayKey, load, save } from '../server/sync.js'
import { holdsAccess } from '../server/access.js'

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

// A track's big text (a saved post's or a goal's source, the pages behind it)
// is kept under its own key, outside the synced data and its size limit, so
// saving a link never runs into that limit. The synced copy carries `away`.
export const AWAY_MAX = 2_000_000
const ITEM_ID = /^[\w-]{1,80}$/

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

export async function handleData({ method, body, cookie, query = {}, accessCode = '' }, db = store, env = process.env) {
  const s = await getSession(db, cookie)
  if (!s) return { status: 401, data: { error: 'Sign in to sync your progress.' } }
  if (method === 'GET' && query.capture === 'pdf') return { status: 200, data: { capture: 'pdf' } }
  if (method === 'GET' && query.pdf !== undefined) {
    const pdf = await attachment(db, s.userId, query.pdf)
    return pdf ? { status: 200, pdf } : { status: 404, data: { error: 'PDF unavailable.' } }
  }
  if (query.source !== undefined) return handleSource({ method, body, id: String(query.source) }, s.userId, db)
  if (query.away !== undefined) return handleAway({ method, body, id: String(query.away) }, s.userId, db)
  if (method === 'GET') return { status: 200, data: await load(db, s.userId) }
  // An account saved from a device holding the owner's access code is Pro (see server/sync.js).
  if (method === 'PUT') return save(db, s.userId, body, { pro: holdsAccess(accessCode, env) })
  return { status: 405, data: { error: 'GET or PUT only.' } }
}

export default vercel((r) => handleData(r))
