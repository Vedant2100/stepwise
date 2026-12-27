import { useEffect, useRef, useState } from 'react'
import { ask } from '../lib/llm.js'
import { system } from '../lib/prompts.js'
import { mapLimit, postClaims } from '../lib/distill.js'
import {
  MODES, MODE_KEYS, betScore, byThread, namePosts, postsLabel, sourcesOf, betsPrompt, dueChecks, gradeAttemptPrompt, gradeGuessPrompt, guessPrompt, knownFrom, manyItem, manySessions, mergePrompt,
  modeStats, normalizeBets, normalizeGrade, normalizeGuessGrade, normalizeGuesses, normalizeMerge, normalizeProblems, pct, pooledClaims, problemsPrompt,
  familiarity, normalizeWorked, orderChecks, recordCheck, suggestMode, teachable, workedPrompt, comicPrompt, normalizeComic, watchPrompt, normalizeWatch,
} from '../lib/many.js'
import Md from './Md.jsx'
import ComicFigure from './ComicFigure.jsx'
import Diagram from './Diagram.jsx'
import { speakAloud, stopVoice, unlockAudio, useVoice, warmVoice, retryVoice } from '../lib/voice.js'

const BETS = [['true', true, true, 'True, sure'], ['true?', true, false, 'True, I think'], ['false?', false, false, 'False, I think'], ['false', false, true, 'False, sure']]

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
  const rows = MODE_KEYS.filter((m) => stats[m].sessions)
  if (!rows.length) return null
  return (
    <table className="many-stats">
      <thead><tr><th>Way</th><th>Sessions</th><th>Recalled after a day</th><th>After a week</th></tr></thead>
      <tbody>{rows.map((m) => (
        <tr key={m}><td>{MODES[m].name}</td><td>{stats[m].sessions}</td><td>{pct(stats[m].day) ?? '–'}{pct(stats[m].day) !== null && '%'}</td><td>{pct(stats[m].week) ?? '–'}{pct(stats[m].week) !== null && '%'}</td></tr>
      ))}</tbody>
    </table>
  )
}

