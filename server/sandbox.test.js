import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { runInSandbox } from './sandbox.js'

process.env.STEPWISE_EX = join(mkdtempSync(join(tmpdir(), 'stepwise-ex-')), 'ex')

const harness = readFileSync(new URL('../src/lib/harness.py', import.meta.url), 'utf8')
const TESTS = 'from .solution import add\n\ndef test_adds():\n    assert add(1, 2) == 3\n'
const tests = [{ name: 'adds', code: `__file__ = '/ex/test_solution.py'\n__package__ = 'ex'\n${TESTS}\ntest_adds()\n` }]

function fakeSandbox(calls) {
  return {
    writeFiles: async (files) => files.forEach((f) => writeFileSync(f.path, f.content)),
    runCommand: async ({ cmd, args, sudo }) => {
      calls.push({ cmd, args, sudo })
      if (cmd === 'rm') args.slice(1).forEach((f) => rmSync(f, { force: true }))
      const r = cmd === 'flock' ? spawnSync('python3', [args[2]], { encoding: 'utf8' }) : { status: 0, stdout: '', stderr: '' }
      return { exitCode: r.status, stdout: async () => r.stdout, stderr: async () => r.stderr }
    },
  }
}

describe('running PyTorch tests on the hosted site', () => {
  it('runs the repo’s tests in the sandbox one run at a time and cleans up', async () => {
    const calls = []
    const good = await runInSandbox({ code: 'def add(a, b):\n    return a + b\n', tests, module: 'solution.py' }, harness, async () => fakeSandbox(calls))
    expect(good.status).toBe(200)
    expect(good.data.tests.map((t) => t.ok)).toEqual([true])
    const run = calls.find((c) => c.cmd === 'flock')
    expect(run.args.slice(0, 2)).toEqual(['/tmp/stepwise.lock', '/vercel/sandbox/venv/bin/python'])
    expect(calls.at(-1).cmd).toBe('rm')
    const bad = await runInSandbox({ code: 'def add(a, b):\n    return a - b\n', tests, module: 'solution.py' }, harness, async () => fakeSandbox([]))
    expect(bad.data.tests.map((t) => t.ok)).toEqual([false])
  })

  it('refuses bad input and explains when the sandbox can’t start', async () => {
    expect((await runInSandbox({ code: 'x', tests: [], module: 'x.py' }, harness)).status).toBe(400)
    const down = await runInSandbox({ code: 'x = 1', tests, module: 'solution.py' }, harness, async () => { throw new Error('quota') })
    expect(down).toEqual({ status: 503, data: { error: 'PyTorch runs aren’t available right now. Try again later.' } })
  })
})
