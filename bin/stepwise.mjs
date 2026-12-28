#!/usr/bin/env node
import { spawnSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { homedir } from 'node:os'
import { dirname, extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const DIST = join(ROOT, 'dist')
const args = process.argv.slice(2)
const flag = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null }

if (existsSync(join(ROOT, '.env'))) {
  for (const line of readFileSync(join(ROOT, '.env'), 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/)
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2')
  }
}

process.env.STEPWISE_STORE_FILE ||= join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'stepwise', 'data.json')

// `stepwise prep role.json` (or `-` for stdin): open a role package from
// another app in the local app. See docs/handoff.md.
let openPath = ''
if (args[0] === 'prep') {
  const { encodeHandoff, normalizeHandoff } = await import('../src/lib/handoff.js')
  let raw
  if (!args[1] || args[1].startsWith('--')) { console.error('Usage: stepwise prep <role.json>   (use - to read the package from stdin)'); process.exit(1) }
  try { raw = JSON.parse(readFileSync(args[1] === '-' ? 0 : args[1], 'utf8')) } catch (e) { console.error(`Couldn't read the role package: ${e.message}`); process.exit(1) }
  const got = normalizeHandoff(raw)
  if (!got.ok) { console.error(got.error); process.exit(1) }
  openPath = `/${encodeHandoff(got.handoff)}`
}

if (!existsSync(join(DIST, 'index.html'))) {
  console.log('Building Stepwise once…')
  if (spawnSync('npx', ['vite', 'build'], { cwd: ROOT, stdio: 'inherit' }).status !== 0) process.exit(1)
}

const { callLLM } = await import('../api/llm.js')
const { handleIngest } = await import('../api/ingest.js')
const { handleAuth } = await import('../api/auth.js')
const { handleData } = await import('../api/data.js')
const { handleMcpHttp } = await import('../api/mcp.js')
const { handleOAuthHttp } = await import('../api/oauth.js')
const { handleShare } = await import('../server/share.js')
const { respond, safely } = await import('../server/http.js')
const { sharedStore } = await import('../server/store.js')
const { chatgpt } = await import('../server/chatgpt.js')
const { finishColabSignIn, runOnColab } = await import('../server/colab.js')
const { handlePush, sendReminders } = await import('../server/push.js')
const { generateVAPIDKeys } = await import('web-push')
const HARNESS = readFileSync(join(ROOT, 'src/lib/harness.py'), 'utf8')

const store = sharedStore()
const VAPID_FILE = join(dirname(process.env.STEPWISE_STORE_FILE), 'vapid.json')
if (!existsSync(VAPID_FILE)) {
  mkdirSync(dirname(VAPID_FILE), { recursive: true })
  writeFileSync(VAPID_FILE, JSON.stringify(generateVAPIDKeys()), { mode: 0o600 })
}
const vapid = JSON.parse(readFileSync(VAPID_FILE, 'utf8'))
const PUSH_ENV = { VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey, VAPID_SUBJECT: 'mailto:stepwise@localhost' }
let remindedOn = ''
setInterval(() => {
  const now = new Date()
  if (now.getHours() < 9 || remindedOn === now.toDateString()) return
  remindedOn = now.toDateString()
  sendReminders(store, PUSH_ENV).catch(() => {})
}, 15 * 60_000).unref()
const gpt = chatgpt()
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.mp4': 'video/mp4', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json', '.py': 'text/plain', '.zip': 'application/zip' }
const MAX_BODY = 20_000_000
const SITE = process.env.STEPWISE_SITE || 'https://trystepwise.vercel.app'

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

