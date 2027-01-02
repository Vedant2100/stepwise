import { FOG, SUMMIT } from './earth.js'

const PEAK = [0.62, 0.98, 1.38, 1.88, 2.65]
const CELL = [2.2, 1.4, 0.8, 0.35, 0]
const SEA = 0

function hash(x, z) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453
  return s - Math.floor(s)
}
function fbm(x, z, octaves = 4) {
  let sum = 0, amp = 0.5, f = 1
  for (let i = 0; i < octaves; i++) {
    const nx = x * f, nz = z * f
    const xi = Math.floor(nx), zi = Math.floor(nz)
    const xf = nx - xi, zf = nz - zi
    const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf)
    const a = hash(xi, zi), b = hash(xi + 1, zi), c = hash(xi, zi + 1), d = hash(xi + 1, zi + 1)
    sum += amp * ((a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1)
    amp *= 0.5
    f *= 2
  }
  return sum
}

const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t) }

export function makeTerrain(world) {
  const ideas = world.ideas
  // Bucket ideas on a 9-unit grid (the widest influence radius) so each vertex
  // only visits nearby ideas instead of scanning the whole world.
  const BUCKET = 9
  const buckets = new Map()
  const bKey = (bx, bz) => (bx + 2048) * 4096 + (bz + 2048)
  for (const idea of ideas) {
    const k = bKey(Math.floor(idea.x / BUCKET), Math.floor(idea.z / BUCKET))
    let list = buckets.get(k)
    if (!list) buckets.set(k, (list = []))
    list.push(idea)
  }
  const nearby = (x, z, out) => {
    out.length = 0
    const bx = Math.floor(x / BUCKET), bz = Math.floor(z / BUCKET)
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const list = buckets.get(bKey(bx + dx, bz + dz))
        if (!list) continue
        for (let m = 0; m < list.length; m++) out.push(list[m])
      }
    }
    return out
  }
  const scratch = []

  const sharpness = (x, z) => {
    const near = nearby(x, z, scratch)
    if (!near.length) return FOG
    let w = 0, s = 0
    for (let m = 0; m < near.length; m++) {
      const i = near[m]
      const dx = x - i.x, dz = z - i.z
      if (Math.abs(dx) > 9 || Math.abs(dz) > 9) continue
      const k = Math.exp(-(dx * dx + dz * dz) / 6)
      w += k
      s += k * i.level
    }
    return w > 1e-4 ? s / w : FOG
  }

  const raw = (x, z, level) => {
    const near = nearby(x, z, scratch)
    if (!near.length) return -1.2
    let land = -1.2
    let hills = 0
    let ridge = 0
    let wobble = NaN
    for (let m = 0; m < near.length; m++) {
      const i = near[m]
      const dx = x - i.x, dz = z - i.z
      const adx = Math.abs(dx), adz = Math.abs(dz)
      if (adx <= 5 && adz <= 5) {
        if (wobble !== wobble) wobble = 0.3 * fbm(x * 0.22, z * 0.22, 3)
        const coast = 1 - smooth(0.5, 1.05, Math.hypot(dx, dz) / 3.3 + wobble)
        const candidate = -1.2 + 1.5 * coast
        if (candidate > land) land = candidate
      }
      if (adx <= 6 && adz <= 6) {
        const d2 = dx * dx + dz * dz
        const k = PEAK[i.level] * Math.exp(-d2 / (i.level === SUMMIT ? 2.4 : 3.2))
        if (k > hills) { hills = k; ridge = i.level / SUMMIT }
      }
    }
    if (hills > 0) {
      const ridged = 1 - Math.abs(fbm(x * 0.55 + 31, z * 0.55 - 17, 4))
      hills *= 0.7 + 0.65 * ridge * ridged * ridged
    }
    const rough = land > 0 ? (0.12 + 0.1 * level) * fbm(x * 0.9, z * 0.9, 2 + level) : 0
    return land + hills * smooth(-0.2, 0.3, land) + rough
  }

  const grids = Array.from({ length: SUMMIT + 1 }, () => new Map())
  const sample = (x, z, level) => {
    const cell = CELL[level]
    if (!cell) return raw(x, z, level)
    const gx = Math.floor(x / cell), gz = Math.floor(z / cell)
    const fx = x / cell - gx, fz = z / cell - gz
    const g = grids[level]
    const at = (i, j) => {
      const key = (gx + i + 8192) * 16384 + (gz + j + 8192)
      let v = g.get(key)
      if (v === undefined) { v = raw((gx + i) * cell, (gz + j) * cell, level); g.set(key, v) }
      return v
    }
    return at(0, 0) * (1 - fx) * (1 - fz) + at(1, 0) * fx * (1 - fz) + at(0, 1) * (1 - fx) * fz + at(1, 1) * fx * fz
  }

  const height = (x, z) => {
    const s = sharpness(x, z)
    const lo = Math.floor(s), hi = Math.min(SUMMIT, lo + 1), t = s - lo
    const h = t < 0.02 || lo === hi ? sample(x, z, lo) : sample(x, z, lo) * (1 - t) + sample(x, z, hi) * t
    return { h, level: Math.round(s), sharp: s / SUMMIT }
  }

  const peak = (i) => raw(i.x, i.z, i.level)
  return { height, peak, sea: SEA }
}

const C = {
  deep: [0.14, 0.34, 0.44], sand: [0.89, 0.83, 0.64], lush: [0.27, 0.54, 0.24], dry: [0.56, 0.61, 0.33], forest: [0.16, 0.35, 0.19],
  rock: [0.54, 0.51, 0.46], snow: [0.97, 0.98, 1.0], fog: [0.64, 0.70, 0.60],
}
const lerp = (a, b, t) => a + (b - a) * t

export function landColor(h, level, up = 1, x = 0, z = 0) {
  const patch = smooth(-0.35, 0.35, fbm(x * 0.35 + 7, z * 0.35 - 3, 3))
  let r, g, b
  if (h < 0.03) {
    [r, g, b] = C.deep
  } else if (h < 0.18) {
    [r, g, b] = C.sand
  } else {
    const pt = patch * 0.7
    const ft = smooth(0.5, 1.3, h) * (1 - patch * 0.5)
    r = lerp(lerp(C.lush[0], C.dry[0], pt), C.forest[0], ft)
    g = lerp(lerp(C.lush[1], C.dry[1], pt), C.forest[1], ft)
    b = lerp(lerp(C.lush[2], C.dry[2], pt), C.forest[2], ft)
  }
  const steep = h > 0.25 ? smooth(0.9, 0.62, up) : 0
  const high = smooth(1.4, 2.0, h)
  const rt = Math.max(steep * 0.85, high * 0.6)
  r = lerp(r, C.rock[0], rt)
  g = lerp(g, C.rock[1], rt)
  b = lerp(b, C.rock[2], rt)
  const snow = level >= SUMMIT - 1 ? smooth(1.85, 2.2, h) * smooth(0.55, 0.8, up) : 0
  r = lerp(r, C.snow[0], snow)
  g = lerp(g, C.snow[1], snow)
  b = lerp(b, C.snow[2], snow)
  const grey = [0.40, 0.26, 0.12, 0.03, 0][level]
  return [lerp(r, C.fog[0], grey), lerp(g, C.fog[1], grey), lerp(b, C.fog[2], grey)]
}
