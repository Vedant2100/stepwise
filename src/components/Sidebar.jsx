import { useState } from 'react'
import { isMastered } from '../lib/learner.js'
import { GearIcon, Mark, MoonIcon, PanelIcon, SunIcon, PlayIcon } from './Icons.jsx'

const SHOWN = 4
const SYNC_LABEL = { saving: 'Saving…', synced: 'Synced', offline: 'Offline, will retry', error: 'Couldn’t sync, retrying' }

export default function Sidebar({ tracks, activeId, setActiveId, open, onClose, onNew, onSettings, account, onAccount, onHide, onToggleTheme, onWatch, dark }) {
  const [allGoals, setAllGoals] = useState(false)
  const shown = allGoals || tracks.length <= SHOWN ? tracks : [...tracks.slice(0, SHOWN), ...tracks.slice(SHOWN).filter((t) => t.id === activeId)]
  return (
    <>
    {open && <div className="scrim" onClick={onClose} aria-hidden="true" />}
    <aside className={`side${open ? ' open' : ''}`} aria-label="Objectives">
      <div className="side-top">
        <button className="brand" onClick={onNew}><Mark /> Stepwise</button>
        <button className="icon-btn" onClick={onHide} aria-label="Hide sidebar" title="Hide sidebar"><PanelIcon /></button>
      </div>
      {tracks.length > 0 && (
        <div>
          <div className="goals">
            {shown.map((t) => {
              const done = t.concepts.filter(isMastered).length
              const twin = tracks.some((o) => o !== t && o.title === t.title) && t.createdAt
              return (
                <button key={t.id} className="goal" aria-current={t.id === activeId} onClick={() => setActiveId(t.id)} title={`${t.title}: ${done} of ${t.concepts.length} mastered`}>
                  <span>{t.title}</span>
                  <small aria-label={`${done} of ${t.concepts.length} mastered`}>{twin ? `${new Date(t.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} · ` : ''}{done}/{t.concepts.length}</small>
                  <div className="meter"><i style={{ width: `${(done / t.concepts.length) * 100}%` }} /></div>
                </button>
              )
            })}
          </div>
          {tracks.length > SHOWN && (
            <button className="link side-link" onClick={() => setAllGoals(!allGoals)}>{allGoals ? 'Show fewer' : `Show all ${tracks.length}`}</button>
          )}
          <button className="link side-link" onClick={onNew}>+ New goal</button>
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
