import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { ask } from '../lib/llm.js'
import { system } from '../lib/prompts.js'
import TypeMenu from './TypeMenu.jsx'
import useCardSwipe from '../lib/useCardSwipe.js'
import { FIGURE_LINE, MIN_IDEAS, cleanGloss, findExcerpt, glossPrompt, normalizeIngest, placeIdeas } from '../lib/ingestion.js'
import { claimsFromIdeas, distill } from '../lib/distill.js'
import Md from './Md.jsx'
import { plain } from '../lib/plain.js'
import AskPanel, { ASK_KEYS, useAskShortcut } from './AskPanel.jsx'
import SkimView from './SkimView.jsx'

const ASK_POST = ['Explain this more simply', 'Why does this matter?', 'Give me an example']

function Options({ q, picked, onPick }) {
  return (
    <div className="reps-options">
      {q.options.map((o, n) => (
        <button key={n} className={`reps-option${picked !== undefined && n === q.answer ? ' is-answer' : ''}${picked === n && n !== q.answer ? ' is-wrong' : ''}`} disabled={picked !== undefined} onClick={() => onPick(n)}>
          <Md inline>{o}</Md>
        </button>
      ))}
    </div>
  )
}

const STATE_WORDS = { read: 'Read', cur: 'Now', ok: 'Recalled', miss: 'Missed' }

