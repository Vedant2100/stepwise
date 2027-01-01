import { attachment } from '../server/pdf.js'
import { getSession } from '../server/auth.js'
import { createHash, timingSafeEqual } from 'node:crypto'
import { getCache } from '@vercel/functions'
import { clientIp, safely } from '../server/http.js'
import { sharedStore } from '../server/store.js'
import { modelFailure } from '../server/model-error.js'

const MAX_CHARS = 60_000
const TTL = 60 * 60 * 24 * 30
const cache = getCache({ namespace: 'stepwise-llm-v1' })

function conversation(history, prompt) {
  const out = []
  for (const m of [...history, { role: 'user', content: prompt }]) {
    if (!out.length && m.role === 'assistant') continue
    if (out.at(-1)?.role === m.role) out.at(-1).content += `\n\n${m.content}`
    else out.push({ role: m.role, content: m.content })
  }
  return out
}

export const modelFor = (pick, env = process.env) => (pick === 'haiku' ? env.STEPWISE_HAIKU_MODEL || 'claude-haiku-5-5' : env.STEPWISE_MODEL || 'claude-sonnet-5-5')

const keyFor = (...parts) => createHash('sha256').update(JSON.stringify(parts)).digest('hex')
const KEY = /^[0-9a-f]{64}$/

export async function callLLM(body, accessCode, env = process.env, store = cache, { ip = '', rate = null, chatgpt = null, upstream = null, cookie = '', account = null, db = sharedStore() } = {}) {
  const share = body?.pdf !== undefined ? null : body?.cache
  const { system, prompt, history = [], model: pick, long } = body ?? {}
  if (typeof system !== 'string' || typeof prompt !== 'string' || !prompt.trim()) {
    return { status: 400, data: { error: 'system and prompt must be strings.' } }
  }
  if (!Array.isArray(history) || history.length > 12 || !history.every((m) => ['user', 'assistant'].includes(m?.role) && typeof m.content === 'string' && m.content.trim())) {
    return { status: 400, data: { error: 'history must be up to 12 {role, content} messages.' } }
  }
  if (share && history.length) return { status: 400, data: { error: 'Shared replies cannot depend on a conversation.' } }
  if (system.length + prompt.length + history.reduce((n, m) => n + m.content.length, 0) > MAX_CHARS) {
    return { status: 413, data: { error: `Request too long (max ${MAX_CHARS} characters).` } }
  }
  const model = modelFor(pick, env)
  const variant = Number.isInteger(share?.variant) ? Math.min(Math.max(share.variant, 0), 9) : 0
  const extra = long ? ['long'] : []
  const key = share ? keyFor(model, system, prompt, variant, ...extra) : null
  const strong = share ? keyFor(modelFor('sonnet', env), system, prompt, variant, ...extra) : null
  if (key && !share.fresh) {
    const hit = await store.get(key).catch(() => null)
    if (typeof hit === 'string') return { status: 200, data: { text: hit, cached: true } }
    if (pick === 'haiku') {
      const better = await store.get(strong).catch(() => null)
      if (typeof better === 'string') return { status: 200, data: { text: better, cached: true } }
    }
    const shared = upstream ? await upstream(strong) : null
    if (typeof shared === 'string') {
      await store.set(key, shared, { ttl: TTL }).catch(() => {})
      return { status: 200, data: { text: shared, cached: true } }
    }
  }
  if (chatgpt && (await chatgpt.status()).signedIn) {
    if (body.pdf !== undefined) return { status: 400, data: { error: 'PDF reading requires hosted Stepwise.' } }
    const tier = pick === 'haiku' ? 'quick' : 'strong'
    const own = share ? keyFor('chatgpt', tier, system, prompt, variant, ...extra) : null
    const hit = own && !share.fresh ? await store.get(own).catch(() => null) : null
    if (typeof hit === 'string') return { status: 200, data: { text: hit, cached: true } }
    try {
      const text = await chatgpt.ask({ system, prompt, history, tier })
      if (own) await store.set(own, text, { ttl: TTL, name: 'stepwise chatgpt reply' }).catch(() => {})
      return { status: 200, data: { text, cached: false } }
    } catch (e) {
      // A ChatGPT sign-in problem is not the access-code prompt, so it never goes back as a 401.
      return { status: e.status === 401 ? 403 : e.status ?? 502, data: { error: e.message, code: e.status === 401 ? 'chatgpt_signin' : undefined } }
    }
  }
  if (env.STEPWISE_ACCESS_CODE && !(typeof accessCode === 'string' && accessCode.length === env.STEPWISE_ACCESS_CODE.length && timingSafeEqual(Buffer.from(accessCode), Buffer.from(env.STEPWISE_ACCESS_CODE)))) {
    return { status: 401, data: { error: 'Wrong or missing access code.' } }
  }
  if (!env.ANTHROPIC_API_KEY) {
    return { status: 500, data: { error: 'This Stepwise isn’t connected to an AI yet, so it can’t build exercises.' } }
  }

  if (rate && (await rate(`llmrl:${ip || 'unknown'}`)) > CALLS_PER_IP_PER_HOUR) {
    return { status: 429, data: { error: 'That’s a lot of requests from this network in the last hour. Try again later.' } }
  }
  const messages = conversation(history, prompt)
  if (body.pdf !== undefined) {
    const user = account ?? (await getSession(db, cookie))?.userId
    const pdf = await attachment(db, user, body.pdf)
    if (!pdf) return { status: 404, data: { error: 'PDF unavailable. Sign in to the account that saved it.' } }
    const last = messages.at(-1)
    last.content = [
      { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: pdf } },
      { type: 'text', text: last.content },
    ]
  }
  let res
  try {
    res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model,
      max_tokens: long ? 12000 : 4096,
      system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
      messages,
    }),
    })
  } catch {
    return { status: 502, data: { error: 'Couldn’t reach the AI. Check your connection and try again.' } }
  }
  const data = await res.json().catch(() => null)
  if (!res.ok || !Array.isArray(data?.content)) {
    const { status, ...failure } = modelFailure(res.status, data)
    return { status, data: failure }
  }
  const text = data.content.map((c) => c.text ?? '').join('')
  if (key && data.stop_reason !== 'max_tokens') await store.set(key, text, { ttl: TTL, name: 'stepwise plan or exercise' }).catch(() => {})
  return { status: 200, data: { text, cached: false } }
}

const CALLS_PER_IP_PER_HOUR = 400
const limits = sharedStore()

export async function cachedByKey(key, store = cache) {
  if (!KEY.test(key ?? '')) return { status: 400, data: { error: 'Bad key.' } }
  const text = await store.get(key).catch(() => null)
  return typeof text === 'string' ? { status: 200, data: { text } } : { status: 404, data: { error: 'Not cached.' } }
}

export default async function handler(req, res) {
  if (req.method === 'GET') {
    const { status, data } = await safely(() => cachedByKey(req.query?.key), 'cache lookup')
    res.setHeader('cache-control', 'no-store')
    return res.status(status).json(data)
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'GET or POST only.' })
  const { status, data } = await safely(() => callLLM(req.body, req.headers['x-access-code'], process.env, cache, { cookie: req.headers.cookie ?? '', ip: clientIp(req.headers), rate: limits.kind === 'redis' ? (k) => limits.incr(k, 3600) : null }), 'model call')
  res.setHeader('cache-control', 'no-store')
  res.status(status).json(data)
}
