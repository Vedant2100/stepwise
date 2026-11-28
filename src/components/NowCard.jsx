import { isMastered } from '../lib/learner.js'
import { ENVIRONMENTS } from '../lib/planner.js'
import { EnvIcon } from './Icons.jsx'

const fmtDate = (t) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

// The one thing to do now: the step that's open, or the next one the planner picked.
export default function NowCard({ open, pick, track, day, nextReview, busy, onResume, onStart, onSkip, onProgress }) {
  const shown = open ?? (pick && { env: pick.env, concept: pick.step.concept, mode: pick.step.mode, track: pick.track })
  const goal = shown?.track ?? track
  return (
    <section className="now-card" aria-label="Next step">
      {shown ? (
        <>
          <p className="now-label">{open ? 'In progress' : shown.mode === 'review' ? 'Review' : 'Next'}</p>
          <h2>{shown.concept.name}</h2>
          <p className="now-env">
            {(() => { const Icon = EnvIcon[shown.env]; return <Icon /> })()}
            {ENVIRONMENTS[shown.env].label}
            {goal && goal !== track && <span className="now-goal">{goal.title}</span>}
          </p>
          <div className="row">
            {open
              ? <button className="btn" onClick={onResume} disabled={busy}>Resume</button>
              : <button className="btn" onClick={onStart} disabled={busy}>Start</button>}
            {open && <button className="btn ghost" onClick={onSkip} disabled={busy}>Skip</button>}
          </div>
        </>
      ) : (
        <>
          <p className="now-label">All caught up</p>
          <h2>Everything is mastered.</h2>
          {nextReview && <p className="why">Next review on {fmtDate(nextReview)}. Add something new below.</p>}
        </>
      )}
      {goal && <Steps track={goal} current={shown?.concept.id} />}
      <p className="now-day">
        Today {day.done}/{day.goal}
        {day.streak > 0 && <span>{day.streak}-day streak</span>}
        <button className="linkish" onClick={onProgress}>All progress</button>
      </p>
    </section>
  )
}

function Steps({ track, current }) {
  const mastered = track.concepts.filter(isMastered).length
  return (
    <div className="now-steps">
      <ol aria-label={`${track.title}: ${mastered} of ${track.concepts.length} mastered`}>
        {track.concepts.map((c) => (
          <li key={c.id} title={c.name} className={c.id === current ? 'cur' : isMastered(c) ? 'done' : c.attempts ? 'tried' : ''} />
        ))}
      </ol>
      <span>{mastered} of {track.concepts.length} mastered</span>
    </div>
  )
}
