// The post in one picture: its main ideas laid out left to right by what builds on what, with the
// post's own links between them. Click an idea to jump to it.
const W = 156
const H = 52
const GX = 104
const GY = 18

export default function IdeaMap({ ideas, links, active, onPick }) {
  // Depth: how many links lead into an idea along the longest chain; ideas with no links stay in order.
  const depth = ideas.map(() => 0)
  for (let pass = 0; pass < ideas.length; pass++) for (const l of links) if (l.a < l.b) depth[l.b] = Math.max(depth[l.b], depth[l.a] + 1)
  if (!links.length) ideas.forEach((_, k) => { depth[k] = Math.floor(k / 3) })
  const cols = Math.max(...depth) + 1
  const rows = Array.from({ length: cols }, (_, c) => ideas.map((_, k) => k).filter((k) => depth[k] === c))
  const pos = []
  rows.forEach((ks, c) => ks.forEach((k, r) => { pos[k] = { x: c * (W + GX), y: r * (H + GY) } }))
  const width = cols * W + (cols - 1) * GX
  const height = Math.max(...rows.map((ks) => ks.length)) * (H + GY) - GY

  return (
    <figure className="idea-map">
      <div className="idea-map-scroll">
        <svg viewBox={`-2 -2 ${width + 4} ${height + 4}`} width={width + 4} height={height + 4} role="img" aria-label={`How the ${ideas.length} main ideas connect`}>
          <defs>
            <marker id="im-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 8 4 0 8z" className="im-head" /></marker>
          </defs>
          {links.map((l, n) => {
            const a = pos[l.a]
            const b = pos[l.b]
            const back = b.x <= a.x
            const x1 = back ? a.x + W / 2 : a.x + W
            const y1 = back ? a.y + H : a.y + H / 2
            const x2 = back ? b.x + W / 2 : b.x
            const y2 = back ? b.y : b.y + H / 2
            const mx = (x1 + x2) / 2
            const d = back ? `M${x1} ${y1} C${x1} ${y1 + 14} ${x2} ${y2 - 14} ${x2} ${y2}` : `M${x1} ${y1} C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}`
            return (
              <g key={n} className="im-edge">
                <path d={d} markerEnd="url(#im-arrow)" />
                {!back && <text x={x2 - 8} y={y2 - 7} textAnchor="end">{l.label}</text>}
              </g>
            )
          })}
          {ideas.map((x, k) => (
            <g key={k} className={`im-node${k === active ? ' on' : ''}`} transform={`translate(${pos[k].x} ${pos[k].y})`} onClick={() => onPick(k)} role="button" tabIndex={0} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onPick(k)} aria-label={`Idea ${k + 1}: ${x.name}`}>
              <rect width={W} height={H} rx="10" />
              <circle cx="20" cy={H / 2} r="10" />
              <text x="20" y={H / 2 + 4} textAnchor="middle" className="im-num">{k + 1}</text>
              <foreignObject x="36" y="4" width={W - 42} height={H - 8}>
                <div className="im-label">{x.name}</div>
              </foreignObject>
            </g>
          ))}
        </svg>
      </div>
      <figcaption>The post in one picture: its main ideas and how they connect.</figcaption>
    </figure>
  )
}
