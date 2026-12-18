import { randomBytes } from 'node:crypto'
import { ENVIRONMENTS, TASK_TYPES, envFor } from '../src/lib/planner.js'
import { normalizeReps } from '../src/lib/reps.js'
import { cleanSeededExercise } from '../src/lib/schemas.js'

const TTL = 60 * 60 * 24 * 365
const LINKS_PER_IP_PER_HOUR = 20
const ID = /^[A-Za-z0-9]{10}$/
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'

const str = (v, max) => typeof v === 'string' && v.trim() && v.length <= max
export const MAX_STEPS = 40
export const MAX_PACK_STEPS = 300
const NAME = /^[A-Za-z0-9_.-]{1,100}$/

// A climb imported from GitHub keeps a pointer to its repo, so copies load
// the same exercises and tests instead of having the model write new ones.
export function cleanPack(pack) {
  if (!pack || typeof pack !== 'object') return null
  const { url, owner, repo, ref, path = '' } = pack
  if (!NAME.test(owner ?? '') || !NAME.test(repo ?? '') || url !== `https://github.com/${owner}/${repo}`) return null
  if (!/^[0-9a-f]{40}$/.test(ref ?? '')) return null
  if (typeof path !== 'string' || path.length > 300 || !/^[A-Za-z0-9_./ -]*$/.test(path) || path.split('/').includes('..')) return null
  return { url, owner, repo, ref, path }
}

export function cleanShare(body) {
  const { title, objective, concepts, startedAt, seeded, seededReps, pack } = body ?? {}
  const cleanPackRef = pack == null ? null : cleanPack(pack)
  if (pack != null && !cleanPackRef) return null
  const most = cleanPackRef ? MAX_PACK_STEPS : MAX_STEPS
  if (!str(title, 200) || !str(objective, 500) || !Array.isArray(concepts) || !concepts.length || concepts.length > most) return null
  const ids = new Set(concepts.map((c) => c?.id))
  const byId = new Map()
  const out = []
  for (const c of concepts) {
    if (!str(c?.id, 80) || !str(c.name, 200) || !TASK_TYPES.includes(c.type) || (c.summary != null && typeof c.summary !== 'string')) return null
    if (!Array.isArray(c.prereqs) || !c.prereqs.every((p) => ids.has(p)) || !(c.pL >= 0 && c.pL <= 1)) return null
    const envs = Array.isArray(c.envs) ? c.envs.filter((e) => typeof e === 'string' && e in ENVIRONMENTS).slice(0, 3) : null
    const clean = { id: c.id, name: c.name, type: c.type, summary: (c.summary ?? '').slice(0, 1000), ...(envs?.length ? { envs } : {}), prereqs: c.prereqs, pL: Math.round(c.pL * 100) / 100 }
    byId.set(c.id, clean)
    out.push(clean)
  }
  let cleanSeeded = null
  if (seeded != null) {
    if (typeof seeded !== 'object' || Array.isArray(seeded)) return null
    cleanSeeded = {}
    for (const [cid, raw] of Object.entries(seeded)) {
      const concept = byId.get(cid)
      if (!concept) return null
      const env = typeof raw?.env === 'string' && raw.env in ENVIRONMENTS ? raw.env : envFor(concept.type)
      const cleaned = cleanSeededExercise(env, raw)
      if (!cleaned) return null
      cleanSeeded[cid] = cleaned
    }
    if (!Object.keys(cleanSeeded).length) cleanSeeded = null
  }
  let cleanReps = null
  if (seededReps != null) {
    if (!Array.isArray(seededReps)) return null
    cleanReps = normalizeReps({ items: seededReps }, out, () => 0.5)
    if (!cleanReps.length) return null
  }
  return { title, objective, concepts: out, ...(cleanPackRef ? { pack: cleanPackRef } : {}), ...(cleanSeeded ? { seeded: cleanSeeded } : {}), ...(cleanReps ? { seededReps: cleanReps } : {}), startedAt: Number.isFinite(startedAt) ? startedAt : null, sharedAt: Date.now() }
}

