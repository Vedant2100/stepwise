import { useEffect, useRef } from 'react'

// The one-minute walkthrough of the demo climb, served with the site.
export default function DemoVideo({ onClose }) {
  const close = useRef(null)
  useEffect(() => {
    close.current?.focus()
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="auth settings" role="dialog" aria-modal="true" aria-labelledby="demo-title" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="auth-card settings-card demo-card">
        <div className="card-head">
          <h1 id="demo-title">Stepwise in a minute</h1>
          <button ref={close} className="icon-btn" onClick={onClose} aria-label="Close video" title="Close (Esc)">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>
        <video className="demo-video" src="/demo.mp4" poster="/demo-poster.jpg" controls autoPlay muted playsInline preload="metadata" />
      </div>
    </div>
  )
}
