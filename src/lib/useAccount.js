import { useCallback, useEffect, useRef, useState } from 'react'
import { awayOf, call, hashOf, heavy, merge, restoreAway, strip, withAway } from './sync.js'

// A started ready-made climb's steps and exercises ship with the app and are reloaded from it, so only the
// learner's own progress is saved to their account. This keeps big climbs (CS336 is megabytes) under the limit.
export const slim = (t) => { if (!t.grand?.id) return t; const { seeded, seededReps, seededRev, ...rest } = t; return rest } // eslint-disable-line no-unused-vars

const PUSH_DELAY = 1500
// Which version of each track's big text the account already has, so it is sent once.
const SENT = 'stepwise.away'
const readSent = () => { try { return JSON.parse(localStorage.getItem(SENT) || '{}') } catch { return {} } }
const writeSent = (m) => { try { localStorage.setItem(SENT, JSON.stringify(m)) } catch { /* only saves a resend */ } }
const RETRY_DELAY = 15_000

export async function authenticate(action, name, password, recoveryEmail = '') {
  const r = await call('/api/auth', 'POST', { action, username: name, password, ...(recoveryEmail ? { email: recoveryEmail } : {}) })
  if (r.status !== 200) throw new Error(r.data.error || 'Sign-in failed.')
  return r.data
}

export async function requestReset(name) {
  const r = await call('/api/auth', 'POST', { action: 'requestReset', username: name })
  if (r.status !== 200) throw new Error(r.data.error || 'Couldn’t send the reset email.')
  return r.data.message
}

