import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ENVIRONMENTS, alternativesFor, envForConcept, topEnvs } from '../lib/planner.js'
import { isMastered } from '../lib/learner.js'
import AskPanel, { ASK_KEYS, useAskShortcut } from './AskPanel.jsx'
import { EnvIcon } from './Icons.jsx'
import { usePhone } from '../lib/usePhone.js'
import { RecordSlot } from './Record.jsx'
import Md, { StepText } from './Md.jsx'
import { plain } from '../lib/plain.js'
import ExplainWorkspace from '../envs/ExplainBack.jsx'
import DrillWorkspace from '../envs/RetrievalDrill.jsx'
import StepWorkspace from '../envs/StepWorkspace.jsx'
import WorkItOut from '../envs/WorkItOut.jsx'
import SimWorkspace from '../envs/Simulation.jsx'

const CodeWorkspace = lazy(() => import('../envs/CodeSandbox.jsx'))
const ReadCodeWorkspace = lazy(() => import('../envs/ReadCode.jsx'))
const NotebookWorkspace = lazy(() => import('../envs/Notebook.jsx'))
const TracerWorkspace = lazy(() => import('../envs/Tracer.jsx'))
const SortWorkspace = lazy(() => import('../envs/SortWorkspace.jsx'))
const InterviewRoom = lazy(() => import('../envs/InterviewRoom.jsx'))
const ReadRetain = lazy(() => import('../envs/ReadRetain.jsx'))
const ENV_COMPONENTS = {
  explain: ExplainWorkspace, work: WorkItOut, steps: StepWorkspace, code: CodeWorkspace, drill: DrillWorkspace, sim: SimWorkspace,
  readcode: ReadCodeWorkspace, sort: SortWorkspace, notebook: NotebookWorkspace, trace: TracerWorkspace, interview: InterviewRoom, absorb: ReadRetain,
}

const IDLE_MS = 75_000

const NUDGE = {
  stuck: 'Not clicking yet? Try another angle.',
  idle: 'Stuck? Try it another way.',
  bored: 'On a roll! Mix it up?',
}

