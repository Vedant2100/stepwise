import { BOOK_MAX } from '../lib/book.js'
import { useEffect, useRef, useState } from 'react'

import { STARTER_LABELS } from '../lib/starters.js'
import { droppedLinks, readFile } from '../lib/ingest.js'
import { matchCommands } from '../lib/commands.js'
import { usePhone } from '../lib/usePhone.js'

const FEATURES = [
  { cmd: 'read', label: 'Read posts', hint: 'Paste links to posts, one per line' },
  { cmd: 'overview', label: 'Big picture', hint: 'Paste links to several posts to merge them by idea' },
  { cmd: 'climb', label: 'Climb from posts', hint: 'Paste links, then say what you want to learn' },
  { cmd: 'notes', label: 'Your notes', hint: 'Paste your notes, or attach a file with +' },
  { cmd: 'import', label: 'Import from GitHub', hint: 'Paste a GitHub repository link' },
]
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
  // The empty box cycles through what it can take, so people learn they can paste a blog link or a GitHub repo, not only type.
  const hints = Array.isArray(placeholder) ? placeholder : null
  const [hintAt, setHintAt] = useState(0)
  useEffect(() => {
    if (!hints || text) return
    const t = setInterval(() => setHintAt((i) => (i + 1) % hints.length), 3200)
    return () => clearInterval(t)
  }, [hints?.length, text]) // eslint-disable-line react-hooks/exhaustive-deps
  // On a phone, + opens a menu of what you can add, in place of the row of chips under the bar.
  const phone = usePhone()
  const [addMenu, setAddMenu] = useState(false)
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
      setError(e.status === 401 ? 'Reading images needs an access code. Add one in Settings.' : e.message || `Couldn’t read ${f.name}.`)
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
      {error && <div className="pkg pkg-error" role="alert"><span>{error}</span><button type="button" className="btn ghost sm" onClick={() => setError('')}>Dismiss</button></div>}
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
        <button type="button" className="btn ghost att" onClick={() => (phone && features ? setAddMenu((o) => !o) : file.current.click())} aria-expanded={phone && features ? addMenu : undefined} title="Attach a PDF, Word file, notes, an image, or a list of links (a text file or exported bookmarks)" aria-label="Attach notes">+</button>
        {phone && features && addMenu && (
          <div className="add-menu" role="menu" aria-label="Add">
            <button type="button" role="menuitem" onClick={() => { setAddMenu(false); file.current.click() }}>Attach a file</button>
            {FEATURES.map((f) => (
              <button key={f.cmd} type="button" role="menuitem" aria-pressed={mode === f.cmd} disabled={busy} onClick={() => { setAddMenu(false); pickMode(f.cmd) }}>{f.label}<small>{f.hint}</small></button>
            ))}
          </div>
        )}
        <input ref={file} type="file" accept=".pdf,.docx,.txt,.md,.csv,.html,.htm,image/*,text/plain,text/markdown,text/html,application/pdf" multiple hidden onChange={async (e) => { const files = [...e.target.files]; e.target.value = ''; for (const f of files) await attach(f) }} />
        <textarea
          ref={box}
          rows={1}
          onPaste={dropped}
          value={text}
          placeholder={feature ? feature.hint : source ? 'Say what you want to do with it' : hints ? hints[hintAt % hints.length] : placeholder ?? (innerWidth < 600 ? (hasTracks ? 'Add a goal or a change' : 'Name a goal') : hasTracks ? 'Add a goal, notes or links, or say what to change' : 'e.g. Understand how transformers use attention')}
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
        <button className="btn" disabled={Boolean(busy || reading) || !(text.trim() || (mode === 'notes' && source))}>{feature ? 'Go' : hasTracks ? 'Add' : 'Start'}</button>
      </div>
      {features && !phone && (
        <div className="features" role="group" aria-label="What Stepwise can do">
          {FEATURES.map((f) => (
            <button key={f.cmd} type="button" className="feature" aria-pressed={mode === f.cmd} onClick={() => pickMode(f.cmd)} disabled={busy} title={f.hint}>{f.label}</button>
          ))}
          <a className="feature agent-link" href="/mcp" title="Use Stepwise from Claude, ChatGPT, Cursor or another agent">Connect your AI</a>
        </div>
      )}
      {centered && starters.length > 0 && (
        <div className="examples" aria-label="Ready-made climbs">
          {starters.map((e) => <button key={e} type="button" className="pick" onClick={() => onStarter(e)} disabled={busy} title={e}>{STARTER_LABELS[e]}</button>)}
        </div>
      )}
      {palette && <p className="palette-hint" aria-hidden="true">Enter to add · / for commands · Esc to close</p>}
    </form>
    </>
  )
}
