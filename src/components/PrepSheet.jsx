import { useEffect } from 'react'

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const listed = (names) => (names.length <= 3 ? names.join(', ') : `${names.slice(0, 3).join(', ')} and ${plural(names.length - 3, 'more', 'more')}`)

// Confirm a role handed over by another app before anything is added, in the shared side sheet.
export default function PrepSheet({ summary, onAdd, onClose }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="auth settings" role="dialog" aria-modal="true" aria-labelledby="prep-title" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="auth-card settings-card prep-card">
        <div className="card-head">
          <h1 id="prep-title">{summary.company ? `${summary.title} at ${summary.company}` : summary.title}</h1>
          <button className="icon-btn" onClick={onClose} aria-label="Close" title="Close (Esc)">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>
        <ul className="list">
          {summary.gaps.length > 0 && <li className="li">{plural(summary.gaps.length, 'skill gap')}: {listed(summary.gaps)}</li>}
          {summary.stage && <li className="li">{summary.stage[0].toUpperCase()}{summary.stage.slice(1)} round: {plural(summary.questions, 'question')}</li>}
          <li><button className="li accent" onClick={onAdd}>Add</button></li>
        </ul>
      </div>
    </div>
  )
}
