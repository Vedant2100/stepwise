import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { MapControls } from 'three/examples/jsm/controls/MapControls.js'
import { DETAIL, FOG, GIST, LEVELS, OUTLINE, SUMMIT, buildWorld, worldItems } from '../lib/earth.js'
import { ideaText, place as placeIdeas } from '../lib/semantic.js'
import { lexical, semanticVectors } from '../lib/embed.js'
import { buildScene } from './earthScene.js'

const LOOK = ['Under cloud', 'Coarse, blocky land', 'Smoother hills', 'Fine terrain', 'Snowy peak, flag planted']
const NEAR = 34
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2)
const day = (t) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

function Legend() {
  return (
    <ol className="earth-legend" aria-label="What resolution means">
      {LEVELS.map((l, k) => (
        <li key={l.name}><b>{l.name}</b><span>{LOOK[k]}. {l.earn}.</span></li>
      ))}
    </ol>
  )
}

function Panel({ idea, world, onCheck, onRead, onOpen, onClose }) {
  const into = world.roads.filter((r) => r.to.id === idea.id).map((r) => r.from.name)
  const out = world.roads.filter((r) => r.from.id === idea.id).map((r) => r.to.name)
  const next = LEVELS[idea.earned + 1]
  return (
    <section className="earth-panel" aria-label={idea.name}>
      <div className="earth-panel-head">
        <h2>{idea.name}</h2>
        <button className="icon-btn" onClick={onClose} aria-label="Close this idea">×</button>
      </div>
      <p className={`earth-level lvl-${idea.level}`}>
        {LEVELS[idea.level].name}
        {idea.fading && <span className="earth-fading">Fading, was {LEVELS[idea.earned].name}</span>}
      </p>
      {idea.fading && <p className="earth-note">Due for review since {day(idea.since)}. A quick check sharpens it again.</p>}
      {idea.level >= OUTLINE && (into.length > 0 || out.length > 0) && (
        <p className="earth-links">
          {into.length > 0 && <>Builds on <b>{into.join(', ')}</b>. </>}
          {out.length > 0 && <>Leads to <b>{out.join(', ')}</b>.</>}
        </p>
      )}
      {idea.level >= GIST && idea.summary && <p>{idea.summary}</p>}
      {idea.level >= DETAIL && idea.quote && <blockquote>{idea.quote}</blockquote>}
      {idea.level === SUMMIT && <p className="earth-summit">Summit reached. You’ve applied this, not just read it.</p>}
      {!idea.fading && next && <p className="earth-note">To sharpen it to <b>{next.name}</b>: {next.earn.toLowerCase()}.</p>}
      <div className="earth-actions">
        {idea.conceptId
          ? <button className="btn" onClick={() => onCheck(idea.trackId, idea.conceptId)}>{idea.fading ? 'Review it' : idea.level < GIST ? 'Take a quick check' : 'Practise it'}</button>
          : <button className="btn" onClick={() => onRead(idea.trackId)}>Take in this post</button>}
        {idea.url ? <a className="btn ghost" href={idea.url} target="_blank" rel="noreferrer">Original post</a> : idea.conceptId && <button className="btn ghost" onClick={() => onOpen(idea.trackId)}>Open the climb</button>}
      </div>
    </section>
  )
}

const PLACES = 'stepwise.places'
const EMPTY = { regions: [], roads: [], ideas: [], fuzzy: [] }
function readPlaces() {
  try { return JSON.parse(localStorage.getItem(PLACES) || '{}') } catch { return {} }
}
function savePlaces(p) {
  try { localStorage.setItem(PLACES, JSON.stringify({ ...readPlaces(), ...p })) } catch { /* positions are recomputed next time */ }
}

