import useCardSwipe from '../lib/useCardSwipe.js'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ask } from '../lib/llm.js'
import { system } from '../lib/prompts.js'
import { SET_SIZE, normalizeReps, recallCorrect, repsConcepts, repsPrompt, repsVariant } from '../lib/reps.js'
import Md, { StepText } from './Md.jsx'
import { plain } from '../lib/plain.js'
import { Check, Go } from './Act.jsx'

const KIND = { predict: 'Predict', why: 'Why', bug: 'Spot the bug', next: 'Next step', recall: 'Recall' }

async function makeSet(track) {
  const concepts = repsConcepts(track)
  if (!concepts.length) return []
  return normalizeReps(await ask(system(track), repsPrompt(concepts), { variant: repsVariant(track.id), model: 'haiku' }), concepts)
}

export default function QuickReps({ track, onClose, onDone }) {
  const [items, setItems] = useState(null)
  const [i, setI] = useState(0)
  const [chosen, setChosen] = useState(null)
  const [results, setResults] = useState([])
  const [combo, setCombo] = useState(0)
  const [best, setBest] = useState(0)
  const [typed, setTyped] = useState('')
  const [error, setError] = useState('')
  const next = useRef(null)
  const recorded = useRef(false)
  const started = useRef(false)
  const latest = useRef(track)
  latest.current = track

  const load = useCallback(async (prefetched, useSeeded = false) => {
    setError('')
    setItems(null)
    try {
      const seeded = useSeeded && Array.isArray(latest.current.seededReps) && latest.current.seededReps.length ? latest.current.seededReps : null
      const set = seeded || (prefetched && (await prefetched)) || (await makeSet(latest.current))
      if (!set.length) throw new Error('Couldn’t make a set for this goal. Try again.')
      setItems(set)
      next.current = makeSet(latest.current).catch(() => null)
    } catch (e) {
      setError(e.status === 401 ? 'Access code required.' : e.message)
    }
  }, [])

  useEffect(() => {
    if (started.current) return
    started.current = true
    load(null, true)
  }, [load])

  const item = items?.[i]
  const answered = chosen !== null
  const correct = answered && (item.kind === 'recall' ? chosen.ok : chosen === item.answer)
  const finished = items && i >= items.length

  function answer(value) {
    if (answered || !item) return
    const ok = item.kind === 'recall' ? recallCorrect(value, item.accept) : value === item.answer
    setChosen(item.kind === 'recall' ? { text: value, ok } : value)
    setResults((r) => [...r, { concept: item.concept, correct: ok }])
    const c = ok ? combo + 1 : 0
    setCombo(c)
    setBest((b) => Math.max(b, c))
    if (ok) setTimeout(() => advance(), 750)
  }
  function advance() {
    setChosen(null)
    setTyped('')
    setI((k) => k + 1)
  }
  function again() {
    recorded.current = false
    setResults([])
    setI(0)
    setCombo(0)
    setChosen(null)
    load(next.current)
  }

  useEffect(() => {
    if (finished && !recorded.current) { recorded.current = true; onDone(results) }
  }, [finished]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') return onClose()
      if (!item || item.kind === 'recall') {
        if (answered && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); advance() }
        return
      }
      const n = Number(e.key)
      if (!answered && n >= 1 && n <= item.options.length) answer(n - 1)
      else if (answered && (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown')) { e.preventDefault(); advance() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const right = results.filter((r) => r.correct).length
  const cardSwipe = useCardSwipe(advance, answered)
  return (
    <div className="reps" role="dialog" aria-label={`Quick reps: ${plain(track.title)}`}
>
      <header className="reps-head">
        <button className="btn ghost sm" onClick={onClose}>Done</button>
        <ol className="reps-progress" aria-label={`Item ${Math.min(i + 1, SET_SIZE)} of ${items?.length ?? SET_SIZE}`}>
          {(items ?? Array(SET_SIZE).fill(null)).map((_, k) => (
            <li key={k} className={k < results.length ? (results[k].correct ? 'ok' : 'miss') : k === i ? 'cur' : ''} data-tip={items ? `${k + 1}. ${k < results.length ? (results[k].correct ? 'Right' : 'Missed') : k === i ? 'Now' : 'Not yet'}  (${Math.round((results.length / items.length) * 100)}% through)` : undefined} />
          ))}
        </ol>
        <span className={`combo${combo > 1 ? ' on' : ''}`} aria-live="polite">{combo > 1 ? `${combo} in a row` : ''}</span>
      </header>

      <main className="reps-stage" {...cardSwipe.handlers}>
        {error && (
          <div className="reps-card">
            <p className="bad">{error}</p>
            <div className="row"><Go onClick={() => load()}>Try again</Go></div>
          </div>
        )}
        {!error && !items && (
          <div className="reps-card loading" role="status">
            <p className="why">Making your set</p>
            <div className="skeleton"><i /><i /><i /></div>
          </div>
        )}
        {item && (
          <div key={i} className={`reps-card${answered ? (correct ? ' right' : ' wrong') : ''}`} style={cardSwipe.style}>
            <p className="reps-kind">{KIND[item.kind]}</p>
            <StepText.Provider value={true}>
              {item.setup && <p className="q-setup"><Md inline>{item.setup}</Md></p>}
              <div className="reps-prompt"><Md>{item.prompt}</Md></div>
            </StepText.Provider>
            {item.kind === 'recall' ? (
              <form className="reps-recall" onSubmit={(e) => { e.preventDefault(); if (answered) advance(); else if (typed.trim()) answer(typed) }}>
                <input autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} disabled={answered} placeholder="Your answer" aria-label="Your answer" autoComplete="off" />
                {answered ? <Go type="submit">Next</Go> : <Check label="Check" type="submit" />}
              </form>
            ) : (
              <div className="reps-options">
                {item.options.map((o, k) => (
                  <button key={k} className={`reps-option${answered && k === item.answer ? ' is-answer' : ''}${answered && k === chosen && k !== item.answer ? ' is-wrong' : ''}`} disabled={answered} onClick={() => answer(k)}>
                    <Md inline>{o}</Md>
                  </button>
                ))}
              </div>
            )}
            {answered && (
              <div className="reps-why">
                {!correct && item.kind === 'recall' && <p><b><Md inline>{item.accept[0]}</Md></b></p>}
                {item.why && <Md>{item.why}</Md>}
                {!correct && item.kind !== 'recall' && <Go onClick={advance}>Next</Go>}
              </div>
            )}
          </div>
        )}
        {finished && (
          <div className="reps-card reps-end">
            <p className="reps-kind">Set done</p>
            <p className="reps-score">{right} of {items.length}</p>
            {best > 2 && <p className="why">Best run: {best} in a row</p>}
            <div className="row">
              <Go onClick={again} autoFocus>Another set</Go>
              <button className="btn ghost" onClick={onClose}>Done</button>
            </div>
          </div>
        )}
      </main>
    </div>
  )
}
