import { useCallback, useEffect, useRef, useState } from 'react'
import { ask } from '../lib/llm.js'
import { system } from '../lib/prompts.js'
import { SET_SIZE, normalizeReps, recallCorrect, repsConcepts, repsPrompt, repsVariant } from '../lib/reps.js'
import Md from './Md.jsx'

const KIND = { predict: 'Predict', why: 'Why', bug: 'Spot the bug', next: 'Next step', recall: 'Recall' }

async function makeSet(track) {
  const concepts = repsConcepts(track)
  if (!concepts.length) return []
  return normalizeReps(await ask(system(track), repsPrompt(concepts), { variant: repsVariant(track.id) }), concepts)
}

// A stream of 10-second items: tap, see right away, keep going. The next set loads while you play.
// Swipe to the next card: left, like turning a page (or up).
export const swipedOn = (from, to) => { const dx = to.clientX - from.x; const dy = to.clientY - from.y; return (dx < -60 && Math.abs(dx) > Math.abs(dy)) || (dy < -60 && Math.abs(dy) > Math.abs(dx)) }

export default function QuickReps({ track, onClose, onDone }) {
  const [items, setItems] = useState(null)
  const [i, setI] = useState(0)
  const [chosen, setChosen] = useState(null) // option index, or {text, ok} for recall
  const [results, setResults] = useState([]) // {concept, correct}
  const [combo, setCombo] = useState(0)
  const [best, setBest] = useState(0)
  const [typed, setTyped] = useState('')
  const [error, setError] = useState('')
  const next = useRef(null) // the prefetched next set
  const touch = useRef(null)
  const recorded = useRef(false)
  const started = useRef(false)
  const latest = useRef(track) // the goal as of now (mastery changes after each set)
  latest.current = track

  const load = useCallback(async (prefetched) => {
    setError('')
    setItems(null)
    try {
      const set = (prefetched && (await prefetched)) || (await makeSet(latest.current))
      if (!set.length) throw new Error('Couldn’t make a set for this goal. Try again.')
      setItems(set)
      next.current = makeSet(latest.current).catch(() => null)
    } catch (e) {
      setError(e.status === 401 ? 'Quick reps need an access code. Add it in Settings.' : e.message)
    }
  }, [])

  useEffect(() => {
    if (started.current) return
    started.current = true
    load()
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
  return (
    <div className="reps" role="dialog" aria-label={`Quick reps: ${track.title}`}
      onTouchStart={(e) => { touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY } }}
      onTouchEnd={(e) => { if (answered && touch.current && swipedOn(touch.current, e.changedTouches[0])) advance() }}>
      <header className="reps-head">
        <button className="btn ghost sm" onClick={onClose}>Done</button>
        <ol className="reps-progress" aria-label={`Item ${Math.min(i + 1, SET_SIZE)} of ${items?.length ?? SET_SIZE}`}>
          {(items ?? Array(SET_SIZE).fill(null)).map((_, k) => (
            <li key={k} className={k < results.length ? (results[k].correct ? 'ok' : 'miss') : k === i ? 'cur' : ''} />
          ))}
        </ol>
        <span className={`combo${combo > 1 ? ' on' : ''}`} aria-live="polite">{combo > 1 ? `${combo} in a row` : ''}</span>
      </header>

      <main className="reps-stage">
        {error && (
          <div className="reps-card">
            <p className="bad">{error}</p>
            <div className="row"><button className="btn" onClick={() => load()}>Try again</button></div>
          </div>
        )}
        {!error && !items && (
          <div className="reps-card loading" role="status">
            <p className="why">Making your set</p>
            <div className="skeleton"><i /><i /><i /></div>
          </div>
        )}
        {item && (
          <div key={i} className={`reps-card${answered ? (correct ? ' right' : ' wrong') : ''}`}>
            <p className="reps-kind">{KIND[item.kind]}</p>
            {item.setup && <p className="q-setup">{item.setup}</p>}
            <div className="reps-prompt"><Md>{item.prompt}</Md></div>
            {item.kind === 'recall' ? (
              <form className="reps-recall" onSubmit={(e) => { e.preventDefault(); if (answered) advance(); else if (typed.trim()) answer(typed) }}>
                <input autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} disabled={answered} placeholder="Your answer" aria-label="Your answer" autoComplete="off" />
                <button className="btn">{answered ? 'Next' : 'Check'}</button>
              </form>
            ) : (
              <div className="reps-options">
                {item.options.map((o, k) => (
                  <button key={k} className={`reps-option${answered && k === item.answer ? ' is-answer' : ''}${answered && k === chosen && k !== item.answer ? ' is-wrong' : ''}`} disabled={answered} onClick={() => answer(k)}>
                    <span className="key">{k + 1}</span><Md>{o}</Md>
                  </button>
                ))}
              </div>
            )}
            {answered && (
              <div className="reps-why">
                {!correct && item.kind === 'recall' && <p><b>{item.accept[0]}</b></p>}
                {item.why && <Md>{item.why}</Md>}
                {!correct && item.kind !== 'recall' && <button className="btn" onClick={advance}>Next</button>}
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
              <button className="btn" onClick={again} autoFocus>Another set</button>
              <button className="btn ghost" onClick={onClose}>Done</button>
            </div>
          </div>
        )}
      </main>
    </div>
  )
}
