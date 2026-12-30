import { useEffect, useRef, useState } from 'react'
import { STARTERS, STARTER_LABELS } from '../lib/starters.js'
import { listClimbs } from '../lib/share.js'
import { PlayFill } from './Icons.jsx'
import Md from './Md.jsx'
import { plain } from '../lib/plain.js'

const norm = (s = '') => plain(s).toLowerCase()

export default function ClimbsSheet({ started = {}, mine = {}, busy, onFeatured, onLearner, onContinue, onClose }) {
  const [climbs, setClimbs] = useState(null)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const close = useRef(null)

  useEffect(() => { listClimbs().then(setClimbs, (e) => setError(e.message)) }, [])
  useEffect(() => {
    close.current?.focus()
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const hit = (...xs) => !q.trim() || xs.some((x) => norm(x).includes(norm(q.trim())))
  const featured = STARTERS.filter((s) => hit(s, STARTER_LABELS[s]))
  const rest = (climbs ?? []).filter((c) => hit(c.title, c.objective))
  const go = (have, start) => () => (have ? onContinue(have) : start())
  return (
    <div className="auth settings" role="dialog" aria-modal="true" aria-labelledby="climbs-title" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="auth-card settings-card history-card climbs-card">
        <div className="card-head">
          <h1 id="climbs-title">Climbs</h1>
          <button ref={close} className="icon-btn" onClick={onClose} aria-label="Close climbs" title="Close (Esc)">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>
        <label className="climbs-search-row">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input className="climbs-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search climbs" aria-label="Search climbs" />
        </label>
        {featured.length > 0 && (
          <>
            <h2 className="climbs-h">Featured</h2>
            <ul className="climbs-list">
              {featured.map((s) => (
                <li key={s}>
                  <button onClick={go(started[s], () => onFeatured(s))} disabled={busy}>
                    <b>{STARTER_LABELS[s] ?? s}</b>
                    <em className="play"><PlayFill size={14} /><span className="sr-only">{started[s] ? 'Continue' : 'Start'}</span></em>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        <h2 className="climbs-h">From learners</h2>
        {error ? <p className="why" role="alert">{error}</p>
          : !climbs ? <p className="why">Loading…</p>
          : !rest.length ? <p className="why">{q ? 'No climbs match.' : 'No climbs yet.'}</p>
          : (
            <ul className="climbs-list">
              {rest.map((c) => (
                <li key={c.id}>
                  <button onClick={go(mine[c.id], () => onLearner(c.id))} disabled={busy}>
                    <b><Md inline>{c.title}</Md></b>
                    <span>{c.steps} steps, {c.started} started, {c.finished} finished</span>
                    <em className="play"><PlayFill size={14} /><span className="sr-only">{mine[c.id] ? 'Continue' : 'Start'}</span></em>
                  </button>
                </li>
              ))}
            </ul>
          )}
      </div>
    </div>
  )
}
