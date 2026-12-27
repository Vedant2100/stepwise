import { useState } from 'react'
import Md from './Md.jsx'
import Progress from './Progress.jsx'
import { EnvIcon, Mark } from './Icons.jsx'
import { SUGGESTIONS } from '../lib/router.js'
import ReadingMap from './ReadingMap.jsx'
import { ACCESS_KEY } from '../lib/llm.js'
import { ENVIRONMENTS, envForConcept } from '../lib/planner.js'
const TYPE_LABEL = { concept: 'Concept', procedure: 'Procedure', skill: 'Skill', recall: 'Recall', intuition: 'Intuition', reading: 'Code reading', ordering: 'Ordering', data: 'Data', algorithm: 'Algorithm', interview: 'Interview', absorb: 'Reading' }

export const Avatar = () => <span className="avatar"><Mark size={30} /></span>

function AccessForm({ onSubmit }) {
  const [code, setCode] = useState('')
  return (
    <form className="row access" onSubmit={(e) => { e.preventDefault(); if (code.trim()) onSubmit(code.trim()) }}>
      <input className="secret" autoFocus value={code} onChange={(e) => setCode(e.target.value)} placeholder="Access code" aria-label="Access code" autoComplete="off" autoCapitalize="off" spellCheck={false} data-1p-ignore data-lpignore="true" />
      <button className="btn sm" disabled={!code.trim()}>Continue</button>
    </form>
  )
}


