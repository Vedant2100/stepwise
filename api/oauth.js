import { sessionCookie } from '../server/auth.js'
import { clientIp } from '../server/http.js'
import { handleOAuth } from '../server/oauth.js'
import { sharedStore } from '../server/store.js'

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'content-type, accept, authorization',
}

async function readBody(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body
  let raw = typeof req.body === 'string' ? req.body : Buffer.isBuffer(req.body) ? req.body.toString('utf8') : ''
  if (!raw) {
    for await (const chunk of req) {
      raw += chunk
      if (raw.length > 100_000) return null
    }
  }
  const type = String(req.headers['content-type'] ?? '').toLowerCase()
  if (type.includes('application/x-www-form-urlencoded')) return Object.fromEntries(new URLSearchParams(raw))
  try { return JSON.parse(raw) } catch { return Object.fromEntries(new URLSearchParams(raw)) }
}

export async function handleOAuthHttp(req, res, { store = sharedStore(), baseUrl = null, secure = true } = {}) {
  for (const [k, v] of Object.entries(CORS)) res.setHeader(k, v)
  res.setHeader('cache-control', 'no-store')

  if (req.method === 'OPTIONS') {
    res.statusCode = 204
    return res.end()
  }

  const host = req.headers['x-forwarded-host'] || req.headers.host
  const proto = req.headers['x-forwarded-proto'] || (host && /^(127\.0\.0\.1|localhost)(:|$)/.test(host) ? 'http' : 'https')
  const origin = baseUrl || (host ? `${proto}://${host}` : 'https://trystepwise.vercel.app')
  const url = new URL(req.url, origin)
  const query = { ...Object.fromEntries(url.searchParams), ...(req.query ?? {}) }

  let action = query.action
  if (!action) {
    if (url.pathname.startsWith('/.well-known/oauth-protected-resource')) action = 'resource'
    else if (url.pathname === '/.well-known/oauth-authorization-server') action = 'metadata'
    else if (url.pathname.startsWith('/oauth/')) action = url.pathname.slice('/oauth/'.length).replace(/\/+$/, '')
  }

  let body = req.method === 'POST' ? await readBody(req) : null
  const basic = String(req.headers.authorization ?? '').match(/^Basic\s+(\S+)$/i)
  if (basic && body && !body.client_id) {
    const decoded = Buffer.from(basic[1], 'base64').toString('utf8')
    const sep = decoded.indexOf(':')
    if (sep > 0) body = { ...body, client_id: decodeURIComponent(decoded.slice(0, sep)), client_secret: decodeURIComponent(decoded.slice(sep + 1)) }
  }

  try {
    const result = await handleOAuth({
      action,
      method: req.method,
      query,
      body,
      cookie: req.headers.cookie ?? '',
      ip: clientIp(req.headers) || '127.0.0.1',
      origin,
      secure,
    }, store)

    const cookies = [...(result.cookies ?? [])]
    if (result.token !== undefined) cookies.push(sessionCookie(result.token, secure))
    if (cookies.length) res.setHeader('set-cookie', cookies)

    if (result.location) {
      res.statusCode = result.status
      res.setHeader('location', result.location)
      return res.end()
    }
    if (result.html) {
      res.statusCode = result.status
      res.setHeader('content-type', 'text/html; charset=utf-8')
      res.setHeader('x-frame-options', 'DENY')
      res.setHeader('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'")
      return res.end(result.html)
    }
    res.statusCode = result.status
    res.setHeader('content-type', 'application/json')
    return res.end(JSON.stringify(result.data))
  } catch (e) {
    console.error('[stepwise] /api/oauth failed:', e)
    res.statusCode = 500
    res.setHeader('content-type', 'application/json')
    return res.end(JSON.stringify({ error: 'server_error', error_description: 'Something went wrong on our side.' }))
  }
}

export default async function handler(req, res) {
  return handleOAuthHttp(req, res, { store: sharedStore(), secure: true })
}
