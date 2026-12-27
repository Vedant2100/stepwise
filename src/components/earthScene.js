import * as THREE from 'three'
import { Sky } from 'three/examples/jsm/objects/Sky.js'
import { Water } from 'three/examples/jsm/objects/Water.js'
import { FOG, OUTLINE, SUMMIT } from '../lib/earth.js'
import { landColor, makeTerrain } from '../lib/terrain.js'

const GOLD = '#e0a930'
const TREES = [0, 0, 0.22, 0.5, 0.72]
const ROCKS = [0, 0, 0, 0.12, 0.2]

function rand(seed) {
  let s = seed >>> 0
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 }
}

export function buildScene(world, dark, renderer, wake = () => {}) {
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 3000)

  const xs = world.regions.flatMap((r) => [r.x - r.radius, r.x + r.radius])
  const zs = world.regions.flatMap((r) => [r.z - r.radius, r.z + r.radius])
  const mid = new THREE.Vector3((Math.min(...xs) + Math.max(...xs)) / 2, 0, (Math.min(...zs) + Math.max(...zs)) / 2)
  const span = Math.max(16, Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs))

  const elevation = dark ? 4 : 32
  const sunDir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - elevation), THREE.MathUtils.degToRad(215))
  const sky = new Sky()
  sky.scale.setScalar(2500)
  sky.material.uniforms.turbidity.value = dark ? 6 : 4
  sky.material.uniforms.rayleigh.value = dark ? 2.6 : 1.4
  sky.material.uniforms.mieCoefficient.value = 0.004
  sky.material.uniforms.mieDirectionalG.value = 0.82
  sky.material.uniforms.sunPosition.value.copy(sunDir)
  scene.add(sky)
  const pmrem = new THREE.PMREMGenerator(renderer)
  const skyScene = new THREE.Scene()
  skyScene.add(sky.clone())
  const env = pmrem.fromScene(skyScene, 0, 0.1, 3000).texture
  scene.environment = env
  scene.environmentIntensity = dark ? 0.2 : 0.3
  pmrem.dispose()
  scene.fog = new THREE.FogExp2(dark ? '#3a3f55' : '#bfd3e2', dark ? 0.008 : 0.0055)

  scene.add(new THREE.HemisphereLight(dark ? '#9aa6d6' : '#e4f0ff', dark ? '#1c1a24' : '#6b7a58', dark ? 0.8 : 1.25))
  const sun = new THREE.DirectionalLight(dark ? '#ffb27a' : '#fff0d4', dark ? 1.6 : 3.2)
  sun.position.copy(sunDir).multiplyScalar(span + 40).add(mid)
  sun.target.position.copy(mid)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  const sc = sun.shadow.camera
  sc.left = sc.bottom = -(span / 2 + 14)
  sc.right = sc.top = span / 2 + 14
  sc.near = 1
  sc.far = span * 2 + 120
  sun.shadow.bias = -0.0004
  sun.shadow.normalBias = 0.03
  scene.add(sun, sun.target)

  const terrain = makeTerrain(world)
  const extent = span + 30
  const segs = Math.min(400, Math.ceil(extent / 0.14))
  const geo = new THREE.PlaneGeometry(extent, extent, segs, segs)
  geo.rotateX(-Math.PI / 2)
  const pos = geo.attributes.position
  const levels = new Uint8Array(pos.count)
  const sharpness = new Float32Array(pos.count)
  for (let k = 0; k < pos.count; k++) {
    const x = pos.getX(k) + mid.x, z = pos.getZ(k) + mid.z
    const { h, level, sharp } = terrain.height(x, z)
    pos.setXYZ(k, x, h, z)
    levels[k] = level
    sharpness[k] = sharp
  }
  geo.computeVertexNormals()
  const nrm = geo.attributes.normal
  const colors = new Float32Array(pos.count * 3)
  const tint = new THREE.Color()
  for (let k = 0; k < pos.count; k++) {
    const [r, g, b] = landColor(pos.getY(k), levels[k], nrm.getY(k), pos.getX(k), pos.getZ(k))
    tint.setRGB(r, g, b, THREE.SRGBColorSpace)
    colors.set([tint.r, tint.g, tint.b], k * 3)
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  geo.setAttribute('sharp', new THREE.BufferAttribute(sharpness, 1))
  const loader = new THREE.TextureLoader()
  const detail = loader.load('/earth/detail.jpg', wake)
  detail.wrapS = detail.wrapT = THREE.RepeatWrapping
  detail.anisotropy = renderer.capabilities.getMaxAnisotropy()
  const ground = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, envMapIntensity: 0.4 })
  ground.onBeforeCompile = (shader) => {
    shader.uniforms.detailMap = { value: detail }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float sharp;\nvarying float vSharp;\nvarying vec2 vGround;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSharp = sharp;\nvGround = (modelMatrix * vec4(position, 1.0)).xz;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D detailMap;\nvarying float vSharp;\nvarying vec2 vGround;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float fine = texture2D(detailMap, vGround * 0.42).g;
        float broad = texture2D(detailMap, vGround * 0.07 + 0.31).g;
        float detail = mix(fine, broad, 0.45);
        diffuseColor.rgb *= mix(1.0, 0.72 + 0.56 * detail, smoothstep(0.15, 0.9, vSharp));`)
  }
  const land = new THREE.Mesh(geo, ground)
  land.receiveShadow = true
  land.castShadow = true
  scene.add(land)

  const waves = new THREE.TextureLoader().load('/earth/waternormals.jpg', wake)
  waves.wrapS = waves.wrapT = THREE.RepeatWrapping
  const water = new Water(new THREE.PlaneGeometry(6000, 6000), {
    textureWidth: 512, textureHeight: 512, waterNormals: waves, sunDirection: sunDir.clone(),
    sunColor: dark ? 0xffc08a : 0xffffff, waterColor: dark ? 0x061826 : 0x0b3a4f, distortionScale: 1.4, fog: true,
  })
  // Larger, softer ripples: the default fine normal tiling shimmers into grain when seen from above on a phone.
  water.material.uniforms.size.value = 0.3
  water.rotation.x = -Math.PI / 2
  water.position.y = terrain.sea
  scene.add(water)

  const r = rand(world.ideas.length * 97 + 13)
  const trees = [], rocks = []
  const row = segs + 1
  const cellSize = extent / segs
  for (let k = 0; k < pos.count; k += 1 + Math.floor(r() * 5)) {
    const h = pos.getY(k)
    if (h < 0.22) continue
    const level = levels[k], up = nrm.getY(k)
    const jx = pos.getX(k) + (r() - 0.5) * cellSize, jz = pos.getZ(k) + (r() - 0.5) * cellSize
    const scale = (k % row) % 2 ? 1 : 0.85
    if (h < 1.6 && up > 0.84 && r() < TREES[level] * 0.55) trees.push([jx, h, jz, (0.55 + r() * 0.55) * scale, r(), h < 0.75 && r() < 0.45])
    else if (h > 0.6 && up < 0.82 && r() < ROCKS[level] * 0.6) rocks.push([jx, h, jz, 0.06 + r() * 0.1, r()])
  }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3()
  if (trees.length) {
    const pines = trees.filter((t) => !t[5]), oaks = trees.filter((t) => t[5])
    const leaf = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.85, flatShading: true })
    const lower = new THREE.InstancedMesh(new THREE.ConeGeometry(0.2, 0.42, 7), leaf, pines.length)
    const upper = new THREE.InstancedMesh(new THREE.ConeGeometry(0.14, 0.36, 7), leaf, pines.length)
    const crowns = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.2, 1), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9 }), oaks.length)
    const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.022, 0.032, 0.22, 5), new THREE.MeshStandardMaterial({ color: '#5a4330', roughness: 1 }), trees.length)
    const shade = new THREE.Color()
    const up = new THREE.Vector3(0, 1, 0)
    trees.forEach(([x, h, z, k, c], i) => {
      q.setFromAxisAngle(up, c * 6.28)
      m.compose(p.set(x, h + 0.08 * k, z), q, s.set(k, k, k))
      trunk.setMatrixAt(i, m)
    })
    pines.forEach(([x, h, z, k, c], i) => {
      q.setFromAxisAngle(up, c * 6.28)
      const tall = 0.9 + c * 0.35
      m.compose(p.set(x, h + 0.36 * k * tall, z), q, s.set(k, k * tall, k))
      lower.setMatrixAt(i, m)
      m.compose(p.set(x, h + 0.62 * k * tall, z), q, s.set(k, k * tall, k))
      upper.setMatrixAt(i, m)
      shade.setRGB(0.12 + c * 0.08, 0.3 + c * 0.1, 0.16 + c * 0.04, THREE.SRGBColorSpace)
      lower.setColorAt(i, shade)
      upper.setColorAt(i, shade)
    })
    oaks.forEach(([x, h, z, k, c], i) => {
      q.setFromAxisAngle(up, c * 6.28)
      m.compose(p.set(x, h + 0.34 * k, z), q, s.set(k * (1 + c * 0.3), k * 0.85, k * (1 + (1 - c) * 0.3)))
      crowns.setMatrixAt(i, m)
      crowns.setColorAt(i, shade.setRGB(0.3 + c * 0.15, 0.48 + c * 0.12, 0.18 + c * 0.05, THREE.SRGBColorSpace))
    })
    for (const mesh of [lower, upper, crowns, trunk]) {
      mesh.castShadow = true
      mesh.receiveShadow = true
      scene.add(mesh)
    }
  }
  if (rocks.length) {
    const stones = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: '#8d877d', roughness: 1, flatShading: true }), rocks.length)
    rocks.forEach(([x, h, z, k, c], i) => {
      q.setFromEuler(new THREE.Euler(c * 3, c * 5, c * 2))
      m.compose(p.set(x, h - k * 0.15, z), q, s.set(k * 1.2, k * 0.6, k))
      stones.setMatrixAt(i, m)
    })
    stones.castShadow = true
    scene.add(stones)
  }

  const top = new Map(world.ideas.map((x) => [x.id, Math.max(0.3, terrain.peak(x))]))
  const puffCanvas = Object.assign(document.createElement('canvas'), { width: 128, height: 128 })
  const brush = puffCanvas.getContext('2d')
  const grad = brush.createRadialGradient(64, 64, 4, 64, 64, 62)
  grad.addColorStop(0, 'rgba(255,255,255,0.95)')
  grad.addColorStop(0.5, 'rgba(255,255,255,0.55)')
  grad.addColorStop(1, 'rgba(255,255,255,0)')
  brush.fillStyle = grad
  brush.fillRect(0, 0, 128, 128)
  const puff = new THREE.CanvasTexture(puffCanvas)
  puff.colorSpace = THREE.SRGBColorSpace
  const clouds = []
  const cloud = (x, y, z, size, opacity) => {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: puff, color: dark ? '#b8b4c8' : '#ffffff', transparent: true, opacity, depthWrite: false, fog: true }))
    sp.position.set(x, y, z)
    sp.scale.set(size, size * 0.62, 1)
    scene.add(sp)
    clouds.push({ sp, x, z, speed: 0.15 + r() * 0.2, phase: r() * 6.28 })
  }
  for (const x of world.ideas) {
    if (x.level !== FOG || x.revealed) continue
    const h = top.get(x.id)
    for (let k = 0; k < 7; k++) cloud(x.x + (r() - 0.5) * 2.6, h + 0.6 + r() * 1.1, x.z + (r() - 0.5) * 2.6, 2 + r() * 1.8, 0.75)
  }
  for (let k = 0; k < 14; k++) cloud(mid.x + (r() - 0.5) * (span + 30), 9 + r() * 5, mid.z + (r() - 0.5) * (span + 30), 7 + r() * 6, 0.45)

  const flagMat = new THREE.MeshStandardMaterial({ color: GOLD, side: THREE.DoubleSide, roughness: 0.6 })
  const poleMat = new THREE.MeshStandardMaterial({ color: '#2b2b2b', roughness: 0.5 })
  const flags = []
  for (const x of world.ideas) {
    if (x.level !== SUMMIT) continue
    const h = top.get(x.id)
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.0), poleMat)
    pole.position.set(x.x, h + 0.45, x.z)
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.34, 8, 1), flagMat)
    flag.position.set(x.x + 0.28, h + 0.78, x.z)
    pole.castShadow = flag.castShadow = true
    scene.add(pole, flag)
    flags.push(flag)
  }

  const trail = new THREE.LineDashedMaterial({ color: dark ? '#f1e2c2' : '#f4ead2', dashSize: 0.22, gapSize: 0.14, transparent: true, opacity: 0.9 })
  for (const rd of world.roads) {
    if (rd.from.level < OUTLINE || rd.to.level < OUTLINE) continue
    const pts = Array.from({ length: 40 }, (_, k) => {
      const t = k / 39
      const x = rd.from.x + (rd.to.x - rd.from.x) * t, z = rd.from.z + (rd.to.z - rd.from.z) * t
      return new THREE.Vector3(x, Math.max(terrain.sea + 0.02, terrain.height(x, z).h) + 0.06, z)
    })
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), trail)
    line.computeLineDistances()
    scene.add(line)
  }

  const animate = (t) => {
    water.material.uniforms.time.value = t * 0.8
    for (const c of clouds) {
      c.sp.position.x = c.x + Math.sin(t * c.speed * 0.2 + c.phase) * 0.8
      c.sp.position.z = c.z + Math.cos(t * c.speed * 0.15 + c.phase) * 0.5
    }
    for (const f of flags) f.rotation.y = Math.sin(t * 2.2) * 0.25
  }

  return { scene, camera, land, mid, span, top, animate, terrain }
}
