const GOLDEN = Math.PI * (3 - Math.sqrt(5))
export const NEAR = 0.42
export const RELATED = 0.31
const STRAIT = 11.5
const SPACING = 1.85
const ISLAND_GAP = 28
const TOUCH = 4.6

export const cosine = (a, b) => {
  let s = 0
  for (let i = 0; i < a.length; i++) s += a[i] * b[i]
  return s
}

export const ideaText = (x) => x.claim || [x.name, x.name, x.summary, x.quote].filter(Boolean).join('. ')

// A distillation isn't itself a document to cluster. Its ideas live on the
// island of the session, or beside a cited post for a manually made session.
// Placement and rendering must use the same grouping, even after regrouping.
export function islandForItem(isleOf) {
  const byId = new Map()
  const bySession = new Map()
  for (const island of isleOf.values()) {
    byId.set(island.id, island)
    if (island.session) bySession.set(island.session, island)
  }
  return (item) => {
    if (!item.sourceIds) return isleOf.get(item.trackId)
    return bySession.get(item.trackId) ?? byId.get(item.sourceIsland) ?? isleOf.get(item.sourceIds.find((id) => isleOf.has(id)))
  }
}

// Every item belongs to a group known before placing: a saved link or read
// post to its island (see islands.js), a goal's idea to its goal. Land of one
// group gathers near its most alike points; land of different groups never
// comes closer than APART, so coastlines always keep clear water between them.
// A new group starts across a strait scaled to its relatedness, or in open sea.
export const APART = 10.5

export function place(items, vectors, cache = {}, isleOf = new Map()) {
  const island = islandForItem(isleOf)
  const group = (it) => island(it)?.id ?? (it.post ? `post:${it.trackId}` : it.trackId)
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
  // Ideas placed under older tighter spacing that crowd another island are
  // re-placed so every island keeps open sea around its coast.
  const kept = items.map((it, i) => ({ it, i, had: cache[it.id] })).filter(({ it, had }) => had && (!it.post || had.isle === group(it)))
  for (const k of kept) {
    const crowded = placed.some((o) => o.g !== group(k.it) && Math.hypot(o.x - k.had.x, o.z - k.had.z) < APART)
    if (crowded) continue
    out[k.it.id] = k.had
    placed.push({ x: k.had.x, z: k.had.z, i: k.i, g: group(k.it) })
  }
  const sim = (i, p) => cosine(vectors[i], vectors[p.i])
  items.forEach((it, i) => {
    if (out[it.id]) return
    const g = group(it)
    const prev = it.after && placed.find((p) => items[p.i].id === it.after && p.g === g)
    const mine = placed.filter((p) => p.g === g)
    const scored = mine.map((p) => ({ p, s: sim(i, p) })).filter((x) => x.s >= NEAR).sort((a, b) => b.s - a.s).slice(0, 3)
    let x, z
    if (mine.length) {
      const anchors = scored.length || prev
        ? [...scored.map(({ p, s }) => ({ p, w: s })), ...(prev ? [{ p: prev, w: NEAR }] : [])]
        : mine.map((p) => ({ p, w: 1 }))
      const w = anchors.reduce((n, a) => n + a.w, 0)
      ;[x, z] = near(anchors.reduce((n, a) => n + a.p.x * a.w, 0) / w, anchors.reduce((n, a) => n + a.p.z * a.w, 0) / w, g)
    } else {
      // Compare against each existing island as a whole (average similarity) so
      // large islands don't magnetically attract unrelated topics.
      const byGroup = new Map()
      for (const p of placed) {
        let entry = byGroup.get(p.g)
        if (!entry) byGroup.set(p.g, (entry = { sx: 0, sz: 0, ss: 0, n: 0 }))
        entry.sx += p.x; entry.sz += p.z; entry.ss += sim(i, p); entry.n++
      }
      const kin = [...byGroup.values()]
        .map((e) => ({ x: e.sx / e.n, z: e.sz / e.n, s: e.ss / e.n }))
        .filter((e) => e.s >= RELATED)
        .sort((a, b) => b.s - a.s)
        .slice(0, 2)
      if (kin.length) {
        const w = kin.reduce((n, k) => n + k.s, 0)
        const ax = kin.reduce((n, k) => n + k.x * k.s, 0) / w, az = kin.reduce((n, k) => n + k.z * k.s, 0) / w
        const gap = STRAIT + Math.max(0, 0.7 - kin[0].s) * 16
        for (let k = 0; ; k++) {
          const r = gap + 0.9 * Math.sqrt(k)
          x = ax + r * Math.cos(k * GOLDEN)
          z = az + r * Math.sin(k * GOLDEN)
          if (placed.every((p) => Math.hypot(p.x - x, p.z - z) >= gap)) break
        }
      } else {
        for (;;) {
          const k = slot++
          const r = k === 0 ? 0 : ISLAND_GAP * Math.sqrt(k)
          x = r * Math.cos(k * GOLDEN)
          z = r * Math.sin(k * GOLDEN)
          if (placed.every((p) => Math.hypot(p.x - x, p.z - z) >= ISLAND_GAP * 0.82)) break
        }
      }
    }
    const spot = { x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100, ...(it.post && { isle: g }) }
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
