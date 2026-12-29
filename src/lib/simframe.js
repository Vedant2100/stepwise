import { plain } from './plain.js'

const CSP = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'"

// Slider labels are drawn as text in the sandboxed frame, which has no
// Markdown renderer, so they go in as the plain words.
export function simPage(sim, dark) {
  const params = sim.params?.map((q) => (typeof q.label === 'string' ? { ...q, label: plain(q.label) } : q))
  const config = JSON.stringify({ params, compute: sim.compute, dark }).replace(/</g, '\\u003c')
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}">
<style>
body{margin:0;padding:16px;font:15px/1.4 system-ui,sans-serif;background:transparent;color-scheme:${dark ? 'dark' : 'light'};color:${dark ? '#e4ece8' : '#1a2522'}}
label{display:grid;grid-template-columns:9em 1fr 4em;gap:10px;align-items:center;margin:6px 0}
input{width:100%;accent-color:#f0a81c}output{font-family:ui-monospace,monospace;text-align:right}
svg{width:100%;height:auto;margin-top:12px}.err{color:#c62d1f;font-family:ui-monospace,monospace;white-space:pre-wrap}
</style></head><body><div id="sliders"></div><svg id="chart" viewBox="0 0 600 296" role="img"></svg><div id="err" class="err"></div>
<script>
const C = ${config}
const f = new Function('p', '"use strict";' + C.compute)
const p = Object.fromEntries(C.params.map((q) => [q.name, q.value]))
const ink = C.dark ? '#e4ece8' : '#1a2522', line = C.dark ? '#27403a' : '#d5ddd9', bar = C.dark ? '#f0a81c' : '#1d5446'
for (const q of C.params) {
  const l = document.createElement('label')
  l.innerHTML = '<span></span><input type="range"><output></output>'
  l.children[0].textContent = q.label || q.name
  const i = l.children[1], o = l.children[2]
  Object.assign(i, { min: q.min, max: q.max, step: q.step, value: q.value })
  o.textContent = q.value
  i.oninput = () => { p[q.name] = Number(i.value); o.textContent = i.value; draw() }
  document.getElementById('sliders').append(l)
}
const ns = 'http://www.w3.org/2000/svg'
const fmt = (v) => { const a = Math.abs(v); return a !== 0 && (a >= 1e5 || a < 1e-3) ? v.toExponential(1) : String(+v.toFixed(3)) }
function bars(svg, el, r, vals) {
  const max = Math.max(...vals.map(Math.abs), 1e-9), w = 600 / vals.length, base = vals.some((v) => v < 0) ? 120 : 220, scale = (vals.some((v) => v < 0) ? 100 : 200) / max
  el('line', { x1: 0, x2: 600, y1: base, y2: base, stroke: line })
  vals.forEach((v, i) => {
    const h = Math.abs(v) * scale
    el('rect', { x: i * w + w * 0.15, width: w * 0.7, y: v >= 0 ? base - h : base, height: Math.max(h, 1), fill: bar, rx: 4 })
    el('text', { x: i * w + w / 2, y: v >= 0 ? base - h - 4 : base + h + 14, 'text-anchor': 'middle', 'font-size': 15, fill: ink }).textContent = fmt(v)
    el('text', { x: i * w + w / 2, y: 250, 'text-anchor': 'middle', 'font-size': 15, fill: ink }).textContent = String((r.labels || [])[i] ?? i + 1).slice(0, 10)
  })
}
// A line chart: { kind: 'line', labels: [x...], series: [{ name, values }] } or one
// series as values; logy draws the y axis on a log scale (positive values only).
function lines(svg, el, r, series, logy) {
  const n = Math.max(...series.map((s) => s.values.length))
  const ys = series.flatMap((s) => s.values).map((v) => (logy ? Math.log10(v) : v))
  let lo = Math.min(...ys), hi = Math.max(...ys)
  if (!logy) lo = Math.min(lo, 0)
  if (hi - lo < 1e-12) { hi += 1; lo -= logy ? 1 : 0 }
  const L = 84, R = 566, T = 14, B = 222
  const X = (i) => L + (n === 1 ? 0 : (i / (n - 1)) * (R - L)), Y = (v) => B - (((logy ? Math.log10(v) : v) - lo) / (hi - lo)) * (B - T)
  el('line', { x1: L, x2: R, y1: B, y2: B, stroke: line }); el('line', { x1: L, x2: L, y1: T, y2: B, stroke: line })
  for (const t of [lo, (lo + hi) / 2, hi]) {
    const v = logy ? 10 ** t : t, y = B - ((t - lo) / (hi - lo)) * (B - T)
    el('line', { x1: L, x2: R, y1: y, y2: y, stroke: line, 'stroke-dasharray': '3 4', opacity: 0.6 })
    el('text', { x: L - 8, y: y + 5, 'text-anchor': 'end', 'font-size': 15, fill: ink }).textContent = fmt(+v.toPrecision(3))
  }
  const labels = r.labels || []
  const every = Math.max(1, Math.ceil(n / 6))
  for (let i = 0; i < n; i += every) el('text', { x: X(i), y: 244, 'text-anchor': 'middle', 'font-size': 15, fill: ink }).textContent = String(labels[i] ?? i).slice(0, 10)
  const colors = [bar, C.dark ? '#7fc8b3' : '#c2571a', C.dark ? '#b49cf0' : '#5a4fcf', C.dark ? '#e4ece8' : '#1a2522']
  series.forEach((s, k) => {
    const pts = s.values.map((v, i) => X(i).toFixed(1) + ',' + Y(v).toFixed(1)).join(' ')
    el('polyline', { points: pts, fill: 'none', stroke: colors[k % 4], 'stroke-width': 2.5, 'stroke-linejoin': 'round' })
    if (s.values.length <= 16) s.values.forEach((v, i) => el('circle', { cx: X(i), cy: Y(v), r: 3.5, fill: colors[k % 4] }))
    if (s.name) {
      const lx = L + (k % 2) * 260, ly = 266 + Math.floor(k / 2) * 22
      el('rect', { x: lx, y: ly - 6, width: 14, height: 4, fill: colors[k % 4], rx: 2 })
      el('text', { x: lx + 20, y: ly, 'font-size': 15, fill: ink }).textContent = String(s.name).slice(0, 18)
    }
  })
}
function draw() {
  const svg = document.getElementById('chart'), err = document.getElementById('err')
  svg.textContent = ''; err.textContent = ''
  let r
  try { r = f({ ...p }) } catch (e) { err.textContent = 'Simulation error: ' + e.message; return }
  const el = (t, a) => { const e = document.createElementNS(ns, t); for (const k in a) e.setAttribute(k, a[k]); svg.append(e); return e }
  if (r && r.kind === 'line') {
    const raw = Array.isArray(r.series) ? r.series : [{ name: '', values: r.values }]
    const series = raw.slice(0, 4).map((s) => ({ name: s && s.name, values: (s && Array.isArray(s.values) ? s.values : []).slice(0, 200).map(Number) }))
    const bad = !series.length || series.some((s) => !s.values.length || s.values.some((v) => !Number.isFinite(v) || (r.logy && v <= 0)))
    if (bad) { err.textContent = 'The simulation returned no usable numbers.'; return }
    return lines(svg, el, r, series, Boolean(r.logy))
  }
  const vals = (r && Array.isArray(r.values) ? r.values : []).slice(0, 24).map(Number)
  if (!vals.length || vals.some((v) => !Number.isFinite(v))) { err.textContent = 'The simulation returned no usable numbers.'; return }
  bars(svg, el, r, vals)
}
draw()
</script></body></html>`
}
