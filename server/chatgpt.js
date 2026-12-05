// Sign in with ChatGPT, for Stepwise running on the learner's own machine (bin/stepwise.mjs).
// OpenAI's open-source flow: PKCE sign-in with a 127.0.0.1 callback, tokens kept in an owner-only file
// on this machine, and model calls billed to the learner's ChatGPT plan through the Responses API.
// Docs: https://developers.openai.com/siwc/token-sharing-open-source/sign-in
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

const AUTH = 'https://auth.openai.com'
const API = 'https://api.openai.com/v1'
const SCOPE = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct'
const SPEND = 'chatgpt.tokens.use.direct'
export const PROFILE = join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'stepwise', 'chatgpt.json')

const b64url = (buf) => buf.toString('base64url')
export const challengeFor = (verifier) => b64url(createHash('sha256').update(verifier).digest())
const fail = (status, error) => Object.assign(new Error(error), { status })

// The profile keeps this machine's host id and the issued client id across sign-outs; tokens come and go.
export function chatgpt({ path = PROFILE, http = fetch, now = Date.now } = {}) {
  let pending = null
  let refreshing = null

  async function load() {
    try { return JSON.parse(await readFile(path, 'utf8')) } catch { return {} }
  }
  async function save(p) {
    await mkdir(dirname(path), { recursive: true, mode: 0o700 })
    const tmp = `${path}.${process.pid}.tmp`
    await writeFile(tmp, JSON.stringify(p, null, 2), { mode: 0o600 })
    await rename(tmp, path)
  }
  async function token(body) {
    const res = await http(`${AUTH}/api/accounts/oauth/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw fail(res.status === 400 ? 401 : 502, data.error === 'invalid_grant' ? 'Your ChatGPT sign-in has expired. Sign in again.' : 'ChatGPT sign-in failed. Try again.')
    return data
  }
  const withTokens = (p, t) => ({ ...p, accessToken: t.access_token, refreshToken: t.refresh_token ?? p.refreshToken, idToken: t.id_token ?? p.idToken, scope: t.scope ?? p.scope, expiresAt: now() + (t.expires_in ?? 3600) * 1000, savedAt: new Date(now()).toISOString() })

  async function start(redirectUri) {
    const p = await load()
    if (!p.hostId) await save({ ...p, hostId: `urn:uuid:${randomUUID()}` })
    const { hostId, clientId, idToken } = await load()
    const verifier = b64url(randomBytes(48))
    pending = { state: b64url(randomBytes(24)), verifier, redirectUri }
    const q = new URLSearchParams({
      client_id: clientId || 'dynamic_agent_client',
      ...(!clientId && { agent_name_hint: 'Stepwise' }),
      ext_agent_host_id: hostId,
      ...(idToken && { id_token_hint: idToken }),
      response_type: 'code',
      redirect_uri: redirectUri,
      scope: SCOPE,
      resource: API,
      state: pending.state,
      nonce: b64url(randomBytes(24)),
      code_challenge_method: 'S256',
      code_challenge: challengeFor(verifier),
    })
    return `${AUTH}/api/accounts/authorize?${q}`
  }

  // The callback carries the code and, on first registration, the client id OpenAI issued for this app.
  async function finish(query) {
    const flow = pending
    pending = null
    if (!flow || !query.state || query.state !== flow.state) throw fail(400, 'That sign-in link is stale. Start again from Settings.')
    if (query.error) throw fail(400, query.error === 'access_denied' ? 'Sign-in was cancelled.' : 'ChatGPT sign-in failed. Try again.')
    const p = await load()
    const clientId = query.client_id || p.clientId
    if (!clientId || !query.code) throw fail(400, 'ChatGPT sign-in failed. Try again.')
    const t = await token({ grant_type: 'authorization_code', client_id: clientId, code: query.code, code_verifier: flow.verifier, redirect_uri: flow.redirectUri, resource: API })
    await save(withTokens({ ...p, clientId }, t))
    return status()
  }

  // Refreshes near expiry, one refresh at a time, since each one rotates the refresh token.
  async function accessToken() {
    const p = await load()
    if (!p.refreshToken) throw fail(401, 'Sign in with ChatGPT in Settings first.')
    if (p.expiresAt - now() > 5 * 60_000) return p.accessToken
    refreshing ??= token({ grant_type: 'refresh_token', client_id: p.clientId, refresh_token: p.refreshToken, resource: API })
      .then((t) => save(withTokens(p, t))).finally(() => { refreshing = null })
    await refreshing
    return (await load()).accessToken
  }

  async function status() {
    const p = await load()
    const signedIn = Boolean(p.refreshToken)
    return { local: true, signedIn, canSpend: signedIn && (p.scope ?? '').split(' ').includes(SPEND), models: p.models ?? null }
  }

  async function signOut() {
    const p = await load()
    let confirmed = true
    if (p.refreshToken) {
      try {
        const { revocation_endpoint: url } = await (await http(`${AUTH}/.well-known/openid-configuration`)).json()
        confirmed = (await http(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: p.refreshToken, token_type_hint: 'refresh_token', client_id: p.clientId }) })).ok
      } catch { confirmed = false }
    }
    await save({ hostId: p.hostId, clientId: p.clientId, models: p.models })
    return { ...(await status()), confirmed }
  }

  async function listModels() {
    const res = await http(`${API}/models`, { headers: { authorization: `Bearer ${await accessToken()}` } })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw fail(502, 'Couldn’t load your ChatGPT models.')
    return (data.models ?? []).filter((m) => m.visibility === 'list').map((m) => ({ slug: m.slug, name: m.display_name ?? m.slug }))
  }

  // Which model answers quick calls and which answers calls that need judgment (Stepwise's two tiers).
  async function setModels(models) {
    const ok = (s) => typeof s === 'string' && /^[\w.:-]{1,80}$/.test(s)
    if (!ok(models?.quick) || !ok(models?.strong)) throw fail(400, 'Pick a model for each kind of task.')
    await save({ ...(await load()), models: { quick: models.quick, strong: models.strong } })
    return status()
  }

  // Plan-funded requests must stream, must not be stored, take the system prompt as instructions,
  // and omit max_output_tokens and temperature. Text arrives as deltas; only response.completed is success.
  async function ask({ system, prompt, history = [], tier }) {
    const p = await load()
    const model = p.models?.[tier]
    if (!model) throw fail(400, 'Choose your ChatGPT models in Settings first.')
    let res
    try {
      res = await http(`${API}/responses`, {
        method: 'POST',
        headers: { authorization: `Bearer ${await accessToken()}`, 'content-type': 'application/json' },
        body: JSON.stringify({ model, instructions: system, input: [...history, { role: 'user', content: prompt }], store: false, stream: true }),
      })
    } catch (e) {
      if (e.status) throw e
      throw fail(502, 'Couldn’t reach ChatGPT. Check your connection and try again.')
    }
    if (!res.ok) throw planError(res.status, await res.json().catch(() => ({})))
    return readStream(res.body)
  }

  return { start, finish, status, signOut, listModels, setModels, ask, accessToken }
}

function planError(status, data) {
  const code = data?.error?.code ?? data?.code
  if (code === 'subscription_sharing_usage_limit_exceeded' || status === 429) return fail(429, 'Your ChatGPT plan’s limit for Stepwise is used up for now. Check its usage in ChatGPT settings.')
  if (code === 'subscription_sharing_user_not_eligible' || status === 403) return fail(403, 'This ChatGPT account can’t share its plan with apps. Plus or Pro is needed.')
  if (status === 401) return fail(401, 'Your ChatGPT sign-in has expired. Sign in again in Settings.')
  return fail(502, data?.error?.message || 'ChatGPT couldn’t answer. Try again.')
}

// Server-sent events: collect output_text deltas until response.completed.
export async function readStream(body) {
  const decoder = new TextDecoder()
  let buf = ''
  let text = ''
  for await (const chunk of body) {
    buf += decoder.decode(chunk, { stream: true })
    let i
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const event = buf.slice(0, i)
      buf = buf.slice(i + 2)
      const line = event.split('\n').find((l) => l.startsWith('data:'))
      if (!line || line === 'data: [DONE]') continue
      const e = JSON.parse(line.slice(5))
      if (e.type === 'response.output_text.delta') text += e.delta
      else if (e.type === 'response.completed') return text
      else if (e.type === 'response.failed' || e.type === 'error') throw planError(0, { error: e.response?.error ?? e.error ?? e })
      else if (e.type === 'response.incomplete') throw fail(502, 'ChatGPT stopped before finishing. Try again.')
    }
  }
  throw fail(502, 'ChatGPT’s answer was cut off. Try again.')
}
