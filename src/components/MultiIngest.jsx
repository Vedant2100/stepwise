import { useEffect, useRef, useState } from 'react'
import { ask as askModel } from '../lib/llm.js'
import { system } from '../lib/prompts.js'
import { mapLimit, postClaims } from '../lib/distill.js'
import {
  MODES, MODE_KEYS, RETIRED, modeName, byThread, namePosts, postsLabel, sourcesOf, dueChecks, nextCheckAt, introduceIdeas, pendingIdeas, knownFrom, manyItem, manySessions, mergePrompt,
  referencePosts, attachReferences, modeStats, normalizeMerge, pct, pooledClaims, normalizeWorked, orderChecks, practiceTrack, recordCheck, teachable, workedPrompt, comicPrompt, normalizeComic, watchPrompt, normalizeWatch,
} from '../lib/many.js'
import Md from './Md.jsx'
import ComicFigure from './ComicFigure.jsx'
import { sceneMarkdown } from './Diagram.jsx'
import { speakAloud, stopVoice, unlockAudio, useVoice, warmVoice, retryVoice } from '../lib/voice.js'
import { READ_AT_ONCE, overdue, record, remaining, sayLeft } from '../lib/eta.js'

// Every source an idea comes from, one quote per post, so none is lost.
function Quote({ idea, posts }) {
  const seen = new Set()
  const each = idea.sources.filter((s) => !seen.has(s.post) && seen.add(s.post))
  const quotes = each.map((s, i) => {
    const post = posts[s.post]
    return (
      <blockquote key={i} className="many-quote">
        <p>{s.quote}</p>
        <cite>{post?.url ? <a href={post.url} target="_blank" rel="noreferrer">{post.title}</a> : post?.title}</cite>
      </blockquote>
    )
  })
  return <>{idea.connection && <p className="why">{idea.connection}</p>}{quotes}</>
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
function startPhase(saved, focus) {
  if (!saved) return 'prep'
  const m = saved.reading.many
  if (dueChecks(m).some(c => !focus || c.idea === focus)) return 'check'
  if (focus && m.ideas.some(x => x.id === focus)) return 'focus'
  const pending = pendingIdeas(m)
  if (!pending.length) return 'review'
  // A mixed deck can include old animation offsets or an unfinished comic.
  // Present only the remaining ideas and never advance a review on reopen.
  if (pending.length < teachable(m.ideas).length && m.mode !== 'cards') return 'resume'
  if (m.mode === 'watch' && m.work?.scenes?.length) return 'run'
  if (m.mode === 'comic' && m.work?.strips?.length) return 'run'
  return m.mode === 'cards' ? 'run' : 'resume'
}

export default function MultiIngest({ pages, saved, focus, first = 'watch', tracks, onSave, onUpdate, onFailure, onOneByOne, onPractice, onClose }) {
  const sessions = manySessions(tracks)
  const [phase, setPhase] = useState(() => startPhase(saved, focus))
  const [error, setError] = useState('')
  const [item, setItem] = useState(saved ?? null)
  // Keep the order fixed while answers and introductions are saved. Reopening
  // a partially completed deck resumes at its first unacknowledged idea.
  const [pendingIds] = useState(() => saved && pendingIdeas(saved.reading.many).map(x => x.id))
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
  const posts = many?.posts ?? draft?.posts ?? pages?.map((p) => ({ title: p.title, url: p.url })) ?? []
  const taught = many ? teachable(many.ideas) : []
  const deck = pendingIds?.length ? taught.filter(x => pendingIds.includes(x.id)) : taught
  const byId = new Map((many?.ideas ?? []).map((x) => [x.id, x]))
  const started = useRef(false)
  // Set by Cancel: work still on its way is dropped, never saved. Cancel aborts
  // only this screen's model calls, never another screen's.
  const cancelled = useRef(false)
  const abort = useRef(new AbortController())
  const ask = (sys, prompt, share, history) => askModel(sys, prompt, { ...share, private: Boolean(share?.private || pages?.some(p => p.pdf) || saved?.reading?.many?.private), signal: abort.current.signal }, history)
  const cancelErr = () => Object.assign(new Error('Cancelled'), { stopped: true })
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
  function introduce(ids) {
    if (!ids.length) return
    const m = latest.current.reading.many
    const updated = introduceIdeas(m, ids)
    if (updated !== m) patchMany(() => updated)
  }
  const setWork = (work) => patchMany((m) => ({ work: { ...m.work, ...work } }))
  const setAfter = (after) => patchMany((m) => ({ after: { ...m.after, ...after } }))
  const fail = (e) => { if (!e.stopped) setError(e.message === 'The model did not return JSON.' ? 'The reply came back incomplete. Try again.' : e.message) }

  async function read() {
    setPhase('prep')
    setInstead('')
    setError('')
    try {
      let done = 0
      // The ideas themselves need no step of their own after the merge.
      setStep({ plan: [{ stage: 'read', units: pages.length }, { stage: 'merge', units: 1 }, ...(first === 'cards' ? [] : [{ stage: first, units: 1 }])], at: 0, startedAt: Date.now(), done: 0 })
      const got = await mapLimit(pages, READ_AT_ONCE, (p) => (cancelled.current ? Promise.reject(cancelErr()) : postClaims(p, ask, { system: system(), strict: true })).then((c) => { done += 1; setStep({ ...runRef.current, done }); return c }))
      if (cancelled.current) return
      const stopped = got.find(r => r.status === 'rejected' && r.reason?.stopped)
      if (stopped) throw stopped.reason
      const failed = pages.filter((_, i) => got[i].status === 'rejected')
      const readPosts = pages.filter((_, i) => got[i].status === 'fulfilled')
      const perPost = got.filter(r => r.status === 'fulfilled').map(r => r.value)
      if (!readPosts.length) throw got.find(r => r.status === 'rejected').reason
      if (failed.length) onFailure?.(failed)
      if (failed.length) setInstead(`Couldn’t read ${postsLabel(failed)}. Retry in Library.`)
      const current = new Set(pages.map(p => p.url))
      const urls = new Set(tracks.map(t => t.reading?.url).filter(url => url && !current.has(url)))
      const refs = referencePosts(sessions.filter(s => !s.private), urls, perPost.flat())
      const inputs = [...readPosts, ...refs.map(r => r.post)]
      const claims = pooledClaims([...perPost, ...refs.map(r => r.claims)])
      advance(1)
      const merged = normalizeMerge(await ask(system(), mergePrompt(inputs, claims, knownFrom(tracks), sessions), { private: true, long: true }), claims, inputs.length)
      if (cancelled.current) throw cancelErr()
      if (!merged.ideas.length) throw new Error('Couldn’t merge these posts into clear ideas. Try again.')
      merged.posts = attachReferences(merged, readPosts, refs)
      setDraft(merged)
      if (!teachable(merged.ideas).length) return finish(merged, 'cards', {})
      begin(first, merged, true)
    } catch (e) {
      if (!e.stopped && !cancelled.current) onFailure?.(pages)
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
    const next = manyItem({ posts: merged.posts, tracks, theme: merged.theme, ideas: merged.ideas, threads: merged.threads, aside: merged.aside, tensions: merged.tensions, mode, work })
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
    const sources = d.posts ?? posts
    // When Stepwise chose the way, this is the last step of the run that read
    // the posts; when the learner picked it, it is a run of its own.
    const plan = auto && runRef.current ? runRef.current.plan.map((x, i) => (i === 2 ? { stage: mode, units: 1 } : x)) : [{ stage: mode, units: 1 }]
    if (auto && runRef.current) advance(plan.length - 1, { plan })
    else setStep({ plan, at: 0, startedAt: Date.now(), done: 0 })
    try {
      let work = {}
      if (mode === 'comic') {
        work = { ...normalizeComic(await ask(system(), comicPrompt(sources, ideas, d.tensions), { variant: 0, long: true }), sources, ideas, d.tensions), picks: [] }
        if (!work.strips.length) throw new Error('Couldn’t draw comics from these posts.')
      } else if (mode === 'watch') {
        work = { ...normalizeWatch(await ask(system(), watchPrompt(sources, ideas, d.threads, d.assumes), { variant: 0, long: true }), ideas), seen: 0 }
        if (!work.scenes.length) throw new Error('Couldn’t make a video from these posts.')
      }
      if (mine !== gen.current || cancelled.current) return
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
      if (cancelled.current) return
      if (!examples.length) throw new Error('Couldn’t write a worked example from these posts.')
      const track = practiceTrack({ examples, ideas, title: cur.title, source: cur.source, key: cur.id.slice(0, 8) })
      advance(1)
      setAfter({ practice: track.id })
      onPractice(track)
    } catch (e) {
      fail(e)
    }
  }
  const afterWay = () => (onPractice && !saved ? practice() : setPhase('done'))

  const busy = phase === 'prep' || phase === 'gen'
  // While the posts are being read or a way is being written, Cancel stops that
  // work for real (the model calls are aborted) and closes; nothing half-made is saved.
  const working = (busy || phase === 'worked') && !error
  const cancel = () => { cancelled.current = true; gen.current += 1; abort.current.abort(); stopVoice(); onClose() }
  const close = () => { stopVoice(); onClose() }
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !working) close() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [working]) // eslint-disable-line react-hooks/exhaustive-deps
    return (
    <div className="reps ingest many" role="dialog" aria-label={`Distilling ${postsLabel(posts)}`}>
      <header className="reps-head">
        {working
          ? <button className="btn ghost sm many-cancel" onClick={cancel}>Cancel</button>
          : <button className="icon-btn x-btn" onClick={close} aria-label="Close" title="Close"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>}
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
        {phase === 'focus' && <Cards ideas={[byId.get(focus)]} threads={many.threads} posts={posts} onIntroduce={introduce} onDone={close} />}
        {phase === 'run' && many.mode === 'comic' && <Comic many={many} posts={posts} byId={byId} setWork={setWork} onIntroduce={introduce} onDone={afterWay} />}
        {phase === 'run' && many.mode === 'watch' && <Watch many={many} posts={posts} byId={byId} setWork={setWork} onIntroduce={introduce} onDone={afterWay} title={themeOf(item?.title)} />}
        {(phase === 'resume' || (phase === 'run' && many.mode === 'cards')) && <Cards onIntroduce={introduce} ideas={byThread(deck, many.threads).flatMap((g) => g.ideas)} threads={many.threads} tensions={many.tensions} posts={posts} onDone={afterWay} />}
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
        {(phase === 'done' || phase === 'review') && <Summary many={many} posts={posts} stats={modeStats(manySessions(tracks.some((t) => t.id === item.id) ? tracks : [item, ...tracks]))} onPractice={onPractice && taught.length ? practice : null} onClose={close} />}
        {phase === 'check' && <Check focus={focus} item={item} posts={posts} byId={byId} onSave={save} onDone={focus ? close : () => setPhase('review')} />}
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
  watch: () => 'Write the video: a diagram for each group of ideas',
  comic: () => 'Draw a comic strip for each idea',
  cards: () => 'Write each new idea in a sentence',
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
export function Comic({ many, posts, byId, setWork, onIntroduce, onDone }) {
  const { strips, cast, missing = [], picks = [] } = many.work
  const total = strips.length + missing.length
  const [k, setK] = useState(Math.min(picks.length, total - 1))
  function next() {
    const id = missing[k - strips.length]
    if (byId.has(id)) onIntroduce?.([id])
    if (k + 1 < total) setK(k + 1)
    else onDone()
  }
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
    if (byId.has(s.idea)) onIntroduce?.([s.idea])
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
// A session's theme, from its title ("3 posts: agent memory" → "Agent memory"), for the video's opening.
const themeOf = (title = '') => { const t = title.replace(/^\d+ posts?: /, '').trim(); return /^\d+ posts?$/.test(t) ? '' : t && t[0].toUpperCase() + t.slice(1) }
const readTime = (text = '') => Math.max(3200, (text.split(/\s+/).length / 3) * 1000 + 900)
const Icon = ({ d }) => <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>

// The illustrated video. It opens on what the posts answer between them, then
// each group of ideas gets a diagram that
// draws itself a step at a time while the step is read aloud by the voice that
// runs in the browser, and it closes on the one thing to keep. Once started it
// plays on its own, each step lasting as long as its narration, since pictures
// narrated at a set pace teach more than ones the learner clicks through
// (Berney & Bétrancourt 2016). With the voice on, the words stay hidden unless
// asked for: narration beside the same printed words teaches less than
// narration alone. Pause, back and next stay in reach.
// A scene at a time: its title, its Markdown diagram building step by step, and
// the narration under it. One Play control.
export function Watch({ many, posts, byId, setWork, onIntroduce, onDone, title: named = '' }) {
  const { scenes, missing = [], seen = 0, open = '', close = '' } = many.work
  const parts = [
    ...(open ? [{ kind: 'open', steps: [{ says: open }] }] : []),
    ...scenes.map((sc) => ({ kind: 'scene', sc, steps: sc.steps })),
    ...missing.map((id) => ({ kind: 'idea', idea: byId.get(id), steps: [{ says: byId.get(id)?.claim ?? '' }] })).filter((p) => p.idea),
    ...(close ? [{ kind: 'close', steps: [{ says: close }] }] : []),
  ]
  const total = parts.length
  const [k, setK] = useState(Math.min(seen, total - 1))
  const [step, setStep] = useState(0)
  const [voice, setVoice] = useState(() => typeof localStorage === 'undefined' || localStorage.getItem(VOICE_KEY) !== 'off')
  const [words, setWords] = useState(false)
  const [playing, setPlaying] = useState(false)
  const model = useVoice()
  const doc = useRef(null)
  const part = parts[k]
  const sc = part.sc
  const says = part.steps[step]?.says
  const steps = parts.reduce((n, x) => n + x.steps.length, 0)
  const done = parts.slice(0, k).reduce((n, x) => n + x.steps.length, 0) + step + 1
  const last = step + 1 >= part.steps.length
  useEffect(() => { localStorage.setItem(VOICE_KEY, voice ? 'on' : 'off'); if (voice) warmVoice(); else stopVoice() }, [voice])
  useEffect(() => () => stopVoice(), [])
  // On a phone the controls stay pinned at the bottom: keep the line being said above them.
  // The diagram draws a moment later and can push the line down, so look again as it grows.
  useEffect(() => {
    const el = doc.current
    if (!el) return
    const show = () => el.querySelector('p:last-of-type')?.scrollIntoView?.({ block: 'nearest' })
    show()
    if (typeof ResizeObserver !== 'function') return
    const watch = new ResizeObserver(show)
    watch.observe(el)
    const stop = setTimeout(() => watch.disconnect(), 2000)
    return () => { watch.disconnect(); clearTimeout(stop) }
  }, [k, step])

  function go(nk) {
    onIntroduce?.(covered.map(x => x.id))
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
  // Each scene's visual is its own Markdown: the diagram, and a table or formula when the scene has one. No generated photos.
  const title = part.kind === 'open' ? named || postsLabel(posts)[0].toUpperCase() + postsLabel(posts).slice(1) : part.kind === 'close' ? 'The one thing to keep' : sc ? sc.title : 'One more idea'
  return (
    <div className="reps-stage"><div className="reps-card watch">
      <div className="watch-bar" role="progressbar" aria-label="How far through" aria-valuemin={0} aria-valuemax={steps} aria-valuenow={done}><i style={{ width: `${(100 * done) / steps}%` }} /></div>
      <div className="watch-doc" ref={doc}><Md>{sceneMarkdown({ title, scene: sc, step, canvas: sc?.canvas, says: part.kind === 'idea' ? says : showWords ? says : '' })}</Md></div>
      <p className="sr-only" aria-live="polite">{says}</p>
      {voice && model.blocked && <p className="why" role="status"><button className="linkish" onClick={() => unlockAudio()}>Play the voice</button></p>}
      {voice && model.status === 'error' && <p className="bad" role="alert">{model.error} <button className="linkish" onClick={() => retryVoice()}>Try again</button></p>}
      <div className="watch-controls">
        <button className="watch-btn" onClick={back} disabled={k === 0 && step === 0} aria-label="Back"><Icon d="M15 18l-6-6 6-6" /></button>
        <button className="watch-btn watch-main" onClick={toggle} aria-label={playing ? 'Pause' : 'Play'}>{playing ? <Icon d="M9 5v14M15 5v14" /> : <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor" /></svg>}</button>
        <button className="watch-btn" onClick={next} aria-label={last && k + 1 >= total ? 'Finish' : 'Next'}><Icon d="M9 18l6-6-6-6" /></button>
        <span className="watch-toggles">
          <label className="watch-toggle">Voice<input type="checkbox" role="switch" className="switch" checked={voice} onChange={(e) => setVoice(e.target.checked)} /></label>
          {voice && model.status === 'ready' && <label className="watch-toggle">Words<input type="checkbox" role="switch" className="switch" checked={words} onChange={(e) => setWords(e.target.checked)} /></label>}
        </span>
      </div>
      {last && covered.length > 0 && <details className="comic-src"><summary>Where this comes from</summary>{covered.map((x) => <Quote key={x.id} idea={x} posts={posts} />)}</details>}
    </div></div>
  )
}

export function Cards({ ideas: only, threads = [], tensions = [], posts, onIntroduce, onDone }) {
  const [k, setK] = useState(0)
  const ideas = [...only, ...tensions.map((t, i) => ({ id: `t${i}`, claim: t.on, sources: t.sources, tension: true }))]
  const x = ideas[k]
  function advance() {
    if (!x.tension) onIntroduce?.([x.id])
    if (k + 1 < ideas.length) setK(k + 1)
    else onDone()
  }
  const thread = x.tension ? { name: 'Where they disagree' } : threads[x.thread]
  return (
    <div className="reps-stage"><div className="reps-card">
      <p className="reps-kind"><span>Idea {k + 1} of {ideas.length}</span>{thread && <span><Md inline>{thread.name}</Md></span>}<span>{x.tension ? 'Two sides' : x.status === 'contradicts' ? 'Goes against what you knew' : 'New to you'}</span></p>
      {thread?.link && (k === 0 || ideas[k - 1].thread !== x.thread) && <p className="why">{namePosts(thread.link, posts)}</p>}
      <p className="ingest-ask"><Md inline>{x.tension ? namePosts(x.claim, posts) : x.claim}</Md></p>
      <Quote idea={x} posts={posts} />
      <div className="row"><button className="btn" autoFocus onClick={advance}>{k + 1 < ideas.length ? 'Next idea' : 'Finish'}</button></div>
    </div></div>
  )
}

function Ideas({ many, taught, posts }) {
  return byThread(taught, many.threads).map((g, i) => (
    <section key={i} className="many-thread">
      {g.name && <h3><Md inline>{g.name}</Md></h3>}
      {g.link && <p className="why">{namePosts(g.link, posts)}</p>}
      <ul className="ingest-notes">{g.ideas.map((x) => <li key={x.id}><Md inline>{x.claim}</Md> {x.connection} <span className="many-src">{sourcesOf(x, posts).join(', ')}</span></li>)}</ul>
    </section>
  ))
}

function Summary({ many, posts, stats, onPractice, onClose }) {
  const known = many.ideas.filter((x) => x.status === 'known')
  const taught = teachable(many.ideas)
  const pending = pendingIdeas(many).length
  const next = many.checks.map(nextCheckAt).filter(Boolean).sort((a, b) => a - b)[0]
  const days = next ? Math.max(1, Math.round((next - Date.now()) / 86400000)) : 0
  return (
    <div className="reps-stage"><div className="reps-card reps-end">
      <h2 className="reps-score">{taught.length} new idea{taught.length === 1 ? '' : 's'}</h2>
      {known.length > 0 && <p className="why">Skipped {known.length} you already knew.</p>}
      {many.mode === 'watch' && many.work?.scenes?.length > 0 && (
        <div className="many-scenes">{many.work.scenes.map((sc, i) => (
          <div key={i} className="watch-doc"><Md>{sceneMarkdown({ title: sc.title, scene: sc, step: sc.steps.length - 1, canvas: sc.canvas })}</Md></div>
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
      {pending ? <p className="why">{pending} still to learn. Reopen from Library to continue.</p> : next ? <p className="why">Your recall check on these is due in {days} day{days === 1 ? '' : 's'}. Open this from Library then.</p> : taught.length ? <p className="why">Recall checks complete.</p> : null}
      <ModeStats stats={stats} />
      <div className="row">
        {onPractice && <button className="btn" onClick={onPractice}>{many.after?.practice ? 'Open the practice' : 'Practice with worked examples'}</button>}
        <button className="btn ghost" onClick={onClose}>Done</button>
      </div>
    </div></div>
  )
}

function Check({ item, posts, byId, focus, onSave, onDone }) {
  const many = item.reading.many
  const due = useRef(orderChecks(many, dueChecks(many).filter(c => !focus || c.idea === focus))).current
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
      <p className="reps-kind"><span>Recall check {k + 1} of {due.length}</span><span>{c.results.length >= 2 ? 'Retry' : c.results.length ? 'One week on' : 'One day on'}</span></p>
      {q.setup && <p className="q-setup">{q.setup}</p>}
      <div className="reps-prompt"><Md>{q.ask}</Md></div>
      <Options q={q} picked={picked} onPick={pick} />
      {picked !== undefined && (
        <div className="reps-why">
          {picked !== q.answer && <><p><Md inline>{idea.claim}</Md></p><Quote idea={idea} posts={posts} /></>}
          <button className="btn" autoFocus onClick={() => { setPicked(undefined); if (k + 1 < due.length) setK(k + 1); else onDone() }}>{k + 1 < due.length ? 'Next' : focus ? 'Return to World' : 'See results'}</button>
        </div>
      )}
    </div></div>
  )
}
