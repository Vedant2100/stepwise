import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { MapControls } from 'three/examples/jsm/controls/MapControls.js'
import { FOG, GIST, LEVELS, OUTLINE, SUMMIT, buildWorld, worldItems } from '../lib/earth.js'
import { cantDrawMap } from '../lib/webgl.js'
import { ideaText, place } from '../lib/semantic.js'
import { vectorsFor } from '../lib/embed.js'
import { buildScene } from './earthScene.js'
import Md from './Md.jsx'
import { plain } from '../lib/plain.js'

const LOOK = ['Under cloud', 'Coarse land', 'Smoother hills', 'Fine terrain and forest', 'Snow and a flag']

const icon = (d) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
const NEXT = icon(<path d="M5 12h14M13 6l6 6-6 6" />)
const FLAG = icon(<><path d="M3 20 9.5 9l3.5 5.5 2.5-3.5L21 20z" /><path d="M9.5 9V4l4 1.6-4 1.6" /></>)
// A legend: a dot and a line for each row of the key.
const KEY = icon(<><circle cx="5.5" cy="7" r="1.6" /><circle cx="5.5" cy="12" r="1.6" /><circle cx="5.5" cy="17" r="1.6" /><path d="M10 7h9M10 12h9M10 17h9" /></>)
const NEAR = 34
const MAX_LABELS = 10
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2)
const day = (t) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
// Idea names are Markdown; a run of them reads as a comma list.
const joined = (names) => names.map((n, k) => <span key={k}>{k > 0 && ', '}<Md inline>{n}</Md></span>)

// Every detail on World (an idea, an island, a lesson, a walk) opens in the one
// shared sheet the other panels use: full height beside the bar on a computer,
// a bottom sheet on a phone. Its title is the thing itself, with nothing under it.
function Sheet({ title, label, onClose, sheetRef, children }) {
  return (
    <section ref={sheetRef} className="earth-sheet" aria-label={label ?? plain(title)}>
      <div className="earth-sheet-top">
        <h2><Md inline>{title}</Md></h2>
        <button className="icon-btn" onClick={onClose} aria-label="Close" title="Close">×</button>
      </div>
      {children}
    </section>
  )
}

function Options({ q, picked, onPick }) {
  return (
    <div className="earth-options">
      {q.options.map((o, n) => (
        <button key={n} className={`earth-option${picked !== undefined && n === q.answer ? ' is-answer' : ''}${picked === n && n !== q.answer ? ' is-wrong' : ''}`} disabled={picked !== undefined} onClick={() => onPick(n)}><Md inline>{o}</Md></button>
      ))}
    </div>
  )
}

function LearnCard({ idea, cardRef, onDone, onClose }) {
  const { predict, recall, excerpt, takeaway, gloss } = idea.card
  const [guess, setGuess] = useState()
  const [stage, setStage] = useState('predict')
  const [answer, setAnswer] = useState()
  return (
    <Sheet title={idea.name} label={`Learn ${plain(idea.name)}`} sheetRef={cardRef} onClose={onClose}>
      {stage === 'predict' && (
        <>
          {predict.setup && <p className="earth-links">{predict.setup}</p>}
          <p className="earth-ask"><Md inline>{predict.ask}</Md></p>
          <Options q={predict} picked={guess} onPick={setGuess} />
          {guess !== undefined && <div className="earth-actions"><button className="btn" onClick={() => setStage('read')}>Read the answer</button></div>}
        </>
      )}
      {stage === 'read' && (
        <>
          <blockquote>{excerpt}</blockquote>
          {gloss && <p className="earth-links"><Md inline>{gloss}</Md></p>}
          <p><Md inline>{takeaway}</Md></p>
          <div className="earth-actions"><button className="btn" onClick={() => setStage('recall')}>Check I’ve got it</button></div>
        </>
      )}
      {stage === 'recall' && (
        <>
          {recall.setup && <p className="earth-links">{recall.setup}</p>}
          <p className="earth-ask"><Md inline>{recall.ask}</Md></p>
          <Options q={recall} picked={answer} onPick={(n) => { setAnswer(n); onDone({ predicted: guess === predict.answer, recalled: n === recall.answer }) }} />
          {answer !== undefined && (
            <>
              <p>{answer === recall.answer ? 'Recalled. The fog lifts here.' : 'Not this time. It stays hazy until you recall it.'}</p>
              <div className="earth-actions"><button className="btn ghost" onClick={onClose}>Done</button></div>
            </>
          )}
        </>
      )}
    </Sheet>
  )
}

