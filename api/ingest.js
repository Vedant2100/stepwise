import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { safely } from '../server/http.js'
import { createHash } from 'node:crypto'
import { getCache } from '@vercel/functions'

const MAX_IMAGE_BYTES = 3_000_000
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']
const FETCH_TTL = 60 * 60 * 24
const cache = getCache({ namespace: 'stepwise-ingest-v1' })

const FETCH_ERRORS = {
  url_not_accessible: 'That page couldn’t be opened. It may need a login or block automated access.',
  too_many_requests: 'That site is rate limiting requests. Try again in a minute.',
  unsupported_content_type: 'That link isn’t a web page or PDF.',
  url_too_long: 'That link is too long.',
}

async function anthropic(env, body, beta) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
      ...(beta && { 'anthropic-beta': beta }),
    },
    body: JSON.stringify({ model: env.STEPWISE_MODEL || 'claude-sonnet-5-5', ...body }),
  })
  const data = await res.json()
  if (!res.ok) throw Object.assign(new Error(data.error?.message || 'Model request failed.'), { status: 502 })
  return data
}

// Plain pages are fetched directly; the model's fetch tool is the fallback for pages that need it.
const PRIVATE = /^(localhost|.*\.local|.*\.internal|0\.0\.0\.0|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?|\[?f[cd][0-9a-f]{2}:)/i
const decode = (s) => s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&#x27;|&rsquo;|&lsquo;/g, "'").replace(/&ldquo;|&rdquo;/g, '"').replace(/&mdash;/g, '—').replace(/&ndash;/g, '–').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
// A figure kept as its own block: "![alt](absolute url)". Tracking pixels, icons and data URIs are dropped.
function figure(tag, base) {
  const attr = (n) => tag.match(new RegExp(`${n}\\s*=\\s*["']([^"']*)["']`, 'i'))?.[1] ?? ''
  const src = attr('data-src') || attr('src')
  const w = +attr('width') || 0
  if (!src || src.startsWith('data:') || /\.svg(\?|$)|pixel|tracking|avatar|logo|icon|emoji|gravatar/i.test(src) || (w && w < 120)) return ' '
  try { return `\n\n![${decode(attr('alt')).replace(/[[\]]/g, '')}](${new URL(src, base).href})\n\n` } catch { return ' ' }
}

export function htmlToText(html, base = 'https://example.com/') {
  const title = decode((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '').trim())
  const main = html.match(/<article[\s\S]*?<\/article>/i)?.[0] ?? html.match(/<main[\s\S]*?<\/main>/i)?.[0] ?? html
  const text = decode(main
    .replace(/<(script|style|noscript|svg|nav|footer|header|aside|form)[\s\S]*?<\/\1>/gi, ' ')
    // Keep the post's shape for the reader: headings as "## ", list items as "• ", blocks apart.
    .replace(/<img\b[^>]*>/gi, (tag) => figure(tag, base))
    .replace(/<figcaption[^>]*>/gi, '\n\n_').replace(/<\/figcaption>/gi, '\n\n')
    .replace(/<h[1-4][^>]*>/gi, '\n\n## ').replace(/<\/h[1-4]>/gi, '\n\n')
    .replace(/<li[^>]*>/gi, '\n\n• ')
    .replace(/<(\/p|\/div|\/pre|\/blockquote|\/tr|\/ul|\/ol)[^>]*>/gi, '\n\n')
    .replace(/<br[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' '))
    .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n\n').replace(/## \s*\n\n/g, '').trim()
  return { title, text }
}

// Every hop of a redirect is checked: the name must not resolve to a private or local address.
const blocked = (ip) => {
  const v4 = ip.replace(/^::ffff:/i, '')
  if (isIP(v4) === 4) {
    const [a, b] = v4.split('.').map(Number)
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224
  }
  return /^(::1?|f[cd]|fe[89ab])/i.test(ip)
}
export async function assertPublic(url) {
  const u = new URL(url)
  if (!/^https?:$/.test(u.protocol) || PRIVATE.test(u.hostname)) throw Object.assign(new Error('That link points to a private address.'), { status: 400 })
  const host = u.hostname.replace(/^\[|\]$/g, '')
  const ips = isIP(host) ? [host] : (await lookup(host, { all: true })).map((r) => r.address)
  if (ips.some(blocked)) throw Object.assign(new Error('That link points to a private address.'), { status: 400 })
}
const MAX_BODY = 25_000_000

async function fetchDirect(url) {
  let res
  for (let hop = 0; hop < 5; hop++) {
    await assertPublic(url)
    res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(10000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; StepwiseReader/1.0)', accept: 'text/html,application/pdf;q=0.9,*/*;q=0.5' } })
    if (res.status < 300 || res.status >= 400 || !res.headers.get('location')) break
    url = new URL(res.headers.get('location'), url).href
  }
  if (!res.ok || +(res.headers.get('content-length') ?? 0) > MAX_BODY) return null
  const type = res.headers.get('content-type') ?? ''
  const buf = Buffer.from(await res.arrayBuffer())
  if (buf.length > MAX_BODY) return null
  if (type.includes('pdf')) return { title: url, pdf: buf.toString('base64') }
  if (!type.includes('html') && !type.includes('text/plain')) return null
  const body = buf.toString('utf8')
  const page = type.includes('html') ? htmlToText(body, url) : { title: url, text: body }
  return page.text.length >= 500 ? { title: page.title || url, text: page.text } : null
}

async function fetchPage(url, env, store) {
  const key = createHash('sha256').update(url).digest('hex')
  const hit = await store.get(key).catch(() => null)
  if (hit) return hit
  const direct = await fetchDirect(url).catch((e) => { if (e.status === 400) throw e; return null })
  if (direct) {
    await store.set(key, direct, { ttl: FETCH_TTL, name: 'stepwise fetched page' }).catch(() => {})
    return direct
  }
  const data = await anthropic(env, {
    max_tokens: 1024,
    tools: [{ type: 'web_fetch_20250910', name: 'web_fetch', max_uses: 1, max_content_tokens: 20000 }],
    // Newer models don't accept a forced tool_choice, so the prompt asks for the fetch instead.
    messages: [{ role: 'user', content: `Use the web_fetch tool to fetch ${url}. Do not answer from memory. After fetching, reply with just the word done.` }],
  }, 'web-fetch-2025-09-10')
  const result = data.content.find((c) => c.type === 'web_fetch_tool_result')?.content
  if (!result) throw Object.assign(new Error('That page couldn’t be fetched.'), { status: 422 })
  if (result.type === 'web_fetch_tool_error') throw Object.assign(new Error(FETCH_ERRORS[result.error_code] || 'That page couldn’t be fetched.'), { status: 422 })
  const doc = result.content
  const out = doc.source.type === 'text'
    ? { title: doc.title || url, text: doc.source.data }
    : { title: doc.title || url, pdf: doc.source.data }
  await store.set(key, out, { ttl: FETCH_TTL, name: 'stepwise fetched page' }).catch(() => {})
  return out
}

async function readImage(image, env) {
  const data = await anthropic(env, {
    max_tokens: 3000,
    messages: [{
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: image.mediaType, data: image.data } },
        { type: 'text', text: 'Turn this image into study notes: transcribe all text exactly, write formulas in LaTeX between $ signs, and describe diagrams, charts and tables precisely. Plain markdown only, no commentary.' },
      ],
    }],
  })
  return { title: image.name || 'Image', text: data.content.map((c) => c.text ?? '').join('') }
}

export async function handleIngest(body, accessCode, env = process.env, store = cache) {
  if (env.STEPWISE_ACCESS_CODE && accessCode !== env.STEPWISE_ACCESS_CODE) return { status: 401, data: { error: 'Wrong or missing access code.' } }
  if (!env.ANTHROPIC_API_KEY) return { status: 500, data: { error: 'ANTHROPIC_API_KEY is not set on the server.' } }
  try {
    if (typeof body?.url === 'string') {
      const url = new URL(body.url)
      if (!['http:', 'https:'].includes(url.protocol) || body.url.length > 2000) return { status: 400, data: { error: 'Only http and https links can be fetched.' } }
      return { status: 200, data: await fetchPage(url.href, env, store) }
    }
    const image = body?.image
    if (image && IMAGE_TYPES.includes(image.mediaType) && typeof image.data === 'string') {
      if (image.data.length * 0.75 > MAX_IMAGE_BYTES) return { status: 413, data: { error: 'That image is over 3 MB.' } }
      return { status: 200, data: await readImage(image, env) }
    }
    return { status: 400, data: { error: 'Send a url, or an image as { mediaType, data }.' } }
  } catch (e) {
    return { status: e.status || 400, data: { error: e instanceof TypeError ? 'That doesn’t look like a valid link.' : e.message } }
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only.' })
  const { status, data } = await safely(() => handleIngest(req.body, req.headers['x-access-code']), 'reading a link')
  res.setHeader('cache-control', 'no-store')
  res.status(status).json(data)
}
