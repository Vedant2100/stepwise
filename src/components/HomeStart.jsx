import { DEMOS } from '../lib/demos.js'
import { envFor } from '../lib/planner.js'
import { BLOG, CS336, CS336_LECTURES, NEETCODE, REPO, RIE, STARTER_LABELS } from '../lib/starters.js'
import { PlayIcon } from './Icons.jsx'

const DEMO = 'Gradient descent, from scratch'
const VERB = { sim: 'Play', work: 'Derive', drill: 'Recall', code: 'Code', trace: 'Trace', readcode: 'Debug', sort: 'Order', interview: 'Speak', explain: 'Explain', notebook: 'Analyse' }
const CARDS = {
  'Recruiter screen for a robotics field engineer role at a warehouse robotics company like Nimble or Contoro': { kind: 'interview', about: 'The first call for a field engineer role: background, work authorization, start date. Answer out loud.', go: 'Start' },
  [BLOG]: { kind: 'read', title: 'LLM-powered autonomous agents', about: 'Lilian Weng’s post, read in key lines, with a diagram of its ideas.', go: 'Read' },
  [RIE]: { kind: 'code', about: 'Seven papers built from scratch in PyTorch, from ViT and GPT to Mamba and DPO, each with its training pipeline and tests.', go: 'Start' },
  [REPO]: { kind: 'code', about: '117 coding exercises from Taosheng-ty/llm_exercise, from GAE to GRPO, each checked by the repo’s own tests.', go: 'Start' },
  [CS336]: { kind: 'code', about: 'A grand climb of six climbs, 115 steps: tokenizer and Transformer, systems, scaling laws, data, RL alignment, then inference.', go: 'Start' },
  [CS336_LECTURES]: { kind: 'code', about: 'A grand climb of all 18 Spring 2026 lectures, 129 steps, from the slides, lecture notes and recordings, with what was said aloud linked to the moment in the video.', go: 'Start' },
  [NEETCODE]: { kind: 'code', about: 'The 150 interview problems in NeetCode’s roadmap order, with tests checked against NeetCode’s solutions.', go: 'Start' },
}

export default function HomeStart({ starters, started = {}, busy, onStarter, onContinue, onWatch }) {
  const demo = starters.includes(DEMO) && DEMOS[DEMO]
  const rest = starters.filter((s) => s !== DEMO)
  const steps = demo ? `${demo.concepts.length} steps: ${demo.concepts.map((c) => VERB[envFor(c.type)]).filter(Boolean).join(', ').toLowerCase()}.` : ''
  const go = (s) => (started[s] ? onContinue(started[s]) : onStarter(s))
  return (
    <section className="home" aria-labelledby="ready-title">
      <div className="ready-head">
        <h2 id="ready-title" className="ready-title"><span>Ready-made </span>climbs</h2>
      </div>
      {demo && (
        <article className="climb-hero">
          <div className="climb-copy">
            <h2>{DEMO}</h2>
            <p>{steps}</p>
            <div className="climb-actions">
              <button className="climb-start" onClick={() => go(DEMO)} disabled={busy}>{started[DEMO] ? 'Continue' : 'Start the climb'}</button>
              <button className="climb-watch" onClick={onWatch}><PlayIcon /> Watch 1 min</button>
            </div>
          </div>
        </article>
      )}
      {rest.length > 0 && (
        <div className="climb-cards">
          {rest.map((s) => {
            const card = CARDS[s] ?? { kind: 'interview', about: '', go: 'Start' }
            return (
              <article key={s} className={`climb-card is-${card.kind}`} title={card.about}>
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