function Primary({ idea, onLearn, onCheck, onRead }) {
  if (idea.card && idea.level < GIST) return <button className="btn" onClick={onLearn}>Learn it here</button>
  if (idea.conceptId) return <button className="btn" onClick={() => onCheck(idea.trackId, idea.conceptId, Boolean(idea.revealed))}>{idea.fading ? 'Review it' : 'Practise it'}</button>
  return <button className="btn" onClick={() => onRead(idea.trackId)}>{idea.taken ? 'Open what you took in' : 'Take in this post'}</button>
}

// An island's saved links, and one action that takes them in together: the
// posts are read and merged into one distillation, where they disagree too.
const ISLE_LINKS = 6
function IsleCard({ isle, onTakeIn, onRead, onPick, onClose }) {
  const all = isle.ideas.filter((x) => x.link)
  const links = all.filter((x) => !x.taken)
  const taken = all.filter((x) => x.taken)
  // Its ideas in the order of their climb, then its saved links; each opens on tap.
  const rows = [...isle.ideas.filter((x) => !x.link), ...all]
  return (
    <Sheet title={isle.name} onClose={onClose}>
      <ul className="earth-isle-links">
        {rows.slice(0, ISLE_LINKS).map((x) => <li key={x.id}><button onClick={() => onPick(x.id)}><Md inline>{x.name}</Md></button></li>)}
        {rows.length > ISLE_LINKS && <li>{rows.length - ISLE_LINKS} more</li>}
      </ul>
      {(links.length > 0 || taken.length > 0) && (
        <div className="earth-actions">
          {links.length > 0 && onTakeIn && <button className="btn" onClick={() => onTakeIn(links.map((x) => x.trackId))}>{links.length > 1 ? `Take in ${links.length} links` : 'Take in this post'}</button>}
          {taken.length > 0 && <button className={`btn${links.length ? ' ghost' : ''}`} onClick={() => onRead(taken[0].trackId)}>Open what you took in</button>}
        </div>
      )}
    </Sheet>
  )
}

function IdeaCard({ idea, world, onLearn, onStreet, onCheck, onRead, onOpen, onTakeIn, onClose }) {
  const into = world.roads.filter((r) => r.to.id === idea.id).map((r) => r.from.name)
  const out = world.roads.filter((r) => r.from.id === idea.id).map((r) => r.to.name)
  const linked = idea.level >= OUTLINE || idea.revealed
  // A saved link that shares its island with others can take them all in together.
  const isleLinks = idea.link && !idea.taken && onTakeIn ? world.ideas.filter((x) => x.link && !x.taken && x.island === idea.island) : []
  return (
    <Sheet title={idea.name} onClose={onClose}>
      {idea.fading && <p>Due for review since {day(idea.since)}.</p>}
      {linked && into.length > 0 && <p className="earth-links">Builds on {joined(into)}</p>}
      {linked && out.length > 0 && <p className="earth-links">Leads to {joined(out)}</p>}
      {idea.level >= GIST && idea.summary && <p><Md inline>{idea.summary}</Md></p>}
      {idea.level >= SUMMIT - 1 && idea.quote && <blockquote>{idea.quote}</blockquote>}
      <div className="earth-actions">
        {isleLinks.length > 1
          ? <><button className="btn" onClick={() => onTakeIn(isleLinks.map((x) => x.trackId))}>Take in {isleLinks.length} links on this island</button><button className="btn ghost" onClick={() => onRead(idea.trackId)}>Just this post</button></>
          : <Primary idea={idea} onLearn={onLearn} onCheck={onCheck} onRead={onRead} />}
        {idea.card ? <button className="btn ghost" onClick={() => onRead(idea.trackId)}>Read the whole post</button> : idea.conceptId && <button className="btn ghost" onClick={() => onOpen(idea.trackId)}>Open the goal</button>}
        {/* Under cloud there is nothing to see up close, so walking starts once the land shows. */}
        {!idea.link && idea.level >= GIST && <button className="btn ghost" onClick={onStreet}>Walk here</button>}
      </div>
    </Sheet>
  )
}

