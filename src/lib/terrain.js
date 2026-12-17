import { FOG, SUMMIT } from './earth.js'

const PEAK = [0.45, 0.8, 1.2, 1.7, 2.5]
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
    const wobble = 0.3 * fbm(x * 0.22, z * 0.22, 3)
    for (const i of ideas) {
      if (Math.abs(x - i.x) > 5 || Math.abs(z - i.z) > 5) continue
      const coast = 1 - smooth(0.5, 1.05, Math.hypot(x - i.x, z - i.z) / 3.3 + wobble)
      land = Math.max(land, -1.2 + 1.5 * coast)
    }
    let hills = 0
    let ridge = 0
    for (const i of ideas) {
      if (Math.abs(x - i.x) > 6 || Math.abs(z - i.z) > 6) continue
      const d2 = (x - i.x) ** 2 + (z - i.z) ** 2
      const k = PEAK[i.level] * Math.exp(-d2 / (i.level === SUMMIT ? 2.4 : 3.2))
      if (k > hills) { hills = k; ridge = i.level / SUMMIT }
    }
    const ridged = 1 - Math.abs(fbm(x * 0.55 + 31, z * 0.55 - 17, 4))
    hills *= 0.7 + 0.65 * ridge * ridged * ridged
    const rough = land > 0 ? (0.12 + 0.1 * level) * fbm(x * 0.9, z * 0.9, 2 + level) : 0
    return land + hills * smooth(-0.2, 0.3, land) + rough
  }

  const grid = new Map()
  const sample = (x, z, level) => {
    const cell = CELL[level]
    if (!cell) return raw(x, z, level)
    const gx = Math.floor(x / cell), gz = Math.floor(z / cell)
    const fx = x / cell - gx, fz = z / cell - gz
    const at = (i, j) => {
      const key = `${level}:${gx + i}:${gz + j}`
      if (!grid.has(key)) grid.set(key, raw((gx + i) * cell, (gz + j) * cell, level))
      return grid.get(key)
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
  deep: [0.16, 0.32, 0.42], sand: [0.84, 0.78, 0.6], lush: [0.33, 0.52, 0.22], dry: [0.6, 0.62, 0.36], forest: [0.2, 0.36, 0.18],
  rock: [0.55, 0.52, 0.47], snow: [0.96, 0.97, 0.98], fog: [0.62, 0.67, 0.56],
}
const mix = (a, b, t) => a.map((v, k) => v + (b[k] - v) * t)

export function landColor(h, level, up = 1, x = 0, z = 0) {
  const patch = smooth(-0.35, 0.35, fbm(x * 0.35 + 7, z * 0.35 - 3, 3))
  const meadow = mix(C.lush, C.dry, patch * 0.7)
  const ground = h < 0.03 ? C.deep : h < 0.16 ? C.sand : mix(meadow, C.forest, smooth(0.5, 1.3, h) * (1 - patch * 0.5))
  const steep = h > 0.25 ? smooth(0.9, 0.62, up) : 0
  const high = smooth(1.4, 2.0, h)
  const snow = level >= SUMMIT - 1 ? smooth(1.85, 2.2, h) * smooth(0.55, 0.8, up) : 0
  const grey = [0.55, 0.35, 0.15, 0.04, 0][level]
  return mix(mix(mix(ground, C.rock, Math.max(steep * 0.85, high * 0.6)), C.snow, snow), C.fog, grey)
}
