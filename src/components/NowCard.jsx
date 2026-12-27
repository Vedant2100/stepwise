import { isMastered } from '../lib/learner.js'
import { ENVIRONMENTS } from '../lib/planner.js'
import { EnvIcon } from './Icons.jsx'
import Staircase from './Staircase.jsx'
import { usePhone } from '../lib/usePhone.js'

const fmtDate = (t) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

export default function NowCard({ open, pick, track, nextReview, busy, onResume, onStart, onSkip, onPick, onReps, compact = false, here = null }) {
  const shown = open ?? (pick && { env: pick.env, concept: pick.step.concept, mode: pick.step.mode, track: pick.track })
  const goal = shown?.track ?? track
  const current = shown?.concept.id
  const mastered = goal ? goal.concepts.filter(isMastered).length : 0
  const Icon = shown && EnvIcon[shown.env]
  const phone = usePhone()
  return (
    <>
      <section className={`now-card${compact ? ' compact' : ''}`} aria-label="Next step">
        <div className="now-main">
          {shown ? (
            <>
              {(open || shown.mode === 'review') && <p className="now-label">{open ? 'In progress' : 'Review'}</p>}
              <h2>{shown.concept.name}</h2>
              <p className="now-env">
                <Icon />
                {ENVIRONMENTS[shown.env].label}
                {goal && goal !== track && <span className="now-goal">{goal.title}</span>}
              </p>
              <div className="row">
                {compact ? null : open
                  ? <button className="btn" onClick={onResume} disabled={busy}>Resume</button>
                  : <button className="btn" onClick={onStart} disabled={busy}>Start</button>}
                {open && <button className="btn ghost" onClick={onSkip} disabled={busy}>Skip</button>}
                {goal && <button className="btn ghost reps-btn" onClick={() => onReps(goal)} disabled={busy}>Quick reps</button>}
              </div>
            </>
          ) : (
            <>
              <p className="now-label">All caught up</p>
              <h2>Everything is mastered</h2>
              {nextReview && <p className="why">Next review on {fmtDate(nextReview)}</p>}
              {goal && <div className="row"><button className="btn ghost reps-btn" onClick={() => onReps(goal)} disabled={busy}>Quick reps</button></div>}
            </>
          )}
        </div>
        {goal && (
          <div className="now-climb">
            {phone ? (
              <Staircase concepts={goal.concepts} here={here ?? current} onPick={(c) => onPick(goal, c)} />
            ) : (
              <div className="now-line" role="img" aria-label="Progress up the climb">
                {goal.concepts.map((c) => (
                  <i key={c.id} className={isMastered(c) ? 'done' : c.id === (here ?? current) ? 'here' : undefined} title={c.name} onClick={() => onPick(goal, c)} />
                ))}
              </div>
            )}
            <p>{mastered} of {goal.concepts.length} mastered</p>
          </div>
        )}
      </section>

    </>
  )
}