export default function Earth({ tracks, dark, onClose, onCheck, onRead, onOpen }) {
  const [places, setPlaces] = useState(null)
  useEffect(() => {
    let live = true
    const items = worldItems(tracks)
    const texts = items.map(ideaText)
    const quick = placeIdeas(items, lexical(texts), readPlaces(), 'lex')
    savePlaces(quick)
    setPlaces(quick)
    semanticVectors(texts)
      .then((vecs) => {
        if (!live) return
        const better = placeIdeas(items, vecs, readPlaces(), 'mini')
        savePlaces(better)
        if (items.some((x) => better[x.id].x !== quick[x.id].x || better[x.id].z !== quick[x.id].z)) setPlaces(better)
      })
      .catch(() => {})
    return () => { live = false }
  }, [tracks])
  const world = useMemo(() => (places ? buildWorld(tracks, Date.now(), places) : EMPTY), [tracks, places])
  const [picked, setPicked] = useState(null)
  const [noGL, setNoGL] = useState(false)
  const [ready, setReady] = useState(false)
  const host = useRef(null)
  const labels = useRef(new Map())
  const fly = useRef(null)
  const hudRef = useRef(null)
  const idea = picked && world.ideas.find((x) => x.id === picked)
  const pickedRef = useRef(null)
  pickedRef.current = picked

  useEffect(() => {
    const el = host.current
    if (!el || !world.regions.length) return
    let renderer
    let cleanup = () => {}
    const build = () => {
      try {
        renderer = new THREE.WebGLRenderer({ antialias: true })
      } catch {
        setNoGL(true)
        setReady(true)
        return
      }
      renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
      renderer.toneMapping = THREE.ACESFilmicToneMapping
      renderer.toneMappingExposure = dark ? 0.5 : 0.5
      renderer.shadowMap.enabled = true
      renderer.shadowMap.type = THREE.PCFShadowMap
      el.prepend(renderer.domElement)
      const { scene, camera, land, mid, span, top, animate } = buildScene(world, dark, renderer, () => { dirty = true })

      const controls = new MapControls(camera, renderer.domElement)
      controls.enableDamping = true
      controls.maxPolarAngle = 1.15
      controls.minDistance = 6
      controls.maxDistance = Math.max(60, span * 2.2)
      controls.target.copy(mid)
      camera.position.set(mid.x, span * 0.6 + 8, mid.z + span * 0.55 + 8)
      controls.update()

      let dirty = true
      const wake = () => { dirty = true }
      controls.addEventListener('change', wake)
      const size = () => {
        const { clientWidth: w, clientHeight: h } = el
        renderer.setSize(w, h)
        camera.aspect = w / Math.max(1, h)
        camera.updateProjectionMatrix()
        dirty = true
      }
      const ro = new ResizeObserver(size)
      ro.observe(el)
      size()

      fly.current = (x, z, near) => {
        const from = { t: controls.target.clone(), p: camera.position.clone() }
        const to = { t: new THREE.Vector3(x, 0.5, z), p: new THREE.Vector3(x, near ? 8 : 22, z + (near ? 9 : 20)) }
        const t0 = performance.now()
        fly.anim = (now) => {
          const k = ease(Math.min(1, (now - t0) / 700))
          controls.target.lerpVectors(from.t, to.t, k)
          camera.position.lerpVectors(from.p, to.p, k)
          if (k === 1) fly.anim = null
        }
        dirty = true
      }

      const ray = new THREE.Raycaster()
      let down = null
      const onDown = (e) => { down = [e.clientX, e.clientY] }
      const onUp = (e) => {
        if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return
        const box = renderer.domElement.getBoundingClientRect()
        ray.setFromCamera(new THREE.Vector2(((e.clientX - box.left) / box.width) * 2 - 1, -((e.clientY - box.top) / box.height) * 2 + 1), camera)
        const hit = ray.intersectObject(land)[0]
        if (!hit) return
        const near = world.ideas.reduce((b, x) => (Math.hypot(x.x - hit.point.x, x.z - hit.point.z) < Math.hypot(b.x - hit.point.x, b.z - hit.point.z) ? x : b))
        if (Math.hypot(near.x - hit.point.x, near.z - hit.point.z) < 2.2) setPicked(near.id)
      }
      renderer.domElement.addEventListener('pointerdown', onDown)
      renderer.domElement.addEventListener('pointerup', onUp)

      const keys = new Set()
      const onKey = (e) => {
        if (e.target.closest?.('input, textarea')) return
        const k = { w: 'up', arrowup: 'up', s: 'down', arrowdown: 'down', a: 'left', arrowleft: 'left', d: 'right', arrowright: 'right' }[e.key.toLowerCase()]
        if (!k) return
        e.preventDefault()
        if (e.type === 'keydown') keys.add(k)
        else keys.delete(k)
        dirty = true
      }
      window.addEventListener('keydown', onKey)
      window.addEventListener('keyup', onKey)
      const fwd = new THREE.Vector3()
      const side = new THREE.Vector3()
      const drive = (dt) => {
        if (!keys.size) return false
        camera.getWorldDirection(fwd)
        fwd.y = 0
        fwd.normalize()
        side.crossVectors(fwd, camera.up).normalize()
        const speed = camera.position.distanceTo(controls.target) * 0.9 * dt
        const move = new THREE.Vector3()
        if (keys.has('up')) move.add(fwd)
        if (keys.has('down')) move.sub(fwd)
        if (keys.has('right')) move.add(side)
        if (keys.has('left')) move.sub(side)
        move.setLength(speed)
        controls.target.add(move)
        camera.position.add(move)
        return true
      }
      let where = ''
      const hud = () => {
        const t = controls.target
        const r = world.regions.reduce((best, x) => (Math.hypot(x.x - t.x, x.z - t.z) < Math.hypot(best.x - t.x, best.z - t.z) ? x : best))
        const here = Math.hypot(r.x - t.x, r.z - t.z) < r.radius + 4 ? r.name : 'Open country'
        if (here !== where && hudRef.current) { where = here; hudRef.current.textContent = here }
      }

      const v = new THREE.Vector3()
      const place = () => {
        const dist = camera.position.distanceTo(controls.target)
        const near = dist < NEAR
        const { clientWidth: w, clientHeight: h } = el
        const taken = []
        const free = (x, y, node) => {
          const bw = node.offsetWidth, bh = node.offsetHeight
          const box = [x - bw / 2, y - bh, x + bw / 2, y]
          if (taken.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) return false
          taken.push(box)
          return true
        }
        const order = [...labels.current].sort(([a, na], [b, nb]) => (nb.dataset.kind === 'region') - (na.dataset.kind === 'region') || (b === pickedRef.current) - (a === pickedRef.current) || (world.ideas.find((x) => x.id === b)?.level ?? 0) - (world.ideas.find((x) => x.id === a)?.level ?? 0))
        for (const [id, node] of order) {
          const isRegion = node.dataset.kind === 'region'
          const r = isRegion ? world.regions.find((x) => x.id === id) : world.ideas.find((x) => x.id === id)
          if (!r) continue
          v.set(r.x, isRegion ? 2.5 : top.get(id) + (r.level === SUMMIT ? 1.3 : r.level === FOG ? 1.6 : 0.4), r.z).project(camera)
          const px = ((v.x + 1) / 2) * w, py = ((1 - v.y) / 2) * h
          node.classList.toggle('is-small', isRegion && near)
          const show = v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1 && (isRegion ? !near : near) && free(px, py, node)
          node.style.visibility = show ? 'visible' : 'hidden'
          if (show) node.style.transform = `translate(-50%, -100%) translate(${px}px, ${py}px)`
        }
      }
      let raf
      let last = performance.now()
      const tick = (now) => {
        raf = requestAnimationFrame(tick)
        const dt = Math.min(0.05, (now - last) / 1000)
        last = now
        if (fly.anim) { fly.anim(now); dirty = true }
        if (drive(dt)) dirty = true
        if (controls.update()) dirty = true
        animate(now / 1000)
        renderer.render(scene, camera)
        if (!dirty) return
        dirty = false
        place()
        hud()
      }
      raf = requestAnimationFrame(tick)
      setReady(true)
      cleanup = () => {
        cancelAnimationFrame(raf)
        window.removeEventListener('keydown', onKey)
        window.removeEventListener('keyup', onKey)
        ro.disconnect()
        controls.dispose()
        scene.traverse((o) => { o.geometry?.dispose(); o.material?.dispose() })
        renderer.dispose()
        renderer.domElement.remove()
        fly.current = null
      }
    }
    const timer = setTimeout(build, 40)
    return () => { clearTimeout(timer); cleanup() }
  }, [world, dark])

  useEffect(() => {
    if (idea) fly.current?.(idea.x, idea.z, true)
  }, [picked]) // eslint-disable-line react-hooks/exhaustive-deps

  const label = (id, kind) => (node) => { if (node) { node.dataset.kind = kind; labels.current.set(id, node) } else labels.current.delete(id) }
  const summits = world.ideas.filter((x) => x.level === SUMMIT).length
  const fading = world.ideas.filter((x) => x.fading).length

  return (
    <div className="earth" role="dialog" aria-modal="true" aria-label="Your world" onKeyDown={(e) => e.key === 'Escape' && (idea ? setPicked(null) : onClose())}>
      <div className="earth-stage" ref={host}>
        {!noGL && world.regions.map((r) => (
          <button key={r.id} ref={label(r.id, 'region')} className="earth-label region" style={{ visibility: 'hidden' }} onClick={() => { setPicked(null); fly.current?.(r.x, r.z, false) }}>{r.name}</button>
        ))}
        {!noGL && world.ideas.map((x) => (
          <button key={x.id} ref={label(x.id, 'idea')} className={`earth-label idea lvl-${x.level}${x.fading ? ' fading' : ''}${picked === x.id ? ' on' : ''}`} style={{ visibility: 'hidden' }} tabIndex={-1} onClick={() => setPicked(x.id)}>{x.name}</button>
        ))}
        {!noGL && world.regions.length > 0 && (
          <div className="earth-hud" aria-hidden="true">
            <span className="earth-hud-n">N</span>
            <b ref={hudRef} />
            <small>W A S D or drag to move · scroll to zoom · click a hill</small>
          </div>
        )}
        {(!places || (!ready && world.regions.length > 0)) && <p className="earth-empty earth-loading">Raising the islands…</p>}
        {noGL && <p className="earth-empty">This browser can’t draw the 3D map, so use the list.</p>}
        {places && !world.regions.length && <p className="earth-empty">Your world is empty. Add posts or a goal, and they appear here as new land in fog.</p>}
      </div>
      <aside className="earth-side">
        <div className="earth-panel-head">
          <div>
            <h1>Your world</h1>
            <p className="earth-stats">{world.ideas.length} ideas · {summits} at summit · {fading} fading</p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close your world" autoFocus>×</button>
        </div>
        {idea ? (
          <Panel idea={idea} world={world} onCheck={onCheck} onRead={onRead} onOpen={onOpen} onClose={() => setPicked(null)} />
        ) : (
          <>
            {world.fuzzy.length > 0 && (
              <>
                <h3 className="earth-h">Fuzziest places</h3>
                <ul className="earth-list">
                  {world.fuzzy.slice(0, 8).map((x) => (
                    <li key={x.id}>
                      <button onClick={() => setPicked(x.id)}>
                        <b>{x.name}</b>
                        <span>{x.fading ? `Fading since ${day(x.since)}` : LEVELS[x.level].name} · {x.islandName}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <h3 className="earth-h">How the land sharpens</h3>
            <Legend />
          </>
        )}
      </aside>
    </div>
  )
}
