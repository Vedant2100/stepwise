import { crossing, shapeAt } from '../lib/many.js'

// A scene of "Watch it build": boxes and arrows, or trend lines, with only the
// parts shown so far. Parts that appear at this step are marked new, and draw in.
const COLS = [54, 160, 266]
const W = 90
const H = 54
const ROW = 98
const LINE_COLORS = ['#2e9a7c', '#e09a12', '#4d8fd6']

// Where the segment from a box's centre toward (tx, ty) leaves the box.
function edgePoint(cx, cy, tx, ty) {
  const dx = tx - cx
  const dy = ty - cy
  const s = Math.min(dx ? (W / 2 + 4) / Math.abs(dx) : Infinity, dy ? (H / 2 + 4) / Math.abs(dy) : Infinity)
  return [cx + dx * s, cy + dy * s]
}

function Flow({ scene, shown, fresh }) {
  const rows = Math.max(...scene.nodes.map((n) => n.row)) + 1
  const at = Object.fromEntries(scene.nodes.map((n) => [n.id, [COLS[n.col], 44 + n.row * ROW]]))
  const cls = (id) => `dia-part${fresh.has(id) ? ' new' : ''}`
  // Labels are drawn after the boxes, so a box never hides one. Between boxes
  // side by side the gap is too narrow for words, so the label sits above them.
  const edges = scene.edges.filter((e) => shown.has(e.id) && shown.has(e.from) && shown.has(e.to)).map((e) => {
    const [ax, ay] = at[e.from]
    const [bx, by] = at[e.to]
    const [x1, y1] = edgePoint(ax, ay, bx, by)
    const [x2, y2] = edgePoint(bx, by, ax, ay)
    const mx = (x1 + x2) / 2
    const flat = ay === by
    const right = !flat && mx > 220
    return { ...e, x1, y1, x2, y2, lx: flat ? (ax + bx) / 2 : right ? mx - 6 : mx + 6, ly: flat ? ay - H / 2 - 5 : (y1 + y2) / 2, anchor: flat ? 'middle' : right ? 'end' : 'start' }
  })
  return (
    <svg className="dia" viewBox={`0 0 320 ${rows * ROW}`} role="img" aria-label={`${scene.title}: ${scene.nodes.filter((n) => shown.has(n.id)).map((n) => n.label).join(', ')}`}>
      <defs><marker id="dia-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="currentColor" /></marker></defs>
      {edges.map((e) => (
        <g key={e.id} className={cls(e.id)}>
          <line x1={e.x1} y1={e.y1} x2={e.x2} y2={e.y2} className="dia-edge" pathLength="1" markerEnd="url(#dia-arrow)" />
        </g>
      ))}
      {scene.nodes.filter((n) => shown.has(n.id)).map((n) => {
        const [x, y] = at[n.id]
        return (
          <g key={n.id} className={cls(n.id)}>
            <rect x={x - W / 2} y={y - H / 2} width={W} height={H} rx="10" className="dia-node" />
            <foreignObject x={x - W / 2 + 4} y={y - H / 2 + 2} width={W - 8} height={H - 4}><div className="dia-label">{n.label}</div></foreignObject>
          </g>
        )
      })}
      {edges.filter((e) => e.label).map((e) => (
        <g key={`${e.id}-label`} className={cls(e.id)}>
          <text x={e.lx} y={e.ly} textAnchor={e.anchor} className="dia-elabel">{e.label}</text>
        </g>
      ))}
    </svg>
  )
}

function Trend({ scene, shown, fresh }) {
  const X0 = 34, X1 = 304, Y0 = 200, Y1 = 22
  const px = (t) => X0 + (X1 - X0) * t
  const py = (v) => Y0 - (Y0 - Y1) * v
  const lines = scene.lines.map((l, i) => ({ ...l, color: LINE_COLORS[i] }))
  const visible = lines.filter((l) => shown.has(l.id))
  const cross = shown.has('cross') && visible.length >= 2 ? crossing(visible[0].shape, visible[1].shape) : null
  return (
    <svg className="dia" viewBox="0 0 320 236" role="img" aria-label={`${scene.title}: ${visible.map((l) => `${l.label}, ${l.shape}`).join('; ')}`}>
      <line x1={X0} y1={Y0} x2={X1} y2={Y0} className="dia-axis" />
      <line x1={X0} y1={Y0} x2={X0} y2={Y1 - 6} className="dia-axis" />
      <text x={(X0 + X1) / 2} y={224} textAnchor="middle" className="dia-alabel">{scene.x} →</text>
      <text x={14} y={(Y0 + Y1) / 2} textAnchor="middle" className="dia-alabel" transform={`rotate(-90 14 ${(Y0 + Y1) / 2})`}>{scene.y} →</text>
      {visible.map((l, i) => {
        const d = Array.from({ length: 41 }, (_, k) => `${k ? 'L' : 'M'}${px(k / 40).toFixed(1)} ${py(shapeAt(l.shape, k / 40) + (i - 1) * 0.015).toFixed(1)}`).join(' ')
        const end = shapeAt(l.shape, 0.88)
        return (
          <g key={l.id} className={`dia-part${fresh.has(l.id) ? ' new' : ''}`}>
            <path d={d} className="dia-line" pathLength="1" style={{ stroke: l.color }} />
            <text x={px(0.86)} y={py(end) + (end > 0.8 ? 16 : -8)} textAnchor="end" className="dia-llabel" style={{ fill: l.color }}>{l.label}</text>
          </g>
        )
      })}
      {cross && <circle cx={px(cross.t)} cy={py(cross.y)} r="9" className={`dia-cross dia-part${fresh.has('cross') ? ' new' : ''}`} />}
    </svg>
  )
}

export default function Diagram({ scene, step, still = false }) {
  const shown = new Set(scene.steps.slice(0, step + 1).flatMap((s) => s.show))
  const fresh = new Set(still ? [] : scene.steps[step].show)
  return scene.kind === 'flow' ? <Flow scene={scene} shown={shown} fresh={fresh} /> : <Trend scene={scene} shown={shown} fresh={fresh} />
}
