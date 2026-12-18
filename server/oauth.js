import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { getSession, login, register } from './auth.js'

const ACCESS_TTL = 60 * 60
const REFRESH_TTL = 60 * 60 * 24 * 30
const CODE_TTL = 60 * 5
const CSRF_TTL = 60 * 10
const CLIENT_TTL = 60 * 60 * 24 * 90
const REG_PER_IP_PER_HOUR = 30
const MAX_USER_TOKENS = 40
const SCOPES = ['stepwise:read', 'stepwise:write']
const CSRF_COOKIE = 'sw_oauth_csrf'

const sha256Hex = (s) => createHash('sha256').update(String(s)).digest('hex')
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

function safeEq(a, b) {
  const ba = Buffer.from(String(a ?? ''))
  const bb = Buffer.from(String(b ?? ''))
  return ba.length > 0 && ba.length === bb.length && timingSafeEqual(ba, bb)
}

function normalizeScope(raw) {
  const picked = String(raw ?? '').split(/\s+/).filter((s) => SCOPES.includes(s))
  return (picked.length ? [...new Set(picked)] : SCOPES).join(' ')
}

async function issueTokens(store, { userId, username, clientId, scope, resource }) {
  const accessToken = `sw_at_${randomBytes(32).toString('base64url')}`
  const refreshToken = `sw_rt_${randomBytes(32).toString('base64url')}`
  const accessHash = sha256Hex(accessToken)
  const refreshHash = sha256Hex(refreshToken)
  const payload = { userId, username, clientId, scope, resource }
  const userKey = `oauth:user:${userId}`
  const existing = (await store.get(userKey)) ?? []
  await Promise.all([
    store.set(`oauth:access:${accessHash}`, payload, { ttl: ACCESS_TTL }),
    store.set(`oauth:refresh:${refreshHash}`, payload, { ttl: REFRESH_TTL }),
    store.set(userKey, [`access:${accessHash}`, `refresh:${refreshHash}`, ...existing].slice(0, MAX_USER_TOKENS)),
  ])
  return {
    access_token: accessToken,
    token_type: 'Bearer',
    expires_in: ACCESS_TTL,
    refresh_token: refreshToken,
    scope,
  }
}

export async function revokeUserOAuth(store, userId) {
  const key = `oauth:user:${userId}`
  const entries = (await store.get(key)) ?? []
  await Promise.all(entries.map((entry) => store.del(`oauth:${entry}`)))
  await store.del(key)
}

export async function verifyBearerToken(store, authHeader) {
  const m = String(authHeader ?? '').match(/^Bearer\s+(\S+)$/i)
  if (!m) return null
  const record = await store.get(`oauth:access:${sha256Hex(m[1])}`)
  if (!record || !record.userId || !record.username) return null
  return record
}

export function protectedResourceMetadata(origin) {
  return {
    resource: `${origin}/api/mcp`,
    authorization_servers: [origin],
    scopes_supported: SCOPES,
    bearer_methods_supported: ['header'],
  }
}

export function authorizationServerMetadata(origin) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/oauth/token`,
    registration_endpoint: `${origin}/oauth/register`,
    revocation_endpoint: `${origin}/oauth/revoke`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none', 'client_secret_post'],
    scopes_supported: SCOPES,
  }
}

function authorizeHtml({ clientName, scope, csrf, sessionUser, error = '', mode = 'login', username = '' }) {
  const scopes = scope.split(' ').filter(Boolean)
  const isRegister = mode === 'register'
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Connect to Stepwise</title>
<style>
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:20px;background:#141716;color:#e8ecea;font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif}
.card{width:100%;max-width:420px;background:#1d2220;border:1px solid #2e3633;border-radius:12px;padding:24px}
h1{margin:0 0 6px;font-size:20px;font-weight:600}
p{margin:0 0 14px;color:#aeb9b4}
.app{color:#f0a81c;font-weight:600}
ul{margin:0 0 18px;padding-left:18px;color:#cfd7d3}
li{margin:4px 0}
label{display:block;font-size:13px;color:#aeb9b4;margin:10px 0 4px}
input[type=text],input[type=password]{width:100%;padding:10px 12px;border-radius:8px;border:1px solid #343d39;background:#131715;color:#eef2f0;font:inherit}
.row{display:flex;gap:10px;margin-top:16px}
button{flex:1;padding:10px 14px;border-radius:8px;border:0;font:600 14px/1.2 inherit;cursor:pointer}
.primary{background:#f0a81c;color:#141716}
.ghost{background:transparent;color:#aeb9b4;border:1px solid #343d39}
.err{background:#3b1d1b;border:1px solid #7a322d;color:#ffb4ad;padding:10px 12px;border-radius:8px;margin-bottom:14px;font-size:14px}
.sep{border:0;border-top:1px solid #2e3633;margin:18px 0}
.tabs{display:flex;gap:8px;margin-bottom:12px}
.tabs label{display:flex;align-items:center;gap:6px;margin:0;cursor:pointer;color:#d8dfdc}
.note{font-size:13px;color:#8e9b95;margin-top:14px}
</style></head><body><main class="card">
<h1>Connect <span class="app">${esc(clientName)}</span> to Stepwise</h1>
<p>This grants access to your Stepwise account so the AI agent can:</p>
<ul>
${scopes.includes('stepwise:read') ? '<li>Read your climbs, mastery progress, due reviews, and weak spots</li>' : ''}
${scopes.includes('stepwise:write') ? '<li>Save and merge climbs, exercises, and readings directly into your library</li>' : ''}
</ul>
${error ? `<div class="err" role="alert">${esc(error)}</div>` : ''}
${sessionUser ? `
<form method="POST" action="/oauth/authorize">
  <input type="hidden" name="csrf" value="${esc(csrf)}">
  <input type="hidden" name="auth_mode" value="session">
  <p>Signed in as <strong>${esc(sessionUser.username)}</strong>.</p>
  <div class="row">
    <button class="primary" type="submit" name="decision" value="approve">Authorize ${esc(clientName)}</button>
    <button class="ghost" type="submit" name="decision" value="deny">Cancel</button>
  </div>