// Takes in many posts at once, or runs a saved session's recall check.
// `pages` are freshly read posts; `saved` is a saved session. Fresh posts are
// read and merged straight away; then a background check on the terms they
// assume, then the learner picks a way, suggested by how familiar the topic is.
export default function MultiIngest({ pages, saved, tracks, onSave, onUpdate, onOneByOne, onClose }) {
  const sessions = manySessions(tracks)
  const [phase, setPhase] = useState(saved ? (dueChecks(saved.reading.many).length ? 'check' : 'review') : 'prep')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [item, setItem] = useState(saved ?? null)
  const [draft, setDraft] = useState(null)
  const [knew, setKnew] = useState([])
  const [chosen, setChosen] = useState(null)
  const many = item?.reading.many
  const posts = many?.posts ?? pages?.map((p) => ({ title: p.title, url: p.url })) ?? []
  const taught = many ? teachable(many.ideas) : []
  const byId = new Map((many?.ideas ?? []).map((x) => [x.id, x]))
  const started = useRef(false)

  function save(next) {
    setItem(next)
    onUpdate?.(next)
  }
  const setWork = (work) => save({ ...item, reading: { ...item.reading, many: { ...many, work: { ...many.work, ...work } } } })
  const fail = (e) => { if (!e.stopped) setError(e.message === 'The model did not return JSON.' ? 'The reply came back incomplete. Try again.' : e.message) }

  async function read() {
    setPhase('prep')
    setError('')
    try {
      let done = 0
      setNote(`Reading ${postsLabel(pages)} in full (0 of ${pages.length})`)
      const got = await mapLimit(pages, 2, (p) => postClaims(p, ask, { system: system() }).then((c) => { done += 1; setNote(`Reading ${postsLabel(pages)} in full (${done} of ${pages.length})`); return c }))
      const stopped = got.find((r) => r.status === 'rejected' && r.reason?.stopped)
      if (stopped) throw stopped.reason
      const perPost = got.map((r) => (r.status === 'fulfilled' ? r.value : []))
      if (!perPost.some((c) => c.length)) throw got.find((r) => r.status === 'rejected')?.reason ?? new Error('Couldn’t find clear ideas in these posts.')
      const claims = pooledClaims(perPost)
      setNote('Merging what the posts say and checking it against what you know')
      const merged = normalizeMerge(await ask(system(), mergePrompt(posts, claims, knownFrom(tracks)), { variant: 0, long: true }), claims, posts.length)
      if (!merged.ideas.length) throw new Error('Couldn’t merge these posts into clear ideas. Try again.')
      setDraft(merged)
      if (!teachable(merged.ideas).length) return finish(merged, 'cards', {}, [])
      begin('watch', merged)
    } catch (e) {
      fail(e)
    }
  }
  useEffect(() => {
    if (pages && !saved && !started.current) { started.current = true; read() }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  function finish(merged, mode, work, answers) {
    const next = manyItem({ posts: pages, theme: merged.theme, ideas: merged.ideas, threads: merged.threads, aside: merged.aside, tensions: merged.tensions, mode, work, background: merged.assumes.length ? { terms: merged.assumes.map((a) => a.term), knew: answers } : null })
    setItem(next)
    onSave?.(next)
    setPhase(teachable(merged.ideas).length ? 'run' : 'done')
  }

  // Each start gets a number, so a diagram that comes back after the learner
  // chose another way is dropped.
  const gen = useRef(0)
  const otherWays = (d = draft) => { gen.current += 1; setError(''); setPhase(d?.assumes.length ? 'background' : 'pick') }

  async function begin(mode, d = draft) {
    const mine = ++gen.current
    setChosen(mode)
    setPhase('gen')
    setError('')
    const ideas = teachable(d.ideas)
    try {
      let work = {}
      if (mode === 'problem') {
        setNote('Writing problems these posts solve')
        work = { problems: normalizeProblems(await ask(system(), problemsPrompt(posts, ideas), { variant: 0, long: true }), ideas), attempts: [], grades: [] }
        if (!work.problems.length) throw new Error('Couldn’t write problems from these posts. Try another way.')
      } else if (mode === 'bets') {
        setNote('Writing your bets')
        work = { bets: normalizeBets(await ask(system(), betsPrompt(ideas), { variant: 0, long: true }), ideas), picks: [] }
        if (!work.bets.length) throw new Error('Couldn’t write bets from these posts. Try another way.')
      } else if (mode === 'guess') {
        setNote('Finding the question each post answers')
        work = { guesses: normalizeGuesses(await ask(system(), guessPrompt(posts, ideas), { variant: 0, long: true }), posts, ideas), attempts: [], grades: [] }
        if (!work.guesses.length) throw new Error('Couldn’t set up guesses from these posts. Try another way.')
      } else if (mode === 'worked') {
        setNote('Working through examples from the posts')
        work = { examples: normalizeWorked(await ask(system(), workedPrompt(posts, ideas), { variant: 0, long: true }), ideas), picks: [] }
        if (!work.examples.length) throw new Error('Couldn’t write worked examples from these posts. Try another way.')
      } else if (mode === 'comic') {
        setNote('Drawing a comic strip for each idea')
        work = { ...normalizeComic(await ask(system(), comicPrompt(posts, ideas, d.tensions), { variant: 0, long: true }), posts, ideas, d.tensions), picks: [] }
        if (!work.strips.length) throw new Error('Couldn’t draw comics from these posts. Try another way.')
      } else if (mode === 'watch') {
        setNote('Drawing a diagram for each group of ideas')
        work = { ...normalizeWatch(await ask(system(), watchPrompt(posts, ideas, d.threads, d.assumes), { variant: 0, long: true }), ideas), seen: 0 }
        if (!work.scenes.length) throw new Error('Couldn’t draw diagrams from these posts. Try another way.')
      }
      if (mine !== gen.current) return
      finish(d, mode, work, knew)
    } catch (e) {
      if (mine === gen.current) fail(e)
    }
  }

  const busy = phase === 'prep' || phase === 'gen'
  return (
    <div className="reps ingest many" role="dialog" aria-label={`Take in ${postsLabel(posts)}`}>
      <header className="reps-head">
        <button className="btn ghost sm" onClick={onClose}>{['done', 'review', 'pick', 'background'].includes(phase) ? 'Close' : 'Stop'}</button>
        <span className="ingest-phase">{many ? MODES[many.mode].name : postsLabel(posts)}</span>
        {onOneByOne && !item && <button className="btn ghost sm" onClick={onOneByOne}>One post at a time</button>}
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
                <p className="many-note">{note}</p>
                {phase === 'gen' && chosen === 'watch' && <button className="btn ghost sm" onClick={() => otherWays()}>Choose another way</button>}
              </>
            )}
          </div></div>
        )}
        {phase === 'background' && <Background terms={draft.assumes} onDone={(answers) => { setKnew(answers); setPhase('pick') }} />}
        {phase === 'pick' && <Pick posts={posts} stats={modeStats(sessions)} known={familiarity(knew)} terms={draft?.assumes.length ?? 0} suggested={suggestMode(sessions, familiarity(knew))} onPick={begin} />}
        {phase === 'run' && many.mode === 'problem' && <Problems many={many} posts={posts} byId={byId} setWork={setWork} onDone={() => setPhase('done')} />}
        {phase === 'run' && many.mode === 'bets' && <Bets many={many} posts={posts} byId={byId} setWork={setWork} onDone={() => setPhase('done')} />}
        {phase === 'run' && many.mode === 'guess' && <Guesses many={many} posts={posts} byId={byId} setWork={setWork} onDone={() => setPhase('done')} />}
        {phase === 'run' && many.mode === 'worked' && <Worked many={many} posts={posts} byId={byId} setWork={setWork} onDone={() => setPhase('done')} />}
        {phase === 'run' && many.mode === 'comic' && <Comic many={many} posts={posts} byId={byId} setWork={setWork} onDone={() => setPhase('done')} />}
        {phase === 'run' && many.mode === 'watch' && <Watch many={many} posts={posts} byId={byId} setWork={setWork} onDone={() => setPhase('done')} />}
        {phase === 'run' && many.mode === 'cards' && <Cards ideas={byThread(taught, many.threads).flatMap((g) => g.ideas)} threads={many.threads} tensions={many.tensions} posts={posts} onDone={() => setPhase('done')} />}
        {(phase === 'done' || phase === 'review') && <Summary many={many} posts={posts} stats={modeStats(manySessions(tracks.some((t) => t.id === item.id) ? tracks : [item, ...tracks]))} onClose={onClose} />}
        {phase === 'check' && <Check item={item} posts={posts} byId={byId} onSave={save} onDone={() => setPhase('review')} />}
      </main></div>
    </div>
  )
}

