import { useEffect, useRef, useState } from 'react'
import { dueChecks } from '../lib/many.js'
import { shelves } from '../lib/grands.js'
import { isMastered } from '../lib/learner.js'
import { plain } from '../lib/plain.js'
import Md from './Md.jsx'

const SHOWN = 4
const SHELF = 5 // climbs shown on a long shelf
const LONG_SHELF = 8
const SYNC_LABEL = { saving: 'Saving…', synced: 'Synced', offline: 'Offline', error: 'Not saved yet', refused: 'Not saved' }

const Chevron = ({ down }) => (
  <svg className={`chev${down ? ' down' : ''}`} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
)

export default function Sidebar({ tracks, activeId, setActiveId, open, onClose, account, onAccount, day, readings = [], onOpenReading, onRemoveReading, onSteps, onClimbs }) {
  const [allGoals, setAllGoals] = useState(false)
  const [q, setQ] = useState('')
  const panel = useRef(null)
  useEffect(() => {
    if (!open) return
    const t = setTimeout(() => (panel.current?.querySelector('.goal[aria-current="true"]') ?? panel.current?.querySelector('.goal, .side-read-open'))?.focus(), 60)
    return () => clearTimeout(t)
  }, [open])
  const [allReading, setAllReading] = useState(false)
  const [libraryQuery, setLibraryQuery] = useState('')
  const libraryTerm = libraryQuery.trim().toLowerCase()
  const matchingReading = libraryTerm ? readings.filter((r) => `${r.title} ${r.reading.url} ${(r.reading.many?.posts ?? []).map((p) => p.title + ' ' + p.url).join(' ')}`.toLowerCase().includes(libraryTerm)) : readings
  const shownReading = allReading || libraryTerm ? matchingReading : matchingReading.slice(0, 4)
  const STATUS = { read: 'Read', remembered: 'Climb', added: 'In a goal', unread: 'Not read yet' }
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
  // With many climbs, a search box filters them by name into one flat list.
  const many = tracks.length > 6
  const term = q.trim().toLowerCase()
  const has = (...xs) => xs.some((x) => plain(x).toLowerCase().includes(term))
  const found = term ? list.flatMap((x) => (x.items ? x.items.filter((i) => has(i.name, i.track.title, x.title)).map((i) => ({ t: i.track, name: i.name })) : has(x.track.title) ? [{ t: x.track, name: x.track.title }] : [])) : null
  const goal = (t, name, inShelf) => {
    const done = t.concepts.filter(isMastered).length
    const twin = !inShelf && tracks.some((o) => o !== t && o.title === t.title) && t.createdAt
    return (
      <button key={t.id} className={`goal${inShelf ? ' in-grand' : ''}`} aria-current={t.id === activeId} onClick={() => setActiveId(t.id)} title={`${plain(t.title)}: ${done} of ${t.concepts.length} mastered`}>
        <span><Md inline>{name}</Md></span>
        <small aria-label={`${done} of ${t.concepts.length} mastered`}>{twin && <span className="twin-date">{new Date(t.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>}{done}/{t.concepts.length}</small>
        {done > 0 && <div className="meter"><i style={{ width: `${(done / t.concepts.length) * 100}%` }} /></div>}
        <Chevron />
      </button>
    )
  }
  const shelfHead = (x, open, done, all) => (
    <button className="side-grand" aria-expanded={open} onClick={() => setOpenShelf((s) => { const n = new Set(s); if (n.has(x.key)) n.delete(x.key); else n.add(x.key); return n })}>
      <span><Md inline>{x.title}</Md></span>
      <small className="pair"><span>{x.items.length} climbs</span><span>{done}/{all}</span></small>
      <Chevron down={open} />
    </button>
  )
  const singles = shown.filter((x) => !x.items)
  const grands = shown.filter((x) => x.items)
  const today = day && Math.min(day.done, day.goal)
  return (
    <>
    {open && <div className="scrim" onClick={onClose} aria-hidden="true" />}
    <aside className={`side settings-card${open ? ' open' : ''}`} aria-label="Objectives" ref={panel}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
        const items = [...panel.current.querySelectorAll('.goal, .side-grand, .side-read-open')]
        const at = items.indexOf(document.activeElement)
        const next = items[(at + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]
        if (next) { e.preventDefault(); next.focus() }
      }}>
      <div className="side-top card-head">
        <h1 className="side-title">Goals</h1>
        <button className="icon-btn" onClick={onClose} aria-label="Close goals" title="Close (Esc)">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
      </div>
      {tracks.length > 0 && day && (
        <section>
          <div className="list">
            <div className="li side-today" aria-label={`Today: ${today} of ${day.goal} steps`}>
              <span>Steps today</span>
              <small className="pair">{day.streak > 0 && <span>{day.streak}-day streak</span>}<span>{today} of {day.goal}</span></small>
              <div className="side-today-bar"><i style={{ width: `${(today / day.goal) * 100}%` }} /></div>
            </div>
            {many && (
              <label className="li side-search-row">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
                <input className="side-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search climbs" aria-label="Search your climbs"
                  onKeyDown={(e) => { if (e.key === 'Escape' && q) { e.stopPropagation(); setQ('') } }} />
              </label>
            )}
          </div>
        </section>
      )}
      {found && (
        <section>
          <h2>Matches</h2>
          <div className="list goals">
            {found.length ? found.map(({ t, name }) => goal(t, name, false)) : <p className="li side-none">No climbs match.</p>}
          </div>
        </section>
      )}
      {tracks.length > 0 && !found && (
        <>
          {singles.length > 0 && (
            <section>
              <h2>Your goals</h2>
              <div className="list goals">{singles.map((x) => goal(x.track, x.track.title, false))}</div>
            </section>
          )}
          {grands.map((x) => {
            const open = holds(x, activeId) !== openShelf.has(x.key)
            const done = x.items.reduce((n, i) => n + i.track.concepts.filter(isMastered).length, 0)
            const all = x.items.reduce((n, i) => n + i.track.concepts.length, 0)
            return (
              <section key={x.key} className="side-shelf">
                <h2>{shelfHead(x, open, done, all)}</h2>
                {open && (
                  <div className="list goals">
                    {shelfItems(x).map((i) => goal(i.track, i.name, true))}
                    {x.items.length > LONG_SHELF && <button className="li accent shelf-more" onClick={() => setFullShelf((s) => { const n = new Set(s); if (n.has(x.key)) n.delete(x.key); else n.add(x.key); return n })}>{fullShelf.has(x.key) ? 'Show fewer climbs' : `Show all ${x.items.length} climbs`}</button>}
                  </div>
                )}
              </section>
            )
          })}
          {list.length > SHOWN && <section><div className="list"><button className="li accent" onClick={() => setAllGoals(!allGoals)}>{allGoals ? 'Show fewer' : `Show all ${list.length}`}</button></div></section>}
        </>
      )}
      {readings.length > 0 && (
        <section className="side-reading">
          <h2>Library</h2>
          <div className="list">
            {readings.length > 4 && <label className="li side-search-row"><input className="side-search" type="search" value={libraryQuery} onChange={(e) => setLibraryQuery(e.target.value)} placeholder="Search Library" aria-label="Search Library" /></label>}
            {!shownReading.length && <p className="li side-none">No sources match.</p>}
            {shownReading.map((r) => (
              <div key={r.id} className="li side-read">
                <button className="side-read-open" onClick={() => onOpenReading(r)} title={r.title}>
                  <span>{r.title}</span>
                  {r.reading.many
                    ? <small className="side-read-meta pair"><span>{r.reading.many.ideas.length} ideas</span><span>{r.reading.many.dreamed ? 'Ready to learn' : dueChecks(r.reading.many).length ? 'Check due' : 'Taken in'}</span></small>
                    : <small className="side-read-meta pair">{r.reading.ideas.length > 0 && <span>{r.reading.ideas.length} ideas</span>}<span>{r.reading.status === 'unread' && r.reading.consolidatedIn ? 'Distilled · unread' : STATUS[r.reading.status] ?? 'Read'}</span></small>}
                </button>
                <button className="icon-btn side-read-x" onClick={() => onRemoveReading(r.id)} aria-label={`Remove ${r.title} from Library`} title="Remove">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
                </button>
              </div>
            ))}
            {!libraryTerm && readings.length > 4 && <button className="li accent" onClick={() => setAllReading(!allReading)}>{allReading ? 'Show fewer' : `Show all ${readings.length}`}</button>}
          </div>
        </section>
      )}
      {!tracks.length && <p className="side-empty">Your goals appear here</p>}
      <section>
        <div className="list side-links">
          {tracks.length > 0 && onSteps && <button className="li go" onClick={onSteps}>Steps and progress<Chevron /></button>}
          {onClimbs && <button className="li go" onClick={onClimbs}>Browse climbs<Chevron /></button>}
          {account.username
            ? <button className="li go who" onClick={onAccount} title={SYNC_LABEL[account.status]}><span>{account.username}</span>{SYNC_LABEL[account.status] && <small className={`sync-${account.status}`}>{SYNC_LABEL[account.status]}</small>}<Chevron /></button>
            : <button className="li go sync-signin" onClick={onAccount}>Sign in to sync<Chevron /></button>}
        </div>
      </section>
    </aside>
    </>
  )
}
