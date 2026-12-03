import { useEffect, useRef, useState } from 'react'
import { ask } from '../lib/llm.js'
import { system } from '../lib/prompts.js'
import { MIN_IDEAS, ingestPrompt, normalizeIngest } from '../lib/ingestion.js'
import Md from './Md.jsx'

// One post, taken in idea by idea: guess, read the author's words, then recall everything at the end.
export default function IngestFlow({ page, onClose, onDone }) {
  const [ideas, setIdeas] = useState(null)
  const [title, setTitle] = useState(page.title)
  const [error, setError] = useState('')
  const [phase, setPhase] = useState('predict') // predict → read, per idea; then recall; then done
  const [i, setI] = useState(0)
  const [chosen, setChosen] = useState(null)
  const [results, setResults] = useState([]) // per idea: { predicted, recalled }
  const started = useRef(false)
  const reported = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true
    ask(system(), ingestPrompt(page.title, page.text), { variant: 0 })
      .then((raw) => {
        const out = normalizeIngest(raw, page.text)
        if (out.ideas.length < MIN_IDEAS) throw new Error('Couldn’t pull enough clear ideas out of this post to walk you through it.')
        if (out.title) setTitle(out.title)
        setIdeas(out.ideas)
      })
      .catch((e) => setError(e.message))
  }, [page])

  const idea = ideas?.[i]
  const q = idea && (phase === 'recall' ? idea.recall : idea.predict)
  const answered = chosen !== null
  const correct = answered && q && chosen === q.answer

  function answer(k) {
    if (answered) return
    setChosen(k)
    const ok = k === q.answer
    setResults((rs) => {
      const next = [...rs]
      next[i] = { ...next[i], [phase === 'recall' ? 'recalled' : 'predicted']: ok }
      return next
    })
    if (phase === 'predict') setTimeout(() => setPhase('read'), ok ? 500 : 900)
    else if (ok) setTimeout(() => advance(), 700)
  }

  function advance() {
    setChosen(null)
    if (phase === 'read') {
      if (i + 1 < ideas.length) { setI(i + 1); setPhase('predict') } else { setI(0); setPhase('recall') }
    } else if (phase === 'recall') {
      if (i + 1 < ideas.length) setI(i + 1)
      else setPhase('done')
    }
  }

  useEffect(() => {
    if (phase !== 'done' || reported.current) return
    reported.current = true
    onDone({ title, url: page.url, text: page.text, ideas, results })
  }, [phase]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') return onClose()
      if (q && !answered && (phase === 'predict' || phase === 'recall') && /^[1-4]$/.test(e.key) && +e.key <= q.options.length) answer(+e.key - 1)
      else if ((phase === 'read' || (phase === 'recall' && answered)) && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); advance() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const recalled = results.filter((r) => r?.recalled).length
  const stepState = (k) => {
    if (phase === 'recall' || phase === 'done') return results[k]?.recalled ? 'ok' : k < i || phase === 'done' ? 'miss' : k === i ? 'cur' : 'read'
    return k < i ? 'read' : k === i ? 'cur' : ''
  }

  return (
    <div className="reps ingest" role="dialog" aria-label={`Take in: ${title}`}>
      <header className="reps-head">
        <button className="btn ghost sm" onClick={onClose}>{phase === 'done' ? 'Close' : 'Stop'}</button>
        <ol className="reps-progress" aria-label={ideas ? `Idea ${Math.min(i + 1, ideas.length)} of ${ideas.length}` : 'Reading the post'}>
          {(ideas ?? Array(5).fill(null)).map((_, k) => <li key={k} className={stepState(k)} />)}
        </ol>
        <span className="ingest-phase">{phase === 'recall' ? 'Recall' : phase === 'done' ? '' : ideas ? `Idea ${i + 1} of ${ideas.length}` : ''}</span>
      </header>

      <main className="reps-stage">
        {error && (
          <div className="reps-card">
            <p className="bad">{error}</p>
            <div className="row"><button className="btn" onClick={onClose}>Close</button></div>
          </div>
        )}
        {!error && !ideas && (
          <div className="reps-card loading" role="status">
            <p className="why">Reading “{page.title}” for its key ideas</p>
            <div className="skeleton"><i /><i /><i /></div>
          </div>
        )}

        {idea && (phase === 'predict' || phase === 'recall') && (
          <div key={`${phase}${i}`} className={`reps-card${answered ? (correct ? ' right' : ' wrong') : ''}`}>
            <p className="reps-kind">{phase === 'predict' ? `${idea.name} · guess first` : `${idea.name} · recall`}</p>
            <div className="reps-prompt"><Md>{q.ask}</Md></div>
            <div className="reps-options">
              {q.options.map((o, k) => (
                <button key={k} className={`reps-option${answered && k === q.answer ? ' is-answer' : ''}${answered && k === chosen && k !== q.answer ? ' is-wrong' : ''}`} disabled={answered} onClick={() => answer(k)}>
                  <span className="key">{k + 1}</span><Md>{o}</Md>
                </button>
              ))}
            </div>
            {phase === 'recall' && answered && !correct && (
              <div className="reps-why"><Md>{idea.takeaway}</Md><button className="btn" onClick={advance}>Next</button></div>
            )}
          </div>
        )}

        {idea && phase === 'read' && (
          <div key={`read${i}`} className="reps-card ingest-read">
            <p className="reps-kind">{results[i]?.predicted ? 'You guessed it. Here’s how the post says it' : 'Here’s what the post says'}</p>
            <blockquote className="ingest-quote"><Md>{idea.excerpt}</Md></blockquote>
            <p className="ingest-takeaway"><Md>{idea.takeaway}</Md></p>
            <div className="row"><button className="btn" onClick={advance} autoFocus>{i + 1 < ideas.length ? 'Next idea' : 'Recall them all'}</button></div>
          </div>
        )}

        {phase === 'done' && (
          <div className="reps-card reps-end">
            <p className="reps-kind">Post taken in</p>
            <p className="reps-score">{recalled} of {ideas.length} recalled</p>
            <ol className="ingest-notes">{ideas.map((x, k) => <li key={k}><b>{x.name}.</b> {x.takeaway}</li>)}</ol>
            <p className="why">Each idea is now a step in a climb, with reviews scheduled.</p>
            <div className="row"><button className="btn" onClick={onClose} autoFocus>Done</button></div>
          </div>
        )}
      </main>
    </div>
  )
}
