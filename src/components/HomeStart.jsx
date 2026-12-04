import { DEMOS } from '../lib/demos.js'
import { isMastered } from '../lib/learner.js'
import { envFor } from '../lib/planner.js'
import { STARTER_LABELS, isLinkStarter } from '../lib/starters.js'
import { EnvIcon, PlayIcon } from './Icons.jsx'

const DEMO = 'Gradient descent, from scratch'
const VERB = { sim: 'Play', work: 'Derive', drill: 'Recall', code: 'Code', trace: 'Trace', readcode: 'Debug', sort: 'Order', interview: 'Speak', explain: 'Explain', notebook: 'Analyse' }
const ABOUT = {
  'Recruiter screen for a robotics field engineer role at a warehouse robotics company like Nimble or Contoro': 'The first call for a field engineer role: background, work authorization, start date. Answer out loud.',
}

// The three ready-made climbs, under one heading: the demo drawn as a staircase, then the other two.
// A climb you've already started says Continue and takes you back to it.
export default function HomeStart({ goals = [], starters, started = {}, busy, onStarter, onContinue, onWatch }) {
  const demo = starters.includes(DEMO) && DEMOS[DEMO]
  const rest = starters.filter((s) => s !== DEMO)
  const go = (s) => (started[s] ? onContinue(started[s]) : onStarter(s))
  return (
    <section className="home" aria-labelledby="ready-title">
      {goals.length > 0 && (
        <>
          <h2 className="ready-title">Your goals</h2>
          <ul className="ready your-goals">
            {goals.slice(0, 6).map((t) => {
              const done = t.concepts.filter(isMastered).length
              return (
                <li key={t.id}>
                  <button onClick={() => onContinue(t.id)} title={t.title}>
                    <b>{t.title}</b>
                    <small className="goal-meter" aria-label={`${done} of ${t.concepts.length} mastered`}><i style={{ width: `${(done / t.concepts.length) * 100}%` }} /></small>
                    <span className="ready-go">{done}/{t.concepts.length}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </>
      )}
      <h2 id="ready-title" className="ready-title">Ready-made climbs</h2>
      {demo && (
        <article className="climb-hero">
          <div className="climb-copy">
            <h2>{DEMO}</h2>
            <p>Eight steps. Each one opens the workspace that fits it.</p>
            <div className="climb-actions">
              <button className="climb-start" onClick={() => go(DEMO)} disabled={busy}>{started[DEMO] ? 'Continue' : 'Start the climb'}</button>
              <button className="climb-watch" onClick={onWatch}><PlayIcon /> Watch 1 min</button>
            </div>
          </div>
          <ol className="stairs" aria-label="Its eight steps">
            {demo.concepts.map((c, i) => {
              const env = envFor(c.type)
              const Icon = EnvIcon[env]
              return <li key={c.id} style={{ '--i': i }} title={c.name}><Icon /><span>{VERB[env] || c.name}</span></li>
            })}
          </ol>
        </article>
      )}
      {rest.length > 0 && (
        <div className="climb-cards">
          {rest.map((s) => {
            const link = isLinkStarter(s)
            return (
              <article key={s} className={`climb-card ${link ? 'is-read' : 'is-interview'}`}>
                <div className="card-art" aria-hidden="true">
                  {link ? (
                    <span className="mini-page">
                      <i /><i /><i className="hl" /><i /><i className="short" />
                      <span className="mini-bubble">what it means</span>
                    </span>
                  ) : (
                    <span className="mini-wave">
                      <EnvIcon.interview />
                      {[8, 16, 26, 14, 30, 20, 10, 24, 12, 6].map((h, k) => <i key={k} style={{ height: h, '--k': k }} />)}
                    </span>
                  )}
                </div>
                <div className="card-copy">
                  <h3>{link ? 'LLM-powered autonomous agents' : STARTER_LABELS[s]}</h3>
                  <p>{link ? 'Lilian Weng’s post, read in key lines, with a diagram of its ideas.' : ABOUT[s]}</p>
                  <button className="card-go" onClick={() => go(s)} disabled={busy} title={s}>{started[s] ? 'Continue' : link ? 'Read it' : 'Start the screen'}</button>
                </div>
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}
