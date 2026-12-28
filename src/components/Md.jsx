import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Markdown from 'react-markdown'
import gfm from 'remark-gfm'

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
const figures = { img }
const unwrap = { p: ({ children }) => children, img }

// Model text arrives as Markdown (bold, links, code, TeX). Render it everywhere
// so no literal ** or [label](url) reaches the screen. `inline` drops the outer
// paragraph for spots inside a sentence, a label or a list item. Text with TeX
// stays hidden for the moment the math renderer takes to load, so raw $x_0$
// never flashes; if the renderer fails to load, the text shows as written.
export default function Md({ children, inline = false }) {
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
