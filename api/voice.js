import { getCache } from '@vercel/functions'
import { clientIp, safely } from '../server/http.js'
import { sharedStore } from '../server/store.js'
import { engines, listen, speak } from '../server/voice.js'

const cache = getCache({ namespace: 'stepwise-voice-v1' })
const limits = sharedStore()
const CALLS_PER_IP_PER_HOUR = 600

async function rawBody(req) {
  if (Buffer.isBuffer(req.body)) return req.body
  const parts = []
  for await (const part of req) parts.push(part)
  return Buffer.concat(parts)
}

// GET ?action=warm  loads both models, so the first question is quick.
// POST ?action=speak {text}  returns the question read aloud, as WAV.
// POST ?action=listen  16 kHz 16-bit speech in, {text} out.
export async function handleVoice({ method, action, ip, body, json }, { engine = engines, store = null, rate = null } = {}) {
  if (method === 'GET' && action === 'warm') {
    await engine.warm()
    return { status: 200, data: { ready: true } }
  }
  if (method !== 'POST' || !['speak', 'listen'].includes(action)) return { status: 405, data: { error: 'GET ?action=warm, or POST ?action=speak or ?action=listen.' } }
  if (rate && (await rate(`voicerl:${ip || 'unknown'}`)) > CALLS_PER_IP_PER_HOUR) {
    return { status: 429, data: { error: 'That’s a lot of voice requests from this network in the last hour. Try again later.' } }
  }
  if (action === 'speak') return speak(json?.text, { engine, cache: store })
  return listen(await body(), { engine })
}

export default async function handler(req, res) {
  const action = String(req.query?.action ?? '')
  const out = await safely(() => handleVoice({
    method: req.method,
    action,
    ip: clientIp(req.headers),
    body: () => rawBody(req),
    json: action === 'speak' ? req.body : null,
  }, { store: cache, rate: limits.kind === 'redis' ? (k) => limits.incr(k, 3600) : null }), `voice ${action}`)
  res.setHeader('cache-control', 'no-store')
  if (out.audio) {
    res.statusCode = 200
    res.setHeader('content-type', 'audio/wav')
    return res.end(out.audio)
  }
  res.status(out.status).json(out.data)
}
