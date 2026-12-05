import { execFileSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { expect, it } from 'vitest'

// Vercel loads each route with plain Node, which is stricter about imports than the test runner.
it('every API route loads in plain Node', () => {
  for (const f of readdirSync('api').filter((f) => f.endsWith('.js') && !f.endsWith('.test.js'))) {
    expect(() => execFileSync('node', ['--input-type=module', '-e', `await import('./api/${f}')`], { stdio: 'pipe' }), f).not.toThrow()
  }
}, 60_000)
