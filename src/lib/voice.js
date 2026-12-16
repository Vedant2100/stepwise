let worker = null
let ready = false
let failed = false
let ctx = null
let turn = 0
let playing = []
let nextId = 0
const waiting = new Map()

function neural() {
  if (worker || failed || typeof Worker === 'undefined') return worker
  worker = new Worker(new URL('./tts.worker.js', import.meta.url), { type: 'module' })
  worker.onmessage = ({ data }) => {
    if (data.type === 'ready') ready = true
    const done = waiting.get(data.id)
    if (!done) return
    waiting.delete(data.id)
    done(data.type === 'audio' ? data : null)
  }
  worker.onerror = () => { failed = true; ready = false; waiting.forEach((done) => done(null)); waiting.clear() }
  worker.postMessage({ type: 'load' })
  return worker
}

const synth = (text) => new Promise((done) => {
  const id = ++nextId
  waiting.set(id, done)
  worker.postMessage({ type: 'speak', id, text })
})

function systemVoice(text) {
  if (!window.speechSynthesis) return
  const english = speechSynthesis.getVoices().filter((v) => /^en(-|_|$)/i.test(v.lang))
  const voice = english.find((v) => /natural|neural|premium|enhanced/i.test(v.name)) ?? english.find((v) => /google|samantha|ava|zoe|allison/i.test(v.name)) ?? english.find((v) => v.default)
  speechSynthesis.speak(Object.assign(new SpeechSynthesisUtterance(text), { rate: 1.02, ...(voice && { voice }) }))
}

export function warmVoice() {
  neural()
}

export function stopVoice() {
  turn++
  window.speechSynthesis?.cancel()
  playing.forEach((s) => s.stop())
  playing = []
}

export async function speakAloud(text) {
  stopVoice()
  const mine = turn
  if (!ready || !neural()) return systemVoice(text)
  ctx ??= new AudioContext()
  await ctx.resume().catch(() => {})
  let at = ctx.currentTime
  const sentences = (text.match(/[^.!?]+[.!?]*/g) ?? [text]).map((t) => t.trim()).filter(Boolean)
  for (const [k, sentence] of sentences.entries()) {
    const out = await synth(sentence)
    if (mine !== turn) return
    if (!out) return systemVoice(sentences.slice(k).join(' '))
    const buffer = ctx.createBuffer(1, out.samples.length, out.rate)
    buffer.copyToChannel(out.samples, 0)
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.connect(ctx.destination)
    at = Math.max(at, ctx.currentTime)
    source.start(at)
    at += buffer.duration
    playing.push(source)
  }
}
