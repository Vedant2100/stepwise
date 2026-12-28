import { useSyncExternalStore } from 'react'

let worker = null
let state = { status: 'idle', loaded: 0, total: 0, error: '', blocked: false }
let pending = null
let ctx = null
let turn = 0
let playing = []
let nextId = 0
const waiting = new Map()
const listeners = new Set()
let readyWaiters = []

function set(next) {
  state = { ...state, ...next }
  listeners.forEach((f) => f())
  if (state.status === 'ready' || state.status === 'error') { readyWaiters.forEach((f) => f()); readyWaiters = [] }
}

function fail(message) {
  worker?.terminate()
  worker = null
  set({ status: 'error', error: message || 'The voice model didn’t load.' })
  waiting.forEach((done) => done(null))
  waiting.clear()
}

export function warmVoice() {
  if (worker) return
  if (typeof Worker === 'undefined') return set({ status: 'error', error: 'This browser can’t run the voice model.' })
  set({ status: 'loading', loaded: 0, total: 0, error: '' })
  worker = window.__stepwiseTtsWorker?.() ?? new Worker(new URL('./tts.worker.js', import.meta.url), { type: 'module' })
  worker.onmessage = ({ data }) => {
    if (data.type === 'progress') return set({ loaded: data.loaded, total: data.total })
    if (data.type === 'ready') return set({ status: 'ready' })
    if (data.type === 'error' && data.id === undefined) return fail(data.message)
    const done = waiting.get(data.id)
    if (!done) return
    waiting.delete(data.id)
    done(data)
  }
  worker.onerror = (e) => fail(e?.message)
  worker.postMessage({ type: 'load' })
}

export function retryVoice() {
  worker?.terminate()
  worker = null
  warmVoice()
}

export const voiceState = () => state
export const useVoice = () => useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f) }, () => state, () => state)

const synth = (text) => new Promise((done) => {
  const id = ++nextId
  waiting.set(id, done)
  worker.postMessage({ type: 'speak', id, text })
})

export function stopVoice() {
  turn++
  playing.forEach((s) => s.stop())
  playing = []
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
// last sentence is queued, or to nothing when it was stopped or held back.
export async function speakAloud(text) {
  stopVoice()
  const mine = turn
  warmVoice()
  if (state.status === 'loading') await new Promise((done) => readyWaiters.push(done))
  if (mine !== turn || state.status !== 'ready') return
  const c = audio()
  if (c.resume) await settle(c.resume(), 400)
  if (mine !== turn) return
  if (c.state === 'suspended') {
    pending = text
    return set({ blocked: true })
  }
  if (state.blocked) set({ blocked: false })
  let at = c.currentTime
  const sentences = (text.match(/[^.!?]+[.!?]*/g) ?? [text]).map((t) => t.trim()).filter(Boolean)
  for (const sentence of sentences) {
    const out = await synth(sentence)
    if (mine !== turn) return
    if (out?.type !== 'audio') return fail(out?.message)
    const buffer = c.createBuffer(1, out.samples.length, out.rate)
    buffer.copyToChannel(out.samples, 0)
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
