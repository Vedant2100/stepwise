import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { getSession } from './auth.js'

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

function flowCookie(id, value, secure) {
  return `${CSRF_COOKIE}_${id}=${value}; Path=/oauth; HttpOnly; SameSite=Lax; Max-Age=${value ? CSRF_TTL : 0}${secure ? '; Secure' : ''}`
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
      // Each tab gets an independent request and an HttpOnly browser binding.
      const csrf = randomBytes(24).toString('base64url')
      const binding = randomBytes(24).toString('base64url')
      await store.set(`oauth:csrf:${csrf}`, {
        clientId, clientName: client.client_name, redirectUri, codeChallenge, state, scope, resource,
        bindingHash: sha256Hex(binding),
      }, { ttl: CSRF_TTL })
      return { status: 302, location: `/connect#${csrf}`, cookies: [flowCookie(csrf, binding, secure)] }
    }

    if (method !== 'POST') return { status: 405, data: { error: 'GET or POST only.' } }
    const { csrf, decision } = body ?? {}
    const invalid = decision === 'inspect'
      ? { status: 400, data: { error: 'invalid_request' } }
      : { status: 303, location: '/connect#expired' }
    if (typeof csrf !== 'string' || !/^[\w-]{32}$/.test(csrf)) return invalid
    const prefix = `${CSRF_COOKIE}_${csrf}=`
    const binding = cookie.split(/;\s*/).find((part) => part.startsWith(prefix))?.slice(prefix.length)
    const pending = binding && await store.get(`oauth:csrf:${csrf}`)
    if (!pending || !safeEq(pending.bindingHash, sha256Hex(binding))) return invalid

    const session = await getSession(store, cookie)
    // Consent applies only to the session displayed, even if another tab switches accounts.
    const proof = session ? sha256Hex(`${csrf}:${session.token}`) : null
    if (decision === 'inspect') {
      return { status: 200, data: {
        clientName: pending.clientName, host: new URL(pending.redirectUri).host,
        scope: pending.scope, username: session?.username ?? null, proof,
      } }
    }
    if (decision !== 'deny' && (decision !== 'approve' || !proof || !safeEq(proof, body.proof))) return invalid
    if (!await store.set(`oauth:used:${csrf}`, true, { ttl: CSRF_TTL, nx: true })) return invalid
    await store.del(`oauth:csrf:${csrf}`)
    const clearCsrf = flowCookie(csrf, '', secure)

    if (body?.decision === 'deny') {
      const u = new URL(pending.redirectUri)
      u.searchParams.set('error', 'access_denied')
      u.searchParams.set('error_description', 'The user declined authorization.')
      if (pending.state) u.searchParams.set('state', pending.state)
      return { status: 302, location: u.href, cookies: [clearCsrf] }
    }

    const code = `sw_code_${randomBytes(32).toString('base64url')}`
    await store.set(`oauth:code:${sha256Hex(code)}`, {
      userId: session.userId,
      username: session.username,
      clientId: pending.clientId,
      redirectUri: pending.redirectUri,
      codeChallenge: pending.codeChallenge,
      scope: pending.scope,
      resource: pending.resource,
    }, { ttl: CODE_TTL })

    const u = new URL(pending.redirectUri)
    u.searchParams.set('code', code)
    if (pending.state) u.searchParams.set('state', pending.state)
    return { status: 302, location: u.href, cookies: [clearCsrf] }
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
