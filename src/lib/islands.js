
// Islands are the learner's saved links grouped by what they are about. The
// same small sentence model World uses gives each link a vector from its title
// and recurring terms from the article; links are then joined bottom-up, always the two groups
// whose links are most alike on average, until no two groups are alike enough
// (SAME). Average likeness, not the single closest pair, so one link that
// shares a word with two subjects can't chain them into one island.
// The result is stored with the learner's data, so every device and the
// scheduled pass see the same islands, and World draws them as they are.
export const ISLE_V = 2
export const SAME = 0.42
export const ISLES_MAX = 2000
const cosine = (a, b) => {
  let s = 0
  for (let i = 0; i < a.length; i++) s += a[i] * b[i]
  return s
}

// A recurring subject can break a near tie between otherwise similar posts.
// Never group unrelated pages solely on keyword overlap.
function similarity(vectors, docs, i, j) {
  const score = cosine(vectors[i], vectors[j])
  const shared = docs[i]?.topics?.some(word => docs[j]?.topics?.includes(word))
  return shared ? score + 0.08 * (1 - score) : score
}

export function cluster(vectors, same = SAME, docs = []) {
  const groups = vectors.map((_, i) => [i])
  const alive = new Set(groups.keys())
  // sim[a][b] is the average likeness between groups a and b.
  const sim = vectors.map((_, i) => vectors.map((_, j) => similarity(vectors, docs, i, j)))
  for (;;) {
    let best = -Infinity, ba = -1, bb = -1
    for (const a of alive) for (const b of alive) if (a < b && sim[a][b] > best) { best = sim[a][b]; ba = a; bb = b }
    if (ba < 0 || best < same) break
    const na = groups[ba].length, nb = groups[bb].length
    for (const c of alive) {
      if (c === ba || c === bb) continue
      const s = (sim[ba][c] * na + sim[bb][c] * nb) / (na + nb)
      sim[ba][c] = s
      sim[c][ba] = s
    }
    groups[ba] = [...groups[ba], ...groups[bb]]
    alive.delete(bb)
  }
  return [...alive].map((a) => groups[a].sort((x, y) => x - y)).sort((x, y) => x[0] - y[0])
}

// Words that say nothing about a subject, on top of ordinary English ones.
const STOP = new Set(`
a about above after again against all also am an and any are as at be because been before being below between both but by can could did do does doing down during each few for from further had has have having he her here hers him his how i if in into is it its itself just let me more most my no nor not now of off on once only or other our out over own same she should so some such than that the their them then there these they this those through to too under until up very was we were what when where which while who whom why will with would you your yours
across along among another anyone around away back become becomes best better big come comes even ever every first get gets getting give given go going good got great keep know last like little long look made make makes making many may might much must need needs never new next old one ones part people put really right said say says see seem set show since still take takes taking tell thing things think three today two use used uses using want way ways well work works year years yet
et al etc blog post posts article introducing introduction guide read reading thread notes note page via http https www com html part beginners basics overview update`.split(/\s+/).filter(Boolean))

// Put recurring terms ahead of the introduction so long articles still fit
// MiniLM's token limit. Strip image URLs and social wrappers from the input.
export function topicProfile(source, ideas = []) {
  const body = (source || '').replace(/!\[.*?\]\(.*?\)/g, '').replace(/\s+/g, ' ').trim()
  const counts = new Map()
  for (const term of body.toLowerCase().match(/[a-z][a-z-]{3,}/g) ?? []) {
    if (!STOP.has(term)) counts.set(term, (counts.get(term) ?? 0) + 1)
  }
  const terms = [...counts].filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([word]) => word)
  const text = [...terms, ...ideas.map(x => x.name), body || ideas.map(x => x.takeaway).join('. ')].filter(Boolean).join(' ').slice(0, 500)
  return { text, topics: terms.slice(0, 3).map(stem) }
}