function start(port) {
  const origin = `http://127.0.0.1:${port}`
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, origin)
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
      return answer(async () => {
        try {
          if (req.method === 'GET') return { status: 200, data: query.models ? { models: await gpt.listModels() } : await gpt.status() }
          if (body?.action === 'start') return { status: 200, data: { url: await gpt.start(`${origin}/auth/callback`) } }
          if (body?.action === 'signout') return { status: 200, data: await gpt.signOut() }
          if (body?.action === 'models') return { status: 200, data: await gpt.setModels(body.models) }
          return { status: 400, data: { error: 'Unknown action.' } }
        } catch (e) {
          return { status: e.status ?? 500, data: { error: e.message } }
        }
      })
    }
    if (url.pathname === '/api/llm') return answer(async () => callLLM(await readJSON(req), req.headers['x-access-code'], process.env, store, { chatgpt: gpt, upstream: (key) => fetch(`${SITE}/api/llm?key=${key}`, { signal: AbortSignal.timeout(4000) }).then((r) => (r.ok ? r.json() : null)).then((d) => d?.text ?? null, () => null) }))
    if (url.pathname === '/api/pytorch/signin') return answer(async () => finishColabSignIn(await readJSON(req)))
    if (url.pathname === '/api/pytorch') {
      return answer(async () => {
        const body = await readJSON(req)
        const hosted = await fetch(`${SITE}/api/pytorch`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(290_000) })
          .then(async (r) => ({ status: r.status, data: await r.json() }), () => null)
        return hosted && hosted.status < 500 ? hosted : runOnColab(body, HARNESS)
      })
    }
    if (url.pathname === '/api/voice') {
      // The voice models run on the hosted site, so the local app installs none.
      const parts = []
      for await (const part of req) parts.push(part)
      const hosted = await fetch(`${SITE}/api/voice${url.search}`, { method: req.method, headers: { 'content-type': req.headers['content-type'] || 'application/json' }, body: req.method === 'GET' ? undefined : Buffer.concat(parts), signal: AbortSignal.timeout(60_000) }).catch(() => null)
      if (!hosted) return respond(res, { status: 502, data: { error: 'The voice service didn’t answer. Check your connection and try again.' } }, false)
      res.writeHead(hosted.status, { 'content-type': hosted.headers.get('content-type') || 'application/json', 'cache-control': 'no-store' })
      return res.end(Buffer.from(await hosted.arrayBuffer()))
    }
    if (url.pathname === '/api/mcp') return handleMcpHttp(req, res, { store, allowExec: true, baseUrl: origin })
    if (url.pathname === '/api/oauth' || url.pathname.startsWith('/oauth/') || url.pathname.startsWith('/.well-known/oauth-')) {
      return handleOAuthHttp(req, res, { store, baseUrl: origin, secure: false })
    }
    if (url.pathname === '/api/ingest') return answer(async () => handleIngest(await readJSON(req), req.headers['x-access-code'], process.env, store))
    const route = { '/api/auth': handleAuth, '/api/data': handleData, '/api/share': (r) => handleShare(r, store), '/api/push': (r) => handlePush(r, store, PUSH_ENV) }[url.pathname]
    if (route) return answer(async () => route({ method: req.method, body: req.method === 'GET' ? null : await readJSON(req), query, ip: '127.0.0.1', cookie, origin }))
    if (url.pathname.startsWith('/api/')) return respond(res, { status: 404, data: { error: 'Not available when running locally.' } }, false)
    if (url.pathname === '/demo.mp4' && !existsSync(join(DIST, 'demo.mp4'))) { res.writeHead(302, { location: `${SITE}/demo.mp4` }); return res.end() }
    if (url.pathname !== '/' && (await serveFile(res, url.pathname) || (/^\/(privacy|terms|support)$/.test(url.pathname) && await serveFile(res, `${url.pathname}.html`)))) return
    await serveFile(res, '/index.html')
  })
  server.on('error', (e) => {
    if (e.code === 'EADDRINUSE' && !flag('--port')) return start(port + 1)
    console.error(e.message)
    process.exit(1)
  })
  server.listen(port, '127.0.0.1', () => {
    console.log(`Stepwise is running at ${origin}\nSign in with ChatGPT under Settings to use your own plan. Ctrl+C stops it.`)
    if (openPath) console.log(`Opening the role package. If no window opens, go to ${origin}${openPath}`)
    if (!args.includes('--no-open')) {
      const open = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open'
      spawn(open, [origin + openPath], { stdio: 'ignore', detached: true }).on('error', () => {}).unref()
    }
  })
}

start(Number(flag('--port')) || 5199)
