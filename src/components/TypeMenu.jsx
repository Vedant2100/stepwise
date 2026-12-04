import { useEffect, useState } from 'react'

// Reading settings, Kindle-style: text size, colour and reading font. They live in data.prefs, so
// they follow your account to every device; this menu asks the app to change them.
const PAPERS = [['', 'Auto'], ['light', 'Light'], ['sepia', 'Sepia'], ['dark', 'Dark']]
export const READ_FONTS = {
  literata: ['Literata', '"Literata Variable", Georgia, serif'],
  baskerville: ['Baskerville', '"Libre Baskerville", Baskerville, Georgia, serif'],
  garamond: ['Garamond', '"EB Garamond Variable", Garamond, Georgia, serif'],
  sans: ['Sans', '"Atkinson Hyperlegible Next Variable", system-ui, sans-serif'],
  dyslexic: ['OpenDyslexic', 'OpenDyslexic, "Atkinson Hyperlegible Next Variable", sans-serif'],
}
const BASE = 19

export function applyTextSize(n) {
  const s = document.documentElement.style
  if (n) s.setProperty('--reader-size', `${n}px`)
  else s.removeProperty('--reader-size')
}

export function applyReadFont(font) {
  const s = document.documentElement.style
  if (READ_FONTS[font]) s.setProperty('--read-font', READ_FONTS[font][1])
  else s.removeProperty('--read-font')
}

const cached = () => { try { return JSON.parse(localStorage.getItem('stepwise.prefs') || '{}') } catch { return {} } }
const set = (p) => window.dispatchEvent(new CustomEvent('stepwise:set-prefs', { detail: p }))

export default function TypeMenu({ up = false }) {
  const [open, setOpen] = useState(false)
  const [prefs, setPrefs] = useState(cached)
  const size = prefs.size ?? (matchMedia('(max-width: 760px)').matches ? 18 : BASE)
  const theme = prefs.theme ?? ''
  const font = prefs.font ?? 'literata'

  useEffect(() => {
    const sync = (e) => setPrefs(e.detail)
    window.addEventListener('stepwise:prefs', sync)
    return () => window.removeEventListener('stepwise:prefs', sync)
  }, [])
  useEffect(() => {
    if (!open) return
    const close = (e) => { if (!e.target.closest?.('.type-menu')) setOpen(false) }
    const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false) } }
    document.addEventListener('pointerdown', close)
    window.addEventListener('keydown', esc, true)
    return () => { document.removeEventListener('pointerdown', close); window.removeEventListener('keydown', esc, true) }
  }, [open])

  return (
    <span className={`type-menu${up ? ' up' : ''}`}>
      <button className="type-btn" onClick={() => setOpen(!open)} aria-expanded={open} aria-label="Reading settings">Aa</button>
      {open && (
        <span className="type-pop" role="dialog" aria-label="Reading settings">
          <span className="type-fonts" role="radiogroup" aria-label="Font">
            {Object.entries(READ_FONTS).map(([k, [label, family]]) => (
              <button key={k} role="radio" aria-checked={font === k} className={font === k ? 'on' : ''} onClick={() => set({ font: k })} style={{ fontFamily: family }}>{label}</button>
            ))}
          </span>
          <span className="type-size">
            <button onClick={() => set({ size: Math.max(14, size - 1) })} aria-label="Smaller text" disabled={size <= 14}>A</button>
            <b>{size}</b>
            <button onClick={() => set({ size: Math.min(26, size + 1) })} aria-label="Larger text" disabled={size >= 26}>A</button>
          </span>
          <span className="type-papers" role="radiogroup" aria-label="Colour">
            {PAPERS.map(([v, label]) => <button key={v} role="radio" aria-checked={theme === v} className={`paper-${v || 'auto'}${theme === v ? ' on' : ''}`} onClick={() => set({ theme: v })}>{label}</button>)}
          </span>
        </span>
      )}
    </span>
  )
}
