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

// Per-district architectural palettes (Monument Valley / Mediterranean scholarly campus)
const DISTRICTS = [
  { name: 'terracotta', stone: '#eee7da', plinth: '#dfd5c3', accent: '#c96b4b', dome: '#d49a3a', garden: '#527853' },
  { name: 'pine', stone: '#ebeae3', plinth: '#d6dbd4', accent: '#2f6b57', dome: '#c89b3c', garden: '#3f6e52' },
  { name: 'cobalt', stone: '#eaeef2', plinth: '#d5dde6', accent: '#3d638a', dome: '#d8a648', garden: '#4e7768' },
  { name: 'ochre', stone: '#f2eadb', plinth: '#e3d5bc', accent: '#c98a38', dome: '#b56c3b', garden: '#677c48' },
  { name: 'rose', stone: '#f0e7e5', plinth: '#e0d1ce', accent: '#a85f6b', dome: '#d4a149', garden: '#4c7258' },
  { name: 'verdigris', stone: '#e9eee9', plinth: '#d3ded6', accent: '#3c7a78', dome: '#cfa045', garden: '#477255' },
]

function makeCampusPool(sunDir, dark, heightMap, landOrigin, landExtent) {
  const uniforms = THREE.UniformsUtils.merge([
    THREE.UniformsLib.fog,
    {
      uTime: { value: 0 },
      uHeightMap: { value: heightMap },
      uLandOrigin: { value: new THREE.Vector2(landOrigin.x, landOrigin.z) },
      uLandExtent: { value: landExtent },
      uSunDir: { value: sunDir.clone().normalize() },
      uGround: { value: new THREE.Color(dark ? '#171c28' : '#d7e3e4') },
      uPool: { value: new THREE.Color(dark ? '#1d3247' : '#86b5bd') },
      uRim: { value: new THREE.Color(dark ? '#41556c' : '#efe9dd') },
      uSky: { value: new THREE.Color(dark ? '#2d354f' : '#e6eff5') },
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
      uniform vec3 uGround;
      uniform vec3 uPool;
      uniform vec3 uRim;
      uniform vec3 uSky;
      varying vec3 vWorldPos;

      void main() {
        // Subtle architectural stone-grid reflection across calm reflecting pools
        vec2 g = abs(fract(vWorldPos.xz * 0.25) - 0.5);
        float tile = smoothstep(0.47, 0.5, max(g.x, g.y));
        float ripple = sin(vWorldPos.x * 1.4 + uTime * 0.9) * cos(vWorldPos.z * 1.3 - uTime * 0.7) * 0.03;

        vec2 landUv = (vWorldPos.xz - uLandOrigin) / uLandExtent + 0.5;
        float inBounds = step(0.0, landUv.x) * step(landUv.x, 1.0) * step(0.0, landUv.y) * step(landUv.y, 1.0);
        float terrainH = mix(-1.2, texture2D(uHeightMap, clamp(landUv, 0.0, 1.0)).r * 4.0 - 1.2, inBounds);
        float nearCourtyard = smoothstep(-0.85, -0.05, terrainH);

        vec3 base = mix(uGround, uPool, nearCourtyard * 0.75) + ripple;
        base = mix(base, uRim, tile * 0.14);

        vec3 V = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - max(V.y, 0.0), 3.0) * 0.45;
        vec3 col = mix(base, uSky, fresnel);

        float edgeHalo = smoothstep(-0.14, -0.01, terrainH) * (1.0 - smoothstep(0.01, 0.09, terrainH));
        col = mix(col, uRim, edgeHalo * 0.55);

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

  const elevation = dark ? 7 : 26
  const sunDir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - elevation), THREE.MathUtils.degToRad(210))
  const sky = new Sky()
  sky.scale.setScalar(2500)
  sky.material.uniforms.turbidity.value = dark ? 6 : 3.5
  sky.material.uniforms.rayleigh.value = dark ? 2.5 : 1.2
  sky.material.uniforms.mieCoefficient.value = 0.004
  sky.material.uniforms.mieDirectionalG.value = 0.8
  sky.material.uniforms.sunPosition.value.copy(sunDir)
  scene.add(sky)

  const pmrem = new THREE.PMREMGenerator(renderer)
  const skyScene = new THREE.Scene()
  skyScene.add(sky.clone())
  scene.environment = pmrem.fromScene(skyScene, 0, 0.1, 3000).texture
  scene.environmentIntensity = dark ? 0.28 : 0.42
  pmrem.dispose()
  scene.fog = new THREE.FogExp2(dark ? '#1c2233' : '#dce6eb', dark ? 0.005 : 0.0038)

  scene.add(new THREE.HemisphereLight(dark ? '#99a8d8' : '#fff7eb', dark ? '#1f1d28' : '#8d8374', dark ? 0.95 : 1.35))
  const sun = new THREE.DirectionalLight(dark ? '#ffba84' : '#fff0d6', dark ? 1.8 : 2.9)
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
  const rng = rand(world.ideas.length * 131 + 7)

  const regionPalette = new Map(world.regions.map((r) => [r.id, DISTRICTS[hashStr(r.id) % DISTRICTS.length]]))

  // Heightmap texture for reflecting pools around courtyards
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

  // Stepped travertine plaza terraces for every region + individual concept plazas
  const boxes = [] // [x, y, z, sx, sy, sz, rotY, color]
  const cyls = []  // [x, y, z, rx, sy, rz, color]
  const cones = [] // [x, y, z, r, h, color]
  const domes = [] // [x, y, z, r, sy, color]
  const lanterns = [] // [x, y, z, r, color]

  // Build stepped octagonal/circular campus courtyards under each island's ideas
  for (const reg of world.regions) {
    const pal = regionPalette.get(reg.id)
    // Main district foundation plinth spanning the ideas
    for (const idea of reg.ideas) {
      cyls.push([idea.x, 0.14, idea.z, 2.35, 0.34, 2.35, pal.plinth])
      cyls.push([idea.x, 0.32, idea.z, 2.02, 0.22, 2.02, pal.stone])
      // Ring of garden cypresses & hedge planters along the courtyard rim
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2 + rng() * 1.4
        const gx = idea.x + Math.cos(a) * 1.72
        const gz = idea.z + Math.sin(a) * 1.72
        // Don't plant on top of another idea
        if (reg.ideas.some((o) => o !== idea && Math.hypot(o.x - gx, o.z - gz) < 1.3)) continue
        const ch = 0.65 + rng() * 0.45
        cyls.push([gx, 0.46, gz, 0.16, 0.12, 0.16, pal.accent])
        cones.push([gx, 0.52 + ch / 2, gz, 0.16, ch, pal.garden])
      }
    }
  }

  // Architectural Memory Palace monuments at each concept (Method of Loci landmarks!)
  const top = new Map()
  const baseY = 0.43
  for (const idea of world.ideas) {
    const pal = regionPalette.get(idea.island) ?? DISTRICTS[0]
    let peakY = baseY + 0.3
    if (idea.level === FOG) {
      // Quiet veiled stone foundation slab
      boxes.push([idea.x, baseY + 0.08, idea.z, 1.1, 0.16, 1.1, 0, pal.plinth])
      peakY = baseY + 0.28
    } else if (idea.level === OUTLINE) {
      // Stepped pedestal + single obelisk/column stub
      boxes.push([idea.x, baseY + 0.12, idea.z, 1.25, 0.24, 1.25, 0, pal.stone])
      cyls.push([idea.x, baseY + 0.48, idea.z, 0.22, 0.5, 0.22, pal.plinth])
      peakY = baseY + 0.8
    } else if (idea.level === GIST) {
      // Classical open-air colonnade pavilion (4 columns + entablature roof)
      boxes.push([idea.x, baseY + 0.14, idea.z, 1.5, 0.28, 1.5, 0, pal.stone])
      for (const [ox, oz] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]]) {
        cyls.push([idea.x + ox, baseY + 0.68, idea.z + oz, 0.09, 0.84, 0.09, '#f6f2ea'])
      }
      boxes.push([idea.x, baseY + 1.16, idea.z, 1.55, 0.18, 1.55, 0, pal.accent])
      peakY = baseY + 1.32
    } else if (idea.level === DETAIL) {
      // Two-story classical library hall with colonnade + pitched pediment roof + warm lantern
      boxes.push([idea.x, baseY + 0.16, idea.z, 1.8, 0.32, 1.5, 0, pal.plinth])
      boxes.push([idea.x, baseY + 0.72, idea.z, 1.35, 0.82, 1.08, 0, pal.stone])
      for (const [ox, oz] of [[-0.74, -0.56], [0, -0.56], [0.74, -0.56], [-0.74, 0.56], [0, 0.56], [0.74, 0.56]]) {
        cyls.push([idea.x + ox, baseY + 0.74, idea.z + oz, 0.075, 0.86, 0.075, '#f8f4ec'])
      }
      boxes.push([idea.x, baseY + 1.24, idea.z, 1.86, 0.16, 1.56, 0, pal.accent])
      cones.push([idea.x, baseY + 1.58, idea.z, 1.12, 0.55, pal.accent])
      lanterns.push([idea.x, baseY + 1.9, idea.z, 0.12, '#ffd87a'])
      peakY = baseY + 2.05
    } else if (idea.level === SUMMIT) {
      // Grand Domed Rotunda / Observatory with 8-column ring, copper/gold dome, and glowing finial
      cyls.push([idea.x, baseY + 0.14, idea.z, 1.32, 0.28, 1.32, pal.plinth])
      cyls.push([idea.x, baseY + 0.34, idea.z, 1.14, 0.18, 1.14, pal.stone])
      cyls.push([idea.x, baseY + 0.94, idea.z, 0.78, 1.06, 0.78, pal.stone])
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2
        cyls.push([idea.x + Math.cos(a) * 0.96, baseY + 0.94, idea.z + Math.sin(a) * 0.96, 0.07, 1.06, 0.07, '#faf6ee'])
      }
      cyls.push([idea.x, baseY + 1.54, idea.z, 1.12, 0.16, 1.12, pal.accent])
      domes.push([idea.x, baseY + 1.62, idea.z, 0.92, 0.78, pal.dome])
      cyls.push([idea.x, baseY + 2.48, idea.z, 0.18, 0.22, 0.18, '#faf6ee'])
      lanterns.push([idea.x, baseY + 2.68, idea.z, 0.16, '#ffe07d'])
      peakY = baseY + 2.88
    }
    top.set(idea.id, peakY)
  }

  // Stone colonnade walkways / bridges linking prerequisites
  for (const rd of world.roads) {
    if (rd.from.level < OUTLINE || rd.to.level < OUTLINE) continue
    const dx = rd.to.x - rd.from.x, dz = rd.to.z - rd.from.z
    const dist = Math.hypot(dx, dz)
    const ang = Math.atan2(dx, dz)
    const pal = regionPalette.get(rd.from.island) ?? DISTRICTS[0]
    boxes.push([(rd.from.x + rd.to.x) / 2, 0.34, (rd.from.z + rd.to.z) / 2, 0.44, 0.14, dist, ang, pal.stone])
    // Delicate walkway bollards along the bridge
    const steps = Math.max(2, Math.floor(dist / 1.4))
    for (let k = 1; k < steps; k++) {
      const t = k / steps
      const bx = rd.from.x + dx * t, bz = rd.from.z + dz * t
      const nx = -dz / dist * 0.2, nz = dx / dist * 0.2
      cyls.push([bx + nx, 0.48, bz + nz, 0.04, 0.18, 0.04, pal.accent])
      cyls.push([bx - nx, 0.48, bz - nz, 0.04, 0.18, 0.04, pal.accent])
    }
  }

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color()
  const upAxis = new THREE.Vector3(0, 1, 0)
  const archMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.78, metalness: 0.04 })
  const domeMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.42, metalness: 0.35 })

  const cylMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 16), archMat, Math.max(1, cyls.length))
  cyls.forEach(([x, y, z, rx, sy, rz, hex], i) => {
    m.compose(p.set(x, y, z), q.identity(), s.set(rx, sy, rz))
    cylMesh.setMatrixAt(i, m)
    cylMesh.setColorAt(i, c.set(hex))
  })
  cylMesh.castShadow = cylMesh.receiveShadow = true
  scene.add(cylMesh)

  if (boxes.length) {
    const boxMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), archMat, boxes.length)
    boxes.forEach(([x, y, z, sx, sy, sz, rotY, hex], i) => {
      q.setFromAxisAngle(upAxis, rotY)
      m.compose(p.set(x, y, z), q, s.set(sx, sy, sz))
      boxMesh.setMatrixAt(i, m)
      boxMesh.setColorAt(i, c.set(hex))
    })
    boxMesh.castShadow = boxMesh.receiveShadow = true
    scene.add(boxMesh)
  }

  if (cones.length) {
    const coneMesh = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 8), archMat, cones.length)
    cones.forEach(([x, y, z, r, h, hex], i) => {
      m.compose(p.set(x, y, z), q.identity(), s.set(r, h, r))
      coneMesh.setMatrixAt(i, m)
      coneMesh.setColorAt(i, c.set(hex))
    })
    coneMesh.castShadow = coneMesh.receiveShadow = true
    scene.add(coneMesh)
  }

  if (domes.length) {
    const domeGeo = new THREE.SphereGeometry(1, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2)
    const domeMesh = new THREE.InstancedMesh(domeGeo, domeMat, domes.length)
    domes.forEach(([x, y, z, r, sy, hex], i) => {
      m.compose(p.set(x, y, z), q.identity(), s.set(r, sy, r))
      domeMesh.setMatrixAt(i, m)
      domeMesh.setColorAt(i, c.set(hex))
    })
    domeMesh.castShadow = domeMesh.receiveShadow = true
    scene.add(domeMesh)
  }

  const lanternMeshes = []
  if (lanterns.length) {
    const lGeo = new THREE.OctahedronGeometry(1, 1)
    const lMat = new THREE.MeshStandardMaterial({ color: '#ffea9c', emissive: '#f0a629', emissiveIntensity: dark ? 1.6 : 0.7, roughness: 0.2 })
    for (const [lx, ly, lz, r] of lanterns) {
      const lm = new THREE.Mesh(lGeo, lMat)
      lm.position.set(lx, ly, lz)
      lm.scale.setScalar(r)
      scene.add(lm)
      lanternMeshes.push([lm, ly])
    }
  }

  // Soft translucent mist veil over FOG concepts
  const fogItems = world.ideas.filter((x) => x.level === FOG && !x.revealed)
  let mistMesh = null
  if (fogItems.length) {
    const mGeo = new THREE.SphereGeometry(1, 12, 8)
    const mMat = new THREE.MeshStandardMaterial({ color: dark ? '#7e88a8' : '#ffffff', transparent: true, opacity: dark ? 0.34 : 0.56, roughness: 1, depthWrite: false })
    mistMesh = new THREE.InstancedMesh(mGeo, mMat, fogItems.length * 2)
    fogItems.forEach((idea, i) => {
      m.compose(p.set(idea.x, baseY + 0.55, idea.z), q.identity(), s.set(1.5, 0.45, 1.5))
      mistMesh.setMatrixAt(i * 2, m)
      m.compose(p.set(idea.x + 0.4, baseY + 0.85, idea.z - 0.3), q.identity(), s.set(1.05, 0.35, 1.05))
      mistMesh.setMatrixAt(i * 2 + 1, m)
    })
    scene.add(mistMesh)
  }

  const pool = makeCampusPool(sunDir, dark, heightMap, mid, extent)
  pool.mesh.position.y = terrain.sea
  scene.add(pool.mesh)
  wake()

  const campusTerrain = {
    sea: terrain.sea,
    height: (x, z) => {
      const base = terrain.height(x, z)
      return { ...base, h: base.h > -0.05 ? baseY : -0.4 }
    },
    peak: (i) => top.get(i.id) ?? baseY,
  }

  const animate = (t) => {
    pool.uniforms.uTime.value = t
    for (let i = 0; i < lanternMeshes.length; i++) {
      const [lm, ly] = lanternMeshes[i]
      lm.rotation.y = t * 0.9 + i
      lm.position.y = ly + Math.sin(t * 2 + i) * 0.05
    }
  }
  const dispose = () => { heightMap.dispose() }

  return { scene, camera, land: cylMesh, mid, span, top, animate, terrain: campusTerrain, dispose }
}
