import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { MapControls } from 'three/examples/jsm/controls/MapControls.js'
import { FOG, GIST, LEVELS, OUTLINE, SUMMIT, buildWorld, islandDocs, worldItems } from '../lib/earth.js'
import { addToIslands, islandOf, stale } from '../lib/islands.js'
import { cantDrawMap } from '../lib/webgl.js'
import { ideaText, place } from '../lib/semantic.js'
import { vectorsFor } from '../lib/embed.js'
import { buildScene } from './earthScene.js'
import Md from './Md.jsx'
import { plain } from '../lib/plain.js'

const LOOK = ['Under cloud', 'Coarse land', 'Smoother hills', 'Fine terrain and forest', 'Snow and a flag']

// An island's bubble shows one dot per idea, coloured by how well it is known, most known first. Big islands
// show the first twelve and a count of the rest, so the bubble stays small.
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

// An island or idea opens in the shared side sheet the other panels use: full
// height beside the bar on a computer, a bottom sheet on a phone. Its title is
// the thing itself, with nothing above or under it.
function Sheet({ title, label, onClose, children }) {
  return (
    <section className="earth-sheet" aria-label={label ?? plain(title)}>
      <div className="earth-sheet-top">
        <h2><Md inline>{title}</Md></h2>
        <button className="icon-btn" onClick={onClose} aria-label="Close" title="Close"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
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
    <section ref={cardRef} className="earth-card earth-learn" aria-label={`Learn ${plain(idea.name)}`}>
      <div className="earth-card-head">
        <p className="now-label">{stage === 'predict' ? 'Predict' : stage === 'read' ? 'Read' : 'Recall'}</p>
        <button className="icon-btn" onClick={onClose} aria-label="Close this card">×</button>
      </div>
      <h2><Md inline>{idea.name}</Md></h2>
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
              <p className="earth-change">{answer === recall.answer ? 'Recalled. The fog lifts here.' : 'Not this time. It stays hazy until you recall it.'}</p>
              <div className="earth-actions"><button className="btn ghost" onClick={onClose}>Done</button></div>
            </>
          )}
        </>
      )}
    </section>
  )
}

function Primary({ idea, onLearn, onCheck, onRead }) {
  if (idea.ideaId) return <button className="btn" onClick={() => onRead(idea.trackId, idea.ideaId)}>{idea.reviewDue ? 'Review this idea' : idea.ready ? 'Learn this idea' : 'Revisit this idea'}</button>
  if (idea.card && idea.level < GIST) return <button className="btn" onClick={onLearn}>Learn it here</button>
  if (idea.conceptId) return <button className="btn" onClick={() => onCheck(idea.trackId, idea.conceptId, Boolean(idea.revealed))}>{idea.fading ? 'Review it' : idea.level < GIST ? 'Quick check' : 'Practise it'}</button>
  return <button className="btn" onClick={() => onRead(idea.trackId)}>{idea.taken ? 'Open the distillation' : 'Read this post'}</button>
}

// An island's saved links and its distillation: the posts read and merged into
// one, where they disagree too. A Pro account's islands are distilled ahead of
// time by the scheduled pass (server/distill-isles.js); an island not distilled
// yet can be distilled now.
const ISLE_LINKS = 5
function IsleCard({ isle, onTakeIn, onRead, onChoose, onClose }) {
  const all = isle.ideas.filter((x) => x.link)
  const links = all.filter((x) => !x.taken)
  const taken = all.filter((x) => x.taken)
  const ideas = isle.ideas.filter((x) => x.ideaId).sort((a, b) => b.reviewDue - a.reviewDue || b.ready - a.ready)
  const session = isle.session ?? taken[0]?.trackId ?? ideas[0]?.trackId
  return (
    <Sheet title={isle.name} onClose={onClose}>
      {ideas.length > 0 && (
        <ul className="earth-ideas" aria-label="Distilled ideas">
          {ideas.map((idea) => (
            <li key={idea.id}>
              <button onClick={() => onChoose(idea.id)}>
                <i className={`lv lv${idea.level}${idea.fading ? ' fading' : ''}`} />
                <span><Md inline>{idea.name}</Md></span>
                <small>{idea.reviewDue ? 'Due' : idea.ready ? 'Ready' : idea.missed ? 'Missed' : idea.attempts ? 'Recalled' : 'Revisit'}</small>
              </button>
            </li>
          ))}
        </ul>
      )}
      {all.length > 0 && (
        <ul className="earth-isle-links">
          {all.slice(0, ISLE_LINKS).map((x) => <li key={x.id}><Md inline>{x.name}</Md></li>)}
          {all.length > ISLE_LINKS && <li>{all.length - ISLE_LINKS} more</li>}
        </ul>
      )}
      {(session || links.length > 1) && (
        <div className="earth-actions">
          {session && <button className="btn" onClick={() => onRead(session)}>Open the distillation</button>}
          {!isle.session && links.length > 1 && onTakeIn && <button className={`btn${session ? ' ghost' : ''}`} onClick={() => onTakeIn(links.map((x) => x.trackId))}>{session ? `Distill ${links.length} new links now` : 'Distill now'}</button>}
        </div>
      )}
    </Sheet>
  )
}

