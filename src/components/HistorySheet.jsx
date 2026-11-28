import { useEffect, useRef } from 'react'
import FeedItem from './FeedItem.jsx'

// Everything that happened this session, kept out of the way of the work.
export default function HistorySheet({ feed, data, actions, busy, openWs, onClose }) {
  const close = useRef(null)
  const end = useRef(null)
  useEffect(() => {
    close.current?.focus()
    end.current?.scrollIntoView({ block: 'end' })
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="auth settings" role="dialog" onClick={(e) => e.target === e.currentTarget && onClose()} aria-modal="true" aria-labelledby="history-title">
      <div className="auth-card settings-card history-card">
        <div className="card-head">
          <h1 id="history-title">History</h1>
          <button ref={close} className="icon-btn" onClick={onClose} aria-label="Close history" title="Close (Esc)">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>
        {feed.length ? (
          <div className="feed">
            {feed.map((it) => <FeedItem key={it.id} it={it} data={data} actions={actions} busy={busy} openWs={openWs} />)}
            <div ref={end} />
          </div>
        ) : (
          <p className="why">Nothing yet this session.</p>
        )}
      </div>
    </div>
  )
}
