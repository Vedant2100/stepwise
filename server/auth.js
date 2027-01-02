import { pdfKey } from './pdf.js'
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { revokeUserOAuth } from './oauth.js'

const scrypt = promisify(scryptCb)
const SESSION_TTL = 60 * 60 * 24 * 30
const RESET_TTL = 60 * 30
const FAIL_LIMIT = 5
const FAIL_WINDOW = 60 * 15
const SIGNUPS_PER_IP_PER_HOUR = 10
const RESET_PER_IP = 5
const RESET_PER_USER = 3
const RESET_TRY_PER_IP = 10
export const COOKIE = 'sw_session'

const USERNAME = /^[a-z0-9_-]{3,32}$/
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

export async function hashPassword(password) {
  const salt = randomBytes(16)
  const hash = await scrypt(password, salt, 64)
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`
}

export async function verifyPassword(password, stored) {
  const [, salt, hex] = stored.split('$')
  const want = Buffer.from(hex, 'hex')
  const got = await scrypt(password, Buffer.from(salt, 'hex'), want.length)
  return timingSafeEqual(got, want)
}

const DUMMY_HASH = `scrypt$${'0'.repeat(32)}$${'0'.repeat(128)}`
const err = (status, error) => ({ status, data: { error } })
const tokenHash = (token) => createHash('sha256').update(token).digest('hex')

function checkCredentials(body) {
  const username = typeof body?.username === 'string' ? body.username.trim().toLowerCase() : ''
  const password = typeof body?.password === 'string' ? body.password : ''
  if (!USERNAME.test(username)) return { error: err(400, 'Usernames are 3–32 characters: lowercase letters, numbers, - and _.') }
  if (password.length < 8 || password.length > 200) return { error: err(400, 'Passwords need at least 8 characters.') }
  return { username, password }
}

function parseEmail(raw) {
  if (raw == null || raw === '') return { email: '' }
  if (typeof raw !== 'string') return { error: err(400, 'Enter a valid email address.') }
  const email = raw.trim().toLowerCase()
  if (!email) return { email: '' }
  if (email.length > 254 || !EMAIL.test(email)) return { error: err(400, 'Enter a valid email address.') }
  return { email }
}

export const sessionCookie = (token, secure = true) =>
  `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${token ? SESSION_TTL : 0}${secure ? '; Secure' : ''}`

const MAX_SESSIONS = 20
async function startSession(store, user) {
  const token = randomBytes(32).toString('hex')
  await store.set(`session:${token}`, { userId: user.id, username: user.username }, { ttl: SESSION_TTL })
  const mine = (await store.get(`sessions:${user.id}`)) ?? []
  await store.set(`sessions:${user.id}`, [token, ...mine].slice(0, MAX_SESSIONS))
  return { status: 200, data: { username: user.username, email: user.email ?? null }, token }
}

async function endSessions(store, userId, keep = null) {
  const mine = (await store.get(`sessions:${userId}`)) ?? []
  await Promise.all(mine.filter((t) => t !== keep).map((t) => store.del(`session:${t}`)))
  await store.set(`sessions:${userId}`, keep ? [keep] : [])
}

async function clearReset(store, userId) {
  const prev = await store.get(`resetfor:${userId}`)
  await Promise.all([prev && store.del(`reset:${prev}`), store.del(`resetfor:${userId}`)])
}

async function confirm(store, cookieHeader, password) {
  const s = await getSession(store, cookieHeader)
  if (!s) return { error: err(401, 'Sign in first.') }
  const user = await store.get(`user:${s.username}`)
  if (typeof password !== 'string' || !user || !(await verifyPassword(password, user.hash))) return { error: err(403, 'That password isn’t right.') }
  return { s, user }
}

export async function changePassword(store, cookieHeader, body) {
  const next = typeof body?.next === 'string' ? body.next : ''
  if (next.length < 8 || next.length > 200) return err(400, 'Passwords need at least 8 characters.')
  const c = await confirm(store, cookieHeader, body?.password)
  if (c.error) return c.error
  await store.set(`user:${c.user.username}`, { ...c.user, hash: await hashPassword(next) })
  await Promise.all([endSessions(store, c.user.id, c.s.token), clearReset(store, c.user.id), revokeUserOAuth(store, c.user.id)])
  return { status: 200, data: { ok: true } }
}

export async function setEmail(store, cookieHeader, body) {
  const parsed = parseEmail(body?.email)
  if (parsed.error) return parsed.error
  const c = await confirm(store, cookieHeader, body?.password)
  if (c.error) return c.error
  const updated = { ...c.user }
  if (parsed.email) updated.email = parsed.email
  else delete updated.email
  await store.set(`user:${c.user.username}`, updated)
  return { status: 200, data: { ok: true, email: parsed.email || null } }
}

export async function deleteAccount(store, cookieHeader, body) {
  const c = await confirm(store, cookieHeader, body?.password)
  if (c.error) return c.error
  await Promise.all([endSessions(store, c.user.id), clearReset(store, c.user.id), revokeUserOAuth(store, c.user.id)])
  // Each saved item's text is kept under its own key, so those go too.
  const data = await store.get(`data:${c.user.id}`)
  await Promise.all((data?.tracks ?? []).filter(t => t.reading?.pdf).map(t => store.del(pdfKey(c.user.id, t.reading.pdf))))
  const ids = [...(data?.tracks ?? []).map((t) => t.id), ...(data?.deleted ?? []).map((d) => d.id)]
  await Promise.all(ids.flatMap((id) => [store.del(`away:${c.user.id}:${id}`), store.del(`source:${c.user.id}:${id}`)]))
  await Promise.all([`user:${c.user.username}`, `data:${c.user.id}`, `sessions:${c.user.id}`].map((k) => store.del(k)))
  return { status: 200, data: { ok: true, userId: c.user.id }, token: '' }
}

export async function getSession(store, cookieHeader) {
  const part = (cookieHeader ?? '').split(/;\s*/).find((p) => p.startsWith(`${COOKIE}=`))
  const token = part ? decodeURIComponent(part.slice(COOKIE.length + 1)) : null
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return null
  const s = await store.get(`session:${token}`)
  return s ? { ...s, token } : null
}

export async function register(store, body, ip = '') {
  const c = checkCredentials(body)
  if (c.error) return c.error
  const parsed = parseEmail(body?.email)
  if (parsed.error) return parsed.error
  if ((await store.incr(`signup:${ip || 'unknown'}`, 3600)) > SIGNUPS_PER_IP_PER_HOUR) return err(429, 'Too many new accounts from this network. Try again later.')
  const user = { id: randomBytes(12).toString('hex'), username: c.username, hash: await hashPassword(c.password), ...(parsed.email ? { email: parsed.email } : {}), createdAt: Date.now() }
  if (!(await store.set(`user:${c.username}`, user, { nx: true }))) return err(409, 'That username is taken.')
  return startSession(store, user)
}

export async function login(store, body) {
  const c = checkCredentials(body)
  if (c.error) return err(401, 'Wrong username or password.')
  const failKey = `fail:${c.username}`
  if (((await store.get(failKey)) ?? 0) >= FAIL_LIMIT) return err(429, 'Too many failed attempts. Try again in 15 minutes.')
  const user = await store.get(`user:${c.username}`)
  if (!(await verifyPassword(c.password, user?.hash ?? DUMMY_HASH)) || !user) {
    await store.incr(failKey, FAIL_WINDOW)
    return err(401, 'Wrong username or password.')
  }
  await store.del(failKey)
  return startSession(store, user)
}

export async function requestReset(store, body, { ip = '', origin = '', env = process.env, sendEmail = null } = {}) {
  if (!sendEmail && !env.RESEND_API_KEY) return err(503, 'Password reset by email isn’t set up on this server.')
  if ((await store.incr(`resetrl:ip:${ip || 'unknown'}`, FAIL_WINDOW)) > RESET_PER_IP) return err(429, 'Too many reset requests. Try again in 15 minutes.')
  const generic = { status: 200, data: { ok: true, message: 'If that account has a recovery email, a reset link is on its way.' } }
  const username = typeof body?.username === 'string' ? body.username.trim().toLowerCase() : ''
  if (!USERNAME.test(username)) return generic
  if ((await store.incr(`resetrl:user:${username}`, FAIL_WINDOW)) > RESET_PER_USER) return generic
  const user = await store.get(`user:${username}`)
  if (!user?.email) return generic

  await clearReset(store, user.id)
  const token = randomBytes(32).toString('base64url')
  const hash = tokenHash(token)
  await Promise.all([
    store.set(`reset:${hash}`, { userId: user.id, username: user.username }, { ttl: RESET_TTL }),
    store.set(`resetfor:${user.id}`, hash, { ttl: RESET_TTL }),
  ])

  const base = (env.STEPWISE_ORIGIN || origin || 'https://trystepwise.vercel.app').replace(/\/+$/, '')
  const link = `${base}/reset?token=${encodeURIComponent(token)}`
  const mail = {
    from: env.RESEND_FROM || 'Stepwise <onboarding@resend.dev>',
    to: [user.email],
    subject: 'Reset your Stepwise password',
    text: `Reset your Stepwise password for ${user.username}:\n\n${link}\n\nThis link expires in 30 minutes. If you didn’t request this, you can ignore this email.`,
    html: `<p>Reset your Stepwise password for <strong>${user.username}</strong>:</p><p><a href="${link}">Reset password</a></p><p>This link expires in 30 minutes. If you didn’t request this, you can ignore this email.</p>`,
  }

  try {
    if (sendEmail) {
      await sendEmail(mail, { link, token })
    } else {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
        body: JSON.stringify(mail),
        signal: AbortSignal.timeout(10_000),
      })
      if (!res.ok) throw new Error(`Resend HTTP ${res.status}`)
    }
  } catch {
    await clearReset(store, user.id)
    return err(502, 'Couldn’t send the reset email right now. Try again in a moment.')
  }
  return generic
}

export async function resetPassword(store, body, ip = '') {
  if ((await store.incr(`resettry:${ip || 'unknown'}`, FAIL_WINDOW)) > RESET_TRY_PER_IP) return err(429, 'Too many attempts. Try again in 15 minutes.')
  const next = typeof body?.next === 'string' ? body.next : ''
  if (next.length < 8 || next.length > 200) return err(400, 'Passwords need at least 8 characters.')
  const token = typeof body?.token === 'string' ? body.token.trim() : ''
  const invalid = err(400, 'That reset link is invalid or has expired. Request a new one.')
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(token)) return invalid
  const hash = tokenHash(token)
  const record = await store.get(`reset:${hash}`)
  if (!record) return invalid
  await Promise.all([store.del(`reset:${hash}`), store.del(`resetfor:${record.userId}`)])
  const user = await store.get(`user:${record.username}`)
  if (!user || user.id !== record.userId) return invalid
  await store.set(`user:${user.username}`, { ...user, hash: await hashPassword(next) })
  await Promise.all([store.del(`fail:${user.username}`), endSessions(store, user.id), revokeUserOAuth(store, user.id)])
  return startSession(store, user)
}

export async function logout(store, cookieHeader) {
  const s = await getSession(store, cookieHeader)
  if (s) await store.del(`session:${s.token}`)
  return { status: 200, data: { ok: true }, token: '' }
}
