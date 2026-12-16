import { randomUUID } from 'node:crypto'
import { Sandbox } from '@vercel/sandbox'
import { badRun, readResult, runScript } from './colab.js'

const HOME = '/vercel/sandbox'
const PY = `${HOME}/venv/bin/python`
const READY = `${HOME}/.torch-ready`
const SETUP_HOSTS = ['pypi.org', 'files.pythonhosted.org', 'download.pytorch.org', 'download-r2.pytorch.org']

const sh = async (sbx, cmd, args, opts = {}) => {
  const r = await sbx.runCommand({ cmd, args, ...opts })
  return { code: r.exitCode, out: await r.stdout(), err: await r.stderr() }
}

export async function openTorchSandbox() {
  const sbx = await Sandbox.getOrCreate({
    name: 'stepwise-pytorch',
    image: 'vercel/sandbox/python:3.14',
    persistent: true,
    timeout: 5 * 60_000,
    resources: { vcpus: 2 },
    networkPolicy: 'deny-all',
  })
  if ((await sh(sbx, 'test', ['-f', READY])).code === 0) return sbx
  await sbx.update({ networkPolicy: { allow: SETUP_HOSTS } })
  const venv = await sh(sbx, 'python3', ['-m', 'venv', `${HOME}/venv`])
  const pip = venv.code ? venv : await sh(sbx, `${HOME}/venv/bin/pip`, ['install', '-q', 'torch', 'numpy', 'pytest', '--index-url', 'https://download.pytorch.org/whl/cpu', '--extra-index-url', 'https://pypi.org/simple'], { signal: AbortSignal.timeout(240_000) })
  await sbx.update({ networkPolicy: 'deny-all' })
  if (pip.code) throw Object.assign(new Error(`Couldn’t install PyTorch. ${pip.err.trim().slice(-300)}`), { status: 502 })
  await sh(sbx, 'touch', [READY])
  return sbx
}

export async function runInSandbox(body, harness, open = openTorchSandbox) {
  const bad = badRun(body)
  if (bad) return bad
  let sbx
  try {
    sbx = await open()
  } catch (e) {
    return { status: e.status ?? 503, data: { error: e.status ? e.message : 'PyTorch runs aren’t available right now. Try again later.' } }
  }
  const file = `/tmp/run-${randomUUID()}.py`
  await sbx.writeFiles([{ path: file, content: Buffer.from(runScript(body, harness)) }])
  const ran = await sh(sbx, 'flock', ['/tmp/stepwise.lock', PY, file], { sudo: true, signal: AbortSignal.timeout(150_000) }).catch(() => ({ out: '', err: 'The tests took longer than 2 minutes.' }))
  await sh(sbx, 'rm', ['-f', file], { sudo: true }).catch(() => {})
  const result = readResult(ran.out)
  return result ? { status: 200, data: result } : { status: 502, data: { error: `The tests didn’t finish. ${ran.err.trim().slice(-300)}` } }
}