// The terms the posts assume: a quick question on each, and a short primer on
// any the learner doesn't know, before anything else.
export function Background({ terms, onDone }) {
  const [k, setK] = useState(0)
  const [picked, setPicked] = useState(undefined)
  const [answers, setAnswers] = useState([])
  const t = terms[k]
  const q = { ...t.check, options: [...t.check.options, 'I don’t know this'] }
  const knewIt = picked === t.check.answer
  function pick(n) {
    if (picked !== undefined) return
    setPicked(n)
    setAnswers((a) => [...a, n === t.check.answer])
  }
  function next() {
    setPicked(undefined)
    if (k + 1 < terms.length) setK(k + 1)
    else onDone(answers)
  }
  return (
    <div className="reps-stage"><div className={`reps-card${picked !== undefined ? (knewIt ? ' right' : ' wrong') : ''}`}>
      <p className="reps-kind"><span>Before you start: {k + 1} of {terms.length}</span><span>Terms these posts assume</span></p>
      <p className="ingest-ask">{t.term}</p>
      {t.check.setup && <p className="q-setup">{t.check.setup}</p>}
      <div className="reps-prompt"><Md>{t.check.ask}</Md></div>
      <Options q={{ ...q, answer: t.check.answer }} picked={picked} onPick={pick} />
      {picked !== undefined && (
        <div className="reps-why">
          {knewIt ? <p>You know this one.</p> : <><p><b>{t.term}.</b> {t.primer}</p></>}
          <button className="btn" autoFocus onClick={next}>{k + 1 < terms.length ? 'Next term' : 'Choose how to take them in'}</button>
        </div>
      )}
    </div></div>
  )
}

