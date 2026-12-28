import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { askHistory, askPrompt, workOnScreen } from '../lib/ask.js'
import { ask } from '../lib/llm.js'
import { system } from '../lib/prompts.js'
import Md from './Md.jsx'

const SUGGESTED = ['Give me a hint', 'What am I missing?', 'Why is this right?']
export const ASK_KEYS = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘E' : 'Ctrl+E'

// On wider screens the panel sits against the right edge and its left edge drags to resize, like Dia's chat.
const WIDTH_KEY = 'stepwise.askWidth'
const clampWidth = (w) => Math.round(Math.min(Math.max(w, 320), Math.min(760, window.innerWidth - 120)))

export function useAskShortcut(on, toggle) {
  useEffect(() => {
    if (!on) return
    const onKey = (e) => {
      if (e.key.toLowerCase() !== 'e' || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return
      e.preventDefault()
      toggle()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [on, toggle])
}

export default function AskPanel({ track, concept, env, exercise, workRoot, onClose, onAsked, suggested = SUGGESTED, placeholder = 'Ask about your work' }) {
  const [thread, setThread] = useState([])
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [width, setWidth] = useState(() => clampWidth(Number(localStorage.getItem(WIDTH_KEY)) || 420))
  const input = useRef(null)
  const end = useRef(null)

  function drag(e) {
    e.preventDefault()
    const move = (ev) => setWidth(clampWidth(window.innerWidth - ev.clientX - 12))
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      setWidth((w) => { localStorage.setItem(WIDTH_KEY, String(w)); return w })
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  useEffect(() => { input.current?.focus() }, [])
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [thread.length, busy])
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  async function send(question) {
    const text = question.trim()
    if (!text || busy) return
    setBusy(true)
    setError('')
    setQ('')
    try {
      const prompt = askPrompt({ concept, env, exercise, work: workOnScreen(workRoot.current), question: text })
      const r = await ask(system(track), prompt, undefined, askHistory(thread))
      const a = typeof r.answer === 'string' && r.answer.trim() ? r.answer.trim() : 'I couldn’t work that out. Try asking another way.'
      setThread((t) => [...t, { q: text, a }])
      onAsked?.(text, a)
    } catch (e) {
      setError(e.status === 401 ? 'Access code required.' : e.message)
      setQ(text)
    }
    setBusy(false)
  }

  // Rendered at the page root so the workspace's rounded clip never cuts the panel off.
  return createPortal(
    <aside className="ask-panel" role="dialog" aria-label="Ask about this exercise" style={{ '--ask-w': `${width}px` }}>
      <div className="ask-resize" role="separator" aria-orientation="vertical" aria-label="Resize" onPointerDown={drag}
        onKeyDown={(e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { const w = clampWidth(width + (e.key === 'ArrowLeft' ? 24 : -24)); setWidth(w); localStorage.setItem(WIDTH_KEY, String(w)) } }} tabIndex={0} />
      <header>
        <b>Ask</b>
        <button className="icon-btn" onClick={onClose} aria-label="Close Ask" title="Close (Esc)">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
      </header>
      <div className="ask-thread">
        {thread.length === 0 && !busy && (
          <div className="ask-suggest">
            {suggested.map((s) => <button key={s} className="pick" onClick={() => send(s)}>{s}</button>)}
          </div>
        )}
        {thread.map((t, i) => (
          <div key={i} className="ask-turn">
            <p className="ask-q">{t.q}</p>
            <div className="ask-a"><Md>{t.a}</Md></div>
          </div>
        ))}
        {busy && <p className="ask-a dots">Looking at your work</p>}
        {error && <p className="bad">{error}</p>}
        <div ref={end} />
      </div>
      <form className="ask-input" onSubmit={(e) => { e.preventDefault(); send(q) }}>
        <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} aria-label="Your question" />
        <button className="ask-send" disabled={!q.trim() || busy} aria-label="Send" title="Send (Enter)">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6" /></svg>
        </button>
      </form>
    </aside>,
    document.body,
  )
}
