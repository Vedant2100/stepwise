import { timingSafeEqual } from 'node:crypto'

// True when the code is the deployment's access code (STEPWISE_ACCESS_CODE),
// which only its owner hands out. With no code set, no one holds it.
export function holdsAccess(code, env = process.env) {
  const want = env.STEPWISE_ACCESS_CODE
  if (!want || typeof code !== 'string') return false
  const a = Buffer.from(code), b = Buffer.from(want)
  return a.length === b.length && timingSafeEqual(a, b)
}
