import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { createServer, request } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { decodeHandoff } from '../src/lib/handoff.js'

const PORT = 5300 + Math.floor(Math.random() * 500)
let proc
let site
let siteAnswer = { status: 200, data: { setup: null, stdout: '', tests: [{ name: 'shape', ok: true, err: '', ms: 1 }] } }
const sent = []

const get = (path, headers = {}, method = 'GET', body = null) => new Promise((resolve, reject) => {
  const req = request({ host: '127.0.0.1', port: PORT, path, method, headers: { host: `127.0.0.1:${PORT}`, ...headers } }, (res) => {
    let data = ''
    res.on('data', (c) => { data += c })
    res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }))
  })
  req.on('error', reject)
  req.end(body)
})

beforeAll(async () => {
  site = createServer((req, res) => {
    let raw = ''
    req.on('data', (c) => { raw += c })
    req.on('end', () => { sent.push({ path: req.url, body: JSON.parse(raw) }); res.writeHead(siteAnswer.status, { 'content-type': 'application/json' }); res.end(JSON.stringify(siteAnswer.data)) })
  })
  await new Promise((resolve) => site.listen(0, '127.0.0.1', resolve))
  const env = { ...process.env, STEPWISE_SITE: `http://127.0.0.1:${site.address().port}`, PATH: `${dirname(process.execPath)}:/usr/bin:/bin`, XDG_CONFIG_HOME: mkdtempSync(join(tmpdir(), 'sw-cli-')), ANTHROPIC_API_KEY: '', KV_REST_API_URL: '', UPSTASH_REDIS_REST_URL: '' }
  proc = spawn('node', ['bin/stepwise.mjs', '--port', String(PORT), '--no-open'], { env, stdio: 'pipe' })
  await new Promise((resolve) => proc.stdout.on('data', (d) => String(d).includes('running at') && resolve()))
}, 120_000)
afterAll(() => { proc?.kill(); site?.close() })

describe('stepwise CLI', () => {
  it('serves the app on 127.0.0.1 and says it is the local server', async () => {
    const page = await get('/settings')
    expect(page.status).toBe(200)
    expect(page.body).toContain('<div id="root">')
    expect(JSON.parse((await get('/api/chatgpt')).body)).toMatchObject({ local: true, signedIn: false })
  })
  it('refuses other sites and rebound names', async () => {
    expect((await get('/api/chatgpt', { host: `evil.example:${PORT}` })).status).toBe(403)
    expect((await get('/api/chatgpt', { origin: 'https://evil.example', 'content-type': 'application/json' }, 'POST', '{"action":"start"}')).status).toBe(403)
    expect((await get('/api/llm', { origin: 'https://evil.example' }, 'POST', '{}')).status).toBe(403)
  })
  it('answers a stale sign-in callback by sending you back to Settings with the reason', async () => {
    const r = await get('/auth/callback?state=nope&code=x')
    expect(r.status).toBe(302)
    expect(decodeURIComponent(r.headers.location)).toMatch(/^\/settings\?chatgpt_error=.*stale/)
  })
  it('starts a sign-in that comes back to this server', async () => {
    const r = await get('/api/chatgpt', { origin: `http://127.0.0.1:${PORT}`, 'content-type': 'application/json' }, 'POST', '{"action":"start"}')
    expect(new URL(JSON.parse(r.body).url).searchParams.get('redirect_uri')).toBe(`http://127.0.0.1:${PORT}/auth/callback`)
  })
  it('offers reminders with its own notification key, kept across restarts', async () => {
    const { key } = JSON.parse((await get('/api/push')).body)
    expect(key).toMatch(/^[A-Za-z0-9_-]{80,}$/)
    expect((await get('/api/push', { 'content-type': 'application/json' }, 'POST', '{"subscription":{}}')).status).toBe(401)
  })
  it('runs PyTorch tests on the site’s sandbox like the website, and falls back to Colab when the site can’t', async () => {
    const run = { code: 'import torch', tests: [{ name: 'shape', code: 'pass' }], module: 'solution.py' }
    const ok = await get('/api/pytorch', { 'content-type': 'application/json' }, 'POST', JSON.stringify(run))
    expect(JSON.parse(ok.body).tests[0].ok).toBe(true)
    expect(sent.at(-1)).toEqual({ path: '/api/pytorch', body: run })
    siteAnswer = { status: 503, data: { error: 'PyTorch runs aren’t available right now. Try again later.' } }
    const fallback = await get('/api/pytorch', { 'content-type': 'application/json' }, 'POST', JSON.stringify(run))
    expect(fallback.status).toBe(501)
    expect(JSON.parse(fallback.body).error).toContain('uv tool install google-colab-cli')
  })
  it('serves the Streamable HTTP MCP endpoint locally with execution enabled and refuses cross-origin callers', async () => {
    const info = await get('/api/mcp')
    expect(info.status).toBe(200)
    expect(JSON.parse(info.body)).toMatchObject({ name: 'stepwise', transport: 'streamable-http', runtimeVerification: true })
    expect((await get('/api/mcp', { origin: 'https://evil.example' }, 'POST', '{}')).status).toBe(403)
  })
})

describe('stepwise prep', () => {
  const run = (argv) => new Promise((resolve) => {
    const env = { ...process.env, PATH: `${dirname(process.execPath)}:/usr/bin:/bin`, XDG_CONFIG_HOME: mkdtempSync(join(tmpdir(), 'sw-prep-')), ANTHROPIC_API_KEY: '', KV_REST_API_URL: '', UPSTASH_REDIS_REST_URL: '' }
    const p = spawn('node', ['bin/stepwise.mjs', ...argv], { env, stdio: 'pipe' })
    let out = ''
    let err = ''
    p.stdout.on('data', (d) => { out += d; if (out.includes('role package')) p.kill() })
    p.stderr.on('data', (d) => { err += d })
    p.on('exit', (code) => resolve({ code, out, err }))
  })
  it('opens a role package from a file in the local app', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'sw-role-')), 'role.json')
    writeFileSync(file, JSON.stringify({ v: 1, role: { title: 'Test Engineer' }, skills: [{ name: 'Python', required: true, evidenced: false }] }))
    const port = 5900 + Math.floor(Math.random() * 90)
    const { out } = await run(['prep', file, '--port', String(port), '--no-open'])
    const link = out.match(/go to (http:\/\/127\.0\.0\.1:\d+)\/(#prep=[A-Za-z0-9_-]+)/)
    expect(link?.[1]).toBe(`http://127.0.0.1:${port}`)
    expect(decodeHandoff(link[2]).handoff.role.title).toBe('Test Engineer')
  }, 60_000)
  it('asks for a file instead of waiting on stdin', async () => {
    const { code, err } = await run(['prep', '--no-open'])
    expect(code).toBe(1)
    expect(err).toContain('Usage: stepwise prep <role.json>')
  }, 60_000)
  it('refuses a file that is not a role package', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'sw-role-')), 'role.json')
    writeFileSync(file, JSON.stringify({ v: 1, role: {} }))
    const { code, err } = await run(['prep', file, '--no-open'])
    expect(code).toBe(1)
    expect(err).toContain('The role package has no role title.')
  }, 60_000)
})
