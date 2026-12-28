import { mkdtempSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { challengeFor, chatgpt, readStream } from './chatgpt.js'
import { callLLM } from '../api/llm.js'
import { createStore } from './store.js'

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })
const sse = (...events) => new Response(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } })
const tokens = (n, scope = 'openid chatgpt.tokens.use.direct') => ({ access_token: `access-${n}`, refresh_token: `refresh-${n}`, id_token: 'id-token', expires_in: 3600, scope })

function fakeOpenAI(reply) {
  const calls = []
  const http = async (url, init = {}) => {
    const body = init.body instanceof URLSearchParams ? Object.fromEntries(init.body) : init.body ? JSON.parse(init.body) : null
    calls.push({ url, headers: init.headers ?? {}, body })
    return reply(url, body, calls)
  }
  return { http, calls }
}

async function signedIn(reply, at = { t: 1_000_000 }) {
  const path = join(mkdtempSync(join(tmpdir(), 'sw-')), 'chatgpt.json')
  const fake = fakeOpenAI((url, body, calls) => (url.endsWith('/oauth/token') ? json(tokens(calls.length)) : reply(url, body, calls)))
  const g = chatgpt({ path, http: fake.http, now: () => at.t })
  const authorize = new URL(await g.start('http://127.0.0.1:5199/auth/callback'))
  await g.finish({ state: authorize.searchParams.get('state'), code: 'the-code', client_id: 'oaiapp_123' })
  return { g, fake, path, authorize, at }
}

