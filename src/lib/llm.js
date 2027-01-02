import { jsonrepair } from 'jsonrepair'
export const ACCESS_KEY = 'stepwise.access'
const TIMEOUT_MS = 90_000
const inflight = new Set()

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

// A spent AI allowance says when it comes back, in the learner's own time zone, when the server knows.
export function failureText(data) {
  if (!data?.error) return ''
  if (!data.resetAt) return data.error
  const at = new Date(data.resetAt)
  if (isNaN(at)) return data.error
  return `${data.error} It works again ${at.toLocaleString(undefined, { weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.`
}

export function parseJSON(text) {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0) throw new Error('The model did not return JSON.')
  const body = text.slice(start, end > start ? end + 1 : undefined)
  try {
    return JSON.parse(body)
  } catch (e) {
    try { return JSON.parse(escapeStrays(body)) } catch {}
    try { return JSON.parse(jsonrepair(escapeStrays(body))) } catch {}
    try { return JSON.parse(jsonrepair(escapeStrays(text.slice(start)))) } catch { throw e }
  }
}

export const stopAll = () => inflight.forEach((c) => c.abort())

export async function ask(system, prompt, share, history) {
  try {
    return await askOnce(system, prompt, share, history)
  } catch (e) {
    if (e.code === 'out_of_credit') throw e
    if (e.status === 503 || e.status === 502) { await new Promise((r) => setTimeout(r, 2500)); return askOnce(system, prompt, share, history) }
    if (!garbled(e)) throw e
    return askOnce(system, prompt, share && { ...share, variant: ((share.variant ?? 0) + 1) % 10 }, history).catch((again) => {
      throw garbled(again) ? new Error('The AI’s reply came back incomplete. Try again.') : again
    })
  }
}
const garbled = (e) => e instanceof SyntaxError || e.message === 'The model did not return JSON.'

async function askOnce(system, prompt, share, history) {
  const stop = new AbortController()
  inflight.add(stop)
  try {
    const res = await fetch('/api/llm', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-access-code': localStorage.getItem(ACCESS_KEY) ?? '' },
      body: JSON.stringify({ system, prompt, pdf: share?.pdf, cache: !share?.pdf && !share?.private && share?.variant !== undefined ? { variant: share.variant, fresh: share.fresh } : undefined, history, model: share?.model === 'haiku' ? 'haiku' : 'sonnet', long: Boolean(share?.long) }),
      signal: AbortSignal.any([stop.signal, ...(share?.signal ? [share.signal] : []), AbortSignal.timeout(TIMEOUT_MS)]),
    })
    const data = await res.json().catch(() => ({ error: res.ok ? 'The reply came back garbled. Try again.' : 'The server didn’t answer properly. Try again in a moment.' }))
    if (!res.ok) throw Object.assign(new Error(failureText(data) || 'Something went wrong. Try again.'), { status: res.status, code: data.code })
    return parseJSON(data.text)
  } catch (e) {
    if (e.name === 'TimeoutError') throw new Error('The AI took too long to answer. Try again.')
    if (e.name === 'AbortError') throw Object.assign(new Error('Stopped.'), { stopped: true })
    if (e instanceof TypeError) throw Object.assign(new Error('You seem to be offline. Check your connection and try again.'), { status: 0 })
    throw e
  } finally {
    inflight.delete(stop)
  }
}
