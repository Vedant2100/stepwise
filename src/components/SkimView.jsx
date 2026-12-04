import { Fragment, useEffect, useRef, useState } from 'react'
import { marksIn } from '../lib/ingestion.js'

// Skim the post itself: every main idea and key sentence highlighted where it is, the rest dimmed,
// and beside it a flow of how the ideas connect. The node for what you're reading lights up as you
// scroll; clicking one jumps to its passage. Scrolling on past the end goes to the next post.
export default function SkimView({ title, url, paras, ideas, flow, highlights, more, onStudy, onNext }) {
  const [active, setActive] = useState(0)
  const [pulling, setPulling] = useState(0) // 0..1, how far past the end you've pushed
  const root = useRef(null)
  const end = useRef(null)
  const atEnd = useRef(false)
  const pull = useRef(0)
  const touchY = useRef(null)

  // Which idea is on screen.
  useEffect(() => {
    const els = [...(root.current?.querySelectorAll('[data-idea]') ?? [])]
    if (!els.length) return
    const io = new IntersectionObserver((entries) => {
      const seen = entries.filter((e) => e.isIntersecting).map((e) => +e.target.dataset.idea)
      if (seen.length) setActive(Math.min(...seen))
    }, { root: root.current, rootMargin: '-30% 0px -55% 0px' })
    els.forEach((el) => io.observe(el))
    return () => io.disconnect()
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

  const jump = (k) => { setActive(k); root.current?.querySelector(`[data-idea="${k}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }) }
  const nameAt = new Map(ideas.map((x, k) => [x.name, k]))
  const links = flow.map((l) => ({ ...l, a: nameAt.get(l.from), b: nameAt.get(l.to) })).filter((l) => l.a !== undefined && l.b !== undefined)
  const into = (k) => links.filter((l) => l.b === k && l.a !== k - 1)
  const between = (k) => links.find((l) => l.a === k && l.b === k + 1)

  return (
    <div className="skim">
      <article className="skim-reader" ref={root}>
        <h1>{title}</h1>
        <p className="ingest-src">{url && <><a href={url} target="_blank" rel="noreferrer">Original post</a> · </>}{ideas.length} main ideas highlighted</p>
        {paras.map((text, idx) => {
          const spans = marksIn(text, ideas, highlights)
          const ideaHere = spans.find((s) => s.idea >= 0)
          const lone = ideas.findIndex((x) => x.para === idx)
          const tag = ideaHere ? ideaHere.idea : !spans.length && lone >= 0 ? lone : -1
          let at = 0
          return (
            <p key={idx} className={spans.length || tag >= 0 ? 'key' : 'dim'} {...(tag >= 0 && { 'data-idea': tag })}>
              {spans.map((s, n) => {
                const before = text.slice(at, s.start)
                at = s.end
                return (
                  <Fragment key={n}>
                    {before}
                    <mark className={s.idea >= 0 ? 'idea' : 'hl'}>{s.idea >= 0 && <span className="skim-num" aria-label={`Idea ${s.idea + 1}`}>{s.idea + 1}</span>}{text.slice(s.start, s.end)}</mark>
                  </Fragment>
                )
              })}
              {text.slice(at)}
            </p>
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

      <aside className="skim-flow" aria-label="How the ideas connect">
        <p className="reps-kind">How it fits together</p>
        <ol>
          {ideas.map((x, k) => (
            <li key={k}>
              {into(k).map((l, n) => <p key={n} className="skim-in">from {l.a + 1}: {l.label}</p>)}
              <button className={`skim-node${k === active ? ' on' : ''}`} onClick={() => jump(k)} aria-current={k === active}>
                <span className="skim-num">{k + 1}</span>
                <span><b>{x.name}</b><small>{x.takeaway}</small></span>
              </button>
              {k < ideas.length - 1 && <div className="skim-arrow"><span aria-hidden="true">↓</span>{between(k)?.label && <em>{between(k).label}</em>}</div>}
            </li>
          ))}
        </ol>
      </aside>
    </div>
  )
}
