import { createContext, useContext, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import Markdown from 'react-markdown'
import gfm from 'remark-gfm'
import { hideSources } from '../lib/brief.js'

let math = null
const MATH = /\$[^$\n]+\$|\$\$|\\\(|\\\[/
// A picture in step text is a figure: the image on a light card (figures are
// drawn for a white page) with its alt text as the caption. Spans keep it valid
// inside the paragraph Markdown wraps it in. Figures sit in narrow columns, so a
// click opens the picture full size in a dialog (Esc or a click closes it).
function Figure({ src, alt }) {
  const [big, setBig] = useState(false)
  const box = useRef(null)
  useEffect(() => { if (big) box.current?.showModal?.() }, [big])
  return (
    <span className="md-fig" role="figure" aria-label={alt || undefined}>
      <button type="button" className="md-fig-open" onClick={() => setBig(true)} aria-label={alt ? `Enlarge: ${alt}` : 'Enlarge the figure'}>
        <img src={src} alt={alt || ''} loading="lazy" />
      </button>
      {alt && <span className="md-cap">{alt}</span>}
      {big && createPortal(
        <dialog ref={box} className="fig-big" aria-label={alt || 'Figure'} onClose={() => setBig(false)} onClick={() => box.current?.close()}>
          <img src={src} alt={alt || ''} />
          {alt && <p>{alt}</p>}
        </dialog>, document.body)}
    </span>
  )
}
const img = ({ src, alt }) => <Figure src={src} alt={alt} />

// The app's theme: a chosen light or dark on <html data-theme>, else the
// device's. Diagrams are drawn in matching colors and redrawn when it changes.
const darkNow = () => {
  const t = document.documentElement.dataset.theme
  return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches
}
function watchTheme(f) {
  const mo = new MutationObserver(f)
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  const mq = matchMedia('(prefers-color-scheme: dark)')
  mq.addEventListener('change', f)
  return () => { mo.disconnect(); mq.removeEventListener('change', f) }
}
const useDark = () => useSyncExternalStore(watchTheme, darkNow, () => false)

// A ```mermaid fence is a diagram. The renderer loads only when a step has
// one, in strict mode so diagram text can't run script or load anything. Until
// it is drawn the spot holds a short note; if it can't be drawn, the learner
// sees the diagram's source and why, never an empty box.
let mermaid = null
const loadMermaid = () => (mermaid ??= import('mermaid').then((m) => {
  m.default.initialize({ startOnLoad: false, securityLevel: 'strict' })
  return m.default
}, (e) => { mermaid = null; throw e }))

function Diagram({ code }) {
  const dark = useDark()
  const id = `md-mermaid-${useId().replace(/[^a-zA-Z0-9]/g, '')}`
  const [out, setOut] = useState(null)
  useEffect(() => {
    let live = true
    loadMermaid()
      .then((m) => m.render(`${id}-${dark ? 'd' : 'l'}`, code, { config: { theme: dark ? 'dark' : 'neutral', themeVariables: { lineColor: dark ? '#9c9c9c' : '#6e6e6e', xyChart: { backgroundColor: 'transparent', titleColor: dark ? '#ededed' : '#1c1c1c', xAxisTitleColor: dark ? '#b5b5b5' : '#555555', yAxisTitleColor: dark ? '#b5b5b5' : '#555555', xAxisLineColor: dark ? '#9c9c9c' : '#6e6e6e', yAxisLineColor: dark ? '#9c9c9c' : '#6e6e6e', plotColorPalette: dark ? '#ececec, #9c9c9c, #6a6a6a' : '#1c1c1c, #6e6e6e, #a6a6a6' } } } }))
      .then((r) => live && setOut({ svg: r.svg }), (e) => live && setOut({ error: String(e?.message || 'the diagram renderer did not load').split('\n')[0] }))
    return () => { live = false }
  }, [code, dark, id])
  if (out?.svg) return <div className="md-mermaid" dangerouslySetInnerHTML={{ __html: out.svg }} />
  if (out?.error) {
    // A diagram Stepwise wrote itself (it opens with its own settings line) falls
    // back to its parts as a plain list, never to its code.
    const parts = code.startsWith('%%{init') ? [...code.replace(/^%%\{.*?\}%%/s, '').matchAll(/"`?([^"`]+)`?"/g)].map((m) => m[1]).filter((t) => !/^[\d.]+$/.test(t)) : null
    if (parts?.length) {
      return (
        <div className="md-mermaid failed">
          <p className="md-note">This diagram couldn’t be drawn, so here are its parts.</p>
          <ul>{parts.map((t, i) => <li key={i}><Md inline>{t}</Md></li>)}</ul>
        </div>
      )
    }
    return (
      <div className="md-mermaid failed">
        <pre><code>{code}</code></pre>
        <p className="md-note">This diagram couldn’t be drawn, so here is its source.</p>
      </div>
    )
  }
  return <div className="md-mermaid wait" aria-busy="true"><p className="md-note">Drawing the diagram…</p></div>
}

// Fenced code stays a code block; a mermaid fence becomes a diagram.
function pre({ node, ...rest }) {
  const code = node?.children?.[0]
  const lang = code?.tagName === 'code' ? [].concat(code.properties?.className ?? []) : []
  if (lang.includes('language-mermaid')) return <Diagram code={code.children.map((c) => c.value ?? '').join('').replace(/\n$/, '')} />
  return <pre {...rest} />
}
const figures = { img, pre }
const unwrap = { p: ({ children }) => children, img, pre }

// Model text arrives as Markdown (bold, links, code, TeX, tables, diagrams). Render it everywhere
// so no literal ** or [label](url) reaches the screen. `inline` drops the outer
// paragraph for spots inside a sentence, a label or a list item. Text with TeX
// stays hidden for the moment the math renderer takes to load, so raw $x_0$
// never flashes; if the renderer fails to load, the text shows as written.
// Step text (a workspace's exercise, a Quick reps card) hides its source and recording lines. Chat messages,
// Ask answers and posts are shown exactly as written, so only text inside a StepText provider is filtered.
export const StepText = createContext(false)
export default function Md({ children: raw, inline = false }) {
  const step = useContext(StepText)
  const children = step ? hideSources(raw) : raw
  const [plugins, setPlugins] = useState(null)
  const needs = typeof children === 'string' && MATH.test(children)
  useEffect(() => {
    if (!needs || plugins) return
    ;(math ??= Promise.all([import('remark-math'), import('rehype-katex'), import('katex/dist/katex.min.css')])
      .then(([r, k]) => ({ remark: [r.default], rehype: [k.default] }))
      .catch(() => ({ remark: [], rehype: [] }))).then(setPlugins)
  }, [needs, plugins])
  const md = (
    <Markdown remarkPlugins={[gfm, ...(plugins?.remark ?? [])]} rehypePlugins={plugins?.rehype} components={inline ? unwrap : figures}>
      {children}
    </Markdown>
  )
  if (needs && !plugins) return inline ? <span className="md-wait">{md}</span> : <div className="md-wait">{md}</div>
  return md
}