const stem = (w) => (w.length > 4 && /[^s]s$/.test(w) && !/(ss|us|is)$/.test(w) ? w.slice(0, -1) : w)
// Content words of a text, each marked with whether it directly follows the
// previous content word (a stop word or punctuation in between breaks a phrase).
function words(text) {
  const out = []
  let joined = false
  for (const m of String(text ?? '').matchAll(/[A-Za-z][A-Za-z0-9-]*[A-Za-z0-9]|[A-Za-z]{2,}|[^\sA-Za-z]+/g)) {
    const w = m[0]
    if (!/^[A-Za-z]/.test(w)) { joined = false; continue }
    const k = stem(w.toLowerCase().replace(/-+/g, '-'))
    // Two-letter words count only as acronyms (RL, AI), never "et" or "al".
    if ((k.length < 3 && !/^[A-Z]{2}$/.test(w)) || STOP.has(k)) { joined = false; continue }
    out.push({ w, k, joined })
    joined = true
  }
  return out
}
// A term and how it reads: single words and two-word phrases from a title,
// and single words from the opening text, which count for less.
function terms(title, body) {
  const t = words(title)
  const out = new Map()
  const add = (k, show, weight) => { const was = out.get(k); out.set(k, { show: was?.show ?? show, weight: Math.max(was?.weight ?? 0, weight) }) }
  t.forEach((x, i) => {
    add(x.k, x.w, 2)
    if (t[i + 1]?.joined) add(`${x.k} ${t[i + 1].k}`, `${x.w} ${t[i + 1].w}`, 2.4)
  })
  for (const x of words(body)) add(x.k, x.w, 0.6)
  return out
}
const shown = (w) => ((/^[A-Z0-9-]+$/.test(w) && w.length <= 5) || /.[A-Z]/.test(w) ? w : w[0].toUpperCase() + w.slice(1).toLowerCase())
const display = (show) => show.split(' ').map((w, i) => (i === 0 ? shown(w) : /^[A-Z0-9-]+$/.test(w) && w.length <= 5 ? w : w.toLowerCase())).join(' ')

// A lone link's island is named for its link, without a subtitle after a
// colon or dash ("Enceladus: Exploring A Habitable Ocean World" is "Enceladus").
export function shortTitle(title = '') {
  const t = String(title).trim()
  const head = t.split(/\s*(?::|\s[-–—|]\s)\s*/)[0]
  return head && head !== t && /\p{L}{3,}/u.test(head) ? head : t
}

// A larger island is named for the one or two terms from its links' titles
// that at least two of their titles share and that set them apart from the
// learner's other links, so the name says what they are about, never one
// post's title; the opening text only weighs in.
export function nameIslands(groups, docs) {
  const all = docs.map((d) => terms(d.title, d.text))
  const df = new Map()
  for (const m of all) for (const k of m.keys()) df.set(k, (df.get(k) ?? 0) + 1)
  const N = docs.length
  const idf = (k) => Math.log((N + 1) / (df.get(k) + 0.5))
  return groups.map((g) => {
    if (g.length === 1) return shortTitle(docs[g[0]].title)
    const score = new Map()
    for (const i of g) {
      for (const [k, { show, weight }] of all[i]) {
        const s = score.get(k) ?? { show, n: 0, w: 0, titled: 0 }
        score.set(k, { show: weight >= 2 ? (s.titled ? s.show : show) : s.show, n: s.n + 1, w: s.w + weight, titled: s.titled + (weight >= 2 ? 1 : 0) })
      }
    }
    const ranked = [...score].filter(([, s]) => s.titled >= 2)
      .map(([k, s]) => ({ k, show: s.show, s: (s.w / g.length) * idf(k) * (k.includes(' ') ? 1.3 : 1) }))
      .sort((a, b) => b.s - a.s || a.k.localeCompare(b.k))
    // Links that share no title word are named for the first saved of them,
    // until their distillation names the island (server/distill-isles.js).
    if (!ranked.length) return shortTitle(docs[g[0]].title)
    const first = ranked[0]
    const parts = new Set(first.k.split(' '))
    const second = ranked.slice(1).find((r) => r.s >= first.s * 0.6 && !r.k.split(' ').some((w) => parts.has(w)))
    if (!second) return display(first.show)
    // Two words that stand together in a title read as that phrase ("Agent memory").
    const phrase = g.map((i) => all[i].get(`${first.k} ${second.k}`) ?? all[i].get(`${second.k} ${first.k}`)).find((x) => x?.weight >= 2)
    if (phrase) return display(phrase.show)
    return `${display(first.show)} and ${lower(second.show)}`
  })
}
// Acronyms and mixed-case names (RL, Agentic-RL) keep their capitals.
const lower = (show) => show.split(' ').map((w) => ((/^[A-Z0-9-]+$/.test(w) && w.length <= 5) || /.[A-Z]/.test(w) ? w : w.toLowerCase())).join(' ')

// docs: one per saved link, in the order they were saved: { trackId, title, text }.
// Each island's id is its oldest link's, so it keeps its id as links join it.
// An island that comes out of grouping again under the same id keeps its
// distillation and the name it took from it: the distillation is redone only
// when its links change (server/distill-isles.js), and its name with it.
export function makeIslands(docs, vectors, now = Date.now(), before = null) {
  const groups = cluster(vectors, SAME, docs)
  const names = nameIslands(groups, docs)
  // A split must not let one fragment overwrite a session spanning both.
  // Deleted sources, unlike sources moved to a sibling, can still be pruned.
  const live = new Set(docs.map(d => d.trackId))
  const old = (links) => (before?.list ?? []).filter(s => s.session && s.links.every(id => !live.has(id) || links.includes(id))).map((s) => ({ s, n: s.links.filter((id) => links.includes(id)).length })).filter((x) => x.n).sort((a, b) => b.n - a.n)[0]?.s
  const taken = new Set()
  const list = groups.map((g, k) => {
    const id = `isle-${docs[g[0]].trackId}`
    const links = g.map((i) => docs[i].trackId)
    const prev = old(links)
    const was = prev && !taken.has(prev.session) ? (taken.add(prev.session), prev) : null
    const kept = was ? { session: was.session, distilled: was.distilled, ...(was.named === 'model' && { name: was.name, named: 'model' }) } : {}
    return { id, name: names[k], links, ...kept }
  })
  return { v: ISLE_V, at: now, list }
}

