import { shapeAt } from '../lib/many.js'

// A scene of "Watch it build" as one Markdown page: its title, a mermaid
// diagram with only the parts shown so far, its table or formula, and the line
// being said. Titles and labels stay Markdown, so **bold** shows as bold.

// A label inside a mermaid "Markdown string" ("`…`"): bold and italic render.
// Mermaid draws nothing else there, so a formula's or a strike's marks are
// dropped (its words stay), and quotes and backticks, which would end the
// string, become proper curly quotes.
const curly = (t) => t.replace(/"([^"]*)"/g, '\u201c$1\u201d').replace(/`([^`]*)`/g, '\u2018$1\u2019').replace(/"/g, '\u201d').replace(/`/g, '\u2019')
const label = (t) => curly(String(t ?? '').replace(/\n/g, ' ').replace(/\$([^$]+)\$/g, '$1').replace(/~~([^~]+)~~/g, '$1'))
const mid = (id) => `n_${String(id).replace(/[^A-Za-z0-9_]/g, '_')}`
// Tight spacing keeps a chain of six readable at full size on a phone.
const INIT = '%%{init: {"flowchart": {"nodeSpacing": 22, "rankSpacing": 26, "padding": 10}, "themeVariables": {"fontSize": "16px"}}}%%'

export function flowCode(scene, shown) {
  const nodes = scene.nodes.filter((n) => shown.has(n.id)).sort((a, b) => a.row - b.row || a.col - b.col)
  const edges = scene.edges.filter((e) => shown.has(e.id) && shown.has(e.from) && shown.has(e.to))
  return [INIT, 'flowchart TD', ...nodes.map((n) => `  ${mid(n.id)}["\`${label(n.label)}\`"]`), ...edges.map((e) => `  ${mid(e.from)} -->${e.label ? `|"\`${label(e.label)}\`"|` : ''} ${mid(e.to)}`)].join('\n')
}

// A trend scene as a mermaid line chart: each line named in the legend, in greys.
// The chart draws plain words only, so its names keep their words without marks.
const axis = (t) => `"${curly(String(t ?? '').replace(/\*\*|__|~~/g, '').replace(/\$([^$]+)\$/g, '$1').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/(^|\s)[*_]|[*_](\s|$)/g, '$1$2').replace(/%%/g, '% %'))}"`
export function trendCode(scene, shown) {
  const lines = scene.lines.filter((l) => shown.has(l.id))
  const xs = Array.from({ length: 9 }, (_, k) => k / 8)
  // A trend shows shapes, never numbers: the axes keep their names, not their ticks.
  return [
    '%%{init: {"themeVariables": {"fontSize": "16px"}, "xyChart": {"width": 320, "height": 230, "showDataLabel": false, "xAxis": {"showLabel": false, "showTick": false, "titleFontSize": 14}, "yAxis": {"showLabel": false, "showTick": false, "titleFontSize": 14}}}}%%',
    'xychart',
    `  x-axis ${axis(scene.x)} 0 --> 1`,
    `  y-axis ${axis(scene.y)} 0 --> 1`,
    ...lines.map((l) => `  line ${axis(l.label)} [${xs.map((t) => shapeAt(l.shape, t).toFixed(2)).join(', ')}]`),
  ].join('\n')
}

// Titles and narration are Markdown, but a price ($5) is not math, a*b is not
// emphasis, and a line that starts like a list or heading stays a sentence.
const prose = (t = '') => String(t).replace(/\$(?=\d)/g, '\\$').replace(/(\w)\*(?!\*)(?=\w)/g, '$1\\*').replace(/^(\s*)([#>+-])(?=\s)/, '$1\\$2').replace(/^(\s*\d+)\.(?=\s)/, '$1\\.')

export function sceneMarkdown({ title, scene, step = 0, canvas = '', says = '' }) {
  const shown = scene ? new Set(scene.steps.slice(0, step + 1).flatMap((s) => s.show)) : null
  const code = scene ? (scene.kind === 'flow' ? flowCode(scene, shown) : trendCode(scene, shown)) : ''
  return [title && `## ${prose(title)}`, code && '```mermaid\n' + code + '\n```', canvas, says && prose(says)].filter(Boolean).join('\n\n')
}
