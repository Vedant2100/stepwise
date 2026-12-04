import { Fragment, useEffect, useRef, useState } from 'react'
import { marksIn } from '../lib/ingestion.js'

// Skim the post itself. The key sentences stay in full ink and the rest goes soft, so the eye lands
// on what matters. A spine runs down the left margin through each main idea, sidenotes in the right
// margin name each idea and how it connects, and the idea you're reading lights up. Scroll on past
// the end to go to the next post.
export default function SkimView({ title, url, paras, ideas, flow, highlights, more, onStudy, onNext }) {
  const [active, setActive] = useState(0)
  const [progress, setProgress] = useState(0)
  const [pulling, setPulling] = useState(0)
  const root = useRef(null)
  const end = useRef(null)
  const atEnd = useRef(false)
  const pull = useRef(0)
  const touchY = useRef(null)

  useEffect(() => {
    const el = root.current
    const els = [...(el?.querySelectorAll('[data-idea]') ?? [])]
    const io = new IntersectionObserver((entries) => {
      const seen = entries.filter((e) => e.isIntersecting).map((e) => +e.target.dataset.idea)
      if (seen.length) setActive(Math.min(...seen))
    }, { root: el, rootMargin: '-25% 0px -55% 0px' })
    els.forEach((x) => io.observe(x))
    const onScroll = () => setProgress(el.scrollHeight > el.clientHeight ? el.scrollTop / (el.scrollHeight - el.clientHeight) : 1)
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => { io.disconnect(); el.removeEventListener('scroll', onScroll) }
  }, [ideas])

  // Past the end: keep scrolling (wheel, swipe or arrow keys) to go to the next post.
  useEffect(() => {
    if (!more || !end.current) return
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
  }, [more, onNext])

  const nameAt = new Map(ideas.map((x, k) => [x.name, k]))
  const links = flow.map((l) => ({ ...l, a: nameAt.get(l.from), b: nameAt.get(l.to) })).filter((l) => l.a !== undefined && l.b !== undefined)
  const first = Math.min(...ideas.map((x) => x.para))
  const last = Math.max(...ideas.map((x) => x.para))
  const jump = (k) => { setActive(k); root.current?.querySelector(`[data-idea="${k}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }) }

  return (
    <div className="skim">
      <div className="skim-progress" aria-hidden="true"><i style={{ transform: `scaleX(${progress})` }} /></div>
      <article className="skim-reader" ref={root}>
        <header className="skim-head">
          <h1>{title}</h1>
          <p>{url && <><a href={url} target="_blank" rel="noreferrer">Original post</a><span aria-hidden="true"> · </span></>}{ideas.length} main ideas, marked along the left</p>
        </header>

        {paras.map((raw, idx) => {
          const heading = raw.startsWith('## ')
          const bullet = raw.startsWith('• ')
          const text = heading ? raw.slice(3) : bullet ? raw.slice(2) : raw
          const spans = heading ? [] : marksIn(text, ideas, highlights)
          const here = ideas.map((x, k) => [x, k]).filter(([x]) => x.para === idx)
          const k = here[0]?.[1]
          const onSpine = idx >= first && idx <= last
          let at = 0
          const body = heading ? <h2>{text}</h2> : (
            <p className={bullet ? 'bullet' : ''}>
              {spans.map((s, n) => {
                const before = text.slice(at, s.start)
                at = s.end
                return <Fragment key={n}>{before}<span className={s.idea >= 0 ? 'key' : 'key soft'}>{text.slice(s.start, s.end)}</span></Fragment>
              })}
              {text.slice(at)}
            </p>
          )
          return (
            <div key={idx} className={`skim-row${spans.length || heading || k !== undefined ? '' : ' faint'}${k !== undefined && k === active ? ' active' : ''}${here.length && !spans.some((s) => s.idea >= 0) ? ' whole' : ''}`} {...(k !== undefined && { 'data-idea': k })}>
              <div className={`skim-gutter${onSpine ? ' spine' : ''}${idx === first ? ' top' : ''}${idx === last ? ' bottom' : ''}`}>
                {here.map(([, n]) => <button key={n} className="skim-dot" onClick={() => jump(n)} aria-label={`Idea ${n + 1}: ${ideas[n].name}`}>{n + 1}</button>)}
              </div>
              <div className="skim-text">{body}</div>
              <div className="skim-note">
                {here.map(([x, n]) => (
                  <div key={n}>
                    {links.filter((l) => l.b === n).map((l, m) => <p key={m} className="skim-link">{l.label} <button onClick={() => jump(l.a)}>idea {l.a + 1}</button></p>)}
                    <p className="skim-name">{x.name}</p>
                    <p className="skim-why">{x.takeaway}</p>
                  </div>
                ))}
              </div>
            </div>
          )
        })}

        <div className="skim-end" ref={end}>
          <button className="btn" onClick={onStudy}>Take it in: guess first, then recall</button>
          {more && (
            <div className="skim-next" aria-live="polite">
              <i style={{ transform: `scaleX(${pulling})` }} />
              <button className="btn ghost sm" onClick={onNext}>Next post</button>
              <span>Keep scrolling for the next post</span>
            </div>
          )}
        </div>
      </article>
    </div>
  )
}
