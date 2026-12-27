import { useEffect } from 'react'
import { Mark } from './Icons.jsx'

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const listed = (names) => (names.length <= 3 ? names.join(', ') : `${names.slice(0, 3).join(', ')} and ${plural(names.length - 3, 'more', 'more')}`)

// Confirm a role handed over by another app before anything is added.
export default function PrepSheet({ summary, local, onAdd, onClose }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  const from = summary.company && summary.source ? `${summary.company}, sent from ${summary.source}` : summary.company || (summary.source && `Sent from ${summary.source}`)
  return (
    <div className="auth" role="dialog" aria-modal="true" aria-labelledby="prep-title" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="auth-card oauth-consent prep-card">
        <Mark size={44} />
        <h1 id="prep-title">Prep for {summary.title}</h1>
        {from && <p className="why">{from}</p>}
        <p>Stepwise will add</p>
        <ul>
          {summary.gaps.length > 0 && <li>{plural(summary.gaps.length, 'skill gap')} to close: {listed(summary.gaps)}</li>}
          {summary.stage && <li>A {summary.stage} interview round with {plural(summary.questions, 'question')}</li>}
        </ul>
        {local && <p className="prep-local">It stays on this computer.</p>}
        <button className="btn" autoFocus onClick={onAdd}>Add to Stepwise</button>
        <button className="btn ghost" onClick={onClose}>Not now</button>
      </div>
    </div>
  )
}
