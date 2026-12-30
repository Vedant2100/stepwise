import { useEffect, useId, useRef, useState } from 'react'
import { grandClimb } from '../lib/grand.js'
import { grandGroups } from '../lib/grands.js'
import { isMastered } from '../lib/learner.js'
import { ENVIRONMENTS, envForConcept } from '../lib/planner.js'
import { EnvIcon } from './Icons.jsx'
import Md from './Md.jsx'
import { plain } from '../lib/plain.js'

const fmtDate = (t) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

function Climb({ t, actions, busy, onClose, open, onToggle, onPick }) {
  const done = t.concepts.filter(isMastered).length
  return (
    <details className="pg-climb" data-climb={t.id} open={open} onToggle={(e) => onToggle && e.currentTarget.open !== open && onToggle(e.currentTarget.open)}>
      <summary>
        <span className="pg-title"><Md inline>{t.title}</Md></span>
        <span className="pg-count">{done}/{t.concepts.length}</span>
        <span className="pg-bar" aria-hidden="true"><i style={{ width: `${(done / t.concepts.length) * 100}%` }} /></span>
      </summary>
      <ol className="pg-steps">
        {t.concepts.map((c) => {
          const env = envForConcept(c, t)
          const Icon = EnvIcon[env]
          const locked = !c.prereqs.every((id) => isMastered(t.concepts.find((x) => x.id === id)))
          const state = isMastered(c) ? (c.review ? `Review ${fmtDate(c.review.due)}` : 'Mastered') : locked ? 'Locked' : c.attempts > 0 ? `${Math.round(c.pL * 100)}%` : 'Not started'
          return (
            <li key={c.id} className={isMastered(c) ? 'is-done' : locked ? 'is-locked' : ''}>
              <button className="pg-step" disabled={busy || !onPick} onClick={() => { onClose(); onPick(t, c) }} title={`Practice ${plain(c.name)}`}>
                <span className="pg-name"><Md inline>{c.name}</Md></span>
                <span className="pg-env">{Icon && <Icon />}{ENVIRONMENTS[env].label}</span>
                <span className="pg-state">{state}</span>
              </button>
            </li>
          )
        })}
      </ol>
      <div className="pg-actions">
        <button className="btn sm" onClick={() => { onClose(); actions.next(t.id) }} disabled={busy}>Practice this</button>
        <button className="btn ghost sm" onClick={() => confirm(`Reset your progress on "${plain(t.title)}"? Every step starts over.`) && actions.reset(t.id)}>Reset progress</button>
        <button className="btn ghost sm danger" onClick={() => confirm(`Delete "${plain(t.title)}" and its progress?`) && actions.remove(t.id)}>Delete</button>
      </div>
    </details>
  )
}

function GrandClimb({ title = 'Grand climb', tracks, inOrder, actions, busy, onClose, onOpen }) {
  const g = grandClimb(tracks, { inOrder })
  const n = g.climbs.length
  const id = useId()
  return (
    <section className="grand" aria-labelledby={id}>
      <div className="grand-head">
        <h2 id={id}>{title}</h2>
        <span className="grand-count">{g.topped} of {n} climbs topped, {g.done}/{g.total} steps</span>
      </div>
      <div className="grand-stairs">
        {g.climbs.map((c, i) => (
          <button key={c.id} className={`grand-step${c.topped ? ' topped' : ''}${c.id === g.next?.id ? ' here' : ''}`} style={{ '--h': (i + 1) / n, '--f': c.done / c.total }}
            onClick={() => onOpen(c.id)} aria-label={`${plain(c.title)}: ${c.done} of ${c.total} steps`} title={`${plain(c.title)}: ${c.done}/${c.total}`}>
            <i aria-hidden="true" />
          </button>
        ))}
      </div>
      {g.next
        ? <button className="btn sm grand-next" onClick={() => { onClose(); actions.next(g.next.id) }} disabled={busy}>Next: <span className="grow"><Md inline>{g.next.title}</Md></span><svg className="chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg></button>
        : <p className="why">Every climb topped.</p>}
    </section>
  )
}

export function ProgressSheet({ tracks, activeId, only, actions, busy, onClose, onPick }) {
  // Opened by tapping a climb: that climb's steps alone, under its own name.
  const solo = only ? tracks.find((t) => t.id === only) : null
  const soloDone = solo ? solo.concepts.filter(isMastered).length : 0
  // A climb deleted from its own sheet closes the sheet.
  useEffect(() => { if (only && !solo) onClose() }, [only, solo, onClose])
  const close = useRef(null)
  const [openIds, setOpenIds] = useState(() => new Set(activeId ? [activeId] : []))
  const allOpen = tracks.length > 0 && tracks.every((t) => openIds.has(t.id))
  const toggle = (id, on) => setOpenIds((s) => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n })
  const groups = grandGroups(tracks)
  const loose = tracks.filter((t) => !t.grand?.id)
  const openClimb = (id) => {
    toggle(id, true)
    requestAnimationFrame(() => document.querySelector(`.pg-climb[data-climb="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))
  }
  useEffect(() => {
    close.current?.focus()
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="auth settings" role="dialog" onClick={(e) => e.target === e.currentTarget && onClose()} aria-modal="true" aria-labelledby="progress-title">
      <div className="auth-card settings-card history-card">
        <div className="card-head">
          <h1 id="progress-title">{solo ? <Md inline>{solo.title}</Md> : 'Steps and progress'}</h1>
          {!solo && tracks.length > 1 && <button className="btn ghost sm pg-all" onClick={() => setOpenIds(allOpen ? new Set() : new Set(tracks.map((t) => t.id)))}>{allOpen ? 'Collapse all' : 'Expand all'}</button>}
          <button ref={close} className="icon-btn" onClick={onClose} aria-label="Close steps and progress" title="Close (Esc)">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>
        {solo ? (
          <>
            <p className="pg-solo-count">{soloDone} of {solo.concepts.length} mastered</p>
            <div className="pg pg-solo"><Climb t={solo} actions={actions} busy={busy} onClose={onClose} open onToggle={() => {}} onPick={onPick} /></div>
          </>
        ) : (
          <>
            {groups.map((g) => <GrandClimb key={g.id} title={g.title} tracks={g.tracks} inOrder actions={actions} busy={busy} onClose={onClose} onOpen={openClimb} />)}
            {loose.length > 1 && <GrandClimb title={groups.length ? 'Your other climbs' : 'Grand climb'} tracks={loose} actions={actions} busy={busy} onClose={onClose} onOpen={openClimb} />}
            {tracks.length
              ? <div className="pg">{tracks.map((t) => <Climb key={t.id} t={t} actions={actions} busy={busy} onClose={onClose} open={openIds.has(t.id)} onToggle={(on) => toggle(t.id, on)} onPick={onPick} />)}</div>
              : <p className="why">No climbs yet.</p>}
          </>
        )}
      </div>
    </div>
  )
}

export default function Progress({ tracks, actions, busy }) {
  if (!tracks.length) return <p className="why">No climbs yet.</p>
  return <div className="pg">{tracks.map((t) => <Climb key={t.id} t={t} actions={actions} busy={busy} onClose={() => {}} />)}</div>
}
