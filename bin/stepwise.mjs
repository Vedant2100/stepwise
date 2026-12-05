#!/usr/bin/env node
// Runs Stepwise on this machine: `npx stepwise` (or `npm run local`). Serves the built app and the API on
// 127.0.0.1 only, so you can sign in with ChatGPT and use your own plan (server/chatgpt.js).
// Options: --port 5199, --no-open. An ANTHROPIC_API_KEY in .env still works when you're not signed in.
import { spawnSync, spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { homedir } from 'node:os'
import { dirname, extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const DIST = join(ROOT, 'dist')
const args = process.argv.slice(2)
const flag = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null }

// .env next to the app, for an optional Anthropic key; values already in the environment win.
if (existsSync(join(ROOT, '.env'))) {
  for (const line of readFileSync(join(ROOT, '.env'), 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/)
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2')
  }
}

// Accounts, Climbs and cached answers persist in one owner-only file next to the ChatGPT sign-in.
process.env.STEPWISE_STORE_FILE ||= join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'stepwise', 'data.json')

if (!existsSync(join(DIST, 'index.html'))) {
  console.log('Building Stepwise once…')
  if (spawnSync('npx', ['vite', 'build'], { cwd: ROOT, stdio: 'inherit' }).status !== 0) process.exit(1)
}

const { callLLM } = await import('../api/llm.js')
const { handleIngest } = await import('../api/ingest.js')
const { handleAuth } = await import('../api/auth.js')
const { handleData } = await import('../api/data.js')
const { handleShare } = await import('../server/share.js')
const { respond, safely } = await import('../server/http.js')
const { sharedStore } = await import('../server/store.js')
const { chatgpt } = await import('../server/chatgpt.js')

const store = sharedStore()
// The site's shared cache, asked by key only; offline or a miss just means the model answers instead.
const sharedReply = (key) => fetch(`${SITE}/api/llm?key=${key}`, { signal: AbortSignal.timeout(4000) })
  .then((r) => (r.ok ? r.json() : null)).then((d) => d?.text ?? null, () => null)
const gpt = chatgpt()
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.mp4': 'video/mp4', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json', '.py': 'text/plain', '.zip': 'application/zip' }
const MAX_BODY = 20_000_000
const SITE = 'https://trystepwise.vercel.app'

async function readJSON(req) {
  let raw = ''
  for await (const chunk of req) {
    raw += chunk
    if (raw.length > MAX_BODY) return null
  }
  try { return JSON.parse(raw) } catch { return null }
}

async function serveFile(res, path) {
  const file = normalize(join(DIST, path))
  if (!file.startsWith(DIST)) return false
  try {
    const body = await readFile(file)
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'x-content-type-options': 'nosniff' })
    res.end(body)
    return true
  } catch { return false }
}

async function chatgptRoute(method, body, query, origin) {
  if (method === 'GET') return { status: 200, data: query.models ? { models: await gpt.listModels() } : await gpt.status() }
  if (body?.action === 'start') return { status: 200, data: { url: await gpt.start(`${origin}/auth/callback`) } }
  if (body?.action === 'signout') return { status: 200, data: await gpt.signOut() }
  if (body?.action === 'models') return { status: 200, data: await gpt.setModels(body.models) }
  return { status: 400, data: { error: 'Unknown action.' } }
}

function start(port) {
  const origin = `http://127.0.0.1:${port}`
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, origin)
    // Only this machine's own pages may use the API: no other site (or a DNS-rebound name) can reach your sign-in.
    const local = req.headers.host === `127.0.0.1:${port}` && (!req.headers.origin || req.headers.origin === origin)
    if ((url.pathname.startsWith('/api/') || url.pathname === '/auth/callback') && !local) return respond(res, { status: 403, data: { error: 'Not allowed.' } }, false)
    const query = Object.fromEntries(url.searchParams)
    const cookie = req.headers.cookie ?? ''
    const answer = (handle) => safely(handle, url.pathname).then((r) => respond(res, r, false))
    if (url.pathname === '/auth/callback') {
      try { await gpt.finish(query); res.writeHead(302, { location: '/settings' }) } catch (e) { res.writeHead(302, { location: `/settings?chatgpt_error=${encodeURIComponent(e.message)}` }) }
      return res.end()
    }
    if (url.pathname === '/api/chatgpt') {
      const body = req.method === 'GET' ? null : await readJSON(req)
      return answer(() => chatgptRoute(req.method, body, query, origin).catch((e) => ({ status: e.status ?? 500, data: { error: e.message } })))
    }
    if (url.pathname === '/api/llm') return answer(async () => callLLM(await readJSON(req), req.headers['x-access-code'], process.env, store, { chatgpt: gpt, upstream: sharedReply }))
    if (url.pathname === '/api/ingest') return answer(async () => handleIngest(await readJSON(req), req.headers['x-access-code'], process.env, store))
    const route = { '/api/auth': handleAuth, '/api/data': handleData, '/api/share': (r) => handleShare(r, store) }[url.pathname]
    if (route) return answer(async () => route({ method: req.method, body: req.method === 'GET' ? null : await readJSON(req), query, ip: '127.0.0.1', cookie }))
    if (url.pathname.startsWith('/api/')) return respond(res, { status: 404, data: { error: 'Not available when running locally.' } }, false)
    if (url.pathname === '/demo.mp4' && !existsSync(join(DIST, 'demo.mp4'))) { res.writeHead(302, { location: `${SITE}/demo.mp4` }); return res.end() } // kept out of the package; streamed from the site
    if (url.pathname !== '/' && await serveFile(res, url.pathname)) return
    await serveFile(res, '/index.html') // every page address is the app; it routes itself
  })
  server.on('error', (e) => {
    if (e.code === 'EADDRINUSE' && !flag('--port')) return start(port + 1)
    console.error(e.message)
    process.exit(1)
  })
  server.listen(port, '127.0.0.1', () => {
    console.log(`Stepwise is running at ${origin}\nSign in with ChatGPT under Settings to use your own plan. Ctrl+C stops it.`)
    if (!args.includes('--no-open')) {
      const open = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open'
      spawn(open, [origin], { stdio: 'ignore', detached: true }).on('error', () => {}).unref()
    }
  })
}

start(Number(flag('--port')) || 5199)
