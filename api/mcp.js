import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { ALL_ENVS, BASIC_ENVS, SPECIALIZED_ENVS } from '../src/lib/schemas.js'
import { clientIp } from '../server/http.js'
import { MCP_NAME, MCP_TOOLS, MCP_VERSION, createStepwiseMcpServer } from '../server/mcp.js'
import { verifyBearerToken } from '../server/oauth.js'
import { handleShare } from '../server/share.js'
import { sharedStore } from '../server/store.js'

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
  'access-control-allow-headers': 'content-type, accept, authorization, mcp-session-id, mcp-protocol-version',
  'access-control-expose-headers': 'mcp-session-id, www-authenticate',
}

export async function handleMcpHttp(req, res, { store = sharedStore(), allowExec = false, baseUrl = null, parsedBody = undefined, requireAuth = false } = {}) {
  for (const [k, v] of Object.entries(CORS)) res.setHeader(k, v)
  res.setHeader('cache-control', 'no-store')

  if (req.method === 'OPTIONS') {
    res.statusCode = 204
    return res.end()
  }

  const host = req.headers['x-forwarded-host'] || req.headers.host
  const proto = req.headers['x-forwarded-proto'] || (host && /^(127\.0\.0\.1|localhost)(:|$)/.test(host) ? 'http' : 'https')
  const origin = baseUrl || (host ? `${proto}://${host}` : 'https://trystepwise.vercel.app')

  const authHeader = String(req.headers.authorization ?? '')
  const user = authHeader ? await verifyBearerToken(store, authHeader) : null

  if (requireAuth && !user) {
    const resourceMeta = `${origin}/.well-known/oauth-protected-resource/api/mcp`
    const challenge = authHeader
      ? `Bearer error="invalid_token", error_description="Access token is invalid or expired.", resource_metadata="${resourceMeta}"`
      : `Bearer resource_metadata="${resourceMeta}", scope="stepwise:read stepwise:write"`
    res.statusCode = 401
    res.setHeader('www-authenticate', challenge)
    res.setHeader('content-type', 'application/json')
    return res.end(JSON.stringify({
      error: authHeader ? 'invalid_token' : 'unauthorized',
      error_description: 'Sign in with your Stepwise account via OAuth.',
      resource_metadata: resourceMeta,
    }))
  }

  if (req.method === 'GET') {
    const accept = String(req.headers.accept ?? '')
    if (accept.includes('text/event-stream') && !accept.includes('text/html')) {
      res.statusCode = 405
      res.setHeader('content-type', 'application/json')
      return res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed on stateless MCP endpoint; use POST.' }, id: null }))
    }
    res.statusCode = 200
    res.setHeader('content-type', 'application/json')
    return res.end(JSON.stringify({
      name: MCP_NAME,
      version: MCP_VERSION,
      transport: 'streamable-http',
      endpoint: `${origin}/api/mcp`,
      authenticatedAs: user?.username ?? null,
      oauth: `${origin}/.well-known/oauth-protected-resource/api/mcp`,
      basicEnvironments: BASIC_ENVS,
      specializedEnvironments: SPECIALIZED_ENVS,
      allEnvironments: ALL_ENVS,
      runtimeVerification: allowExec,
      tools: MCP_TOOLS,
    }))
  }

  if (req.method === 'DELETE') {
    res.statusCode = 405
    res.setHeader('content-type', 'application/json')
    return res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: 'Stateless MCP endpoint does not use sessions.' }, id: null }))
  }

  if (req.method !== 'POST') {
    res.statusCode = 405
    res.setHeader('content-type', 'application/json')
    return res.end(JSON.stringify({ error: 'POST only.' }))
  }

  const ip = clientIp(req.headers) || '127.0.0.1'
  const server = createStepwiseMcpServer({
    allowExec,
    allowWrite: false,
    baseUrl: origin,
    store,
    user,
    share: (body) => handleShare({ method: 'POST', body, query: {}, ip }, store),
  })
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })

  res.on('close', () => {
    transport.close().catch(() => {})
    server.close().catch(() => {})
  })

  try {
    await server.connect(transport)
    await transport.handleRequest(req, res, parsedBody !== undefined ? parsedBody : req.body)
  } catch (e) {
    console.error('[stepwise] /api/mcp failed:', e)
    if (!res.headersSent) {
      res.statusCode = 500
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal MCP server error.' }, id: null }))
    }
  }
}

export default async function handler(req, res) {
  return handleMcpHttp(req, res, {
    store: sharedStore(),
    allowExec: process.env.STEPWISE_MCP_EXEC === '1',
    requireAuth: process.env.STEPWISE_MCP_ANON !== '1',
  })
}
