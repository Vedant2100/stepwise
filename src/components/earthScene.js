import * as THREE from 'three'
import { Sky } from 'three/examples/jsm/objects/Sky.js'
import { FOG, OUTLINE, SUMMIT } from '../lib/earth.js'
import { landColor, makeTerrain } from '../lib/terrain.js'

const GOLD = '#e0a930'
const TREES = [0, 0, 0.22, 0.5, 0.72]
const ROCKS = [0, 0, 0, 0.12, 0.2]

function rand(seed) {
  let s = seed >>> 0
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 }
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
      uSunColor: { value: new THREE.Color(dark ? '#ffc08a' : '#ffffff') },
      uWaterColor: { value: new THREE.Color(dark ? '#071d2f' : '#0f4763') },
      uShallowColor: { value: new THREE.Color(dark ? '#0d4a5a' : '#1fa6b0') },
      uFoamColor: { value: new THREE.Color(dark ? '#8ca6b8' : '#eef7fc') },
      uFoamStrength: { value: dark ? 0.28 : 0.62 },
      uSkyHorizon: { value: new THREE.Color(dark ? '#5a5f78' : '#ddeaf4') },
      uSkyZenith: { value: new THREE.Color(dark ? '#1c2944' : '#7ba6cc') },
      uSize: { value: 0.3 },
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
        vec2 uv2 = uv / vec2(890.7, 980.3) + vec2(uTime / 101.0, uTime / 97.0);
        vec2 uv3 = uv / vec2(1091.0, 1027.0) - vec2(uTime / 109.0, uTime / -113.0);
        vec4 n = texture2D(uNormals, uv0) + texture2D(uNormals, uv1) + texture2D(uNormals, uv2) + texture2D(uNormals, uv3);
        vec3 s = (n.xyz * 0.5 - 1.0);
        return normalize(vec3(s.x * 1.4, 2.2, s.y * 1.4));
      }

      void main() {
        vec3 N = sampleNormal(vWorldPos.xz * uSize * 2.5);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float theta = max(dot(V, N), 0.0);
        float rf0 = 0.24;
        float reflectance = rf0 + (1.0 - rf0) * pow(1.0 - theta, 4.0);
        vec3 R = reflect(-V, N);
        float skyMix = clamp(pow(max(R.y, 0.0), 0.55), 0.0, 1.0);
        vec3 skyRefl = mix(uSkyHorizon, uSkyZenith, skyMix);
        float diffuse = max(dot(uSunDir, N), 0.0);

        vec2 landUv = (vWorldPos.xz - uLandOrigin) / uLandExtent + 0.5;
        float inBounds = step(0.0, landUv.x) * step(landUv.x, 1.0) * step(0.0, landUv.y) * step(landUv.y, 1.0);
        float terrainH = mix(-1.2, texture2D(uHeightMap, clamp(landUv, 0.0, 1.0)).r * 4.0 - 1.2, inBounds);
        float shallow = smoothstep(-0.68, -0.02, terrainH);
        vec3 seaTint = mix(uWaterColor, uShallowColor, shallow * 0.85);

        vec3 scatter = (seaTint * (0.48 + 0.52 * diffuse)) * (0.72 + 0.28 * skyRefl);
        float spec = pow(max(dot(R, uSunDir), 0.0), 120.0) * 0.85;
        vec3 col = mix(scatter, skyRefl * 1.4, reflectance * (1.0 - shallow * 0.35)) + uSunColor * spec;

        float shoreBand = smoothstep(-0.15, -0.01, terrainH) * (1.0 - smoothstep(0.01, 0.07, terrainH));
        float surf = 0.5 + 0.5 * sin(terrainH * 52.0 - uTime * 2.1 + (N.x + N.z) * 4.5);
        col = mix(col, uFoamColor, shoreBand * (0.42 + 0.58 * surf) * uFoamStrength);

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

function makeClouds(items, puff, dark) {
  const base = new THREE.PlaneGeometry(1, 1)
  const geo = new THREE.InstancedBufferGeometry()
  geo.index = base.index
  geo.attributes.position = base.attributes.position
  geo.attributes.uv = base.attributes.uv
  const n = items.length
  const centers = new Float32Array(n * 3)
  const scales = new Float32Array(n * 2)
  const motion = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    const c = items[i]
    centers[i * 3] = c.x
    centers[i * 3 + 1] = c.y
    centers[i * 3 + 2] = c.z
    scales[i * 2] = c.size
    scales[i * 2 + 1] = c.size * 0.62
    motion[i * 3] = c.speed
    motion[i * 3 + 1] = c.phase
    motion[i * 3 + 2] = c.opacity
  }
  geo.setAttribute('aCenter', new THREE.InstancedBufferAttribute(centers, 3))
  geo.setAttribute('aScale', new THREE.InstancedBufferAttribute(scales, 2))
  geo.setAttribute('aMotion', new THREE.InstancedBufferAttribute(motion, 3))
  geo.instanceCount = n

  const uniforms = THREE.UniformsUtils.merge([
    THREE.UniformsLib.fog,
    {
      uTime: { value: 0 },
      uMap: { value: puff },
      uColor: { value: new THREE.Color(dark ? '#b8b4c8' : '#ffffff') },
    },
  ])
  const mat = new THREE.ShaderMaterial({
    uniforms,
    fog: true,
    transparent: true,
    depthWrite: false,
    vertexShader: `
      #include <fog_pars_vertex>
      attribute vec3 aCenter;
      attribute vec2 aScale;
      attribute vec3 aMotion;
      uniform float uTime;
      varying vec2 vUv;
      varying float vOpacity;
      void main() {
        vUv = uv;
        vOpacity = aMotion.z;
        vec3 center = aCenter;
        center.x += sin(uTime * aMotion.x * 0.2 + aMotion.y) * 0.8;
        center.z += cos(uTime * aMotion.x * 0.15 + aMotion.y) * 0.5;
        vec4 mvPosition = modelViewMatrix * vec4(center, 1.0);
        mvPosition.xy += position.xy * aScale;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      #include <fog_pars_fragment>
      uniform sampler2D uMap;
      uniform vec3 uColor;
      varying vec2 vUv;
      varying float vOpacity;
      void main() {
        vec4 tex = texture2D(uMap, vUv);
        float alpha = tex.a * vOpacity;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(tex.rgb * uColor, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.frustumCulled = false
  mesh.renderOrder = 2
  return { mesh, uniforms }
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
  sun.shadow.mapSize.set(1024, 1024)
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
  const segs = Math.min(200, Math.ceil(extent / 0.28))
  const geo = new THREE.PlaneGeometry(extent, extent, segs, segs)
  geo.rotateX(-Math.PI / 2)
  const pos = geo.attributes.position
  const levels = new Uint8Array(pos.count)
  const sharpness = new Float32Array(pos.count)
  const heightData = new Uint8Array(pos.count)
  for (let k = 0; k < pos.count; k++) {
    const x = pos.getX(k) + mid.x, z = pos.getZ(k) + mid.z
    const { h, level, sharp } = terrain.height(x, z)
    pos.setXYZ(k, x, h, z)
    levels[k] = level
    sharpness[k] = sharp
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
  for (let k = 0; k < pos.count; k++) {
    const [r, g, b] = landColor(pos.getY(k), levels[k], nrm.getY(k), pos.getX(k), pos.getZ(k))
    tint.setRGB(r, g, b, THREE.SRGBColorSpace)
    colors[k * 3] = tint.r
    colors[k * 3 + 1] = tint.g
    colors[k * 3 + 2] = tint.b
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  geo.setAttribute('sharp', new THREE.BufferAttribute(sharpness, 1))
  const loader = new THREE.TextureLoader()
  const detail = loader.load('/earth/detail.jpg', wake)
  detail.wrapS = detail.wrapT = THREE.RepeatWrapping
  detail.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy())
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

  const waves = loader.load('/earth/waternormals.jpg', wake)
  waves.wrapS = waves.wrapT = THREE.RepeatWrapping
  const water = makeWater(waves, sunDir, dark, heightMap, mid, extent)
  water.mesh.position.y = terrain.sea
  scene.add(water.mesh)

  const r = rand(world.ideas.length * 97 + 13)
  const trees = [], rocks = []
  const row = segs + 1
  const cellSize = extent / segs
  for (let k = 0; k < pos.count; k += 1 + Math.floor(r() * 3)) {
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

  // Deduplicate nearby fog puffs on a coarse cell grid and batch every cloud
  // into a single instanced billboard mesh so hundreds of foggy ideas cost 1 draw call.
  const cloudItems = []
  const occupied = new Set()
  const addCloud = (x, y, z, size, opacity, dedupe = false) => {
    if (dedupe) {
      const key = (Math.floor(x / 1.1) + 4096) * 8192 + (Math.floor(z / 1.1) + 4096)
      if (occupied.has(key)) return
      occupied.add(key)
    }
    cloudItems.push({ x, y, z, size, opacity, speed: 0.15 + r() * 0.2, phase: r() * 6.28 })
  }
  for (const x of world.ideas) {
    if (x.level !== FOG || x.revealed) continue
    const h = top.get(x.id)
    for (let k = 0; k < 4; k++) addCloud(x.x + (r() - 0.5) * 2.6, h + 0.6 + r() * 1.1, x.z + (r() - 0.5) * 2.6, 2.4 + r() * 1.9, 0.72, true)
  }
  for (let k = 0; k < 14; k++) addCloud(mid.x + (r() - 0.5) * (span + 30), 9 + r() * 5, mid.z + (r() - 0.5) * (span + 30), 7 + r() * 6, 0.45)
  const cloudMesh = cloudItems.length ? makeClouds(cloudItems, puff, dark) : null
  if (cloudMesh) scene.add(cloudMesh.mesh)

  const flagMat = new THREE.MeshStandardMaterial({ color: GOLD, side: THREE.DoubleSide, roughness: 0.6 })
  const poleMat = new THREE.MeshStandardMaterial({ color: '#2b2b2b', roughness: 0.5 })
  const poleGeo = new THREE.CylinderGeometry(0.025, 0.025, 1.0)
  const flagGeo = new THREE.PlaneGeometry(0.55, 0.34, 8, 1)
  const flags = []
  for (const x of world.ideas) {
    if (x.level !== SUMMIT) continue
    const h = top.get(x.id)
    const pole = new THREE.Mesh(poleGeo, poleMat)
    pole.position.set(x.x, h + 0.45, x.z)
    const flag = new THREE.Mesh(flagGeo, flagMat)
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
    water.uniforms.uTime.value = t * 0.8
    if (cloudMesh) cloudMesh.uniforms.uTime.value = t
    for (const f of flags) f.rotation.y = Math.sin(t * 2.2) * 0.25
  }
  const dispose = () => { heightMap.dispose(); detail.dispose(); waves.dispose(); puff.dispose() }

  return { scene, camera, land, mid, span, top, animate, terrain, dispose }
}
