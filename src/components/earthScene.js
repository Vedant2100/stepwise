import * as THREE from 'three'
import { Sky } from 'three/examples/jsm/objects/Sky.js'
import { DETAIL, FOG, GIST, OUTLINE, SUMMIT } from '../lib/earth.js'
import { makeTerrain } from '../lib/terrain.js'

function rand(seed) {
  let s = seed >>> 0
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 }
}
function hashStr(str) {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619)
  return h >>> 0
}

// Dorfromantik / Townscaper inspired per-island biomes: terraced contours, distinct palettes & cozy landmarks.
const BIOMES = [
  { name: 'mediterranean', sand: '#efd9a3', grass: '#79a853', high: '#c4b89c', cliff: '#b7a68a', snow: '#f7f3ea', tree: '#3f6e44', treeAlt: '#6c8d45', roof: '#c85a3a', wall: '#f7f2e7', pine: false },
  { name: 'alpine', sand: '#dfd2a6', grass: '#4a8f4d', high: '#7a8a78', cliff: '#7a7d82', snow: '#f5f9fc', tree: '#23593a', treeAlt: '#2e6f47', roof: '#6b4732', wall: '#efe6d5', pine: true },
  { name: 'sakura', sand: '#eee0b8', grass: '#69a65a', high: '#89a17a', cliff: '#8d878f', snow: '#fdf4f7', tree: '#f29cb8', treeAlt: '#f8bfd2', roof: '#b83c34', wall: '#f9f5ee', pine: false },
  { name: 'autumn', sand: '#e6cf98', grass: '#9ea844', high: '#b8833e', cliff: '#8f755a', snow: '#f7f2e8', tree: '#d96827', treeAlt: '#e8a22e', roof: '#5a4d5c', wall: '#f4ecdc', pine: false },
  { name: 'canyon', sand: '#ecd198', grass: '#cf9556', high: '#b86842', cliff: '#9e4c32', snow: '#f5e7d2', tree: '#4e8042', treeAlt: '#6f9c4b', roof: '#3d7485', wall: '#f3dec0', pine: false },
  { name: 'nordic', sand: '#d6ccaa', grass: '#5b8a64', high: '#6d7a78', cliff: '#5e6873', snow: '#f0f5fa', tree: '#244f42', treeAlt: '#3b6a58', roof: '#b23a34', wall: '#f2efe9', pine: true },
]

// Smooth stepped geological terracing so hillsides look sculpted like a wooden/ceramic diorama
function terrace(h) {
  if (h <= 0.04) return h
  const step = 0.44
  const s = h / step
  const f = Math.floor(s)
  const frac = s - f
  const blend = frac < 0.72 ? frac * 0.22 : 0.1584 + ((frac - 0.72) / 0.28) * 0.8416
  return (f + blend) * step
}

