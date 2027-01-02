import * as THREE from 'three'
import { Sky } from 'three/examples/jsm/objects/Sky.js'
import { DETAIL, FOG, GIST, OUTLINE, SUMMIT } from '../lib/earth.js'
import { makeTerrain } from '../lib/terrain.js'

const BLOCK = 0.56
const STEP_Y = 0.36

function rand(seed) {
  let s = seed >>> 0
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 }
}
function hashStr(str) {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619)
  return h >>> 0
}

// Per-island voxel biomes so each topic has an unmistakable spatial identity.
const BIOMES = [
  { name: 'oak', top: '#5da63f', mid: '#8c6239', sand: '#e3d59c', leaf: '#3f8a33', trunk: '#6b4a2b', rock: '#80848a', snow: '#f4f7fa' },
  { name: 'cherry', top: '#6cb34d', mid: '#8c6443', sand: '#eadcb0', leaf: '#f29cb8', trunk: '#4e3338', rock: '#87838a', snow: '#fcf5f8' },
  { name: 'taiga', top: '#4a7f46', mid: '#6e5239', sand: '#cfc39b', leaf: '#23593a', trunk: '#4b3624', rock: '#767d85', snow: '#eef4f8' },
  { name: 'desert', top: '#dfc57b', mid: '#c9a35d', sand: '#ebd798', leaf: '#4b8f3b', trunk: '#4f7d3a', rock: '#b88652', snow: '#f2e8cf' },
  { name: 'autumn', top: '#86a641', mid: '#875c38', sand: '#dfd09a', leaf: '#d96b27', trunk: '#593b25', rock: '#868078', snow: '#f6f3ee' },
  { name: 'mesa', top: '#c46c44', mid: '#9e4c32', sand: '#e2bd85', leaf: '#5c8a3d', trunk: '#664329', rock: '#8f523a', snow: '#f4ebe1' },
]

