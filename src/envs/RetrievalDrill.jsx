import { useEffect, useState } from 'react'
import Record from '../components/Record.jsx'
import Md from '../components/Md.jsx'
import { splitSource } from '../lib/brief.js'
import { Check } from '../components/Act.jsx'

const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

export default function DrillWorkspace({ exercise, onDone, active }) {
  const [k, setK] = useState(0)
  const [input, setInput] = useState('')
  const [shown, setShown] = useState(false)
  const [marks, setMarks] = useState([])

  const cards = exercise.cards
  const right = marks.filter(Boolean).length
  const streak = marks.length - (marks.lastIndexOf(false) + 1)
  const finished = k === cards.length

  function mark(correct) {
    setMarks([...marks, correct])
    setK(k + 1)
    setInput('')
    setShown(false)
  }

  function reveal() {
    if (norm(input) && norm(input) === norm(cards[k].back)) mark(true)
    else setShown(true)
  }

  useEffect(() => {
    if (!active || !shown) return
    const onKey = (e) => {
      if (e.key === '1') mark(false)
      if (e.key === '2') mark(true)
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  })

  return (
    <div className="panes center">
      <section className="pane" style={{ alignSelf: 'start' }}>
        <div className="dots-row" aria-label={`${marks.length} of ${cards.length} cards done`}>
          {cards.map((_, n) => <i key={n} className={n < marks.length ? (marks[n] ? 'ok' : 'no') : n === k ? 'now' : ''} />)}
        </div>
        <p className="why">{finished ? 'Deck done' : `Card ${k + 1} of ${cards.length}`}{streak > 1 ? `, ${streak} in a row` : ''}</p>
        {finished ? (
          <div className="res" style={{ marginTop: 0 }}>
            <div className="score">{right}/{cards.length}</div>
            <Record onClick={() => onDone(Math.round((right / cards.length) * 100))}>Record it</Record>
          </div>
        ) : (
          <>
            <div className={`flash${shown ? ' flipped' : ''}${String(cards[k].front).length > 90 ? ' long' : ''}`}>
              <div className="flash-front"><Md>{cards[k].front}</Md></div>
              {shown && <div className="back"><Md>{splitSource(cards[k].back).body}</Md></div>}
            </div>
            {!shown ? (
              <>
                <input
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && reveal()}
                  placeholder="Your answer, or Enter to flip"
                  autoFocus={active}
                  aria-label="Your answer"
                />
                <div className="row" style={{ margin: 0 }}><Check label="Check" onClick={reveal} /></div>
              </>
            ) : (
              <div className="row" style={{ margin: 0 }}>
                {input && <span className="why">You said: “{input}”</span>}
                <button className="btn ghost" onClick={() => mark(false)} title="Missed it (press 1)" aria-keyshortcuts="1">Missed it</button>
                <button className="btn ghost" onClick={() => mark(true)} title="I had it (press 2)" aria-keyshortcuts="2">I had it</button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  )
}
