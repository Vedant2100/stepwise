import { ask } from './llm.js'
import { readLink } from './ingest.js'
import { digestPrompt, mapPrompt, system } from './prompts.js'

export const MAX_LINKS = 15
const PAGE_CHARS = 12_000
const norm = (s) => s.toLowerCase().replace(/\s+/g, ' ')

export const findUrls = (text) => [...new Set(text.match(/https?:\/\/[^\s<>"')\]]+/g) ?? [])].map((u) => u.replace(/[.,;:]+$/, ''))

// X posts are read through X's embed (see api/ingest.js), so they count.
const X_POST = /^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/\w+\/status\/\d+/i
const NOT_ARTICLES = /(colab\.research\.google\.com|(\/\/|\.)x\.com\b|twitter\.com|\/\/t\.co\/|youtube\.com|youtu\.be|linkedin\.com|ashbyhq\.com|greenhouse\.io|lever\.co|google\.com\/about\/careers|vscode\.dev|docs\.craft\.do|drawboard\.com|\/login\b)/i

// Notes typed or pasted beside a list of links (60 words or more), with the
// HTML entities some apps leave in pasted text turned back into characters.
export function notesFrom(text) {
  const t = text.replace(/&amp;/g, '&').replace(/&#39;|&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n\n').trim()
  return (t.match(/\S+/g) ?? []).length >= 60 ? t : ''
}

export function isReadingList(text) {
  const urls = findUrls(text).length
  const lines = text.split('\n').filter((l) => l.trim()).length
  return urls >= 2 && (urls >= lines * 0.3 || (urls >= 5 && text.length < 3000))
}

export function pickArticles(urls) {
  const seen = new Set()
  const unique = urls.filter((u) => {
    const url = new URL(u)
    url.hash = ''
    for (const k of [...url.searchParams.keys()]) if (k.startsWith('utm_')) url.searchParams.delete(k)
    const key = url.href.replace(/\/$/, '')
    return !seen.has(key) && seen.add(key)
  })
  const articles = unique.filter((u) => X_POST.test(u) || !NOT_ARTICLES.test(u))
  return { articles, skipped: unique.length - articles.length }
}

async function digest(page) {
  const text = page.text.slice(0, PAGE_CHARS)
  const d = await ask(system({ source: text }), `SOURCE:\n<<<\n${text}\n>>>\n\n${digestPrompt(page.title)}`, { variant: 0, model: 'haiku' })
  const points = (Array.isArray(d.points) ? d.points : [])
    .filter((p) => typeof p?.point === 'string' && typeof p.quote === 'string' && norm(text).includes(norm(p.quote)))
  return { title: page.title, url: page.url, summary: typeof d.summary === 'string' ? d.summary : '', points }
}

export async function readList(all) {
  const { articles: urls, skipped: notArticles } = pickArticles(all)
  if (!urls.length) throw new Error('None of those links look like articles (they’re notebooks, social posts, videos, job listings or logins), so there’s nothing to read.')
  const tried = urls.slice(0, MAX_LINKS)
  const results = await Promise.allSettled(tried.map((u) => readLink(u).then((p) => ({ ...p, url: u }))))
  const denied = results.find((r) => r.status === 'rejected' && r.reason?.status === 401)
  if (denied) throw denied.reason
  const pages = results.flatMap((r) => (r.status === 'fulfilled' && r.value.text?.trim() ? [r.value] : []))
  const failed = tried.filter((u, i) => results[i].status === 'rejected' || !results[i].value.text?.trim())
  if (!pages.length) throw new Error('None of those links could be opened. They may need a login or block automated access.')
  const digests = await Promise.all(pages.map(digest))
  const raw = await ask(system(), mapPrompt(digests), { variant: 0, long: true })
  const map = normalizeMap(raw, digests)
  const text = [bigPictureText(map, digests), ...digests.map((d) => `## ${d.title}\n${d.url}\n${d.summary}\n${d.points.map((p) => `- ${p.point} "${p.quote}"`).join('\n')}`)].filter(Boolean).join('\n\n')
  return {
    name: `${pages.length} posts`,
    text,
    pages: pages.map((p) => ({ title: p.title, url: p.url, text: p.text.slice(0, PAGE_CHARS) })),
    map,
    skipped: urls.length - tried.length,
    notArticles,
    failed,
  }
}

const str = (x) => (typeof x === 'string' ? x.trim() : '')

export function normalizeMap(raw, digests) {
  const n = digests.length
  const seen = new Set()
  const steps = (Array.isArray(raw?.steps) ? raw.steps : [])
    .filter((s) => Number.isInteger(s?.doc) && s.doc >= 0 && s.doc < n && !seen.has(s.doc) && seen.add(s.doc))
    .map((s) => ({ doc: s.doc, ideas: (Array.isArray(s.ideas) ? s.ideas : []).filter((x) => typeof x === 'string').slice(0, 3) }))
  for (let i = 0; i < n; i++) if (!seen.has(i)) steps.push({ doc: i, ideas: [] })
  const links = (Array.isArray(raw?.links) ? raw.links : []).filter((l) => Number.isInteger(l?.from) && Number.isInteger(l?.to) && l.from !== l.to && l.from < n && l.to < n && l.from >= 0 && l.to >= 0)
  const point = (id) => {
    const m = /^(\d+)\.(\d+)$/.exec(str(id))
    const p = m && digests[+m[1]]?.points[+m[2]]
    return p ? { doc: +m[1], quote: p.quote } : null
  }
  const themes = (Array.isArray(raw?.themes) ? raw.themes : [])
    .map((t) => {
      const ideas = (Array.isArray(t?.ideas) ? t.ideas : [])
        .map((x) => {
          const cited = new Set()
          const from = (Array.isArray(x?.from) ? x.from : []).map(point).filter((p) => p && !cited.has(p.quote) && cited.add(p.quote))
          return { name: str(x?.name), gist: str(x?.gist), split: str(x?.split), from }
        })
        .filter((x) => x.name && x.gist && x.from.length)
        .map((x) => ({ ...x, posts: new Set(x.from.map((p) => p.doc)).size }))
        .sort((a, b) => b.posts - a.posts)
      return { name: str(t?.name), ideas }
    })
    .filter((t) => t.name && t.ideas.length)
    .slice(0, 4)
  return { themes, steps, links, docs: digests.map(({ title, url, summary }) => ({ title, url, summary })) }
}

export function bigPictureText(map, digests) {
  if (!map.themes.length) return ''
  return `## The big picture across these posts\n${map.themes.map((t) => `### ${t.name}\n${t.ideas.map((x) => `- ${x.name}: ${x.gist}${x.split ? ` Posts differ: ${x.split}` : ''} (${x.from.map((p) => `${digests[p.doc].title}: "${p.quote}"`).join('; ')})`).join('\n')}`).join('\n')}`
}
