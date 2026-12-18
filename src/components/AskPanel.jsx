import { useEffect, useRef, useState } from 'react'
import { askHistory, askPrompt, workOnScreen } from '../lib/ask.js'
import { ask } from '../lib/llm.js'
import { system } from '../lib/prompts.js'
import Md from './Md.jsx'

const SUGGESTED = ['Give me a hint', 'What am I missing?', 'Why is this right?']
export const ASK_KEYS = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘E' : 'Ctrl+E'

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
  const input = useRef(null)
  const end = useRef(null)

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
      setError(e.status === 401 ? 'Asking needs an access code. Add it in Settings.' : e.message)
      setQ(text)
    }
    setBusy(false)
  }

  return (
    <aside className="ask-panel" role="dialog" aria-label="Ask about this exercise">
      <header>
        <b>Ask</b>
        <kbd className="ask-keys">{ASK_KEYS}</kbd>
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
        <button className="btn sm" disabled={!q.trim() || busy}>Ask</button>
      </form>
    </aside>
  )
}
