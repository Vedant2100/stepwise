import { useEffect, useState } from 'react'
import { STARTERS, STARTER_LABELS } from '../lib/starters.js'
import { STARTER_KEY, listClimbs } from '../lib/share.js'
import { Mark } from './Icons.jsx'

const norm = (s = '') => s.toLowerCase()

// Published climbs anyone can start. Featured first (picked by hand), then the rest, best finishers on top.
export default function ClimbsPage() {
  const [climbs, setClimbs] = useState(null)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')

  useEffect(() => {
    document.title = 'Climbs | Stepwise'
    listClimbs().then(setClimbs, (e) => setError(e.message))
  }, [])

  function startFeatured(s) {
    localStorage.setItem(STARTER_KEY, s)
    location.href = '/'
  }

  const hit = (...xs) => !q.trim() || xs.some((x) => norm(x).includes(norm(q.trim())))
  const featured = STARTERS.filter((s) => hit(s, STARTER_LABELS[s]))
  const rest = (climbs ?? []).filter((c) => hit(c.title, c.objective))
  return (
    <div className="shared climbs">
      <a className="brand" href="/home"><Mark /> Stepwise</a>
      <div className="shared-card">
        <h1>Climbs</h1>
        <input className="climbs-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search climbs" aria-label="Search climbs" />
        {featured.length > 0 && (
          <>
            <h2 className="climbs-h">Featured</h2>
            <ul className="climbs-list">
              {featured.map((s) => (
                <li key={s}><button onClick={() => startFeatured(s)}><b>{STARTER_LABELS[s] ?? s}</b><span>{s}</span></button></li>
              ))}
            </ul>
          </>
        )}
        <h2 className="climbs-h">From learners</h2>
        {error ? <p className="why" role="alert">{error}</p>
          : !climbs ? <p className="why">Loading…</p>
          : !rest.length ? <p className="why">{q ? 'No climbs match.' : 'None yet. Share a climb and tick “List it on the Climbs page”.'}</p>
          : (
            <ul className="climbs-list">
              {rest.map((c) => (
                <li key={c.id}>
                  <a href={`/c/${c.id}`}>
                    <b>{c.title}</b>
                    <span>{c.steps} steps</span>
                    <span className="climbs-stat" aria-label={`${c.started} started, ${c.finished} finished`}>{c.started} started, {c.finished} finished</span>
                  </a>
                </li>
              ))}
            </ul>
          )}
      </div>
    </div>
  )
}
