import { Fragment, useEffect, useRef, useState } from 'react'
import { marksIn } from '../lib/ingestion.js'
import IdeaMap from './IdeaMap.jsx'

// Skim the post itself. The key sentences stay in full ink and the rest goes soft, so the eye lands
// on what matters. A spine runs down the left margin through each main idea, sidenotes in the right
// margin name each idea and how it connects, and the idea you're reading lights up. Scroll on past
// the end to go to the next post.
export default function SkimView({ title, url, paras, ideas, flow, highlights, more, goals = [], onAdd, onStudy, onDone, onNext }) {
  const [active, setActive] = useState(0)
  const [progress, setProgress] = useState(0)
  const [pulling, setPulling] = useState(0)
  const [goalId, setGoalId] = useState('')
  const [added, setAdded] = useState('')
  const [full, setFull] = useState(false) // focus shows only key sentences, headings and figures
  const [opened, setOpened] = useState(() => new Set()) // paragraphs or folded runs opened by the reader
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
  const open = (key) => setOpened((o) => new Set(o).add(key))
  const words = (t) => (t.match(/\S+/g) ?? []).length

  // Turn the post into blocks. In focus, a paragraph shows only its key sentences, and runs of
  // paragraphs with nothing key in them fold into one line you can open.
  const blocks = []
  let shown = 0
  let total = 0
  paras.forEach((raw, idx) => {
    const img = raw.match(/^!\[([^\]]*)\]\((\S+)\)$/)
    const heading = raw.startsWith('## ')
    const caption = raw.startsWith('_')
    const bullet = raw.startsWith('• ')
    const text = heading ? raw.slice(3) : bullet ? raw.slice(2) : caption ? raw.slice(1) : raw
    if (!img) total += words(text)
    const spans = heading || img || caption ? [] : marksIn(text, ideas, highlights)
    const here = ideas.map((x, k) => [x, k]).filter(([x]) => x.para === idx)
    const keep = img || heading || caption || spans.length || here.length
    if (!full && !keep && !opened.has(idx)) {
      const prev = blocks.at(-1)
      if (prev?.fold) { prev.idxs.push(idx); prev.words += words(text) } else blocks.push({ fold: true, idxs: [idx], words: words(text) })
      return
    }
    const trimmed = !full && !opened.has(idx) && spans.length > 0
    shown += img ? 0 : trimmed ? spans.reduce((n, sp) => n + words(text.slice(sp.start, sp.end)), 0) : words(text)
    blocks.push({ idx, img, heading, caption, bullet, text, spans, here, trimmed })
  })

  const sentence = (b) => {
    if (b.trimmed) {
      const rest = words(b.text) - b.spans.reduce((n, sp) => n + words(b.text.slice(sp.start, sp.end)), 0)
      return (
        <p className={b.bullet ? 'bullet' : ''}>
          {b.spans.map((sp, n) => <Fragment key={n}>{n > 0 && <span className="skim-gap"> … </span>}<span className={sp.idea >= 0 ? 'key' : 'key soft'}>{b.text.slice(sp.start, sp.end)}</span></Fragment>)}
          {rest > 3 && <button className="skim-more" onClick={() => open(b.idx)}>+{rest} words</button>}
        </p>
      )
    }
    let at = 0
    return (
      <p className={b.bullet ? 'bullet' : ''}>
        {b.spans.map((sp, n) => {
          const before = b.text.slice(at, sp.start)
          at = sp.end
          return <Fragment key={n}>{before}<span className={sp.idea >= 0 ? 'key' : 'key soft'}>{b.text.slice(sp.start, sp.end)}</span></Fragment>
        })}
        {b.text.slice(at)}
      </p>
    )
  }

  return (
    <div className="skim">
      <div className="skim-progress" aria-hidden="true"><i style={{ transform: `scaleX(${progress})` }} /></div>
      <article className={`skim-reader${full ? ' full' : ''}`} ref={root}>
        <header className="skim-head">
          <h1>{title}</h1>
          <p>
            {url && <><a href={url} target="_blank" rel="noreferrer">Original post</a><span aria-hidden="true"> · </span></>}
            {full ? `${total.toLocaleString()} words` : <>You read <b>{shown.toLocaleString()}</b> of {total.toLocaleString()} words</>}
            <span aria-hidden="true"> · </span>
            <button className="skim-toggle" onClick={() => setFull(!full)}>{full ? 'Focus on the key lines' : 'Show the full post'}</button>
          </p>
          <IdeaMap ideas={ideas} links={links} active={active} onPick={jump} />
        </header>

        {blocks.map((b, n) => {
          if (b.fold) {
            return (
              <div key={`f${n}`} className="skim-row fold">
                <div className={`skim-gutter${b.idxs[0] > first && b.idxs[0] < last ? ' spine' : ''}`} />
                <div className="skim-text"><button className="skim-folded" onClick={() => setOpened((o) => { const s = new Set(o); b.idxs.forEach((i) => s.add(i)); return s })}>⋯ {b.words} words of context</button></div>
                <div className="skim-note" />
              </div>
            )
          }
          const k = b.here[0]?.[1]
          const onSpine = b.idx >= first && b.idx <= last
          return (
            <div key={b.idx} className={`skim-row${b.spans.length || b.heading || b.img || b.caption || k !== undefined ? '' : ' faint'}${k !== undefined && k === active ? ' active' : ''}${b.here.length && !b.spans.some((sp) => sp.idea >= 0) ? ' whole' : ''}`} {...(k !== undefined && { 'data-idea': k })}>
              <div className={`skim-gutter${onSpine ? ' spine' : ''}${b.idx === first ? ' top' : ''}${b.idx === last ? ' bottom' : ''}`}>
                {b.here.map(([, m]) => <button key={m} className="skim-dot" onClick={() => jump(m)} aria-label={`Idea ${m + 1}: ${ideas[m].name}`}>{m + 1}</button>)}
              </div>
              <div className="skim-text">
                {b.img ? <figure className="skim-fig"><img src={b.img[2]} alt={b.img[1]} loading="lazy" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.closest('.skim-row').style.display = 'none' }} /></figure>
                  : b.heading ? <h2>{b.text}</h2>
                    : b.caption ? <p className="skim-cap">{b.text}</p>
                      : sentence(b)}
              </div>
              <div className="skim-note">
                {b.here.map(([x, m]) => (
                  <div key={m}>
                    {links.filter((l) => l.b === m).map((l, j) => <p key={j} className="skim-link">{l.label} <button onClick={() => jump(l.a)}>idea {l.a + 1}</button></p>)}
                    <p className="skim-name">{x.name}</p>
                    {m === active && <p className="skim-why">{x.takeaway}</p>}
                  </div>
                ))}
              </div>
            </div>
          )
        })}

        <div className="skim-end" ref={end}>
          <div className="skim-choose">
            <p className="skim-choose-q">Keep this post?</p>
            <div className="skim-choose-row">
              <button className="btn" onClick={onStudy}>Remember it</button>
              {goals.length > 0 && (
                <span className="skim-add">
                  <select value={goalId} onChange={(e) => setGoalId(e.target.value)} aria-label="Goal to add this post to">
                    <option value="">Add to a goal…</option>
                    {goals.map((g) => <option key={g.id} value={g.id}>{g.title}</option>)}
                  </select>
                  <button className="btn ghost" disabled={!goalId} onClick={() => { const t = onAdd?.(goalId); if (t) { setAdded(t); setGoalId('') } }}>Add</button>
                </span>
              )}
              {!more && <button className="btn ghost" onClick={onDone}>Done</button>}
            </div>
            <p className="skim-choose-help" aria-live="polite">{added ? `Added its ${ideas.length} ideas to “${added}”.` : 'Remember it turns it into a climb with a quick guess pass. Either way it stays under Reading.'}</p>
          </div>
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
