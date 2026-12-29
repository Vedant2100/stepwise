// Estimates how long a run of many posts has left, from how long the same
// steps took on this device before. Until there are such runs, it starts from
// typical times measured on real posts. Each finished step is recorded, so the
// estimate settles on this visitor's own speed.

const KEY = 'stepwise.eta'
const KEEP = 5

// Typical times in milliseconds. `read` is per post; posts are read two at a time.
export const TYPICAL = { read: 25000, merge: 40000, watch: 35000, comic: 35000, worked: 30000 }
export const READ_AT_ONCE = 2

const store = () => (typeof localStorage === 'undefined' ? null : localStorage)

function history() {
  try {
    return JSON.parse(store()?.getItem(KEY) ?? '{}') ?? {}
  } catch {
    return {}
  }
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2
}

// How long one unit of a step usually takes: the median of this device's last
// runs, or the typical time when there are none.
export function usual(stage, past = history()) {
  const xs = (past[stage] ?? []).filter((x) => Number.isFinite(x) && x > 0)
  return xs.length ? median(xs) : TYPICAL[stage]
}

// Records how long one unit of a step took. A step that failed or was stopped
// is not recorded, so it doesn't skew the next estimate.
export function record(stage, ms, units = 1) {
  const s = store()
  if (!s || !(ms > 0) || !(units > 0) || !(stage in TYPICAL)) return
  const past = history()
  past[stage] = [...(past[stage] ?? []), ms / units].slice(-KEEP)
  try { s.setItem(KEY, JSON.stringify(past)) } catch { /* storage full: the estimate falls back to typical times */ }
}

// Wall time for a step of `units`: posts are read a few at a time.
const span = (stage, units, past) => (stage === 'read' ? Math.ceil(units / READ_AT_ONCE) : 1) * usual(stage, past)

// Milliseconds left in a plan of steps [{stage, units}], given the index of
// the step under way, when it started, and how many of its units are done.
export function remaining(plan, { at, startedAt, done = 0, now = Date.now(), past = history() }) {
  const cur = plan[at]
  if (!cur) return 0
  const whole = span(cur.stage, cur.units, past)
  // A step's units finish as it goes, so progress counts as well as time.
  const byUnits = cur.units > 1 ? whole * (1 - done / cur.units) : whole
  const byTime = whole - (now - startedAt)
  const here = Math.max(0, Math.min(byUnits, byTime))
  return here + plan.slice(at + 1).reduce((n, s) => n + span(s.stage, s.units, past), 0)
}

// True once the step under way has run well past its usual time, so the
// screen says it's slow rather than showing a time that isn't true.
export function overdue(plan, { at, startedAt, now = Date.now(), past = history() }) {
  const cur = plan[at]
  return Boolean(cur) && now - startedAt > 1.25 * span(cur.stage, cur.units, past)
}

// Says the time left in plain words. Past the estimate it says so rather than
// counting down below zero.
export function sayLeft(ms, over = false) {
  if (over) return 'Taking longer than usual'
  if (ms < 10000) return 'Almost ready'
  if (ms < 55000) return `About ${Math.max(10, Math.round(ms / 10000) * 10)} seconds left`
  const min = Math.round(ms / 60000)
  return `About ${Math.max(1, min)} minute${min > 1 ? 's' : ''} left`
}
