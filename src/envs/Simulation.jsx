import { useMemo, useState } from 'react'
import Md from '../components/Md.jsx'
import Brief from '../components/Brief.jsx'
import { simPage } from '../lib/simframe.js'
import Record from '../components/Record.jsx'

const isDark = () => {
  const t = document.documentElement.dataset.theme
  return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches
}

export default function SimWorkspace({ exercise, onDone }) {
  const page = useMemo(() => simPage(exercise, isDark()), [exercise])
  const [k, setK] = useState(0)
  const [guess, setGuess] = useState('')
  const [shown, setShown] = useState(false)
  const [marks, setMarks] = useState([])
  const qs = exercise.questions
  const finished = k === qs.length
  const right = marks.filter(Boolean).length

  function mark(correct) {
    setMarks([...marks, correct])
    setK(k + 1)
    setGuess('')
    setShown(false)
  }

  return (
    <div className="panes two">
      <section className="pane">
        <p className="label">Explore</p>
        <Brief>{exercise.intro}</Brief>
        {exercise.chart && <p className="why">The chart shows <Md inline>{exercise.chart}</Md></p>}
        <iframe className="grow sim" title="Simulation" sandbox="allow-scripts" srcDoc={page} />
      </section>
      <section className="pane">
        <p className="label">Predict, then check ({Math.min(k + 1, qs.length)} of {qs.length})</p>
        {finished ? (
          <div className="res" style={{ marginTop: 0 }}>
            <div className="score">{right}/{qs.length}</div>
            <Record onClick={() => onDone(Math.round((right / qs.length) * 100))}>Record it</Record>
          </div>
        ) : (
          <>
            <Md>{qs[k].ask}</Md>
            <textarea rows={3} value={guess} onChange={(e) => setGuess(e.target.value)} placeholder="Your prediction, before you move the slider" disabled={shown} aria-label="Your prediction" />
            {!shown ? (
              <div className="row" style={{ margin: 0 }}>
                <button className="btn" onClick={() => setShown(true)} disabled={!guess.trim()}>Check</button>
              </div>
            ) : (
              <>
                <div className="nudge"><Md>{qs[k].answer}</Md></div>
                <div className="row" style={{ margin: 0 }}>
                  <button className="btn" onClick={() => mark(true)}>I predicted that</button>
                  <button className="btn ghost" onClick={() => mark(false)}>I didn’t</button>
                </div>
              </>
            )}
          </>
        )}
      </section>
    </div>
  )
}
