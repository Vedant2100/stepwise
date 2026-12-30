import { useEffect, useRef, useState } from 'react'
import { ask } from '../lib/llm.js'
import { system } from '../lib/prompts.js'
import { mapLimit, postClaims } from '../lib/distill.js'
import {
  MODES, MODE_KEYS, RETIRED, modeName, byThread, namePosts, postsLabel, sourcesOf, dueChecks, checksFor, knownFrom, manyItem, manySessions, mergePrompt,
  modeStats, normalizeMerge, pct, pooledClaims, normalizeWorked, orderChecks, practiceTrack, recordCheck, teachable, workedPrompt, comicPrompt, normalizeComic, watchPrompt, normalizeWatch,
} from '../lib/many.js'
import Md from './Md.jsx'
import ComicFigure from './ComicFigure.jsx'
import Diagram from './Diagram.jsx'
import { speakAloud, stopVoice, unlockAudio, useVoice, warmVoice, retryVoice } from '../lib/voice.js'
import { drawPicture } from '../lib/pictures.js'
import { READ_AT_ONCE, overdue, record, remaining, sayLeft } from '../lib/eta.js'

// Every source an idea comes from, one quote per post, so none is lost.
function Quote({ idea, posts }) {
  const seen = new Set()
  const each = idea.sources.filter((s) => !seen.has(s.post) && seen.add(s.post))
  return each.map((s, i) => {
    const post = posts[s.post]
    return (
      <blockquote key={i} className="many-quote">
        <p>{s.quote}</p>
        <cite>{post?.url ? <a href={post.url} target="_blank" rel="noreferrer">{post.title}</a> : post?.title}</cite>
      </blockquote>
    )
  })
}

function Options({ q, picked, onPick }) {
  return (
    <div className="reps-options">
      {q.options.map((o, n) => (
        <button key={n} className={`reps-option${picked !== undefined && n === q.answer ? ' is-answer' : ''}${picked === n && n !== q.answer ? ' is-wrong' : ''}`} disabled={picked !== undefined} onClick={() => onPick(n)}>
          <span className="key">{n + 1}</span><Md inline>{o}</Md>
        </button>
      ))}
    </div>
  )
}

export function ModeStats({ stats }) {
  const rows = [...MODE_KEYS, ...Object.keys(RETIRED)].filter((m) => stats[m]?.sessions)
  if (!rows.length) return null
  return (
    <table className="many-stats">
      <thead><tr><th>Way</th><th>Sessions</th><th>Recalled after a day</th><th>After a week</th></tr></thead>
      <tbody>{rows.map((m) => (
        <tr key={m}><td>{modeName(m)}</td><td>{stats[m].sessions}</td><td>{pct(stats[m].day) ?? '–'}{pct(stats[m].day) !== null && '%'}</td><td>{pct(stats[m].week) ?? '–'}{pct(stats[m].week) !== null && '%'}</td></tr>
      ))}</tbody>
    </table>
  )
}

