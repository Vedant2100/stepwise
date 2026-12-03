import { isMastered } from '../lib/learner.js'
import { ENVIRONMENTS, envFor } from '../lib/planner.js'
import { BoltIcon, EnvIcon } from './Icons.jsx'
import Staircase from './Staircase.jsx'

const fmtDate = (t) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

// The focus screen: the one step to do now beside the climb it belongs to, then every step of that climb.
export default function NowCard({ open, pick, track, day, nextReview, busy, onResume, onStart, onSkip, onProgress, onPick, onReps }) {
  const shown = open ?? (pick && { env: pick.env, concept: pick.step.concept, mode: pick.step.mode, track: pick.track })
  const goal = shown?.track ?? track
  const current = shown?.concept.id
  const mastered = goal ? goal.concepts.filter(isMastered).length : 0
  const Icon = shown && EnvIcon[shown.env]
  return (
    <>
      <section className="now-card" aria-label="Next step">
        <div className="now-main">
          {shown ? (
            <>
              <p className="now-label">{open ? 'In progress' : shown.mode === 'review' ? 'Review' : 'Next'}</p>
              <h2>{shown.concept.name}</h2>
              <p className="now-env">
                <Icon />
                {ENVIRONMENTS[shown.env].label}
                {goal && goal !== track && <span className="now-goal">{goal.title}</span>}
              </p>
              <div className="row">
                {open
                  ? <button className="btn" onClick={onResume} disabled={busy}>Resume</button>
                  : <button className="btn" onClick={onStart} disabled={busy}>Start</button>}
                {open && <button className="btn ghost" onClick={onSkip} disabled={busy}>Skip</button>}
                {goal && <button className="btn ghost reps-btn" onClick={() => onReps(goal)} disabled={busy}><BoltIcon /> Quick reps</button>}
              </div>
            </>
          ) : (
            <>
              <p className="now-label">All caught up</p>
              <h2>Everything is mastered</h2>
              {nextReview && <p className="why">Next review on {fmtDate(nextReview)}</p>}
              {goal && <div className="row"><button className="btn ghost reps-btn" onClick={() => onReps(goal)} disabled={busy}><BoltIcon /> Quick reps</button></div>}
            </>
          )}
        </div>
        {goal && (
          <div className="now-climb">
            <Staircase concepts={goal.concepts} here={current} onPick={(c) => onPick(goal, c)} />
            <p>{mastered} of {goal.concepts.length} mastered</p>
          </div>
        )}
      </section>

      {goal && <Steps track={goal} current={current} onPick={(c) => onPick(goal, c)} busy={busy} />}

      <p className="now-day">
        <span>Today {Math.min(day.done, day.goal)} of {day.goal}</span>
        {day.streak > 0 && <span>{day.streak}-day streak</span>}
        <button className="linkish" onClick={onProgress}>All progress</button>
      </p>
    </>
  )
}

function Steps({ track, current, onPick, busy }) {
  const done = (id) => isMastered(track.concepts.find((c) => c.id === id))
  const now = Date.now()
  return (
    <section className="steps-list" aria-label={`Steps in ${track.title}`}>
      <h3>Steps</h3>
      <ol>
        {track.concepts.map((c) => {
          const locked = !c.prereqs.every(done)
          const due = c.review && c.review.due <= now
          const state = c.id === current ? 'here' : isMastered(c) ? 'done' : locked ? 'locked' : ''
          return (
            <li key={c.id}>
              <button className={`stair ${state}`} onClick={() => onPick(c)} disabled={busy} title={locked ? 'Needs its prerequisites first' : `Practice ${c.name}`}>
                <span className="dot" aria-hidden="true" />
                <span className="name">{c.name}</span>
                <span className="env">{(() => { const Icon = EnvIcon[envFor(c.type)]; return <Icon /> })()}{ENVIRONMENTS[envFor(c.type)].label}</span>
                <span className="pct">{due ? 'Review due' : state === 'done' ? 'Mastered' : locked ? 'Locked' : `${Math.round(c.pL * 100)}%`}</span>
              </button>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
