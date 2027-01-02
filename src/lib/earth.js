import { BKT, MASTERED, PASS } from './learner.js'
import { isReading, isTaken, isUnread, linkTitle, postKey } from './reading.js'
import { islandOf, topicProfile } from './islands.js'
import { islandForItem } from './semantic.js'
import { introduced, nextCheckAt, knowledgeId, syncLearning } from './knowledge.js'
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

// On World, saved links are grouped into islands by what they are about
// (islands.js). A link Stepwise hasn't read on its own is one point, placed by
// its title and opening text; reading it on its own puts its ideas there
// instead. Each goal is land of its own, apart from the link islands.
// A link saved with neither its page nor a real title (only its address, or
// "X post by" someone) has nothing to group it by, so it waits in Library until
// its page comes in.
const SAVED = (t) => (isUnread(t) || isTaken(t)) && Boolean(t.reading.url)
const ADDRESS = /^(https?:\/\/|www\.)|^[\w.-]+\.[a-z]{2,}(\/\S*)?$/i
const placeable = (t) => Boolean(t.source?.trim()) || (Boolean(linkTitle(t)?.trim()) && !/^X post by /.test(linkTitle(t)) && !ADDRESS.test(linkTitle(t).trim()))
const onWorld = (t) => isReading(t) && !t.reading.many && (t.reading.ideas.length > 0 || (SAVED(t) && placeable(t)))
const LINK_TEXT = 600
const byAge = (a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0)

// What each saved link is grouped by: its title and opening text, or for a post
// already read, the ideas taken from it. Oldest first, so islands keep their ids.
export function islandDocs(tracks) {
  return tracks.filter(onWorld).sort(byAge).map((t) => ({
    trackId: t.id,
    title: ((SAVED(t) ? linkTitle(t) : t.title) || t.objective || '').replace(/^.*?on X: "(.+)" \/ X$/, '$1'),
    ...topicProfile(t.source, t.reading.ideas),
  }))
}

// Keep one point per idea, even when different distillations use different
// local ids. Share recall progress and keep the evidence from every session.
function consolidatedItems(tracks, now) {
  const sessions = tracks.filter((t) => t.reading?.many).sort(byAge)
  if (!sessions.length) return []
  const byUrl = new Map()
  for (const t of tracks.filter(onWorld)) {
    const key = postKey(t.reading.url)
    if (key) byUrl.set(key, t.id)
  }
  const points = new Map()
  for (const t of syncLearning(sessions)) {
    const many = t.reading.many
    const checks = new Map((many.checks ?? []).map((c) => [c.idea, c]))
    for (const [i, idea] of many.ideas.entries()) {
      const id = `knowledge:${knowledgeId(idea)}`
      if (!points.has(id)) points.set(id, { id, sourceIds: [], sources: [], sourceIsland: t.island })
      const point = points.get(id)
      for (const s of idea.sources ?? []) {
        const post = many.posts?.[s.post]
        if (!post) continue
        const sourceId = byUrl.get(postKey(post.url)) ?? post.trackId
        if (sourceId && !point.sourceIds.includes(sourceId)) point.sourceIds.push(sourceId)
        if (!point.sources.some((x) => x.url === post.url && x.quote === s.quote)) {
          point.sources.push({ title: post.title, url: post.url, quote: s.quote })
        }
      }
      if (idea.connection) point.connection = idea.connection
      // Prefer a session that actually teaches it over a duplicate marked known.
      if (point.trackId && (!point.skipped || idea.status === 'known')) continue
      const check = checks.get(idea.id)
      const attempts = check?.results ?? []
      const last = attempts.at(-1)
      const started = introduced(check)
      const due = nextCheckAt(check)
      const fading = due != null && due <= now
      const earned = !started ? FOG : !last?.ok ? OUTLINE : attempts.filter((r) => r.ok).length > 1 ? DETAIL : GIST
      Object.assign(point, {
        trackId: t.id, trackName: t.title, ideaId: idea.id, claim: idea.claim, post: true, prereqs: [],
        name: fading ? `Recall check ${i + 1}` : idea.claim, ready: !started && idea.status !== 'known',
        introducedAt: check?.introducedAt, attempts: attempts.length, skipped: idea.status === 'known', reviewDue: fading, earned, level: fading ? Math.max(OUTLINE, earned - 1) : earned,
        due, fading, since: fading ? due : null, missed: last?.ok === false,
      })
    }
  }
  return [...points.values()]
}

