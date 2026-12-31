import { plain } from './plain.js'

const CSP = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'"

// Slider labels are drawn as text in the sandboxed frame, which has no
// Markdown renderer, so they go in as the plain words.
export function simPage(sim, dark) {
  const params = sim.params?.map((q) => (typeof q.label === 'string' ? { ...q, label: plain(q.label) } : q))
  const config = JSON.stringify({ params, compute: sim.compute, dark }).replace(/</g, '\\u003c')
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}">
<style>
:root{color-scheme:${dark ? 'dark' : 'light'}}
body{margin:0;padding:16px;font:400 16px/1.4 system-ui,sans-serif;background:transparent;color:${dark ? '#ededed' : '#171717'}}
label{display:grid;grid-template-columns:minmax(6em,9em) 1fr 3.5em;gap:12px;align-items:center;margin:8px 0}
input{width:100%;margin:0;accent-color:${dark ? '#ededed' : '#171717'}}output{font:400 14px/1.4 ui-monospace,monospace;color:${dark ? '#a1a1a6' : '#525252'};text-align:right}
svg{display:block;width:100%;margin-top:12px;overflow:visible}.err{font:400 14px/1.4 ui-monospace,monospace;color:${dark ? '#a1a1a6' : '#525252'};white-space:pre-wrap}
</style></head><body><div id="sliders"></div><svg id="chart" role="img"></svg><div id="err" class="err"></div>
<script>
const C = ${config}
const f = new Function('p', '"use strict";' + C.compute)
const p = Object.fromEntries(C.params.map((q) => [q.name, q.value]))
// One accent colour in Stepwise, kept for Play: the chart is ink and greys, and its
// series are told apart by dash pattern and shade, never by hue.
const ink = C.dark ? '#ededed' : '#171717', ink2 = C.dark ? '#a1a1a6' : '#525252', line = C.dark ? 'rgba(237,237,237,.16)' : 'rgba(23,23,23,.14)'
const STYLES = [{ stroke: ink, dash: '' }, { stroke: ink2, dash: '8 5' }, { stroke: ink, dash: '2 4' }, { stroke: ink2, dash: '12 4 2 4' }]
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
const FS = 14
const fmt = (v) => { const a = Math.abs(v); return a !== 0 && (a >= 1e5 || a < 1e-3) ? v.toExponential(1) : String(+v.toFixed(3)) }
// The chart is drawn in real pixels, one unit to a pixel, so its 14px labels stay
// 14px on a phone and on a computer instead of shrinking with the frame.
function bars(W, el, r, vals) {
  const neg = vals.some((v) => v < 0), H = 260, top = 24, bottom = H - FS - 16
  const max = Math.max(...vals.map(Math.abs), 1e-9), w = W / vals.length
  const base = neg ? (top + bottom) / 2 : bottom, scale = (neg ? (bottom - top) / 2 : bottom - top) / max
  el('line', { x1: 0, x2: W, y1: base, y2: base, stroke: line })
  vals.forEach((v, i) => {
    const h = Math.abs(v) * scale
    el('rect', { x: i * w + w * 0.2, width: w * 0.6, y: v >= 0 ? base - h : base, height: Math.max(h, 1), fill: ink2 })
    el('text', { x: i * w + w / 2, y: v >= 0 ? base - h - 6 : base + h + FS + 2, 'text-anchor': 'middle', 'font-size': FS, fill: ink }).textContent = fmt(v)
    el('text', { x: i * w + w / 2, y: H - 4, 'text-anchor': 'middle', 'font-size': FS, fill: ink2 }).textContent = String((r.labels || [])[i] ?? i + 1).slice(0, 10)
  })
  return H
}
// A line chart: { kind: 'line', labels: [x...], series: [{ name, values }] } or one
// series as values; logy draws the y axis on a log scale (positive values only).
function lines(W, el, r, series, logy) {
  const n = Math.max(...series.map((s) => s.values.length))
  const ys = series.flatMap((s) => s.values).map((v) => (logy ? Math.log10(v) : v))
  let lo = Math.min(...ys), hi = Math.max(...ys)
  if (!logy) lo = Math.min(lo, 0)
  if (hi - lo < 1e-12) { hi += 1; lo -= logy ? 1 : 0 }
  const ticks = [lo, (lo + hi) / 2, hi].map((t) => fmt(+(logy ? 10 ** t : t).toPrecision(3)))
  const L = 12 + Math.max(...ticks.map((t) => t.length)) * FS * 0.6, R = W - 12, T = 8, B = Math.round(Math.min(220, Math.max(150, W * 0.45)))
  const X = (i) => L + (n === 1 ? 0 : (i / (n - 1)) * (R - L)), Y = (v) => B - (((logy ? Math.log10(v) : v) - lo) / (hi - lo)) * (B - T)
  el('line', { x1: L, x2: R, y1: B, y2: B, stroke: line }); el('line', { x1: L, x2: L, y1: T, y2: B, stroke: line })
  ;[lo, (lo + hi) / 2, hi].forEach((t, k) => {
    const y = B - ((t - lo) / (hi - lo)) * (B - T)
    if (k) el('line', { x1: L, x2: R, y1: y, y2: y, stroke: line, 'stroke-dasharray': '3 4' })
    el('text', { x: L - 8, y: y + 5, 'text-anchor': 'end', 'font-size': FS, fill: ink2 }).textContent = ticks[k]
  })
  const labels = r.labels || []
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((R - L) / 56))))
  for (let i = 0; i < n; i += every) el('text', { x: X(i), y: B + FS + 8, 'text-anchor': 'middle', 'font-size': FS, fill: ink2 }).textContent = String(labels[i] ?? i).slice(0, 10)
  const named = series.filter((s) => s.name).length, cols = W < 420 ? 1 : 2
  series.forEach((s, k) => {
    const st = STYLES[k % 4]
    const pts = s.values.map((v, i) => X(i).toFixed(1) + ',' + Y(v).toFixed(1)).join(' ')
    el('polyline', { points: pts, fill: 'none', stroke: st.stroke, 'stroke-width': 2, 'stroke-dasharray': st.dash, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' })
    if (s.values.length <= 16) s.values.forEach((v, i) => el('circle', { cx: X(i), cy: Y(v), r: 3, fill: st.stroke }))
    if (s.name) {
      const lx = L + (k % cols) * ((R - L) / cols), ly = B + 2 * FS + 26 + Math.floor(k / cols) * (FS + 10)
      el('line', { x1: lx, x2: lx + 24, y1: ly - 5, y2: ly - 5, stroke: st.stroke, 'stroke-width': 2, 'stroke-dasharray': st.dash, 'stroke-linecap': 'round' })
      el('text', { x: lx + 32, y: ly, 'font-size': FS, fill: ink }).textContent = String(s.name).slice(0, 18)
    }
  })
  return B + FS + 14 + (named ? Math.ceil(series.length / cols) * (FS + 10) + 12 : 0)
}
function draw() {
  const svg = document.getElementById('chart'), err = document.getElementById('err')
  svg.textContent = ''; err.textContent = ''
  const W = Math.max(240, Math.round(svg.getBoundingClientRect().width || document.body.clientWidth - 32))
  let r
  try { r = f({ ...p }) } catch (e) { err.textContent = 'Simulation error: ' + e.message; return }
  const el = (t, a) => { const e = document.createElementNS(ns, t); for (const k in a) e.setAttribute(k, a[k]); svg.append(e); return e }
  const size = (H) => { svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H); svg.setAttribute('height', H) }
  if (r && r.kind === 'line') {
    const raw = Array.isArray(r.series) ? r.series : [{ name: '', values: r.values }]
    const series = raw.slice(0, 4).map((s) => ({ name: s && s.name, values: (s && Array.isArray(s.values) ? s.values : []).slice(0, 200).map(Number) }))
    const bad = !series.length || series.some((s) => !s.values.length || s.values.some((v) => !Number.isFinite(v) || (r.logy && v <= 0)))
    if (bad) { err.textContent = 'The simulation returned no usable numbers.'; return }
    return size(lines(W, el, r, series, Boolean(r.logy)))
  }
  const vals = (r && Array.isArray(r.values) ? r.values : []).slice(0, 24).map(Number)
  if (!vals.length || vals.some((v) => !Number.isFinite(v))) { err.textContent = 'The simulation returned no usable numbers.'; return }
  size(bars(W, el, r, vals))
}
let lastW = 0
addEventListener('resize', () => { const w = document.body.clientWidth; if (w !== lastW) { lastW = w; draw() } })
draw()
</script></body></html>`
}
