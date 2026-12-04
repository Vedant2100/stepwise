import { useState } from 'react'
import { isMastered } from '../lib/learner.js'
import { GearIcon, Mark, MoonIcon, PanelIcon, SunIcon, PlayIcon, MapIcon } from './Icons.jsx'

const SHOWN = 4
const SYNC_LABEL = { saving: 'Saving…', synced: 'Synced', offline: 'Offline, will retry', error: 'Couldn’t sync, retrying' }

export default function Sidebar({ tracks, activeId, setActiveId, open, onClose, onNew, onSettings, account, onAccount, onHide, onToggleTheme, onWatch, onProgress, day, dark, readings = [], onOpenReading, onRemoveReading }) {
  const [allGoals, setAllGoals] = useState(false)
  const [allReading, setAllReading] = useState(false)
  const shownReading = allReading ? readings : readings.slice(0, 4)
  const STATUS = { read: 'Read', remembered: 'Climb', added: 'In a goal' }
  const shown = allGoals || tracks.length <= SHOWN ? tracks : [...tracks.slice(0, SHOWN), ...tracks.slice(SHOWN).filter((t) => t.id === activeId)]
  return (
    <>
    {open && <div className="scrim" onClick={onClose} aria-hidden="true" />}
    <aside className={`side${open ? ' open' : ''}`} aria-label="Objectives">
      <div className="side-top">
        <button className="brand" onClick={onNew}><Mark /> Stepwise</button>
        <button className="icon-btn" onClick={onHide} aria-label="Hide sidebar" title="Hide sidebar"><PanelIcon /></button>
      </div>
      <button className="side-new" onClick={onNew}><span aria-hidden="true">+</span> New goal</button>
      {tracks.length > 0 && day && (
        <div className="side-today" aria-label={`Today: ${Math.min(day.done, day.goal)} of ${day.goal} steps`}>
          <div className="side-today-row"><b>Today</b><span>{Math.min(day.done, day.goal)} of {day.goal}</span></div>
          <div className="side-today-bar"><i style={{ width: `${(Math.min(day.done, day.goal) / day.goal) * 100}%` }} /></div>
          {day.streak > 0 && <small>{day.streak}-day streak</small>}
        </div>
      )}
      {tracks.length > 0 && (
        <button className="side-item" onClick={onProgress}><MapIcon /> Steps and progress</button>
      )}
      {tracks.length > 0 && (
        <div>
          <p className="side-label">Goals</p>
          <div className="goals">
            {shown.map((t) => {
              const done = t.concepts.filter(isMastered).length
              const twin = tracks.some((o) => o !== t && o.title === t.title) && t.createdAt
              return (
                <button key={t.id} className="goal" aria-current={t.id === activeId} onClick={() => setActiveId(t.id)} title={`${t.title}: ${done} of ${t.concepts.length} mastered`}>
                  <span>{t.title}</span>
                  <small aria-label={`${done} of ${t.concepts.length} mastered`}>{twin && <span className="twin-date">{new Date(t.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>}{done}/{t.concepts.length}</small>
                  <div className="meter"><i style={{ width: `${(done / t.concepts.length) * 100}%` }} /></div>
                </button>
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
        <span className="foot-icons">
          <button className="icon-btn" onClick={onWatch} aria-label="Watch the demo" title="Watch the demo"><PlayIcon /></button>
          <button className="icon-btn" onClick={onToggleTheme} aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'} title={dark ? 'Light mode' : 'Dark mode'}>{dark ? <SunIcon /> : <MoonIcon />}</button>
          <button className="icon-btn" onClick={onSettings} aria-label="Settings" title="Settings"><GearIcon /></button>
        </span>
      </div>
    </aside>
    </>
  )
}