function PlanCard({ track }) {
  return (
    <div className="plan-card">
      <ol className="plan-list">
        {track.concepts.map((c) => {
          const env = envForConcept(c, track)
          return (
            <li key={c.id} title={`${TYPE_LABEL[c.type]}, practiced in ${ENVIRONMENTS[env].label.toLowerCase()}`}>
              <span>{c.name}{c.grounded === false && <span className="warn">Quote not found in your source</span>}</span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

function Teacher({ err, wide, children }) {
  return (
    <div className={`msg t${err ? ' err' : ''}${wide ? ' wide' : ''}`}>
      <Avatar />
      <div className="body">{children}</div>
    </div>
  )
}

export default function FeedItem({ it, data, actions, busy, openWs }) {
  const track = data.tracks.find((t) => t.id === it.trackId)

  switch (it.kind) {
    case 'me':
      return <div className="msg me">{it.files && <span className="msg-files">{it.files.map((n, k) => <span key={k} className="file-chip">{n}</span>)}</span>}{it.text}</div>

    case 't':
      return (
        <Teacher err={it.err}>
          <Md>{it.text}</Md>
          {it.gain && (
            <div className="gain">
              <div className="bar" style={{ '--from': `${it.gain.from}%`, '--to': `${it.gain.to}%` }} role="img" aria-label={`Mastery ${it.gain.from}% to ${it.gain.to}%`}><i /><s /></div>
              <span>{it.gain.to}% mastered</span>
            </div>
          )}
          {it.badges?.length > 0 && (
            <div className="badges">
              {it.badges.map((b) => <span key={b.text} className={`badge ${b.kind}`}>{b.text}</span>)}
            </div>
          )}
          {it.suggest?.length > 0 && (
            <div className="row suggest">
              {it.suggest.map((k) => (
                <button key={k} className="btn ghost sm" disabled={busy} onClick={() => ({ next: actions.next, review: actions.next, progress: actions.progress, new: actions.newObjective })[k]()}>{SUGGESTIONS[k]}</button>
              ))}
            </div>
          )}
          {it.next && (
            <div className="row">
              <button className="btn sm" onClick={() => actions.next()} disabled={busy}>{it.nextLabel ?? 'Next exercise'}</button>
            </div>
          )}
        </Teacher>
      )

    case 'map':
      return (
        <Teacher wide>
          <p>{it.map.themes.some((t) => typeof t === 'object') ? `The big picture across ${it.map.docs.length} posts` : 'Reading map'}</p>
          <ReadingMap map={it.map} />
        </Teacher>
      )

    case 'plan':
      if (!track) return null
      return (
        <Teacher wide>
          <p>{it.revised ? <>Updated climb: <b>{track.title}</b></> : <>Your climb has {track.concepts.length} steps.</>}</p>
          {it.diff && (it.diff.added.length > 0 || it.diff.removed.length > 0) && (
            <ul className="plan-diff">
              {it.diff.added.map((n) => <li key={`+${n}`} className="add">Added {n}</li>)}
              {it.diff.removed.map((n) => <li key={`-${n}`} className="del">Removed {n}</li>)}
            </ul>
          )}
          {/* The next-step card already charts every step, so the list stays folded,
              unless a step quotes words that aren't in the source. */}
          <details className="plan-fold" open={track.concepts.some((c) => c.grounded === false) || undefined}>
            <summary>Show the steps</summary>
            <PlanCard track={track} />
          </details>
        </Teacher>
      )

    case 'exercise': {
      if (!track) return null
      const concept = track.concepts.find((c) => c.id === it.conceptId)
      if (!concept) return null
      const Icon = EnvIcon[it.env]
      const status = {
        finished: 'Recorded',
        skipped: 'Skipped',
        switched: 'Switched to another workspace',
      }[it.done] ?? (it.mode === 'review' ? 'Review' : '')
      return (
        <div className={`launch${openWs === it.id ? ' open' : ''}`}>
          <span className="glyph"><Icon /></span>
          <div>
            <small>{ENVIRONMENTS[it.env].label}</small>
            <b>{concept.name}</b>
            {status && <small>{status}</small>}
          </div>
          {it.done === 'finished' ? (
            <span className="done-score">{it.score}<small>/100</small></span>
          ) : !it.done ? (
            <button className="btn sm" onClick={() => actions.openWorkspace(it.id)}>Open</button>
          ) : <span />}
        </div>
      )
    }

    case 'progress':
      return <Teacher wide><Progress tracks={data.tracks.filter((t) => t.kind !== 'reading')} actions={actions} busy={busy} /></Teacher>

    case 'access':
      return (
        it.done ? null : (
          <Teacher err={it.wrong}>
            <p>{it.wrong ? 'That code didn’t work. Try again.' : 'Enter your access code to continue.'}</p>
            <AccessForm onSubmit={(code) => actions.unlock(it.id, code)} />
          </Teacher>
        )
      )

    case 'handoff':
      return <Teacher><ConfirmPrep summary={it.summary} onYes={() => actions.addPrep(it.tracks)} /></Teacher>

    case 'confirmDelete':
      return <Teacher><ConfirmDelete track={track} onYes={() => actions.remove(it.trackId)} /></Teacher>

    default:
      return null
  }
}

function ConfirmPrep({ summary, onYes }) {
  const [done, setDone] = useState(null)
  const parts = [
    summary.gaps ? `${summary.gaps} skill gap${summary.gaps === 1 ? '' : 's'} to close, required ones first` : null,
    summary.stage ? `a ${summary.stage} interview round with ${summary.questions} question${summary.questions === 1 ? '' : 's'}` : null,
  ].filter(Boolean)
  return (
    <div>
      <p>{summary.source ? `${summary.source} sent` : 'You opened'} prep for <b>{summary.role}</b>: {parts.join(' and ')}.</p>
      {done === null ? (
        <div className="row">
          <button className="btn sm" onClick={() => { setDone(true); onYes() }}>Add to Stepwise</button>
          <button className="btn ghost sm" onClick={() => setDone(false)}>Not now</button>
        </div>
      ) : !done && <p>Nothing was added.</p>}
    </div>
  )
}

function ConfirmDelete({ track, onYes }) {
  const [done, setDone] = useState(false)
  if (!track) return null
  return (
    <div>
      <p>Delete <b>{track.title}</b> and its progress?</p>
      {!done && (
        <div className="row">
          <button className="btn danger sm" onClick={() => { setDone(true); onYes() }}>Delete it</button>
          <button className="btn ghost sm" onClick={() => setDone(true)}>Keep it</button>
        </div>
      )}
    </div>
  )
}
