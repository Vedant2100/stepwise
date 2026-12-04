import { useRef, useState } from 'react'

import { STARTER_LABELS } from '../lib/starters.js'
import { readFile } from '../lib/ingest.js'

export default function Composer({ busy, source, setSource, onSend, onStarter, onCancel, starters, hasTracks, placeholder, sourceMax, centered, cancelButton = true }) {
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [reading, setReading] = useState('')
  const file = useRef(null)
  const box = useRef(null)

  function submit(e) {
    e?.preventDefault()
    const t = text.trim()
    if (!t || busy) return
    setText('')
    if (box.current) box.current.style.height = ''
    onSend(t)
  }

  async function attach(f) {
    setError('')
    setReading(f.name || 'your image')
    try {
      const doc = await readFile(f)
      setSource({ name: doc.title, text: doc.text.slice(0, sourceMax) })
    } catch (e) {
      setError(e.status === 401 ? 'Reading images needs an access code. Add one in Settings.' : e.message)
    }
    setReading('')
  }

  function dropped(e) {
    const f = [...(e.clipboardData ?? e.dataTransfer).files][0]
    if (!f) return
    e.preventDefault()
    attach(f)
  }

  return (
    <form className={`composer${centered ? ' centered' : ''}`} onSubmit={submit} onDrop={dropped} onDragOver={(e) => e.preventDefault()}>
      {reading && <div className="pkg">Reading <b>{reading}</b>…</div>}
      {source && (
        <div className="pkg">
          <span><b>{source.name}</b> attached ({source.text.length.toLocaleString()} characters). Now say what you want to be able to do with it.</span>
          <button type="button" className="btn ghost sm" onClick={() => setSource(null)}>Remove</button>
        </div>
      )}
      {error && <div className="pkg">{error}</div>}
      <div className="cbar">
        <button type="button" className="btn ghost att" onClick={() => file.current.click()} title="Attach a PDF, Word file, notes or an image" aria-label="Attach notes">+</button>
        <input ref={file} type="file" accept=".pdf,.docx,.txt,.md,.csv,image/*,text/plain,text/markdown,application/pdf" hidden onChange={(e) => { if (e.target.files[0]) attach(e.target.files[0]); e.target.value = '' }} />
        <textarea
          ref={box}
          rows={1}
          onPaste={dropped}
          value={text}
          placeholder={placeholder ?? (innerWidth < 600 ? (hasTracks ? 'Add a goal or a change' : 'Name a goal') : hasTracks ? 'Add a goal, notes or links, or say what to change' : 'e.g. Understand how transformers use attention')}
          onChange={(e) => {
            setText(e.target.value)
            e.target.style.height = 'auto'
            e.target.style.height = `${Math.min(180, e.target.scrollHeight)}px`
          }}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) submit(e); if (e.key === 'Escape' && onCancel) onCancel() }}
          aria-label="Message"
        />
        {onCancel && cancelButton && <button type="button" className="btn ghost" onClick={onCancel}>Cancel</button>}
        <button className="btn" disabled={busy || reading || !text.trim()}>{hasTracks ? 'Add' : 'Start'}</button>
      </div>
      {centered && starters.length > 0 && (
        <div className="examples" aria-label="Ready-made climbs">
          {starters.map((e) => <button key={e} type="button" className="pick" onClick={() => onStarter(e)} disabled={busy} title={e}>{STARTER_LABELS[e]}</button>)}
        </div>
      )}
    </form>
  )
}
