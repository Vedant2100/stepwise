import { BKT, MASTERED, PASS } from './learner.js'
import { isReading } from './reading.js'
import { islands } from './semantic.js'

const DAY = 86_400_000
const GOLDEN = Math.PI * (3 - Math.sqrt(5))
const REGION_GAP = 20
const REGION_MAX = 8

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

function place(i, gap) {
  if (i === 0) return [0, 0]
  const r = gap * Math.sqrt(i)
  return [r * Math.cos(i * GOLDEN), r * Math.sin(i * GOLDEN)]
}

function sourceUrl(track, quote) {
  if (track.reading?.url) return track.reading.url
  if (!quote || !track.pages?.length) return ''
  const q = quote.toLowerCase().replace(/\s+/g, ' ')
  return track.pages.find((p) => p.text.toLowerCase().replace(/\s+/g, ' ').includes(q))?.url ?? ''
}

function ideasOf(track, now) {
  if (isReading(track)) {
    return (track.reading?.ideas ?? []).map((x, j) => ({
      id: `${track.id}:${j}`, conceptId: null, name: x.name, summary: x.takeaway ?? '', quote: x.excerpt ?? '', prereqs: j ? [`${track.id}:${j - 1}`] : [],
      earned: FOG, level: FOG, fading: false,
    }))
  }
  return track.concepts.map((c) => ({
    id: `${track.id}:${c.id}`, conceptId: c.id, name: c.name, summary: c.summary ?? '', quote: c.quote ?? '', prereqs: c.prereqs.map((p) => `${track.id}:${p}`),
    pL: c.pL, due: c.review?.due ?? null, ...levelOf(c, track.log, now),
  }))
}

const hasIdeas = (t) => (isReading(t) ? t.reading?.ideas?.length : t.concepts?.length)
const byAge = (tracks) => [...tracks].filter(hasIdeas).sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0))

export function worldItems(tracks, now = Date.now()) {
  return byAge(tracks).flatMap((t) => ideasOf(t, now).map((x, j, all) => ({ ...x, trackId: t.id, trackName: t.title || t.objective, url: sourceUrl(t, x.quote), after: j ? all[j - 1].id : null })))
}

function finish(regions, ideas) {
  const byId = new Map(ideas.map((x) => [x.id, x]))
  const roads = ideas.flatMap((x) => x.prereqs.filter((p) => byId.has(p)).map((p) => ({ from: byId.get(p), to: x })))
  const fuzzy = ideas.filter((x) => x.fading || x.level < GIST).sort((a, b) => b.fading - a.fading || (a.due ?? Infinity) - (b.due ?? Infinity) || a.level - b.level)
  return { regions, roads, ideas, fuzzy }
}

export function buildWorld(tracks, now = Date.now(), places = null) {
  if (places) return semanticWorld(tracks, now, places)
  const order = byAge(tracks)
  const regions = order.map((t, i) => {
    const raw = ideasOf(t, now)
    const radius = Math.min(REGION_MAX, 2.5 + 1.4 * Math.sqrt(raw.length))
    const spread = (radius - 1.2) / Math.sqrt(Math.max(1, raw.length))
    const [cx, cz] = place(i, REGION_GAP)
    const name = t.title || t.objective
    const ideas = raw.map((x, j) => {
      const r = spread * Math.sqrt(j + 0.5)
      return { ...x, trackId: t.id, island: t.id, islandName: name, url: sourceUrl(t, x.quote), x: cx + r * Math.cos(j * GOLDEN), z: cz + r * Math.sin(j * GOLDEN) }
    })
    const known = ideas.reduce((n, x) => n + x.level, 0) / (ideas.length * SUMMIT)
    return { id: t.id, name, x: cx, z: cz, radius, ideas, known }
  })
  return finish(regions, regions.flatMap((r) => r.ideas))
}

function semanticWorld(tracks, now, places) {
  const items = worldItems(tracks, now).filter((x) => places[x.id])
  const placed = items.map((x) => ({ ...x, x: places[x.id].x, z: places[x.id].z }))
  const regions = islands(placed).map((group) => {
    const ideas = group.map((i) => placed[i])
    const x = ideas.reduce((n, p) => n + p.x, 0) / ideas.length
    const z = ideas.reduce((n, p) => n + p.z, 0) / ideas.length
    const votes = new Map()
    for (const p of ideas) votes.set(p.trackName, (votes.get(p.trackName) ?? 0) + 1)
    const [name] = [...votes].sort((a, b) => b[1] - a[1])[0]
    const id = `island:${ideas[0].id}`
    const radius = Math.max(...ideas.map((p) => Math.hypot(p.x - x, p.z - z))) + 2.6
    for (const p of ideas) { p.island = id; p.islandName = name }
    return { id, name, x, z, radius, ideas, known: ideas.reduce((n, p) => n + p.level, 0) / (ideas.length * SUMMIT), tracks: votes.size }
  })
  return finish(regions, placed)
}
