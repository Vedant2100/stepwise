import { useEffect, useRef } from 'react'

// The tour is recorded in both themes; the sheet plays the one that matches the app's theme.
const isDark = () => {
  const t = document.documentElement.dataset.theme
  return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches
}

// The one-minute tour opens in the shared side sheet, like Settings and Goals: the sheet is on screen from the first frame,
// over the same dim, and the video fills its width at the recording's own shape.
export default function DemoVideo({ onClose }) {
  const close = useRef(null)
  const dark = isDark() ? '-dark' : ''
  useEffect(() => {
    close.current?.focus()
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="auth settings watch-sheet" role="dialog" aria-modal="true" aria-labelledby="demo-title" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="auth-card settings-card watch-card">
        <div className="card-head">
          <h1 id="demo-title">Stepwise in a minute</h1>
          <button ref={close} className="icon-btn" onClick={onClose} aria-label="Close video" title="Close (Esc)">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>
        <video className="demo-video" src={`/demo${dark}.mp4`} poster={`/demo-poster${dark}.jpg`} width="1024" height="640" controls autoPlay muted playsInline preload="auto" />
      </div>
    </div>
  )
}
