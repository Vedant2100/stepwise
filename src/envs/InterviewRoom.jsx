import { useEffect, useRef, useState } from 'react'
import { ask } from '../lib/llm.js'
import { gradeInterviewPrompt, system } from '../lib/prompts.js'
import { PASS } from '../lib/learner.js'
import { CheckIcon, SpeakerIcon } from '../components/Icons.jsx'
import { canDictate, createDictation } from '../lib/dictation.js'
import { prefetchVoice, speakAloud, stopVoice, unlockAudio, useVoice, warmVoice } from '../lib/voice.js'
import Record from '../components/Record.jsx'
import Md from '../components/Md.jsx'
import { plain } from '../lib/plain.js'
import { Check, Go } from '../components/Act.jsx'

const SR = typeof navigator !== 'undefined' && canDictate()
const VOICE_KEY = 'stepwise.interviewVoice'
// No AI can review the answer: no access code, none connected to this Stepwise, or offline.
const noReview = (e) => e.status === 401 || e.status === 0 || (e.status === 500 && /connected to an AI/.test(e.message))
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

// The screen shows a question with its Markdown; the voice reads it as plain
// words, so no "asterisk" or "dollar" is ever spoken.
export const speak = (text, on) => on && speakAloud(plain(text))

// A follow-up is asked only when it is written out in full: a [placeholder] or
// {slot} left in its words means it isn't. Markdown links and TeX braces are
// formatting, not placeholders, so the check reads the plain words.
export const spoken = (t) => (typeof t === 'string' && t.trim() && !/\[[^\]]*\]|\{[^}]*\}/.test(plain(t)) ? t.trim() : '')

// A score as a bar against the pass mark, for the summary.
function Meter({ score }) {
  return (
    <span className="iv-meter" aria-hidden="true">
      <i className={score >= PASS ? 'ok' : 'miss'} style={{ width: `${Math.max(2, score)}%` }} />
      <u style={{ left: `${PASS}%` }} />
    </span>
  )
}