function ReadingProgress({ title, words, since, step }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t) }, [])
  const expected = 12 + Math.min(words, 4000) / 120 + (step?.total > 1 ? 10 : 0)
  const t = (now - since) / 1000
  const pct = Math.min(95, Math.round(100 * (1 - Math.exp(-t / (expected / 2)))))
  const phase = step?.phase === 'claims' ? `Reading the whole post (${step.done} of ${step.total} sections)` : pct < 25 ? 'Reading the post' : pct < 60 ? 'Finding its key ideas' : pct < 85 ? 'Writing your questions' : 'Almost there'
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
  const toggleAsk = useCallback(() => setAsking((a) => !a), [])
  useAskShortcut(Boolean(ideas), toggleAsk)
  const [title, setTitle] = useState(page.title)
  const [error, setError] = useState('')
  const [phase, setPhase] = useState('read')
  const [gate, setGate] = useState(0)
  const [guesses, setGuesses] = useState([])
  const [i, setI] = useState(0)
  const [chosen, setChosen] = useState(null)
  const [results, setResults] = useState([])
  const [asking, setAsking] = useState(false)
  const [mode, setMode] = useState('skim')
  const [extra, setExtra] = useState({ flow: [], highlights: [], glosses: {} })
  const card = useRef(null)
  const reader = useRef(null)
  const started = useRef(false)
  const reported = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true
    if (page.saved) {
      const placed = placeIdeas(page.text, page.saved.ideas)
      setParas(placed.paras)
      setIdeas(placed.ideas)
      setExtra({ flow: page.saved.flow ?? [], highlights: page.saved.highlights ?? [], glosses: page.saved.glosses ?? {} })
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
          .catch(() => {})
      }
      return
    }
    extract()
  }, [page]) // eslint-disable-line react-hooks/exhaustive-deps

  const [tries, setTries] = useState(0)
  const [step, setStep] = useState(null)
  const [startedAt, setStartedAt] = useState(() => Date.now())
  function extract(again = false) {
    setError('')
    setStartedAt(Date.now())
    setStep(null)
    distill(page, ask, { system: system(), again, variant: again ? 1 + (tries % 8) : 0, onStep: setStep })
      .then(({ raw, claims: found }) => {
        const out = normalizeIngest(raw, page.text)
        const placed = placeIdeas(page.text, out.ideas)
        if (placed.ideas.length < MIN_IDEAS) throw new Error('Couldn’t pull enough clear ideas out of this post to walk you through it.')
        if (out.title) setTitle(out.title)
        setParas(placed.paras)
        setIdeas(placed.ideas)
        setExtra({ flow: out.flow, highlights: out.highlights, glosses: out.glosses })
        const claims = found ?? claimsFromIdeas(out)
        onReady?.({ title: out.title || page.title, url: page.url, text: page.text, ideas: placed.ideas, flow: out.flow, highlights: out.highlights, glosses: out.glosses, claims })
      })
      .catch((e) => { if (!e.stopped) setError(e.message === 'The model did not return JSON.' ? 'The reply came back incomplete.' : e.message) })
  }

  const all = ideas?.length ?? 0
  function study() { onRemember?.(); setGate(all); setPhase('recall'); setI(0) }
  const shownUpTo = ideas && gate < all ? ideas[gate].para : paras.length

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
      <p className="reps-kind"><span>Guess first</span><span><Md inline>{ideas[k].name}</Md></span></p>
      {ideas[k].predict.setup && <p className="q-setup">{ideas[k].predict.setup}</p>}
      <p className="ingest-ask"><Md inline>{ideas[k].predict.ask}</Md></p>
      <Options q={ideas[k].predict} picked={guesses[k]} onPick={(n) => guess(k, n)} />
    </div>
  )

  const paragraph = (text, idx) => {
    const fig = text.match(FIGURE_LINE)
    if (fig) return <figure key={`p${idx}`} className="skim-fig" data-para={idx}><img src={fig[2]} alt={fig[1]} loading="lazy" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.closest('figure').style.display = 'none' }} /></figure>
    if (text.startsWith('## ')) return <h2 key={`p${idx}`} data-para={idx}>{text.slice(3)}</h2>
    if (/^_.+_$/.test(text)) return <p key={`p${idx}`} data-para={idx} className="ingest-cap">{text.slice(1, -1)}</p>
    const k = ideas.findIndex((x, n) => x.para === idx && n < gate)
    if (k < 0) return <p key={`p${idx}`} data-para={idx}>{text}</p>
    const span = findExcerpt(text, ideas[k].excerpt)
    return (
      <Fragment key={`p${idx}`}>
        <p data-para={idx} className={span ? '' : 'ingest-mark-all'}>
          {span ? <>{text.slice(0, span[0])}<mark>{text.slice(span[0], span[1])}</mark>{text.slice(span[1])}</> : text}
        </p>
        <p className="ingest-take"><b><Md inline>{ideas[k].name}</Md>.</b> <Md inline>{ideas[k].takeaway}</Md></p>
      </Fragment>
    )
  }

  return (
    <div className="reps ingest" role="dialog" aria-label={`Take in: ${title}`}>
      <header className="reps-head">
        <button className="icon-btn x-btn" onClick={() => onClose('stop')} aria-label={phase === 'done' ? 'Close' : 'Stop'} title={phase === 'done' ? 'Close' : 'Stop'}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
        <ol className="reps-progress" aria-label={ideas ? `${phase === 'read' ? gate : i} of ${all} ideas` : 'Reading the post'}>
          {(ideas ?? Array(5).fill(null)).map((x, k) => <li key={k} className={ideas ? stepState(k) : ''} data-tip={x ? `${k + 1}. ${plain(x.name)}: ${STATE_WORDS[stepState(k)] ?? 'Not yet'}  (${Math.round(((phase === 'read' ? gate : phase === 'done' ? all : i) / all) * 100)}% through)` : undefined} />)}
        </ol>
        {label && <span className="ingest-phase">{label}</span>}
        {ideas && phase === 'read' && <button className="btn ghost sm" onClick={() => (mode === 'skim' ? study() : setMode('skim'))}>{mode === 'skim' ? 'Remember it' : 'Skim'}</button>}
        {ideas && <button className="btn ghost sm" onClick={toggleAsk} aria-pressed={asking} title={`Ask (${ASK_KEYS})`}>Ask</button>}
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
              <ReadingProgress title={page.title} words={(page.text.match(/\S+/g) ?? []).length} since={startedAt} step={step} />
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
                <p className="reps-kind"><span>Recall</span><span><Md inline>{ideas[i].name}</Md></span></p>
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
                <ol className="ingest-notes">{ideas.map((x, k) => <li key={k}><b><Md inline>{x.name}</Md>.</b> <Md inline>{x.takeaway}</Md></li>)}</ol>
                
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
