import { readFileSync } from 'node:fs'
import { clientIp, respond, safely } from '../server/http.js'
import { runInSandbox } from '../server/sandbox.js'
import { sharedStore } from '../server/store.js'

const HARNESS = readFileSync(new URL('../src/lib/harness.py', import.meta.url), 'utf8')
const RUNS_PER_IP_PER_HOUR = 60
const limits = sharedStore()

export default async function handler(req, res) {
  if (req.method !== 'POST') return respond(res, { status: 405, data: { error: 'POST only.' } })
  if (limits.kind === 'redis' && (await limits.incr(`torchrl:${clientIp(req.headers) || 'unknown'}`, 3600)) > RUNS_PER_IP_PER_HOUR) {
    return respond(res, { status: 429, data: { error: 'That’s a lot of PyTorch runs this hour. Try again in a bit.' } })
  }
  respond(res, await safely(() => runInSandbox(req.body, HARNESS), 'pytorch run'))
}
