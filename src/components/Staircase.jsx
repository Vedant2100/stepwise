import { BKT, MASTERED, isMastered } from '../lib/learner.js'

// The climb: one riser per concept, filled with marigold as it's mastered; the blaze marks where you are.
export default function Staircase({ concepts, here, onPick, now = Date.now() }) {
  const n = concepts.length
  const W = 264, H = 120, gap = 3
  const w = (W - gap * (n - 1)) / n
  const geo = (i) => ({ x: i * (w + gap), h: ((i + 1) / n) * H })
  const at = concepts.findIndex((c) => c.id === here)
  return (
    <svg className="staircase" viewBox={`0 0 ${W} ${H + 18}`} role="img" aria-label="Progress up the climb">
      {concepts.map((c, i) => {
        const { x, h } = geo(i)
        const level = Math.max(0, Math.min(1, (c.pL - BKT.init) / (MASTERED - BKT.init)))
        const fading = c.review && c.review.due <= now
        return (
          <g key={c.id} className={`step${isMastered(c) ? ' mastered' : ''}${fading ? ' fading' : ''}`} onClick={() => onPick(c)}>
            <title>{`${c.name}: ${Math.round(c.pL * 100)}%${fading ? ', review due' : ''}`}</title>
            <rect x={x} y={18 + H - h} width={w} height={h} rx="4" className="riser" />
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
  )
}
