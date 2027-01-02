import { sessionCookie } from './auth.js'

export function respond(res, { status, data, token, pdf }, secure = true) {
  if (token !== undefined) res.setHeader('Set-Cookie', sessionCookie(token, secure))
  res.statusCode = status
  res.setHeader('content-type', 'application/json')
  res.setHeader('cache-control', 'no-store')
  if (pdf) {
    res.setHeader('content-type', 'application/pdf')
    res.setHeader('content-disposition', 'attachment; filename="article.pdf"')
    return res.end(Buffer.from(pdf, 'base64'))
  }
  res.end(JSON.stringify(data))
}

export const clientIp = (headers) => (headers['x-forwarded-for'] ?? '').split(',')[0].trim() || headers['x-real-ip'] || ''

export const SERVER_ERROR = { status: 500, data: { error: 'Something went wrong on our side. Try again in a moment.' } }

export async function safely(handle, label = 'request') {
  try {
    return await handle()
  } catch (e) {
    console.error(`[stepwise] ${label} failed:`, e)
    return SERVER_ERROR
  }
}

export const vercel = (handle) => async (req, res) => {
  const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim()
  const host = /^[a-z0-9.-]+(?::\d+)?$/i.test(rawHost) ? rawHost : ''
  const rawProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase()
  const proto = rawProto === 'http' || rawProto === 'https' ? rawProto : (/^(127\.0\.0\.1|localhost)(:|$)/.test(host) ? 'http' : 'https')
  const origin = host ? `${proto}://${host}` : ''
  return respond(res, await safely(() => handle({ method: req.method, body: req.body, query: req.query ?? {}, ip: clientIp(req.headers), cookie: req.headers.cookie ?? '', auth: req.headers.authorization ?? '', accessCode: req.headers['x-access-code'] ?? '', origin }), req.url))
}
