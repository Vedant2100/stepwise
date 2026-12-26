import { Fragment, useEffect, useRef, useState } from 'react'
import { shelves } from '../lib/grands.js'
import { isMastered } from '../lib/learner.js'
import { GearIcon, Mark, PanelIcon, WorldIcon } from './Icons.jsx'

const ico = (d) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
const PlusIco = () => ico(<path d="M12 5v14M5 12h14" />)
const StepsIco = () => ico(<><path d="M8 6h12M8 12h12M8 18h12" /><circle cx="4" cy="6" r="1" /><circle cx="4" cy="12" r="1" /><circle cx="4" cy="18" r="1" /></>)
const ClimbsIco = () => ico(<path d="M3 20h5v-5h5v-5h5V5h3" />)
const SearchIco = () => ico(<><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4-4" /></>)
const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)

const SHOWN = 4
const SHELF = 5 // climbs shown on a long shelf
const LONG_SHELF = 8
const SYNC_LABEL = { saving: 'Saving…', synced: 'Synced', offline: 'Offline, will retry', error: 'Couldn’t sync, retrying' }

export default function Sidebar({ tracks, activeId, setActiveId, open, onClose, account, onAccount, day, readings = [], onOpenReading, onRemoveReading, onSteps, onClimbs, pinned = false, nav = {} }) {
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
  const list = shelves(tracks)
  const [openShelf, setOpenShelf] = useState(() => new Set())
  const [fullShelf, setFullShelf] = useState(() => new Set())
  const holds = (x, id) => (x.items ? x.items.some((i) => i.track.id === id) : x.track.id === id)
  const shown = allGoals || list.length <= SHOWN ? list : [...list.slice(0, SHOWN), ...list.slice(SHOWN).filter((x) => holds(x, activeId))]
  // A long grand climb shows the climb you're on and the next few, not all of them.
  const shelfItems = (x) => {
    if (fullShelf.has(x.key) || x.items.length <= LONG_SHELF) return x.items
    const at = Math.max(0, x.items.findIndex((i) => i.track.id === activeId))
    const from = Math.min(at, x.items.length - SHELF)
    return x.items.slice(from, from + SHELF)
  }
  const goal = (t, name, inShelf) => {
    const done = t.concepts.filter(isMastered).length
    const twin = !inShelf && tracks.some((o) => o !== t && o.title === t.title) && t.createdAt
    return (
      <button key={t.id} className={`goal${inShelf ? ' in-grand' : ''}`} aria-current={t.id === activeId} onClick={() => setActiveId(t.id)} title={`${t.title}: ${done} of ${t.concepts.length} mastered`}>
        <span>{name}</span>
        <small aria-label={`${done} of ${t.concepts.length} mastered`}>{twin && <span className="twin-date">{new Date(t.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>}{done}/{t.concepts.length}</small>
        {done > 0 && <div className="meter"><i style={{ width: `${(done / t.concepts.length) * 100}%` }} /></div>}
      </button>
    )
  }
  return (
    <>
    {open && !pinned && <div className="scrim" onClick={onClose} aria-hidden="true" />}
    <aside className={`side${open ? ' open' : ''}${pinned ? ' pinned' : ''}`} aria-label="Objectives" ref={panel}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
        const items = [...panel.current.querySelectorAll('.goal, .side-grand, .side-read-open')]
        const at = items.indexOf(document.activeElement)
        const next = items[(at + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]
        if (next) { e.preventDefault(); next.focus() }
      }}>
      {pinned ? (
        <>
          <div className="nav-top">
            <button className="nav-brand" onClick={nav.onHome} aria-label="Home" title="Home   H"><Mark size={22} /><span>Stepwise</span></button>
            <button className="icon-btn nav-hide" onClick={nav.onHide} aria-label="Hide the sidebar" title={'Hide the sidebar   \\'}><PanelIcon /></button>
          </div>
          <button className="nav-item nav-new" onClick={nav.onNew} aria-label="New goal" title="New goal   N"><PlusIco /><span>New goal</span></button>
          <button className="nav-item nav-quick" onClick={() => window.dispatchEvent(new CustomEvent('stepwise:palette'))}><SearchIco /><span>Quick add</span><kbd>{MAC ? '⌘K' : 'Ctrl K'}</kbd></button>
        </>
      ) : (
        <div className="side-top">
          <b className="side-title">Goals</b>
          <button className="icon-btn" onClick={onClose} aria-label="Close goals" title="Close (Esc)">×</button>
        </div>
      )}
      {tracks.length > 0 && day && (
        <div className="side-today" aria-label={`Today: ${Math.min(day.done, day.goal)} of ${day.goal} steps`}>
          <div className="side-today-row"><b>Today</b><span>{Math.min(day.done, day.goal)} of {day.goal}</span></div>
          <div className="side-today-bar"><i style={{ width: `${(Math.min(day.done, day.goal) / day.goal) * 100}%` }} /></div>
          {day.streak > 0 && <small>{day.streak}-day streak</small>}
        </div>
      )}
      {tracks.length > 0 && (
        <div className="side-goals">
          {pinned && <p className="side-label">Goals</p>}
          <div className="goals">
            {shown.map((x) => {
              if (!x.items) return goal(x.track, x.track.title, false)
              const open = holds(x, activeId) !== openShelf.has(x.key)
              const done = x.items.reduce((n, i) => n + i.track.concepts.filter(isMastered).length, 0)
              const all = x.items.reduce((n, i) => n + i.track.concepts.length, 0)
              return (
                <Fragment key={x.key}>
                  <button className="side-grand" aria-expanded={open} onClick={() => setOpenShelf((s) => { const n = new Set(s); if (n.has(x.key)) n.delete(x.key); else n.add(x.key); return n })}>
                    <span>{x.title}</span>
                    <small>{x.items.length} climbs · {done}/{all}</small>
                  </button>
                  {open && shelfItems(x).map((i) => goal(i.track, i.name, true))}
                  {open && x.items.length > LONG_SHELF && <button className="link side-link shelf-more" onClick={() => setFullShelf((s) => { const n = new Set(s); if (n.has(x.key)) n.delete(x.key); else n.add(x.key); return n })}>{fullShelf.has(x.key) ? 'Show fewer' : `Show all ${x.items.length} climbs`}</button>}
                </Fragment>
              )
            })}
          </div>
          {list.length > SHOWN && <button className="link side-link" onClick={() => setAllGoals(!allGoals)}>{allGoals ? 'Show fewer' : `Show all ${list.length}`}</button>}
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
      {pinned ? (
        <div className="nav-links">
          {tracks.length > 0 && onSteps && <button className="nav-item" onClick={onSteps}><StepsIco /><span>Steps and progress</span></button>}
          <button className="nav-item" onClick={onClimbs}><ClimbsIco /><span>Browse climbs</span></button>
          {nav.onWorld && <button className="nav-item" onClick={nav.onWorld} aria-label="Your world" title="Your world   E"><WorldIcon /><span>Your world</span></button>}
          <button className="nav-item" onClick={nav.onSettings} aria-label="Settings" title="Settings   ,"><GearIcon /><span>Settings</span></button>
        </div>
      ) : (
        <div className="side-links">
          {tracks.length > 0 && onSteps && <button className="link side-link" onClick={onSteps}>Steps and progress</button>}
          {onClimbs && <button className="link side-link" onClick={onClimbs}>Browse climbs</button>}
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
