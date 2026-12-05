import { useEffect, useRef } from 'react'

const DAY = 86_400_000

// The top of a climb: the steps rise one by one in gold, a flag plants on the last one, light fans out.
// Shown once per climb, the moment its last step is mastered.
export default function Summit({ track, onShare, onNext, onClose }) {
  const done = useRef(null)
  useEffect(() => {
    done.current?.focus()
    const esc = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])
  const n = track.concepts.length
  const W = 300, H = 150, gap = 4
  const w = (W - gap * (n - 1)) / n
  const days = Math.max(1, Math.round((Date.now() - (track.createdAt ?? Date.now())) / DAY))
  const tries = track.log?.length ?? 0
  const top = { x: (n - 1) * (w + gap) + w / 2, y: 40 }
  return (
    <div className="summit" role="dialog" aria-modal="true" aria-labelledby="summit-title" style={{ '--n': n }}>
      <div className="summit-card">
        <svg className="summit-art" viewBox={`0 0 ${W} ${H + 40}`} aria-hidden="true">
          <g className="summit-rays" style={{ transformOrigin: `${top.x}px ${top.y}px` }}>
            {Array.from({ length: 12 }, (_, i) => <path key={i} d={`M${top.x} ${top.y}l0 -64`} style={{ transform: `rotate(${i * 30}deg)`, transformOrigin: `${top.x}px ${top.y}px` }} />)}
          </g>
          {track.concepts.map((c, i) => {
            const h = ((i + 1) / n) * H
            return <rect key={c.id} className="summit-step" x={i * (w + gap)} y={40 + H - h} width={w} height={h} rx="4" style={{ '--i': i }} />
          })}
          <g transform={`translate(${top.x} ${top.y - 2})`}>
            <g className="summit-flag">
              <path d="M0 0V-26" />
              <path className="summit-pennant" d="M0 -26h16l-5 6 5 6H0" />
            </g>
          </g>
        </svg>
        <h1 id="summit-title">Top of {track.title}</h1>
        <p className="summit-stat">{n} steps mastered in {days} {days === 1 ? 'day' : 'days'}{tries ? `, ${tries} ${tries === 1 ? 'try' : 'tries'}` : ''}</p>
        <div className="summit-actions">
          <button className="btn gold" onClick={onNext}>Find your next climb</button>
          <button className="btn ghost" onClick={onShare}>Share it</button>
          <button ref={done} className="btn ghost" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  )
}
