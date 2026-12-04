// The post in one picture: its main ideas laid out left to right by what builds on what, with the
// post's own links between them as labelled arrows. Click an idea to jump to it.
const W = 172
const H = 58
const GX = 168
const GY = 22
const BAND_GAP = 64 // room between bands for the arrows that wrap round
const PILL = 7 // px per character, roughly, for a label pill
const MAX = 24

const short = (s) => (s.length > MAX ? s.slice(0, MAX - 1).trimEnd() + '…' : s)

export default function IdeaMap({ ideas, links, active, onPick }) {
  // Column: the longest chain of links leading into an idea. Ideas with no links stay in reading order.
  const depth = ideas.map(() => 0)
  for (let pass = 0; pass < ideas.length; pass++) for (const l of links) if (l.a < l.b) depth[l.b] = Math.max(depth[l.b], depth[l.a] + 1)
  if (!links.length) ideas.forEach((_, k) => { depth[k] = Math.floor(k / 3) })
  const cols = Math.max(...depth) + 1
  const rows = Array.from({ length: cols }, (_, c) => ideas.map((_, k) => k).filter((k) => depth[k] === c))
  // Order each column by where its sources sit, so arrows cross as little as possible.
  const slot = []
  rows.forEach((ks, c) => {
    if (c > 0) {
      const at = (k) => { const src = links.filter((l) => l.b === k && depth[l.a] < c).map((l) => slot[l.a]); return src.length ? src.reduce((s, v) => s + v, 0) / src.length : k }
      ks.sort((x, y) => at(x) - at(y))
    }
    ks.forEach((k, r) => { slot[k] = r })
  })
  // A long chain wraps into bands of three columns, so the figure stays big enough to read.
  const PER = 3
  const bands = Math.ceil(cols / PER)
  const bandTall = Array.from({ length: bands }, (_, b) => Math.max(...rows.slice(b * PER, b * PER + PER).map((ks) => ks.length)))
  const bandTop = bandTall.map((_, b) => bandTall.slice(0, b).reduce((sum, t) => sum + t * (H + GY) - GY + BAND_GAP, 0))
  const pos = []
  rows.forEach((ks, c) => {
    const b = Math.floor(c / PER)
    const off = ((bandTall[b] - ks.length) * (H + GY)) / 2 // centre short columns
    ks.forEach((k, r) => { pos[k] = { x: (c % PER) * (W + GX), y: bandTop[b] + off + r * (H + GY), band: b } })
  })
  const width = Math.min(cols, PER) * W + (Math.min(cols, PER) - 1) * GX
  const height = bandTop[bands - 1] + bandTall[bands - 1] * (H + GY) - GY

  // Spread the arrows leaving or entering one side of a box so they don't stack on one point.
  const fwd = links.filter((l) => depth[l.b] > depth[l.a])
  const port = (k, side) => {
    const mine = fwd.filter((l) => (side === 'out' ? l.a : l.b) === k).sort((p, q) => (side === 'out' ? pos[p.b].y - pos[q.b].y : pos[p.a].y - pos[q.a].y))
    return (l) => pos[k].y + (H * (mine.indexOf(l) + 1)) / (mine.length + 1)
  }
  const edges = fwd.map((l) => {
    if (pos[l.b].band > pos[l.a].band) {
      // Into the next band: down from the bottom of one box, round to the top of the other.
      const x1 = pos[l.a].x + W / 2
      const y1 = pos[l.a].y + H
      const x2 = pos[l.b].x + W / 2
      const y2 = pos[l.b].y
      const my = (y1 + y2) / 2
      return { l, d: `M${x1} ${y1} C${x1} ${my + 20} ${x2} ${my - 20} ${x2} ${y2 - 2}`, lx: (x1 + x2) / 2, ly: my, text: short(l.label || '') }
    }
    const x1 = pos[l.a].x + W
    const y1 = port(l.a, 'out')(l)
    const x2 = pos[l.b].x
    const y2 = port(l.b, 'in')(l)
    const mx = (x1 + x2) / 2
    return { l, d: `M${x1} ${y1} C${mx} ${y1} ${mx} ${y2} ${x2 - 2} ${y2}`, lx: mx, ly: (y1 + y2) / 2, text: short(l.label || '') }
  })
  // Nudge label pills in the same gap apart vertically.
  const sorted = [...edges].filter((e) => e.text).sort((p, q) => p.lx - q.lx || p.ly - q.ly)
  for (let i = 1; i < sorted.length; i++) {
    const p = sorted[i - 1]
    const q = sorted[i]
    if (Math.abs(p.lx - q.lx) < 1 && q.ly - p.ly < 24) q.ly = p.ly + 24
  }

  return (
    <figure className="idea-map">
      <div className="idea-map-scroll">
        <svg viewBox={`-2 -14 ${width + 4} ${height + 28}`} width={width + 4} height={height + 28} role="img" aria-label={`How the ${ideas.length} main ideas connect`}>
          <defs>
            <marker id="im-arrow" viewBox="0 0 8 8" refX="6" refY="4" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0 8 4 0 8z" className="im-head" /></marker>
          </defs>
          {edges.map((e, n) => (
            <path key={n} className={`im-edge${e.l.a === active || e.l.b === active ? ' on' : ''}`} d={e.d} markerEnd="url(#im-arrow)" />
          ))}
          {edges.filter((e) => e.text).map((e, n) => {
            const w = e.text.length * PILL * 0.86 + 16
            return (
              <g key={n} className={`im-pill${e.l.a === active || e.l.b === active ? ' on' : ''}`} transform={`translate(${e.lx - w / 2} ${e.ly - 10})`}>
                <title>{e.l.label}</title>
                <rect width={w} height="20" rx="10" />
                <text x={w / 2} y="13.5" textAnchor="middle">{e.text}</text>
              </g>
            )
          })}
          {ideas.map((x, k) => (
            <g key={k} className={`im-node${k === active ? ' on' : ''}`} transform={`translate(${pos[k].x} ${pos[k].y})`} onClick={() => onPick(k)} role="button" tabIndex={0} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onPick(k)} aria-label={`Idea ${k + 1}: ${x.name}`}>
              <rect width={W} height={H} rx="12" />
              <text x="16" y="22" className="im-num">{String(k + 1).padStart(2, '0')}</text>
              <foreignObject x="40" y="6" width={W - 50} height={H - 12}>
                <div className="im-label">{x.name}</div>
              </foreignObject>
            </g>
          ))}
        </svg>
      </div>
      <ol className="im-list" aria-hidden="true">
        {ideas.map((x, k) => (
          <li key={k} className={k === active ? 'on' : ''} onClick={() => onPick(k)}>
            <span className="im-num">{String(k + 1).padStart(2, '0')}</span>
            <span><b>{x.name}</b>{fwd.filter((l) => l.b === k).map((l, j) => <small key={j}>{l.label || 'from'} {String(l.a + 1).padStart(2, '0')}</small>)}</span>
          </li>
        ))}
      </ol>
    </figure>
  )
}