function IdeaCard({ idea, world, change, onLearn, onStreet, onCheck, onRead, onOpen, onTakeIn, onClose }) {
  const into = world.roads.filter((r) => r.to.id === idea.id).map((r) => r.from.name)
  const out = world.roads.filter((r) => r.from.id === idea.id).map((r) => r.to.name)
  const linked = idea.level >= OUTLINE || idea.revealed
  // A saved link on an island with others opens the island's distillation, or distills it now.
  const session = idea.link && world.regions.find((r) => r.id === idea.island)?.session
  const isleLinks = idea.link && !idea.taken && !session && onTakeIn ? world.ideas.filter((x) => x.link && !x.taken && x.island === idea.island) : []
  return (
    <Sheet title={idea.name} onClose={onClose}>
      {change && <p className="earth-change">{change}</p>}
      {idea.fading && <p>Due for review since {day(idea.since)}.</p>}
      {idea.ideaId && !idea.reviewDue && (idea.ready || idea.attempts > 0 || idea.due != null) && (
        <p className="earth-links">
          {idea.ready ? 'Ready to learn.' : idea.missed ? 'You missed the last check.' : idea.attempts ? 'You recalled this idea.' : ''}
          {idea.due && ` Next check on ${day(idea.due)}.`}
        </p>
      )}
      {!idea.reviewDue && idea.connection && <p className="earth-links">{idea.connection}</p>}
      {idea.revealed && <p>Next to <Md inline>{idea.headStart}</Md>, which you’ve mastered, so you start a step ahead.</p>}
      {linked && into.length > 0 && <p className="earth-links">Builds on {joined(into)}</p>}
      {linked && out.length > 0 && <p className="earth-links">Leads to {joined(out)}</p>}
      {idea.level >= GIST && idea.summary && <p><Md inline>{idea.summary}</Md></p>}
      {idea.level >= SUMMIT - 1 && idea.quote && <blockquote>{idea.quote}</blockquote>}
      <div className="earth-actions">
        {session
          ? <><button className="btn" onClick={() => onRead(session)}>Open the distillation</button><button className="btn ghost" onClick={() => onRead(idea.trackId, null, true)}>Read just this post</button></>
          : isleLinks.length > 1
          ? <><button className="btn" onClick={() => onTakeIn(isleLinks.map((x) => x.trackId))}>Distill {isleLinks.length} links now</button><button className="btn ghost" onClick={() => onRead(idea.trackId, null, true)}>Read just this post</button></>
          : <Primary idea={idea} onLearn={onLearn} onCheck={onCheck} onRead={onRead} />}
        <button className="btn ghost" onClick={onStreet}>Street view</button>
        {idea.card ? <button className="btn ghost" onClick={() => onRead(idea.trackId)}>Read the whole post</button> : idea.conceptId && <button className="btn ghost" onClick={() => onOpen(idea.trackId)}>Open the climb</button>}
      </div>
      {idea.ideaId && !idea.reviewDue && idea.sources.length > 0 && (
        <details className="earth-evidence">
          <summary>Source passages</summary>
          {idea.sources.map((source, i) => (
            <blockquote key={i}>
              {source.quote}
              <cite>{/^https?:\/\//i.test(source.url) ? <a href={source.url} target="_blank" rel="noreferrer">{source.title}</a> : source.title}</cite>
            </blockquote>
          ))}
        </details>
      )}
    </Sheet>
  )
}

export default function Earth({ tracks, places: stored = {}, islands: storedIslands = null, onIslands, dark, covered, message, onClose, onCheck, onLearn, onRead, onOpen, onTakeIn, onPlaces }) {
  const [places, setPlaces] = useState(null)
  // Spots already given (here, on another device or by the server's pass) are kept as they are.
  const storedRef = useRef(stored)
  storedRef.current = stored
  const onPlacesRef = useRef(onPlaces)
  onPlacesRef.current = onPlaces
  const islesRef = useRef(storedIslands)
  islesRef.current = storedIslands
  const onIslandsRef = useRef(onIslands)
  onIslandsRef.current = onIslands
  const [isles, setIsles] = useState(null)
  const [charting, setCharting] = useState({ progress: 0 })
  // Most opens find every idea already placed; only show the loading card if placing takes a moment.
  const [slow, setSlow] = useState(false)
  useEffect(() => { const t = setTimeout(() => setSlow(true), 400); return () => clearTimeout(t) }, [])
  const [attempt, setAttempt] = useState(0)
  const [picked, setPicked] = useState(null)
  const [isleId, setIsleId] = useState(null)
  const [change, setChange] = useState(null)
  const [ready, setReady] = useState(false)
  const [glError, setGlError] = useState('')
  const [keyOpen, setKeyOpen] = useState(false)
  const [preview, setPreview] = useState(false)
  const [here, setHere] = useState('')
  const [tilted, setTilted] = useState(false)
  const [learning, setLearning] = useState(null)
  const [street, setStreet] = useState(false)
  const learnNode = useRef(null)
  const learningRef = useRef(learning)
  learningRef.current = learning
  const host = useRef(null)
  const labels = useRef(new Map())
  const fly = useRef(null)
  const mode = useRef(null)
  const cam = useRef(null)
  const compassRef = useRef(null)
  const compassDrag = useRef(null)
  const view = useRef(null)
  const coveredRef = useRef(covered)
  coveredRef.current = covered
  const pickedRef = useRef(picked)
  pickedRef.current = picked
  const seen = useRef(null)

  useEffect(() => {
    let live = true
    const items = worldItems(tracks)
    const docs = islandDocs(tracks)
    const docText = docs.map((d) => ideaText({ name: d.title, summary: d.text }))
    vectorsFor([...items.map(ideaText), ...docText], (f) => { if (live) setCharting({ progress: f }) })
      .then((all) => {
        if (!live) return
        const vecs = all.slice(0, items.length)
        // Saved links are grouped into islands by meaning and stored; a link new
        // since then joins the island most like it, or starts one of its own.
        let groups = islesRef.current
        if (stale(groups, docs.map((d) => d.trackId))) {
          groups = addToIslands(groups, docs, all.slice(items.length))
          onIslandsRef.current?.(groups)
        }
        const known = storedRef.current
        const next = place(items, vecs, known, islandOf(groups))
        const fresh = Object.fromEntries(Object.entries(next).filter(([id, p]) => known[id] !== p))
        if (Object.keys(fresh).length) onPlacesRef.current?.(fresh)
        setIsles(groups)
        setPlaces(next)
        setCharting(null)
      })
      .catch((e) => { if (live) setCharting({ error: e.message }) })
    return () => { live = false }
  }, [tracks, attempt])

  const [asOf, setAsOf] = useState(Date.now)
  const world = useMemo(() => (places ? buildWorld(tracks, places, asOf, { summit: preview, islands: isles }) : null), [tracks, places, preview, isles, asOf])
  // A tab left open across a review deadline must hide the answer too.
  useEffect(() => {
    if (!world) return
    const next = world.ideas.reduce((at, x) => x.ideaId && x.due > asOf ? Math.min(at, x.due) : at, Infinity)
    if (!Number.isFinite(next)) return
    const timer = setTimeout(() => setAsOf(Date.now()), Math.max(1, Math.min(next - Date.now(), 2_000_000_000)))
    return () => clearTimeout(timer)
  }, [world, asOf])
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
      setChange(`Sharpened from ${LEVELS[before.get(up.id)].name} to ${LEVELS[up.level].name}.`)
    } else if (fresh.length) {
      setPicked(fresh[0].id)
      const what = fresh.every((x) => x.link) ? 'saved link' : 'idea'
      setChange(`New land: ${fresh.length} ${what}${fresh.length > 1 ? 's' : ''} on ${fresh[0].islandName}.`)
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
      renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5))
      renderer.toneMapping = THREE.ACESFilmicToneMapping
      renderer.toneMappingExposure = 0.5
      renderer.shadowMap.enabled = true
      renderer.shadowMap.type = THREE.PCFShadowMap
      renderer.shadowMap.autoUpdate = false
      renderer.shadowMap.needsUpdate = true
      el.prepend(renderer.domElement)
      let dirty = true
      const { scene, camera, land, mid, span, top, animate, terrain, dispose } = buildScene(world, dark, renderer, () => { dirty = true })
      const regionsById = new Map(world.regions.map((r) => [r.id, r]))
      const ideasById = new Map(world.ideas.map((x) => [x.id, x]))
      const labelSizes = new Map()
      const visibleLabels = new Set()
      for (const node of labels.current.values()) node.style.visibility = 'hidden'

      const controls = new MapControls(camera, renderer.domElement)
      controls.enableDamping = true
      controls.minPolarAngle = 0.08
      controls.maxPolarAngle = 1.42
      controls.minDistance = 6
      // A tall phone screen sees less across, so it starts further back to fit the same land.
      const back = Math.max(1, Math.min(2, (0.85 * el.clientHeight) / Math.max(1, el.clientWidth)))
      controls.maxDistance = Math.max(60, span * 2.2) * back
      if (view.current) {
        controls.target.fromArray(view.current.t)
        camera.position.fromArray(view.current.p)
      } else {
        controls.target.copy(mid)
        camera.position.set(mid.x, (span * 0.6 + 8) * back, mid.z + (span * 0.55 + 8) * back)
      }
      const clampSea = () => { if (camera.position.y < terrain.sea + 0.85) camera.position.y = terrain.sea + 0.85 }
      controls.update()
      clampSea()
      controls.addEventListener('change', () => { if (!walk) clampSea(); dirty = true })

      const ro = new ResizeObserver(() => {
        const { clientWidth: w, clientHeight: h } = el
        renderer.setSize(w, h)
        camera.aspect = w / Math.max(1, h)
        camera.updateProjectionMatrix()
        labelSizes.clear()
        dirty = true
      })
      ro.observe(el)

      const EYE = 0.85
      const ground = (x, z) => Math.max(terrain.sea + 0.05, terrain.height(x, z).h) + EYE
      let walk = null
      let saved = null
      const look = new THREE.Vector3()
      const glideLook = new THREE.Vector3()
      const facing = () => look.set(Math.sin(walk.yaw) * Math.cos(walk.pitch), Math.sin(walk.pitch), Math.cos(walk.yaw) * Math.cos(walk.pitch)).add(camera.position)
      const glide = (toP, toLook, done) => {
        const fromP = camera.position.clone()
        const fromLook = walk?.live ? facing().clone() : controls.target.clone()
        const t0 = performance.now()
        fly.anim = (now) => {
          const k = ease(Math.min(1, (now - t0) / 900))
          camera.position.lerpVectors(fromP, toP, k)
          camera.lookAt(glideLook.lerpVectors(fromLook, toLook, k))
          if (k === 1) { fly.anim = null; done() }
        }
      }
      const sph = new THREE.Spherical()
      const off = new THREE.Vector3()
      const animateAngle = (toPhi, toTheta = null) => {
        if (walk) return
        off.copy(camera.position).sub(controls.target)
        sph.setFromVector3(off)
        const fromPhi = sph.phi
        const fromTheta = sph.theta
        const radius = sph.radius
        let dTheta = 0
        if (toTheta !== null) {
          dTheta = ((toTheta - fromTheta + Math.PI) % (Math.PI * 2)) - Math.PI
          if (dTheta < -Math.PI) dTheta += Math.PI * 2
        }
        const t0 = performance.now()
        fly.anim = (now) => {
          const k = ease(Math.min(1, (now - t0) / 480))
          sph.set(radius, fromPhi + (toPhi - fromPhi) * k, fromTheta + dTheta * k)
          off.setFromSpherical(sph)
          camera.position.copy(controls.target).add(off)
          clampSea()
          camera.lookAt(controls.target)
          if (k === 1) { fly.anim = null; controls.update() }
        }
        dirty = true
      }
      cam.current = {
        orbit: (dTheta, dPhi) => {
          if (walk) return
          fly.anim = null
          off.copy(camera.position).sub(controls.target)
          sph.setFromVector3(off)
          sph.theta += dTheta
          sph.phi = Math.max(controls.minPolarAngle, Math.min(controls.maxPolarAngle, sph.phi + dPhi))
          off.setFromSpherical(sph)
          camera.position.copy(controls.target).add(off)
          clampSea()
          controls.update()
          dirty = true
        },
        toggleTilt: () => {
          if (walk) return
          off.copy(camera.position).sub(controls.target)
          sph.setFromVector3(off)
          animateAngle(sph.phi > 1.05 ? 0.2 : 1.24)
        },
        resetNorth: () => animateAngle(0.82, 0),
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
      let altDrag = null
      const onLook = (e) => {
        if (altDrag && !walk) {
          cam.current?.orbit(-(e.clientX - altDrag[0]) * 0.007, -(e.clientY - altDrag[1]) * 0.005)
          altDrag = [e.clientX, e.clientY]
          return
        }
        if (!walk?.live || !dragging) return
        walk.yaw -= (e.clientX - dragging[0]) * 0.004
        walk.pitch = Math.max(-0.6, Math.min(0.8, walk.pitch - (e.clientY - dragging[1]) * 0.004))
        dragging = [e.clientX, e.clientY]
        camera.lookAt(facing())
        dirty = true
      }
      const onDrop = () => {
        dragging = null
        if (altDrag) { altDrag = null; controls.enabled = !walk }
      }
      renderer.domElement.addEventListener('pointerdown', (e) => {
        if (walk?.live) dragging = [e.clientX, e.clientY]
        else if (e.altKey && e.button === 0) {
          altDrag = [e.clientX, e.clientY]
          controls.enabled = false
        }
      })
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
        if (Math.hypot(near.x - hit.point.x, near.z - hit.point.z) < 2.2) { setChange(null); setPicked(near.id) }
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
      const stepVec = new THREE.Vector3()
      let where = null
      const v = new THREE.Vector3()
      const layout = () => {
        const t = walk ? camera.position : controls.target
        let closest = world.regions[0]
        let closestDist = Infinity
        for (const x of world.regions) {
          const d = Math.hypot(x.x - t.x, x.z - t.z)
          if (d < closestDist) { closestDist = d; closest = x }
        }
        const now = closestDist < closest.radius + 4 ? closest.name : ''
        if (now !== where) { where = now; setHere(now) }
        const near = walk ? true : camera.position.distanceTo(t) < NEAR
        const { clientWidth: w, clientHeight: h } = el
        // Read all layout geometry up front before any style writes so we never thrash layout.
        const hostBox = el.getBoundingClientRect()
        const taken = []
        for (const n of [...el.parentElement.querySelectorAll('.earth-head, .earth-dock, .earth-card, .earth-sheet, .earth-learn'), ...document.querySelectorAll('.topbar-glass')]) {
          const b = n.getBoundingClientRect()
          if (b.width && b.height) taken.push([b.left - hostBox.left - 6, b.top - hostBox.top - 6, b.right - hostBox.left + 6, b.bottom - hostBox.top + 6])
        }
        const sizeOf = (node) => {
          let s = labelSizes.get(node)
          if (!s) { s = [node.offsetWidth, node.offsetHeight]; if (s[0] && s[1]) labelSizes.set(node, s) }
          return s
        }
        const candidates = []
        const pickedId = pickedRef.current
        if (!near) {
          for (const [id, node] of labels.current) {
            if (node.dataset.kind !== 'region') continue
            const r = regionsById.get(id)
            if (!r) continue
            v.set(r.x, 2.5, r.z).project(camera)
            if (v.z >= 1 || Math.abs(v.x) >= 1.1 || Math.abs(v.y) >= 1.1) continue
            const [lw, lh] = sizeOf(node)
            const ax = ((v.x + 1) / 2) * w, py = ((1 - v.y) / 2) * h
            // An island's name stays whole on screen even when its land is at the edge.
            const half = lw / 2 + 8
            const px = w > half * 2 ? Math.min(w - half, Math.max(half, ax)) : ax
            candidates.push({ id, node, isRegion: true, px, py, lw, lh, dist: 0 })
          }
        } else {
          for (const [id, node] of labels.current) {
            if (node.dataset.kind === 'region') continue
            const r = ideasById.get(id)
            if (!r) continue
            if (walk && Math.hypot(r.x - camera.position.x, r.z - camera.position.z) >= 14) continue
            v.set(r.x, top.get(id) + (r.level === SUMMIT ? 1.3 : r.level === FOG && !r.revealed ? 1.6 : 0.4), r.z).project(camera)
            if (v.z >= 1 || Math.abs(v.x) >= 1.1 || Math.abs(v.y) >= 1.1) continue
            const dist = id === pickedId ? -1 : Math.hypot(r.x - t.x, r.z - t.z)
            const [lw, lh] = sizeOf(node)
            candidates.push({ id, node, isRegion: false, px: ((v.x + 1) / 2) * w, py: ((1 - v.y) / 2) * h, lw, lh, dist })
          }
          candidates.sort((a, b) => a.dist - b.dist)
        }
        const card = learnNode.current
        const at = learningRef.current ? ideasById.get(learningRef.current) : null
        const cardDims = card && at ? [card.offsetWidth, card.offsetHeight] : null

        const nextVisible = new Set()
        let ideasShown = 0
        for (const c of candidates) {
          if (!c.isRegion && c.id !== pickedId && ideasShown >= MAX_LABELS) break
          const x0 = c.px - c.lw / 2, y0 = c.py - c.lh, x1 = c.px + c.lw / 2, y1 = c.py
          if (x0 < 0 || y0 < 0 || x1 > w || y1 > h) continue
          let blocked = false
          for (let i = 0; i < taken.length; i++) {
            const b = taken[i]
            if (x0 < b[2] && x1 > b[0] && y0 < b[3] && y1 > b[1]) { blocked = true; break }
          }
          if (blocked) continue
          taken.push([x0, y0, x1, y1])
          if (!c.isRegion) ideasShown++
          nextVisible.add(c.node)
          if (!visibleLabels.has(c.node)) c.node.style.visibility = 'visible'
          c.node.style.transform = `translate(-50%, -100%) translate(${c.px}px, ${c.py}px)`
        }
        for (const node of visibleLabels) {
          if (!nextVisible.has(node)) node.style.visibility = 'hidden'
        }
        visibleLabels.clear()
        for (const node of nextVisible) visibleLabels.add(node)

        if (card && at && cardDims) {
          v.set(at.x, top.get(at.id) + 0.6, at.z).project(camera)
          const px = ((v.x + 1) / 2) * w, py = ((1 - v.y) / 2) * h
          const left = Math.min(w - cardDims[0] - 16, Math.max(16, px - cardDims[0] / 2))
          const topY = Math.min(h - cardDims[1] - 16, Math.max(80, py - cardDims[1] - 20))
          card.style.transform = `translate(${left}px, ${topY}px)`
          card.style.setProperty('--pin', `${Math.max(16, Math.min(cardDims[0] - 16, px - left))}px`)
          card.classList.toggle('is-below', py - cardDims[1] - 20 < 80)
        }
        if (!walk) {
          off.copy(camera.position).sub(controls.target)
          sph.setFromVector3(off)
          if (compassRef.current) compassRef.current.style.transform = `rotate(${((-sph.theta * 180) / Math.PI).toFixed(1)}deg)`
          const low = sph.phi > 1.05
          if (low !== lastTilted) { lastTilted = low; setTilted(low) }
        }
      }

      let lastTilted = null
      let raf
      let last = performance.now()
      const tick = (now) => {
        raf = requestAnimationFrame(tick)
        const dt = Math.min(0.05, (now - last) / 1000)
        last = now
        if (coveredRef.current || document.hidden) return
        if (fly.anim) { fly.anim(now); dirty = true }
        if (keys.size && walk?.live) {
          fwd.set(Math.sin(walk.yaw), 0, Math.cos(walk.yaw))
          side.set(-fwd.z, 0, fwd.x)
          stepVec.set(0, 0, 0)
          if (keys.has('up')) stepVec.add(fwd)
          if (keys.has('down')) stepVec.sub(fwd)
          if (keys.has('right')) stepVec.add(side)
          if (keys.has('left')) stepVec.sub(side)
          if (stepVec.lengthSq() > 0) {
            stepVec.setLength(2.4 * dt)
            camera.position.add(stepVec)
            camera.position.y = ground(camera.position.x, camera.position.z)
            camera.lookAt(facing())
            dirty = true
          }
        } else if (keys.size && !walk) {
          camera.getWorldDirection(fwd)
          fwd.y = 0
          fwd.normalize()
          side.crossVectors(fwd, camera.up).normalize()
          stepVec.set(0, 0, 0)
          if (keys.has('up')) stepVec.add(fwd)
          if (keys.has('down')) stepVec.sub(fwd)
          if (keys.has('right')) stepVec.add(side)
          if (keys.has('left')) stepVec.sub(side)
          if (stepVec.lengthSq() > 0) {
            stepVec.setLength(camera.position.distanceTo(controls.target) * 0.9 * dt)
            controls.target.add(stepVec)
            camera.position.add(stepVec)
            dirty = true
          }
        }
        if (!walk && controls.update()) { clampSea(); dirty = true }
        animate(now / 1000)
        renderer.render(scene, camera)
        if (!dirty && !learningRef.current) return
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
        dispose()
        scene.environment?.dispose()
        scene.traverse((o) => { o.geometry?.dispose(); o.material?.dispose() })
        renderer.dispose()
        renderer.domElement.remove()
        fly.current = null
        cam.current = null
      }
    }
    const timer = setTimeout(build, 40)
    return () => { clearTimeout(timer); cleanup() }
  }, [world, dark])

  useEffect(() => {
    if (idea) fly.current?.(idea.x, idea.z, true)
  }, [picked]) // eslint-disable-line react-hooks/exhaustive-deps

  const label = (id, kind) => (node) => { if (node) { node.dataset.kind = kind; labels.current.set(id, node) } else labels.current.delete(id) }
  const choose = (id) => { setChange(null); setIsleId(null); setPicked(id) }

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
          <button
            key={r.id}
            ref={label(r.id, 'region')}
            className="earth-label region isle-bubble"
            style={{ visibility: 'hidden' }}
            onClick={() => {
              setPicked(null)
              const hasReading = r.ideas.some((x) => x.link || x.ideaId)
              if (hasReading) {
                setIsleId(r.id)
                fly.current?.(r.x, r.z, false)
              } else {
                setIsleId(null)
                fly.current?.(r.x, r.z, true)
              }
            }}
          >
            <span className="isle-name"><Md inline>{r.name}</Md></span>
          </button>
        ))}
        {world.ideas.map((x) => (
          <button key={x.id} ref={label(x.id, 'idea')} className={`earth-label idea${x.level === FOG && !x.revealed ? ' is-fog' : ''}${picked === x.id ? ' on' : ''}`} style={{ visibility: 'hidden' }} tabIndex={-1} onClick={() => choose(x.id)}><Md inline>{x.name}</Md></button>
        ))}
        {!ready && !glError && <p className="earth-loading" role="status">Loading the map</p>}
      </div>

      {!street && !lesson && <section className="earth-head" aria-label="Map controls">
        <span className="sr-only" aria-live="polite">{here || 'Open sea'}</span>
        {keyOpen && (
          <ul className="earth-key-bubble" aria-label="Key">
            {LEVELS.map((l, k) => <li key={l.name} title={`${LOOK[k]}. ${l.earn}.`}><i className={`lv lv${k}`} />{l.name}</li>)}
          </ul>
        )}
        <div className="earth-tools">
          <button
            className="btn round ghost earth-compass"
            aria-label="Compass — drag to rotate and tilt, click to reset north"
            title="Drag to rotate & tilt · Click to reset north"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId)
              compassDrag.current = { x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, moved: false }
            }}
            onPointerMove={(e) => {
              const d = compassDrag.current
              if (!d) return
              if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > 4) d.moved = true
              cam.current?.orbit(-(e.clientX - d.x) * 0.009, -(e.clientY - d.y) * 0.007)
              d.x = e.clientX
              d.y = e.clientY
            }}
            onPointerUp={() => {
              const d = compassDrag.current
              compassDrag.current = null
              if (d && !d.moved) cam.current?.resetNorth()
            }}
            onPointerCancel={() => { compassDrag.current = null }}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); cam.current?.resetNorth() } }}
          >
            <span className="earth-compass-needle" ref={compassRef}>
              <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                <polygon points="12,3 15.2,12 12,10.5 8.8,12" fill="var(--brick)" />
                <polygon points="12,21 8.8,12 12,13.5 15.2,12" fill="currentColor" opacity="0.45" />
              </svg>
            </span>
          </button>
          <button className="btn round ghost earth-tilt" aria-pressed={tilted} onClick={() => cam.current?.toggleTilt()} aria-label={tilted ? 'Top-down 2D view' : 'Tilt to 3D view'} title={tilted ? 'Top-down 2D view' : 'Tilt to 3D view'}>{tilted ? '2D' : '3D'}</button>
          {stop && !preview && <button className="btn round" onClick={() => choose(stop.id)} aria-label="Next stop" title="Next stop">{NEXT}</button>}
          <button className="btn round ghost" aria-pressed={preview} onClick={() => { setPreview((p) => !p); setPicked(null) }} aria-label={preview ? 'Back to now' : 'See it mastered'} title={preview ? 'Back to now' : 'See it mastered'}>{FLAG}</button>
          <button className="btn round ghost" aria-expanded={keyOpen} onClick={() => setKeyOpen((o) => !o)} aria-label={keyOpen ? 'Hide the key' : 'Key'} title={keyOpen ? 'Hide the key' : 'Key'}>{KEY}</button>
          <button className="btn round ghost" onClick={onClose} aria-label="Close your world" title="Close"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
        </div>
      </section>}

      {idea && !lesson && !street && (
        <IdeaCard
          idea={idea}
          world={world}
          change={change}
          onLearn={() => { setLearning(idea.id); setPicked(null) }}
          onStreet={() => mode.current?.street(idea.x, idea.z, idea.id)}
          onCheck={onCheck}
          onRead={onRead}
          onOpen={onOpen}
          onTakeIn={onTakeIn}
          onClose={() => setPicked(null)}
        />
      )}
      {isle && !lesson && !street && onTakeIn && <IsleCard isle={isle} onTakeIn={onTakeIn} onRead={onRead} onChoose={choose} onClose={() => setIsleId(null)} />}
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
        <section className="earth-card earth-street" aria-label="Street view">
          <div>
            <p className="now-label">{spot.fading ? `Fading, was ${LEVELS[spot.earned].name}` : LEVELS[spot.level].name}</p>
            <h2><Md inline>{spot.name}</Md></h2>
          </div>
          <div className="earth-actions">
            {!lesson && <Primary idea={spot} onLearn={() => { setLearning(spot.id); setPicked(null) }} onCheck={onCheck} onRead={onRead} />}
            <button className="btn ghost" onClick={() => mode.current?.leave()}>Back to the map</button>
          </div>
        </section>
      )}

      {!street && message && (
        <div className={`earth-dock${idea || isle ? ' is-busy' : ''}`}>
          <div className="earth-card earth-message" role="status"><Md>{message}</Md></div>
        </div>
      )}
    </div>
  )
}
