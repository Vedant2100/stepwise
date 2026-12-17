import { FOG, SUMMIT } from './earth.js'

const PEAK = [0.5, 0.9, 1.4, 2.0, 2.9]
const CELL = [2.2, 1.4, 0.8, 0.35, 0]
const SEA = 0

function hash(x, z) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453
  return s - Math.floor(s)
}
function noise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z)
  const xf = x - xi, zf = z - zi
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf)
  const a = hash(xi, zi), b = hash(xi + 1, zi), c = hash(xi, zi + 1), d = hash(xi + 1, zi + 1)
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
}
export function fbm(x, z, octaves = 4) {
  let sum = 0, amp = 0.5, f = 1
  for (let i = 0; i < octaves; i++) { sum += amp * (noise(x * f, z * f) * 2 - 1); amp *= 0.5; f *= 2 }
  return sum
}

const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t) }

export function makeTerrain(world) {
  const ideas = world.ideas
  const regions = world.regions

  const sharpness = (x, z) => {
    let w = 0, s = 0
    for (const i of ideas) {
      if (Math.abs(x - i.x) > 9 || Math.abs(z - i.z) > 9) continue
      const k = Math.exp(-((x - i.x) ** 2 + (z - i.z) ** 2) / 6)
      w += k
      s += k * i.level
    }
    return w > 1e-4 ? s / w : FOG
  }

  const raw = (x, z, level) => {
    let land = -1.2
    for (const r of regions) {
      if (Math.abs(x - r.x) > r.radius + 4 || Math.abs(z - r.z) > r.radius + 4) continue
      const d = Math.hypot(x - r.x, z - r.z) / (r.radius + 1.5)
      const coast = 1 - smooth(0.55, 1.05, d + 0.28 * fbm(x * 0.22 + r.x, z * 0.22 + r.z, 3))
      land = Math.max(land, -1.2 + 1.5 * coast)
    }
    let hills = 0
    let ridge = 0
    for (const i of ideas) {
      if (Math.abs(x - i.x) > 6 || Math.abs(z - i.z) > 6) continue
      const d2 = (x - i.x) ** 2 + (z - i.z) ** 2
      const k = PEAK[i.level] * Math.exp(-d2 / (i.level === SUMMIT ? 1.6 : 2.1))
      if (k > hills) { hills = k; ridge = i.level / SUMMIT }
    }
    const ridged = 1 - Math.abs(fbm(x * 0.55 + 31, z * 0.55 - 17, 4))
    hills *= 0.75 + 0.45 * ridge * ridged * ridged
    const rough = land > 0 ? (0.12 + 0.1 * level) * fbm(x * 0.9, z * 0.9, 2 + level) : 0
    return land + hills * smooth(-0.2, 0.3, land) + rough
  }

  const grid = new Map()
  const coarse = (gx, gz, level) => {
    const key = `${level}:${gx}:${gz}`
    let h = grid.get(key)
    if (h === undefined) { h = raw(gx * CELL[level], gz * CELL[level], level); grid.set(key, h) }
    return h
  }
  const sample = (x, z, level) => {
    const cell = CELL[level]
    if (!cell) return raw(x, z, level)
    const gx = Math.floor(x / cell), gz = Math.floor(z / cell)
    const fx = x / cell - gx, fz = z / cell - gz
    const at = (i, j) => coarse(gx + i, gz + j, level)
    return at(0, 0) * (1 - fx) * (1 - fz) + at(1, 0) * fx * (1 - fz) + at(0, 1) * (1 - fx) * fz + at(1, 1) * fx * fz
  }

  const height = (x, z) => {
    const s = sharpness(x, z)
    const lo = Math.floor(s), hi = Math.min(SUMMIT, lo + 1), t = s - lo
    const h = t < 0.02 || lo === hi ? sample(x, z, lo) : sample(x, z, lo) * (1 - t) + sample(x, z, hi) * t
    return { h, level: Math.round(s) }
  }

  const peak = (i) => raw(i.x, i.z, i.level)
  return { height, peak, sea: SEA }
}

const C = {
  deep: [0.16, 0.32, 0.42], sand: [0.86, 0.8, 0.62], grass: [0.52, 0.66, 0.36], forest: [0.33, 0.5, 0.28],
  rock: [0.6, 0.57, 0.52], snow: [0.97, 0.97, 0.96], fog: [0.66, 0.68, 0.7],
}
const mix = (a, b, t) => a.map((v, k) => v + (b[k] - v) * t)

export function landColor(h, level, up = 1) {
  const c = h < 0.03 ? C.deep : h < 0.16 ? C.sand : h < 1.0 ? mix(C.grass, C.forest, smooth(0.45, 1.0, h)) : h < 2.0 ? mix(C.forest, C.rock, smooth(1.25, 1.95, h)) : mix(C.rock, C.snow, smooth(2.0, 2.45, h))
  const steep = h > 0.25 && h < 2.1 ? smooth(0.86, 0.6, up) : 0
  const grey = [0.6, 0.4, 0.2, 0.05, 0][level]
  return mix(mix(c, C.rock, steep * 0.8), C.fog, grey)
}
