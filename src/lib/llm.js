import { jsonrepair } from 'jsonrepair'
// The app picks the model per task: Haiku for quick, simple calls, Sonnet where judgment matters.
// Pass { model: 'haiku' } to use Haiku; a call is only cached when it names a variant.
export const ACCESS_KEY = 'stepwise.access'
const TIMEOUT_MS = 90_000
const inflight = new Set()

// Inside a JSON string, a quote that isn't followed by , } ] or : must be part of the text (code like
// assert f("a") == 1), so escape it; raw newlines and tabs in strings are escaped too.
export function escapeStrays(body) {
  let out = ''
  let inStr = false
  for (let i = 0; i < body.length; i++) {
    const c = body[i]
    if (inStr && c === '\\') { out += c + (body[i + 1] ?? ''); i++; continue }
    if (c === '"') {
      if (!inStr) { inStr = true; out += c; continue }
      const rest = body.slice(i + 1).match(/^\s*(.)/)?.[1]
      if (rest === undefined || ',}]:'.includes(rest)) { inStr = false; out += c } else out += '\\"'
      continue
    }
    if (inStr && c === '\n') { out += '\\n'; continue }
    if (inStr && c === '\t') { out += '\\t'; continue }
    out += c
  }
  return out
}

// Model replies with code inside JSON strings sometimes slip (an unescaped quote or newline in a test).
// Repair those before giving up; a reply that still isn't JSON is retried once by ask().
export function parseJSON(text) {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0) throw new Error('The model did not return JSON.')
  const body = text.slice(start, end > start ? end + 1 : undefined)
  try {
    return JSON.parse(body)
  } catch (e) {
    try { return JSON.parse(escapeStrays(body)) } catch { /* try a general repair */ }
    try { return JSON.parse(jsonrepair(escapeStrays(body))) } catch { /* maybe cut off mid-way */ }
    // A reply cut off mid-way: close what was open and keep the complete parts.
    try { return JSON.parse(jsonrepair(escapeStrays(text.slice(start)))) } catch { throw e }
  }
}

export const stopAll = () => inflight.forEach((c) => c.abort())

export async function ask(system, prompt, share, history) {
  try {
    return await askOnce(system, prompt, share, history)
  } catch (e) {
    // The model busy, or unreachable for a moment: wait briefly and ask once more before showing an error.
    if (e.status === 503 || e.status === 502) { await new Promise((r) => setTimeout(r, 2500)); return askOnce(system, prompt, share, history) }
    // A reply that isn't valid JSON is usually a one-off; ask once more (a fresh variant, so a cached bad reply isn't reused).
    if (!(e instanceof SyntaxError) && e.message !== 'The model did not return JSON.') throw e
    return askOnce(system, prompt, share && { ...share, variant: ((share.variant ?? 0) + 1) % 10 }, history)
  }
}

async function askOnce(system, prompt, share, history) {
  const stop = new AbortController()
  inflight.add(stop)
  try {
    const res = await fetch('/api/llm', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-access-code': localStorage.getItem(ACCESS_KEY) ?? '' },
      body: JSON.stringify({ system, prompt, cache: share?.variant !== undefined ? { variant: share.variant, fresh: share.fresh } : undefined, history, model: share?.model === 'haiku' ? 'haiku' : 'sonnet', long: Boolean(share?.long) }),
      signal: AbortSignal.any([stop.signal, AbortSignal.timeout(TIMEOUT_MS)]),
    })
    const data = await res.json().catch(() => ({ error: res.ok ? 'The reply came back garbled. Try again.' : 'The server didn’t answer properly. Try again in a moment.' }))
    if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong. Try again.'), { status: res.status })
    return parseJSON(data.text)
  } catch (e) {
    if (e.name === 'TimeoutError') throw new Error('The model took too long to answer. Try again.')
    if (e.name === 'AbortError') throw Object.assign(new Error('Stopped.'), { stopped: true })
    if (e instanceof TypeError) throw Object.assign(new Error('You seem to be offline. Check your connection and try again.'), { status: 0 })
    throw e
  } finally {
    inflight.delete(stop)
  }
}