// Takes in many posts at once, or runs a saved session's recall check.
// `pages` are freshly read posts; `saved` is a saved session. Fresh posts are
// read and merged, then played as an illustrated video. If no video can be
// made, they come as comic strips, and if those fail too, as the ideas
// themselves; each switch is said on screen. Whichever way ran, worked
// examples follow as a practice climb in the workspace, with the chat beside.
// `first` is the way a fresh session opens on: the illustrated video for pasted
// links, one distillation (the ideas themselves) for an island taken in from World.
export default function MultiIngest({ pages, saved, first = 'watch', tracks, onSave, onUpdate, onOneByOne, onPractice, onClose }) {
  const sessions = manySessions(tracks)
  const [phase, setPhase] = useState(saved ? (saved.reading.many.dreamed && teachable(saved.reading.many.ideas).length ? 'run' : dueChecks(saved.reading.many).length ? 'check' : 'review') : 'prep')
  const [error, setError] = useState('')
  const [item, setItem] = useState(saved ?? null)
  const [draft, setDraft] = useState(null)
  const [chosen, setChosen] = useState(null)
  const [instead, setInstead] = useState('')
  // The steps of this run, which is under way, and since when, for the time left.
  const [run, setRun] = useState(null)
  const runRef = useRef(null)
  const setStep = (next) => { runRef.current = next; setRun(next) }
  // Moves to step `at`, recording how long the step before it took.
  const advance = (at, patch = {}) => {
    const cur = runRef.current
    if (cur && cur.at < at) { const s = cur.plan[cur.at]; record(s.stage, Date.now() - cur.startedAt, s.stage === 'read' ? Math.ceil(s.units / READ_AT_ONCE) : 1) }
    setStep({ ...cur, ...patch, at, startedAt: Date.now(), done: 0 })
  }
  const many = item?.reading.many
  const posts = many?.posts ?? pages?.map((p) => ({ title: p.title, url: p.url })) ?? []
  const taught = many ? teachable(many.ideas) : []
  const byId = new Map((many?.ideas ?? []).map((x) => [x.id, x]))
  const started = useRef(false)
  // The latest session, so work saved while a picture or a reply was on its
  // way is not lost to an older copy.
  const latest = useRef(item)
  latest.current = item

  function save(next) {
    latest.current = next
    setItem(next)
    onUpdate?.(next)
  }
  const patchMany = (patch) => { const cur = latest.current; save({ ...cur, reading: { ...cur.reading, many: { ...cur.reading.many, ...patch(cur.reading.many) } } }) }
  const setWork = (work) => patchMany((m) => ({ work: { ...m.work, ...work } }))
  const setAfter = (after) => patchMany((m) => ({ after: { ...m.after, ...after } }))
  const fail = (e) => { if (!e.stopped) setError(e.message === 'The model did not return JSON.' ? 'The reply came back incomplete. Try again.' : e.message) }

  async function read() {
    setPhase('prep')
    setError('')
    try {
      let done = 0
      setStep({ plan: [{ stage: 'read', units: pages.length }, { stage: 'merge', units: 1 }, { stage: first, units: 1 }], at: 0, startedAt: Date.now(), done: 0 })
      const got = await mapLimit(pages, READ_AT_ONCE, (p) => postClaims(p, ask, { system: system() }).then((c) => { done += 1; setStep({ ...runRef.current, done }); return c }))
      const stopped = got.find((r) => r.status === 'rejected' && r.reason?.stopped)
      if (stopped) throw stopped.reason
      const perPost = got.map((r) => (r.status === 'fulfilled' ? r.value : []))
      if (!perPost.some((c) => c.length)) throw got.find((r) => r.status === 'rejected')?.reason ?? new Error('Couldn’t find clear ideas in these posts.')
      const claims = pooledClaims(perPost)
      advance(1)
      const merged = normalizeMerge(await ask(system(), mergePrompt(posts, claims, knownFrom(tracks)), { variant: 0, long: true }), claims, posts.length)
      if (!merged.ideas.length) throw new Error('Couldn’t merge these posts into clear ideas. Try again.')
      setDraft(merged)
      if (!teachable(merged.ideas).length) return finish(merged, 'cards', {})
      begin(first, merged, true)
    } catch (e) {
      fail(e)
    }
  }
  useEffect(() => {
    if (pages && !saved && !started.current) { started.current = true; read() }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  function finish(merged, mode, work) {
    // Another way asked for on a session already saved replaces its way in place, rather than saving a second session.
    const cur = latest.current
    if (cur) {
      save({ ...cur, reading: { ...cur.reading, many: { ...cur.reading.many, mode, work } } })
      setPhase('run')
      return
    }
    const next = manyItem({ posts: pages, theme: merged.theme, ideas: merged.ideas, threads: merged.threads, aside: merged.aside, tensions: merged.tensions, mode, work })
    next.reading.many.sourceRegistryVersion = 1
    latest.current = next
    setItem(next)
    onSave?.(next)
    setPhase(teachable(merged.ideas).length ? 'run' : 'done')
  }

  // Each start gets a number, so a reply that comes back after the learner
  // chose another way is dropped.
  const gen = useRef(0)
  const otherWays = () => { gen.current += 1; stopVoice(); setError(''); setInstead(''); setPhase('pick') }

  // `auto` is true when Stepwise chose the way: then a failure moves on to the
  // next way (video, then comics, then the ideas), and the screen says so.
  async function begin(mode, d = draft, auto = false) {
    const mine = ++gen.current
    setChosen(mode)
    setPhase('gen')
    setError('')
    if (!auto) setInstead('')
    const ideas = teachable(d.ideas)
    // When Stepwise chose the way, this is the last step of the run that read
    // the posts; when the learner picked it, it is a run of its own.
    const plan = auto && runRef.current ? runRef.current.plan.map((x, i) => (i === 2 ? { stage: mode, units: 1 } : x)) : [{ stage: mode, units: 1 }]
    if (auto && runRef.current) advance(plan.length - 1, { plan })
    else setStep({ plan, at: 0, startedAt: Date.now(), done: 0 })
    try {
      let work = {}
      if (mode === 'comic') {
        work = { ...normalizeComic(await ask(system(), comicPrompt(posts, ideas, d.tensions), { variant: 0, long: true }), posts, ideas, d.tensions), picks: [] }
        if (!work.strips.length) throw new Error('Couldn’t draw comics from these posts.')
      } else if (mode === 'watch') {
        work = { ...normalizeWatch(await ask(system(), watchPrompt(posts, ideas, d.threads, d.assumes), { variant: 0, long: true }), ideas), seen: 0, pictures: [] }
        if (!work.scenes.length) throw new Error('Couldn’t make a video from these posts.')
      }
      if (mine !== gen.current) return
      advance(runRef.current.plan.length)
      finish(d, mode, work)
    } catch (e) {
      if (mine !== gen.current || e.stopped) return fail(e)
      if (auto && mode === 'watch') {
        setInstead('Couldn’t make a video from these posts, so here they are as comic strips.')
        return begin('comic', d, true)
      }
      if (auto && mode === 'comic') {
        setInstead('Couldn’t make a video or comics from these posts, so here are the ideas themselves.')
        return finish(d, 'cards', {})
      }
      fail(e)
    }
  }

  // After the way itself, the worked examples open as a practice climb in the
  // workspace. A climb made before is opened again rather than made twice.
  async function practice() {
    stopVoice()
    const cur = latest.current
    const m = cur.reading.many
    const made = m.after?.practice
    if (made && tracks.some((t) => t.id === made)) return onPractice(made)
    setPhase('worked')
    setError('')
    setStep({ plan: [{ stage: 'worked', units: 1 }], at: 0, startedAt: Date.now(), done: 0 })
    try {
      const ideas = teachable(m.ideas)
      const examples = normalizeWorked(await ask(system(), workedPrompt(posts, ideas), { variant: 0, long: true }), ideas)
      if (!examples.length) throw new Error('Couldn’t write a worked example from these posts.')
      const track = practiceTrack({ examples, ideas, title: cur.title, source: cur.source, key: cur.id.slice(0, 8) })
      advance(1)
      setAfter({ practice: track.id })
      onPractice(track)
    } catch (e) {
      fail(e)
    }
  }
  const afterWay = () => {
    if (latest.current.reading.many.dreamed) patchMany((m) => ({ dreamed: false, checks: checksFor(teachable(m.ideas), m.mode) }))
    return onPractice ? practice() : setPhase('done')
  }

  const busy = phase === 'prep' || phase === 'gen'
    return (
    <div className="reps ingest many" role="dialog" aria-label={`Take in ${postsLabel(posts)}`}>
      <header className="reps-head">
        <button className="icon-btn x-btn" onClick={onClose} aria-label={['done', 'review', 'pick'].includes(phase) ? 'Close' : 'Stop'} title={['done', 'review', 'pick'].includes(phase) ? 'Close' : 'Stop'}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
        <span className="ingest-phase">{phase === 'worked' ? 'Practice' : many ? modeName(many.mode) : postsLabel(posts)}</span>
        {onOneByOne && !item && <button className="btn ghost sm" onClick={onOneByOne}>One post at a time</button>}
        {many?.mode === 'cards' && taught.length > 0 && ['run', 'review', 'done'].includes(phase) && <button className="btn ghost sm" onClick={otherWays}>Comics or video</button>}
      </header>
      <div className="ingest-body"><main className="ingest-main">
        {busy && (
          <div className="reps-stage"><div className={`reps-card${error ? '' : ' loading'}`} role="status">
            {error ? (
              <>
                <p className="bad">{error}</p>
                <div className="row">
                  <button className="btn" onClick={() => (phase === 'gen' ? begin(chosen) : read())} autoFocus>Try again</button>
                  {phase === 'gen' && <button className="btn ghost" onClick={() => otherWays()}>Pick another way</button>}
                </div>
              </>
            ) : (
              <>
                {instead && <p className="many-instead">{instead}</p>}
                {run && <Progress run={run} posts={posts} />}
                {phase === 'gen' && chosen === 'watch' && <button className="btn ghost sm" onClick={() => otherWays()}>Choose another way</button>}
              </>
            )}
          </div></div>
        )}
        {phase === 'pick' && <Pick posts={posts} stats={modeStats(sessions)} onPick={(m) => begin(m, draft ?? many)} />}
        {phase === 'run' && instead && <p className="many-instead" role="status">{instead}</p>}
        {phase === 'run' && many.mode === 'comic' && <Comic many={many} posts={posts} byId={byId} setWork={setWork} onDone={afterWay} />}
        {phase === 'run' && many.mode === 'watch' && <Watch many={many} posts={posts} byId={byId} setWork={setWork} onDone={afterWay} />}
        {phase === 'run' && many.mode === 'cards' && <Cards ideas={byThread(taught, many.threads).flatMap((g) => g.ideas)} threads={many.threads} tensions={many.tensions} posts={posts} onDone={afterWay} />}
        {phase === 'worked' && (
          <div className="reps-stage"><div className={`reps-card${error ? '' : ' loading'}`} role="status">
            {error ? (
              <>
                <p className="bad">{error}</p>
                <div className="row">
                  <button className="btn" onClick={practice} autoFocus>Try again</button>
                  <button className="btn ghost" onClick={() => setPhase('done')}>Skip to the summary</button>
                </div>
              </>
            ) : run && <Progress run={run} posts={posts} />}
          </div></div>
        )}
        {(phase === 'done' || phase === 'review') && <Summary many={many} posts={posts} stats={modeStats(manySessions(tracks.some((t) => t.id === item.id) ? tracks : [item, ...tracks]))} onPractice={onPractice && taught.length ? practice : null} onClose={onClose} />}
        {phase === 'check' && <Check item={item} posts={posts} byId={byId} onSave={save} onDone={() => setPhase('review')} />}
      </main></div>
    </div>
  )
}

// The ways to take posts in, as a plain list: the name, and Suggested on the
// first, the illustrated video.
export function Pick({ posts, stats, onPick }) {
  return (
    <div className="reps-stage"><div className="reps-card many-pick">
      <h2>How do you want to take these in?</h2>
      <div className="reps-options">
        {MODE_KEYS.map((m, i) => (
          <button key={m} className={`reps-option many-mode${i === 0 ? ' suggested' : ''}`} onClick={() => onPick(m)} title={MODES[m].line}>
            <span><b>{MODES[m].name}</b></span>{i === 0 && <small className="many-tag">Suggested</small>}
          </button>
        ))}
      </div>
      <ModeStats stats={stats} />
      <ol className="many-posts">{posts.map((p, i) => <li key={i}>{p.title}</li>)}</ol>
    </div></div>
  )
}

function Panel({ p, cast, i }) {
  return (
    <div className={`comic-panel${i % 2 ? ' flip' : ''}`}>
      <ComicFigure who={p.who} name={p.who === 'you' ? 'You' : cast[p.who]} face={p.face} prop={p.prop} />
      <p className="comic-bubble"><Md inline>{p.says}</Md></p>
    </div>
  )
}

// What a run is doing and about how long it has left: each step on its own
// line, the one under way marked, and the time left from this device's past
// runs. It ticks once a second; the words change only every ten seconds.
const STEP_NAMES = {
  read: (posts, n, done) => `Read ${postsLabel(posts)}${n > 1 ? ` (${done} of ${n})` : ''}`,
  merge: () => 'Merge the ideas and check them against what you know',
  watch: () => 'Write the video: a picture and a diagram for each group of ideas',
  comic: () => 'Draw a comic strip for each idea',
  worked: () => 'Write worked examples to practice in the workspace',
}

export function Progress({ run, posts, now: fixed }) {
  const [now, setNow] = useState(() => fixed ?? Date.now())
  useEffect(() => {
    if (fixed !== undefined) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [fixed])
  const left = remaining(run.plan, { ...run, now })
  const slow = overdue(run.plan, { ...run, now })
  return (
    <div className="many-progress">
      <ol>
        {run.plan.map((x, i) => (
          <li key={x.stage} className={i < run.at ? 'done' : i === run.at ? 'now' : ''} aria-current={i === run.at ? 'step' : undefined}>
            <span className="many-progress-mark" aria-hidden="true" />
            <span>{STEP_NAMES[x.stage](posts, x.units, i === run.at ? run.done : i < run.at ? x.units : 0)}</span>
          </li>
        ))}
      </ol>
      <p className="many-eta" aria-live="off">{sayLeft(left, slow)}</p>
    </div>
  )
}

// Each idea as a comic strip, with a guess before the last panel shows. Ideas
// the model drew no strip for come after, as plain cards, and say so.
export function Comic({ many, posts, byId, setWork, onDone }) {
  const { strips, cast, missing = [], picks = [] } = many.work
  const total = strips.length + missing.length
  const [k, setK] = useState(Math.min(picks.length, total - 1))
  const next = () => (k + 1 < total ? setK(k + 1) : onDone())
  const label = k + 1 < total ? 'Next' : 'Finish'
  if (k >= strips.length) {
    const x = byId.get(missing[k - strips.length])
    return (
      <div className="reps-stage"><div className="reps-card">
        <p className="reps-kind"><span>{k + 1} of {total}</span><span>No comic for this one</span></p>
        <p className="ingest-ask"><Md inline>{x.claim}</Md></p>
        <Quote idea={x} posts={posts} />
        <div className="row"><button className="btn" autoFocus onClick={next}>{label}</button></div>
      </div></div>
    )
  }
  const s = strips[k]
  const tension = /^t\d+$/.test(s.idea) ? many.tensions[+s.idea.slice(1)] : null
  const idea = tension ? { sources: tension.sources } : byId.get(s.idea)
  const thread = tension ? 'Where they disagree' : many.threads[idea?.thread]?.name
  const picked = picks[k]
  function pick(n) {
    if (picked !== undefined) return
    const p = [...picks]; p[k] = n
    setWork({ picks: p })
  }
  return (
    <div className="reps-stage"><div className={`reps-card comic${picked === undefined ? '' : picked === s.guess.answer ? ' right' : ' wrong'}`}>
      <p className="reps-kind"><span>{k + 1} of {total}</span>{thread && <span>{thread}</span>}</p>
      <h2 className="comic-title"><Md inline>{s.title}</Md></h2>
      <div className="comic-strip">{s.panels.map((p, i) => <Panel key={i} p={p} cast={cast} i={i} />)}</div>
      {picked === undefined ? (
        <div className="comic-guess">
          <p className="ingest-ask"><Md inline>{s.guess.ask}</Md></p>
          <Options q={s.guess} picked={picked} onPick={pick} />
        </div>
      ) : (
        <>
          <div className="comic-strip"><Panel p={s.last} cast={cast} i={s.panels.length} /></div>
          <p className="many-score">{picked === s.guess.answer ? 'You called it.' : <>Not quite: <Md inline>{s.guess.options[s.guess.answer]}</Md>.</>}</p>
          {idea && <details className="comic-src"><summary>Where this comes from</summary><Quote idea={idea} posts={posts} /></details>}
          <div className="row"><button className="btn" autoFocus onClick={next}>{label}</button></div>
        </>
      )}
    </div></div>
  )
}

const VOICE_KEY = 'stepwise.watch.voice'
const readTime = (text = '') => Math.max(3200, (text.split(/\s+/).length / 3) * 1000 + 900)
const Icon = ({ d }) => <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>

// The illustrated video. It opens on what the posts answer between them, then
// each group of ideas gets a picture that drifts slowly and a diagram that
// draws itself a step at a time while the step is read aloud by the voice that
// runs in the browser, and it closes on the one thing to keep. Once started it
// plays on its own, each step lasting as long as its narration, since pictures
// narrated at a set pace teach more than ones the learner clicks through
// (Berney & Bétrancourt 2016). With the voice on, the words stay hidden unless
// asked for: narration beside the same printed words teaches less than
// narration alone. Pause, back and next stay in reach.
// The pictures are drawn as the video plays. If they can't be, the video says
// so and plays on with its diagrams.
export function Watch({ many, posts, byId, setWork, onDone }) {
  const { scenes, missing = [], seen = 0, open = '', close = '', pictures = [] } = many.work
  const parts = [
    ...(open ? [{ kind: 'open', steps: [{ says: open }], pic: 0 }] : []),
    ...scenes.map((sc, i) => ({ kind: 'scene', sc, steps: sc.steps, pic: i })),
    ...missing.map((id) => ({ kind: 'idea', idea: byId.get(id), steps: [{ says: byId.get(id)?.claim ?? '' }] })).filter((p) => p.idea),
    ...(close ? [{ kind: 'close', steps: [{ says: close }], pic: scenes.length - 1 }] : []),
  ]
  const total = parts.length
  const [k, setK] = useState(Math.min(seen, total - 1))
  const [step, setStep] = useState(0)
  const [voice, setVoice] = useState(() => typeof localStorage === 'undefined' || localStorage.getItem(VOICE_KEY) !== 'off')
  const [words, setWords] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [picError, setPicError] = useState('')
  const [tries, setTries] = useState(0)
  const model = useVoice()
  const part = parts[k]
  const sc = part.sc
  const says = part.steps[step]?.says
  const steps = parts.reduce((n, x) => n + x.steps.length, 0)
  const done = parts.slice(0, k).reduce((n, x) => n + x.steps.length, 0) + step + 1
  const last = step + 1 >= part.steps.length
  useEffect(() => { localStorage.setItem(VOICE_KEY, voice ? 'on' : 'off'); if (voice) warmVoice(); else stopVoice() }, [voice])
  useEffect(() => () => stopVoice(), [])

  // Draws the scenes' pictures one after another, saving each as it comes.
  // A failure stops the drawing and is shown; "Try the pictures again" resumes.
  useEffect(() => {
    const want = scenes.map((x, i) => (x.picture && !pictures[i] ? i : -1)).filter((i) => i >= 0)
    if (!want.length) return
    let off = false
    setPicError('')
    ;(async () => {
      const got = [...pictures]
      for (const i of want) {
        try {
          got[i] = await drawPicture(scenes[i].picture, 11 + i)
        } catch (e) {
          if (!off) setPicError(e.message)
          return
        }
        if (off) return
        setWork({ pictures: [...got] })
      }
    })()
    return () => { off = true }
  }, [tries]) // eslint-disable-line react-hooks/exhaustive-deps

  function go(nk) {
    if (nk >= total) { stopVoice(); setPlaying(false); return onDone() }
    setWork({ seen: Math.max(seen, nk) })
    setK(nk)
    setStep(0)
  }
  const next = () => (last ? go(k + 1) : setStep(step + 1))
  const back = () => (step > 0 ? setStep(step - 1) : k > 0 ? (setK(k - 1), setStep(Math.max(0, parts[k - 1].steps.length - 1))) : null)
  // Plays the current step, then moves on when its narration has ended.
  useEffect(() => {
    if (!playing || !says) return
    let off = false
    let timer
    const speak = voice && model.status === 'ready' && !model.blocked
    ;(speak ? speakAloud(says) : Promise.resolve(null)).then((left) => {
      if (off) return
      timer = setTimeout(() => { if (!off) next() }, typeof left === 'number' ? left * 1000 + 700 : readTime(says))
    })
    return () => { off = true; clearTimeout(timer) }
  }, [playing, k, step, voice, model.status, model.blocked]) // eslint-disable-line react-hooks/exhaustive-deps
  function toggle() {
    unlockAudio()
    if (playing) stopVoice()
    setPlaying(!playing)
  }
  const showWords = !voice || words || model.status !== 'ready'
  const covered = sc ? [...new Set([...sc.ideas, ...sc.steps.map((x) => x.idea)].filter(Boolean))].map((id) => byId.get(id)).filter(Boolean) : part.idea ? [part.idea] : []
  const thread = many.threads[covered[0]?.thread]?.name
  const pic = part.pic !== undefined ? pictures[part.pic] : null
  const pending = part.pic !== undefined && !pic && Boolean(scenes[part.pic]?.picture) && !picError
  const title = part.kind === 'open' ? (postsLabel(posts)[0].toUpperCase() + postsLabel(posts).slice(1)) : part.kind === 'close' ? 'The one thing to keep' : sc ? sc.title : 'One more idea'
  return (
    <div className="reps-stage"><div className="reps-card watch">
      <div className="watch-bar" role="progressbar" aria-label="How far through" aria-valuemin={0} aria-valuemax={steps} aria-valuenow={done}><i style={{ width: `${(100 * done) / steps}%` }} /></div>
      {(pic || pending) && (
        <div className={`watch-pic${pending ? ' pending' : ''}`} aria-hidden="true">
          {pic && <img key={`${k}-${part.pic}`} src={pic} alt="" className={k % 2 ? 'drift-out' : 'drift-in'} />}
        </div>
      )}
      <p className="reps-kind"><span>{k + 1} of {total}</span>{thread && <span>{thread}</span>}{sc && <span>Step {step + 1} of {sc.steps.length}</span>}</p>
      <h2 className="comic-title">{title}</h2>
      <div className="watch-stage">
        {sc ? <Diagram key={k} scene={sc} step={step} /> : part.kind === 'idea' ? <p className="ingest-ask"><Md inline>{says}</Md></p> : <ol className="many-posts">{posts.map((p, i) => <li key={i}>{p.title}</li>)}</ol>}
        {!playing && (
          <button className="watch-play" onClick={toggle} aria-label={done > 1 ? 'Play' : 'Play from the start'}>
            <svg viewBox="0 0 24 24" width="34" height="34" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor" /></svg>
          </button>
        )}
      </div>
      {part.kind !== 'idea' && (showWords ? <p className="watch-says" aria-live="polite">{says}</p> : <p className="sr-only" aria-live="polite">{says}</p>)}
      {picError && <p className="why" role="status">Pictures couldn’t be drawn: {picError} The diagrams and the voice carry the ideas. <button className="linkish" onClick={() => setTries(tries + 1)}>Try the pictures again</button></p>}
      {voice && model.blocked && <p className="why" role="status"><button className="linkish" onClick={() => unlockAudio()}>Play the voice</button></p>}
      {voice && model.status === 'error' && <p className="bad" role="alert">{model.error} <button className="linkish" onClick={() => retryVoice()}>Try again</button></p>}
      <div className="watch-controls">
        <button className="watch-btn" onClick={back} disabled={k === 0 && step === 0} aria-label="Back"><Icon d="M15 18l-6-6 6-6" /></button>
        <button className="watch-btn watch-main" onClick={toggle} aria-label={playing ? 'Pause' : 'Play'}>{playing ? <Icon d="M9 5v14M15 5v14" /> : <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor" /></svg>}</button>
        <button className="watch-btn" onClick={next} aria-label={last && k + 1 >= total ? 'Finish' : 'Next'}><Icon d="M9 18l6-6-6-6" /></button>
        <span className="watch-toggles">
          <label className="watch-toggle"><input type="checkbox" checked={voice} onChange={(e) => setVoice(e.target.checked)} /> Voice</label>
          {voice && model.status === 'ready' && <label className="watch-toggle"><input type="checkbox" checked={words} onChange={(e) => setWords(e.target.checked)} /> Words</label>}
        </span>
      </div>
      {last && covered.length > 0 && <details className="comic-src"><summary>Where this comes from</summary>{covered.map((x) => <Quote key={x.id} idea={x} posts={posts} />)}</details>}
    </div></div>
  )
}

export function Cards({ ideas: only, threads = [], tensions = [], posts, onDone }) {
  const [k, setK] = useState(0)
  const ideas = [...only, ...tensions.map((t, i) => ({ id: `t${i}`, claim: t.on, sources: t.sources, tension: true }))]
  const x = ideas[k]
  const thread = x.tension ? { name: 'Where they disagree' } : threads[x.thread]
  return (
    <div className="reps-stage"><div className="reps-card">
      <p className="reps-kind"><span>Idea {k + 1} of {ideas.length}</span>{thread && <span><Md inline>{thread.name}</Md></span>}<span>{x.tension ? 'Two sides' : x.status === 'contradicts' ? 'Goes against what you knew' : 'New to you'}</span></p>
      {thread?.link && (k === 0 || ideas[k - 1].thread !== x.thread) && <p className="why">{namePosts(thread.link, posts)}</p>}
      <p className="ingest-ask"><Md inline>{x.tension ? namePosts(x.claim, posts) : x.claim}</Md></p>
      <Quote idea={x} posts={posts} />
      <div className="row"><button className="btn" autoFocus onClick={() => (k + 1 < ideas.length ? setK(k + 1) : onDone())}>{k + 1 < ideas.length ? 'Next idea' : 'Finish'}</button></div>
    </div></div>
  )
}

function Ideas({ many, taught, posts }) {
  return byThread(taught, many.threads).map((g, i) => (
    <section key={i} className="many-thread">
      {g.name && <h3><Md inline>{g.name}</Md></h3>}
      {g.link && <p className="why">{namePosts(g.link, posts)}</p>}
      <ul className="ingest-notes">{g.ideas.map((x) => <li key={x.id}><Md inline>{x.claim}</Md> <span className="many-src">{sourcesOf(x, posts).join(', ')}</span></li>)}</ul>
    </section>
  ))
}

function Summary({ many, posts, stats, onPractice, onClose }) {
  const known = many.ideas.filter((x) => x.status === 'known')
  const taught = teachable(many.ideas)
  const next = many.checks.map((c) => c.due[c.results.length]).filter(Boolean).sort((a, b) => a - b)[0]
  const days = next ? Math.max(1, Math.round((next - Date.now()) / 86400000)) : 0
  return (
    <div className="reps-stage"><div className="reps-card reps-end">
      <p className="reps-kind"><span>{postsLabel(posts)} taken in</span><span>{modeName(many.mode)}</span></p>
      <p className="reps-score">{taught.length} new idea{taught.length === 1 ? '' : 's'}</p>
      {known.length > 0 && <p className="why">Skipped {known.length} you already knew.</p>}
      {many.mode === 'watch' && many.work?.scenes?.length > 0 && (
        <div className="many-scenes">{many.work.scenes.map((sc, i) => (
          <figure key={i}>{many.work.pictures?.[i] && <img src={many.work.pictures[i]} alt="" className="many-scene-pic" />}<figcaption><Md inline>{sc.title}</Md></figcaption><Diagram scene={sc} step={sc.steps.length - 1} still /></figure>
        ))}</div>
      )}
      {many.mode === 'watch' ? <details className="comic-src"><summary>Every idea as a sentence</summary><Ideas many={many} taught={taught} posts={posts} /></details> : <Ideas many={many} taught={taught} posts={posts} />}
      {many.tensions?.length > 0 && (
        <section className="many-thread">
          <h3>Where they disagree</h3>
          <ul className="ingest-notes">{many.tensions.map((t, i) => <li key={i}>{namePosts(t.on, posts)} <span className="many-src">{sourcesOf(t, posts).join(' vs ')}</span></li>)}</ul>
        </section>
      )}
      {many.aside?.length > 0 && <p className="why">Set aside as off the theme: {many.aside.map((a) => `${posts[a.post]?.title ?? `Post ${a.post + 1}`}${a.why ? ` (${a.why})` : ''}`).join('; ')}.</p>}
      {next ? <p className="why">Your recall check on these is due in {days} day{days === 1 ? '' : 's'}. Open this from Library then.</p> : taught.length ? <p className="why">Both recall checks are done.</p> : null}
      <ModeStats stats={stats} />
      <div className="row">
        {onPractice && <button className="btn" onClick={onPractice} autoFocus>{many.after?.practice ? 'Open the practice' : 'Practice with worked examples'}</button>}
        <button className={`btn${onPractice ? ' ghost' : ''}`} onClick={onClose} autoFocus={!onPractice}>Done</button>
      </div>
    </div></div>
  )
}

function Check({ item, posts, byId, onSave, onDone }) {
  const many = item.reading.many
  const due = useRef(orderChecks(many, dueChecks(many))).current
  const [k, setK] = useState(0)
  const [picked, setPicked] = useState(undefined)
  const [cur, setCur] = useState(item)
  const c = due[k]
  const idea = byId.get(c.idea)
  const q = idea.check
  function pick(n) {
    if (picked !== undefined) return
    setPicked(n)
    const next = { ...cur, reading: { ...cur.reading, many: recordCheck(cur.reading.many, c.idea, n === q.answer) } }
    setCur(next)
    onSave(next)
  }
  return (
    <div className="reps-stage"><div className={`reps-card${picked !== undefined ? (picked === q.answer ? ' right' : ' wrong') : ''}`}>
      <p className="reps-kind"><span>Recall check {k + 1} of {due.length}</span><span>{c.results.length ? 'One week on' : 'One day on'}</span></p>
      {q.setup && <p className="q-setup">{q.setup}</p>}
      <div className="reps-prompt"><Md>{q.ask}</Md></div>
      <Options q={q} picked={picked} onPick={pick} />
      {picked !== undefined && (
        <div className="reps-why">
          {picked !== q.answer && <><p><Md inline>{idea.claim}</Md></p><Quote idea={idea} posts={posts} /></>}
          <button className="btn" autoFocus onClick={() => { setPicked(undefined); if (k + 1 < due.length) setK(k + 1); else onDone() }}>{k + 1 < due.length ? 'Next' : 'See results'}</button>
        </div>
      )}
    </div></div>
  )
}
