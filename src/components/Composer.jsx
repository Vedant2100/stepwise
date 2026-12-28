import { BOOK_MAX } from '../lib/book.js'
import { useEffect, useRef, useState } from 'react'

import { STARTER_LABELS } from '../lib/starters.js'
import { droppedLinks, readFile } from '../lib/ingest.js'
import { matchCommands } from '../lib/commands.js'

// What + offers next to the box. The box itself is for naming a goal.
const FEATURES = [
  { cmd: 'import', label: 'Import from GitHub', hint: 'Paste a GitHub repository link', about: 'Exercises from a repository', icon: 'M8 17l-5-5 5-5M16 7l5 5-5 5' },
  { cmd: 'read', label: 'Distill a post', hint: 'Paste links to posts, one per line', about: 'Key ideas, then quick checks', icon: 'M5 4h10l4 4v12H5zM9 12h6M9 16h4' },
  { cmd: 'climb', label: 'Climb from posts', hint: 'Paste links, then say what you want to learn', about: 'A practice climb built from posts', icon: 'M4 18h4v-4h4v-4h4V6h4' },
  { cmd: 'overview', label: 'Big picture', hint: 'Paste links to several posts to merge them by idea', about: 'One map across several posts', icon: 'M12 4v4M12 16v4M4 12h4M16 12h4M12 12m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0' },
  { cmd: 'notes', label: 'Add your notes', hint: 'Paste your notes, or attach a file', about: 'Practice from what you wrote', icon: 'M4 20h4L18 10l-4-4L4 16zM13 7l4 4' },
]
const MenuIcon = ({ d }) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
import { CrossIcon, FileIcon } from './Icons.jsx'

