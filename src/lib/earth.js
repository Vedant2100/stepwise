import { BKT, MASTERED, PASS } from './learner.js'
import { isReading, isTaken, isUnread, linkTitle } from './reading.js'
import { islands } from './semantic.js'
import { slug } from './ingestion.js'

const DAY = 86_400_000

export const LEVELS = [
  { name: 'Fog', earn: 'Add the posts' },
  { name: 'Outline', earn: 'Answer the predict questions' },
  { name: 'Gist', earn: 'Answer the recall questions' },
  { name: 'Detail', earn: 'Explain it back' },
  { name: 'Summit', earn: 'Solve a practice exercise' },
]
export const FOG = 0, OUTLINE = 1, GIST = 2, DETAIL = 3, SUMMIT = 4

const PRACTICE = new Set(['code', 'work', 'steps', 'readcode', 'sim', 'notebook', 'trace', 'sort', 'interview'])

export function earnedLevel(concept, log = []) {
  const passed = log.filter((l) => l.conceptId === concept.id && l.score >= PASS).map((l) => l.env)
  const touched = concept.attempts > 0 || concept.pL > BKT.init + 1e-9 || log.some((l) => l.conceptId === concept.id)
  if (concept.pL >= MASTERED && passed.some((e) => PRACTICE.has(e))) return SUMMIT
  if (concept.pL >= 0.8 || (concept.pL >= 0.5 && passed.includes('explain'))) return DETAIL
  if (concept.pL >= 0.5) return GIST
  return touched ? OUTLINE : FOG
}

export function levelOf(concept, log = [], now = Date.now()) {
  const earned = earnedLevel(concept, log)
  const review = concept.review
  if (!review || now <= review.due || earned === FOG) return { earned, level: earned, fading: false }
  const over = (now - review.due) / (Math.max(1, review.interval) * DAY)
  const level = Math.max(OUTLINE, earned - (over >= 1 ? 2 : 1))
  return { earned, level, fading: true, since: review.due }
}

const quiz = (q) => Array.isArray(q?.options) && q.options.length > 1 && Number.isInteger(q.answer)

function cardOf(x, idx) {
  if (!x || !quiz(x.predict) || !quiz(x.recall)) return null
  return { idx, predict: x.predict, recall: x.recall, excerpt: x.excerpt, takeaway: x.takeaway, gloss: x.gloss ?? '' }
}

// A saved link Stepwise hasn't read on its own is one point on the map, placed
// by its title and opening text, so it joins the island of posts like it the
// moment it's saved, and stays there once taken in with others. Reading it on
// its own puts its ideas there instead.
// A link saved with neither its page nor a real title (only its address, or
// "X post by" someone) has nothing to place it by, so it waits in Library until
// its page comes in.
const SAVED = (t) => (isUnread(t) || isTaken(t)) && Boolean(t.reading.url)
const ADDRESS = /^(https?:\/\/|www\.)|^[\w.-]+\.[a-z]{2,}(\/\S*)?$/i
const placeable = (t) => Boolean(t.source?.trim()) || (Boolean(t.title?.trim()) && t.title !== t.reading.url && !ADDRESS.test(t.title.trim()))
const LINK_TEXT = 600

export function worldItems(tracks, now = Date.now()) {
  return tracks
    .filter((t) => (isReading(t) ? t.reading.ideas.length || (SAVED(t) && placeable(t)) : t.concepts.length))
    .sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0))
    .flatMap((t) => {
      const read = t.reading?.ideas ?? []
      const ids = isReading(t) ? read.map((x, j) => `${t.id}:${slug(x.name, j)}`) : []
      const ideas = SAVED(t)
        ? [{ id: `${t.id}:link`, conceptId: null, link: true, taken: isTaken(t), name: linkTitle(t), summary: t.source.slice(0, LINK_TEXT), quote: '', prereqs: [], earned: FOG, level: FOG, fading: false, card: null }]
        : isReading(t)
        ? read.map((x, j) => ({
          id: ids[j], conceptId: null, name: x.name, summary: x.takeaway ?? '', quote: x.excerpt ?? '', prereqs: j ? [ids[j - 1]] : [],
          earned: FOG, level: FOG, fading: false, card: cardOf(x, j),
        }))
        : t.concepts.map((c, j) => ({
          id: `${t.id}:${c.id}`, conceptId: c.id, name: c.name, summary: c.summary ?? '', quote: c.quote ?? '', prereqs: c.prereqs.map((p) => `${t.id}:${p}`),
          pL: c.pL, due: c.review?.due ?? null, ...levelOf(c, t.log, now),
          card: read[j] && slug(read[j].name, j) === c.id ? cardOf(read[j], j) : null,
        }))
      const pages = (t.pages ?? []).map((p) => ({ url: p.url, text: p.text.toLowerCase().replace(/\s+/g, ' ') }))
      return ideas.map((x, j) => ({
        ...x,
        trackId: t.id,
        post: isReading(t),
        trackName: (SAVED(t) ? linkTitle(t) : t.title) || t.objective,
        url: t.reading?.url || (x.quote && pages.find((p) => p.text.includes(x.quote.toLowerCase().replace(/\s+/g, ' ')))?.url) || '',
        after: j ? ideas[j - 1].id : null,
      }))
    })
}

