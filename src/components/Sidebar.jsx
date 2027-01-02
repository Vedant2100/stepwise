import { useEffect, useRef, useState } from 'react'
import { dueChecks, pendingIdeas } from '../lib/many.js'
import { shelves } from '../lib/grands.js'
import { isMastered } from '../lib/learner.js'
import { plain } from '../lib/plain.js'
import Md from './Md.jsx'
import { isStuck, linkTitle } from '../lib/reading.js'

const SHOWN = 4
const SHELF = 5 // climbs shown on a long shelf
const LONG_SHELF = 8
const SYNC_LABEL = { saving: 'Saving…', synced: 'Synced', offline: 'Offline', error: 'Not saved yet', refused: 'Not saved' }

const Chevron = ({ down }) => (
  <svg className={`chev${down ? ' down' : ''}`} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
)

export default function Sidebar({ tracks, activeId, setActiveId, open, onClose, account, onAccount, readings = [], onOpenReading, onRemoveReading, onClimbs }) {
  const [allGoals, setAllGoals] = useState(false)
  const [q, setQ] = useState('')
  const panel = useRef(null)
  useEffect(() => {
    if (!open) return
    // Opened from Home's saved posts: land on Library's first row, scrolling only as far as it takes to show it.
    const t = setTimeout(() => {
      const first = open === 'library' && panel.current?.querySelector('.side-read-open')
      if (first) { first.focus({ preventScroll: true }); first.closest('.side-reading')?.scrollIntoView({ block: 'nearest' }); return }
      const here = panel.current?.querySelector('.goal[aria-current="true"]') ?? panel.current?.querySelector('.goal, .side-read-open')
      here?.focus()
    }, 60)
    return () => clearTimeout(t)
  }, [open])
  // When the sheet closes, focus goes back to whatever opened it, if it is still on the page.
  const opener = useRef(null)
  useEffect(() => {
    if (open) { if (!opener.current) opener.current = document.activeElement; return }
    const from = opener.current
    opener.current = null
    if (from?.isConnected && from !== document.body) from.focus({ preventScroll: true })
  }, [open])
  const [allReading, setAllReading] = useState(false)
  const shownReading = allReading ? readings : readings.slice(0, 4)
  const STATUS = { read: 'Read', remembered: 'Climb', added: 'In a goal', taken: 'Distilled' }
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
    <button key={x.key} className="goal side-grand" aria-expanded={open} onClick={() => setOpenShelf((s) => { const n = new Set(s); if (n.has(x.key)) n.delete(x.key); else n.add(x.key); return n })}>
      <span><Md inline>{x.title}</Md></span>
      <small aria-label={`${done} of ${all} mastered`}>{done}/{all}</small>
      <Chevron down={open} />
    </button>
  )
  const singles = shown.filter((x) => !x.items)
  const grands = shown.filter((x) => x.items)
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
      {many && (
        <section>
          <div className="list">
            <label className="li side-search-row">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
              <input className="side-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search climbs" aria-label="Search your climbs"
                onKeyDown={(e) => { if (e.key === 'Escape' && q) { e.stopPropagation(); setQ('') } }} />
            </label>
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
          <section>
            <div className="list goals">
              {singles.map((x) => goal(x.track, x.track.title, false))}
              {grands.map((x) => {
                const open = holds(x, activeId) !== openShelf.has(x.key)
                const done = x.items.reduce((n, i) => n + i.track.concepts.filter(isMastered).length, 0)
                const all = x.items.reduce((n, i) => n + i.track.concepts.length, 0)
                return [
                  shelfHead(x, open, done, all),
                  ...(open ? shelfItems(x).map((i) => goal(i.track, i.name, true)) : []),
                  open && x.items.length > LONG_SHELF && <button key={`${x.key}-more`} className="li accent shelf-more" onClick={() => setFullShelf((s) => { const n = new Set(s); if (n.has(x.key)) n.delete(x.key); else n.add(x.key); return n })}>{fullShelf.has(x.key) ? 'Show fewer climbs' : `Show all ${x.items.length} climbs`}</button>,
                ]
              })}
              {list.length > SHOWN && <button className="li accent" onClick={() => setAllGoals(!allGoals)}>{allGoals ? 'Show fewer' : `Show all ${list.length}`}</button>}
            </div>
          </section>
        </>
      )}
      {readings.length > 0 && (
        <section className="side-reading">
          <div className="list">
            {shownReading.map((r) => (
              <div key={r.id} className="li side-read">
                <button className="side-read-open" onClick={() => onOpenReading(r)} title={linkTitle(r)}>
                  <span>{linkTitle(r)}</span>
                  {r.reading.many
                    ? <small className="side-read-meta pair"><span>{r.reading.many.ideas.length} ideas</span><span>{dueChecks(r.reading.many).length ? 'Check due' : pendingIdeas(r.reading.many).length ? 'Ready to learn' : 'Distilled'}</span></small>
                    : <small className="side-read-meta pair">{r.reading.ideas.length > 0 && <span>{r.reading.ideas.length} ideas</span>}{isStuck(r) ? <span title={r.reading.stuck.reason}>Needs its page</span> : r.reading.processing?.status === 'failed' ? <span title={r.reading.processing.reason}>Retry</span> : r.reading.status === 'unread' ? (!r.reading.opened && <span className="unread-dot" role="img" aria-label="Unread" title="Unread" />) : <span>{STATUS[r.reading.status] ?? 'Read'}</span>}</small>}
                </button>
                {r.reading.pdf && <a className="accent" href={`/api/data?pdf=${encodeURIComponent(r.reading.pdf)}`} download aria-label={`Download PDF of ${linkTitle(r)}`}>PDF</a>}
                <button className="icon-btn side-read-x" onClick={() => onRemoveReading(r.id)} aria-label={`Remove ${linkTitle(r)} from Library`} title="Remove">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
                </button>
              </div>
            ))}
            {readings.length > 4 && <button className="li accent" onClick={() => setAllReading(!allReading)}>{allReading ? 'Show fewer' : `Show all ${readings.length}`}</button>}
          </div>
        </section>
      )}
      <section>
        <div className="list side-links">
          {onClimbs && <button className="li go" onClick={onClimbs}>Browse climbs<Chevron /></button>}
          {account.username
            ? <button className="li go who" onClick={onAccount} title={SYNC_LABEL[account.status]}><span>Account</span><small className={`pair sync-${account.status}`}><span>{account.username}</span>{SYNC_LABEL[account.status] && <span>{SYNC_LABEL[account.status]}</span>}</small><Chevron /></button>
            : <button className="li go sync-signin" onClick={onAccount}>Sign in to sync<Chevron /></button>}
        </div>
      </section>
    </aside>
    </>
  )
}
