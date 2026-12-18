import { Fragment, useEffect, useRef, useState } from 'react'
import { grandGroups } from '../lib/grands.js'
import { isMastered } from '../lib/learner.js'

const SHOWN = 4
const SYNC_LABEL = { saving: 'Saving…', synced: 'Synced', offline: 'Offline, will retry', error: 'Couldn’t sync, retrying' }

export default function Sidebar({ tracks, activeId, setActiveId, open, onClose, account, onAccount, day, readings = [], onOpenReading, onRemoveReading }) {
  const [allGoals, setAllGoals] = useState(false)
  const panel = useRef(null)
  useEffect(() => {
    if (!open) return
    const t = setTimeout(() => (panel.current?.querySelector('.goal[aria-current="true"]') ?? panel.current?.querySelector('.goal, .side-read-open'))?.focus(), 60)
    return () => clearTimeout(t)
  }, [open])
  const [allReading, setAllReading] = useState(false)
  const shownReading = allReading ? readings : readings.slice(0, 4)
  const STATUS = { read: 'Read', remembered: 'Climb', added: 'In a goal' }
  const groups = grandGroups(tracks)
  const listed = []
  for (const t of tracks) {
    const g = t.grand?.id && groups.find((x) => x.id === t.grand.id)
    if (!g) listed.push(t)
    else if (!listed.includes(g.tracks[0])) listed.push(...g.tracks)
  }
  const shown = allGoals || listed.length <= SHOWN ? listed : [...listed.slice(0, SHOWN), ...listed.slice(SHOWN).filter((t) => t.id === activeId)]
  return (
    <>
    {open && <div className="scrim" onClick={onClose} aria-hidden="true" />}
    <aside className={`side${open ? ' open' : ''}`} aria-label="Objectives" ref={panel}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
        const items = [...panel.current.querySelectorAll('.goal, .side-read-open')]
        const at = items.indexOf(document.activeElement)
        const next = items[(at + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]
        if (next) { e.preventDefault(); next.focus() }
      }}>
      <div className="side-top">
        <b className="side-title">Goals and reading</b>
        <button className="icon-btn" onClick={onClose} aria-label="Close goals and reading" title="Close (Esc)">×</button>
      </div>
      {tracks.length > 0 && day && (
        <div className="side-today" aria-label={`Today: ${Math.min(day.done, day.goal)} of ${day.goal} steps`}>
          <div className="side-today-row"><b>Today</b><span>{Math.min(day.done, day.goal)} of {day.goal}</span></div>
          <div className="side-today-bar"><i style={{ width: `${(Math.min(day.done, day.goal) / day.goal) * 100}%` }} /></div>
          {day.streak > 0 && <small>{day.streak}-day streak</small>}
        </div>
      )}
      {tracks.length > 0 && (
        <div>
          <p className="side-label">Goals</p>
          <div className="goals">
            {shown.map((t, i) => {
              const done = t.concepts.filter(isMastered).length
              const twin = tracks.some((o) => o !== t && o.title === t.title) && t.createdAt
              const g = t.grand?.id && t.grand.id !== shown[i - 1]?.grand?.id && groups.find((x) => x.id === t.grand.id)
              return (
                <Fragment key={t.id}>
                {g && <p className="side-grand">{g.title}<small>{g.tracks.length} climbs</small></p>}
                <button className={`goal${t.grand?.id ? ' in-grand' : ''}`} aria-current={t.id === activeId} onClick={() => setActiveId(t.id)} title={`${t.title}: ${done} of ${t.concepts.length} mastered`}>
                  <span>{t.title}</span>
                  <small aria-label={`${done} of ${t.concepts.length} mastered`}>{twin && <span className="twin-date">{new Date(t.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>}{done}/{t.concepts.length}</small>
                  <div className="meter"><i style={{ width: `${(done / t.concepts.length) * 100}%` }} /></div>
                </button>
                </Fragment>
              )
            })}
          </div>
          {tracks.length > SHOWN && (
            <button className="link side-link" onClick={() => setAllGoals(!allGoals)}>{allGoals ? 'Show fewer' : `Show all ${tracks.length}`}</button>
          )}
        </div>
      )}
      {readings.length > 0 && (
        <div className="side-reading">
          <p className="side-label">Reading</p>
          {shownReading.map((r) => (
            <div key={r.id} className="side-read">
              <button className="side-read-open" onClick={() => onOpenReading(r)} title={r.title}>
                <span>{r.title}</span>
                <small className="side-read-meta"><span>{r.reading.ideas.length} ideas</span><span>{STATUS[r.reading.status] ?? 'Read'}</span></small>
              </button>
              <button className="icon-btn side-read-x" onClick={() => onRemoveReading(r.id)} aria-label={`Remove ${r.title} from Reading`} title="Remove">×</button>
            </div>
          ))}
          {readings.length > 4 && <button className="link side-link" onClick={() => setAllReading(!allReading)}>{allReading ? 'Show fewer' : `Show all ${readings.length}`}</button>}
        </div>
      )}
      {!tracks.length && (
        <div className="empty-climb">
          <p>Your goals appear here</p>
        </div>
      )}
      <div className="side-foot">
        {account.username ? (
          <button className="who" onClick={onAccount} title={SYNC_LABEL[account.status]}>
            <span className={`sync-dot ${account.status}`} aria-hidden="true" />
            <span><b>{account.username}</b><small>{SYNC_LABEL[account.status]}</small></span>
          </button>
        ) : (
          <button className="btn ghost xs" onClick={onAccount}>Sign in to sync</button>
        )}
      </div>
    </aside>
    </>
  )
}
