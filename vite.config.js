import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { callLLM } from './api/llm.js'
import { handleIngest } from './api/ingest.js'
import { handleAuth } from './api/auth.js'
import { handleData } from './api/data.js'
import { handleMcpHttp } from './api/mcp.js'
import { handleOAuthHttp } from './api/oauth.js'
import { handleVoice } from './api/voice.js'
import { respond } from './server/http.js'
import { handleShare } from './server/share.js'
import { sharedStore } from './server/store.js'

async function readJSON(req) {
  let raw = ''
  for await (const chunk of req) raw += chunk
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

function devApi(env) {
  return {
    name: 'stepwise-dev-api',
    configureServer(server) {
      server.middlewares.use((req, res, next) => { if (/^\/(privacy|terms|support)$/.test(req.url)) req.url += '.html'; next() })
      server.middlewares.use('/api/mcp', (req, res) => {
        handleMcpHttp(req, res, { store: sharedStore(), allowExec: true })
      })
      for (const path of ['/api/oauth', '/oauth', '/.well-known/oauth-protected-resource', '/.well-known/oauth-authorization-server']) {
        server.middlewares.use(path, (req, res) => {
          req.url = req.originalUrl || `${path}${req.url}`
          handleOAuthHttp(req, res, { store: sharedStore(), secure: false })
        })
      }
      server.middlewares.use('/api/llm', async (req, res) => {
        const { status, data } = await callLLM(await readJSON(req), req.headers['x-access-code'], env)
        respond(res, { status, data })
      })
      server.middlewares.use('/api/voice', async (req, res) => {
        const action = new URL(req.url, 'http://dev').searchParams.get('action') ?? ''
        const body = async () => { const parts = []; for await (const part of req) parts.push(part); return Buffer.concat(parts) }
        const out = await handleVoice({ method: req.method, action, body, json: action === 'speak' ? await readJSON(req) : null }).catch((e) => ({ status: 500, data: { error: e.message } }))
        if (!out.audio) return respond(res, out, false)
        res.writeHead(200, { 'content-type': 'audio/wav', 'cache-control': 'no-store' })
        res.end(out.audio)
      })
      server.middlewares.use('/api/ingest', async (req, res) => {
        respond(res, await handleIngest(await readJSON(req), req.headers['x-access-code'], env, sharedStore()), false)
      })
      const share = (r) => handleShare(r, sharedStore())
      for (const [path, handle] of [['/api/auth', handleAuth], ['/api/data', handleData], ['/api/share', share]]) {
        server.middlewares.use(path, async (req, res) => {
          const body = req.method === 'GET' ? null : await readJSON(req)
          const query = Object.fromEntries(new URL(req.url, 'http://dev').searchParams)
          const origin = `http://${req.headers.host || 'localhost:5173'}`
          respond(res, await handle({ method: req.method, body, query, ip: `dev-${Math.random()}`, cookie: req.headers.cookie ?? '', origin }), false)
        })
      }
    },
  }
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), devApi(loadEnv(mode, process.cwd(), ''))],
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['pyodide'] },
  test: { environment: 'node' },
}))
