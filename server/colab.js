import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const SESSION = 'stepwise'
const MARK = '@@STEPWISE_RESULT@@'
const INSTALL = 'PyTorch exercises run on Google Colab through the Colab CLI. Install it with `uv tool install google-colab-cli` (or `pip install google-colab-cli`), then try again.'

const colab = (args, bin) => new Promise((resolve) => {
  let out = ''
  let err = ''
  const p = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] })
  p.stdout.on('data', (d) => { out += d })
  p.stderr.on('data', (d) => { err += d })
  p.on('error', (e) => resolve({ code: e.code === 'ENOENT' ? 'missing' : -1, out, err: e.message }))
  p.on('close', (code) => resolve({ code, out, err }))
})

export function badRun(body) {
  const { code, tests, module } = body ?? {}
  if (typeof code !== 'string' || typeof module !== 'string' || !/^[\w.-]+\.py$/.test(module) || !Array.isArray(tests) || !tests.length || tests.length > 200
    || !tests.every((t) => typeof t?.name === 'string' && typeof t.code === 'string') || code.length + tests.reduce((n, t) => n + t.code.length, 0) > 5_000_000) {
    return { status: 400, data: { error: 'Send code, a module name and tests.' } }
  }
  return null
}

export const runScript = ({ code, tests, module }, harness) => `USER = ${JSON.stringify(code)}\nTESTS_JSON = ${JSON.stringify(JSON.stringify(tests))}\nMODULE = ${JSON.stringify(module)}\n${harness}\nprint(${JSON.stringify(MARK)} + json.dumps(_res))\n`

export function readResult(out) {
  const line = out.split('\n').find((l) => l.startsWith(MARK))
  return line ? JSON.parse(line.slice(MARK.length)) : null
}

let ready = null
let pending = null

const startRuntime = (bin) => new Promise((resolve) => {
  let err = ''
  const p = spawn(bin, ['new', '-s', SESSION], { stdio: ['pipe', 'ignore', 'pipe'] })
  const done = new Promise((r) => {
    p.on('error', (e) => r({ code: -1, err: e.message }))
    p.on('close', (code) => r({ code, err }))
  })
  p.stderr.on('data', (d) => {
    err += d
    const url = err.match(/https:\/\/accounts\.google\.com\/\S+(?=\s)/)?.[0]
    if (url && !pending) {
      pending = { child: p, url, done }
      resolve({ url })
    }
  })
  done.then((r) => {
    if (pending?.child === p) pending = null
    resolve(r)
  })
})

export async function finishColabSignIn(body) {
  const code = body?.code
  if (!pending) return { status: 409, data: { error: 'That sign-in link expired. Run the tests again for a new one.' } }
  if (typeof code !== 'string' || !code.trim() || code.length > 2000) return { status: 400, data: { error: 'Paste the code Google showed you.' } }
  const { child, done } = pending
  child.stdin.end(code.trim() + '\n')
  const r = await done
  pending = null
  if (r.code !== 0) return { status: 400, data: { error: 'Google didn’t accept that code. Run the tests again for a new link.' } }
  return { status: 200, data: { ok: true } }
}

export async function runOnColab(body, harness, bin = 'colab') {
  const bad = badRun(body)
  if (bad) return bad
  if (pending) return { status: 401, data: { signIn: pending.url } }
  for (let attempt = 0; attempt < 2; attempt++) {
    ready ??= colab(['sessions'], bin).then(async (s) => {
      if (s.code === 'missing') throw Object.assign(new Error(INSTALL), { status: 501 })
      if (s.code === 0 && s.out.includes(SESSION)) return
      const made = await startRuntime(bin)
      if (made.url) throw Object.assign(new Error('Sign in to Google to use Colab.'), { status: 401, signIn: made.url })
      if (made.code !== 0) throw Object.assign(new Error(`Couldn’t start a Colab runtime. ${made.err.trim().slice(-300)}`), { status: 502 })
    }).catch((e) => { ready = null; throw e })
    try {
      await ready
    } catch (e) {
      return { status: e.status ?? 502, data: { error: e.message, signIn: e.signIn } }
    }
    const dir = mkdtempSync(join(tmpdir(), 'stepwise-colab-'))
    const file = join(dir, 'run.py')
    writeFileSync(file, runScript(body, harness))
    const ran = await colab(['exec', '-s', SESSION, '-f', file, '--timeout', '600'], bin)
    rmSync(dir, { recursive: true, force: true })
    const result = readResult(ran.out)
    if (result) return { status: 200, data: result }
    ready = null
    if (attempt) return { status: 502, data: { error: `Colab didn’t return results. ${(ran.err || ran.out).trim().slice(-300)}` } }
  }
}
