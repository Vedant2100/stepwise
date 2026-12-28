import { afterEach, describe, expect, it, vi } from 'vitest'
import { callLLM, modelFor } from './llm.js'

const env = { ANTHROPIC_API_KEY: 'test' }
let n = 0
function stubModel() {
  const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ content: [{ text: `reply ${++n}` }] }) }))
  vi.stubGlobal('fetch', fetch)
  return fetch
}
afterEach(() => vi.unstubAllGlobals())

describe('shared cache in /api/llm', () => {
  it('reuses a cacheable reply for the same prompt and variant', async () => {
    const fetch = stubModel()
    const body = { system: 's', prompt: `exercise ${Math.random()}`, cache: { variant: 0 } }
    const a = await callLLM(body, '', env)
    const b = await callLLM(body, '', env)
    expect(a.data).toMatchObject({ cached: false })
    expect(b.data).toEqual({ text: a.data.text, cached: true })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('keeps variants apart, and fresh requests replace the entry', async () => {
    const fetch = stubModel()
    const prompt = `exercise ${Math.random()}`
    const v0 = await callLLM({ system: 's', prompt, cache: { variant: 0 } }, '', env)
    const v1 = await callLLM({ system: 's', prompt, cache: { variant: 1 } }, '', env)
    expect(v1.data.text).not.toBe(v0.data.text)
    const fresh = await callLLM({ system: 's', prompt, cache: { variant: 0, fresh: true } }, '', env)
    const again = await callLLM({ system: 's', prompt, cache: { variant: 0 } }, '', env)
    expect(again.data).toEqual({ text: fresh.data.text, cached: true })
    expect(fetch).toHaveBeenCalledTimes(3)
  })

  it('never caches requests that are not marked cacheable (gradings, chat)', async () => {
    const fetch = stubModel()
    const body = { system: 's', prompt: `grade ${Math.random()}` }
    await callLLM(body, '', env)
    const b = await callLLM(body, '', env)
    expect(b.data.cached).toBe(false)
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('checks the access code before touching the cache or the model', async () => {
    const fetch = stubModel()
    const r = await callLLM({ system: 's', prompt: 'p', cache: { variant: 0 } }, 'wrong', { ...env, STEPWISE_ACCESS_CODE: 'right' })
    expect(r.status).toBe(401)
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('access code and the shared cache', () => {
  const locked = { ANTHROPIC_API_KEY: 'test', STEPWISE_ACCESS_CODE: 'secret' }
  it('serves stored replies without the code, but needs it to reach the model', async () => {
    const fetch = stubModel()
    const body = { system: 's', prompt: `starter ${Math.random()}`, cache: { variant: 0 } }
    expect((await callLLM(body, '', locked)).status).toBe(401)
    await callLLM(body, 'secret', locked)
    expect((await callLLM(body, '', locked)).data.cached).toBe(true)
    expect((await callLLM({ ...body, cache: { variant: 0, fresh: true } }, '', locked)).status).toBe(401)
    expect((await callLLM({ system: 's', prompt: 'grade it' }, 'nope', locked)).status).toBe(401)
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})

describe('conversation history', () => {
  it('sends recent turns as alternating messages with a cacheable system block', async () => {
    const fetch = stubModel()
    const history = [{ role: 'assistant', content: 'Welcome back.' }, { role: 'user', content: 'hi' }, { role: 'user', content: 'still there?' }, { role: 'assistant', content: 'Yes.' }]
    await callLLM({ system: 'sys', prompt: 'why?', history }, '', env)
    const sent = JSON.parse(fetch.mock.calls[0][1].body)
    expect(sent.system).toEqual([{ type: 'text', text: 'sys', cache_control: { type: 'ephemeral' } }])
    expect(sent.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user'])
    expect(sent.messages[0].content).toBe('hi\n\nstill there?')
  })

  it('rejects bad history and never shares a reply that depends on a conversation', async () => {
    stubModel()
    expect((await callLLM({ system: 's', prompt: 'p', history: [{ role: 'system', content: 'x' }] }, '', env)).status).toBe(400)
    expect((await callLLM({ system: 's', prompt: 'p', history: Array(13).fill({ role: 'user', content: 'x' }) }, '', env)).status).toBe(400)
    expect((await callLLM({ system: 's', prompt: 'p', cache: { variant: 0 }, history: [{ role: 'user', content: 'x' }] }, '', env)).status).toBe(400)
  })
})

it('the model setting picks Sonnet or Haiku, and nothing else', () => {
  expect(modelFor('haiku', {})).toBe('claude-haiku-5-5')
  expect(modelFor('sonnet', {})).toBe('claude-sonnet-5-5')
  expect(modelFor('claude-opus-5-5', {})).toBe('claude-sonnet-5-5')
  expect(modelFor(undefined, { STEPWISE_MODEL: 'x' })).toBe('x')
})

it('a Haiku request reuses the answer Sonnet already cached for it', async () => {
  const store = new Map()
  const fake = { get: async (k) => store.get(k) ?? null, set: async (k, v) => { store.set(k, v) } }
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ content: [{ text: '{"a":1}' }], stop_reason: 'end_turn' }) })))
  const env = { ANTHROPIC_API_KEY: 'k' }
  const body = { system: 's', prompt: 'p', cache: { variant: 0 } }
  await callLLM(body, '', env, fake)
  expect(fetch).toHaveBeenCalledTimes(1)
  const r = await callLLM({ ...body, model: 'haiku' }, '', env, fake)
  expect(r.data).toEqual({ text: '{"a":1}', cached: true })
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('says the model is busy, or unreachable, instead of failing blankly', async () => {
  const env = { ANTHROPIC_API_KEY: 'k' }
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 529, json: async () => ({ error: { type: 'overloaded_error' } }) })))
  expect((await callLLM({ system: 's', prompt: 'p' }, '', env)).status).toBe(503)
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('network') }))
  const r = await callLLM({ system: 's', prompt: 'p' }, '', env)
  expect(r.status).toBe(502)
  expect(r.data.error).toMatch(/reach the AI/)
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 502, json: async () => { throw new SyntaxError('html') } })))
  expect((await callLLM({ system: 's', prompt: 'p' }, '', env)).status).toBe(502)
})

it('never shows the provider’s own error text, and says when a spent allowance comes back', async () => {
  const env = { ANTHROPIC_API_KEY: 'k' }
  const raw = 'You have reached your specified API usage limits. You will regain access on 2027-01-01 at 00:00 UTC.'
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 400, json: async () => ({ error: { type: 'invalid_request_error', message: raw } }) })))
  const r = await callLLM({ system: 's', prompt: 'p' }, '', env)
  expect(r.data).toEqual({ error: 'Stepwise has used up its AI allowance for now.', code: 'out_of_credit', resetAt: '2027-01-01T00:00:00.000Z' })
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 400, json: async () => ({ error: { type: 'invalid_request_error', message: 'messages.0: weird internal detail' } }) })))
  const other = await callLLM({ system: 's', prompt: 'p' }, '', env)
  expect(other.data.error).toBe('The AI didn’t answer. Try again.')
  expect(JSON.stringify(other.data)).not.toMatch(/messages\.0|internal/)
})

it('caps model calls per network', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ content: [{ text: '{}' }] }) })))
  let n = 0
  const r = await callLLM({ system: 's', prompt: 'p' }, '', { ANTHROPIC_API_KEY: 'k' }, undefined, { ip: '1.2.3.4', rate: async () => ++n + 400 })
  expect(r.status).toBe(429)
  expect(fetch).not.toHaveBeenCalled()
})