export function Pick({ posts, stats, known, terms, suggested, onPick }) {
  const fit = !terms ? 'These posts don’t assume much background.' : known < 0.5 ? 'This topic looks new to you, so guided ways are suggested: people new to a topic learn more from guidance than from working it out.' : 'You know the background, so ways that make you work it out are suggested: they teach more once you have the basics.'
  return (
    <div className="reps-stage"><div className="reps-card many-pick">
      <p className="reps-kind">{postsLabel(posts)}, read in full</p>
      <h2>How do you want to take these in?</h2>
      <p className="why">{fit} A day and a week later, Stepwise checks what you kept, so you can see which way works for you.</p>
      <div className="reps-options">
        {MODE_KEYS.map((m) => (
          <button key={m} className={`reps-option many-mode${m === suggested ? ' suggested' : ''}`} onClick={() => onPick(m)}>
            <span><b>{MODES[m].name}</b>{m === suggested && <small className="many-tag">Suggested</small>}<br /><small>{MODES[m].line}</small></span>
          </button>
        ))}
      </div>
      <ModeStats stats={stats} />
      <ol className="many-posts">{posts.map((p, i) => <li key={i}>{p.title}</li>)}</ol>
    </div></div>
  )
}

export function Problems({ many, posts, byId, setWork, onDone }) {
  const { problems, attempts = [], grades = [] } = many.work
  const [k, setK] = useState(Math.min(grades.length, problems.length - 1))
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const p = problems[k]
  const grade = grades[k]
  async function check() {
    setBusy(true)
    let g
    try {
      g = normalizeGrade(await ask(system(), gradeAttemptPrompt(p, text), { model: 'haiku' }), p)
    } catch (e) {
      if (e.stopped) return setBusy(false)
      g = p.points.map((x) => ({ idea: x.idea, hit: false, note: 'Couldn’t grade this one; compare your answer with the point.' }))
    }
    const a = [...attempts]; a[k] = text
    const gs = [...grades]; gs[k] = g
    setWork({ attempts: a, grades: gs })
    setBusy(false)
  }
  return (
    <div className="reps-stage"><div className={`reps-card${grade ? ' right' : ''}`}>
      <p className="reps-kind"><span>Problem {k + 1} of {problems.length}</span><span>Try it before you see anything</span></p>
      <p className="q-setup">{p.setup}</p>
      <p className="ingest-ask">{p.ask}</p>
      {!grade ? (
        <>
          <textarea className="many-attempt" value={text} onChange={(e) => setText(e.target.value)} placeholder="Your answer, in a few lines. A rough guess counts." aria-label="Your answer" rows={5} autoFocus />
          <div className="row"><button className="btn" disabled={!text.trim() || busy} onClick={check}>{busy ? 'Checking' : 'Check my answer'}</button></div>
        </>
      ) : (
        <>
          <p className="many-score">You had {grade.filter((g) => g.hit).length} of {grade.length} points the posts make.</p>
          <ol className="many-points">{p.points.map((pt, i) => (
            <li key={i} className={grade[i].hit ? 'hit' : 'miss'}>
              <p><b>{grade[i].hit ? 'You had it.' : 'Missed.'}</b> {pt.point}</p>
              {grade[i].note && <p className="why">{grade[i].note}</p>}
              {!grade[i].hit && byId.get(pt.idea) && <Quote idea={byId.get(pt.idea)} posts={posts} />}
            </li>
          ))}</ol>
          <div className="row"><button className="btn" autoFocus onClick={() => (k + 1 < problems.length ? (setK(k + 1), setText('')) : onDone())}>{k + 1 < problems.length ? 'Next problem' : 'Finish'}</button></div>
        </>
      )}
    </div></div>
  )
}

