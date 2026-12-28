import { DEMOS } from '../lib/demos.js'
import { envFor } from '../lib/planner.js'
import { BLOG, CS336, CS336_LECTURES, NEETCODE, REPO, RIE, STARTER_LABELS } from '../lib/starters.js'
import { EnvIcon, PlayFill, PlayIcon } from './Icons.jsx'
import Md from './Md.jsx'
import { plain } from '../lib/plain.js'

const DEMO = 'Gradient descent, from scratch'
const VERB = { sim: 'Play', work: 'Derive', drill: 'Recall', code: 'Code', trace: 'Trace', readcode: 'Debug', sort: 'Order', interview: 'Speak', explain: 'Explain', notebook: 'Analyse' }
const CARDS = {
  'Recruiter screen for a robotics field engineer role at a warehouse robotics company like Nimble or Contoro': { kind: 'interview', about: 'The first call for a field engineer role: background, work authorization, start date. Answer out loud.', go: 'Start' },
  [BLOG]: { kind: 'read', title: 'LLM-powered autonomous agents', about: 'Lilian Weng’s post, read in key lines, with a diagram of its ideas.', go: 'Read' },
  [RIE]: { kind: 'code', about: 'Seven papers built from scratch in PyTorch, from ViT and GPT to Mamba and DPO, each with its training pipeline and tests.', go: 'Start' },
  [REPO]: { kind: 'code', about: '117 coding exercises from Taosheng-ty/llm_exercise, from GAE to GRPO, each checked by the repo’s own tests.', go: 'Start' },
  [CS336]: { kind: 'code', about: 'A grand climb of six climbs, 123 steps: tokenizer and Transformer, systems, scaling laws, data, RL alignment, then inference.', go: 'Start' },
  [CS336_LECTURES]: { kind: 'code', about: 'A grand climb of all 18 Spring 2026 lectures, 143 steps, from the slides, lecture notes and recordings, with what was said aloud linked to the moment in the video.', go: 'Start' },
  [NEETCODE]: { kind: 'code', about: 'The 150 interview problems in NeetCode’s roadmap order, with tests checked against NeetCode’s solutions.', go: 'Start' },
}

export default function HomeStart({ starters, started = {}, busy, onStarter, onContinue, onWatch, saved = [], onTakeIn }) {
  const demo = starters.includes(DEMO) && DEMOS[DEMO]
  // The CS336 grand climbs are long courses; they live on the Climbs page, not the home page.
  const rest = starters.filter((s) => s !== DEMO && s !== CS336 && s !== CS336_LECTURES)
  const go = (s) => (started[s] ? onContinue(started[s]) : onStarter(s))
  return (
    <section className="home" aria-labelledby="ready-title">
      <div className="ready-head">
        <h2 id="ready-title" className="ready-title sr-only"><span>Ready-made </span>climbs</h2>
      </div>
      {demo && (
        <article className="climb-hero">
          <div className="climb-copy">
            <h2>{DEMO}</h2>
            <div className="climb-actions">
              <button className="climb-start play" onClick={() => go(DEMO)} disabled={busy} aria-label={started[DEMO] ? 'Continue' : 'Start the climb'} title={started[DEMO] ? 'Continue' : 'Start'}><PlayFill size={20} /></button>
              <button className="climb-watch" onClick={onWatch}><PlayIcon /> Watch 1 min</button>
            </div>
          </div>
          <ol className="stairs" aria-label="Its eight steps">
            {demo.concepts.map((c, i) => {
              const env = envFor(c.type)
              const Icon = EnvIcon[env]
              return <li key={c.id} style={{ '--i': i }} title={plain(c.name)}><Icon /><span>{VERB[env] || <Md inline>{c.name}</Md>}</span></li>
            })}
          </ol>
        </article>
      )}
      {saved.length > 0 && (
        <div className="climb-cards saved-posts">
        <article className="climb-card is-read">
          <div className="card-art" aria-hidden="true">
            <span className="mini-page"><i /><i /><i className="hl" /><i /><i className="short" /></span>
          </div>
          <div className="card-copy">
            <h3><Md inline>{`**${saved.length} saved posts** to take in`}</Md></h3>
            <p><Md inline>{saved.slice(0, 2).map((t) => plain(t.title)).join(' · ') + (saved.length > 2 ? ` · and ${saved.length - 2} more` : '')}</Md></p>
            <button className="card-go play" onClick={onTakeIn} disabled={busy} title="Take them in"><PlayFill size={16} /><span className="sr-only">Take them in</span></button>
          </div>
        </article>
        </div>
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
                  <button className="card-go play" onClick={() => go(s)} disabled={busy} title={s}><PlayFill size={16} /><span className="sr-only">{started[s] ? 'Continue' : card.go}</span></button>
                </div>
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}
