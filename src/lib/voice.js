import { useSyncExternalStore } from 'react'

// The interviewer's voice is made on the server (see server/voice.js), so the
// browser only fetches short WAV files and plays them. Nothing downloads or
// runs a model here.
// status stays 'ready' (there is nothing to load here) unless a request fails.
let state = { status: 'ready', error: '', blocked: false, waiting: false }
let pending = null
let ctx = null
let turn = 0
let playing = []
let warmed = null
const clips = new Map()
const listeners = new Set()
const KEEP = 40

function set(next) {
  state = { ...state, ...next }
  state.status = state.error ? 'error' : 'ready'
  listeners.forEach((f) => f())
}

export const voiceState = () => state
export const useVoice = () => useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f) }, () => state, () => state)

// Wakes the server's voice and speech models, so the first question is quick.
export function warmVoice() {
  warmed ??= fetch('/api/voice?action=warm').catch(() => {}).finally(() => setTimeout(() => { warmed = null }, 4 * 60_000))
  return warmed
}

// Clears a failed read and wakes the server again; the caller speaks again.
export function retryVoice() {
  warmed = null
  set({ error: '' })
  warmVoice()
}

export const sentences = (text) => (String(text).match(/[^.!?]+[.!?]*/g) ?? [text]).map((t) => t.trim()).filter(Boolean)

// One request at a time keeps the first sentence first on the server.
let queue = Promise.resolve()
function clip(text) {
  if (clips.has(text)) return clips.get(text)
  const got = queue.then(async () => {
    const res = await fetch('/api/voice?action=speak', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) })
    if (!res.ok) throw new Error((res.status < 500 && (await res.json().catch(() => null))?.error) || 'The question couldn’t be read aloud.')
    return res.arrayBuffer()
  })
  queue = got.catch(() => {})
  clips.set(text, got)
  got.catch(() => clips.delete(text))
  if (clips.size > KEEP) clips.delete(clips.keys().next().value)
  return got
}

// Fetches the audio for questions that come later, so they play at once.
export function prefetchVoice(texts) {
  for (const t of texts) if (typeof t === 'string' && t.trim()) sentences(t).forEach(clip)
}

export function stopVoice() {
  turn++
  playing.forEach((s) => s.stop())
  playing = []
  if (state.waiting) set({ waiting: false })
}

function audio() {
  if (ctx?.state === 'closed') ctx = null
  ctx ??= new AudioContext()
  return ctx
}

// Browsers that block sound that starts on its own (Brave by default) only
// let an AudioContext run after a click or key press on the page. Call this
// from one; it also plays a question that was held back.
export function unlockAudio() {
  if (typeof AudioContext === 'undefined') return
  const c = audio()
  c.resume?.().catch(() => {})
  try {
    const s = c.createBufferSource()
    s.buffer = c.createBuffer(1, 1, 22050)
    s.connect(c.destination)
    s.start(0)
  } catch { /* a silent tick is only a nudge */ }
  if (!state.blocked) return
  const text = pending
  pending = null
  set({ blocked: false })
  if (text) speakAloud(text)
}

const settle = (p, ms) => Promise.race([p.catch(() => {}), new Promise((done) => setTimeout(done, ms))])

// Speaks the text; resolves to the seconds of speech still to play once the
// last sentence is queued, or to nothing when it was stopped, held back or failed.
export async function speakAloud(text) {
  stopVoice()
  const mine = turn
  const parts = sentences(text)
  parts.forEach(clip)
  const c = audio()
  if (c.resume) await settle(c.resume(), 400)
  if (mine !== turn) return
  if (c.state === 'suspended') {
    pending = text
    return set({ blocked: true })
  }
  set({ blocked: false, error: '', waiting: true })
  let at = c.currentTime
  for (const part of parts) {
    let buffer
    try {
      buffer = await c.decodeAudioData((await clip(part)).slice(0))
    } catch (e) {
      if (mine === turn) set({ waiting: false, error: e.message || 'The question couldn’t be read aloud.' })
      return
    }
    if (mine !== turn) return
    if (state.waiting) set({ waiting: false })
    const source = c.createBufferSource()
    source.buffer = buffer
    source.connect(c.destination)
    at = Math.max(at, c.currentTime)
    source.start(at)
    at += buffer.duration
    playing.push(source)
  }
  return Math.max(0, at - c.currentTime)
}
