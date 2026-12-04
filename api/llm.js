// Stored replies are served without the access code (they're the same for everyone and cost nothing),
// which is what lets a visitor start a starter climb straight away. Anything that reaches the model
// still needs the code.
import { createHash } from 'node:crypto'
import { getCache } from '@vercel/functions'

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

// The learner picks Sonnet (default) or Haiku in settings; anything else falls back to the default.
export const modelFor = (pick, env = process.env) => (pick === 'haiku' ? env.STEPWISE_HAIKU_MODEL || 'claude-haiku-5-5' : env.STEPWISE_MODEL || 'claude-sonnet-5-5')

export async function callLLM(body, accessCode, env = process.env, store = cache) {
  const { system, prompt, cache: share, history = [], model: pick, long } = body ?? {}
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
  const key = share ? createHash('sha256').update(JSON.stringify([model, system, prompt, variant, ...(long ? ['long'] : [])])).digest('hex') : null
  if (key && !share.fresh) {
    const hit = await store.get(key).catch(() => null)
    if (typeof hit === 'string') return { status: 200, data: { text: hit, cached: true } }
    // Haiku can use an answer Sonnet already wrote for the same request (ready-made climbs are warmed with Sonnet).
    if (pick === 'haiku') {
      const strong = createHash('sha256').update(JSON.stringify([modelFor('sonnet', env), system, prompt, variant, ...(long ? ['long'] : [])])).digest('hex')
      const better = await store.get(strong).catch(() => null)
      if (typeof better === 'string') return { status: 200, data: { text: better, cached: true } }
    }
  }
  if (env.STEPWISE_ACCESS_CODE && accessCode !== env.STEPWISE_ACCESS_CODE) {
    return { status: 401, data: { error: 'Wrong or missing access code.' } }
  }
  if (!env.ANTHROPIC_API_KEY) {
    return { status: 500, data: { error: 'ANTHROPIC_API_KEY is not set on the server.' } }
  }

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model,
      max_tokens: long ? 12000 : 4096, // reading a long post into ideas, questions and bubbles needs room
      system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
      messages: conversation(history, prompt),
    }),
  })
  const data = await res.json()
  if (!res.ok) return { status: 502, data: { error: data.error?.message || 'Model request failed.' } }
  const text = data.content.map((c) => c.text ?? '').join('')
  // A reply cut off at the token limit is never cached, so the next try gets a fresh one.
  if (key && data.stop_reason !== 'max_tokens') await store.set(key, text, { ttl: TTL, name: 'stepwise plan or exercise' }).catch(() => {})
  return { status: 200, data: { text, cached: false } }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only.' })
  const { status, data } = await callLLM(req.body, req.headers['x-access-code'])
  res.status(status).json(data)
}