function makeVoxelWater(sunDir, dark, heightMap, landOrigin, landExtent) {
  const uniforms = THREE.UniformsUtils.merge([
    THREE.UniformsLib.fog,
    {
      uTime: { value: 0 },
      uHeightMap: { value: heightMap },
      uLandOrigin: { value: new THREE.Vector2(landOrigin.x, landOrigin.z) },
      uLandExtent: { value: landExtent },
      uSunDir: { value: sunDir.clone().normalize() },
      uDeep: { value: new THREE.Color(dark ? '#092238' : '#1b6491') },
      uShallow: { value: new THREE.Color(dark ? '#11586e' : '#32b8c6') },
      uFoam: { value: new THREE.Color(dark ? '#7fa7bd' : '#e6f7ff') },
      uSky: { value: new THREE.Color(dark ? '#2b3452' : '#9cc8ea') },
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
      uniform sampler2D uHeightMap;
      uniform vec2 uLandOrigin;
      uniform float uLandExtent;
      uniform vec3 uSunDir;
      uniform vec3 uDeep;
      uniform vec3 uShallow;
      uniform vec3 uFoam;
      uniform vec3 uSky;
      varying vec3 vWorldPos;

      float hash2(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }

      void main() {
        // Subtle blocky pixel grid shimmer evoking Minecraft water tiles
        vec2 tile = floor(vWorldPos.xz / 0.56);
        vec2 f = fract(vWorldPos.xz / 0.56);
        float tileNoise = hash2(tile + floor(uTime * 1.1) * 0.0);
        float wave = 0.5 + 0.5 * sin(tile.x * 0.45 + tile.y * 0.35 + uTime * 1.8 + tileNoise * 3.0);
        float gridLine = smoothstep(0.0, 0.08, f.x) * smoothstep(0.0, 0.08, f.y);

        vec2 landUv = (vWorldPos.xz - uLandOrigin) / uLandExtent + 0.5;
        float inBounds = step(0.0, landUv.x) * step(landUv.x, 1.0) * step(0.0, landUv.y) * step(landUv.y, 1.0);
        float terrainH = mix(-1.2, texture2D(uHeightMap, clamp(landUv, 0.0, 1.0)).r * 4.0 - 1.2, inBounds);
        float shallow = smoothstep(-0.72, -0.02, terrainH);

        vec3 base = mix(uDeep, uShallow, shallow * 0.88);
        base *= (0.9 + 0.14 * wave) * mix(0.95, 1.0, gridLine);

        vec3 V = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - max(V.y, 0.0), 3.5) * 0.42;
        vec3 col = mix(base, uSky, fresnel);

        float shore = smoothstep(-0.2, -0.02, terrainH) * (1.0 - smoothstep(0.0, 0.08, terrainH));
        float pixelFoam = step(0.42, wave) * shore;
        col = mix(col, uFoam, (shore * 0.35 + pixelFoam * 0.32));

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

  const elevation = dark ? 6 : 36
  const sunDir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - elevation), THREE.MathUtils.degToRad(220))
  const sky = new Sky()
  sky.scale.setScalar(2500)
  sky.material.uniforms.turbidity.value = dark ? 5 : 3
  sky.material.uniforms.rayleigh.value = dark ? 2.4 : 1.1
  sky.material.uniforms.mieCoefficient.value = 0.003
  sky.material.uniforms.mieDirectionalG.value = 0.8
  sky.material.uniforms.sunPosition.value.copy(sunDir)
  scene.add(sky)

  const pmrem = new THREE.PMREMGenerator(renderer)
  const skyScene = new THREE.Scene()
  skyScene.add(sky.clone())
  scene.environment = pmrem.fromScene(skyScene, 0, 0.1, 3000).texture
  scene.environmentIntensity = dark ? 0.25 : 0.35
  pmrem.dispose()
  scene.fog = new THREE.FogExp2(dark ? '#232c45' : '#bddbf2', dark ? 0.0055 : 0.004)

  scene.add(new THREE.HemisphereLight(dark ? '#93a8e0' : '#eaf5ff', dark ? '#1b2030' : '#657852', dark ? 0.9 : 1.35))
  const sun = new THREE.DirectionalLight(dark ? '#ffba82' : '#fff5de', dark ? 1.8 : 3.1)
  sun.position.copy(sunDir).multiplyScalar(span + 40).add(mid)
  sun.target.position.copy(mid)
  sun.castShadow = true
  sun.shadow.mapSize.set(1024, 1024)
  const sc = sun.shadow.camera
  sc.left = sc.bottom = -(span / 2 + 16)
  sc.right = sc.top = span / 2 + 16
  sc.near = 1
  sc.far = span * 2 + 120
  sun.shadow.bias = -0.0005
  sun.shadow.normalBias = 0.03
  scene.add(sun, sun.target)

  const terrain = makeTerrain(world)
  const extent = span + 30
  const rng = rand(world.ideas.length * 97 + 19)

  // Assign each region a deterministic biome palette
  const regionBiome = world.regions.map((reg) => ({
    reg,
    biome: BIOMES[hashStr(reg.id) % BIOMES.length],
  }))
  const biomeAt = (x, z) => {
    let best = regionBiome[0]?.biome ?? BIOMES[0], bestD = Infinity
    for (const { reg, biome } of regionBiome) {
      const d = Math.hypot(x - reg.x, z - reg.z)
      if (d < bestD) { bestD = d; best = biome }
    }
    return best
  }

  // Heightmap texture for fast single-pass voxel coastal shallows + foam
  const hmSegs = Math.min(180, Math.ceil(extent / 0.45))
  const heightData = new Uint8Array((hmSegs + 1) * (hmSegs + 1))
  for (let iz = 0; iz <= hmSegs; iz++) {
    const z = mid.z - extent / 2 + (iz / hmSegs) * extent
    for (let ix = 0; ix <= hmSegs; ix++) {
      const x = mid.x - extent / 2 + (ix / hmSegs) * extent
      const { h } = terrain.height(x, z)
      heightData[iz * (hmSegs + 1) + ix] = Math.max(0, Math.min(255, Math.round(((h + 1.2) / 4.0) * 255)))
    }
  }
  const heightMap = new THREE.DataTexture(heightData, hmSegs + 1, hmSegs + 1, THREE.RedFormat)
  heightMap.magFilter = THREE.LinearFilter
  heightMap.minFilter = THREE.LinearFilter
  heightMap.wrapS = THREE.ClampToEdgeWrapping
  heightMap.wrapT = THREE.ClampToEdgeWrapping
  heightMap.needsUpdate = true

  // Quantize each island region into crisp voxel columns (only sampling inside region bounds for speed!)
  const blocks = [] // [x, y, z, sx, sy, sz, colorHex]
  const seenCell = new Set()
  const fogTint = new THREE.Color('#97a699')
  const tmpColor = new THREE.Color()

  const addBlock = (x, y, z, sx, sy, sz, colorHex, fogAmt = 0) => {
    tmpColor.set(colorHex)
    if (fogAmt > 0) tmpColor.lerp(fogTint, fogAmt)
    blocks.push([x, y, z, sx, sy, sz, tmpColor.getHex()])
  }

  const treeSpots = []
  for (const { reg, biome } of regionBiome) {
    const rPad = reg.radius + 3.2
    const x0 = Math.floor((reg.x - rPad) / BLOCK)
    const x1 = Math.ceil((reg.x + rPad) / BLOCK)
    const z0 = Math.floor((reg.z - rPad) / BLOCK)
    const z1 = Math.ceil((reg.z + rPad) / BLOCK)
    for (let gx = x0; gx <= x1; gx++) {
      for (let gz = z0; gz <= z1; gz++) {
        const key = (gx + 8192) * 16384 + (gz + 8192)
        if (seenCell.has(key)) continue
        const x = gx * BLOCK, z = gz * BLOCK
        const { h, level } = terrain.height(x, z)
        if (h <= -0.04) continue
        seenCell.add(key)
        const steps = Math.max(1, Math.round((h + 0.12) / STEP_Y))
        const topY = steps * STEP_Y
        const fogAmt = [0.38, 0.22, 0.08, 0.02, 0][level]
        // Lower cliff/dirt base column
        if (steps > 1) {
          const baseH = (steps - 1) * STEP_Y + 0.24
          const cliffColor = steps >= 5 ? biome.rock : biome.mid
          addBlock(x, baseH / 2 - 0.24, z, BLOCK, baseH, BLOCK, cliffColor, fogAmt * 0.7)
        }
        // Top cap voxel (sand on shore, biome grass mid, stone/snow high)
        const capColor = steps === 1 ? biome.sand : steps >= 6 ? biome.snow : steps >= 5 ? biome.rock : biome.top
        addBlock(x, topY - STEP_Y / 2, z, BLOCK, STEP_Y, BLOCK, capColor, fogAmt)
        // Candidate voxel tree spot
        if (steps >= 2 && steps <= 4 && level >= 2 && rng() < 0.065) {
          treeSpots.push([x, topY, z, biome])
        }
      }
    }
  }

  // Voxel trees (blocky trunk + 2-tier pixel leaf canopy)
  for (const [tx, ty, tz, biome] of treeSpots) {
    const h = 0.7 + Math.floor(rng() * 2) * 0.35
    addBlock(tx, ty + h / 2, tz, 0.22, h, 0.22, biome.trunk)
    addBlock(tx, ty + h + 0.24, tz, 0.78, 0.44, 0.78, biome.leaf)
    addBlock(tx, ty + h + 0.56, tz, 0.46, 0.34, 0.46, biome.leaf)
  }

  // Mastery voxel structures right on each concept spot!
  // OUTLINE: small stepping cairn; GIST: stone pillar; DETAIL: voxel watchtower; SUMMIT: voxel castle + gold beacon!
  const top = new Map()
  const beacons = []
  for (const idea of world.ideas) {
    const rawH = Math.max(0.2, terrain.peak(idea))
    const groundY = Math.max(1, Math.round((rawH + 0.12) / STEP_Y)) * STEP_Y
    const biome = biomeAt(idea.x, idea.z)
    let peakY = groundY
    if (idea.level === OUTLINE) {
      addBlock(idea.x, groundY + 0.18, idea.z, 0.44, 0.36, 0.44, biome.rock)
      peakY = groundY + 0.36
    } else if (idea.level === GIST) {
      addBlock(idea.x, groundY + 0.24, idea.z, 0.56, 0.48, 0.56, '#b8b2a6')
      addBlock(idea.x, groundY + 0.64, idea.z, 0.34, 0.32, 0.34, '#d9cfa8')
      peakY = groundY + 0.8
    } else if (idea.level === DETAIL) {
      // Voxel watchtower
      addBlock(idea.x, groundY + 0.5, idea.z, 0.64, 1.0, 0.64, '#b8b5ad')
      addBlock(idea.x, groundY + 1.12, idea.z, 0.82, 0.26, 0.82, '#8b8882')
      addBlock(idea.x, groundY + 1.38, idea.z, 0.34, 0.28, 0.34, '#f0c451')
      peakY = groundY + 1.52
    } else if (idea.level === SUMMIT) {
      // Multi-tier voxel fortress tower + battlements + glowing gold beacon cube
      addBlock(idea.x, groundY + 0.3, idea.z, 1.12, 0.6, 1.12, '#9a9894')
      addBlock(idea.x, groundY + 0.95, idea.z, 0.78, 0.75, 0.78, '#d4cfc4')
      addBlock(idea.x, groundY + 1.46, idea.z, 0.96, 0.26, 0.96, '#84827e')
      for (const [ox, oz] of [[-0.36, -0.36], [0.36, -0.36], [-0.36, 0.36], [0.36, 0.36]]) {
        addBlock(idea.x + ox, groundY + 1.68, idea.z + oz, 0.22, 0.2, 0.22, '#d4cfc4')
      }
      beacons.push([idea.x, groundY + 1.88, idea.z])
      peakY = groundY + 2.1
    }
    top.set(idea.id, peakY)
  }

  // Build single InstancedMesh for ALL terrain + trees + buildings (1 draw call!)
  const boxGeo = new THREE.BoxGeometry(1, 1, 1)
  const voxelMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.88, metalness: 0.02 })
  const land = new THREE.InstancedMesh(boxGeo, voxelMat, Math.max(1, blocks.length))
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3()
  const c = new THREE.Color()
  blocks.forEach(([x, y, z, sx, sy, sz, hex], i) => {
    m.compose(p.set(x, y, z), q, s.set(sx, sy, sz))
    land.setMatrixAt(i, m)
    c.setHex(hex)
    land.setColorAt(i, c)
  })
  land.castShadow = true
  land.receiveShadow = true
  scene.add(land)

  // Glowing rotating gold mastery crystals/beacons atop Summit voxel towers
  const beaconMeshes = []
  if (beacons.length) {
    const bGeo = new THREE.BoxGeometry(0.32, 0.32, 0.32)
    const bMat = new THREE.MeshStandardMaterial({ color: '#ffd24d', emissive: '#e09a14', emissiveIntensity: dark ? 1.1 : 0.45, roughness: 0.25, metalness: 0.4 })
    for (const [bx, by, bz] of beacons) {
      const bm = new THREE.Mesh(bGeo, bMat)
      bm.position.set(bx, by, bz)
      bm.castShadow = true
      scene.add(bm)
      beaconMeshes.push(bm)
    }
  }

  // Blocky Minecraft clouds (1 InstancedMesh) + low voxel fog blocks over FOG ideas
  const cloudBlocks = []
  for (const idea of world.ideas) {
    if (idea.level !== FOG || idea.revealed) continue
    const h = top.get(idea.id)
    for (let k = 0; k < 3; k++) {
      cloudBlocks.push([idea.x + (rng() - 0.5) * 2.0, h + 1.1 + rng() * 0.6, idea.z + (rng() - 0.5) * 2.0, 1.4 + rng() * 1.1, 0.36, 1.2 + rng() * 0.9])
    }
  }
  for (let k = 0; k < 16; k++) {
    const cx = mid.x + (rng() - 0.5) * (span + 34)
    const cz = mid.z + (rng() - 0.5) * (span + 34)
    const cy = 10 + rng() * 4
    cloudBlocks.push([cx, cy, cz, 4.2 + rng() * 3.8, 0.65, 2.4 + rng() * 2.4])
    cloudBlocks.push([cx + 1.4, cy + 0.42, cz + 0.4, 2.6 + rng() * 2.0, 0.52, 1.8 + rng() * 1.4])
  }
  let cloudGroup = null
  if (cloudBlocks.length) {
    const cMat = new THREE.MeshStandardMaterial({ color: dark ? '#8d96b3' : '#ffffff', roughness: 0.95, transparent: true, opacity: dark ? 0.62 : 0.86 })
    cloudGroup = new THREE.InstancedMesh(boxGeo, cMat, cloudBlocks.length)
    cloudBlocks.forEach(([x, y, z, sx, sy, sz], i) => {
      m.compose(p.set(x, y, z), q, s.set(sx, sy, sz))
      cloudGroup.setMatrixAt(i, m)
    })
    scene.add(cloudGroup)
  }

  // Stepped voxel bridges/paths between prerequisites
  const pathBlocks = []
  for (const rd of world.roads) {
    if (rd.from.level < OUTLINE || rd.to.level < OUTLINE) continue
    const dist = Math.hypot(rd.to.x - rd.from.x, rd.to.z - rd.from.z)
    const n = Math.max(4, Math.ceil(dist / 0.48))
    for (let k = 1; k < n; k++) {
      const t = k / n
      const x = rd.from.x + (rd.to.x - rd.from.x) * t
      const z = rd.from.z + (rd.to.z - rd.from.z) * t
      const h = terrain.height(x, z).h
      const y = Math.max(0.18, Math.round((h + 0.12) / STEP_Y) * STEP_Y + 0.05)
      pathBlocks.push([x, y, z])
    }
  }
  if (pathBlocks.length) {
    const pMat = new THREE.MeshStandardMaterial({ color: '#d8c090', roughness: 0.9 })
    const pMesh = new THREE.InstancedMesh(boxGeo, pMat, pathBlocks.length)
    pathBlocks.forEach(([x, y, z], i) => {
      m.compose(p.set(x, y, z), q, s.set(0.38, 0.1, 0.38))
      pMesh.setMatrixAt(i, m)
    })
    scene.add(pMesh)
  }

  const water = makeVoxelWater(sunDir, dark, heightMap, mid, extent)
  water.mesh.position.y = terrain.sea
  scene.add(water.mesh)
  wake()

  const animate = (t) => {
    water.uniforms.uTime.value = t
    if (cloudGroup) cloudGroup.position.x = Math.sin(t * 0.06) * 2.5
    for (let i = 0; i < beaconMeshes.length; i++) {
      beaconMeshes[i].rotation.y = t * 1.4 + i
      beaconMeshes[i].position.y = beacons[i][1] + Math.sin(t * 2.4 + i) * 0.08
    }
  }
  const dispose = () => { heightMap.dispose() }

  return { scene, camera, land, mid, span, top, animate, terrain, dispose }
}
