import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { marksIn } from '../lib/ingestion.js'
import IdeaMap from './IdeaMap.jsx'
import TypeMenu from './TypeMenu.jsx'

const phone = () => typeof matchMedia === 'function' && matchMedia('(max-width: 760px)').matches

// Skim the post itself. The key sentences stay in full ink and the rest goes soft, so the eye lands
// on what matters. A spine runs down the left margin through each main idea, sidenotes in the right
// margin name each idea and how it connects, and the idea you're reading lights up. Scroll on past
// the end to go to the next post. On phones it pages like a book: swipe or tap the edges to turn.


export default function SkimView({ title, url, paras, ideas, flow, highlights, glosses = {}, more, goals = [], onAdd, onStudy, onDone, onNext }) {
  const [active, setActive] = useState(0)
  const [progress, setProgress] = useState(0)
  const [pulling, setPulling] = useState(0)
  const [goalId, setGoalId] = useState('')
  const [added, setAdded] = useState('')
  const [full, setFull] = useState(false) // focus keeps key lines sharp and hazes the rest
  const [openNotes, setOpenNotes] = useState(() => new Set()) // speech bubbles the reader opened by tapping a highlight
  const [opened, setOpened] = useState(() => new Set()) // hazy paragraphs the reader tapped into focus
  const root = useRef(null)
  const end = useRef(null)
  const atEnd = useRef(false)
  const pull = useRef(0)
  const touchY = useRef(null)
  const pageFlow = useRef(null)
  const [paged, setPaged] = useState(phone)
  const [page, setPage] = useState(0)
  const [pages, setPages] = useState(1)
  const [drag, setDrag] = useState(0)
  const [turning, setTurning] = useState('')
  const swipe = useRef(null)
  const lastTap = useRef(null)
  const tapTurn = useRef(null)
  const [pageW, setPageW] = useState(0)

  useEffect(() => {
    if (typeof matchMedia !== 'function') return
    const mq = matchMedia('(max-width: 760px)')
    const on = () => setPaged(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])

  // Pages: the post flows into screen-wide columns; count them whenever the layout changes.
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
    const ro = new ResizeObserver(measure)
    ro.observe(root.current)
    const mo = new MutationObserver(measure)
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'data-theme'] })
    const imgs = [...pageFlow.current.querySelectorAll('img')]
    imgs.forEach((i) => i.addEventListener('load', measure))
    return () => { ro.disconnect(); mo.disconnect(); imgs.forEach((i) => i.removeEventListener('load', measure)) }
  }, [paged, full, opened, paras, ideas])

  // Turning a page, like a book: a copy of the page you're leaving lifts off and flips away over
  // the next one, which is already in place underneath. Reduced motion just switches pages.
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

  // Which idea is on this page, and how far through the post you are.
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
    if (Math.abs(dx) < 8 && Math.abs(dy) < 8 && Date.now() - s0.at < 350 && !e.target.closest('button, a, select, input, .im-list li, [role="button"]')) {
      // A double tap on faint text brings it into focus; a single tap on an edge turns the page.
      const para = e.target.closest('[data-para]')?.dataset.para
      const prev = lastTap.current
      clearTimeout(tapTurn.current)
      if (para !== undefined && prev && prev.para === para && Date.now() - prev.at < 320) { lastTap.current = null; e.preventDefault(); return open(+para) }
      lastTap.current = { para, at: Date.now() }
      const w = root.current.clientWidth
      const d = t.clientX > w * 0.72 ? 1 : t.clientX < w * 0.28 ? -1 : 0
      if (d) tapTurn.current = setTimeout(() => turn(d), para !== undefined ? 320 : 0)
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
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => { io.disconnect(); el.removeEventListener('scroll', onScroll) }
  }, [ideas, paged])

  // Past the end: keep scrolling (wheel, swipe or arrow keys) to go to the next post.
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

  const nameAt = new Map(ideas.map((x, k) => [x.name, k]))
  const links = flow.map((l) => ({ ...l, a: nameAt.get(l.from), b: nameAt.get(l.to) })).filter((l) => l.a !== undefined && l.b !== undefined)
  const first = Math.min(...ideas.map((x) => x.para))
  const last = Math.max(...ideas.map((x) => x.para))
  const jump = (k) => {
    setActive(k)
    const el = root.current?.querySelector(`[data-idea="${k}"]`)
    if (!el) return
    if (paged) { const box = root.current.getBoundingClientRect(); const r = el.getBoundingClientRect(); setPage(Math.max(0, Math.min(pages - 1, page + Math.floor((r.left - box.left) / box.width)))) }
    else el.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }
  const open = (key) => setOpened((o) => new Set(o).add(key))
  const words = (t) => (t.match(/\S+/g) ?? []).length

  // Turn the post into blocks. Everything stays; in focus, what isn't a key line goes soft and
  // blurred, and comes back into focus on hover or tap.
  const blocks = []
  let shown = 0
  let total = 0
  paras.forEach((raw, idx) => {
    const img = raw.match(/^!\[([^\]]*)\]\((\S+)\)$/)
    const heading = raw.startsWith('## ')
    const caption = raw.startsWith('_')
    const bullet = raw.startsWith('• ')
    const text = heading ? raw.slice(3) : bullet ? raw.slice(2) : caption ? raw.slice(1) : raw
    // Before the post really starts: its title again (often with its own link), the author's name,
    // their handle, a bare link. The header already has the title and the original link, so in key
    // lines mode these go; the full post keeps them.
    const bare = (t) => t.replace(/https?:\/\/\S+/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '')
    const early = idx < Math.min(first, 8)
    if (!full && early && !img) {
      const t = text.trim()
      const repeat = bare(t) && bare(title) && (bare(t).startsWith(bare(title)) || bare(title).startsWith(bare(t)))
      const byline = /^@\w+$/.test(t) || /^https?:\/\/\S+$/.test(t) || (!heading && t.split(/\s+/).length <= 4 && !/[.!?:;,]/.test(t))
      if (repeat || byline) return
    }
    if (!img) total += words(text)
    const spans = heading || img || caption ? [] : marksIn(text, ideas, highlights)
    const here = ideas.map((x, k) => [x, k]).filter(([x]) => x.para === idx)
    const whole = here.length > 0 && !spans.some((sp) => sp.idea >= 0)
    if (!img) shown += heading || caption || whole ? words(text) : spans.reduce((n, sp) => n + words(text.slice(sp.start, sp.end)), 0)
    blocks.push({ idx, img, heading, caption, bullet, text, spans, here, whole })
  })

  // Speech bubbles over key lines that lean on context: a short plain line, written so the
  // highlighted words make sense on their own. Tap the highlight to open it, tap again to close.
  const glossOf = (b, sp) => (sp.idea >= 0 ? ideas[sp.idea].gloss : glosses[b.text.slice(sp.start, sp.end)])
  const toggleNote = (key) => setOpenNotes((s) => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n })
  const notes = (b) => (full ? [] : b.spans.map((sp) => {
    const text = sp.idea >= 0 ? ideas[sp.idea].gloss : glosses[b.text.slice(sp.start, sp.end)]
    const key = `${b.idx}:${sp.start}`
    return text && openNotes.has(key) ? { key, text } : null
  }).filter(Boolean))
  const bubbles = (b) => notes(b).map((n) => (
    <button key={n.key} className="gloss" onClick={() => toggleNote(n.key)} aria-label={`${n.text} (dismiss)`}>{n.text}</button>
  ))

  const sentence = (b) => {
    const clear = full || opened.has(b.idx) || b.whole
    let at = 0
    const rest = (t, n) => (t ? <span key={`r${n}`} className={clear ? '' : 'haze'}>{t}</span> : null)
    return (
      <p className={`${b.bullet ? 'bullet' : ''}${!clear && !b.spans.length ? ' hazy' : ''}`} onDoubleClick={clear ? undefined : () => open(b.idx)} data-para={clear ? undefined : b.idx}>
        {b.spans.map((sp, n) => {
          const before = b.text.slice(at, sp.start)
          at = sp.end
          const note = !full && glossOf(b, sp)
          const key = `${b.idx}:${sp.start}`
          return <Fragment key={n}>{rest(before, n)}<span className={`${sp.idea >= 0 ? 'key' : 'key soft'}${note ? ' has-note' : ''}${note && openNotes.has(key) ? ' note-open' : ''}`} {...(note && { role: 'button', tabIndex: 0, 'aria-expanded': openNotes.has(key), title: 'What this line means', onClick: (e) => { e.stopPropagation(); toggleNote(key) }, onKeyDown: (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), toggleNote(key)) })}>{b.text.slice(sp.start, sp.end)}</span></Fragment>
        })}
        {rest(b.text.slice(at), 'end')}
      </p>
    )
  }

  const flowInner = (
    <>
        <header className="skim-head">
          <h1>{title}</h1>
          <p className="skim-meta">
            {url && <a href={url} target="_blank" rel="noreferrer">Original post</a>}
            {!full && <span title={`${shown.toLocaleString()} of ${total.toLocaleString()} words`}><b>{Math.max(1, Math.round((shown / Math.max(total, 1)) * 100))}%</b> of the post</span>}
            <button className="skim-toggle" onClick={() => setFull(!full)}>{full ? 'Key lines' : 'Full post'}</button>
          </p>
          <IdeaMap ideas={ideas} links={links} active={active} onPick={jump} />
        </header>

        {blocks.map((b) => {
          const k = b.here[0]?.[1]
          const onSpine = b.idx >= first && b.idx <= last
          return (
            <div key={b.idx} className={`skim-row${b.spans.length || b.heading || b.img || b.caption || k !== undefined ? '' : ' faint'}${k !== undefined && k === active ? ' active' : ''}${b.whole ? ' whole' : ''}`} {...(k !== undefined && { 'data-idea': k })}>
              <div className={`skim-gutter${onSpine ? ' spine' : ''}${b.idx === first ? ' top' : ''}${b.idx === last ? ' bottom' : ''}`}>
                {b.here.map(([, m]) => <button key={m} className="skim-dot" onClick={() => jump(m)} aria-label={`Idea ${m + 1}: ${ideas[m].name}`}>{m + 1}</button>)}
              </div>
              <div className="skim-text">
                {b.img ? <figure className="skim-fig"><img src={b.img[2]} alt={b.img[1]} loading="lazy" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.closest('.skim-row').style.display = 'none' }} onLoad={(e) => { if (e.currentTarget.naturalWidth < 200) e.currentTarget.closest('.skim-row').style.display = 'none' }} /></figure>
                  : b.heading ? <h2>{b.text}</h2>
                    : b.caption ? <p className="skim-cap">{b.text}</p>
                      : <>{bubbles(b)}{sentence(b)}</>}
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
            <p className="skim-choose-help" aria-live="polite">{added && `Added its ${ideas.length} ideas to “${added}”.`}</p>
          </div>
          {more && (
            <div className="skim-next" aria-live="polite">
              <i style={{ transform: `scaleX(${pulling})` }} />
              <button className="btn ghost sm" onClick={onNext}>Next post</button>
              <span>{paged ? 'Swipe for the next post' : 'Keep scrolling for the next post'}</span>
            </div>
          )}
        </div>
    </>
  )

  return (
    <div className={`skim${paged ? ' paged' : ''}`}>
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
