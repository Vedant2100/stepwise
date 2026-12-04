import { DEMOS } from '../lib/demos.js'
import { envFor } from '../lib/planner.js'
import { STARTER_LABELS, isLinkStarter } from '../lib/starters.js'
import { EnvIcon, PlayIcon } from './Icons.jsx'

const DEMO = 'Gradient descent, from scratch'
const VERB = { sim: 'Play', work: 'Derive', drill: 'Recall', code: 'Code', trace: 'Trace', readcode: 'Debug', sort: 'Order', interview: 'Speak', explain: 'Explain', notebook: 'Analyse' }

// The start screen under the input: the demo climb drawn as a staircase, then the other ready-made climbs.
export default function HomeStart({ starters, busy, onStarter, onWatch }) {
  const demo = starters.includes(DEMO) && DEMOS[DEMO]
  const rest = starters.filter((s) => s !== DEMO)
  return (
    <section className="home" aria-label="Ready-made climbs">
      {demo && (
        <article className="climb-hero">
          <div className="climb-copy">
            <h2>{DEMO}</h2>
            <p>Eight steps. Each one opens the workspace that fits it.</p>
            <div className="climb-actions">
              <button className="climb-start" onClick={() => onStarter(DEMO)} disabled={busy}>Start the climb</button>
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
        <div className="ready">
          <h2>Ready-made climbs</h2>
          <ul>
            {rest.map((s) => (
              <li key={s}>
                <button onClick={() => onStarter(s)} disabled={busy} title={s}>
                  <b>{STARTER_LABELS[s]}</b>
                  <small>{isLinkStarter(s) ? 'Lilian Weng’s blog, read in key lines' : s === STARTER_LABELS[s] ? '' : s}</small>
                  <span className="ready-go">Start</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
