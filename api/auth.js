import { sharedStore } from '../server/store.js'
import { changePassword, deleteAccount, getSession, login, logout, register } from '../server/auth.js'
import { forgetPush } from '../server/push.js'
import { vercel } from '../server/http.js'

const store = sharedStore()

export async function handleAuth({ method, body, cookie, ip }, db = store) {
  if (method === 'GET') {
    const s = await getSession(db, cookie)
    return { status: 200, data: { username: s?.username ?? null, storage: db.kind } }
  }
  if (method !== 'POST') return { status: 405, data: { error: 'GET or POST only.' } }
  if (body?.action === 'register') return register(db, body, ip)
  if (body?.action === 'login') return login(db, body)
  if (body?.action === 'logout') return logout(db, cookie)
  if (body?.action === 'password') return changePassword(db, cookie, body)
  if (body?.action === 'delete') {
    const r = await deleteAccount(db, cookie, body)
    if (r.status === 200) await forgetPush(db, r.data.userId)
    return { ...r, data: { ok: r.data.ok } }
  }
  return { status: 400, data: { error: 'Unknown action.' } }
}

export default vercel((r) => handleAuth(r))
