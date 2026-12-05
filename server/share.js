import { randomBytes } from 'node:crypto'
import { TASK_TYPES } from '../src/lib/planner.js'

const TTL = 60 * 60 * 24 * 365
const LINKS_PER_IP_PER_HOUR = 20
const ID = /^[A-Za-z0-9]{10}$/
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'

const str = (v, max) => typeof v === 'string' && v.trim() && v.length <= max
const newId = () => [...randomBytes(10)].map((b) => ALPHABET[b % ALPHABET.length]).join('')

// Rebuilds the snapshot from whitelisted fields only, so nothing else a client sends gets published.
export function cleanShare(body) {
  const { title, objective, concepts, startedAt } = body ?? {}
  if (!str(title, 200) || !str(objective, 500) || !Array.isArray(concepts) || !concepts.length || concepts.length > 40) return null
  const ids = new Set(concepts.map((c) => c?.id))
  const out = []
  for (const c of concepts) {
    if (!str(c?.id, 80) || !str(c.name, 200) || !TASK_TYPES.includes(c.type) || (c.summary != null && typeof c.summary !== 'string')) return null
    if (!Array.isArray(c.prereqs) || !c.prereqs.every((p) => ids.has(p)) || !(c.pL >= 0 && c.pL <= 1)) return null
    out.push({ id: c.id, name: c.name, type: c.type, summary: (c.summary ?? '').slice(0, 1000), prereqs: c.prereqs, pL: Math.round(c.pL * 100) / 100 })
  }
  return { title, objective, concepts: out, startedAt: Number.isFinite(startedAt) ? startedAt : null, sharedAt: Date.now() }
}

const CATALOG = 'climbs:catalog'
const CATALOG_MAX = 500
const STATS = ['start', 'finish']
const count = async (store, k) => Number((await store.get(k)) ?? 0)

// Finishing counts for more than starting, and a few starts with no finishes don't sink a climb.
export const rank = (c) => (c.finished + 1) / (c.started + 3)

async function addToCatalog(store, entry) {
  for (let i = 0; i < 5; i++) {
    const cur = (await store.get(CATALOG)) ?? { version: 0, items: [] }
    const items = [entry, ...cur.items.filter((x) => x.id !== entry.id)].slice(0, CATALOG_MAX)
    if (await store.swapIfVersion(CATALOG, cur.version, { version: cur.version + 1, items })) return true
  }
  return false
}

// The list with its counts is cached for a minute, so opening Climbs is one read, not two per climb.
export async function listClimbs(store) {
  const hit = await store.get('climbs:list')
  if (hit) return hit
  const { items = [] } = (await store.get(CATALOG)) ?? {}
  const withStats = await Promise.all(items.map(async (x) => ({ ...x, started: await count(store, `climbstat:${x.id}:start`), finished: await count(store, `climbstat:${x.id}:finish`) })))
  const sorted = withStats.sort((a, b) => rank(b) - rank(a) || b.publishedAt - a.publishedAt)
  await store.set('climbs:list', sorted, { ttl: 60 })
  return sorted
}

// One start and one finish per network per climb, so refreshing a page doesn't inflate the counts.
async function recordStat(store, id, stat, ip) {
  const snap = await store.get(`share:${id}`)
  if (!snap?.listed) return { status: 404, data: { error: 'That climb isn’t listed.' } }
  if (await store.set(`climbstat:${id}:${stat}:${ip || 'unknown'}`, 1, { ttl: TTL, nx: true })) {
    await store.incr(`climbstat:${id}:${stat}`)
    await store.del('climbs:list')
  }
  return { status: 200, data: { ok: true } }
}

export async function handleShare({ method, body, query, ip }, store) {
  if (method === 'GET' && query?.list) return { status: 200, data: { climbs: await listClimbs(store) } }
  if (method === 'POST' && query?.stat) {
    if (!ID.test(query.id ?? '') || !STATS.includes(query.stat)) return { status: 400, data: { error: 'Bad request.' } }
    return recordStat(store, query.id, query.stat, ip)
  }
  if (method === 'GET') {
    const id = query?.id
    if (!ID.test(id ?? '')) return { status: 400, data: { error: 'Bad link.' } }
    const snap = await store.get(`share:${id}`)
    return snap ? { status: 200, data: snap } : { status: 404, data: { error: 'This climb isn’t available. The link may be wrong or it may have expired.' } }
  }
  if (method !== 'POST') return { status: 405, data: { error: 'GET or POST only.' } }
  const snap = cleanShare(body)
  if (!snap) return { status: 400, data: { error: 'That climb can’t be shared.' } }
  const listed = body.publish === true
  if (listed) snap.listed = true
  if (JSON.stringify(snap).length > 60_000) return { status: 413, data: { error: 'That climb is too large to share.' } }
  if ((await store.incr(`sharerl:${ip || 'unknown'}`, 3600)) > LINKS_PER_IP_PER_HOUR) return { status: 429, data: { error: 'Too many links in the last hour. Try again later.' } }
  for (let i = 0; i < 3; i++) {
    const id = newId()
    if (!(await store.set(`share:${id}`, snap, { ...(!listed && { ttl: TTL }), nx: true }))) continue
    if (listed) await store.del('climbs:list')
    if (listed && !(await addToCatalog(store, { id, title: snap.title, objective: snap.objective, steps: snap.concepts.length, publishedAt: snap.sharedAt }))) return { status: 503, data: { error: 'Your link works, but the Climbs page is busy. Try publishing again in a moment.' } }
    return { status: 200, data: { id } }
  }
  return { status: 500, data: { error: 'Couldn’t create a link. Try again.' } }
}