export default function Composer({ busy, source, setSource, onSend, onStarter, onCancel, starters, hasTracks, placeholder, sourceMax, centered, cancelButton = true, features = false, palette = false }) {
  const [text, setText] = useState('')
  const [mode, setMode] = useState(null)
  const feature = FEATURES.find((f) => f.cmd === mode)
  const pickMode = (cmd) => { setMode((m) => (m === cmd ? null : cmd)); setTimeout(() => box.current?.focus()) }
  const [error, setError] = useState('')
  const [reading, setReading] = useState(null)
  const [note, setNote] = useState('')
  const file = useRef(null)
  const box = useRef(null)
  const [pick, setPick] = useState(0)
  // Where the box takes a new goal, + opens a menu of what else you can bring in.
  const [addMenu, setAddMenu] = useState(false)
  const addRef = useRef(null)
  useEffect(() => {
    if (!addMenu) return
    const off = (e) => { if (!addRef.current?.contains(e.target)) setAddMenu(false) }
    const esc = (e) => { if (e.key === 'Escape') setAddMenu(false) }
    document.addEventListener('pointerdown', off)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('pointerdown', off); document.removeEventListener('keydown', esc) }
  }, [addMenu])
  // On a computer, away from Home, the box is a command menu: hidden until ⌘K, / or Quick add in the bar opens it.
  const [open, setOpen] = useState(false)
  const showing = !palette || open || Boolean(error || note || reading || source || mode)
  const close = () => { setOpen(false); box.current?.blur() }
  useEffect(() => {
    if (!palette) return
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen(true); setTimeout(() => box.current?.focus()) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [palette])
  useEffect(() => {
    const onOpen = () => { setOpen(true); setTimeout(() => box.current?.focus()) }
    window.addEventListener('stepwise:palette', onOpen)
    return () => window.removeEventListener('stepwise:palette', onOpen)
  }, [])
  useEffect(() => {
    const open = (e) => {
      const m = String(e.detail ?? '').match(/^\/([a-z]+) $/)
      if (m && FEATURES.some((f) => f.cmd === m[1])) { setMode(m[1]); setText('') } else setText(e.detail ?? '')
      setPick(0)
      setOpen(true)
      setTimeout(() => box.current?.focus())
    }
    window.addEventListener('stepwise:compose', open)
    return () => window.removeEventListener('stepwise:compose', open)
  }, [])
  const menu = matchCommands(text, hasTracks)
  const choose = (c) => {
    setPick(0)
    if (!c.args) { setText(''); onSend(`/${c.name}`); if (palette) close(); return }
    setText(`/${c.name} `)
    box.current?.focus()
  }

  function submit(e) {
    e?.preventDefault()
    const t = text.trim()
    if (busy || !(t || (mode === 'notes' && source))) return
    setText('')
    if (box.current) box.current.style.height = ''
    if (mode) { setMode(null); onSend(`/${mode}${t ? ` ${t}` : ''}`) } else onSend(t)
    if (palette) close()
  }

  function joined(parts) {
    const text = parts.length > 1 ? parts.map((p) => `${p.name}:\n${p.text}`).join('\n\n') : parts[0].text
    return { name: parts.map((p) => p.name).join(' and '), text: text.slice(0, BOOK_MAX), long: text.length > sourceMax, parts: parts.map(({ name, text }) => ({ name, text })) }
  }

  async function attach(f) {
    setError('')
    setNote('')
    setReading({ name: f.name || 'your image', pct: 0, where: '' })
    try {
      const doc = await readFile(f, (pct, where) => setReading({ name: f.name, pct, where }))
      setSource((had) => joined([...(had?.parts ?? (had ? [had] : [])), { name: doc.title, text: doc.text }]))
      if (doc.text.length > BOOK_MAX) setNote(`${doc.title} is past the 300-page limit, so Stepwise uses its first ${Math.round((BOOK_MAX / doc.text.length) * 100)}%. Attach the part you care about to use that instead.`)
    } catch (e) {
      setError(e.status === 401 ? 'Access code required.' : e.message || `Couldn’t read ${f.name}.`)
    }
    setReading(null)
  }

  async function dropped(e) {
    const files = [...(e.clipboardData ?? e.dataTransfer).files]
    if (!files.length && e.dataTransfer) {
      const urls = droppedLinks(e.dataTransfer)
      if (!urls.length) return
      e.preventDefault()
      setText((t) => [t.trim(), ...urls].filter(Boolean).join('\n'))
      setTimeout(() => box.current?.focus())
      return
    }
    if (!files.length) return
    e.preventDefault()
    for (const f of files) await attach(f)
  }

  return (
    <>
    {palette && showing && <div className="palette-scrim" onClick={close} aria-hidden="true" />}
    <form className={`composer${centered ? ' centered' : ''}${palette ? ' palette' : ''}${palette && !showing ? ' closed' : ''}`} onSubmit={submit} onDrop={dropped} onDragOver={(e) => e.preventDefault()}>
      {reading && (
        <div className="pkg reading-file" role="status">
          <span>Reading <b>{reading.name}</b>{reading.where && <> {reading.where}</>}</span>
          <b className="reading-pct">{Math.round(reading.pct * 100)}%</b>
          <span className="reading-bar" aria-hidden="true"><i style={{ width: `${Math.max(4, reading.pct * 100)}%` }} /></span>
        </div>
      )}
      {source && (
        <div className="files" aria-label="Attached files">
          {(source.parts ?? [source]).map((p, k) => (
            <span key={k} className="file-chip" title={`${p.text.length.toLocaleString()} characters`}>
              <FileIcon /><span className="file-name">{p.name}</span>
              <button type="button" onClick={() => setSource((had) => { const parts = (had.parts ?? [had]).filter((_, i) => i !== k); return parts.length ? joined(parts) : null })} aria-label={`Remove ${p.name}`}><CrossIcon /></button>
            </span>
          ))}
        </div>
      )}
      {feature && (
        <div className="files" aria-label="What the box is for">
          <span className="file-chip mode-chip">
            <span className="file-name">{feature.label}</span>
            <button type="button" onClick={() => { setMode(null); box.current?.focus() }} aria-label={`Clear ${feature.label}`}><CrossIcon /></button>
          </span>
        </div>
      )}
      {error && <div className="pkg pkg-error" role="alert"><span>{error}</span><button type="button" className="icon-btn" onClick={() => setError('')} aria-label="Dismiss" title="Dismiss"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button></div>}
      {note && !error && <div className="pkg"><span>{note}</span><button type="button" className="btn ghost sm" onClick={() => setNote('')}>OK</button></div>}
      {menu.length > 0 && (
        <ul className="cmd-menu" role="listbox" aria-label="Commands">
          {menu.map((c, k) => (
            <li key={c.name} role="option" aria-selected={k === Math.min(pick, menu.length - 1)}>
              <button type="button" onMouseDown={(e) => { e.preventDefault(); choose(c) }} onMouseEnter={() => setPick(k)}>
                <b>/{c.name}</b>{c.args && <span className="cmd-args">{c.args}</span>}<small>{c.hint}</small>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="cbar">
        <span className="add-wrap" ref={addRef}>
        <button type="button" className="btn ghost att" onClick={() => (features ? setAddMenu((o) => !o) : file.current.click())} aria-expanded={features ? addMenu : undefined} aria-haspopup={features ? 'menu' : undefined} title={features ? 'Import' : 'Attach a PDF, Word file, notes, an image, or a list of links (a text file or exported bookmarks)'} aria-label={features ? 'Import' : 'Attach notes'}>+</button>
        {features && addMenu && (
          <div className="add-menu" role="menu" aria-label="Import">
            {FEATURES.map((f) => (
              <button key={f.cmd} type="button" role="menuitem" aria-pressed={mode === f.cmd} disabled={busy} onClick={() => { setAddMenu(false); pickMode(f.cmd) }}><MenuIcon d={f.icon} /><span><b>{f.label}</b><small>{f.about}</small></span></button>
            ))}
            <button type="button" role="menuitem" onClick={() => { setAddMenu(false); file.current.click() }}><MenuIcon d="M20 12l-8 8a5 5 0 0 1-7-7l9-9a3.5 3.5 0 0 1 5 5l-9 9a2 2 0 0 1-3-3l8-8" /><span><b>Attach a file</b><small>PDF, Word, text or an image</small></span></button>
          </div>
        )}
        </span>
        <input ref={file} type="file" accept=".pdf,.docx,.txt,.md,.csv,.html,.htm,image/*,text/plain,text/markdown,text/html,application/pdf" multiple hidden onChange={async (e) => { const files = [...e.target.files]; e.target.value = ''; for (const f of files) await attach(f) }} />
        <textarea
          ref={box}
          rows={1}
          onPaste={dropped}
          value={text}
          placeholder={feature ? feature.hint : source ? 'Say what you want to do with it' : placeholder ?? (innerWidth < 600 ? (hasTracks ? 'Add a goal or a change' : 'Name a goal') : hasTracks ? 'Add a goal, notes or links, or say what to change' : 'e.g. Understand how transformers use attention')}
          onChange={(e) => {
            setText(e.target.value)
            if (error) setError('')
            e.target.style.height = 'auto'
            e.target.style.height = `${Math.min(180, e.target.scrollHeight)}px`
          }}
          onKeyDown={(e) => {
            if (menu.length) {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setPick((n) => (n + (e.key === 'ArrowDown' ? 1 : menu.length - 1)) % menu.length); return }
              if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) { e.preventDefault(); choose(menu[Math.min(pick, menu.length - 1)]); return }
              if (e.key === 'Escape') { setText(''); return }
            }
            if (e.key === 'Enter' && !e.shiftKey) submit(e)
            if (e.key === 'Escape' && mode) { setMode(null); return }
            if (e.key === 'Escape' && palette) { close(); return }
            if (e.key === 'Escape' && onCancel) onCancel()
          }}
          aria-autocomplete="list"
          aria-expanded={menu.length > 0}
          aria-label="Message"
        />
        {onCancel && cancelButton && <button type="button" className="btn ghost" onClick={onCancel}>Cancel</button>}
        {(() => {
          const label = feature ? 'Go' : hasTracks ? 'Add' : 'Start'
          // On New goal the bar ends in a round send arrow; elsewhere the button keeps its word.
          return (
            <button className="btn" disabled={Boolean(busy || reading) || !(text.trim() || (mode === 'notes' && source))} aria-label={centered ? label : undefined} title={centered ? label : undefined}>
              {centered ? <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6" /></svg> : label}
            </button>
          )
        })()}
      </div>
      {centered && starters.length > 0 && (
        <div className="examples" aria-label="Ready-made climbs">
          {starters.map((e) => <button key={e} type="button" className="pick" onClick={() => onStarter(e)} disabled={busy} title={e}>{STARTER_LABELS[e]}</button>)}
        </div>
      )}
    </form>
    </>
  )
}