describe('Sign in with ChatGPT (local)', () => {
  it('starts a PKCE sign-in with the open-source flow’s parameters and a loopback callback', async () => {
    const { authorize, fake } = await signedIn(() => json({}))
    const q = authorize.searchParams
    expect(authorize.origin + authorize.pathname).toBe('https://auth.openai.com/api/accounts/authorize')
    expect(q.get('client_id')).toBe('dynamic_agent_client')
    expect(q.get('agent_name_hint')).toBe('Stepwise')
    expect(q.get('ext_agent_host_id')).toMatch(/^urn:uuid:/)
    expect(q.get('redirect_uri')).toBe('http://127.0.0.1:5199/auth/callback')
    expect(q.get('scope')).toBe('openid profile email offline_access resource.invoke chatgpt.tokens.use.direct')
    expect(q.get('resource')).toBe('https://api.openai.com/v1')
    expect(q.get('code_challenge_method')).toBe('S256')
    const exchange = fake.calls.find((c) => c.body?.grant_type === 'authorization_code').body
    expect(challengeFor(exchange.code_verifier)).toBe(q.get('code_challenge'))
    expect(exchange).toMatchObject({ client_id: 'oaiapp_123', code: 'the-code', redirect_uri: 'http://127.0.0.1:5199/auth/callback', resource: 'https://api.openai.com/v1' })
  })

  it('saves tokens in an owner-only file, refuses a stale callback, and reuses the issued client id next time', async () => {
    const { g, path } = await signedIn(() => json({}))
    expect(statSync(path).mode & 0o777).toBe(0o600)
    expect(await g.status()).toMatchObject({ local: true, signedIn: true, canSpend: true })
    await expect(g.finish({ state: 'forged', code: 'x' })).rejects.toThrow('stale')
    const again = new URL(await g.start('http://127.0.0.1:5199/auth/callback')).searchParams
    expect(again.get('client_id')).toBe('oaiapp_123')
    expect(again.get('agent_name_hint')).toBe(null)
    expect(again.get('id_token_hint')).toBe('id-token')
  })

  it('refreshes near expiry once, even when two calls need it at the same time', async () => {
    const { g, fake, at } = await signedIn(() => json({}))
    at.t += 3600_000
    const [a, b] = await Promise.all([g.accessToken(), g.accessToken()])
    const refreshes = fake.calls.filter((c) => c.body?.grant_type === 'refresh_token')
    expect(refreshes).toHaveLength(1)
    expect(refreshes[0].body).toMatchObject({ client_id: 'oaiapp_123', refresh_token: 'refresh-1', resource: 'https://api.openai.com/v1' })
    expect(a).toBe(b)
    expect(a).not.toBe('access-1')
  })

  it('calls the Responses API the way plan-funded requests must, and reads the streamed answer', async () => {
    const { g, fake } = await signedIn(() => sse({ type: 'response.output_text.delta', delta: '{"ok":' }, { type: 'response.output_text.delta', delta: 'true}' }, { type: 'response.completed' }))
    await expect(g.ask({ system: 'S', prompt: 'P', tier: 'strong' })).rejects.toThrow('Choose your ChatGPT models')
    await g.setModels({ quick: 'gpt-mini', strong: 'gpt-big' })
    expect(await g.ask({ system: 'S', prompt: 'P', history: [{ role: 'assistant', content: 'A' }], tier: 'strong' })).toBe('{"ok":true}')
    const req = fake.calls.at(-1)
    expect(req.url).toBe('https://api.openai.com/v1/responses')
    expect(req.headers.authorization).toBe('Bearer access-1')
    expect(req.body).toEqual({ model: 'gpt-big', instructions: 'S', input: [{ role: 'assistant', content: 'A' }, { role: 'user', content: 'P' }], store: false, stream: true })
  })

  it('treats a stream without response.completed, a failed response or a used-up plan as errors', async () => {
    await expect(readStream(sse({ type: 'response.output_text.delta', delta: 'half' }).body)).rejects.toThrow('cut off')
    await expect(readStream(sse({ type: 'response.failed', response: { error: { code: 'subscription_sharing_usage_limit_exceeded' } } }).body)).rejects.toThrow('limit for Stepwise is used up')
    const { g } = await signedIn(() => json({ error: { code: 'subscription_sharing_user_not_eligible' } }, 403))
    await g.setModels({ quick: 'm', strong: 'm' })
    await expect(g.ask({ system: 'S', prompt: 'P', tier: 'quick' })).rejects.toMatchObject({ status: 403 })
  })

  it('signs out by revoking the refresh token, keeping this machine’s registration', async () => {
    const { g, fake } = await signedIn((url) => (url.endsWith('openid-configuration') ? json({ revocation_endpoint: 'https://auth.openai.com/revoke' }) : new Response('', { status: 200 })))
    expect(await g.signOut()).toMatchObject({ signedIn: false, confirmed: true })
    expect(fake.calls.at(-1)).toMatchObject({ url: 'https://auth.openai.com/revoke', body: { token: 'refresh-1', token_type_hint: 'refresh_token', client_id: 'oaiapp_123' } })
    expect(new URL(await g.start('http://127.0.0.1:5199/auth/callback')).searchParams.get('client_id')).toBe('oaiapp_123')
  })

  it('model calls go to ChatGPT when signed in: no access code, tier by task, cached apart from Claude', async () => {
    const asked = []
    const fake = { status: async () => ({ signedIn: true }), ask: async (r) => { asked.push(r); return '{"plan":1}' } }
    const store = createStore({})
    const env = { STEPWISE_ACCESS_CODE: 'secret' }
    const body = { system: 'S', prompt: 'P', model: 'haiku', cache: { variant: 0 } }
    expect((await callLLM(body, '', env, store, { chatgpt: fake })).data).toEqual({ text: '{"plan":1}', cached: false })
    expect((await callLLM(body, '', env, store, { chatgpt: fake })).data.cached).toBe(true)
    expect(asked).toEqual([{ system: 'S', prompt: 'P', history: [], tier: 'quick' }])
    expect((await callLLM({ ...body, model: 'sonnet' }, '', env, store)).status).toBe(401)
  })

  it('an expired ChatGPT sign-in says so, and is never taken for the access-code prompt', async () => {
    const expired = { status: async () => ({ signedIn: true }), ask: async () => { throw Object.assign(new Error('Your ChatGPT sign-in has expired. Sign in again in Settings.'), { status: 401 }) } }
    const r = await callLLM({ system: 'S', prompt: 'P' }, '', { STEPWISE_ACCESS_CODE: 'secret' }, createStore({}), { chatgpt: expired })
    expect(r).toEqual({ status: 403, data: { error: 'Your ChatGPT sign-in has expired. Sign in again in Settings.', code: 'chatgpt_signin' } })
  })
})