function makeWater(waves, sunDir, dark, heightMap, landOrigin, landExtent) {
  const uniforms = THREE.UniformsUtils.merge([
    THREE.UniformsLib.fog,
    {
      uTime: { value: 0 },
      uNormals: { value: waves },
      uHeightMap: { value: heightMap },
      uLandOrigin: { value: new THREE.Vector2(landOrigin.x, landOrigin.z) },
      uLandExtent: { value: landExtent },
      uSunDir: { value: sunDir.clone().normalize() },
      uSunColor: { value: new THREE.Color(dark ? '#ffc08a' : '#fff7e6') },
      uWaterColor: { value: new THREE.Color(dark ? '#082236' : '#165a78') },
      uShallowColor: { value: new THREE.Color(dark ? '#11586a' : '#2ec2c4') },
      uFoamColor: { value: new THREE.Color(dark ? '#8cb0c4' : '#f2fbff') },
      uFoamStrength: { value: dark ? 0.34 : 0.72 },
      uSkyHorizon: { value: new THREE.Color(dark ? '#5a5f78' : '#e2eff7') },
      uSkyZenith: { value: new THREE.Color(dark ? '#1c2944' : '#7eaed6') },
      uSize: { value: 0.28 },
    },
  ])
  const mat = new THREE.ShaderMaterial({
    uniforms,
    fog: true,
    vertexShader: `
      #include <fog_pars_vertex>
      varying vec3 vWorldPos;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vec4 mvPosition = viewMatrix * worldPos;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      #include <fog_pars_fragment>
      uniform float uTime;
      uniform sampler2D uNormals;
      uniform sampler2D uHeightMap;
      uniform vec2 uLandOrigin;
      uniform float uLandExtent;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uWaterColor;
      uniform vec3 uShallowColor;
      uniform vec3 uFoamColor;
      uniform float uFoamStrength;
      uniform vec3 uSkyHorizon;
      uniform vec3 uSkyZenith;
      uniform float uSize;
      varying vec3 vWorldPos;

      vec3 sampleNormal(vec2 uv) {
        vec2 uv0 = uv / 103.0 + vec2(uTime / 17.0, uTime / 29.0);
        vec2 uv1 = uv / 107.0 - vec2(uTime / -19.0, uTime / 31.0);
        vec4 n = texture2D(uNormals, uv0) + texture2D(uNormals, uv1);
        vec3 s = (n.xyz - 1.0);
        return normalize(vec3(s.x * 1.1, 2.5, s.y * 1.1));
      }

      void main() {
        vec3 N = sampleNormal(vWorldPos.xz * uSize * 2.5);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float theta = max(dot(V, N), 0.0);
        float reflectance = 0.22 + 0.78 * pow(1.0 - theta, 4.0);
        vec3 R = reflect(-V, N);
        vec3 skyRefl = mix(uSkyHorizon, uSkyZenith, clamp(pow(max(R.y, 0.0), 0.55), 0.0, 1.0));
        float diffuse = max(dot(uSunDir, N), 0.0);

        vec2 landUv = (vWorldPos.xz - uLandOrigin) / uLandExtent + 0.5;
        float inBounds = step(0.0, landUv.x) * step(landUv.x, 1.0) * step(0.0, landUv.y) * step(landUv.y, 1.0);
        float terrainH = mix(-1.2, texture2D(uHeightMap, clamp(landUv, 0.0, 1.0)).r * 4.0 - 1.2, inBounds);
        float shallow = smoothstep(-0.72, -0.02, terrainH);
        vec3 seaTint = mix(uWaterColor, uShallowColor, shallow * 0.9);

        vec3 scatter = (seaTint * (0.5 + 0.5 * diffuse)) * (0.76 + 0.24 * skyRefl);
        float spec = pow(max(dot(R, uSunDir), 0.0), 96.0) * 0.7;
        vec3 col = mix(scatter, skyRefl * 1.35, reflectance * (1.0 - shallow * 0.35)) + uSunColor * spec;

        float shoreBand = smoothstep(-0.16, -0.01, terrainH) * (1.0 - smoothstep(0.01, 0.08, terrainH));
        float surf = 0.5 + 0.5 * sin(terrainH * 48.0 - uTime * 2.0 + (N.x + N.z) * 4.0);
        col = mix(col, uFoamColor, shoreBand * (0.48 + 0.52 * surf) * uFoamStrength);

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  })
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), mat)
  mesh.rotation.x = -Math.PI / 2
  return { mesh, uniforms }
}

export function buildScene(world, dark, renderer, wake = () => {}) {
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 3000)

  const xs = world.regions.flatMap((r) => [r.x - r.radius, r.x + r.radius])
  const zs = world.regions.flatMap((r) => [r.z - r.radius, r.z + r.radius])
  const mid = new THREE.Vector3((Math.min(...xs) + Math.max(...xs)) / 2, 0, (Math.min(...zs) + Math.max(...zs)) / 2)
  const span = Math.max(16, Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs))

  const elevation = dark ? 5 : 30
  const sunDir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - elevation), THREE.MathUtils.degToRad(215))
  const sky = new Sky()
  sky.scale.setScalar(2500)
  sky.material.uniforms.turbidity.value = dark ? 6 : 3.5
  sky.material.uniforms.rayleigh.value = dark ? 2.6 : 1.3
  sky.material.uniforms.mieCoefficient.value = 0.004
  sky.material.uniforms.mieDirectionalG.value = 0.82
  sky.material.uniforms.sunPosition.value.copy(sunDir)
  scene.add(sky)

  const pmrem = new THREE.PMREMGenerator(renderer)
  const skyScene = new THREE.Scene()
  skyScene.add(sky.clone())
  scene.environment = pmrem.fromScene(skyScene, 0, 0.1, 3000).texture
  scene.environmentIntensity = dark ? 0.22 : 0.34
  pmrem.dispose()
  scene.fog = new THREE.FogExp2(dark ? '#2b3248' : '#c6dfee', dark ? 0.006 : 0.0042)

  scene.add(new THREE.HemisphereLight(dark ? '#99a8da' : '#fff5e4', dark ? '#1d1c26' : '#6c7c57', dark ? 0.85 : 1.3))
  const sun = new THREE.DirectionalLight(dark ? '#ffb67a' : '#fff1d0', dark ? 1.7 : 3.1)
  sun.position.copy(sunDir).multiplyScalar(span + 40).add(mid)
  sun.target.position.copy(mid)
  sun.castShadow = true
  sun.shadow.mapSize.set(1024, 1024)
  const sc = sun.shadow.camera
  sc.left = sc.bottom = -(span / 2 + 16)
  sc.right = sc.top = span / 2 + 16
  sc.near = 1
  sc.far = span * 2 + 120
  sun.shadow.bias = -0.0004
  sun.shadow.normalBias = 0.03
  scene.add(sun, sun.target)

  const terrain = makeTerrain(world)
  const extent = span + 30
  const segs = Math.min(180, Math.ceil(extent / 0.34))
  const geo = new THREE.PlaneGeometry(extent, extent, segs, segs)
  geo.rotateX(-Math.PI / 2)

  const regionBiomes = world.regions.map((reg) => ({
    reg,
    biome: BIOMES[hashStr(reg.id) % BIOMES.length],
  }))
  const biomeAt = (x, z) => {
    let best = regionBiomes[0]?.biome ?? BIOMES[0], bestD = Infinity
    for (const { reg, biome } of regionBiomes) {
      const d = Math.hypot(x - reg.x, z - reg.z)
      if (d < bestD) { bestD = d; best = biome }
    }
    return best
  }

  const pos = geo.attributes.position
  const levels = new Uint8Array(pos.count)
  const heightData = new Uint8Array(pos.count)
  for (let k = 0; k < pos.count; k++) {
    const x = pos.getX(k) + mid.x, z = pos.getZ(k) + mid.z
    const { h, level } = terrain.height(x, z)
    const th = terrace(h)
    pos.setXYZ(k, x, th, z)
    levels[k] = level
    heightData[k] = Math.max(0, Math.min(255, Math.round(((h + 1.2) / 4.0) * 255)))
  }
  const heightMap = new THREE.DataTexture(heightData, segs + 1, segs + 1, THREE.RedFormat)
  heightMap.magFilter = THREE.LinearFilter
  heightMap.minFilter = THREE.LinearFilter
  heightMap.wrapS = THREE.ClampToEdgeWrapping
  heightMap.wrapT = THREE.ClampToEdgeWrapping
  heightMap.needsUpdate = true

  geo.computeVertexNormals()
  const nrm = geo.attributes.normal
  const colors = new Float32Array(pos.count * 3)
  const tint = new THREE.Color()
  const fogCol = new THREE.Color('#9eaba0')
  const deepCol = new THREE.Color('#1a4a5e')

  for (let k = 0; k < pos.count; k++) {
    const h = pos.getY(k), up = nrm.getY(k), level = levels[k]
    const b = biomeAt(pos.getX(k), pos.getZ(k))
    if (h < 0.03) tint.copy(deepCol)
    else if (h < 0.2) tint.set(b.sand)
    else if (up < 0.72) tint.set(b.cliff)
    else if (h > 2.05) tint.set(b.snow)
    else if (h > 1.25) tint.set(b.high)
    else tint.set(b.grass)
    const grey = [0.38, 0.22, 0.1, 0.02, 0][level]
    if (grey > 0) tint.lerp(fogCol, grey)
    colors[k * 3] = tint.r
    colors[k * 3 + 1] = tint.g
    colors[k * 3 + 2] = tint.b
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  // Flat-shaded low-poly faceted look gives each contour terrace tactile ceramic/diorama charm!
  const ground = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0.02, flatShading: true })
  const land = new THREE.Mesh(geo, ground)
  land.castShadow = land.receiveShadow = true
  scene.add(land)

  const loader = new THREE.TextureLoader()
  const waves = loader.load('/earth/waternormals.jpg', wake)
  waves.wrapS = waves.wrapT = THREE.RepeatWrapping
  const water = makeWater(waves, sunDir, dark, heightMap, mid, extent)
  water.mesh.position.y = terrain.sea
  scene.add(water.mesh)

  const rng = rand(world.ideas.length * 101 + 29)
  const pines = [], puffs = [], trunks = []
  const boxes = [], roofs = [], cyls = [], beacons = []

  // Scatter biome-matched stylized trees across terrace shelves
  const cellSize = extent / segs
  for (let k = 0; k < pos.count; k += 2 + Math.floor(rng() * 3)) {
    const h = pos.getY(k), up = nrm.getY(k), level = levels[k]
    if (h < 0.26 || h > 1.75 || up < 0.86 || level < 2) continue
    if (rng() > 0.24) continue
    const x = pos.getX(k) + (rng() - 0.5) * cellSize
    const z = pos.getZ(k) + (rng() - 0.5) * cellSize
    // Keep clear of village structures right on concept centers
    if (world.ideas.some((id) => Math.hypot(id.x - x, id.z - z) < 0.95)) continue
    const b = biomeAt(x, z)
    const scT = 0.65 + rng() * 0.5
    const col = rng() < 0.55 ? b.tree : b.treeAlt
    trunks.push([x, h, z, scT])
    if (b.pine) pines.push([x, h, z, scT, col])
    else puffs.push([x, h, z, scT, col])
  }

  // Cozy Townscaper-style coastal cottages, hamlets, and striped hilltop lighthouses per concept!
  const top = new Map()
  for (const idea of world.ideas) {
    const h = Math.max(0.24, terrace(terrain.peak(idea)))
    const b = biomeAt(idea.x, idea.z)
    let peakY = h + 0.25
    if (idea.level === OUTLINE) {
      // Trail cairn / stone milestone
      cyls.push([idea.x, h + 0.16, idea.z, 0.18, 0.34, b.cliff])
      peakY = h + 0.35
    } else if (idea.level === GIST) {
      // Cozy whitewashed cottage with pitched roof
      const ang = rng() * Math.PI * 2
      boxes.push([idea.x, h + 0.24, idea.z, 0.56, 0.48, 0.46, ang, b.wall])
      roofs.push([idea.x, h + 0.62, idea.z, 0.46, 0.34, ang + Math.PI / 4, b.roof])
      peakY = h + 0.82
    } else if (idea.level === DETAIL) {
      // Twin-cottage hamlet + timber clocktower
      const ang = rng() * Math.PI
      boxes.push([idea.x - 0.28, h + 0.24, idea.z + 0.12, 0.52, 0.48, 0.44, ang, b.wall])
      roofs.push([idea.x - 0.28, h + 0.62, idea.z + 0.12, 0.42, 0.32, ang + Math.PI / 4, b.roof])
      boxes.push([idea.x + 0.28, h + 0.44, idea.z - 0.14, 0.42, 0.88, 0.42, ang, b.wall])
      roofs.push([idea.x + 0.28, h + 1.06, idea.z - 0.14, 0.38, 0.42, ang + Math.PI / 4, b.roof])
      if (idea.fading) beacons.push([idea.x + 0.28, h + 1.32, idea.z - 0.14, '#ffae34'])
      peakY = h + 1.35
    } else if (idea.level === SUMMIT) {
      // Iconic striped hilltop lighthouse + keeper's cottage + glowing lantern!
      cyls.push([idea.x, h + 0.32, idea.z, 0.34, 0.64, b.wall])
      cyls.push([idea.x, h + 0.82, idea.z, 0.28, 0.38, b.roof])
      cyls.push([idea.x, h + 1.18, idea.z, 0.24, 0.36, b.wall])
      cyls.push([idea.x, h + 1.44, idea.z, 0.3, 0.12, '#3c424a'])
      roofs.push([idea.x, h + 1.74, idea.z, 0.28, 0.26, 0, b.roof])
      beacons.push([idea.x, h + 1.56, idea.z, '#ffe37a'])
      boxes.push([idea.x + 0.56, h + 0.22, idea.z + 0.24, 0.54, 0.44, 0.44, 0.3, b.wall])
      roofs.push([idea.x + 0.56, h + 0.58, idea.z + 0.24, 0.44, 0.3, 0.3 + Math.PI / 4, b.roof])
      peakY = h + 1.95
    }
    top.set(idea.id, peakY)
  }

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color()
  const upAxis = new THREE.Vector3(0, 1, 0)
  const matte = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.84, flatShading: true })

  if (trunks.length) {
    const tMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.025, 0.04, 0.24, 5), new THREE.MeshStandardMaterial({ color: '#614632', roughness: 1 }), trunks.length)
    trunks.forEach(([x, h, z, k], i) => {
      m.compose(p.set(x, h + 0.1 * k, z), q.identity(), s.set(k, k, k))
      tMesh.setMatrixAt(i, m)
    })
    tMesh.castShadow = true
    scene.add(tMesh)
  }
  if (pines.length) {
    const lo = new THREE.InstancedMesh(new THREE.ConeGeometry(0.22, 0.46, 6), matte, pines.length)
    const hi = new THREE.InstancedMesh(new THREE.ConeGeometry(0.15, 0.38, 6), matte, pines.length)
    pines.forEach(([x, h, z, k, hex], i) => {
      m.compose(p.set(x, h + 0.36 * k, z), q.identity(), s.set(k, k, k))
      lo.setMatrixAt(i, m); lo.setColorAt(i, c.set(hex))
      m.compose(p.set(x, h + 0.62 * k, z), q.identity(), s.set(k, k, k))
      hi.setMatrixAt(i, m); hi.setColorAt(i, c.set(hex))
    })
    lo.castShadow = hi.castShadow = true
    scene.add(lo, hi)
  }
  if (puffs.length) {
    const cr = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.24, 0), matte, puffs.length)
    puffs.forEach(([x, h, z, k, hex], i) => {
      m.compose(p.set(x, h + 0.38 * k, z), q.identity(), s.set(k * 1.05, k * 0.9, k * 1.05))
      cr.setMatrixAt(i, m); cr.setColorAt(i, c.set(hex))
    })
    cr.castShadow = true
    scene.add(cr)
  }
  if (boxes.length) {
    const bMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), matte, boxes.length)
    boxes.forEach(([x, y, z, sx, sy, sz, ang, hex], i) => {
      q.setFromAxisAngle(upAxis, ang)
      m.compose(p.set(x, y, z), q, s.set(sx, sy, sz))
      bMesh.setMatrixAt(i, m); bMesh.setColorAt(i, c.set(hex))
    })
    bMesh.castShadow = bMesh.receiveShadow = true
    scene.add(bMesh)
  }
  if (roofs.length) {
    const rMesh = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 4), matte, roofs.length)
    roofs.forEach(([x, y, z, r, h, ang, hex], i) => {
      q.setFromAxisAngle(upAxis, ang)
      m.compose(p.set(x, y, z), q, s.set(r, h, r))
      rMesh.setMatrixAt(i, m); rMesh.setColorAt(i, c.set(hex))
    })
    rMesh.castShadow = true
    scene.add(rMesh)
  }
  if (cyls.length) {
    const cyMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.85, 1, 1, 10), matte, cyls.length)
    cyls.forEach(([x, y, z, r, h, hex], i) => {
      m.compose(p.set(x, y, z), q.identity(), s.set(r, h, r))
      cyMesh.setMatrixAt(i, m); cyMesh.setColorAt(i, c.set(hex))
    })
    cyMesh.castShadow = cyMesh.receiveShadow = true
    scene.add(cyMesh)
  }

  const beaconMeshes = []
  if (beacons.length) {
    const bGeo = new THREE.SphereGeometry(0.18, 12, 8)
    for (const [bx, by, bz, hex] of beacons) {
      const bm = new THREE.Mesh(bGeo, new THREE.MeshStandardMaterial({ color: hex, emissive: hex, emissiveIntensity: dark ? 1.8 : 0.85, roughness: 0.2 }))
      bm.position.set(bx, by, bz)
      scene.add(bm)
      beaconMeshes.push(bm)
    }
  }

  // Soft diorama cotton-puff clouds + fog veil over FOG ideas
  const cloudSpheres = []
  for (const idea of world.ideas) {
    if (idea.level !== FOG || idea.revealed) continue
    const h = top.get(idea.id)
    for (let k = 0; k < 3; k++) {
      cloudSpheres.push([idea.x + (rng() - 0.5) * 2.0, h + 0.8 + rng() * 0.5, idea.z + (rng() - 0.5) * 2.0, 0.9 + rng() * 0.65, 0.48])
    }
  }
  for (let k = 0; k < 14; k++) {
    const cx = mid.x + (rng() - 0.5) * (span + 32)
    const cz = mid.z + (rng() - 0.5) * (span + 32)
    const cy = 9.5 + rng() * 4.5
    cloudSpheres.push([cx, cy, cz, 2.2 + rng() * 1.4, 0.9])
    cloudSpheres.push([cx + 1.5, cy - 0.15, cz + 0.4, 1.6 + rng() * 1.0, 0.75])
    cloudSpheres.push([cx - 1.3, cy - 0.2, cz - 0.3, 1.4 + rng() * 0.9, 0.7])
  }
  let cloudMesh = null
  if (cloudSpheres.length) {
    const cMat = new THREE.MeshStandardMaterial({ color: dark ? '#8d96b5' : '#ffffff', roughness: 0.95, transparent: true, opacity: dark ? 0.58 : 0.84, flatShading: true })
    cloudMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), cMat, cloudSpheres.length)
    cloudSpheres.forEach(([x, y, z, rx, ry], i) => {
      m.compose(p.set(x, y, z), q.identity(), s.set(rx, ry, rx * 0.82))
      cloudMesh.setMatrixAt(i, m)
    })
    scene.add(cloudMesh)
  }

  // Warm stone paths connecting prerequisites
  const trailMat = new THREE.LineDashedMaterial({ color: dark ? '#f4e4c2' : '#f7efd9', dashSize: 0.26, gapSize: 0.14, transparent: true, opacity: 0.92 })
  for (const rd of world.roads) {
    if (rd.from.level < OUTLINE || rd.to.level < OUTLINE) continue
    const pts = Array.from({ length: 36 }, (_, k) => {
      const t = k / 35
      const x = rd.from.x + (rd.to.x - rd.from.x) * t, z = rd.from.z + (rd.to.z - rd.from.z) * t
      return new THREE.Vector3(x, Math.max(terrain.sea + 0.04, terrace(terrain.height(x, z).h)) + 0.07, z)
    })
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), trailMat)
    line.computeLineDistances()
    scene.add(line)
  }

  const terracedTerrain = {
    sea: terrain.sea,
    height: (x, z) => { const r = terrain.height(x, z); return { ...r, h: terrace(r.h) } },
    peak: (i) => terrace(terrain.peak(i)),
  }

  const animate = (t) => {
    water.uniforms.uTime.value = t * 0.85
    if (cloudMesh) cloudMesh.position.x = Math.sin(t * 0.07) * 2.2
    for (let i = 0; i < beaconMeshes.length; i++) {
      beaconMeshes[i].material.emissiveIntensity = (dark ? 1.5 : 0.7) + 0.45 * Math.sin(t * 3.0 + i)
    }
  }
  const dispose = () => { heightMap.dispose(); waves.dispose() }

  return { scene, camera, land, mid, span, top, animate, terrain: terracedTerrain, dispose }
}
