import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { safely } from '../server/http.js'
import { modelFailure } from '../server/model-error.js'
import { createHash } from 'node:crypto'
import { getCache } from '@vercel/functions'
import { buildPack, parseGitHub, untar } from '../server/pack.js'
import { readable } from '../server/readable.js'
import { sharedStore } from '../server/store.js'
import { getSession } from '../server/auth.js'
import { load as loadAccount, save as saveAccount } from '../server/sync.js'
import { READING_TEXT_MAX, filledIn, findPost, isUnread, unreadItem } from '../src/lib/reading.js'

const MAX_IMAGE_BYTES = 3_000_000
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']
const FETCH_TTL = 60 * 60 * 24
const cache = getCache({ namespace: 'stepwise-ingest-v2' })
const MAX_CAPTURE = 4_000_000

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
  const data = await res.json().catch(() => null)
  if (!res.ok) { const f = modelFailure(res.status, data); throw Object.assign(new Error(f.error), { status: f.status, code: f.code, resetAt: f.resetAt }) }
  return data
}

const PRIVATE = /^(localhost|.*\.local|.*\.internal|0\.0\.0\.0|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?|\[?f[cd][0-9a-f]{2}:)/i
const decode = (s) => s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&#x27;|&rsquo;|&lsquo;/g, "'").replace(/&ldquo;|&rdquo;/g, '"').replace(/&mdash;/g, '—').replace(/&ndash;/g, '–').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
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

// Readability first (works across site layouts); the older tag-stripping
// reader stays as a fallback for pages Readability can't parse.
const MAX_READABLE = 5_000_000
export function readPage(html, base) {
  if (html.length > MAX_READABLE) return htmlToText(html, base)
  try {
    const r = readable(html, base)
    if (r.text.length >= 500) return { title: r.title, text: r.text, ...(r.partial && { partial: true }) }
  } catch {
    // fall through
  }
  return htmlToText(html, base)
}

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

async function fetchPublic(link, headers, ms) {
  let res
  for (let hop = 0; hop < 5; hop++) {
    await assertPublic(link)
    res = await fetch(link, { redirect: 'manual', signal: AbortSignal.timeout(ms), headers })
    if (res.status < 300 || res.status >= 400 || !res.headers.get('location')) break
    link = new URL(res.headers.get('location'), link).href
  }
  return { res, link }
}

// A public web page's text by a plain fetch, with no model call: what the
// scheduled pass (server/dream.js) uses to keep a saved link's text while
// Stepwise is closed. Null when the page can't be read this way.
export async function readPublicLink(link, ms = 10000) {
  try {
    const { res, link: at } = await fetchPublic(link, { 'user-agent': 'Mozilla/5.0 (compatible; StepwiseReader/1.0)', accept: 'text/html,*/*;q=0.5' }, ms)
    const type = res.headers.get('content-type') ?? ''
    if (!res.ok || !(type.includes('html') || type.includes('text/plain'))) return null
    if (+(res.headers.get('content-length') ?? 0) > MAX_BODY) return null
    const body = await res.text()
    const read = type.includes('html') ? readPage(body, at) : { title: '', text: body }
    return read.text.length >= 500 ? { title: read.title || '', text: read.text } : null
  } catch {
    return null
  }
}

// A public page's own title (its og:title, else <title>), by a plain fetch with no
// model call, for naming a link saved without its page. The site's name after a
// " | " or " - " is dropped when what's left still reads as a title. '' when the
// page can't be fetched or has no title.
// Titles a page shows while it blocks, loads or asks for a sign-in, which name nothing.
const PLACEHOLDER = /^(just a moment|one moment|please wait|loading|redirecting|attention required|access denied|forbidden|403 forbidden|404( not found)?|not found|page not found|error|untitled|sign ?up|sign ?in|log ?in|login|create an account|verify(ing)? you are (a )?human|security check|are you a robot|captcha)\b[.!…\s]*$/i
export function titleFrom(html) {
  const meta = html.match(/<meta\b[^>]*\bproperty=["']og:title["'][^>]*>/i)?.[0] ?? ''
  const og = meta.match(/\bcontent=(?:"([^"]*)"|'([^']*)')/i)?.slice(1).find((v) => v != null) ?? ''
  let title = decode((og || html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').replace(/\s+/g, ' ').trim())
  // Drop trailing site or author names: "Post | by Ann | Medium", "Post -- colah's blog", "Post \\ Anthropic".
  for (let i = 0; i < 3; i++) {
    const cut = title.match(/^(.{8,}?)\s+(?:\||--?|\u2013|\u2014|\\|\u00b7|\u2022|\u00bb)\s+([^|\\\u2013\u2014\u00b7\u2022\u00bb]{1,40})$/)
    if (!cut || /(?:^|\s)--?(?:\s|$)/.test(cut[2])) break
    title = cut[1].trim()
  }
  if (PLACEHOLDER.test(title)) return ''
  return title.slice(0, 300)
}
export async function pageTitle(link, ms = 4000) {
  try {
    const { res } = await fetchPublic(link, { 'user-agent': 'Mozilla/5.0 (compatible; StepwiseReader/1.0)', accept: 'text/html,*/*;q=0.5' }, ms)
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('html')) return ''
    if (+(res.headers.get('content-length') ?? 0) > MAX_BODY) return ''
    return titleFrom((await res.text()).slice(0, 300_000))
  } catch {
    return ''
  }
}
// The title for a saved link, for a learner with an access code or a Stepwise sign-in.
export async function handleTitle(body, accessCode, cookie, env, db) {
  const coded = env.STEPWISE_ACCESS_CODE && accessCode === env.STEPWISE_ACCESS_CODE
  if (!coded && !(await getSession(db, cookie))) return { status: 401, data: { error: 'Sign in or add your access code to name saved links.' } }
  const url = typeof body?.titleOf === 'string' && body.titleOf.length <= 2000 ? body.titleOf : ''
  let ok = false
  try { ok = /^https?:$/.test(new URL(url).protocol) } catch { ok = false }
  if (!ok) return { status: 400, data: { error: 'That doesn’t look like a valid link.' } }
  return { status: 200, data: { title: X_STATUS.test(url) ? '' : await pageTitle(url) } }
}

// X serves no post to servers, but its public embed (oEmbed) gives a post's
// text and links. A post that links to an article is read as that article; an
// X article or a long post needs the learner's browser (Dock's Send to Stepwise).
export const X_STATUS = /^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/\w+\/status\/\d+/i
const X_HOST = /(^|\.)(x|twitter)\.com$/i
export const X_MESSAGES = {
  x_article: 'That’s an X article, which X shows only to signed-in browsers. Open it and send it from Dock, or copy its text and paste it here.',
  x_long: 'X shows only the start of long posts to servers. Open it and send it from Dock, or copy its text and paste it here.',
  x_short: 'That X post is short and links to no article, so there’s nothing to distill. Paste a longer text, or send a thread from Dock.',
}
const xError = (code) => Object.assign(new Error(X_MESSAGES[code]), { status: 422, code })

export function parseOembed(html = '') {
  const body = html.match(/<p\b[^>]*>([\s\S]*?)<\/p>/i)?.[1] ?? ''
  const links = [...new Set([...body.matchAll(/href=["'](https:\/\/t\.co\/\w+)["']/gi)].map((m) => m[1]))]
  const text = decode(body.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')).replace(/[ \t]+/g, ' ').trim()
  return { text, links, cut: /…\s*(pic\.twitter\.com\/\w+|https:\/\/t\.co\/\w+)?\s*$/.test(text) }
}

async function readXPost(link) {
  const res = await fetch(`https://publish.twitter.com/oembed?omit_script=1&dnt=1&url=${encodeURIComponent(link.match(X_STATUS)[0])}`, { signal: AbortSignal.timeout(8000) }).catch(() => null)
  if (!res?.ok) throw xError('x_long')
  const embed = await res.json().catch(() => ({}))
  const post = parseOembed(embed.html)
  let article = false
  for (const short of post.links.slice(0, 4)) {
    const hop = await fetch(short, { redirect: 'manual', signal: AbortSignal.timeout(6000) }).catch(() => null)
    const to = hop?.headers.get('location')
    if (!to) continue
    const url = new URL(to, short)
    if (!X_HOST.test(url.hostname)) return { link: url.href, post: post.text, author: embed.author_name ?? '' }
    if (url.pathname.startsWith('/i/article/')) article = true
  }
  throw xError(article ? 'x_article' : post.cut ? 'x_long' : 'x_short')
}

export async function handleIngest(body, accessCode, env = process.env, store = cache) {
  if (env.STEPWISE_ACCESS_CODE && accessCode !== env.STEPWISE_ACCESS_CODE) return { status: 401, data: { error: 'Wrong or missing access code.' } }
  try {
    if (typeof body?.repo === 'string') {
      const gh = body.repo.length <= 2000 && parseGitHub(body.repo)
      if (!gh) return { status: 400, data: { error: 'That isn’t a link to a GitHub repository.' } }
      const keyOf = (ref) => createHash('sha256').update(`pack:${gh.owner}/${gh.repo}@${ref}:${gh.path}`).digest('hex')
      const hit = /^[0-9a-f]{40}$/.test(gh.ref) && (await store.get(keyOf(gh.ref)).catch(() => null))
      if (hit) return { status: 200, data: hit }
      const { res } = await fetchPublic(`https://github.com/${gh.owner}/${gh.repo}/archive/${gh.ref}.tar.gz`, { 'user-agent': 'StepwiseReader/1.0' }, 20000)
      if (!res.ok) return { status: 422, data: { error: res.status === 404 ? 'That repository wasn’t found, or it isn’t public.' : 'That repository couldn’t be downloaded.' } }
      const buf = +(res.headers.get('content-length') ?? 0) <= MAX_BODY ? Buffer.from(await res.arrayBuffer()) : null
      if (!buf || buf.length > MAX_BODY) return { status: 413, data: { error: 'That repository is over 25 MB.' } }
      const { commit, files } = untar(buf)
      const pack = buildPack(files, { url: `https://github.com/${gh.owner}/${gh.repo}`, owner: gh.owner, repo: gh.repo, ref: commit ?? gh.ref, path: gh.path })
      if (commit) await store.set(keyOf(commit), pack, { ttl: FETCH_TTL, name: 'stepwise exercise pack' }).catch(() => {})
      return { status: 200, data: pack }
    }
    if (typeof body?.html === 'string') {
      // A page captured in the learner's own browser (the Send to Stepwise
      // button), for sites that need a sign-in or block servers, such as X.
      if (body.html.length > MAX_CAPTURE) return { status: 413, data: { error: 'That page is too big to send. Select the article text and paste it instead.' } }
      const base = typeof body.url === 'string' && /^https?:\/\//.test(body.url) && body.url.length <= 2000 ? body.url : 'https://example.com/'
      const read = readPage(body.html, base)
      if (read.text.length < 200) return { status: 422, data: { error: 'Couldn’t find the article on that page. Open the post itself, wait for it to load, and send it again.' } }
      return { status: 200, data: { title: read.title || (typeof body.title === 'string' ? body.title.slice(0, 300) : '') || base, text: read.text } }
    }
    if (!env.ANTHROPIC_API_KEY) return { status: 500, data: { error: 'This Stepwise isn’t connected to an AI yet, so it can’t build exercises.' } }
    if (typeof body?.url === 'string') {
      let url
      try { url = new URL(body.url) } catch { return { status: 400, data: { error: 'That doesn’t look like a valid link.' } } }
      if (!['http:', 'https:'].includes(url.protocol) || body.url.length > 2000) return { status: 400, data: { error: 'Only http and https links can be fetched.' } }
      let link = url.href
      const key = createHash('sha256').update(link).digest('hex')
      const hit = await store.get(key).catch(() => null)
      if (hit) return { status: 200, data: hit }
      const via = X_STATUS.test(link) ? await readXPost(link) : null
      if (via) link = via.link
      let page = null
      try {
        const got = await fetchPublic(link, { 'user-agent': 'Mozilla/5.0 (compatible; StepwiseReader/1.0)', accept: 'text/html,application/pdf;q=0.9,*/*;q=0.5' }, 10000)
        const res = got.res
        link = got.link
        const type = res.headers.get('content-type') ?? ''
        const buf = res.ok && +(res.headers.get('content-length') ?? 0) <= MAX_BODY ? Buffer.from(await res.arrayBuffer()) : null
        if (buf && buf.length <= MAX_BODY && type.includes('pdf')) page = { title: link, pdf: buf.toString('base64') }
        else if (buf && buf.length <= MAX_BODY && (type.includes('html') || type.includes('text/plain'))) {
          const read = type.includes('html') ? readPage(buf.toString('utf8'), link) : { title: link, text: buf.toString('utf8') }
          if (read.text.length >= 500) page = { title: read.title || link, text: read.text, ...(read.partial && { partial: true }) }
        }
      } catch (e) {
        if (e.status === 400) throw e
      }
      if (!page) {
        const data = await anthropic(env, {
          max_tokens: 1024,
          tools: [{ type: 'web_fetch_20250910', name: 'web_fetch', max_uses: 1, max_content_tokens: 20000 }],
          messages: [{ role: 'user', content: `Use the web_fetch tool to fetch ${link}. Do not answer from memory. After fetching, reply with just the word done.` }],
        }, 'web-fetch-2025-09-10')
        const result = data.content.find((c) => c.type === 'web_fetch_tool_result')?.content
        if (!result) throw Object.assign(new Error('That page couldn’t be fetched.'), { status: 422 })
        if (result.type === 'web_fetch_tool_error') throw Object.assign(new Error(FETCH_ERRORS[result.error_code] || 'That page couldn’t be fetched.'), { status: 422 })
        const doc = result.content
        page = doc.source.type === 'text' ? { title: doc.title || link, text: doc.source.data } : { title: doc.title || link, pdf: doc.source.data }
      }
      if (via) page = { ...page, via: { url: url.href, post: via.post, author: via.author } }
      await store.set(key, page, { ttl: FETCH_TTL, name: 'stepwise fetched page' }).catch(() => {})
      return { status: 200, data: page }
    }
    const image = body?.image
    if (image && IMAGE_TYPES.includes(image.mediaType) && typeof image.data === 'string') {
      if (image.data.length * 0.75 > MAX_IMAGE_BYTES) return { status: 413, data: { error: 'That image is over 3 MB.' } }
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
      return { status: 200, data: { title: image.name || 'Image', text: data.content.map((c) => c.text ?? '').join('') } }
    }
    return { status: 400, data: { error: 'Send a url, or an image as { mediaType, data }.' } }
  } catch (e) {
    // Errors we raise ourselves carry a status and a line meant for the learner; anything else is a fault here, so say that plainly.
    if (e.status) return { status: e.status, data: { error: e.message, ...(e.code && { code: e.code }), ...(e.resetAt && { resetAt: e.resetAt }) } }
    console.error('[stepwise] reading a link failed:', e)
    return { status: 502, data: { error: 'Stepwise couldn’t read that page just now. Try again in a moment, or paste the post’s text.' } }
  }
}

// Saves a page to the signed-in learner's Reading, unread, from a browser
// extension (Dock's Send to Stepwise). It reads the page's own HTML when sent,
// stores at most READING_TEXT_MAX characters of it, and calls no model and
// fetches nothing: Stepwise reads the post only when the learner takes it in.
export async function handleSave(body, cookie, db) {
  const s = await getSession(db, cookie)
  if (!s) return { status: 401, data: { error: 'Sign in to Stepwise to save pages.' } }
  const url = typeof body?.url === 'string' && body.url.length <= 2000 ? body.url : ''
  let ok = false
  try { ok = /^https?:$/.test(new URL(url).protocol) } catch { ok = false }
  if (!ok) return { status: 400, data: { error: 'Only web pages can be saved.' } }
  if (typeof body.html === 'string' && body.html.length > MAX_CAPTURE) return { status: 413, data: { error: 'That page is too big to save.' } }
  let title = typeof body.title === 'string' ? body.title.trim().slice(0, 300) : ''
  let text = ''
  if (typeof body.html === 'string') {
    const read = readPage(body.html, url)
    if (read.text.length >= 200) { text = read.text.slice(0, READING_TEXT_MAX); title = title || read.title }
  }
  // A link sent by itself is named from its page's own title, when the page gives one.
  if (!title && !text && !X_STATUS.test(url)) title = await pageTitle(url)
  for (let attempt = 0; attempt < 3; attempt++) {
    const cur = await loadAccount(db, s.userId)
    const tracks = cur.tracks ?? []
    const had = findPost(tracks, url)
    const waiting = (list) => list.filter(isUnread).length
    // A link kept without its page (sent bare, or one that couldn't be read) takes the page when it's sent.
    const fill = had && text && isUnread(had) && !had.source && !had.away
    if (had && !fill) return { status: 200, data: { saved: false, title: had.title, waiting: waiting(tracks) } }
    const item = fill ? { ...filledIn(had, { title, text }), updatedAt: Date.now() } : unreadItem({ title: title || url, url, text })
    const next = fill ? tracks.map((t) => (t.id === had.id ? item : t)) : [item, ...tracks]
    const r = await saveAccount(db, s.userId, { version: cur.version ?? 0, tracks: next, deleted: cur.deleted ?? [], ...(cur.prefs && { prefs: cur.prefs }) })
    if (r.status === 200) return { status: 200, data: { saved: true, title: item.title, waiting: waiting(next) } }
    if (r.status !== 409) return r
  }
  return { status: 409, data: { error: 'Your library changed while saving. Send it again.' } }
}

let accounts
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only.' })
  const save = req.body?.save === true
  const naming = typeof req.body?.titleOf === 'string'
  const { status, data } = await safely(() => (save ? handleSave(req.body, req.headers.cookie ?? '', (accounts ??= sharedStore()))
    : naming ? handleTitle(req.body, req.headers['x-access-code'], req.headers.cookie ?? '', process.env, (accounts ??= sharedStore()))
      : handleIngest(req.body, req.headers['x-access-code'])), save ? 'saving a page' : naming ? 'naming a link' : 'reading a link')
  res.setHeader('cache-control', 'no-store')
  res.status(status).json(data)
}