// Stable islands: once islands exist, a newly saved link joins the island
// whose links are most like it on average, if alike enough (SAME), or starts
// an island of its own; a link that is gone leaves its island. Islands are only
// grouped afresh by the scheduled pass, so the map doesn't reshuffle on every
// save. An island that changed is named again, unless it took its name from
// its distillation.
export function addToIslands(islands, docs, vectors, now = Date.now()) {
  if (!islands?.list?.length || islands.v !== ISLE_V) return makeIslands(docs, vectors, now, islands)
  const at = new Map(docs.map((d, i) => [d.trackId, i]))
  const changed = new Set()
  let list = islands.list.map((s) => {
    const links = s.links.filter((id) => at.has(id))
    if (links.length !== s.links.length) changed.add(s.id)
    return { ...s, links }
  }).filter((s) => s.links.length)
  const on = new Set(list.flatMap((s) => s.links))
  for (const [i, d] of docs.entries()) {
    if (on.has(d.trackId)) continue
    const best = list.map((s) => ({ s, sim: s.links.reduce((n, id) => n + similarity(vectors, docs, i, at.get(id)), 0) / s.links.length })).sort((a, b) => b.sim - a.sim)[0]
    if (best && best.sim >= SAME) {
      list = list.map((s) => (s === best.s ? { ...s, links: [...s.links, d.trackId] } : s))
      changed.add(best.s.id)
    } else {
      list = [...list, { id: `isle-${d.trackId}`, name: '', links: [d.trackId] }]
      changed.add(`isle-${d.trackId}`)
    }
    on.add(d.trackId)
  }
  const names = nameIslands(list.map((s) => s.links.map((id) => at.get(id))), docs)
  list = list.map((s, k) => (changed.has(s.id) && s.named !== 'model' ? { ...s, name: names[k] } : s))
  return { v: ISLE_V, at: now, list }
}

// Which island each saved link is on, by track id.
export const islandOf = (islands) => new Map((islands?.list ?? []).flatMap((s) => s.links.map((id) => [id, s])))

// Stored islands are rebuilt when a saved link is on none of them, or a link on
// one is gone.
export function stale(islands, trackIds) {
  if (!islands || islands.v !== ISLE_V) return true
  const on = islandOf(islands)
  const ids = new Set(trackIds)
  return trackIds.some((id) => !on.has(id)) || [...on.keys()].some((id) => !ids.has(id))
}

export function validIslands(s) {
  if (!s || typeof s !== 'object' || ![1, ISLE_V].includes(s.v) || !Array.isArray(s.list)) return null
  const list = s.list.slice(0, ISLES_MAX).filter((x) => typeof x?.id === 'string' && x.id.length <= 220 && typeof x.name === 'string' && Array.isArray(x.links))
    .map((x) => ({
      id: x.id, name: x.name.slice(0, 160), links: x.links.filter((id) => typeof id === 'string' && id.length <= 200).slice(0, ISLES_MAX),
      // Set by the pass that distills islands ahead of time (server/distill-isles.js).
      ...(typeof x.session === 'string' && x.session.length <= 200 && { session: x.session }),
      ...(typeof x.distilled === 'string' && x.distilled.length <= 20_000 && { distilled: x.distilled }),
      ...(x.named === 'model' && { named: 'model' }),
      ...(Number.isFinite(x.failedAt) && { failedAt: x.failedAt }),
    }))
    .filter((x) => x.links.length)
  return { v: s.v, at: Number.isFinite(s.at) ? s.at : 0, list }
}

// Of two stored copies (two devices, or a device and the scheduled pass), the
// one made later; an island in it with the same links as in the other copy
// keeps the distillation the other copy knows of.
export function newerIslands(a, b) {
  const x = validIslands(a), y = validIslands(b)
  if (!x) return y
  if (!y) return x
  const [win, other] = y.at >= x.at ? [y, x] : [x, y]
  const known = new Map(other.list.filter((s) => s.session).map((s) => [islandKeyOf(s), s]))
  return { ...win, list: win.list.map((s) => {
    const o = !s.session && known.get(islandKeyOf(s))
    return o ? { ...s, session: o.session, distilled: o.distilled, ...(o.named === 'model' && { name: o.name, named: 'model' }) } : s
  }) }
}
const islandKeyOf = (s) => [...s.links].sort().join(',')
