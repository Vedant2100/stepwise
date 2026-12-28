import { getCache } from '@vercel/functions'
import { clientIp, safely } from '../server/http.js'
import { sharedStore } from '../server/store.js'
import { engines, listen, speak } from '../server/voice.js'

const cache = getCache({ namespace: 'stepwise-voice-v1' })
const limits = sharedStore()
const CALLS_PER_IP_PER_HOUR = 600
// A year in the CDN and a day in the browser: the audio for a text never changes.
export const AUDIO_CACHE = 'public, max-age=86400, s-maxage=31536000, immutable'

async function rawBody(req) {
  if (Buffer.isBuffer(req.body)) return req.body
  const parts = []
  for await (const part of req) parts.push(part)
  return Buffer.concat(parts)
}

// GET ?action=warm  loads both models, so the first question is quick.
// GET ?action=speak&text=…  returns the text read aloud, as WAV. The same text
//   always gives the same audio, so Vercel's CDN and the browser keep it.
// POST ?action=listen  16 kHz 8-bit mu-law speech in, {text} out.
export async function handleVoice({ method, action, ip, body, text }, { engine = engines, store = null, rate = null } = {}) {
  if (method === 'GET' && action === 'warm') {
    await engine.warm()
    return { status: 200, data: { ready: true } }
  }
  const ok = (method === 'GET' && action === 'speak') || (method === 'POST' && action === 'listen')
  if (!ok) return { status: 405, data: { error: 'GET ?action=warm or ?action=speak&text=, or POST ?action=listen.' } }
  if (rate && (await rate(`voicerl:${ip || 'unknown'}`)) > CALLS_PER_IP_PER_HOUR) {
    return { status: 429, data: { error: 'That’s a lot of voice requests from this network in the last hour. Try again later.' } }
  }
  if (action === 'speak') return speak(text, { engine, cache: store })
  return listen(await body(), { engine })
}

export default async function handler(req, res) {
  const action = String(req.query?.action ?? '')
  const out = await safely(() => handleVoice({
    method: req.method,
    action,
    ip: clientIp(req.headers),
    body: () => rawBody(req),
    text: typeof req.query?.text === 'string' ? req.query.text : '',
  }, { store: cache, rate: limits.kind === 'redis' ? (k) => limits.incr(k, 3600) : null }), `voice ${action}`)
  if (out.audio) {
    res.statusCode = 200
    res.setHeader('content-type', 'audio/wav')
    res.setHeader('cache-control', AUDIO_CACHE)
    return res.end(out.audio)
  }
  res.setHeader('cache-control', 'no-store')
  res.status(out.status).json(out.data)
}
