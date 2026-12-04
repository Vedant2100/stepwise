import { DEMOS } from '../lib/demos.js'
import { envFor } from '../lib/planner.js'
import { STARTER_LABELS, isCatchUp } from '../lib/starters.js'
import { EnvIcon, PlayIcon } from './Icons.jsx'

const DEMO = 'Gradient descent, from scratch'
const VERB = { sim: 'Play', work: 'Derive', drill: 'Recall', code: 'Code', trace: 'Trace', readcode: 'Debug', sort: 'Order', interview: 'Speak', explain: 'Explain', notebook: 'Analyse' }

// The start screen: the demo climb drawn as a staircase, then quieter ways in.
export default function HomeStart({ starters, busy, onStarter, onWatch, onPasteLink }) {
  const demo = starters.includes(DEMO) && DEMOS[DEMO]
  const catchUp = starters.find(isCatchUp)
  const rest = starters.filter((s) => s !== DEMO && s !== catchUp)
  return (
    <section className="home" aria-label="Ways to start">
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
              return (
                <li key={c.id} style={{ '--i': i }} title={c.name}>
                  <Icon />
                  <span>{VERB[env] || c.name}</span>
                </li>
              )
            })}
          </ol>
        </article>
      )}
      <ul className="ways">
        <li>
          <button className="way" onClick={onPasteLink}>
            <span className="way-icon"><EnvIcon.absorb /></span>
            <span className="way-text"><b>Read a blog post</b><small>Main ideas first, then only the lines that carry them</small></span>
            <span className="way-cta">Paste a link</span>
          </button>
        </li>
        {catchUp && (
          <li>
            <button className="way" onClick={() => onStarter(catchUp)} disabled={busy}>
              <span className="way-icon"><EnvIcon.steps /></span>
              <span className="way-text"><b>Catch me up</b><small>The key and newest posts on {STARTER_LABELS[catchUp].replace(/^Catch me up: /, '')}</small></span>
              <span className="way-cta">Start</span>
            </button>
          </li>
        )}
      </ul>
      {rest.length > 0 && (
        <p className="home-more">
          <span>More climbs</span>
          {rest.map((s) => <button key={s} className="home-link" onClick={() => onStarter(s)} disabled={busy} title={s}>{STARTER_LABELS[s]}</button>)}
        </p>
      )}
    </section>
  )
}
