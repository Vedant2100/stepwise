import { useState } from 'react'
import Md from '../components/Md.jsx'
import { ask } from '../lib/llm.js'
import { checkReasonPrompt, gradeWorkPrompt, system } from '../lib/prompts.js'
import { LABEL, PASSING, normalizeGrading, splitSteps, workScore } from '../lib/work.js'

// You write the whole attempt. Every step is graded. At the first wrong step you get a hint and
// redo it from there; if you're still stuck you see the fix and say why it's right, then carry on.
export default function WorkItOut({ exercise, track, onDone }) {
  const [accepted, setAccepted] = useState([]) // {text, grade, note, hinted?, reasoned?}
  const [draft, setDraft] = useState('')
  const [graded, setGraded] = useState(null) // last grading of the new steps: {lines, steps, fork, hint, fix, options}
  const [forkAt, setForkAt] = useState(null) // accepted.length where the learner last went wrong
  const [tries, setTries] = useState(0) // attempts at the current wrong step
  const [showFix, setShowFix] = useState(false)
  const [reason, setReason] = useState('')
  const [reasonNote, setReasonNote] = useState(null) // {ok, feedback}
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  const texts = accepted.map((a) => a.text)

  async function submit() {
    const lines = splitSteps(draft)
    if (!lines.length) return
    setBusy('Grading each step…')
    setError('')
    try {
      const g = normalizeGrading(await ask(system(track), gradeWorkPrompt(exercise, texts, lines)), lines.length)
      const good = (g.fork === null ? lines : lines.slice(0, g.fork)).map((text, i) => ({
        text, ...g.steps[i], hinted: i === 0 && forkAt === accepted.length,
      }))
      const next = [...accepted, ...good]
      setAccepted(next)
      setGraded({ lines, ...g })
      if (g.fork !== null) {
        setTries(forkAt === next.length ? tries + 1 : 1)
        setForkAt(next.length)
        setDraft(lines.slice(g.fork).join('\n'))
      } else {
        setForkAt(null)
        setTries(0)
        setDraft('')
        if (g.complete) setDone(true)
      }
    } catch (e) {
      setError(e.message)
    }
    setBusy('')
  }

  async function checkReason() {
    setBusy('Checking your reason…')
    try {
      const r = await ask(system(track), checkReasonPrompt(exercise, texts, graded.fix, reason))
      setReasonNote({ ok: r.ok === true, feedback: typeof r.feedback === 'string' ? r.feedback : '' })
      if (r.ok === true) takeFix(true)
    } catch (e) {
      setError(e.message)
    }
    setBusy('')
  }

  function takeFix(reasoned) {
    setAccepted([...accepted, { text: graded.fix, grade: 'fixed', note: '', reasoned }])
    setGraded(null)
    setShowFix(false)
    setReason('')
    setForkAt(null)
    setTries(0)
    setDraft('')
  }

  const fork = graded?.fork ?? null
  const score = workScore(accepted)

  return (
    <div className="panes two work">
      <section className="pane">
        <p className="label">Problem</p>
        <Md>{exercise.problem}</Md>
        <p className="label">Your solution{accepted.length ? `, ${accepted.length} step${accepted.length > 1 ? 's' : ''} accepted` : ''}</p>
        {accepted.length || graded ? (
          <ol className="work-steps">
            {accepted.map((a, i) => <Step key={i} n={i + 1} step={a} />)}
            {fork !== null && graded.lines.slice(fork).map((t, j) => (
              <Step key={`f${j}`} n={accepted.length + j + 1} step={{ text: t, ...graded.steps[fork + j] }} />
            ))}
          </ol>
        ) : (
          <p className="why">Write the whole thing on the right, one step per line. Each step gets graded, not just the answer.</p>
        )}
      </section>

      <section className="pane">
        {done && (
          <div className="res" style={{ marginTop: 0 }}>
            <div className="score">{score}<small> /100</small></div>
            <p className="why">Full credit for steps you found yourself, less after a hint, little once a step was shown.</p>
            <details className="work-ref">
              <summary>Compare with an expert route</summary>
              <ol>{exercise.reference.map((r, i) => <li key={i}><Md>{r}</Md></li>)}</ol>
            </details>
            <button className="btn" onClick={() => onDone(score)}>Record it</button>
          </div>
        )}
        {!done && fork !== null && (
          <div className="work-fork">
            <p className="label">Step {accepted.length + 1} went wrong</p>
            {graded.steps[fork].note && <p>{graded.steps[fork].note}</p>}
            {graded.hint && <p className="work-hint"><b>Hint:</b> {graded.hint}</p>}
            {!showFix && tries >= 2 && graded.fix && (
              <button className="btn ghost sm" onClick={() => setShowFix(true)}>Show the fix</button>
            )}
            {!showFix && tries < 2 && <p className="why">Redo it from this step. Your earlier steps stay.</p>}
          </div>
        )}

        {!done && showFix && (
          <div className="work-fix">
            <p className="label">The next step</p>
            <Md>{graded.fix}</Md>
            {graded.options.length > 0 && (
              <>
                <p className="label">What an expert weighs here</p>
                <ul className="work-options">
                  {graded.options.map((o, i) => (
                    <li key={i} className={o.verdict}><span>{o.verdict === 'best' ? 'Best' : o.verdict === 'weak' ? 'Weak' : 'OK'}</span><div><Md>{o.step}</Md>{o.why && <small>{o.why}</small>}</div></li>
                  ))}
                </ul>
              </>
            )}
            <label className="label" htmlFor="why">Why is this the right step? In your own words.</label>
            <textarea id="why" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
            {reasonNote && !reasonNote.ok && <p className="bad">{reasonNote.feedback || 'Not quite the reason.'}</p>}
            <div className="row" style={{ margin: 0 }}>
              <button className="btn" onClick={checkReason} disabled={!reason.trim() || Boolean(busy)}>{busy || 'Check my reason'}</button>
              {reasonNote && !reasonNote.ok && <button className="btn ghost sm" onClick={() => takeFix(false)}>Continue anyway</button>}
            </div>
          </div>
        )}

        {!done && !showFix && (
          <>
            <label className="label" htmlFor="attempt">
              {accepted.length ? `Continue from step ${accepted.length + 1}` : 'Your attempt'}
            </label>
            <textarea
              id="attempt"
              className="mono grow"
              rows={10}
              value={draft}
              placeholder={'One step per line, e.g.\nWrite the loss for one example\nTake the derivative with respect to w\n…'}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => (e.metaKey || e.ctrlKey) && e.key === 'Enter' && !busy && submit()}
              aria-label="Your attempt"
            />
            {graded && fork === null && !done && <p className="good">Correct so far. Keep going.</p>}
            {error && <p className="bad">{error}</p>}
            <div className="row" style={{ margin: 0 }}>
              <button className="btn" onClick={submit} disabled={!draft.trim() || Boolean(busy)}>{busy || 'Grade my steps'}</button>
            </div>
          </>
        )}
      </section>
    </div>
  )
}

function Step({ n, step }) {
  const tag = step.grade === 'fixed' ? 'fixed' : step.grade
  return (
    <li className="work-step" data-grade={tag}>
      <span className="n">{n}</span>
      <div className="grow">
        <Md>{step.text}</Md>
        {step.note && <small>{step.note}</small>}
      </div>
      <span className="grade" data-grade={tag}>{LABEL[tag]}{step.hinted && PASSING.has(step.grade) ? ', after a hint' : ''}</span>
    </li>
  )
}
