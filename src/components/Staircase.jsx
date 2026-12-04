import { useState } from 'react'
import { BKT, MASTERED, isMastered } from '../lib/learner.js'

// The climb: one riser per concept, filled with marigold as it's mastered; the blaze marks where you are.
export default function Staircase({ concepts, here, onPick, now = Date.now() }) {
  const n = concepts.length
  const W = 264, H = 120, gap = 3
  const w = (W - gap * (n - 1)) / n
  const geo = (i) => ({ x: i * (w + gap), h: ((i + 1) / n) * H })
  const at = concepts.findIndex((c) => c.id === here)
  const [tip, setTip] = useState(null) // the step under the pointer: its name and how far along it is
  const [reach, setReach] = useState(-1) // hovering a step lights the climb up to it
  const label = (c) => `${isMastered(c) ? 'Mastered' : `${Math.round(c.pL * 100)}%`}${c.review && c.review.due <= now ? ', review due' : ''}`
  return (
    <span className="stair-wrap" onMouseLeave={() => { setTip(null); setReach(-1) }}>
    {tip && (
      <span className="stair-tip" style={{ left: `${tip.x}%`, top: `${tip.y}%` }}>
        <small>Step {tip.n} of {n}</small>
        <b>{tip.name}</b>
        <span className="stair-tip-bar"><i style={{ width: `${tip.pct}%` }} /></span>
        <small>{tip.state}</small>
      </span>
    )}
    <svg className="staircase" viewBox={`0 0 ${W} ${H + 18}`} role="img" aria-label="Progress up the climb">
      {concepts.map((c, i) => {
        const { x, h } = geo(i)
        const level = Math.max(0, Math.min(1, (c.pL - BKT.init) / (MASTERED - BKT.init)))
        const fading = c.review && c.review.due <= now
        return (
          <g key={c.id} className={`step${isMastered(c) ? ' mastered' : ''}${fading ? ' fading' : ''}${i <= reach ? ' lit' : ''}`} style={{ '--i': i, '--r': Math.max(0, reach - i) }} onClick={() => onPick(c)} aria-label={`${c.name}: ${label(c)}`}
            onMouseEnter={() => { setReach(i); setTip({ n: i + 1, name: c.name, state: label(c), pct: isMastered(c) ? 100 : Math.round(c.pL * 100), x: ((x + w / 2) / W) * 100, y: ((18 + H - h) / (H + 18)) * 100 }) }}>
            <rect x={x} y={18 + H - h} width={w} height={h} rx="4" className="riser" />
            <rect x={x} y={18 + H - h} width={w} height={h} rx="4" className="glow" />
            <rect x={x} y={18 + H - h} width={w} height={h} rx="4" className="mastery" style={{ transform: `scaleY(${level})` }} />
          </g>
        )
      })}
      {at >= 0 && (
        <g className="flag" style={{ transform: `translate(${geo(at).x + w / 2}px, ${18 + H - geo(at).h - 3}px)` }}>
          <path d="M0 0V-15" />
          <path d="M0 -15h9l-3 4 3 4H0" className="pennant" />
        </g>
      )}
    </svg>
    </span>
  )
}
