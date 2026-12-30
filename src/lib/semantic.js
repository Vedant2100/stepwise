import { PLACE_V } from './storage.js'
const GOLDEN = Math.PI * (3 - Math.sqrt(5))
export const NEAR = 0.42
export const RELATED = 0.3
const STRAIT = 6.5
const SPACING = 1.7
const ISLAND_GAP = 18
const TOUCH = 4.6

export const cosine = (a, b) => {
  let s = 0
  for (let i = 0; i < a.length; i++) s += a[i] * b[i]
  return s
}

export const ideaText = (x) => [x.name, x.name, x.summary, x.quote].filter(Boolean).join('. ')

// Each goal (a climb) is one island of its own ideas. Ideas from posts, read
// or only saved, gather with posts like them first, and otherwise join a goal's
// island only when they are clearly about that goal: their best match there
// clears JOIN and their three best matches clear JOIN_MEAN on average. A single shared word
// ("regions", "duplicate") scores up to about 0.48 on this small model, so one
// match is never enough. Land of different islands never comes closer than
// APART, so touching land is always one island.
export const JOIN = 0.5
export const JOIN_MEAN = 0.42
export const APART = TOUCH + 1.4

const top = (scores, k = 3) => scores.sort((a, b) => b - a).slice(0, k)
const mean = (xs) => xs.reduce((n, x) => n + x, 0) / (xs.length || 1)

export function place(items, vectors, cache = {}) {
  const out = {}
  const placed = []
  const free = (x, z, g) => placed.every((p) => Math.hypot(p.x - x, p.z - z) >= (p.g === g ? SPACING : APART))
  let slot = 0
  const near = (ax, az, g) => {
    for (let k = 0; ; k++) {
      const r = k === 0 ? 0 : SPACING * (0.9 + 0.45 * Math.sqrt(k))
      const x = ax + r * Math.cos(k * GOLDEN), z = az + r * Math.sin(k * GOLDEN)
      if (free(x, z, g)) return [x, z]
    }
  }
  // Land already given keeps its island: a goal's idea its goal, anything else
  // the island it touches.
  const kept = items.map((it, i) => (cache[it.id] ? { ...cache[it.id], i } : null)).filter(Boolean)
  for (const group of islands(kept)) {
    const goals = group.map((k) => kept[k]).filter((p) => !items[p.i].post)
    const counts = new Map()
    for (const p of goals) counts.set(items[p.i].trackId, (counts.get(items[p.i].trackId) ?? 0) + 1)
    const home = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? `post:${items[kept[group[0]].i].trackId}`
    for (const k of group) {
      const p = kept[k]
      placed.push({ x: p.x, z: p.z, i: p.i, g: items[p.i].post ? home : items[p.i].trackId })
      out[items[p.i].id] = cache[items[p.i].id]
    }
  }
  const sim = (i, p) => cosine(vectors[i], vectors[p.i])
  items.forEach((it, i) => {
    if (out[it.id]) return
    const prev = it.after && placed.find((p) => items[p.i].id === it.after)
    let g = prev?.g
    if (!g && !it.post) g = it.trackId
    if (!g) {
      // A post's first idea, or a saved link: posts like it, else a goal it is clearly about.
      const goals = new Map()
      for (const p of placed) if (!items[p.i].post) goals.set(p.g, [...(goals.get(p.g) ?? []), sim(i, p)])
      const goal = [...goals].map(([k, s]) => ({ k, s: top(s) })).filter(({ s }) => s[0] >= JOIN && mean(s) >= JOIN_MEAN).sort((a, b) => mean(b.s) - mean(a.s))[0]
      const post = placed.filter((p) => items[p.i].post).map((p) => ({ p, s: sim(i, p) })).filter((x) => x.s >= NEAR).sort((a, b) => b.s - a.s)[0]
      g = post?.p.g ?? goal?.k ?? `post:${it.trackId}`
    }
    const mine = placed.filter((p) => p.g === g)
    const scored = mine.map((p) => ({ p, s: sim(i, p) })).filter((x) => x.s >= NEAR).sort((a, b) => b.s - a.s).slice(0, 3)
    let x, z
    if (scored.length || prev || mine.length) {
      const anchors = scored.length || prev
        ? [...scored.map(({ p, s }) => ({ p, w: s })), ...(prev ? [{ p: prev, w: NEAR }] : [])]
        : mine.map((p) => ({ p, w: 1 }))
      const w = anchors.reduce((n, a) => n + a.w, 0)
      ;[x, z] = near(anchors.reduce((n, a) => n + a.p.x * a.w, 0) / w, anchors.reduce((n, a) => n + a.p.z * a.w, 0) / w, g)
    } else {
      // A new island: across a strait from related land, or out in open water.
      const kin = placed.map((p) => ({ p, s: sim(i, p) })).filter((x) => x.s >= RELATED).sort((a, b) => b.s - a.s).slice(0, 3)
      if (kin.length) {
        const w = kin.reduce((n, k) => n + k.s, 0)
        const ax = kin.reduce((n, k) => n + k.p.x * k.s, 0) / w, az = kin.reduce((n, k) => n + k.p.z * k.s, 0) / w
        for (let k = 0; ; k++) {
          const r = STRAIT + 0.6 * Math.sqrt(k)
          x = ax + r * Math.cos(k * GOLDEN)
          z = az + r * Math.sin(k * GOLDEN)
          if (placed.every((p) => Math.hypot(p.x - x, p.z - z) >= STRAIT)) break
        }
      } else {
        for (;;) {
          const k = slot++
          const r = k === 0 ? 0 : ISLAND_GAP * Math.sqrt(k)
          x = r * Math.cos(k * GOLDEN)
          z = r * Math.sin(k * GOLDEN)
          if (placed.every((p) => Math.hypot(p.x - x, p.z - z) >= ISLAND_GAP * 0.7)) break
        }
      }
    }
    const spot = { x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100, v: PLACE_V }
    out[it.id] = spot
    placed.push({ ...spot, i, g })
  })
  return out
}

export function islands(points) {
  const parent = points.map((_, i) => i)
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])))
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      if (Math.hypot(points[i].x - points[j].x, points[i].z - points[j].z) < TOUCH) parent[find(i)] = find(j)
    }
  }
  const groups = new Map()
  points.forEach((p, i) => { const r = find(i); groups.set(r, [...(groups.get(r) ?? []), i]) })
  return [...groups.values()]
}