export default function InterviewRoom({ exercise, track, onDone }) {
  const [i, setI] = useState(0)
  const [followup, setFollowup] = useState(false)
  const [probeText, setProbeText] = useState('')
  const [phase, setPhase] = useState('ready')
  const [answer, setAnswer] = useState('')
  const [elapsed, setElapsed] = useState(0)
  const [result, setResult] = useState(null)
  const [scores, setScores] = useState([])
  const [history, setHistory] = useState([])
  const weak = useRef([])
  const [voice, setVoice] = useState(() => localStorage.getItem(VOICE_KEY) !== 'off')
  const model = useVoice()
  const [listening, setListening] = useState(false)
  const [error, setError] = useState('')
  const [micStatus, setMicStatus] = useState('')
  const [ticked, setTicked] = useState([])
  const dictation = useRef(null)
  const base = useRef('')
  const latest = useRef('')
  useEffect(() => { latest.current = answer }, [answer])
  const started = useRef(0)

  const done = i >= exercise.questions.length
  const q = exercise.questions[Math.min(i, exercise.questions.length - 1)]
  const asked = followup ? probeText : q.ask
  const target = Math.max(20, Math.min(240, Number(q.seconds) || 90))

  useEffect(() => { warmVoice() }, [])
  useEffect(() => { localStorage.setItem(VOICE_KEY, voice ? 'on' : 'off'); if (voice) prefetchVoice(exercise.questions.map((x) => plain(x.ask))) }, [voice]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!done && phase === 'ready') speak(asked, voice) }, [i, followup]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { stopVoice(); dictation.current?.stop() }, [])
  useEffect(() => {
    const on = () => unlockAudio()
    window.addEventListener('pointerdown', on, true)
    window.addEventListener('keydown', on, true)
    return () => { window.removeEventListener('pointerdown', on, true); window.removeEventListener('keydown', on, true) }
  }, [])
  useEffect(() => {
    if (phase !== 'answering') return
    const t = setInterval(() => setElapsed((Date.now() - started.current) / 1000), 250)
    return () => clearInterval(t)
  }, [phase])

  function listen() {
    if (!SR) return
    setError('')
    base.current = answer.trim()
    const d = createDictation({
      lang: navigator.language || 'en-US',
      onText: (t) => { latest.current = [base.current, t].filter(Boolean).join(' '); setAnswer(latest.current) },
      onStatus: setMicStatus,
      onError: (m) => { setError(m); setListening(false) },
    })
    dictation.current = d
    d.start()
    setListening(true)
  }
  async function stopListening() {
    const d = dictation.current
    dictation.current = null
    setListening(false)
    if (d) await d.stop()
    setMicStatus('')
  }

  function begin() {
    stopVoice()
    setAnswer('')
    setError('')
    setElapsed(0)
    started.current = Date.now()
    setPhase('answering')
    if (SR) listen()
  }

  async function finish() {
    const took = Math.round((Date.now() - started.current) / 1000)
    setElapsed(took)
    setPhase('grading')
    await stopListening()
    const answer = latest.current
    if (!answer.trim()) { setPhase('answering'); return setError('Nothing was heard. Speak again or type your answer.') }
    try {
      const r = await ask(system(track), gradeInterviewPrompt(asked, q.strong, answer, target, took, track.interview ? track.context : ''))
      const score = Math.max(0, Math.min(100, Math.round(Number(r.score) || 0)))
      const res = { ...r, score, took, missing: Array.isArray(r.missing) ? r.missing : [] }
      setResult(res)
      if (res.weak) weak.current.push(res.weak)
      setHistory((h) => [...h, { ask: asked, followup, score }])
      if (!followup) setScores((s) => [...s, score])
      if (voice && !followup && score < PASS) prefetchVoice([plain(spoken(res.followup) || spoken(q.followup))])
      setPhase('graded')
    } catch (e) {
      // With no AI to review it, the learner checks the answer against what a strong one
      // covers, and the check says so; any other failure shows its error.
      if (noReview(e) && q.strong?.length) { setTicked([]); return setPhase('self') }
      setError(e.message)
      setPhase('answering')
      started.current = Date.now() - took * 1000
    }
  }

  function scoreSelf() {
    const all = q.strong.length
    const score = Math.round((100 * ticked.length) / all)
    setResult({ score, took: elapsed, verdict: `Covered ${ticked.length} of ${all}`, weak: '', tighter: '', followup: '', missing: q.strong.filter((_, k) => !ticked.includes(k)) })
    setHistory((h) => [...h, { ask: asked, followup, score }])
    if (!followup) setScores((s) => [...s, score])
    setPhase('graded')
  }

  function next() {
    const probe = !followup && result.score < PASS && (spoken(result.followup) || spoken(q.followup))
    setResult(null)
    setAnswer('')
    setPhase('ready')
    if (probe) { setProbeText(probe); return setFollowup(true) }
    setFollowup(false)
    setI((n) => n + 1)
  }

  if (done) {
    const avg = Math.round(scores.reduce((a, b) => a + b, 0) / Math.max(1, scores.length))
    return (
      <div className="panes center">
        <section className="pane interview">
          <p className="label">Interview over</p>
          <div className="score">{avg}<small> /100 average</small></div>
          <ul className="steps">
            {history.map((h, k) => (
              <li key={k}><b className={h.score >= PASS ? 'good' : 'bad'}>{h.score}</b><div className="grow">{h.followup && <span className="why">Follow-up: </span>}<Md inline>{h.ask}</Md></div><Meter score={h.score} /></li>
            ))}
          </ul>
          <Record onClick={() => onDone(avg, weak.current.slice(-2).join(' '))}>Record it</Record>
        </section>
      </div>
    )
  }

  const over = elapsed > target
  return (
    <div className="panes center">
      <section className="pane interview">
        <div className="iv-top">
          <span className="why">{(typeof exercise.role === 'string' && exercise.role.split(/[,(]/)[0].trim()) || 'Interviewer'} <span className="iv-n">Question {i + 1} of {exercise.questions.length}</span>{followup && <span className="iv-tag">Follow-up</span>}</span>
          {window.AudioContext && (
            <button className={`icon-btn${voice && model.waiting ? ' iv-wait' : ''}`} aria-pressed={voice} onClick={() => setVoice(!voice)} aria-label={voice ? 'Stop reading questions aloud' : 'Read questions aloud'} title={voice ? 'Questions are read aloud' : 'Questions are silent'}>
              <SpeakerIcon on={voice} />
            </button>
          )}
        </div>
        {voice && model.error && (
          <p className="bad iv-voice" role="alert">{model.error} <button className="linkish" onClick={() => speak(asked, true)}>Try again</button></p>
        )}
        <p className="iv-q"><Md inline>{asked}</Md></p>
        {phase === 'ready' && (
          <>
            <div className="row">
              <button className="btn iv-start" onClick={begin}>{SR ? 'Start answering' : 'Start the clock'}</button>
              {voice && <button className="btn ghost iv-replay" onClick={() => (model.blocked ? unlockAudio() : speak(asked, true))}>Play the question</button>}
            </div>
          </>
        )}

        {phase !== 'ready' && (
          <>
            <div className={`iv-clock${over ? ' over' : ''}`} role="timer" aria-label={`${mmss(elapsed)} of ${mmss(target)}`}>
              <div className="bar"><i style={{ width: `${Math.min(100, (elapsed / target) * 100)}%` }} /></div>
              <span>{mmss(elapsed)} / {mmss(target)}</span>
              {(listening || micStatus) && <span className="live">{micStatus || 'Listening'}</span>}
            </div>
            <textarea
              style={{ minHeight: 160, maxHeight: '40vh' }}
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              disabled={phase !== 'answering'}
              placeholder={SR ? 'Speak or type your answer' : 'Type your answer'}
              aria-label="Your answer"
            />
          </>
        )}
        {phase === 'answering' && (
          <div className="row">
            <Check label="Done answering" onClick={finish} disabled={!answer.trim() && !listening} />
            {SR && (listening ? <button className="btn ghost" onClick={stopListening}>Pause mic</button> : <button className="btn ghost" onClick={listen}>Speak</button>)}
          </div>
        )}
        {phase === 'grading' && <p className="why">{micStatus || 'Reviewing your answer…'}</p>}
        {error && <p className="bad" role="alert">{error}</p>}

        {phase === 'self' && (
          <div className="res iv-self">
            <p className="label">No AI review here, so check it yourself: tick what your answer did</p>
            <ul>
              {q.strong.map((m, k) => {
                const on = ticked.includes(k)
                return (
                  <li key={k}>
                    <button className={`iv-tick${on ? ' on' : ''}`} aria-pressed={on} onClick={() => setTicked((t) => (on ? t.filter((x) => x !== k) : [...t, k]))}>
                      <span className="iv-box" aria-hidden="true"><CheckIcon /></span>
                      <Md inline>{m}</Md>
                    </button>
                  </li>
                )
              })}
            </ul>
            <Go onClick={scoreSelf}>Score it</Go>
          </div>
        )}

        {phase === 'graded' && result && (
          <div className="res">
            <div className="score">{result.score}<small> /100</small></div>
            <p><b><Md inline>{result.verdict}</Md></b> <span className="why">({mmss(result.took)} against a {mmss(target)} target)</span></p>
            {result.weak && <><p className="label">What was weak</p><Md>{result.weak}</Md></>}
            {result.missing.length > 0 && <><p className="label">What was missing</p><ul>{result.missing.map((m, k) => <li key={k}><Md inline>{m}</Md></li>)}</ul></>}
            {result.tighter && <><p className="label">A tighter version, in your words</p><blockquote className="primer"><Md>{result.tighter}</Md></blockquote></>}
            <Go onClick={next}>
              {!followup && result.score < PASS && (spoken(result.followup) || spoken(q.followup)) ? 'Take the follow-up' : i + 1 < exercise.questions.length ? 'Next question' : 'Finish'}
            </Go>
          </div>
        )}
      </section>
    </div>
  )
}