</form>
<hr class="sep">
<p class="note">Or sign in with a different Stepwise account:</p>
` : ''}
<form method="POST" action="/oauth/authorize">
  <input type="hidden" name="csrf" value="${esc(csrf)}">
  <div class="tabs">
    <label><input type="radio" name="auth_mode" value="login" ${!isRegister ? 'checked' : ''}> Sign in</label>
    <label><input type="radio" name="auth_mode" value="register" ${isRegister ? 'checked' : ''}> Create account</label>
  </div>
  <label for="u">Username</label>
  <input id="u" type="text" name="username" value="${esc(username)}" autocomplete="username" minlength="3" maxlength="32" required>
  <label for="p">Password</label>
  <input id="p" type="password" name="password" autocomplete="${isRegister ? 'new-password' : 'current-password'}" minlength="8" maxlength="200" required>
  <div class="row">
    <button class="primary" type="submit" name="decision" value="approve">Sign in &amp; authorize</button>
    <button class="ghost" type="submit" name="decision" value="deny" formnovalidate>Cancel</button>
  </div>
</form>
<p class="note">You can revoke access anytime by changing your password in Stepwise Settings.</p>
</main></body></html>`
}

export async function handleOAuth({ action, method, query = {}, body = null, cookie = '', ip = '', origin, secure = true }, store) {
  if (action === 'resource') {
    if (method !== 'GET') return { status: 405, data: { error: 'GET only.' } }
    return { status: 200, data: protectedResourceMetadata(origin) }
  }
  if (action === 'metadata') {
    if (method !== 'GET') return { status: 405, data: { error: 'GET only.' } }
    return { status: 200, data: authorizationServerMetadata(origin) }
  }

  if (action === 'register') {
    if (method !== 'POST') return { status: 405, data: { error: 'invalid_request', error_description: 'POST only.' } }
    if ((await store.incr(`oauth:regrl:${ip || 'unknown'}`, 3600)) > REG_PER_IP_PER_HOUR) {
      return { status: 429, data: { error: 'invalid_request', error_description: 'Too many client registrations. Try again later.' } }
    }
    const uris = Array.isArray(body?.redirect_uris) ? body.redirect_uris.filter((raw) => {
      if (typeof raw !== 'string' || raw.length > 1000) return false
      try {
        const u = new URL(raw)
        if (u.hash) return false
        if (u.protocol === 'https:') return Boolean(u.hostname)
        return u.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)
      } catch { return false }
    }) : []
    if (!uris.length || uris.length !== (body?.redirect_uris?.length ?? 0) || uris.length > 10) {
      return { status: 400, data: { error: 'invalid_redirect_uri', error_description: 'Provide 1-10 valid https:// or loopback redirect_uris.' } }
    }
    const authMethod = body?.token_endpoint_auth_method === 'client_secret_post' ? 'client_secret_post' : 'none'
    const clientName = typeof body?.client_name === 'string' && body.client_name.trim() ? body.client_name.trim().slice(0, 100) : 'MCP Client'
    const clientId = `sw_cli_${randomBytes(16).toString('hex')}`
    const clientSecret = authMethod === 'client_secret_post' ? `sw_sec_${randomBytes(24).toString('base64url')}` : null
    const issuedAt = Math.floor(Date.now() / 1000)
    const record = {
      client_id: clientId,
      ...(clientSecret ? { client_secret_hash: sha256Hex(clientSecret) } : {}),
      client_name: clientName,
      redirect_uris: uris,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: authMethod,
      scope: normalizeScope(body?.scope),
      client_id_issued_at: issuedAt,
    }
    await store.set(`oauth:client:${clientId}`, record, { ttl: CLIENT_TTL })
    return {
      status: 201,
      data: {
        client_id: clientId,
        ...(clientSecret ? { client_secret: clientSecret, client_secret_expires_at: 0 } : {}),
        client_name: clientName,
        redirect_uris: uris,
        grant_types: record.grant_types,
        response_types: record.response_types,
        token_endpoint_auth_method: authMethod,
        scope: record.scope,
        client_id_issued_at: issuedAt,
      },
    }
  }

  if (action === 'authorize') {
    if (method === 'GET') {
      const clientId = String(query.client_id ?? '')
      const redirectUri = String(query.redirect_uri ?? '')
      const responseType = String(query.response_type ?? '')
      const codeChallenge = String(query.code_challenge ?? '')
      const codeChallengeMethod = String(query.code_challenge_method ?? '')
      const state = typeof query.state === 'string' ? query.state.slice(0, 500) : ''
      const resource = typeof query.resource === 'string' ? query.resource.slice(0, 500) : ''

      const client = clientId ? await store.get(`oauth:client:${clientId}`) : null
      if (!client || !client.redirect_uris.includes(redirectUri)) {
        return { status: 400, data: { error: 'invalid_request', error_description: 'Unknown client_id or unregistered redirect_uri.' } }
      }
      const failRedirect = (error, desc) => {
        const u = new URL(redirectUri)
        u.searchParams.set('error', error)
        u.searchParams.set('error_description', desc)
        if (state) u.searchParams.set('state', state)
        return { status: 302, location: u.href }
      }
      if (responseType !== 'code') return failRedirect('unsupported_response_type', 'Only response_type=code is supported.')
      if (codeChallengeMethod !== 'S256' || !/^[A-Za-z0-9_-]{43,128}$/.test(codeChallenge)) {
        return failRedirect('invalid_request', 'PKCE S256 code_challenge is required.')
      }
      const cleanRes = resource.replace(/\/+$/, '')
      if (cleanRes && cleanRes !== origin && cleanRes !== `${origin}/api/mcp`) return failRedirect('invalid_target', 'Unsupported resource indicator.')

      const scope = normalizeScope(query.scope)
      const csrf = randomBytes(24).toString('base64url')
      await store.set(`oauth:csrf:${csrf}`, { clientId, clientName: client.client_name, redirectUri, codeChallenge, state, scope, resource }, { ttl: CSRF_TTL })
      const sessionUser = await getSession(store, cookie)
      return {
        status: 200,
        html: authorizeHtml({ clientName: client.client_name, scope, csrf, sessionUser }),
        cookies: [`${CSRF_COOKIE}=${csrf}; Path=/oauth; HttpOnly; SameSite=Lax; Max-Age=${CSRF_TTL}${secure ? '; Secure' : ''}`],
      }
    }

    if (method !== 'POST') return { status: 405, data: { error: 'GET or POST only.' } }
    const csrf = typeof body?.csrf === 'string' ? body.csrf : ''
    const csrfPart = String(cookie ?? '').split(/;\s*/).find((p) => p.startsWith(`${CSRF_COOKIE}=`))
    const cookieCsrf = csrfPart ? decodeURIComponent(csrfPart.slice(CSRF_COOKIE.length + 1)) : ''
    const pending = csrf && safeEq(csrf, cookieCsrf) ? await store.get(`oauth:csrf:${csrf}`) : null
    if (!pending) {
      return { status: 400, data: { error: 'invalid_request', error_description: 'Authorization request expired or invalid CSRF token. Start the connection again.' } }
    }
    await store.del(`oauth:csrf:${csrf}`)
    const clearCsrf = `${CSRF_COOKIE}=; Path=/oauth; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`

    if (body?.decision === 'deny') {
      const u = new URL(pending.redirectUri)
      u.searchParams.set('error', 'access_denied')
      u.searchParams.set('error_description', 'The user declined authorization.')
      if (pending.state) u.searchParams.set('state', pending.state)
      return { status: 302, location: u.href, cookies: [clearCsrf] }
    }

    const authMode = body?.auth_mode === 'session' ? 'session' : body?.auth_mode === 'register' ? 'register' : 'login'
    let user = null
    let sessionToken = undefined
    let authError = ''

    if (authMode === 'session') {
      const s = await getSession(store, cookie)
      if (s) user = { id: s.userId, username: s.username }
      else authError = 'Your Stepwise session expired. Please sign in below.'
    } else {
      const res = authMode === 'register'
        ? await register(store, { username: body?.username, password: body?.password }, ip)
        : await login(store, { username: body?.username, password: body?.password })
      if (res.status === 200 && res.token) {
        const s = await store.get(`session:${res.token}`)
        user = { id: s.userId, username: s.username }
        sessionToken = res.token
      } else {
        authError = res.data?.error || 'Could not sign in.'
      }
    }

    if (!user) {
      const nextCsrf = randomBytes(24).toString('base64url')
      await store.set(`oauth:csrf:${nextCsrf}`, pending, { ttl: CSRF_TTL })
      const sessionUser = await getSession(store, cookie)
      return {
        status: 400,
        html: authorizeHtml({ clientName: pending.clientName, scope: pending.scope, csrf: nextCsrf, sessionUser, error: authError, mode: authMode, username: typeof body?.username === 'string' ? body.username : '' }),
        cookies: [`${CSRF_COOKIE}=${nextCsrf}; Path=/oauth; HttpOnly; SameSite=Lax; Max-Age=${CSRF_TTL}${secure ? '; Secure' : ''}`],
      }
    }

    const code = `sw_code_${randomBytes(32).toString('base64url')}`
    await store.set(`oauth:code:${sha256Hex(code)}`, {
      userId: user.id,
      username: user.username,
      clientId: pending.clientId,
      redirectUri: pending.redirectUri,
      codeChallenge: pending.codeChallenge,
      scope: pending.scope,
      resource: pending.resource,
    }, { ttl: CODE_TTL })

    const u = new URL(pending.redirectUri)
    u.searchParams.set('code', code)
    if (pending.state) u.searchParams.set('state', pending.state)
    return { status: 302, location: u.href, cookies: [clearCsrf], ...(sessionToken ? { token: sessionToken } : {}) }
  }

  if (action === 'token') {
    if (method !== 'POST') return { status: 405, data: { error: 'invalid_request', error_description: 'POST only.' } }
    const grantType = String(body?.grant_type ?? '')
    const clientId = String(body?.client_id ?? '')
    const client = clientId ? await store.get(`oauth:client:${clientId}`) : null
    if (!client) return { status: 400, data: { error: 'invalid_client', error_description: 'Unknown client_id.' } }
    if (client.token_endpoint_auth_method === 'client_secret_post') {
      if (!body?.client_secret || !safeEq(sha256Hex(body.client_secret), client.client_secret_hash)) {
        return { status: 401, data: { error: 'invalid_client', error_description: 'Invalid client_secret.' } }
      }
    }

    if (grantType === 'authorization_code') {
      const code = String(body?.code ?? '')
      const verifier = String(body?.code_verifier ?? '')
      const redirectUri = String(body?.redirect_uri ?? '')
      const codeKey = `oauth:code:${sha256Hex(code)}`
      const record = code ? await store.get(codeKey) : null
      if (!record) return { status: 400, data: { error: 'invalid_grant', error_description: 'Authorization code is invalid or expired.' } }
      await store.del(codeKey)
      if (record.clientId !== clientId || record.redirectUri !== redirectUri) {
        return { status: 400, data: { error: 'invalid_grant', error_description: 'client_id or redirect_uri mismatch.' } }
      }
      if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) || !safeEq(createHash('sha256').update(verifier).digest('base64url'), record.codeChallenge)) {
        return { status: 400, data: { error: 'invalid_grant', error_description: 'PKCE code_verifier check failed.' } }
      }
      return { status: 200, data: await issueTokens(store, record) }
    }

    if (grantType === 'refresh_token') {
      const refresh = String(body?.refresh_token ?? '')
      const refKey = `oauth:refresh:${sha256Hex(refresh)}`
      const record = refresh ? await store.get(refKey) : null
      if (!record || record.clientId !== clientId) {
        return { status: 400, data: { error: 'invalid_grant', error_description: 'Refresh token is invalid or expired.' } }
      }
      await store.del(refKey)
      return { status: 200, data: await issueTokens(store, record) }
    }

    return { status: 400, data: { error: 'unsupported_grant_type', error_description: 'Only authorization_code and refresh_token are supported.' } }
  }

  if (action === 'revoke') {
    if (method !== 'POST') return { status: 405, data: { error: 'invalid_request', error_description: 'POST only.' } }
    const token = typeof body?.token === 'string' ? body.token : ''
    if (token) {
      const h = sha256Hex(token)
      await Promise.all([store.del(`oauth:access:${h}`), store.del(`oauth:refresh:${h}`)])
    }
    return { status: 200, data: { ok: true } }
  }

  return { status: 404, data: { error: 'not_found' } }
}
