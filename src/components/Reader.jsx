import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import TypeMenu from './TypeMenu.jsx'
import { ASK_KEYS } from './AskPanel.jsx'
import { plain } from '../lib/plain.js'
import '../styles/reader.css'

export function ReaderTools({ onStudy, studyLabel = 'Remember it', asking, toggleAsk, paginated = false }) {
  return <>
    {onStudy && <button className="btn ghost sm" onClick={onStudy}>{studyLabel}</button>}
    <button className="btn ghost sm" onClick={toggleAsk} aria-pressed={asking} title={`Ask (${ASK_KEYS})`}>Ask</button>
    <span className={paginated ? 'hide-phone' : undefined}><TypeMenu /></span>
  </>
}

export function IdeaMarker({ index, idea, jump }) {
  return <button className="skim-dot" onClick={() => jump(index)} aria-label={`Idea ${index + 1}: ${plain(idea.name)}`}>{index + 1}</button>
}

const phone = () => typeof matchMedia === 'function' && matchMedia('(max-width: 760px)').matches

// Shared navigation and layout. Source articles can turn pages on phones.
// Chapters scroll so expanding a source never shifts it onto a different page.
export default function Reader({ title, url, ideas, more, onNext, paginated = false, full, paras, opened, onActive, children }) {
  const [active, setActive] = useState(0)
  const [progress, setProgress] = useState(0)
  const [pulling, setPulling] = useState(0)
  const root = useRef(null)
  const end = useRef(null)
  const atEnd = useRef(false)
  const pull = useRef(0)
  const touchY = useRef(null)
  const pageFlow = useRef(null)
  const [paged, setPaged] = useState(() => paginated && phone())
  const [page, setPage] = useState(0)
  const [pages, setPages] = useState(1)
  const [drag, setDrag] = useState(0)
  const [turning, setTurning] = useState('')
  const swipe = useRef(null)
  const [pageW, setPageW] = useState(0)

  useEffect(() => {
    if (!paginated || typeof matchMedia !== 'function') return
    const mq = matchMedia('(max-width: 760px)')
    const on = () => setPaged(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [paginated])

  useLayoutEffect(() => {
    if (!paged || !root.current || !pageFlow.current) return
    const measure = () => {
      const w = root.current.clientWidth
      setPageW(w)
      root.current.style.setProperty('--page-w', `${w}px`)
      root.current.style.setProperty('--page-h', `${pageFlow.current.clientHeight}px`)
      const n = Math.max(1, Math.round((pageFlow.current.scrollWidth + 40) / w))
      setPages(n)
      setPage((p) => Math.min(p, n - 1))
    }
    measure()
    // The column count can change after the first layout (fonts arriving, the idea map
    // settling), which would leave the last page out of reach, so each block's size is
    // watched too, and the count is taken again once the fonts are in.
    const ro = new ResizeObserver(measure)
    ro.observe(root.current)
    ;[...pageFlow.current.querySelectorAll(':scope > *, :scope > * > *')].forEach((el) => ro.observe(el))
    let gone = false
    document.fonts?.ready.then(() => { if (!gone) measure() })
    const mo = new MutationObserver(measure)
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'data-theme'] })
    const imgs = [...pageFlow.current.querySelectorAll('img')]
    imgs.forEach((i) => i.addEventListener('load', measure))
    return () => { gone = true; ro.disconnect(); mo.disconnect(); imgs.forEach((i) => i.removeEventListener('load', measure)) }
  }, [paged, full, opened, paras, ideas])

  const [leaf, setLeaf] = useState(null)
  const turn = (d) => {
    const n = page + d
    if (n >= pages) { if (more) onNext(); return }
    if (n < 0) return
    const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
    if (!still) setLeaf({ page, dir: d > 0 ? 'fwd' : 'back', at: Date.now() })
    setTurning(d > 0 ? 'fwd' : 'back')
    setPage(n)
    setTimeout(() => { setTurning(''); setLeaf(null) }, 620)
  }

  useEffect(() => {
    if (!paged || !root.current) return
    setProgress(pages > 1 ? page / (pages - 1) : 1)
    const box = root.current.getBoundingClientRect()
    const t = setTimeout(() => {
      const on = [...root.current.querySelectorAll('[data-idea]')].filter((e) => { const r = e.getBoundingClientRect(); return r.left >= box.left - 4 && r.left < box.right - 4 }).map((e) => +e.dataset.idea)
      if (on.length) setActive(Math.min(...on))
    }, 460)
    return () => clearTimeout(t)
  }, [paged, page, pages])

  useEffect(() => {
    if (!paged) return
    const key = (e) => { if (e.target.closest?.('input, textarea, select')) return; if (e.key === 'ArrowRight') turn(1); if (e.key === 'ArrowLeft') turn(-1) }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })

  const touchStart = (e) => { if (!paged) return; const t = e.touches[0]; swipe.current = { x: t.clientX, y: t.clientY, at: Date.now(), dir: '' } }
  const touchMove = (e) => {
    const s0 = swipe.current
    if (!s0) return
    const t = e.touches[0]
    const dx = t.clientX - s0.x
    const dy = t.clientY - s0.y
    if (!s0.dir && Math.hypot(dx, dy) > 8) s0.dir = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
    if (s0.dir === 'x') setDrag((page === 0 && dx > 0) || (page === pages - 1 && dx < 0 && !more) ? dx / 4 : dx)
  }
  const touchEnd = (e) => {
    const s0 = swipe.current
    swipe.current = null
    setDrag(0)
    if (!s0) return
    const t = e.changedTouches[0]
    const dx = t.clientX - s0.x
    const dy = t.clientY - s0.y
    if (s0.dir === 'x' && Math.abs(dx) > 40) return turn(dx < 0 ? 1 : -1)
    if (Math.abs(dx) < 8 && Math.abs(dy) < 8 && Date.now() - s0.at < 350 && !e.target.closest('button, a, select, input, .im-list li, [role="button"], [data-para]')) {
      const w = root.current.clientWidth
      const d = t.clientX > w * 0.72 ? 1 : t.clientX < w * 0.28 ? -1 : 0
      if (d) turn(d)
    }
  }

  useEffect(() => {
    if (paged) return
    const el = root.current
    const els = [...(el?.querySelectorAll('[data-idea]') ?? [])]
    const io = new IntersectionObserver((entries) => {
      const seen = entries.filter((e) => e.isIntersecting).map((e) => +e.target.dataset.idea)
      if (seen.length) setActive(Math.min(...seen))
    }, { root: el, rootMargin: '-25% 0px -55% 0px' })
    els.forEach((x) => io.observe(x))
    const onScroll = () => setProgress(el.scrollHeight > el.clientHeight ? el.scrollTop / (el.scrollHeight - el.clientHeight) : 1)
    onScroll()
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => { io.disconnect(); el.removeEventListener('scroll', onScroll) }
  }, [ideas, paged])

  useEffect(() => {
    if (!more || !end.current || paged) return
    const io = new IntersectionObserver(([e]) => { atEnd.current = e.intersectionRatio > 0.9; if (!atEnd.current) { pull.current = 0; setPulling(0) } }, { root: root.current, threshold: [0, 0.9, 1] })
    io.observe(end.current)
    const push = (dy) => {
      if (!atEnd.current || dy <= 0) return
      pull.current = Math.min(1, pull.current + dy / 400)
      setPulling(pull.current)
      if (pull.current >= 1) { pull.current = 0; onNext() }
    }
    const el = root.current
    const onWheel = (e) => push(e.deltaY)
    const onStart = (e) => { touchY.current = e.touches[0].clientY }
    const onMove = (e) => { if (touchY.current !== null) { push((touchY.current - e.touches[0].clientY) * 1.5); touchY.current = e.touches[0].clientY } }
    const onKey = (e) => { if (['ArrowDown', 'PageDown', ' '].includes(e.key) && atEnd.current && !e.target.closest?.('input, textarea')) push(200) }
    el.addEventListener('wheel', onWheel, { passive: true })
    el.addEventListener('touchstart', onStart, { passive: true })
    el.addEventListener('touchmove', onMove, { passive: true })
    window.addEventListener('keydown', onKey)
    return () => { io.disconnect(); el.removeEventListener('wheel', onWheel); el.removeEventListener('touchstart', onStart); el.removeEventListener('touchmove', onMove); window.removeEventListener('keydown', onKey) }
  }, [more, onNext, paged])

  const jump = (k) => {
    setActive(k)
    const el = root.current?.querySelector(`[data-idea="${k}"]`)
    if (!el) return
    if (paged) { const box = root.current.getBoundingClientRect(); const r = el.getBoundingClientRect(); setPage(Math.max(0, Math.min(pages - 1, page + Math.floor((r.left - box.left) / box.width)))) }
    else el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'center' })
  }
  useEffect(() => { onActive?.(active) }, [onActive, active])
  const flowInner = children({ active, jump, paged, end, pulling, heading: <h1>{title}</h1> })

  return (
    <div className={`skim${paged ? ' paged' : ''}`} data-source={url || undefined}>
      <div className="skim-progress" aria-hidden="true"><i style={{ transform: `scaleX(${progress})` }} /></div>
      <article className={`skim-reader${full ? ' full' : ''}`} ref={root} onTouchStart={touchStart} onTouchMove={touchMove} onTouchEnd={touchEnd}>
        <div className={`skim-flow${turning ? ` turning ${turning}` : ''}`} ref={pageFlow} style={paged ? { transform: `translateX(${-page * pageW + drag}px)`, transition: drag || leaf ? 'none' : undefined } : undefined}>
        {flowInner}
        </div>
        {leaf && (
          <div className={`leaf ${leaf.dir}`} aria-hidden="true" key={leaf.at}>
            <div className="skim-flow leaf-flow" style={{ transform: `translateX(${-leaf.page * pageW}px)` }}>{flowInner}</div>
          </div>
        )}
      </article>
      {paged && (
        <div className="page-bar">
          <TypeMenu up />
          <span className="page-count" aria-live="polite">{page + 1} / {pages}</span>
          <span className="page-turns">
            <button onClick={() => turn(-1)} disabled={page === 0} aria-label="Previous page">‹</button>
            <button onClick={() => turn(1)} disabled={page === pages - 1 && !more} aria-label="Next page">›</button>
          </span>
        </div>
      )}
    </div>
  )
}