const REVEAL = 5

function finish(regions, ideas) {
  const known = ideas.filter((x) => x.level >= DETAIL)
  for (const x of ideas) {
    if (x.level !== FOG || x.link) continue
    const near = known.map((k) => ({ k, d: Math.hypot(k.x - x.x, k.z - x.z) })).filter((n) => n.d < REVEAL).sort((a, b) => a.d - b.d)[0]
    if (near) { x.revealed = true; x.headStart = near.k.name }
  }
  const byId = new Map(ideas.map((x) => [x.id, x]))
  const roads = ideas.flatMap((x) => x.prereqs.filter((p) => byId.has(p)).map((p) => ({ from: byId.get(p), to: x })))
  const frontier = (x) => (known.length ? Math.min(...known.map((k) => Math.hypot(k.x - x.x, k.z - x.z))) : 0)
  const fuzzy = ideas
    .filter((x) => !x.link && (x.fading || x.level < GIST))
    .map((x) => ({ x, d: frontier(x) }))
    .sort((a, b) => b.x.fading - a.x.fading || (a.x.due ?? Infinity) - (b.x.due ?? Infinity) || Boolean(b.x.revealed) - Boolean(a.x.revealed) || a.d - b.d || b.x.level - a.x.level)
    .map(({ x }) => x)
  return { regions, roads, ideas, fuzzy }
}

// An island of saved links, each from its own post, is named for the word
// most of their titles share, or simply counted, never after one of them.
const STOP = new Set('about after also from have into just more most only over than that their them then there these they this what when where which while with your'.split(' '))
function linksName(ideas) {
  const seen = new Map()
  for (const p of ideas) {
    const words = p.name.match(/[A-Za-z][A-Za-z-]{3,}/g) ?? []
    const mine = new Map(words.map((w, i) => [w.toLowerCase().replace(/s$/, ''), { w, at: i / words.length }]))
    for (const [k, { w, at }] of mine) {
      if (STOP.has(k)) continue
      const was = seen.get(k) ?? { w, n: 0, at: 0 }
      seen.set(k, { w: was.w, n: was.n + 1, at: was.at + at })
    }
  }
  // Ties go to the word that comes later in the titles, where English puts the thing itself.
  const best = [...seen.values()].sort((a, b) => b.n - a.n || b.at - a.at)[0]
  return best?.n > 1 ? best.w[0].toUpperCase() + best.w.slice(1).toLowerCase() : `${ideas.length} saved links`
}

// `summit` previews the world as if every idea were mastered: same land,
// every building at its highest resolution, nothing fading.
// An idea not placed yet (a goal added while the map is open) joins the map
// once placing it finishes; until then it is left off rather than breaking it.
export function buildWorld(tracks, places, now = Date.now(), { summit = false } = {}) {
  const items = worldItems(tracks, now).filter((x) => places[x.id])
  const placed = items.map((x) => ({ ...x, ...(summit && !x.link && { earned: SUMMIT, level: SUMMIT, fading: false, due: null }), x: places[x.id].x, z: places[x.id].z }))
  const regions = islands(placed).map((group) => {
    const ideas = group.map((i) => placed[i])
    const x = ideas.reduce((n, p) => n + p.x, 0) / ideas.length
    const z = ideas.reduce((n, p) => n + p.z, 0) / ideas.length
    const votes = new Map()
    for (const p of ideas) votes.set(p.trackName, (votes.get(p.trackName) ?? 0) + 1)
    // An island with a goal on it is that goal's; posts alone are named for what they share.
    const goals = new Map()
    for (const p of ideas) if (!p.post) goals.set(p.trackName, (goals.get(p.trackName) ?? 0) + 1)
    const [top, most] = [...(goals.size ? goals : votes)].sort((a, b) => b[1] - a[1])[0]
    const name = !goals.size && most === 1 && ideas.length > 1 && ideas.every((p) => p.link) ? linksName(ideas) : top
    const id = `island:${ideas[0].id}`
    const radius = Math.max(...ideas.map((p) => Math.hypot(p.x - x, p.z - z))) + 2.6
    for (const p of ideas) { p.island = id; p.islandName = name }
    return { id, name, x, z, radius, ideas, known: ideas.reduce((n, p) => n + p.level, 0) / (ideas.length * SUMMIT), tracks: votes.size }
  })
  return finish(regions, placed)
}
