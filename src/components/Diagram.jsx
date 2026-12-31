import { crossing, shapeAt } from '../lib/many.js'
import Md from './Md.jsx'

// A scene of "Watch it build": boxes and arrows, or trend lines, with only the
// parts shown so far. Parts that appear at this step are marked new, and draw in.
// Lines differ by dash, not colour: the one accent colour is kept for Play.
const LINE_DASH = ['', '7 5', '2 5']

// A flow scene as a Markdown mermaid diagram, with only the parts shown so far,
// so it draws like every other diagram in Stepwise and follows the theme.
// Labels are short words: Markdown marks in them are dropped, not shown.
const plain = (t = '') => t.replace(/\*\*|__|[*`]|\$/g, '').replace(/(^|\s)_|_(\s|$)/g, '$1$2')
const mid = (id) => `n_${String(id).replace(/[^A-Za-z0-9_]/g, '_')}`
const quoted = (t) => `"${plain(String(t ?? '')).replace(/"/g, '#quot;').replace(/\n/g, ' ')}"`
export function flowCode(scene, shown) {
  const nodes = scene.nodes.filter((n) => shown.has(n.id)).sort((a, b) => a.row - b.row || a.col - b.col)
  const edges = scene.edges.filter((e) => shown.has(e.id) && shown.has(e.from) && shown.has(e.to))
  // Tight spacing keeps a chain of six readable at full size on a phone.
  return ['%%{init: {"flowchart": {"nodeSpacing": 22, "rankSpacing": 26, "padding": 10}, "themeVariables": {"fontSize": "16px"}}}%%', 'flowchart TD', ...nodes.map((n) => `  ${mid(n.id)}[${quoted(n.label)}]`), ...edges.map((e) => `  ${mid(e.from)} -->${e.label ? `|${quoted(e.label)}|` : ''} ${mid(e.to)}`)].join('\n')
}

function Flow({ scene, shown }) {
  return <div className="dia dia-flow" aria-label={`${plain(scene.title)}: ${scene.nodes.filter((n) => shown.has(n.id)).map((n) => n.label).join(', ')}`} role="img"><Md>{'```mermaid\n' + flowCode(scene, shown) + '\n```'}</Md></div>
}

function Trend({ scene, shown, fresh }) {
  const X0 = 34, X1 = 304, Y0 = 200, Y1 = 22
  const px = (t) => X0 + (X1 - X0) * t
  const py = (v) => Y0 - (Y0 - Y1) * v
  const lines = scene.lines.map((l, i) => ({ ...l, dash: LINE_DASH[i] }))
  const visible = lines.filter((l) => shown.has(l.id))
  const cross = shown.has('cross') && visible.length >= 2 ? crossing(visible[0].shape, visible[1].shape) : null
  // Line names sit near their line's end, pushed apart so two never overlap.
  const labelY = new Map()
  visible.map((l) => { const end = shapeAt(l.shape, 0.88); return { id: l.id, y: py(end) + (end > 0.8 ? 16 : -8) } })
    .sort((a, b) => a.y - b.y)
    .reduce((prev, x) => { const y = Math.min(Y0 - 4, Math.max(x.y, prev + 16, Y1 + 10)); labelY.set(x.id, y); return y }, -Infinity)
  return (
    <svg className="dia" viewBox="0 0 320 236" role="img" aria-label={`${plain(scene.title)}: ${visible.map((l) => `${l.label}, ${l.shape}`).join('; ')}`}>
      <line x1={X0} y1={Y0} x2={X1} y2={Y0} className="dia-axis" />
      <line x1={X0} y1={Y0} x2={X0} y2={Y1 - 6} className="dia-axis" />
      <text x={(X0 + X1) / 2} y={224} textAnchor="middle" className="dia-alabel">{scene.x} →</text>
      <text x={14} y={(Y0 + Y1) / 2} textAnchor="middle" className="dia-alabel" transform={`rotate(-90 14 ${(Y0 + Y1) / 2})`}>{scene.y} →</text>
      {visible.map((l, i) => {
        const d = Array.from({ length: 41 }, (_, k) => `${k ? 'L' : 'M'}${px(k / 40).toFixed(1)} ${py(shapeAt(l.shape, k / 40) + (i - 1) * 0.015).toFixed(1)}`).join(' ')
        return (
          <g key={l.id} className={`dia-part${fresh.has(l.id) ? ' new' : ''}`}>
            <path d={d} className="dia-line" style={{ strokeDasharray: l.dash || undefined }} />
          </g>
        )
      })}
      {cross && <circle cx={px(cross.t)} cy={py(cross.y)} r="9" className={`dia-cross dia-part${fresh.has('cross') ? ' new' : ''}`} />}
      {visible.map((l) => <text key={`${l.id}-label`} x={px(0.86)} y={labelY.get(l.id)} textAnchor="end" className={`dia-llabel dia-part${fresh.has(l.id) ? ' new' : ''}`}>{l.label}</text>)}
    </svg>
  )
}

export default function Diagram({ scene, step, still = false }) {
  const shown = new Set(scene.steps.slice(0, step + 1).flatMap((s) => s.show))
  const fresh = new Set(still ? [] : scene.steps[step].show)
  return scene.kind === 'flow' ? <Flow scene={scene} shown={shown} /> : <Trend scene={scene} shown={shown} fresh={fresh} />
}
