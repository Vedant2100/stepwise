import { useEffect } from 'react'
import { Mark } from './Icons.jsx'

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const listed = (names) => (names.length <= 3 ? names.join(', ') : `${names.slice(0, 3).join(', ')} and ${plural(names.length - 3, 'more', 'more')}`)

// Confirm a role handed over by another app before anything is added.
export default function PrepSheet({ summary, onAdd, onClose }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="auth" role="dialog" aria-modal="true" aria-labelledby="prep-title" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="auth-card oauth-consent prep-card">
        <Mark size={44} />
        <h1 id="prep-title">{summary.company ? `${summary.title} at ${summary.company}` : summary.title}</h1>
        <ul>
          {summary.gaps.length > 0 && <li>{plural(summary.gaps.length, 'skill gap')}: {listed(summary.gaps)}</li>}
          {summary.stage && <li>{summary.stage[0].toUpperCase()}{summary.stage.slice(1)} round: {plural(summary.questions, 'question')}</li>}
        </ul>
        <button className="btn wide" autoFocus onClick={onAdd}>Add</button>
        <button className="btn ghost wide" onClick={onClose}>Not now</button>
      </div>
    </div>
  )
}
