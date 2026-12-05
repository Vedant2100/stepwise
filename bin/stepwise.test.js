import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const PORT = 5300 + Math.floor(Math.random() * 500)
let proc

// Raw requests, so the test can send any Host and Origin a hostile page might.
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
  const env = { ...process.env, XDG_CONFIG_HOME: mkdtempSync(join(tmpdir(), 'sw-cli-')), ANTHROPIC_API_KEY: '', KV_REST_API_URL: '', UPSTASH_REDIS_REST_URL: '' }
  proc = spawn('node', ['bin/stepwise.mjs', '--port', String(PORT), '--no-open'], { env, stdio: 'pipe' })
  await new Promise((resolve) => proc.stdout.on('data', (d) => String(d).includes('running at') && resolve()))
}, 120_000)
afterAll(() => proc?.kill())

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
})
