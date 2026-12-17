const GOLDEN = Math.PI * (3 - Math.sqrt(5))
export const NEAR = 0.42
const SPACING = 1.7
const ISLAND_GAP = 18
const TOUCH = 4.6

export const cosine = (a, b) => {
  let s = 0
  for (let i = 0; i < a.length; i++) s += a[i] * b[i]
  return s
}

export const ideaText = (x) => [x.name, x.name, x.summary, x.quote].filter(Boolean).join('. ')

export function place(items, vectors, cache = {}) {
  const out = {}
  const placed = []
  const free = (x, z) => placed.every((p) => Math.hypot(p.x - x, p.z - z) >= SPACING)
  let slot = 0
  const nextIsland = () => {
    for (;;) {
      const i = slot++
      const r = i === 0 ? 0 : ISLAND_GAP * Math.sqrt(i)
      const x = r * Math.cos(i * GOLDEN), z = r * Math.sin(i * GOLDEN)
      if (placed.every((p) => Math.hypot(p.x - x, p.z - z) >= ISLAND_GAP * 0.7)) return [x, z]
    }
  }
  const near = (ax, az) => {
    for (let k = 0; k < 400; k++) {
      const r = k === 0 ? 0 : SPACING * (0.9 + 0.45 * Math.sqrt(k))
      const x = ax + r * Math.cos(k * GOLDEN), z = az + r * Math.sin(k * GOLDEN)
      if (free(x, z)) return [x, z]
    }
    return [ax, az]
  }
  items.forEach((it, i) => {
    const hit = cache[it.id]
    if (hit) {
      out[it.id] = hit
      placed.push({ ...hit, i })
      return
    }
    const v = vectors[i]
    const scored = placed.map((p) => ({ p, s: cosine(v, vectors[p.i]) })).filter((x) => x.s >= NEAR).sort((a, b) => b.s - a.s).slice(0, 3)
    const prev = it.after && placed.find((p) => items[p.i].id === it.after)
    let x, z
    if (!scored.length && !prev) [x, z] = nextIsland()
    else {
      const anchors = [...scored.map(({ p, s }) => ({ p, w: s })), ...(prev ? [{ p: prev, w: NEAR }] : [])]
      const w = anchors.reduce((n, a) => n + a.w, 0)
      ;[x, z] = near(anchors.reduce((n, a) => n + a.p.x * a.w, 0) / w, anchors.reduce((n, a) => n + a.p.z * a.w, 0) / w)
    }
    const spot = { x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100 }
    out[it.id] = spot
    placed.push({ ...spot, i })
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
