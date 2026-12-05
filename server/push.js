// Browser reminders: each signed-in account can save up to 5 push subscriptions (one per browser).
// Once a day a cron run sends one notification to every account with reviews due.
import { sendNotification } from 'web-push'
import { getSession } from './auth.js'
import { load } from './sync.js'
import { isGoal } from '../src/lib/reading.js'

const USERS = 'push:users'
const subsKey = (userId) => `push:sub:${userId}`
const MAX_SUBS = 5

const validSub = (s) => typeof s?.endpoint === 'string' && s.endpoint.startsWith('https://') && s.endpoint.length < 1000
  && typeof s.keys?.p256dh === 'string' && s.keys.p256dh.length < 200 && typeof s.keys?.auth === 'string' && s.keys.auth.length < 100

async function editUsers(store, fn) {
  for (let i = 0; i < 5; i++) {
    const cur = (await store.get(USERS)) ?? { version: 0, items: [] }
    if (await store.swapIfVersion(USERS, cur.version, { version: cur.version + 1, items: fn(cur.items) })) return
  }
  throw new Error('push user list is busy')
}

export async function handlePush({ method, body, cookie }, store, env = process.env) {
  if (method === 'GET') return { status: 200, data: { key: env.VAPID_PUBLIC_KEY ?? null } }
  const s = await getSession(store, cookie)
  if (!s) return { status: 401, data: { error: 'Sign in to get reminders.' } }
  const subs = (await store.get(subsKey(s.userId))) ?? []
  if (method === 'POST') {
    const sub = body?.subscription
    if (!validSub(sub)) return { status: 400, data: { error: 'That browser can’t take reminders.' } }
    const next = [{ endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } }, ...subs.filter((x) => x.endpoint !== sub.endpoint)].slice(0, MAX_SUBS)
    await store.set(subsKey(s.userId), next)
    if (!subs.length) await editUsers(store, (items) => [...new Set([...items, s.userId])])
    return { status: 200, data: { ok: true } }
  }
  if (method === 'DELETE') {
    const next = subs.filter((x) => x.endpoint !== body?.endpoint)
    await store.set(subsKey(s.userId), next)
    if (!next.length) await editUsers(store, (items) => items.filter((u) => u !== s.userId))
    return { status: 200, data: { ok: true } }
  }
  return { status: 405, data: { error: 'GET, POST or DELETE only.' } }
}

export async function forgetPush(store, userId) {
  await store.del(subsKey(userId))
  await editUsers(store, (items) => items.filter((u) => u !== userId))
}

export const dueReviews = (data, now = Date.now()) =>
  (data.tracks ?? []).filter(isGoal).flatMap((t) => t.concepts ?? []).filter((c) => c.review && c.review.due <= now).length

// The daily cron run. Subscriptions a browser has dropped (404 or 410) are removed.
export async function sendReminders(store, env = process.env, send = sendNotification, now = Date.now()) {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return { sent: 0, skipped: 'no keys' }
  const vapid = { subject: env.VAPID_SUBJECT || 'mailto:stepwise@example.com', publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY }
  const { items = [] } = (await store.get(USERS)) ?? {}
  let sent = 0
  for (const userId of items) {
    const n = dueReviews(await load(store, userId), now)
    if (!n) continue
    const payload = JSON.stringify({ title: 'Stepwise', body: `${n} review${n === 1 ? '' : 's'} due. About five minutes.`, url: '/' })
    const subs = (await store.get(subsKey(userId))) ?? []
    const gone = []
    for (const sub of subs) {
      try { await send(sub, payload, { vapidDetails: vapid, TTL: 12 * 3600 }); sent++ } catch (e) { if (e.statusCode === 404 || e.statusCode === 410) gone.push(sub.endpoint) }
    }
    if (gone.length) await store.set(subsKey(userId), subs.filter((x) => !gone.includes(x.endpoint)))
  }
  return { sent }
}
