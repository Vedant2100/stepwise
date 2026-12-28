import { useEffect, useRef, useState } from 'react'
import { canPublish, createLink } from '../lib/share.js'
import { isMastered } from '../lib/learner.js'
import { plain } from '../lib/plain.js'
import Md from './Md.jsx'

export default function ShareDialog({ track, onClose }) {
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const [publish, setPublish] = useState(false)
  const listable = canPublish(track)
  const first = useRef(null)
  const done = track.concepts.filter(isMastered).length

  useEffect(() => {
    first.current?.focus()
    const esc = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])

  async function make() {
    setBusy(true)
    setError('')
    try {
      setUrl(await createLink(track, { publish: listable && publish }))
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
    <div className="auth" role="dialog" aria-modal="true" aria-labelledby="share-title" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="auth-card">
        <h1 id="share-title">Share this climb</h1>
        <p className="why"><Md inline>{track.title}</Md>: {done} of {track.concepts.length} mastered.</p>
        <p className="share-note">Anyone with the link sees the steps and how far you’ve climbed, and can start their own copy. Your notes, answers and username stay private.</p>
        {error && <p className="bad" role="alert">{error}</p>}
        {url ? (
          <>
            <input className="share-url" value={url} readOnly onFocus={(e) => e.target.select()} aria-label="Link to this climb" />
            <div className="row">
              <button ref={first} className="btn" onClick={copy}>{copied ? 'Copied' : 'Copy link'}</button>
              {navigator.share && <button className="btn ghost" onClick={() => navigator.share({ title: track.title, text, url }).catch(() => {})}>Share…</button>}
            </div>
          </>
        ) : (
          <>
          <label className={`publish${listable ? '' : ' off'}`}>
            <input type="checkbox" checked={listable && publish} disabled={!listable} onChange={(e) => setPublish(e.target.checked)} />
            <span>List it on the <a href="/climbs" target="_blank" rel="noreferrer">Climbs page</a>{listable ? '' : '. Not for climbs built from your own files, notes or resume.'}</span>
          </label>
          <button ref={first} className="btn wide" disabled={busy} onClick={make}>{busy ? 'Creating link…' : publish && listable ? 'Publish' : 'Create link'}</button>
          </>
        )}
        <p className="auth-switch"><button className="link" onClick={onClose}>{url ? 'Done' : 'Cancel'}</button></p>
      </div>
    </div>
  )
}
