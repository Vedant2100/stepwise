import { useEffect } from 'react'
import { isMastered } from '../lib/learner.js'
import { warmVoice } from '../lib/voice.js'
import { BoltIcon, PlayFill } from './Icons.jsx'
import Md from './Md.jsx'
import { plain } from '../lib/plain.js'

const SEGMENTS_MAX = 30
const fmtDate = (t) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

export default function NowCard({ open, pick, track, nextReview, busy, onResume, onStart, onPick, onReps, compact = false, here = null }) {
  const shown = open ?? (pick && { env: pick.env, concept: pick.step.concept, mode: pick.step.mode, track: pick.track })
  const goal = shown?.track ?? track
  const current = shown?.concept.id
  const mastered = goal ? goal.concepts.filter(isMastered).length : 0
  // The step offered belongs to another climb than the page's (or there is no page climb).
  const away = !track || goal !== track
  // An interview is next, so wake the server's voice before the room opens.
  const interview = shown?.concept.type === 'interview'
  useEffect(() => { if (interview) warmVoice() }, [interview])
  return (
    <>
      <section className={`now-card${compact ? ' compact' : ''}`} aria-label="Next step">
        <div className="now-main">
          {shown ? (
            <>
              {/* On the climb's own page the list below marks the next step, so its name isn't repeated above Play. */}
              {away && !open && shown.mode === 'review' && <p className="now-label">Review</p>}
              {away && <h2><Md inline>{shown.concept.name}</Md></h2>}
              {away && goal && <p className="now-env"><span className="now-goal"><Md inline>{goal.title}</Md></span></p>}
              <div className="row">
                {compact ? null : open
                  ? <button className="btn play" onClick={onResume} disabled={busy} aria-label={open ? 'Resume' : 'Start'} title={open ? 'Resume' : 'Start'}><PlayFill size={22} /></button>
                  : <button className="btn play" onClick={onStart} disabled={busy} aria-label={open ? 'Resume' : 'Start'} title={open ? 'Resume' : 'Start'}><PlayFill size={22} /></button>}
                {goal && <button className="btn ghost reps-btn icon-only" onClick={() => onReps(goal)} disabled={busy} aria-label="Quick reps" title="Quick reps"><BoltIcon /></button>}
              </div>
            </>
          ) : (
            <>
              <p className="now-label">All caught up</p>
              <h2>Everything is mastered</h2>
              {nextReview && <p className="why">Next review on {fmtDate(nextReview)}</p>}
              {goal && <div className="row"><button className="btn ghost reps-btn icon-only" onClick={() => onReps(goal)} disabled={busy} aria-label="Quick reps" title="Quick reps"><BoltIcon /></button></div>}
            </>
          )}
        </div>
        {goal && (
          <div className="now-climb">
            {goal.concepts.length > SEGMENTS_MAX ? (
              // Past a few dozen steps, segments read as a barcode: one solid bar shows how far up you are.
              <div className="now-line solid" role="progressbar" aria-label={`Progress up the climb: ${mastered} of ${goal.concepts.length} mastered`} aria-valuemin={0} aria-valuemax={goal.concepts.length} aria-valuenow={mastered}>
                <i className="done" style={{ width: `${(mastered / goal.concepts.length) * 100}%` }} />
              </div>
            ) : (
              <div className={`now-line${goal.concepts.length > 12 ? ' many' : ''}`} role="img" aria-label={`Progress up the climb: ${mastered} of ${goal.concepts.length} mastered`}>
                {goal.concepts.map((c) => (
                  <i key={c.id} className={isMastered(c) ? 'done' : c.id === (here ?? current) ? 'here' : undefined} title={plain(c.name)} onClick={() => onPick(goal, c)} />
                ))}
              </div>
            )}
          </div>
        )}
      </section>

    </>
  )
}
