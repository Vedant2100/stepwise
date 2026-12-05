import { Fragment, useEffect, useRef, useState } from 'react'
import { ask } from '../lib/llm.js'
import { system } from '../lib/prompts.js'
import TypeMenu from './TypeMenu.jsx'
import useCardSwipe from '../lib/useCardSwipe.js'
import { MIN_IDEAS, cleanGloss, findExcerpt, glossPrompt, ingestPrompt, normalizeIngest, placeIdeas } from '../lib/ingestion.js'
import Md from './Md.jsx'
import AskPanel from './AskPanel.jsx'
import SkimView from './SkimView.jsx'

const ASK_POST = ['Explain this more simply', 'Why does this matter?', 'Give me an example']

function Options({ q, picked, onPick }) {
  return (
    <div className="reps-options">
      {q.options.map((o, n) => (
        <button key={n} className={`reps-option${picked !== undefined && n === q.answer ? ' is-answer' : ''}${picked === n && n !== q.answer ? ' is-wrong' : ''}`} disabled={picked !== undefined} onClick={() => onPick(n)}>
          <span className="key">{n + 1}</span><Md>{o}</Md>
        </button>
      ))}
    </div>
  )
}

// The post itself, read in order. Right before each key passage you guess what it will say; once you
// answer, the passage is highlighted and the text continues. At the end you recall every idea.
// (Guessing first helps most for the ideas asked about, so every key idea gets its own question.)
const STATE_WORDS = { read: 'Read', cur: 'Now', ok: 'Recalled', miss: 'Missed' }

// While the post is being read: an honest estimate from its length, never claiming to be done.
function ReadingProgress({ title, words, since }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t) }, [])
  const expected = 12 + words / 120 // seconds, roughly: longer posts take longer
  const t = (now - since) / 1000
  const pct = Math.min(95, Math.round(100 * (1 - Math.exp(-t / (expected / 2)))))
  const phase = pct < 25 ? 'Reading the post' : pct < 60 ? 'Finding its key ideas' : pct < 85 ? 'Writing your questions' : 'Almost there'
  return (
    <div className="read-progress">
      <p className="read-progress-title">{title}</p>
      <div className="read-progress-row"><span>{phase}</span><b>{pct}%</b></div>
      <div className="read-progress-bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Reading the post"><i style={{ width: `${pct}%` }} /></div>
      <p className="read-progress-note">{words.toLocaleString()} words</p>
    </div>
  )
}

