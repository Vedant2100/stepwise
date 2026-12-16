import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const SESSION = 'stepwise'
const MARK = '@@STEPWISE_RESULT@@'
const INSTALL = 'PyTorch exercises run on Google Colab through the Colab CLI. Install it with `uv tool install google-colab-cli` (or `pip install google-colab-cli`), then try again.'

const colab = (args, bin, interactive = false) => new Promise((resolve) => {
  let out = ''
  let err = ''
  const p = spawn(bin, args, { stdio: interactive ? 'inherit' : ['ignore', 'pipe', 'pipe'] })
  p.stdout?.on('data', (d) => { out += d })
  p.stderr?.on('data', (d) => { err += d })
  p.on('error', (e) => resolve({ code: e.code === 'ENOENT' ? 'missing' : -1, out, err: e.message }))
  p.on('close', (code) => resolve({ code, out, err }))
})

let ready = null

export async function runOnColab(body, harness, bin = 'colab') {
  const { code, tests, module } = body ?? {}
  if (typeof code !== 'string' || typeof module !== 'string' || !/^[\w.-]+\.py$/.test(module) || !Array.isArray(tests) || !tests.length || tests.length > 200
    || !tests.every((t) => typeof t?.name === 'string' && typeof t.code === 'string') || code.length + tests.reduce((n, t) => n + t.code.length, 0) > 5_000_000) {
    return { status: 400, data: { error: 'Send code, a module name and tests.' } }
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    ready ??= colab(['sessions'], bin).then(async (s) => {
      if (s.code === 'missing') throw Object.assign(new Error(INSTALL), { status: 501 })
      if (s.code === 0 && s.out.includes(SESSION)) return
      process.stdout.write('\nStarting a Colab runtime for PyTorch exercises. If Google asks you to sign in, follow the steps below.\n')
      const made = await colab(['new', '-s', SESSION], bin, true)
      if (made.code !== 0) throw Object.assign(new Error('Couldn’t start a Colab runtime. Check the terminal running Stepwise, then try again.'), { status: 502 })
    }).catch((e) => { ready = null; throw e })
    try {
      await ready
    } catch (e) {
      return { status: e.status ?? 502, data: { error: e.message } }
    }
    const dir = mkdtempSync(join(tmpdir(), 'stepwise-colab-'))
    const file = join(dir, 'run.py')
    writeFileSync(file, `USER = ${JSON.stringify(code)}\nTESTS_JSON = ${JSON.stringify(JSON.stringify(tests))}\nMODULE = ${JSON.stringify(module)}\n${harness}\nprint(${JSON.stringify(MARK)} + json.dumps(_res))\n`)
    const ran = await colab(['exec', '-s', SESSION, '-f', file, '--timeout', '600'], bin)
    rmSync(dir, { recursive: true, force: true })
    const line = ran.out.split('\n').find((l) => l.startsWith(MARK))
    if (line) return { status: 200, data: JSON.parse(line.slice(MARK.length)) }
    ready = null
    if (attempt) return { status: 502, data: { error: `Colab didn’t return results. ${(ran.err || ran.out).trim().slice(-300)}` } }
  }
}
