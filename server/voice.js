import { createHash } from 'node:crypto'

// The interviewer's voice (Kokoro) and speech recognition (Whisper) run here,
// on the server, so a phone or a strict browser never downloads or runs a
// model. Each loads once per server instance and stays in memory.
export const SPEAK_RATE = 24000
export const LISTEN_RATE = 16000
export const MAX_SPEAK_CHARS = 600
export const MAX_LISTEN_SECONDS = 30
const VOICE = 'af_heart'
const TTL = 60 * 60 * 24 * 30

let kokoro = null
let whisper = null

async function models() {
  const { env } = await import('@huggingface/transformers')
  // The deployed function's own folder is read-only; models are cached in /tmp.
  env.cacheDir = process.env.STEPWISE_MODEL_CACHE || '/tmp/stepwise-models'
  return env
}

export function loadSpeaker() {
  kokoro ??= models()
    .then(() => import('kokoro-js'))
    .then(({ KokoroTTS }) => KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'q8', device: 'cpu' }))
    .catch((e) => { kokoro = null; throw e })
  return kokoro
}

export function loadListener() {
  whisper ??= models()
    .then(() => import('@huggingface/transformers'))
    .then(({ pipeline }) => pipeline('automatic-speech-recognition', 'Xenova/whisper-base.en', { dtype: 'q8', device: 'cpu' }))
    .catch((e) => { whisper = null; throw e })
  return whisper
}

export const engines = {
  async speak(text) {
    const out = await (await loadSpeaker()).generate(text, { voice: VOICE })
    return { samples: out.audio, rate: out.sampling_rate }
  },
  async listen(samples) {
    const out = await (await loadListener())(samples, { chunk_length_s: 30 })
    return (out?.text ?? '').trim()
  },
  warm: () => Promise.all([loadSpeaker(), loadListener()]),
}

// 16-bit mono WAV, which every browser decodes.
export function wav(samples, rate) {
  const out = Buffer.alloc(44 + samples.length * 2)
  out.write('RIFF', 0); out.writeUInt32LE(36 + samples.length * 2, 4); out.write('WAVE', 8)
  out.write('fmt ', 12); out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22)
  out.writeUInt32LE(rate, 24); out.writeUInt32LE(rate * 2, 28); out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34)
  out.write('data', 36); out.writeUInt32LE(samples.length * 2, 40)
  for (let i = 0; i < samples.length; i++) out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i] || 0)) * 32767), 44 + i * 2)
  return out
}

// The browser sends 16 kHz mono speech as 8-bit mu-law (G.711), half the
// bytes of 16-bit samples, which keeps Vercel's transfer use low.
export function mulaw(buffer) {
  const out = new Float32Array(buffer.length)
  for (let i = 0; i < buffer.length; i++) {
    const u = ~buffer[i] & 0xff
    const t = (((u & 0x0f) << 3) + 0x84) << ((u & 0x70) >> 4)
    out[i] = ((u & 0x80) ? 0x84 - t : t - 0x84) / 32768
  }
  return out
}

const keyFor = (text) => createHash('sha256').update(JSON.stringify(['kokoro-q8', VOICE, text])).digest('hex')

export async function speak(text, { engine = engines, cache = null } = {}) {
  if (typeof text !== 'string' || !text.trim()) return { status: 400, data: { error: 'Send the text to read aloud.' } }
  const said = text.trim()
  if (said.length > MAX_SPEAK_CHARS) return { status: 413, data: { error: `Text too long to read aloud (max ${MAX_SPEAK_CHARS} characters).` } }
  const key = keyFor(said)
  const hit = cache ? await cache.get(key).catch(() => null) : null
  if (typeof hit === 'string') return { status: 200, audio: Buffer.from(hit, 'base64'), cached: true }
  const { samples, rate } = await engine.speak(said)
  const audio = wav(samples, rate)
  if (cache) await cache.set(key, audio.toString('base64'), { ttl: TTL, name: 'stepwise interviewer voice' }).catch(() => {})
  return { status: 200, audio, cached: false }
}

export async function listen(buffer, { engine = engines } = {}) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 2) return { status: 400, data: { error: 'Send 16 kHz speech as 8-bit mu-law samples.' } }
  if (buffer.length > MAX_LISTEN_SECONDS * LISTEN_RATE) return { status: 413, data: { error: `Speech too long (max ${MAX_LISTEN_SECONDS} seconds a piece).` } }
  return { status: 200, data: { text: await engine.listen(mulaw(buffer)) } }
}
