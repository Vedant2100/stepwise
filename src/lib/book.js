// Long documents (up to about 300 pages). The whole text stays on this device; the climb is planned
// from a map of it (each section's heading and a short summary), and each step gets only the passages
// about its own concept. The map is built once, with Haiku, so a whole book costs cents, not dollars.

export const BOOK_MAX = 600_000 // characters, about 300 pages
export const SECTION = 6_000 // characters per section
const PER_CALL = 10 // sections summarized per model call
const PARALLEL = 3
const PASSAGES = 15_000 // characters of passages sent with each step, the same budget as a short source

// Cuts the text at the last paragraph break before each SECTION-sized stretch (or mid-text if there is
// none), so sections are slices of the original text; a short first line becomes the section's title.
export function sections(text) {
  const all = text.slice(0, BOOK_MAX)
  const out = []
  let start = 0
  while (start < all.length) {
    let end = Math.min(all.length, start + SECTION)
    if (end < all.length) {
      const brk = all.lastIndexOf('\n\n', end)
      if (brk > start + SECTION / 3) end = brk
    }
    const body = all.slice(start, end)
    const first = body.trim().split('\n')[0].trim()
    if (body.trim()) out.push({ title: first.length <= 80 && first.length >= 3 ? first : `Part ${out.length + 1}`, start, end })
    start = end
    while (all[start] === '\n') start++
  }
  return out
}

export const mapPrompt = (title, parts) => `These are consecutive sections of "${title}". For each, give a heading (use the section's own heading if it has one) and a summary of 1-2 sentences naming its main ideas, terms and results.
${parts.map((p, i) => `\nSECTION ${i + 1}:\n<<<\n${p}\n>>>`).join('')}
Return: {"sections":[{"title":"","summary":""}]} with exactly ${parts.length} entries, in order.`

// Builds the map; ask(system, prompt, share) is the app's model call. Reports progress as 0..1.
export async function buildMap(title, text, ask, onProgress = () => {}) {
  const secs = sections(text)
  const batches = []
  for (let i = 0; i < secs.length; i += PER_CALL) batches.push(secs.slice(i, i + PER_CALL))
  let done = 0
  const results = new Array(batches.length)
  let next = 0
  const worker = async () => {
    while (next < batches.length) {
      const b = next++
      const parts = batches[b].map((s) => text.slice(s.start, s.end))
      const r = await ask('You summarize documents faithfully and briefly. Reply with JSON only.', mapPrompt(title, parts), { variant: 0, model: 'haiku' })
      results[b] = batches[b].map((s, i) => ({ ...s, title: r?.sections?.[i]?.title?.trim() || s.title, summary: r?.sections?.[i]?.summary?.trim() || '' }))
      onProgress(++done / batches.length)
    }
  }
  await Promise.all(Array.from({ length: Math.min(PARALLEL, batches.length) }, worker))
  return results.flat()
}

// What planning sees: every section's heading and summary, in order.
export const mapText = (title, map) => `${title} (a long document, shown as a map of its ${map.length} sections)\n\n${map.map((s, i) => `${i + 1}. ${s.title}: ${s.summary}`).join('\n')}`

const words = (s = '') => s.toLowerCase().match(/[a-z0-9][a-z0-9-]{2,}/g) ?? []
const STOP = new Set('the and for with that this from are was were what how why which when into your their they them its has have not but can will using use used about over than then also each one two'.split(' '))

// Picks the sections most about this concept (its name, summary and quote matched against each
// section's map entry and text, rarer words counting more), then returns them in reading order.
export function passagesFor(text, map, concept, budget = PASSAGES) {
  const q = [...new Set(words(`${concept.name} ${concept.name} ${concept.summary ?? ''} ${concept.quote ?? ''}`).filter((w) => !STOP.has(w)))]
  if (!q.length) return ''
  const bodies = map.map((s) => `${s.title} ${s.summary} ${text.slice(s.start, s.end)}`.toLowerCase())
  const idf = Object.fromEntries(q.map((w) => [w, Math.log(1 + map.length / (1 + bodies.filter((b) => b.includes(w)).length))]))
  const scored = map.map((s, i) => ({ i, score: q.reduce((n, w) => n + (bodies[i].includes(w) ? idf[w] * (1 + Math.log(1 + bodies[i].split(w).length - 1)) : 0), 0) }))
  const picked = []
  let used = 0
  for (const { i, score } of scored.sort((a, b) => b.score - a.score)) {
    if (score <= 0) break
    const len = map[i].end - map[i].start
    if (used + len > budget) continue
    picked.push(i)
    used += len
  }
  return picked.sort((a, b) => a - b).map((i) => `[${map[i].title}]\n${text.slice(map[i].start, map[i].end)}`).join('\n\n')
}

// The full text lives on this device only (it can be far bigger than what syncs).
const DB = 'stepwise-books'
const open = () => new Promise((res, rej) => {
  const r = indexedDB.open(DB, 1)
  r.onupgradeneeded = () => r.result.createObjectStore('text')
  r.onsuccess = () => res(r.result)
  r.onerror = () => rej(r.error)
})
const texts = new Map()
export const bookText = (id) => texts.get(id) ?? null
export async function saveBook(id, text) {
  texts.set(id, text)
  try {
    const db = await open()
    await new Promise((res, rej) => { const t = db.transaction('text', 'readwrite'); t.objectStore('text').put(text, id); t.oncomplete = res; t.onerror = () => rej(t.error) })
  } catch { /* private browsing: the text stays for this visit only */ }
}
export async function loadBooks(ids) {
  try {
    const db = await open()
    await Promise.all(ids.filter((id) => !texts.has(id)).map((id) => new Promise((res) => {
      const r = db.transaction('text').objectStore('text').get(id)
      r.onsuccess = () => { if (r.result) texts.set(id, r.result); res() }
      r.onerror = () => res()
    })))
  } catch { /* no storage: steps fall back to the map */ }
}
