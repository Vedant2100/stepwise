import { Fragment, useState } from 'react'
import { FIGURE_LINE, figuresBeside, marksIn } from '../lib/ingestion.js'
import IdeaMap from './IdeaMap.jsx'
import Reader, { IdeaMarker } from './Reader.jsx'
import Md from './Md.jsx'
import { plain } from '../lib/plain.js'

export default function SkimView({ title, url, paras, ideas, flow, highlights, glosses = {}, keyLinesOnly = false, more, goals = [], onAdd, onStudy, onDone, onNext }) {
  const [goalId, setGoalId] = useState('')
  const [added, setAdded] = useState('')
  const [full, setFull] = useState(false)
  const [openNotes, setOpenNotes] = useState(() => new Set())
  const [shownFolds, setShownFolds] = useState(() => new Set())
  const [shownRests, setShownRests] = useState(() => new Set())
  const toggle = (set) => (id) => set((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const [opened, setOpened] = useState(() => new Set())
  const nameAt = new Map(ideas.map((x, k) => [x.name, k]))
  const links = flow.map((l) => ({ ...l, a: nameAt.get(l.from), b: nameAt.get(l.to) })).filter((l) => l.a !== undefined && l.b !== undefined)
  const first = Math.min(...ideas.map((x) => x.para))
  const last = Math.max(...ideas.map((x) => x.para))
  const open = (key) => setOpened((o) => new Set(o).add(key))
  const words = (t) => (t.match(/\S+/g) ?? []).length

  const blocks = []
  let shown = 0
  let total = 0
  paras.forEach((raw, idx) => {
    const img = raw.match(FIGURE_LINE)
    const heading = raw.startsWith('## ')
    const caption = raw.startsWith('_')
    const bullet = raw.startsWith('• ')
    const text = heading ? raw.slice(3).replace(/\s+#+\s*$/, '') : bullet ? raw.slice(2) : caption ? raw.replace(/^_|_$/g, '') : raw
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

  const glossOf = (b, sp) => (sp.idea >= 0 ? ideas[sp.idea].gloss : glosses[b.text.slice(sp.start, sp.end)])
  const toggleNote = (key) => setOpenNotes((s) => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n })

  const sentence = (b) => {
    const clear = full || opened.has(b.idx) || b.whole
    const restShown = clear || shownRests.has(b.idx) || !b.spans.length
    let at = 0
    let dots = false
    const rest = (t, n) => {
      if (!t || !t.trim()) return t ? <Fragment key={`r${n}`}>{t}</Fragment> : null
      if (!restShown) {
        if (dots) return null
        dots = true
        return <button key={`r${n}`} type="button" className="more-dots" onClick={(e) => { e.stopPropagation(); toggle(setShownRests)(b.idx) }} aria-label="Show the rest of this paragraph">…</button>
      }
      return <span key={`r${n}`} className={clear ? '' : 'haze'}>{t}</span>
    }
    return (
      <p className={`${b.bullet ? 'bullet' : ''}${!clear && !b.spans.length ? ' hazy' : ''}`} onClick={clear || !restShown ? undefined : () => open(b.idx)} data-para={clear ? undefined : b.idx}>
        {b.spans.map((sp, n) => {
          const before = b.text.slice(at, sp.start)
          at = sp.end
          const note = !full && glossOf(b, sp)
          const key = `${b.idx}:${sp.start}`
          const isOpen = note && openNotes.has(key)
          return <Fragment key={n}>{rest(before, n)}<span className={`${sp.idea >= 0 ? 'key' : 'key soft'}${note ? ' has-note' : ''}${isOpen ? ' note-open' : ''}`} {...(note && { role: 'button', tabIndex: 0, 'aria-expanded': isOpen, title: 'What this line means', onClick: (e) => { e.stopPropagation(); toggleNote(key) }, onKeyDown: (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), toggleNote(key)) })}>{isOpen && <span className="gloss" role="note" onClick={(e) => { e.stopPropagation(); toggleNote(key) }}>{note}</span>}{b.text.slice(sp.start, sp.end)}</span></Fragment>
        })}
        {rest(b.text.slice(at), 'end')}
      </p>
    )
  }

  const row = (b, active, jump) => {
    const k = b.here[0]?.[1]
    const onSpine = b.idx >= first && b.idx <= last
    return (
      <div key={b.idx} className={`skim-row${b.spans.length || b.heading || b.img || b.caption || k !== undefined ? '' : ' faint'}${k !== undefined && k === active ? ' active' : ''}${b.whole ? ' whole' : ''}`} {...(k !== undefined && { 'data-idea': k })}>
        <div className={`skim-gutter${onSpine ? ' spine' : ''}${b.idx === first ? ' top' : ''}${b.idx === last ? ' bottom' : ''}`}>
          {b.here.map(([, m]) => <IdeaMarker key={m} index={m} idea={ideas[m]} jump={jump} />)}
        </div>
        <div className="skim-text">
          {b.img ? <figure className="skim-fig"><img src={b.img[2]} alt={b.img[1]} loading="lazy" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.closest('.skim-row').style.display = 'none' }} onLoad={(e) => { if (e.currentTarget.naturalWidth < 200) e.currentTarget.closest('.skim-row').style.display = 'none' }} /></figure>
            : b.heading ? <h2>{b.text}</h2>
              : b.caption ? <p className="skim-cap">{b.text}</p>
                : sentence(b)}
        </div>
        <div className="skim-note">
          {b.here.map(([x, m]) => (
            <div key={m}>
              {links.filter((l) => l.b === m).map((l, j) => <p key={j} className="skim-link"><Md inline>{l.label}</Md> <button onClick={() => jump(l.a)}>idea {l.a + 1}</button></p>)}
              <p className="skim-name"><Md inline>{x.name}</Md></p>
              {m === active && <p className="skim-why"><Md inline>{x.takeaway}</Md></p>}
            </div>
          ))}
        </div>
      </div>
    )
  }

  const beside = figuresBeside(paras, blocks.filter((b) => b.spans.length || b.here.length).map((b) => b.idx))
  const quiet = (b) => !full && !b.heading && !b.spans.length && !b.whole && !b.here.length && !opened.has(b.idx) && !beside.has(b.idx)
  const items = []
  for (const b of blocks) {
    const last = items.at(-1)
    if (quiet(b) && last?.fold) last.blocks.push(b)
    else if (quiet(b)) items.push({ fold: true, id: b.idx, blocks: [b] })
    else items.push({ b })
  }

  return (
    <Reader title={title} url={url} ideas={ideas} paginated more={more} onNext={onNext} full={full} paras={paras} opened={opened}>
      {({ active, jump, paged, end, pulling, heading }) => <>
        <header className="skim-head">
          {heading}
          {/* The source link stays in the page's data (data-source on .skim), not as a visible line.
              A post kept only as its key lines (a featured one) has no rest to show. */}
          {!keyLinesOnly && (
            <p className="skim-meta">
              {!full && <span title={`${shown.toLocaleString()} of ${total.toLocaleString()} words`}><b>{Math.max(1, Math.round((shown / Math.max(total, 1)) * 100))}%</b> of the post</span>}
              <button className="skim-toggle" onClick={() => setFull(!full)}>{full ? 'Key lines' : 'Full post'}</button>
            </p>
          )}
          <IdeaMap ideas={ideas} links={links} active={active} onPick={jump} />
        </header>

        {items.map((item) => {
          if (item.fold) {
            const shown = shownFolds.has(item.id)
            const figs = item.blocks.filter((x) => x.img).length
            const preview = item.blocks.filter((x) => !x.img).map((x) => x.text).join(' ').slice(0, 160)
            if (!shown) {
              return (
                <div key={`f${item.id}`} className="skim-row fold-row">
                  <div className="skim-gutter"><button type="button" className="fold-btn" onClick={() => toggle(setShownFolds)(item.id)} aria-label={`Show ${item.blocks.length} hidden part${item.blocks.length > 1 ? 's' : ''}${figs ? `, ${figs} figure${figs > 1 ? 's' : ''}` : ''}`} title="Show this part">+</button></div>
                  <div className="skim-text"><button type="button" className="fold" onClick={() => toggle(setShownFolds)(item.id)} aria-hidden="true" tabIndex={-1}>{figs > 0 && <span className="fold-fig" />}<span className="fold-text">{preview || ' '}</span></button></div>
                  <div className="skim-note" />
                </div>
              )
            }
            return (
              <Fragment key={`f${item.id}`}>
                <div className="skim-row fold-row open">
                  <div className="skim-gutter"><button type="button" className="fold-btn" onClick={() => toggle(setShownFolds)(item.id)} aria-label="Fold this part away" title="Fold away">−</button></div>
                  <div className="skim-text" /><div className="skim-note" />
                </div>
                {item.blocks.map((b) => row(b, active, jump))}
              </Fragment>
            )
          }
          return row(item.b, active, jump)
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
                    {goals.map((g) => <option key={g.id} value={g.id}>{plain(g.title)}</option>)}
                  </select>
                  <button className="btn ghost" disabled={!goalId} onClick={() => { const t = onAdd?.(goalId); if (t) { setAdded(t); setGoalId('') } }}>Add</button>
                </span>
              )}
              {!more && <button className="btn ghost" onClick={onDone}>Done</button>}
            </div>
            <p className="skim-choose-help" aria-live="polite">{added && <>Added its {ideas.length} ideas to “<Md inline>{added}</Md>”.</>}</p>
          </div>
          {more && (
            <div className="skim-next" aria-live="polite">
              <i style={{ transform: `scaleX(${pulling})` }} />
              <button className="btn ghost sm" onClick={onNext}>Next post</button>
              <span>{paged ? 'Swipe for the next post' : 'Keep scrolling for the next post'}</span>
            </div>
          )}
        </div>
      </>}
    </Reader>
  )
}
