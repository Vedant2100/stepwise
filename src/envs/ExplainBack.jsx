import { CheckIcon, CrossIcon } from '../components/Icons.jsx'
import { useState } from 'react'
import Md from '../components/Md.jsx'
import { ask } from '../lib/llm.js'
import { gradeExplainPrompt, sourceFor, system } from '../lib/prompts.js'

function passage(source, quote) {
  const at = quote ? source.toLowerCase().indexOf(quote.toLowerCase()) : -1
  if (at < 0) return ''
  return source.slice(Math.max(0, at - 300), at + quote.length + 300).trim()
}

// The gist of a rubric point: the part before the detail, a few words long.
const shortPoint = (t) => {
  const head = t.split(/:|\s\(|;|, so |, while /)[0].trim()
  const words = head.split(/\s+/)
  return words.length > 9 ? `${words.slice(0, 8).join(' ')}…` : head
}

export default function ExplainWorkspace({ exercise, track, concept, onDone }) {
  const [answer, setAnswer] = useState('')
  const [shown, setShown] = useState(null) // the rubric point opened for detail
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const words = answer.trim() ? answer.trim().split(/\s+/).length : 0
  const text = passage(sourceFor(track, concept), concept.quote)

  async function submit() {
    setBusy(true)
    setError('')
    try {
      const r = await ask(system(track), gradeExplainPrompt(exercise, answer))
      setResult({ ...r, score: Math.max(0, Math.min(100, Math.round(Number(r.score) || 0))), points: Array.isArray(r.points) ? r.points : [] })
    } catch (e) {
      setError(e.message)
    }
    setBusy(false)
  }

  return (
    <div className="panes two">
      <section className="pane">
        <p className="label">Question</p>
        <Md>{exercise.question}</Md>
        <p className="label">{result ? `${result.points.filter((x) => x.met).length} of ${exercise.rubric.length} points covered` : exercise.rubric.length === 1 ? '1 point to cover' : `${exercise.rubric.length} points to cover`}</p>
        {/* A short checklist; tap a point for the full version and what your answer missed, in a thought bubble. */}
        <ul className="points">
          {exercise.rubric.map((point, k) => {
            const p = result?.points[k]
            const open = shown === k
            return (
              <li key={k} className={p ? (p.met ? 'met' : 'missed') : ''}>
                <button type="button" className="point-row" disabled={!result} aria-expanded={open} onClick={() => setShown(open ? null : k)}>
                  <b className={p ? (p.met ? 'good' : 'bad') : ''}>{p ? (p.met ? <CheckIcon /> : <CrossIcon />) : k + 1}</b>
                  <span className="grow">{result ? shortPoint(point) : '…'}</span>
                </button>
                {open && <div className="nudge"><p>{point}</p>{p?.note && <p className="why">{p.note}</p>}</div>}
              </li>
            )
          })}
        </ul>
        {result && text && (
          <>
            <p className="label">From your source</p>
            <blockquote className="primer" style={{ margin: 0 }}>{text}</blockquote>
          </>
        )}
      </section>

      <section className="pane">
        <p className="label">Your explanation ({words} words)</p>
        <textarea
          className="grow"
          style={{ minHeight: 220 }}
          placeholder="Explain it in your own words, as if teaching a classmate…"
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
          onKeyDown={(e) => (e.metaKey || e.ctrlKey) && e.key === 'Enter' && !result && words >= 3 && !busy && submit()}
          disabled={Boolean(result)}
          aria-label="Your explanation"
        />
        {!result && (
          <div className="row" style={{ margin: 0 }}>
            <button className="btn" title="⌘/Ctrl + Enter" onClick={submit} disabled={busy || words < 3}>{busy ? 'Grading…' : 'Submit'}</button>
          </div>
        )}
        {error && <p className="bad">{error}</p>}
        {result && (
          <div className="res" style={{ marginTop: 0 }}>
            <div className="score">{result.score}<small> /100</small></div>
            <p><b>{result.verdict}</b></p>
            <details><summary>Model answer</summary><Md>{exercise.reference}</Md></details>
            <button className="btn" onClick={() => onDone(result.score, (result.points ?? []).map((p, n) => (p.met ? '' : exercise.rubric[n] ?? p.note)).filter(Boolean).join('; '))}>Record it</button>
          </div>
        )}
      </section>
    </div>
  )
}