export function worldItems(tracks, now = Date.now()) {
  const items = tracks
    .filter((t) => (isReading(t) ? onWorld(t) : t.concepts.length))
    .sort(byAge)
    .flatMap((t) => {
      const read = t.reading?.ideas ?? []
      const ids = isReading(t) ? read.map((x, j) => `${t.id}:${slug(x.name, j)}`) : []
      const ideas = SAVED(t)
        ? [{ id: `${t.id}:link`, conceptId: null, link: true, taken: isTaken(t), name: linkTitle(t), summary: (t.source ?? '').slice(0, LINK_TEXT), quote: '', prereqs: [], earned: FOG, level: FOG, fading: false, card: null }]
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
  return items.concat(consolidatedItems(tracks, now))
}

const REVEAL = 5

function finish(regions, ideas, now) {
  const known = ideas.filter((x) => x.level >= DETAIL)
  for (const x of ideas) {
    if (x.level !== FOG || x.link || x.ideaId) continue
    const near = known.map((k) => ({ k, d: Math.hypot(k.x - x.x, k.z - x.z) })).filter((n) => n.d < REVEAL).sort((a, b) => a.d - b.d)[0]
    if (near) { x.revealed = true; x.headStart = near.k.name }
  }
  const byId = new Map(ideas.map((x) => [x.id, x]))
  const roads = ideas.flatMap((x) => x.prereqs.filter((p) => byId.has(p)).map((p) => ({ from: byId.get(p), to: x })))
  const frontier = (x) => (known.length ? Math.min(...known.map((k) => Math.hypot(k.x - x.x, k.z - x.z))) : 0)
  // Reserve the first few stops each day for reading without burying climbs.
  // A learner can always open more ideas directly from an island.
  const midnight = new Date(now).setHours(0, 0, 0, 0)
  const started = ideas.filter(x => x.ideaId && x.introducedAt >= midnight).length
  const daily = ideas.filter(x => x.ready && x.level === FOG)
    .sort((a, b) => Number(b.sourceIds.length > 1) - Number(a.sourceIds.length > 1))
    .slice(0, Math.max(0, 3 - started))
  const priority = x => x.fading ? 0 : daily.includes(x) ? 1 : 2
  const fuzzy = ideas
    .filter((x) => !x.link && (x.fading || (x.ideaId ? x.ready && x.level === FOG : x.level < GIST)))
    .map((x) => ({ x, d: frontier(x) }))
    .sort((a, b) => priority(a.x) - priority(b.x) || (a.x.due ?? Infinity) - (b.x.due ?? Infinity) || Boolean(b.x.revealed) - Boolean(a.x.revealed) || a.d - b.d || b.x.level - a.x.level)
    .map(({ x }) => x)
  return { regions, roads, ideas, fuzzy }
}

// `summit` previews the world as if every idea were mastered: same land,
// every building at its highest resolution, nothing fading.
// An idea not placed yet (a goal added while the map is open) joins the map
// once placing it finishes; until then it is left off rather than breaking it.
export function buildWorld(tracks, places, now = Date.now(), { summit = false, islands = null } = {}) {
  const items = worldItems(tracks, now).filter((x) => places[x.id])
  const placed = items.map((x) => ({ ...x, ...(summit && !x.link && { earned: SUMMIT, level: SUMMIT, fading: false, due: null }), x: places[x.id].x, z: places[x.id].z }))
  // Each stored island of saved links is one island on the map, under its own
  // name; each goal is one island, under the goal's name.
  const island = islandForItem(islandOf(islands))
  // An island's distillation counts only while its session is still there.
  const have = new Set(tracks.map((t) => t.id))
  const groups = new Map()
  for (const p of placed) {
    const s = island(p)
    const key = s?.id ?? (p.post ? `post:${p.trackId}` : `goal:${p.trackId}`)
    if (!groups.has(key)) groups.set(key, { key, name: s?.name ?? p.trackName, session: have.has(s?.session) ? s.session : undefined, ideas: [] })
    groups.get(key).ideas.push(p)
  }
  const regions = [...groups.values()].map(({ key, name, session, ideas }) => {
    const x = ideas.reduce((n, p) => n + p.x, 0) / ideas.length
    const z = ideas.reduce((n, p) => n + p.z, 0) / ideas.length
    const id = `island:${key}`
    const radius = Math.max(...ideas.map((p) => Math.hypot(p.x - x, p.z - z))) + 2.6
    for (const p of ideas) { p.island = id; p.islandName = name }
    return { id, name, x, z, radius, ...(session && { session }), ideas, known: ideas.reduce((n, p) => n + p.level, 0) / (ideas.length * SUMMIT), tracks: new Set(ideas.map((p) => p.trackId)).size }
  })
  return finish(regions, placed, now)
}
