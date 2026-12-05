import { Capacitor } from '@capacitor/core'

export const canRemind = Capacitor.isNativePlatform()
export const REMINDER_KEY = 'stepwise.reminder'

export async function setReminder(time) {
  const { LocalNotifications } = await import('@capacitor/local-notifications')
  await LocalNotifications.cancel({ notifications: [{ id: 1 }] })
  if (!time) return true
  if ((await LocalNotifications.requestPermissions()).display !== 'granted') return false
  const [hour, minute] = time.split(':').map(Number)
  await LocalNotifications.schedule({
    notifications: [{ id: 1, title: 'Stepwise', body: 'Today’s climb is ready. About five minutes.', schedule: { on: { hour, minute }, allowWhileIdle: true } }],
  })
  return true
}

// In a browser: a push subscription saved to your account; the server sends one note a day when reviews are due.
export const canWebRemind = !canRemind && typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
const b64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0))
const call = (method, body) => fetch('/api/push', { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) }).then(async (r) => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || 'Couldn’t change reminders. Try again.'); return d })

export async function webReminderOn() {
  const reg = await navigator.serviceWorker.getRegistration('/sw.js')
  return Boolean(await reg?.pushManager.getSubscription())
}

export async function setWebReminder(on) {
  if (!on) {
    const sub = await (await navigator.serviceWorker.getRegistration('/sw.js'))?.pushManager.getSubscription()
    if (sub) { await call('DELETE', { endpoint: sub.endpoint }); await sub.unsubscribe() }
    return true
  }
  if ((await Notification.requestPermission()) !== 'granted') return false
  const { key } = await call('GET')
  if (!key) throw new Error('Reminders aren’t set up on this server yet.')
  const reg = await navigator.serviceWorker.register('/sw.js')
  await navigator.serviceWorker.ready
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(key) })
  await call('POST', { subscription: sub.toJSON() })
  return true
}