export default function Workspace({ it, track, open, busy, onClose, onSwitch, onPickStep, onDone, onNext, onAsked, inline = false, onFocus }) {
  const concept = track.concepts.find((c) => c.id === it.conceptId)
  const Env = ENV_COMPONENTS[it.env]
  const recommended = envForConcept(concept, track)
  const suggested = concept.envs?.length ? concept.envs : topEnvs(concept.type, alternativesFor(recommended, [track]))
  const [tip, setTip] = useState(null)
  const phone = usePhone()
  useEffect(() => {
    const close = (e) => {
      if (e.type === 'keydown' && e.key !== 'Escape') return
      root.current?.querySelectorAll('details.ways-menu[open], details.more-menu[open]').forEach((d) => { if (e.type === 'keydown' || !d.contains(e.target)) d.removeAttribute('open') })
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', close)
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', close) }
  }, [])
  const showTip = (e, text) => { const r = e.currentTarget.getBoundingClientRect(); setTip(innerWidth > 760 ? { text, x: r.left + r.width / 2, y: r.bottom + 8 } : null) }
  const shown = suggested.includes(it.env) ? suggested : [...suggested, it.env]
  const rest = Object.keys(ENVIRONMENTS).filter((k) => !shown.includes(k))
  const [more, setMore] = useState(false)
  const [nudge, setNudge] = useState(null)
  const [pending, setPending] = useState(null)
  const [switchErr, setSwitchErr] = useState('')
  const seen = useRef(false)
  const idle = useRef(null)
  const stepMenu = useRef(null)
  const body = useRef(null)
  const [asking, setAsking] = useState(false)
  const toggleAsk = useCallback(() => setAsking((a) => !a), [])
  useAskShortcut(open, toggleAsk)
  const [ready, setReady] = useState(false)
  const record = useRef(null)
  const slot = useMemo(() => ({ record, setReady }), [])

  const root = useRef(null)
  // Scroll once the layout settles: opening a step shrinks the next-step card above it, which would otherwise slide the step's header under the pinned card.
  useEffect(() => {
    if (!(inline && open)) return
    let f = requestAnimationFrame(() => { f = requestAnimationFrame(() => root.current?.scrollIntoView({ block: 'start' })) })
    return () => cancelAnimationFrame(f)
  }, [inline, open, it.id])

  const show = (why) => { if (!seen.current) { seen.current = true; setNudge(why) } }

  useEffect(() => {
    if (!open) return
    const last = track.log.slice(-3)
    const why = concept.misses > 0 ? 'stuck' : last.length === 3 && last.every((l) => l.env === last[0].env && l.score >= 85) ? 'bored' : null
    const t = why && setTimeout(() => show(why), 1500)
    const reset = () => { clearTimeout(idle.current); idle.current = setTimeout(() => show('idle'), IDLE_MS) }
    reset()
    window.addEventListener('keydown', reset)
    window.addEventListener('pointerdown', reset)
    return () => { clearTimeout(t); clearTimeout(idle.current); window.removeEventListener('keydown', reset); window.removeEventListener('pointerdown', reset) }
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  function pick(env) {
    if (env === it.env || busy) return
    setPending({ env })
    setNudge(null)
    setSwitchErr('')
    Promise.resolve(onSwitch(env)).then((err) => { if (err) { setSwitchErr(err); setPending(null) } })
  }
  function jump(c) {
    if (stepMenu.current) stepMenu.current.open = false
    if (c.id === concept.id || busy) return
    setPending({ concept: c, env: envForConcept(c, track) })
    setNudge(null)
    onPickStep(c)
  }

  const loading = pending && busy
  const LoadingIcon = loading && EnvIcon[pending.env]
  const suggestions = alternativesFor(it.env, [track]).slice(0, 2)
  const railButton = (k) => {
    const Icon = EnvIcon[k]
    const label = ENVIRONMENTS[k].label
    return (
      <button key={k} className={`tab${k === it.env ? ' on' : ''}${loading && pending.env === k && !pending.concept ? ' loading' : ''}`} aria-current={k === it.env} aria-label={label} disabled={busy && k !== it.env} onClick={(e) => { e.currentTarget.closest('details')?.removeAttribute('open'); pick(k) }}
        onMouseEnter={(e) => showTip(e, label)} onMouseLeave={() => setTip(null)} onFocus={(e) => showTip(e, label)} onBlur={() => setTip(null)}>
        <Icon /><span className="tab-label" aria-hidden="true">{label}</span>
      </button>
    )
  }
  const rail = (
    <nav className="ws-rail env-tabs" aria-label="Practice this concept as">
      {shown.map(railButton)}
      {more && <hr />}
      {more && <span className="rail-extra">{rest.map(railButton)}</span>}
      <button className="tab rail-more" aria-expanded={more} aria-label={more ? 'Fewer ways to practice' : 'More ways to practice'} onClick={() => setMore(!more)}
        onMouseEnter={(e) => showTip(e, more ? 'Fewer ways to practice' : 'More ways to practice')} onMouseLeave={() => setTip(null)}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">{more ? <path d="m6 15 6-6 6 6" /> : <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>}</svg>
      </button>
    </nav>
  )
  return (
    <div ref={root} data-step={inline ? it.conceptId : undefined} className={`ws${open ? ' open' : ''}${inline ? ' inline' : ''}${it.swap ? ' instant' : ''}`} inert={!open} aria-hidden={!open} role="dialog" aria-label={`${ENVIRONMENTS[it.env].label}: ${plain(concept.name)}`}>
      <header className="ws-head">
        <button className="btn ghost sm icon-only back-btn" onClick={onClose} aria-label="Back" title="Back">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
        </button>
        {/* Next sits beside Back as its pair: a chevron the same size, live once the step is done. */}
        <button className="btn ghost sm icon-only next-btn" disabled={busy || !ready} aria-label="Next" title={ready ? 'Next step' : 'Next step, once this one is done'} onClick={() => { record.current?.(); onNext() }}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
        </button>
        <details className="step-menu" ref={stepMenu}
          onToggle={(e) => { if (e.currentTarget.open) e.currentTarget.querySelector('.step-list [aria-current="true"]')?.focus() }}
          onKeyDown={(e) => {
            const menu = e.currentTarget
            if (!menu.open) return
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); menu.open = false; menu.querySelector('summary').focus(); return }
            const items = [...menu.querySelectorAll('.step-list button:not(:disabled)')]
            if (!items.length || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
            e.preventDefault()
            const at = items.indexOf(document.activeElement)
            const to = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : e.key === 'ArrowDown' ? Math.min(items.length - 1, at + 1) : Math.max(0, at < 0 ? 0 : at - 1)
            items[to].focus()
          }}>
          <summary aria-label="Jump to another step">
            <span className="title"><b><Md inline>{concept.name}</Md></b>{it.mode === 'review' && <small>Review</small>}</span>
            <svg className="chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
          </summary>
          <ol className="step-list">
            {track.concepts.map((c, n) => {
              const Icon = EnvIcon[envForConcept(c, track)]
              return (
                <li key={c.id}>
                  <button disabled={busy} aria-current={c.id === concept.id} onClick={() => jump(c)}>
                    <span className="n">{n + 1}</span><Icon /><span className="grow"><Md inline>{c.name}</Md></span>{isMastered(c) ? <small>Mastered</small> : c.attempts > 0 ? <small>{Math.round(c.pL * 100)}%</small> : null}
                  </button>
                </li>
              )
            })}
          </ol>
        </details>
        {!phone && (
          <details className="ways-menu" onToggle={() => setTip(null)}>
            <summary aria-label="Ways to practice" title="Ways to practice">
              {(() => { const Icon = EnvIcon[it.env]; return <Icon /> })()}
              <svg className="chev" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
            </summary>
            {rail}
          </details>
        )}
        <button className={`btn ghost sm ask-btn icon-only${asking ? ' on' : ''}`} aria-pressed={asking} aria-label="Ask" title={`Ask (${ASK_KEYS})`} onClick={toggleAsk}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3.5l1.9 4.9 4.9 1.9-4.9 1.9L12 17.1l-1.9-4.9-4.9-1.9 4.9-1.9z" /><path d="M19 15.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z" /></svg>
        </button>
        {onFocus && (
          <button className="btn ghost sm focus-btn" onClick={onFocus} aria-label={inline ? 'Full screen' : 'Back into the page'} title={inline ? 'Use the whole screen' : 'Back into the page'}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {inline ? <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /> : <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />}
            </svg>
          </button>
        )}
      </header>
      <div className="ws-main">
        {phone && rail}
        {tip && <span className="rail-tip" role="tooltip" style={{ left: tip.x, top: tip.y }}>{tip.text}</span>}
        <div className="ws-body" ref={body}>
          {switchErr && !loading && <p className="bad ws-error" role="alert">{switchErr}</p>}
          {loading ? (
            <div className="ws-loading" role="status">
              <LoadingIcon />
              <p>Building {ENVIRONMENTS[pending.env].label.toLowerCase()} for “<Md inline>{(pending.concept ?? concept).name}</Md>”</p>
              <div className="skeleton"><i /><i /><i /></div>
            </div>
          ) : (
            <Suspense fallback={<p className="why">Loading the editor…</p>}>
              <RecordSlot.Provider value={slot}>
                <StepText.Provider value={true}>
                  <Env exercise={it.exercise} track={track} concept={concept} onDone={onDone} active={open} />
                </StepText.Provider>
              </RecordSlot.Provider>
            </Suspense>
          )}
        </div>
        {asking && open && (
          <AskPanel key={it.id} track={track} concept={concept} env={ENVIRONMENTS[it.env].label} exercise={it.exercise} workRoot={body} onClose={() => setAsking(false)} onAsked={onAsked} />
        )}
      </div>
      {nudge && open && !loading && (
        <aside className="nudge stuck-bubble" role="status">
          <button className="bubble-x" onClick={() => setNudge(null)} aria-label="Keep going" title="Keep going">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
          <p>{NUDGE[nudge]}</p>
          <div className="row">
            {suggestions.map((k) => {
              const Icon = EnvIcon[k]
              return <button key={k} className="bubble-pick" disabled={busy} onClick={() => pick(k)}><Icon />{ENVIRONMENTS[k].label}</button>
            })}
            {nudge !== 'bored' && <button className="bubble-pick" onClick={() => { setNudge(null); setAsking(true) }}>Ask for a hint</button>}
          </div>
        </aside>
      )}
    </div>
  )
}
