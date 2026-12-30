import { useEffect, useRef, useState } from 'react'
import { canPublish, createLink } from '../lib/share.js'
import { isMastered } from '../lib/learner.js'
import { plain } from '../lib/plain.js'
import { ShareIcon } from './Icons.jsx'

// Sharing a climb opens in the shared side sheet, like Settings: a title with its close icon,
// one plain line on what the link shows, a switch to list it on the Climbs page, and one action row.
export default function ShareDialog({ track, onClose }) {
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const [publish, setPublish] = useState(false)
  const listable = canPublish(track)
  const close = useRef(null)
  const linkRef = useRef(null)
  const done = track.concepts.filter(isMastered).length

  useEffect(() => {
    close.current?.focus()
    const esc = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])

  async function make() {
    setBusy(true)
    setError('')
    try {
      setUrl(await createLink(track, { publish: listable && publish }))
      setTimeout(() => linkRef.current?.focus())
    } catch (e) {
      setError(e.message)
    }
    setBusy(false)
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
    } catch {
      setError('Couldn’t copy. Select the link and copy it yourself.')
    }
  }

  const text = `I’m climbing “${plain(track.title)}” on Stepwise: ${done} of ${track.concepts.length} concepts mastered.`
  return (
    <div className="auth settings" role="dialog" aria-modal="true" aria-labelledby="share-title" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="auth-card settings-card share-card">
        <div className="card-head">
          <h1 id="share-title">Share this climb</h1>
          <button ref={close} className="icon-btn" onClick={onClose} aria-label="Close sharing" title="Close (Esc)">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>
        <p className="share-note">Anyone with the link sees the steps and how far you’ve climbed, and can start their own copy. Your notes and answers stay private.</p>
        {error && <p className="share-error" role="alert">{error}</p>}
        {url ? (
          <div className="list">
            <input ref={linkRef} className="li share-url" value={url} readOnly onFocus={(e) => e.target.select()} aria-label="Link to this climb" />
            <div className="share-actions">
              <button className="li accent" onClick={copy}>{copied ? 'Copied' : 'Copy link'}</button>
              {navigator.share && <button className="icon-btn share-native" onClick={() => navigator.share({ title: track.title, text, url }).catch(() => {})} aria-label="Share with another app" title="Share with another app"><ShareIcon /></button>}
            </div>
          </div>
        ) : (
          <div className="list">
            {listable && (
              <label className="li">
                <span>List it on the Climbs page</span>
                <input type="checkbox" role="switch" className="switch" checked={publish} onChange={(e) => setPublish(e.target.checked)} />
              </label>
            )}
            <button className="li accent" disabled={busy} onClick={make}>{busy ? 'Creating link…' : publish && listable ? 'Publish' : 'Create link'}</button>
          </div>
        )}
      </div>
    </div>
  )
}
