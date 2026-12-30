import { ACCESS_KEY, failureText } from './llm.js'
import { packFigure } from './packfigures.js'

const MAX_FILE = 200_000_000
export const URL_RE = /https?:\/\/[^\s<>"')\]]+/

async function post(body) {
  const res = await fetch('/api/ingest', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-access-code': localStorage.getItem(ACCESS_KEY) ?? '' },
    body: JSON.stringify(body),
  }).catch(() => { throw Object.assign(new Error('You seem to be offline. Check your connection and try again.'), { status: 0 }) })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(failureText(data) || 'Couldn’t read that.'), { status: res.status, code: data.code })
  return data
}

async function pdfText(bytes, onProgress) {
  const pdfjs = await import('pdfjs-dist')
  pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  const doc = await pdfjs.getDocument({ data: bytes }).promise
  const pages = []
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i)
    pages.push((await page.getTextContent()).items.map((x) => x.str + (x.hasEOL ? '\n' : ' ')).join(''))
    onProgress?.(i / doc.numPages, `page ${i} of ${doc.numPages}`)
  }
  const text = pages.join('\n\n').trim()
  if (!text) throw new Error('That PDF has no text layer (it may be scanned). Take a screenshot of the pages and attach that instead.')
  return text
}

export async function readFile(file, onProgress) {
  if (file.size > MAX_FILE) throw new Error(`That file is ${Math.round(file.size / 1e6)} MB; the limit is 200 MB. Try a smaller part of it.`)
  const name = file.name || 'Pasted image'
  if (file.type.startsWith('image/')) {
    const img = await createImageBitmap(file)
    const scale = Math.min(1, 1600 / Math.max(img.width, img.height))
    const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * scale), height: Math.round(img.height * scale) })
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
    return post({ image: { mediaType: 'image/jpeg', data: canvas.toDataURL('image/jpeg', 0.85).split(',')[1], name } })
  }
  if (file.type === 'application/pdf' || name.endsWith('.pdf')) return { title: name, text: await pdfText(new Uint8Array(await file.arrayBuffer()), onProgress) }
  if (name.endsWith('.docx')) {
    const mammoth = await import('mammoth')
    return { title: name, text: (await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() })).value.trim() }
  }
  if (file.type === 'text/html' || /\.html?$/i.test(name)) return { title: name, text: htmlText(await file.text()) }
  if (file.type.startsWith('text/') || /\.(txt|md|markdown|csv|json)$/i.test(name)) return { title: name, text: await file.text() }
  throw new Error('Stepwise can read PDFs, Word (.docx), text and Markdown files, and images.')
}

const unescape = (s) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")

export function htmlLinks(html) {
  const out = []
  const seen = new Set()
  for (const m of html.matchAll(/<a\b[^>]*?\bhref\s*=\s*["'](https?:\/\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const url = unescape(m[1])
    if (seen.has(url)) continue
    seen.add(url)
    const title = unescape(m[2].replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim()
    out.push(title && title !== url ? `${title} - ${url}` : url)
  }
  return out
}

export function htmlText(html) {
  const links = htmlLinks(html)
  if (/NETSCAPE-Bookmark-file/i.test(html) || links.length >= 5) return links.join('\n')
  return unescape(html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim()
}

export function droppedLinks(data) {
  const list = data.getData('text/uri-list')
  const urls = list ? list.split(/\r?\n/).filter((l) => /^https?:\/\//.test(l.trim())) : []
  if (urls.length) return urls.map((u) => u.trim())
  return [...new Set(data.getData('text/plain').match(/https?:\/\/[^\s<>"')\]]+/g) ?? [])]
}

export const readCaptured = ({ html, url, title }) => post({ html, url, title })

export async function readLink(url) {
  const page = await post({ url })
  if (page.pdf) return { title: page.title, text: await pdfText(Uint8Array.from(atob(page.pdf), (c) => c.charCodeAt(0))) }
  return page
}


export const REPO_RE = /^https?:\/\/(?:www\.)?github\.com\/[\w.-]+\/[\w.-]+(?:\.git)?(?:\/tree\/[^\s]*)?\/?$/i

const packs = new Map()

export function readRepo(url) {
  if (!packs.has(url)) packs.set(url, post({ repo: url }).catch((e) => { packs.delete(url); throw e }))
  return packs.get(url)
}

const withoutHeader = (code) => code.replace(/^(?:[ \t]*#[^\n]*\n|[ \t]*\n)*/, '').replace(/^[rRuU]?("""|''')[\s\S]*?\1[ \t]*\n+/, '')

export async function packExercise(source, id) {
  const pack = await readRepo(`${source.url}/tree/${source.ref}${source.path ? `/${source.path}` : ''}`)
  const x = pack.exercises.find((e) => e.id === id)
  if (!x) throw new Error('That exercise is no longer in the repository.')
  const brief = [x.brief, packFigure(source, x)].filter(Boolean).join('\n\n')
  if (x.write) {
    return {
      title: x.title,
      section: x.section,
      difficulty: x.difficulty,
      brief,
      solution: x.files.solution.text,
      hints: x.hints,
      module: '',
      runtime: 'browser',
      needs: [],
      write: true,
    }
  }
  const testFile = x.files.tests.path.split('/').at(-1)
  return {
    title: x.title,
    brief,
    starter: withoutHeader(x.files.problem.text),
    reference: x.files.solution?.text ?? '',
    module: x.module,
    runtime: x.runtime,
    needs: x.needs,
    tests: x.tests.map((t) => ({ name: t.name, code: `__file__ = '/ex/${testFile}'\n__package__ = 'ex'\n${x.files.tests.text}\n${t.call}\n` })),
    hints: [],
  }
}

// A saved link's page title, looked up without reading the page; '' when there is none or no code or sign-in.
export async function fetchTitle(url) {
  try {
    const res = await fetch('/api/ingest?title', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-access-code': localStorage.getItem(ACCESS_KEY) ?? '' },
      body: JSON.stringify({ titleOf: url }),
    })
    return res.ok ? String((await res.json()).title ?? '') : ''
  } catch {
    return ''
  }
}
