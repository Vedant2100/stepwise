import { DEMOS } from '../lib/demos.js'
import { envFor } from '../lib/planner.js'
import { STARTER_LABELS, isLinkStarter } from '../lib/starters.js'
import { EnvIcon, PlayIcon } from './Icons.jsx'

const DEMO = 'Gradient descent, from scratch'
const VERB = { sim: 'Play', work: 'Derive', drill: 'Recall', code: 'Code', trace: 'Trace', readcode: 'Debug', sort: 'Order', interview: 'Speak', explain: 'Explain', notebook: 'Analyse' }
const ABOUT = {
  'Robotics field engineer interview prep (warehouse robot fleets)': 'A mock interview you answer out loud',
}

// The three ready-made climbs, under one heading: the demo drawn as a staircase, then the other two.
// A climb you've already started says Continue and takes you back to it.
export default function HomeStart({ starters, started = {}, busy, onStarter, onContinue, onWatch }) {
  const demo = starters.includes(DEMO) && DEMOS[DEMO]
  const rest = starters.filter((s) => s !== DEMO)
  const go = (s) => (started[s] ? onContinue(started[s]) : onStarter(s))
  return (
    <section className="home" aria-labelledby="ready-title">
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
        <ul className="ready">
          {rest.map((s) => (
            <li key={s}>
              <button onClick={() => go(s)} disabled={busy} title={s}>
                <b>{STARTER_LABELS[s]}</b>
                <small>{isLinkStarter(s) ? 'Lilian Weng’s blog, read in key lines' : ABOUT[s] ?? ''}</small>
                <span className="ready-go">{started[s] ? 'Continue' : 'Start'}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