export default function useAccount(data, dataRef, setData) {
  const [username, setUsername] = useState(data.sync.username)
  const [email, setEmail] = useState(null)
  const [status, setStatus] = useState(data.sync.username ? 'saving' : 'off')
  const [syncError, setSyncError] = useState('')
  const pushed = useRef(null)
  const refused = useRef(null)
  const busy = useRef(false)

  const apply = useCallback((next) => {
    dataRef.current = next
    setData(next)
  }, [dataRef, setData])

  const content = (d) => JSON.stringify([d.tracks, d.deleted, d.prefs, d.places, d.islands])

  // Sends each track's big text that the account doesn't have yet. False when one couldn't be sent.
  const sendAway = useCallback(async (tracks) => {
    const sent = readSent()
    for (const t of tracks) {
      if (!heavy(t)) continue
      const away = awayOf(t)
      const h = hashOf(away)
      if (sent[t.id] === h) continue
      const r = await call(`/api/data?away=${encodeURIComponent(t.id)}`, 'PUT', { away })
      if (r.status !== 200) return r
      sent[t.id] = h
      writeSent(sent)
    }
    return null
  }, [])

  // Merges the account's copy in; a track that came back without its text takes it from this device, or from the account.
  const mergeIn = useCallback((local, remote) => {
    const { data: merged, missing } = restoreAway(merge(local, remote), local)
    if (missing.length) {
      Promise.all(missing.map(async (id) => {
        const r = await call(`/api/data?away=${encodeURIComponent(id)}`)
        return r.status === 200 && r.data?.away ? [id, r.data.away] : null
      })).then((got) => {
        const found = new Map(got.filter(Boolean))
        if (!found.size) return
        const cur = dataRef.current
        const sent = readSent()
        for (const [id, away] of found) sent[id] = hashOf(away)
        writeSent(sent)
        apply({ ...cur, tracks: cur.tracks.map((t) => (t.away && found.has(t.id) ? withAway(t, found.get(t.id)) : t)) })
      })
    }
    return merged
  }, [apply, dataRef])

  const push = useCallback(async () => {
    if (busy.current) return
    busy.current = true
    setStatus('saving')
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        const local = dataRef.current
        const failed = await sendAway(local.tracks)
        if (failed) {
          if (failed.status === 401) { setUsername(null); setEmail(null); apply({ ...dataRef.current, sync: { version: 0, username: null } }); setStatus('off'); return }
          setSyncError('')
          setStatus('error')
          return
        }
        const r = await call('/api/data', 'PUT', { version: local.sync.version, tracks: local.tracks.map(slim).map(strip), deleted: local.deleted, prefs: local.prefs, places: local.places, islands: local.islands })
        if (r.status === 200) {
          pushed.current = content(local)
          setSyncError('')
          apply({ ...dataRef.current, sync: { ...dataRef.current.sync, version: r.data.version } })
          setStatus(content(dataRef.current) === pushed.current ? 'synced' : 'saving')
          return
        }
        if (r.status === 409) {
          apply({ ...mergeIn(dataRef.current, r.data), sync: { ...dataRef.current.sync, version: r.data.version } })
          continue
        }
        if (r.status === 401) {
          setUsername(null)
          setEmail(null)
          apply({ ...dataRef.current, sync: { version: 0, username: null } })
          setStatus('off')
          return
        }
        // A refusal (too big, malformed) won't pass on retry: say why once, and try again only after the data changes.
        if (r.status >= 400 && r.status < 500) {
          refused.current = content(local)
          setSyncError(r.data?.error ?? 'Your account refused this save.')
          setStatus('refused')
          return
        }
        setSyncError('')
        setStatus('error')
        return
      }
      setSyncError('')
      setStatus('error')
    } catch {
      setStatus('offline')
    } finally {
      busy.current = false
    }
  }, [apply, dataRef, sendAway, mergeIn])

  const pullAndMerge = useCallback(async (name) => {
    const r = await call('/api/data')
    if (r.status !== 200) throw new Error(r.data.error || 'Could not load your saved progress.')
    apply({ ...mergeIn(dataRef.current, r.data), sync: { version: r.data.version, username: name } })
    await push()
  }, [apply, dataRef, push, mergeIn])

  useEffect(() => {
    call('/api/auth').then(async (r) => {
      const name = r.data.username ?? null
      setUsername(name)
      setEmail(r.data.email ?? null)
      if (name) await pullAndMerge(name)
      else {
        if (dataRef.current.sync.username) apply({ ...dataRef.current, sync: { version: 0, username: null } })
        setStatus('off')
      }
    }, () => setStatus(dataRef.current.sync.username ? 'offline' : 'off'))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Pages saved from the browser (Dock's Send to Stepwise) land on the server
  // while this tab sits in the background, so look again when it comes back.
  const looked = useRef(0)
  useEffect(() => {
    if (!username) return
    async function refresh() {
      if (document.visibilityState !== 'visible' || busy.current || Date.now() - looked.current < 10_000) return
      looked.current = Date.now()
      const r = await call('/api/data')
      if (r.status !== 200 || busy.current || r.data.version === dataRef.current.sync.version) return
      const clean = content(dataRef.current) === pushed.current
      const next = { ...mergeIn(dataRef.current, r.data), sync: { ...dataRef.current.sync, version: r.data.version } }
      if (clean) pushed.current = content(next)
      apply(next)
    }
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    return () => { document.removeEventListener('visibilitychange', refresh); window.removeEventListener('focus', refresh) }
  }, [username, apply, dataRef, mergeIn])

  useEffect(() => {
    if (!username) return
    const changed = content(data) !== pushed.current
    if (status === 'refused' && content(data) === refused.current) return
    if (!changed && status !== 'offline' && status !== 'error') return
    const t = setTimeout(push, changed ? PUSH_DELAY : RETRY_DELAY)
    return () => clearTimeout(t)
  }, [data, username, status, push])

  async function signIn(action, name, password, recoveryEmail = '') {
    const { username, email } = await authenticate(action, name, password, recoveryEmail)
    setUsername(username)
    setEmail(email ?? null)
    await pullAndMerge(username)
    return username
  }

  async function signOut() {
    await push()
    if (content(dataRef.current) !== pushed.current) throw new Error('Your latest progress hasn’t reached your account yet, so you’re still signed in. Check your connection and try again.')
    await call('/api/auth', 'POST', { action: 'logout' })
    setUsername(null)
    setEmail(null)
    setStatus('off')
    pushed.current = null
    apply({ tracks: [], deleted: [], prefs: dataRef.current.prefs, sync: { version: 0, username: null } })
  }

  async function changePassword(password, next) {
    const r = await call('/api/auth', 'POST', { action: 'password', password, next })
    if (r.status !== 200) throw new Error(r.data.error)
  }

  async function updateEmail(password, nextEmail) {
    const r = await call('/api/auth', 'POST', { action: 'email', password, email: nextEmail })
    if (r.status !== 200) throw new Error(r.data.error)
    setEmail(r.data.email ?? null)
    return r.data.email ?? null
  }

  async function resetPassword(token, next) {
    const r = await call('/api/auth', 'POST', { action: 'resetPassword', token, next })
    if (r.status !== 200) throw new Error(r.data.error || 'Couldn’t reset the password.')
    setUsername(r.data.username)
    setEmail(r.data.email ?? null)
    await pullAndMerge(r.data.username)
    return r.data.username
  }

  async function deleteAccount(password) {
    const r = await call('/api/auth', 'POST', { action: 'delete', password })
    if (r.status !== 200) throw new Error(r.data.error)
    setUsername(null)
    setEmail(null)
    setStatus('off')
    pushed.current = null
    apply({ tracks: [], deleted: [], prefs: dataRef.current.prefs, sync: { version: 0, username: null } })
  }

  const shown = status === 'synced' && username && content(data) !== pushed.current ? 'saving' : status
  return { username, email, status: shown, syncError, signIn, signOut, changePassword, updateEmail, requestReset, resetPassword, deleteAccount }
}