export function Bets({ many, posts, byId, setWork, onDone }) {
  const { bets, picks = [] } = many.work
  const [k, setK] = useState(Math.min(picks.length, bets.length - 1))
  const b = bets[k]
  const pick = picks[k]
  const total = picks.reduce((n, x, i) => n + (x ? betScore(bets[i], x.saidTrue, x.sure) : 0), 0)
  function bet(saidTrue, sure) {
    if (pick) return
    const next = [...picks]; next[k] = { saidTrue, sure }
    setWork({ picks: next })
  }
  useEffect(() => {
    const onKey = (e) => {
      if (e.target.closest?.('input, textarea')) return
      const n = /^[1-4]$/.test(e.key) ? +e.key - 1 : -1
      if (!pick && n >= 0) bet(BETS[n][1], BETS[n][2])
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  const right = pick && pick.saidTrue === b.true
  return (
    <div className="reps-stage"><div className={`reps-card${pick ? (right ? ' right' : ' wrong') : ''}`}>
      <p className="reps-kind"><span>Bet {k + 1} of {bets.length}</span><span>Score {total}</span></p>
      <p className="ingest-ask">{b.statement}</p>
      <div className="reps-options many-bets">
        {BETS.map(([key, t, sure, label], n) => (
          <button key={key} className={`reps-option${pick && t === b.true && sure === pick.sure && t === pick.saidTrue ? ' is-answer' : ''}${pick && t === pick.saidTrue && sure === pick.sure && t !== b.true ? ' is-wrong' : ''}`} disabled={Boolean(pick)} onClick={() => bet(t, sure)}>
            <span className="key">{n + 1}</span><span>{label}</span>
          </button>
        ))}
      </div>
      {pick && (
        <div className="reps-why">
          <p><b>{b.true ? 'True.' : 'False.'}</b> {b.why} {right ? `+${betScore(b, pick.saidTrue, pick.sure)}` : `${betScore(b, pick.saidTrue, pick.sure)}`}</p>
          {!right && pick.sure && <p className="why">You were sure, so this one comes back first in your recall check.</p>}
          {byId.get(b.idea) && <Quote idea={byId.get(b.idea)} posts={posts} />}
          <button className="btn" autoFocus onClick={() => (k + 1 < bets.length ? setK(k + 1) : onDone())}>{k + 1 < bets.length ? 'Next bet' : 'Finish'}</button>
        </div>
      )}
    </div></div>
  )
}

export function Guesses({ many, posts, byId, setWork, onDone }) {
  const { guesses, attempts = [], grades = [] } = many.work
  const [k, setK] = useState(Math.min(grades.length, guesses.length - 1))
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const g = guesses[k]
  const grade = grades[k]
  async function check(e) {
    e.preventDefault()
    if (!text.trim() || busy) return
    setBusy(true)
    let out
    try {
      out = normalizeGuessGrade(await ask(system(), gradeGuessPrompt(g, text), { model: 'haiku' }))
    } catch (err) {
      if (err.stopped) return setBusy(false)
      out = { score: 0, gap: '' }
    }
    const a = [...attempts]; a[k] = text
    const gs = [...grades]; gs[k] = out
    setWork({ attempts: a, grades: gs })
    setBusy(false)
  }
  return (
    <div className="reps-stage"><div className={`reps-card${grade ? (grade.score ? ' right' : ' wrong') : ''}`}>
      <p className="reps-kind"><span>Post {k + 1} of {guesses.length}</span><span>{posts[g.post]?.title}</span></p>
      {g.setup && <p className="q-setup">{g.setup}</p>}
      <p className="ingest-ask">{g.ask}</p>
      {!grade ? (
        <form className="row" onSubmit={check}>
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Your guess, in a line" aria-label="Your guess" style={{ flex: 1 }} autoFocus />
          <button className="btn" disabled={!text.trim() || busy}>{busy ? 'Checking' : 'Guess'}</button>
        </form>
      ) : (
        <div className="reps-why">
          <p><b>{['Not this time.', 'Partly.', 'You got it.'][grade.score]}</b> {g.answer}</p>
          {grade.gap && <p className="why">{grade.gap}</p>}
          {g.ideas.map((id) => byId.get(id)).filter(Boolean).slice(0, 2).map((x) => <Quote key={x.id} idea={x} posts={posts} />)}
          <button className="btn" autoFocus onClick={() => (k + 1 < guesses.length ? (setK(k + 1), setText('')) : onDone())}>{k + 1 < guesses.length ? 'Next post' : 'Finish'}</button>
        </div>
      )}
    </div></div>
  )
}

// A solved problem, one step at a time; in the later example the learner
// picks the next steps themselves (faded worked examples).
export function Worked({ many, posts, byId, setWork, onDone }) {
  const { examples, picks = [] } = many.work
  const [k, setK] = useState(0)
  const [shown, setShown] = useState(1)
  const ex = examples[k]
  const base = examples.slice(0, k).reduce((n, e) => n + e.steps.length, 0)
  const step = ex.steps[shown - 1]
  const pickAt = (i) => picks[base + i]
  const waiting = step?.options && pickAt(shown - 1) === undefined
  function pick(n) {
    const next = [...picks]; next[base + shown - 1] = n
    setWork({ picks: next })
  }
  const last = shown >= ex.steps.length
  return (
    <div className="reps-stage"><div className="reps-card">
      <p className="reps-kind"><span>Example {k + 1} of {examples.length}</span><span>{k === 0 ? 'Watch it worked out' : 'Now you finish it'}</span></p>
      <p className="q-setup">{ex.setup}</p>
      <p className="ingest-ask">{ex.ask}</p>
      <ol className="many-steps">
        {ex.steps.slice(0, shown).map((st, i) => (
          <li key={i}>
            {st.options && pickAt(i) === undefined
              ? <><p className="why">What’s the next step?</p><Options q={{ options: st.options, answer: st.answer }} picked={undefined} onPick={pick} /></>
              : st.options
                ? <><Options q={{ options: st.options, answer: st.answer }} picked={pickAt(i)} onPick={() => {}} />{pickAt(i) !== st.answer && <p className="why">{st.text}</p>}</>
                : <p>{st.text}</p>}
            {!(st.options && pickAt(i) === undefined) && st.idea && byId.get(st.idea) && i === shown - 1 && <Quote idea={byId.get(st.idea)} posts={posts} />}
          </li>
        ))}
      </ol>
      {!waiting && (last
        ? <div className="reps-why"><p><b>Result.</b> {ex.result}</p><button className="btn" autoFocus onClick={() => (k + 1 < examples.length ? (setK(k + 1), setShown(1)) : onDone())}>{k + 1 < examples.length ? 'Next example' : 'Finish'}</button></div>
        : <div className="row"><button className="btn" autoFocus onClick={() => setShown(shown + 1)}>Next step</button></div>)}
    </div></div>
  )
}

function Panel({ p, cast, i }) {
  return (
    <div className={`comic-panel${i % 2 ? ' flip' : ''}`}>
      <ComicFigure who={p.who} name={p.who === 'you' ? 'You' : cast[p.who]} face={p.face} prop={p.prop} />
      <p className="comic-bubble">{p.says}</p>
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
        <p className="ingest-ask">{x.claim}</p>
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
      <p className="reps-kind"><span>{k + 1} of {total}{thread ? ` · ${thread}` : ''}</span></p>
      <h2 className="comic-title">{s.title}</h2>
      <div className="comic-strip">{s.panels.map((p, i) => <Panel key={i} p={p} cast={cast} i={i} />)}</div>
      {picked === undefined ? (
        <div className="comic-guess">
          <p className="ingest-ask">{s.guess.ask}</p>
          <Options q={s.guess} picked={picked} onPick={pick} />
        </div>
      ) : (
        <>
          <div className="comic-strip"><Panel p={s.last} cast={cast} i={s.panels.length} /></div>
          <p className="many-score">{picked === s.guess.answer ? 'You called it.' : `Not quite: ${s.guess.options[s.guess.answer]}.`}</p>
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

// Each group of ideas as a diagram that draws itself, a step at a time, while
// the step is read aloud by the voice that runs in the browser. Once started
// it plays on its own, each step lasting as long as its narration, since
// pictures narrated at a set pace teach more than ones the learner clicks
// through (Berney & Bétrancourt 2016). With the voice on, the words stay
// hidden unless asked for: narration beside the same printed words teaches
// less than narration alone. Pause, back and next stay in reach.
export function Watch({ many, posts, byId, setWork, onDone }) {
  const { scenes, missing = [], seen = 0 } = many.work
  const total = scenes.length + missing.length
  const [k, setK] = useState(Math.min(seen, total - 1))
  const [step, setStep] = useState(0)
  const [voice, setVoice] = useState(() => localStorage.getItem(VOICE_KEY) !== 'off')
  const [words, setWords] = useState(false)
  const [playing, setPlaying] = useState(false)
  const model = useVoice()
  const sc = scenes[k]
  const says = sc ? sc.steps[step]?.says : byId.get(missing[k - scenes.length])?.claim
  const steps = scenes.reduce((n, x) => n + x.steps.length, 0) + missing.length
  const done = scenes.slice(0, k).reduce((n, x) => n + x.steps.length, 0) + (sc ? step : sc === undefined ? k - scenes.length : 0) + 1
  const last = !sc || step + 1 >= sc.steps.length
  useEffect(() => { localStorage.setItem(VOICE_KEY, voice ? 'on' : 'off'); if (voice) warmVoice(); else stopVoice() }, [voice])
  useEffect(() => () => stopVoice(), [])
  function go(nk) {
    if (nk >= total) { stopVoice(); setPlaying(false); return onDone() }
    setWork({ seen: Math.max(seen, nk) })
    setK(nk)
    setStep(0)
  }
  const next = () => (last ? go(k + 1) : setStep(step + 1))
  const back = () => (step > 0 ? setStep(step - 1) : k > 0 ? (setK(k - 1), setStep(Math.max(0, (scenes[k - 1]?.steps.length ?? 1) - 1))) : null)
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
  const covered = sc ? [...new Set([...sc.ideas, ...sc.steps.map((x) => x.idea)].filter(Boolean))].map((id) => byId.get(id)).filter(Boolean) : [byId.get(missing[k - scenes.length])].filter(Boolean)
  const thread = many.threads[covered[0]?.thread]?.name
  return (
    <div className="reps-stage"><div className="reps-card watch">
      <div className="watch-bar" role="progressbar" aria-label="How far through" aria-valuemin={0} aria-valuemax={steps} aria-valuenow={done}><i style={{ width: `${(100 * done) / steps}%` }} /></div>
      <p className="reps-kind"><span>{k + 1} of {total}{thread ? ` · ${thread}` : ''}</span>{sc && <span>Step {step + 1} of {sc.steps.length}</span>}</p>
      <h2 className="comic-title">{sc ? sc.title : 'One more idea'}</h2>
      <div className="watch-stage">
        {sc ? <Diagram key={k} scene={sc} step={step} /> : <p className="ingest-ask">{says}</p>}
        {!playing && (
          <button className="watch-play" onClick={toggle} aria-label={done > 1 ? 'Play' : 'Play from the start'}>
            <svg viewBox="0 0 24 24" width="34" height="34" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor" /></svg>
          </button>
        )}
      </div>
      {sc && (showWords ? <p className="watch-says" aria-live="polite">{says}</p> : <p className="sr-only" aria-live="polite">{says}</p>)}
      {voice && model.status === 'loading' && <p className="why" role="status">Loading the voice{model.total ? ` (${Math.round((100 * model.loaded) / model.total)}%)` : ''}. The words show until it’s ready.</p>}
      {voice && model.blocked && <p className="why" role="status"><button className="linkish" onClick={() => unlockAudio()}>Play the voice</button></p>}
      {voice && model.status === 'error' && <p className="bad" role="alert">The voice didn’t load: {model.error} <button className="linkish" onClick={() => retryVoice()}>Try again</button></p>}
      <div className="watch-controls">
        <button className="watch-btn" onClick={back} disabled={k === 0 && step === 0} aria-label="Back"><Icon d="M15 18l-6-6 6-6" /></button>
        <button className="watch-btn main" onClick={toggle} aria-label={playing ? 'Pause' : 'Play'}>{playing ? <Icon d="M9 5v14M15 5v14" /> : <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor" /></svg>}</button>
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
      <p className="reps-kind"><span>Idea {k + 1} of {ideas.length}{thread ? ` · ${thread.name}` : ''}</span><span>{x.tension ? 'Two sides' : x.status === 'contradicts' ? 'Goes against what you knew' : 'New to you'}</span></p>
      {thread?.link && (k === 0 || ideas[k - 1].thread !== x.thread) && <p className="why">{namePosts(thread.link, posts)}</p>}
      <p className="ingest-ask">{x.tension ? namePosts(x.claim, posts) : x.claim}</p>
      <Quote idea={x} posts={posts} />
      <div className="row"><button className="btn" autoFocus onClick={() => (k + 1 < ideas.length ? setK(k + 1) : onDone())}>{k + 1 < ideas.length ? 'Next idea' : 'Finish'}</button></div>
    </div></div>
  )
}

function Ideas({ many, taught, posts }) {
  return byThread(taught, many.threads).map((g, i) => (
    <section key={i} className="many-thread">
      {g.name && <h3>{g.name}</h3>}
      {g.link && <p className="why">{namePosts(g.link, posts)}</p>}
      <ul className="ingest-notes">{g.ideas.map((x) => <li key={x.id}>{x.claim} <span className="many-src">{sourcesOf(x, posts).join(' · ')}</span></li>)}</ul>
    </section>
  ))
}

function Summary({ many, posts, stats, onClose }) {
  const known = many.ideas.filter((x) => x.status === 'known')
  const taught = teachable(many.ideas)
  const next = many.checks.map((c) => c.due[c.results.length]).filter(Boolean).sort((a, b) => a - b)[0]
  const days = next ? Math.max(1, Math.round((next - Date.now()) / 86400000)) : 0
  return (
    <div className="reps-stage"><div className="reps-card reps-end">
      <p className="reps-kind">{postsLabel(posts)} taken in · {MODES[many.mode].name}</p>
      <p className="reps-score">{taught.length} new idea{taught.length === 1 ? '' : 's'}</p>
      {known.length > 0 && <p className="why">Skipped {known.length} you already knew.</p>}
      {many.mode === 'watch' && many.work?.scenes?.length > 0 && (
        <div className="many-scenes">{many.work.scenes.map((sc, i) => (
          <figure key={i}><figcaption>{sc.title}</figcaption><Diagram scene={sc} step={sc.steps.length - 1} still /></figure>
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
      {next ? <p className="why">Your recall check on these is due in {days} day{days === 1 ? '' : 's'}. Open this from Reading then.</p> : taught.length ? <p className="why">Both recall checks are done.</p> : null}
      <ModeStats stats={stats} />
      <div className="row"><button className="btn" onClick={onClose} autoFocus>Done</button></div>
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
          {picked !== q.answer && <><p>{idea.claim}</p><Quote idea={idea} posts={posts} /></>}
          <button className="btn" autoFocus onClick={() => { setPicked(undefined); if (k + 1 < due.length) setK(k + 1); else onDone() }}>{k + 1 < due.length ? 'Next' : 'See results'}</button>
        </div>
      )}
    </div></div>
  )
}