export default function Earth({ tracks, places: stored = {}, dark, covered, message, onClose, onCheck, onLearn, onRead, onOpen, onTakeIn, onPlaces }) {
  const [places, setPlaces] = useState(null)
  // Spots already given (here, on another device or by the server's pass) are kept as they are.
  const storedRef = useRef(stored)
  storedRef.current = stored
  const onPlacesRef = useRef(onPlaces)
  onPlacesRef.current = onPlaces
  const [charting, setCharting] = useState({ progress: 0 })
  // Most opens find every idea already placed; only show the loading card if placing takes a moment.
  const [slow, setSlow] = useState(false)
  useEffect(() => { const t = setTimeout(() => setSlow(true), 400); return () => clearTimeout(t) }, [])
  const [attempt, setAttempt] = useState(0)
  const [picked, setPicked] = useState(null)
  const [isleId, setIsleId] = useState(null)
  const [ready, setReady] = useState(false)
  const [glError, setGlError] = useState('')
  const [keyOpen, setKeyOpen] = useState(false)
  const [preview, setPreview] = useState(false)
  const [here, setHere] = useState('')
  const [learning, setLearning] = useState(null)
  const [street, setStreet] = useState(false)
  const learnNode = useRef(null)
  const host = useRef(null)
  const labels = useRef(new Map())
  const fly = useRef(null)
  const mode = useRef(null)
  const view = useRef(null)
  const coveredRef = useRef(covered)
  coveredRef.current = covered
  const pickedRef = useRef(picked)
  pickedRef.current = picked
  const seen = useRef(null)

  useEffect(() => {
    let live = true
    const items = worldItems(tracks)
    vectorsFor(items.map(ideaText), (f) => { if (live) setCharting({ progress: f }) })
      .then((vecs) => {
        if (!live) return
        const known = storedRef.current
        const next = place(items, vecs, known)
        const fresh = Object.fromEntries(Object.entries(next).filter(([id]) => !known[id]))
        if (Object.keys(fresh).length) onPlacesRef.current?.(fresh)
        setPlaces(next)
        setCharting(null)
      })
      .catch((e) => { if (live) setCharting({ error: e.message }) })
    return () => { live = false }
  }, [tracks, attempt])

  const world = useMemo(() => (places ? buildWorld(tracks, places, Date.now(), { summit: preview }) : null), [tracks, places, preview])
  const idea = picked && world?.ideas.find((x) => x.id === picked)
  const isle = !idea && isleId && world?.regions.find((r) => r.id === isleId)
  const lesson = learning && world?.ideas.find((x) => x.id === learning)

  useEffect(() => {
    if (!world?.ideas.length) return
    if (preview) return
    const before = seen.current
    seen.current = new Map(world.ideas.map((x) => [x.id, x.level]))
    if (!before) return
    const up = world.ideas.find((x) => before.has(x.id) && x.level > before.get(x.id))
    const fresh = world.ideas.filter((x) => !before.has(x.id))
    if (up) {
      setPicked(up.id)
    } else if (fresh.length) {
      setPicked(fresh[0].id)
    }
  }, [world, preview])

  useEffect(() => {
    const el = host.current
    if (!el || !world?.regions.length) return
    let cleanup = () => {}
    const build = () => {
      let renderer
      try {
        renderer = new THREE.WebGLRenderer({ antialias: true })
      } catch {
        setGlError('Your steps and progress are still in Goals.')
        cantDrawMap()
        return
      }
      renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
      renderer.toneMapping = THREE.ACESFilmicToneMapping
      renderer.toneMappingExposure = 0.5
      renderer.shadowMap.enabled = true
      renderer.shadowMap.type = THREE.PCFShadowMap
      el.prepend(renderer.domElement)
      let dirty = true
      // Opening a sheet or the key moves what names must stay clear of.
      fly.relayout = () => { dirty = true }
      const { scene, camera, land, mid, span, top, animate, terrain } = buildScene(world, dark, renderer, () => { dirty = true })

      const controls = new MapControls(camera, renderer.domElement)
      controls.enableDamping = true
      controls.maxPolarAngle = 1.15
      controls.minDistance = 6
      // A tall phone screen sees less across, so it starts further back to fit the same land.
      const back = Math.max(1, Math.min(2, (0.85 * el.clientHeight) / Math.max(1, el.clientWidth)))
      controls.maxDistance = Math.max(60, span * 2.2) * back
      if (view.current) {
        controls.target.fromArray(view.current.t)
        camera.position.fromArray(view.current.p)
        // Land can grow under a kept view (See it mastered raises every hill), so the camera rises clear of it.
        const ground = terrain.height(camera.position.x, camera.position.z).h
        if (camera.position.y < ground + 6) camera.position.y = ground + 6
      } else {
        controls.target.copy(mid)
        camera.position.set(mid.x, (span * 0.6 + 8) * back, mid.z + (span * 0.55 + 8) * back)
      }
      controls.update()
      controls.addEventListener('change', () => { dirty = true })

      const ro = new ResizeObserver(() => {
        const { clientWidth: w, clientHeight: h } = el
        renderer.setSize(w, h)
        camera.aspect = w / Math.max(1, h)
        camera.updateProjectionMatrix()
        dirty = true
      })
      ro.observe(el)

      const EYE = 0.85
      const ground = (x, z) => Math.max(terrain.sea + 0.05, terrain.height(x, z).h) + EYE
      let walk = null
      let saved = null
      const look = new THREE.Vector3()
      const facing = () => look.set(Math.sin(walk.yaw) * Math.cos(walk.pitch), Math.sin(walk.pitch), Math.cos(walk.yaw) * Math.cos(walk.pitch)).add(camera.position)
      const glide = (toP, toLook, done) => {
        const fromP = camera.position.clone()
        const fromLook = walk?.live ? facing().clone() : controls.target.clone()
        const t0 = performance.now()
        fly.anim = (now) => {
          const k = ease(Math.min(1, (now - t0) / 900))
          camera.position.lerpVectors(fromP, toP, k)
          camera.lookAt(new THREE.Vector3().lerpVectors(fromLook, toLook, k))
          if (k === 1) { fly.anim = null; done() }
        }
      }
      mode.current = {
        street: (x, z, id) => {
          if (walk) return
          saved = { t: controls.target.clone(), p: camera.position.clone() }
          controls.enabled = false
          const toward = Math.atan2(camera.position.x - x, camera.position.z - z)
          const turns = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6].map((k) => toward + (k * Math.PI) / 6)
          const peak = top.get(id)
          const fits = (a) => { const h = terrain.height(x + Math.sin(a) * 3.2, z + Math.cos(a) * 3.2).h; return h > 0.25 && h < peak + 0.6 }
          const away = turns.find(fits) ?? turns.reduce((b, a) => (terrain.height(x + Math.sin(a) * 3.2, z + Math.cos(a) * 3.2).h < terrain.height(x + Math.sin(b) * 3.2, z + Math.cos(b) * 3.2).h ? a : b))
          const sx = x + Math.sin(away) * 3.2, sz = z + Math.cos(away) * 3.2
          const eye = ground(sx, sz)
          walk = { yaw: away + Math.PI, pitch: Math.atan2(peak + 0.4 - eye, 3.2), live: false }
          glide(new THREE.Vector3(sx, eye, sz), new THREE.Vector3(x, peak + 0.4, z), () => { walk.live = true })
          setStreet(id)
        },
        leave: () => {
          if (!walk?.live) return
          const back = saved
          walk.live = false
          glide(back.p, back.t, () => { walk = null; controls.target.copy(back.t); controls.enabled = true; controls.update() })
          setStreet(false)
        },
      }
      let dragging = null
      const onLook = (e) => {
        if (!walk?.live || !dragging) return
        walk.yaw -= (e.clientX - dragging[0]) * 0.004
        walk.pitch = Math.max(-0.6, Math.min(0.8, walk.pitch - (e.clientY - dragging[1]) * 0.004))
        dragging = [e.clientX, e.clientY]
        camera.lookAt(facing())
        dirty = true
      }
      const onDrop = () => { dragging = null }
      renderer.domElement.addEventListener('pointerdown', (e) => { if (walk?.live) dragging = [e.clientX, e.clientY] })
      window.addEventListener('pointermove', onLook)
      window.addEventListener('pointerup', onDrop)

      fly.current = (x, z, near) => {
        if (walk) return
        const from = { t: controls.target.clone(), p: camera.position.clone() }
        const to = { t: new THREE.Vector3(x, 0.5, z), p: new THREE.Vector3(x, near ? 8 : 22, z + (near ? 9 : 20)) }
        const t0 = performance.now()
        fly.anim = (now) => {
          const k = ease(Math.min(1, (now - t0) / 700))
          controls.target.lerpVectors(from.t, to.t, k)
          camera.position.lerpVectors(from.p, to.p, k)
          if (k === 1) fly.anim = null
        }
      }

      const ray = new THREE.Raycaster()
      let down = null
      renderer.domElement.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY] })
      renderer.domElement.addEventListener('pointerup', (e) => {
        if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return
        const box = renderer.domElement.getBoundingClientRect()
        ray.setFromCamera(new THREE.Vector2(((e.clientX - box.left) / box.width) * 2 - 1, -((e.clientY - box.top) / box.height) * 2 + 1), camera)
        const hit = ray.intersectObject(land)[0]
        if (!hit) return
        const near = world.ideas.reduce((b, x) => (Math.hypot(x.x - hit.point.x, x.z - hit.point.z) < Math.hypot(b.x - hit.point.x, b.z - hit.point.z) ? x : b))
        if (Math.hypot(near.x - hit.point.x, near.z - hit.point.z) < 2.2) setPicked(near.id)
      })

      const keys = new Set()
      const onKey = (e) => {
        if (coveredRef.current || e.target.closest?.('input, textarea, [contenteditable="true"]')) return
        const k = { w: 'up', arrowup: 'up', s: 'down', arrowdown: 'down', a: 'left', arrowleft: 'left', d: 'right', arrowright: 'right' }[e.key.toLowerCase()]
        if (!k) return
        e.preventDefault()
        if (e.type === 'keydown') keys.add(k)
        else keys.delete(k)
      }
      window.addEventListener('keydown', onKey)
      window.addEventListener('keyup', onKey)
      const fwd = new THREE.Vector3()
      const side = new THREE.Vector3()
      let where = null
      const v = new THREE.Vector3()
      const layout = () => {
        const t = walk ? camera.position : controls.target
        const r = world.regions.reduce((b, x) => (Math.hypot(x.x - t.x, x.z - t.z) < Math.hypot(b.x - t.x, b.z - t.z) ? x : b))
        const now = Math.hypot(r.x - t.x, r.z - t.z) < r.radius + 4 ? r.name : ''
        if (now !== where) { where = now; setHere(now) }
        const near = walk ? true : camera.position.distanceTo(t) < NEAR
        const { clientWidth: w, clientHeight: h } = el
        // Names never sit under the title, the message bar or the sheet.
        const at = el.getBoundingClientRect()
        const taken = [...el.parentElement.querySelectorAll('.earth-head, .earth-dock, .earth-sheet')].map((n) => {
          const b = n.getBoundingClientRect()
          return [b.left - at.left - 8, b.top - at.top - 8, b.right - at.left + 8, b.bottom - at.top + 8]
        })
        const free = (x, y, node) => {
          const box = [x - node.offsetWidth / 2, y - node.offsetHeight, x + node.offsetWidth / 2, y]
          if (taken.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) return false
          taken.push(box)
          return true
        }
        const away = (id) => {
          if (id === pickedRef.current) return -1
          const x = world.ideas.find((i) => i.id === id)
          return x ? Math.hypot(x.x - t.x, x.z - t.z) : Infinity
        }
        const order = [...labels.current].sort(([a, na], [b, nb]) => (nb.dataset.kind === 'region') - (na.dataset.kind === 'region') || away(a) - away(b))
        let ideasShown = 0
        for (const [id, node] of order) {
          const isRegion = node.dataset.kind === 'region'
          const r = isRegion ? world.regions.find((x) => x.id === id) : world.ideas.find((x) => x.id === id)
          v.set(r.x, isRegion ? 2.5 : top.get(id) + (r.level === SUMMIT ? 1.3 : r.level === FOG && !r.revealed ? 1.6 : 0.4), r.z).project(camera)
          const ax = ((v.x + 1) / 2) * w, py = ((1 - v.y) / 2) * h
          // A name stays whole on screen even when its land is at the edge.
          const half = node.offsetWidth / 2 + 8
          const px = w > half * 2 ? Math.min(w - half, Math.max(half, ax)) : ax
          const close = !walk || Math.hypot(r.x - camera.position.x, r.z - camera.position.z) < 14
          const room = isRegion || id === pickedRef.current || ideasShown < MAX_LABELS
          const show = room && v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1 && (isRegion ? !near : near) && close && free(px, py, node)
          if (show && !isRegion) ideasShown++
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
        if (coveredRef.current) return
        if (fly.anim) { fly.anim(now); dirty = true }
        if (keys.size && walk?.live) {
          const f = new THREE.Vector3(Math.sin(walk.yaw), 0, Math.cos(walk.yaw))
          const r = new THREE.Vector3(-f.z, 0, f.x)
          const step = new THREE.Vector3()
          if (keys.has('up')) step.add(f)
          if (keys.has('down')) step.sub(f)
          if (keys.has('right')) step.add(r)
          if (keys.has('left')) step.sub(r)
          step.setLength(2.4 * dt)
          camera.position.add(step)
          camera.position.y = ground(camera.position.x, camera.position.z)
          camera.lookAt(facing())
          dirty = true
        } else if (keys.size && !walk) {
          camera.getWorldDirection(fwd)
          fwd.y = 0
          fwd.normalize()
          side.crossVectors(fwd, camera.up).normalize()
          const move = new THREE.Vector3()
          if (keys.has('up')) move.add(fwd)
          if (keys.has('down')) move.sub(fwd)
          if (keys.has('right')) move.add(side)
          if (keys.has('left')) move.sub(side)
          move.setLength(camera.position.distanceTo(controls.target) * 0.9 * dt)
          controls.target.add(move)
          camera.position.add(move)
          dirty = true
        }
        if (!walk && controls.update()) dirty = true
        animate(now / 1000)
        renderer.render(scene, camera)
        if (!dirty) return
        dirty = false
        layout()
      }
      raf = requestAnimationFrame(tick)
      setReady(true)
      cleanup = () => {
        view.current = walk ? { t: saved.t.toArray(), p: saved.p.toArray() } : { t: controls.target.toArray(), p: camera.position.toArray() }
        setStreet(false)
        cancelAnimationFrame(raf)
        window.removeEventListener('keydown', onKey)
        window.removeEventListener('keyup', onKey)
        window.removeEventListener('pointermove', onLook)
        window.removeEventListener('pointerup', onDrop)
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

  // Again once a sheet has finished sliding in, since names must clear where it ends up.
  useEffect(() => {
    requestAnimationFrame(() => fly.relayout?.())
    const t = setTimeout(() => fly.relayout?.(), 320)
    return () => clearTimeout(t)
  }, [keyOpen, picked, isleId, learning, street, message, here])

  useEffect(() => {
    if (idea) fly.current?.(idea.x, idea.z, true)
  }, [picked]) // eslint-disable-line react-hooks/exhaustive-deps

  const label = (id, kind) => (node) => { if (node) { node.dataset.kind = kind; labels.current.set(id, node) } else labels.current.delete(id) }
  const choose = (id) => { setIsleId(null); setPicked(id) }

  if (!world) {
    if (!slow && !charting?.error) return <div className="earth" role="dialog" aria-modal="true" aria-label="Your world" />
    const pct = Math.round((charting?.progress ?? 0) * 100)
    return (
      <div className="earth" role="dialog" aria-modal="true" aria-label="Your world">
        <div className="earth-status">
          {charting?.error ? (
            <section className="earth-card">
              <h2>The map couldn’t be charted</h2>
              <p>{charting.error}</p>
              <div className="earth-actions">
                <button className="btn" onClick={() => { setCharting({ progress: 0 }); setAttempt((n) => n + 1) }}>Try again</button>
                <button className="btn ghost" onClick={onClose}>Close</button>
              </div>
            </section>
          ) : (
            <section className="earth-card" role="status">
              <h2>Charting your world</h2>
              <div className="read-progress-bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Downloading the map’s language model"><i style={{ width: `${pct}%` }} /></div>
            </section>
          )}
        </div>
      </div>
    )
  }

  if (glError) {
    return (
      <div className="earth" role="dialog" aria-modal="true" aria-label="Your world">
        <div className="earth-status">
          <section className="earth-card" role="alert">
            <h2>The map can’t be drawn here</h2>
            <p>{glError}</p>
            <div className="earth-actions"><button className="btn" onClick={onClose}>Close</button></div>
          </section>
        </div>
      </div>
    )
  }

  const stop = world.fuzzy[0]
  const spot = street && (idea ?? world.ideas.find((x) => x.id === street))

  return (
    <div className="earth" role="dialog" aria-modal="true" aria-label="Your world" aria-hidden={covered || undefined} onKeyDown={(e) => { if (e.key !== 'Escape') return; if (lesson) setLearning(null); else if (street) mode.current?.leave(); else if (idea) setPicked(null); else if (isle) setIsleId(null); else onClose() }}>
      <div className="earth-stage" ref={host}>
        {world.regions.map((r) => (
          <button key={r.id} ref={label(r.id, 'region')} className="earth-label region isle-bubble" style={{ visibility: 'hidden' }} onClick={() => { setPicked(null); setIsleId(r.id); fly.current?.(r.x, r.z, false) }}>
            <span className="isle-name"><Md inline>{r.name}</Md></span>
          </button>
        ))}
        {world.ideas.map((x) => (
          <button key={x.id} ref={label(x.id, 'idea')} className={`earth-label idea${x.level === FOG && !x.revealed ? ' is-fog' : ''}${picked === x.id ? ' on' : ''}`} style={{ visibility: 'hidden' }} tabIndex={-1} onClick={() => choose(x.id)}><Md inline>{x.name}</Md></button>
        ))}
        {!ready && !glError && <p className="earth-loading" role="status">Loading the map</p>}
      </div>

      {!street && !(idea || lesson || isle) && <section className="earth-head" aria-label="Where you are">
        <div className="earth-title">
          <h1>{here || 'Open sea'}</h1>
          <button className="icon-btn" onClick={onClose} aria-label="Close your world" title="Close"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
        </div>
        <div className="earth-tools">
          {stop && !preview && <button className="btn sm" onClick={() => choose(stop.id)}>{NEXT}Next stop</button>}
          <button className="btn sm ghost" aria-pressed={preview} onClick={() => { setPreview((p) => !p); setPicked(null) }}>{FLAG}{preview ? 'Back to now' : 'See it mastered'}</button>
          <button className="btn sm ghost" aria-expanded={keyOpen} onClick={() => setKeyOpen((o) => !o)}>{KEY}Key</button>
        </div>
        {keyOpen && (
          <div className="earth-key-bubble">
            <ul aria-label="Key">
              {LEVELS.map((l, k) => <li key={l.name} title={`${LOOK[k]}. ${l.earn}.`}><i className={`lv lv${k}`} />{l.name}</li>)}
            </ul>
            <p><kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> or the arrow keys move, scroll zooms.</p>
          </div>
        )}
      </section>}

      {idea && !lesson && !street && (
        <IdeaCard
          idea={idea}
          world={world}
          onLearn={() => { setLearning(idea.id); setPicked(null) }}
          onStreet={() => mode.current?.street(idea.x, idea.z, idea.id)}
          onCheck={onCheck}
          onRead={onRead}
          onOpen={onOpen}
          onTakeIn={onTakeIn}
          onClose={() => setPicked(null)}
        />
      )}
      {isle && !lesson && !street && <IsleCard isle={isle} onTakeIn={onTakeIn} onRead={onRead} onPick={choose} onClose={() => setIsleId(null)} />}
      {lesson?.card && (
        <LearnCard
          key={lesson.id}
          idea={lesson}
          cardRef={learnNode}
          onDone={(result) => onLearn(lesson.trackId, lesson.card.idx, result)}
          onClose={() => { setLearning(null); setPicked(lesson.id) }}
        />
      )}
      {spot && (
        <Sheet title={spot.name} label="Street view" onClose={() => mode.current?.leave()}>
          <p><kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> walk, drag to look around.</p>
          <div className="earth-actions">
            {!lesson && <Primary idea={spot} onLearn={() => { setLearning(spot.id); setPicked(null) }} onCheck={onCheck} onRead={onRead} />}
            <button className="btn ghost" onClick={() => mode.current?.leave()}>Back to the map</button>
          </div>
        </Sheet>
      )}

      {/* World has no message bar: goals and links start on Home. A note from the app still shows here. */}
      {!street && message && (
        <div className={`earth-dock${idea || isle || lesson ? ' is-busy' : ''}`}>
          <div className="earth-message" role="status"><Md>{message}</Md></div>
        </div>
      )}
    </div>
  )
}
