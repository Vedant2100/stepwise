import { useEffect, useRef, useState } from 'react'
import { isMastered } from '../lib/learner.js'
import { ENVIRONMENTS, envFor } from '../lib/planner.js'
import { EnvIcon } from './Icons.jsx'

const fmtDate = (t) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

function Climb({ t, actions, busy, onClose, open, onToggle, onPick }) {
  const done = t.concepts.filter(isMastered).length
  return (
    <details className="pg-climb" open={open} onToggle={(e) => onToggle && e.currentTarget.open !== open && onToggle(e.currentTarget.open)}>
      <summary>
        <span className="pg-title">{t.title}</span>
        <span className="pg-count">{done}/{t.concepts.length}</span>
        <span className="pg-bar" aria-hidden="true"><i style={{ width: `${(done / t.concepts.length) * 100}%` }} /></span>
      </summary>
      <ol className="pg-steps">
        {t.concepts.map((c) => {
          const env = envFor(c.type)
          const Icon = EnvIcon[env]
          const locked = !c.prereqs.every((id) => isMastered(t.concepts.find((x) => x.id === id)))
          const state = isMastered(c) ? (c.review ? `Review ${fmtDate(c.review.due)}` : 'Mastered') : locked ? 'Locked' : `${Math.round(c.pL * 100)}%`
          return (
            <li key={c.id} className={isMastered(c) ? 'is-done' : locked ? 'is-locked' : ''}>
              <button className="pg-step" disabled={busy || !onPick} onClick={() => { onClose(); onPick(t, c) }} title={`Practice ${c.name}`}>
                <span className="pg-name">{c.name}</span>
                <span className="pg-env">{Icon && <Icon />}{ENVIRONMENTS[env].label}</span>
                <span className="pg-state">{state}</span>
              </button>
            </li>
          )
        })}
      </ol>
      <div className="pg-actions">
        <button className="btn sm" onClick={() => { onClose(); actions.next(t.id) }} disabled={busy}>Practice this</button>
        <button className="btn ghost sm" onClick={() => confirm(`Reset your progress on "${t.title}"? Every step starts over.`) && actions.reset(t.id)}>Reset progress</button>
        <button className="btn ghost sm danger" onClick={() => confirm(`Delete "${t.title}" and its progress?`) && actions.remove(t.id)}>Delete</button>
      </div>
    </details>
  )
}

// All climbs in one sheet: what is mastered, what is next, and when reviews come back.
export function ProgressSheet({ tracks, activeId, actions, busy, onClose, onPick }) {
  const close = useRef(null)
  const [openIds, setOpenIds] = useState(() => new Set(activeId ? [activeId] : []))
  const allOpen = tracks.length > 0 && tracks.every((t) => openIds.has(t.id))
  const toggle = (id, on) => setOpenIds((s) => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n })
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
          <h1 id="progress-title">Steps and progress</h1>
          {tracks.length > 1 && <button className="btn ghost sm pg-all" onClick={() => setOpenIds(allOpen ? new Set() : new Set(tracks.map((t) => t.id)))}>{allOpen ? 'Collapse all' : 'Expand all'}</button>}
          <button ref={close} className="icon-btn" onClick={onClose} aria-label="Close steps and progress" title="Close (Esc)">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>
        {tracks.length
          ? <div className="pg">{tracks.map((t) => <Climb key={t.id} t={t} actions={actions} busy={busy} onClose={onClose} open={openIds.has(t.id)} onToggle={(on) => toggle(t.id, on)} onPick={onPick} />)}</div>
          : <p className="why">No climbs yet.</p>}
      </div>
    </div>
  )
}

// Older sessions may still have a progress item in their history; it shows the same list inline.
export default function Progress({ tracks, actions, busy }) {
  if (!tracks.length) return <p className="why">No climbs yet.</p>
  return <div className="pg">{tracks.map((t) => <Climb key={t.id} t={t} actions={actions} busy={busy} onClose={() => {}} />)}</div>
}
