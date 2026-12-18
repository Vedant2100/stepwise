import { DEMOS } from '../lib/demos.js'
import { isMastered } from '../lib/learner.js'
import { envFor } from '../lib/planner.js'
import { BLOG, CS336, NEETCODE, REPO, RIE, STARTER_LABELS } from '../lib/starters.js'
import { EnvIcon, PlayIcon } from './Icons.jsx'

const DEMO = 'Gradient descent, from scratch'
const VERB = { sim: 'Play', work: 'Derive', drill: 'Recall', code: 'Code', trace: 'Trace', readcode: 'Debug', sort: 'Order', interview: 'Speak', explain: 'Explain', notebook: 'Analyse' }
const CARDS = {
  'Recruiter screen for a robotics field engineer role at a warehouse robotics company like Nimble or Contoro': { kind: 'interview', about: 'The first call for a field engineer role: background, work authorization, start date. Answer out loud.', go: 'Start' },
  [BLOG]: { kind: 'read', title: 'LLM-powered autonomous agents', about: 'Lilian Weng’s post, read in key lines, with a diagram of its ideas.', go: 'Read' },
  [RIE]: { kind: 'code', about: 'Seven papers built from scratch in PyTorch, from ViT and GPT to Mamba and DPO, each with its training pipeline and tests.', go: 'Start' },
  [REPO]: { kind: 'code', about: '117 coding exercises from Taosheng-ty/llm_exercise, from GAE to GRPO, each checked by the repo’s own tests.', go: 'Start' },
  [CS336]: { kind: 'code', about: 'A grand climb of six climbs, 113 steps: tokenizer and Transformer, systems, scaling laws, data, RL alignment, then inference.', go: 'Start' },
  [NEETCODE]: { kind: 'code', about: 'The 150 interview problems in NeetCode’s roadmap order, with tests checked against NeetCode’s solutions.', go: 'Start' },
}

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
      <div className="ready-head">
        <h2 id="ready-title" className="ready-title"><span>Ready-made </span>climbs</h2>
        <a className="agent-link import-btn" href="/mcp" aria-label="Connect your AI agent with MCP">MCP setup ↗</a>
        <button type="button" className="import-btn" onClick={() => window.dispatchEvent(new CustomEvent('stepwise:compose', { detail: '/import ' }))}>Import from GitHub</button>
      </div>
      {demo && (
        <article className="climb-hero">
          <div className="climb-copy">
            <h2>{DEMO}</h2>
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
            const card = CARDS[s] ?? { kind: 'interview', about: '', go: 'Start' }
            return (
              <article key={s} className={`climb-card is-${card.kind}`} title={card.about}>
                <div className="card-art" aria-hidden="true">
                  {card.kind === 'read' ? (
                    <span className="mini-page">
                      <i /><i /><i className="hl" /><i /><i className="short" />
                      <span className="mini-bubble">what it means</span>
                    </span>
                  ) : card.kind === 'code' ? (
                    <span className="mini-page mini-code">
                      <i className="short" /><i /><i className="hl" /><i className="short" /><i />
                      <span className="mini-bubble">6/6 passing</span>
                    </span>
                  ) : (
                    <span className="mini-wave">
                      <EnvIcon.interview />
                      {[8, 16, 26, 14, 30, 20, 10, 24, 12, 6].map((h, k) => <i key={k} style={{ height: h, '--k': k }} />)}
                    </span>
                  )}
                </div>
                <div className="card-copy">
                  <h3>{card.title ?? STARTER_LABELS[s]}</h3>
                  <p>{card.about}</p>
                  <button className="card-go" onClick={() => go(s)} disabled={busy} title={s}>{started[s] ? 'Continue' : card.go}</button>
                </div>
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}
