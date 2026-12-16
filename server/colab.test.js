import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { runOnColab } from './colab.js'

const harness = readFileSync(new URL('../src/lib/harness.py', import.meta.url), 'utf8')

function fakeColab() {
  const dir = mkdtempSync(join(tmpdir(), 'fake-colab-'))
  const log = join(dir, 'log')
  const bin = join(dir, 'colab')
  writeFileSync(bin, `#!/bin/sh\necho "$@" >> ${log}\ncase "$1" in\n  sessions) grep -q '^new' ${log} && echo 'stepwise  CPU  running' ;;\n  new) ;;\n  exec) python3 "$5" ;;\nesac\n`)
  chmodSync(bin, 0o755)
  return { bin, calls: () => readFileSync(log, 'utf8').trim().split('\n') }
}

const tests = (body) => [
  { name: 'adds', code: `__file__ = '/ex/test_solution.py'\n__package__ = 'ex'\n${body}\ntest_adds()\n` },
  { name: 'close', code: `__file__ = '/ex/test_solution.py'\n__package__ = 'ex'\n${body}\ntest_close()\n` },
]
const TESTS = 'import pytest\nfrom .solution import add\n\ndef test_adds():\n    assert add(1, 2) == 3\n\ndef test_close():\n    assert add(0.1, 0.2) == pytest.approx(0.3)\n'

describe('running tests on Colab', () => {
  it('starts one runtime, runs the repo’s own tests in it, and returns the same results as the browser runner', async () => {
    const colab = fakeColab()
    const good = await runOnColab({ code: 'def add(a, b):\n    return a + b\n', tests: tests(TESTS), module: 'solution.py' }, harness, colab.bin)
    expect(good.status).toBe(200)
    expect(good.data.tests.map((t) => t.ok)).toEqual([true, true])
    const bad = await runOnColab({ code: 'def add(a, b):\n    return a - b\n', tests: tests(TESTS), module: 'solution.py' }, harness, colab.bin)
    expect(bad.data.tests.map((t) => t.ok)).toEqual([false, false])
    expect(colab.calls().filter((c) => c.startsWith('new'))).toEqual(['new -s stepwise'])
  })

  it('says how to install the Colab CLI when it is missing, and refuses bad input', async () => {
    const missing = await runOnColab({ code: 'x = 1', tests: tests(TESTS), module: 'solution.py' }, harness, '/nonexistent/colab')
    expect(missing.status).toBe(501)
    expect(missing.data.error).toContain('uv tool install google-colab-cli')
    expect((await runOnColab({ code: 'x', tests: [], module: '../x.py' }, harness)).status).toBe(400)
  })
})