const CATALOG = 'climbs:catalog'
const CATALOG_MAX = 500
const STATS = ['start', 'finish']
const count = async (store, k) => Number((await store.get(k)) ?? 0)

export const rank = (c) => (c.finished + 1) / (c.started + 3)

export async function listClimbs(store) {
  const hit = await store.get('climbs:list')
  if (hit) return hit
  const { items = [] } = (await store.get(CATALOG)) ?? {}
  const withStats = await Promise.all(items.map(async (x) => ({ ...x, started: await count(store, `climbstat:${x.id}:start`), finished: await count(store, `climbstat:${x.id}:finish`) })))
  const sorted = withStats.sort((a, b) => rank(b) - rank(a) || b.publishedAt - a.publishedAt)
  await store.set('climbs:list', sorted, { ttl: 60 })
  return sorted
}

export async function handleShare({ method, body, query, ip }, store) {
  if (method === 'GET' && query?.list) return { status: 200, data: { climbs: await listClimbs(store) } }
  if (method === 'POST' && query?.stat) {
    if (!ID.test(query.id ?? '') || !STATS.includes(query.stat)) return { status: 400, data: { error: 'Bad request.' } }
    const { id, stat } = query
    if (!(await store.get(`share:${id}`))?.listed) return { status: 404, data: { error: 'That climb isn’t listed.' } }
    if (await store.set(`climbstat:${id}:${stat}:${ip || 'unknown'}`, 1, { ttl: TTL, nx: true })) {
      await store.incr(`climbstat:${id}:${stat}`)
      await store.del('climbs:list')
    }
    return { status: 200, data: { ok: true } }
  }
  if (method === 'GET') {
    const id = query?.id
    if (!ID.test(id ?? '')) return { status: 400, data: { error: 'Bad link.' } }
    const snap = await store.get(`share:${id}`)
    return snap ? { status: 200, data: snap } : { status: 404, data: { error: 'This climb isn’t available. The link may be wrong or it may have expired.' } }
  }
  if (method !== 'POST') return { status: 405, data: { error: 'GET or POST only.' } }
  const steps = Array.isArray(body?.concepts) ? body.concepts.length : 0
  const most = body?.pack != null ? MAX_PACK_STEPS : MAX_STEPS
  if (steps > most) return { status: 400, data: { error: `That climb has ${steps} steps, and a shared climb can have at most ${most}.` } }
  const snap = cleanShare(body)
  if (!snap) return { status: 400, data: { error: 'That climb can’t be shared.' } }
  const listed = body.publish === true
  if (listed) snap.listed = true
  const maxBytes = snap.seeded || snap.pack ? 250_000 : 60_000
  if (JSON.stringify(snap).length > maxBytes) return { status: 413, data: { error: 'That climb is too large to share.' } }
  if ((await store.incr(`sharerl:${ip || 'unknown'}`, 3600)) > LINKS_PER_IP_PER_HOUR) return { status: 429, data: { error: 'Too many links in the last hour. Try again later.' } }
  for (let i = 0; i < 3; i++) {
    const id = [...randomBytes(10)].map((b) => ALPHABET[b % ALPHABET.length]).join('')
    if (!(await store.set(`share:${id}`, snap, { ...(!listed && { ttl: TTL }), nx: true }))) continue
    if (!listed) return { status: 200, data: { id } }
    await store.del('climbs:list')
    const entry = { id, title: snap.title, objective: snap.objective, steps: snap.concepts.length, publishedAt: snap.sharedAt }
    let added = false
    for (let j = 0; j < 5 && !added; j++) {
      const cur = (await store.get(CATALOG)) ?? { version: 0, items: [] }
      added = await store.swapIfVersion(CATALOG, cur.version, { version: cur.version + 1, items: [entry, ...cur.items.filter((x) => x.id !== id)].slice(0, CATALOG_MAX) })
    }
    if (!added) return { status: 503, data: { error: 'Your link works, but the Climbs page is busy. Try publishing again in a moment.' } }
    return { status: 200, data: { id } }
  }
  return { status: 500, data: { error: 'Couldn’t create a link. Try again.' } }
}