export default function IngestFlow({ page, label, more, goals = [], onRemember, onAdd, onReady, onGlosses, onProgress, onClose, onDone }) {
  const [paras, setParas] = useState([])
  const [ideas, setIdeas] = useState(null)
  const [title, setTitle] = useState(page.title)
  const [error, setError] = useState('')
  const [phase, setPhase] = useState('read') // read → recall → done
  const [gate, setGate] = useState(0) // the idea whose guess is pending; ideas.length once all are answered
  const [guesses, setGuesses] = useState([]) // option index per idea
  const [i, setI] = useState(0) // recall position
  const [chosen, setChosen] = useState(null)
  const [results, setResults] = useState([]) // per idea: { predicted, recalled }
  const [asking, setAsking] = useState(false)
  const [mode, setMode] = useState('skim') // skim: the post with ideas highlighted and their flow; study: guess first
  const [extra, setExtra] = useState({ flow: [], highlights: [], glosses: {} })
  const card = useRef(null)
  const reader = useRef(null)
  const started = useRef(false)
  const reported = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true
    if (page.saved) {
      // Reopened from Reading: everything was saved, so no model call.
      const placed = placeIdeas(page.text, page.saved.ideas)
      setParas(placed.paras)
      setIdeas(placed.ideas)
      setExtra({ flow: page.saved.flow ?? [], highlights: page.saved.highlights ?? [], glosses: page.saved.glosses ?? {} })
      // Saved before speech bubbles existed: write them once (cached), then keep them with the post.
      if (!page.saved.glosses) {
        const hl = page.saved.highlights ?? []
        ask(system(), glossPrompt(page.title, page.text, page.saved.ideas, hl), { variant: 0, long: true, model: 'haiku' })
          .then((raw) => {
            const g = Array.isArray(raw?.glosses) ? raw.glosses.map(cleanGloss) : []
            const ideasG = placed.ideas.map((x, k) => ({ ...x, gloss: g[k] ?? '' }))
            const glosses = Object.fromEntries(hl.map((h, k) => [h, g[page.saved.ideas.length + k] ?? '']).filter(([, v]) => v))
            setIdeas(ideasG)
            setExtra((e) => ({ ...e, glosses }))
            onGlosses?.(page.saved.ideas.map((x, k) => ({ ...x, gloss: g[k] ?? '' })), glosses)
          })
          .catch(() => {}) // bubbles are a nicety; the post reads fine without them
      }
      return
    }
    extract()
  }, [page]) // eslint-disable-line react-hooks/exhaustive-deps

  // Finding the post's ideas: one model call. A failure offers Try again, which asks afresh.
  const [tries, setTries] = useState(0)
  const [startedAt, setStartedAt] = useState(() => Date.now())
  function extract(again = false) {
    setError('')
    setStartedAt(Date.now())
    ask(system(), ingestPrompt(page.title, page.text), { variant: again ? 1 + (tries % 8) : 0, long: true, ...(again && { fresh: true }) })
      .then((raw) => {
        const out = normalizeIngest(raw, page.text)
        const placed = placeIdeas(page.text, out.ideas)
        if (placed.ideas.length < MIN_IDEAS) throw new Error('Couldn’t pull enough clear ideas out of this post to walk you through it.')
        if (out.title) setTitle(out.title)
        setParas(placed.paras)
        setIdeas(placed.ideas)
        setExtra({ flow: out.flow, highlights: out.highlights, glosses: out.glosses })
        onReady?.({ title: out.title || page.title, url: page.url, text: page.text, ideas: placed.ideas, flow: out.flow, highlights: out.highlights, glosses: out.glosses })
      })
      .catch((e) => { if (!e.stopped) setError(e.message === 'The model did not return JSON.' ? 'The reply came back incomplete.' : e.message) })
  }

  const all = ideas?.length ?? 0
  // Remembering a post turns it into its own climb (saved as you go). You've just skimmed it, so it
  // goes straight to recall: the fastest route from reading to keeping. Reviews are then spaced out.
  function study() { onRemember?.(); setGate(all); setPhase('recall'); setI(0) }
  const shownUpTo = ideas && gate < all ? ideas[gate].para : paras.length // paragraphs before this are shown

  function guess(k, option) {
    if (guesses[k] !== undefined) return
    const ok = option === ideas[k].predict.answer
    setGuesses((g) => { const n = [...g]; n[k] = option; return n })
    setResults((rs) => { const n = [...rs]; n[k] = { ...n[k], predicted: ok }; return n })
    setTimeout(() => {
      setGate(k + 1)
      setTimeout(() => reader.current?.querySelector(`[data-para="${ideas[k].para}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50)
    }, ok ? 450 : 900)
  }

  const recallQ = ideas?.[i]?.recall
  const answered = chosen !== null
  const cardSwipe = useCardSwipe(() => next(), answered)
  const correct = answered && recallQ && chosen === recallQ.answer

  function recall(k) {
    if (answered) return
    setChosen(k)
    const ok = k === recallQ.answer
    setResults((rs) => { const n = [...rs]; n[i] = { ...n[i], recalled: ok }; return n })
    if (ok) setTimeout(next, 700)
  }

  function next() {
    setChosen(null)
    if (i + 1 < all) setI(i + 1)
    else setPhase('done')
  }

  useEffect(() => {
    if (ideas && results.length) onProgress?.(ideas, results)
  }, [results]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (phase !== 'done' || reported.current) return
    reported.current = true
    onDone({ title, url: page.url, text: page.text, ideas, results })
  }, [phase]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') return asking ? null : onClose('stop')
      if (e.target.closest?.('.ask-panel, input, textarea')) return
      const n = /^[1-4]$/.test(e.key) ? +e.key - 1 : -1
      if (phase === 'read' && mode === 'study' && ideas && gate < all && n >= 0 && n < ideas[gate].predict.options.length) guess(gate, n)
      else if (phase === 'recall' && !answered && n >= 0 && n < recallQ.options.length) recall(n)
      else if (phase === 'recall' && answered && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); next() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const stepState = (k) => {
    if (phase === 'read') return k < gate ? 'read' : k === gate ? 'cur' : ''
    return results[k]?.recalled ? 'ok' : k < i || phase === 'done' ? 'miss' : k === i ? 'cur' : 'read'
  }
  const focus = phase === 'read' ? ideas?.[Math.min(gate, all - 1)] : ideas?.[i]

  const gateCard = (k) => (
    <div key={`q${k}`} className={`ingest-gate${guesses[k] !== undefined ? (results[k]?.predicted ? ' right' : ' wrong') : ''}`}>
      <p className="reps-kind"><span>Guess first</span><span>{ideas[k].name}</span></p>
      {ideas[k].predict.setup && <p className="q-setup">{ideas[k].predict.setup}</p>}
      <p className="ingest-ask">{ideas[k].predict.ask}</p>
      <Options q={ideas[k].predict} picked={guesses[k]} onPick={(n) => guess(k, n)} />
    </div>
  )

  const paragraph = (text, idx) => {
    const k = ideas.findIndex((x, n) => x.para === idx && n < gate)
    if (k < 0) return <p key={`p${idx}`} data-para={idx}>{text}</p>
    const span = findExcerpt(text, ideas[k].excerpt)
    return (
      <Fragment key={`p${idx}`}>
        <p data-para={idx} className={span ? '' : 'ingest-mark-all'}>
          {span ? <>{text.slice(0, span[0])}<mark>{text.slice(span[0], span[1])}</mark>{text.slice(span[1])}</> : text}
        </p>
        <p className="ingest-take"><b>{ideas[k].name}.</b> {ideas[k].takeaway}</p>
      </Fragment>
    )
  }

  return (
    <div className="reps ingest" role="dialog" aria-label={`Take in: ${title}`}>
      <header className="reps-head">
        <button className="btn ghost sm" onClick={() => onClose('stop')}>{phase === 'done' ? 'Close' : 'Stop'}</button>
        <ol className="reps-progress" aria-label={ideas ? `${phase === 'read' ? gate : i} of ${all} ideas` : 'Reading the post'}>
          {(ideas ?? Array(5).fill(null)).map((x, k) => <li key={k} className={ideas ? stepState(k) : ''} data-tip={x ? `${k + 1}. ${x.name}: ${STATE_WORDS[stepState(k)] ?? 'Not yet'}  (${Math.round(((phase === 'read' ? gate : phase === 'done' ? all : i) / all) * 100)}% through)` : undefined} />)}
        </ol>
        {label && <span className="ingest-phase">{label}</span>}
        {ideas && phase === 'read' && <button className="btn ghost sm" onClick={() => (mode === 'skim' ? study() : setMode('skim'))}>{mode === 'skim' ? 'Remember it' : 'Skim'}</button>}
        {ideas && <button className="btn ghost sm" onClick={() => setAsking(!asking)} aria-pressed={asking}>Ask</button>}
        <span className="hide-phone"><TypeMenu /></span>
      </header>

      <div className="ingest-body">
        <main className="ingest-main" ref={card}>
          {error && (
            <div className="reps-stage"><div className="reps-card">
              <p className="bad">{/^Couldn/.test(error) ? error : `Couldn’t read this post. ${error}`}</p>
              <div className="row">
                <button className="btn" onClick={() => { setTries((n) => n + 1); extract(true) }} autoFocus>Try again</button>
                <button className="btn ghost" onClick={() => onClose(more ? 'next' : 'stop')}>{more ? 'Skip to the next post' : 'Close'}</button>
              </div>
            </div></div>
          )}
          {!error && !ideas && (
            <div className="reps-stage"><div className="reps-card loading" role="status">
              <ReadingProgress title={page.title} words={(page.text.match(/\S+/g) ?? []).length} since={startedAt} />
            </div></div>
          )}

          {ideas && phase === 'read' && mode === 'skim' && (
            <SkimView title={title} url={page.url} paras={paras} ideas={ideas} flow={extra.flow} highlights={extra.highlights} glosses={extra.glosses} more={more} goals={goals} onAdd={onAdd} onStudy={study} onDone={() => onClose('next')} onNext={() => onClose('next')} />
          )}
          {ideas && phase === 'read' && mode === 'study' && (
            <article className="ingest-reader" ref={reader}>
              <h1>{title}</h1>
              <p className="ingest-src">{page.url && <a href={page.url} target="_blank" rel="noreferrer">Original post</a>}<span>{all} key ideas, each with a quick guess first</span></p>
              {paras.slice(0, shownUpTo).map((text, idx) => (
                <Fragment key={idx}>
                  {ideas.map((x, k) => (x.para === idx && k < gate ? gateCard(k) : null))}
                  {paragraph(text, idx)}
                </Fragment>
              ))}
              {gate < all && gateCard(gate)}
              {gate >= all && (
                <div className="ingest-end">
                  <button className="btn" onClick={() => { setPhase('recall'); setI(0) }} autoFocus>Recall them all</button>
                </div>
              )}
            </article>
          )}

          {ideas && phase === 'recall' && (
            <div className="reps-stage" {...cardSwipe.handlers}>
              <div key={`r${i}`} className={`reps-card${answered ? (correct ? ' right' : ' wrong') : ''}`} style={cardSwipe.style}>
                <p className="reps-kind"><span>Recall</span><span>{ideas[i].name}</span></p>
                {recallQ.setup && <p className="q-setup">{recallQ.setup}</p>}
                <div className="reps-prompt"><Md>{recallQ.ask}</Md></div>
                <Options q={recallQ} picked={answered ? chosen : undefined} onPick={recall} />
                {answered && !correct && <div className="reps-why"><Md>{ideas[i].takeaway}</Md><button className="btn" onClick={next}>Next</button></div>}
              </div>
            </div>
          )}

          {phase === 'done' && (
            <div className="reps-stage">
              <div className="reps-card reps-end">
                <p className="reps-kind">Post taken in</p>
                <p className="reps-score">{results.filter((r) => r?.recalled).length} of {all} recalled</p>
                <ol className="ingest-notes">{ideas.map((x, k) => <li key={k}><b>{x.name}.</b> {x.takeaway}</li>)}</ol>
                <p className="why">Each idea is now a step in a climb, with reviews scheduled.</p>
                <div className="row"><button className="btn" onClick={() => onClose('next')} autoFocus>{more ? 'Next post' : 'Done'}</button></div>
              </div>
            </div>
          )}
        </main>
        {asking && ideas && (
          <AskPanel
            track={{ source: page.text }}
            concept={{ name: phase === 'done' ? title : focus?.name ?? title }}
            env="Reading a post"
            exercise={{ post: title, idea: focus?.name, passage: focus?.excerpt }}
            workRoot={card}
            suggested={ASK_POST}
            placeholder="Ask about this post"
            onClose={() => setAsking(false)}
          />
        )}
      </div>
    </div>
  )
}
