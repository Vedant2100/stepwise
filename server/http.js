import { sessionCookie } from './auth.js'

export function respond(res, { status, data, token }, secure = true) {
  if (token !== undefined) res.setHeader('Set-Cookie', sessionCookie(token, secure))
  res.statusCode = status
  res.setHeader('content-type', 'application/json')
  res.setHeader('cache-control', 'no-store')
  res.end(JSON.stringify(data))
}

export const clientIp = (headers) => (headers['x-forwarded-for'] ?? '').split(',')[0].trim() || headers['x-real-ip'] || ''

// Every route answers JSON, errors included: { error } with a status that says what kind of failure it was.
export const SERVER_ERROR = { status: 500, data: { error: 'Something went wrong on our side. Try again in a moment.' } }

export async function safely(handle, label = 'request') {
  try {
    return await handle()
  } catch (e) {
    console.error(`[stepwise] ${label} failed:`, e)
    return SERVER_ERROR
  }
}

export const vercel = (handle) => async (req, res) =>
  respond(res, await safely(() => handle({ method: req.method, body: req.body, query: req.query ?? {}, ip: clientIp(req.headers), cookie: req.headers.cookie ?? '', auth: req.headers.authorization ?? '' }), req.url))
