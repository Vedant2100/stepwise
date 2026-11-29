// "Work it out": the learner does the whole attempt; the model grades every step of it (on-policy
// distillation: the learner's own trajectory, a dense per-step signal). At the first wrong step the
// learner gets a hint and retries from there; if they still can't, they see the fix and must say why
// it's right before continuing from that point (DAgger: the expert corrects at the state the learner reached).

export const GRADES = ['brilliant', 'good', 'inaccuracy', 'mistake', 'blunder', 'unchecked']
export const PASSING = new Set(['brilliant', 'good', 'inaccuracy'])
export const LABEL = { brilliant: 'Brilliant', good: 'Good', inaccuracy: 'Inaccuracy', mistake: 'Mistake', blunder: 'Blunder', unchecked: 'Not checked', fixed: 'Shown' }

// One step per line; drop list markers like "1.", "2)", "-", "*".
export const splitSteps = (text) =>
  text
    .split('\n')
    .map((l) => l.replace(/^\s*(?:\d+[.)]|[-*•])\s+/, '').trim())
    .filter(Boolean)

// Trust only what's consistent: grades in range, the fork is the first non-passing step.
export function normalizeGrading(raw, count) {
  const byN = new Map((Array.isArray(raw?.steps) ? raw.steps : []).map((s) => [Number(s?.n), s]))
  const steps = Array.from({ length: count }, (_, i) => {
    const s = byN.get(i + 1) ?? raw?.steps?.[i]
    const grade = GRADES.includes(s?.grade) ? s.grade : 'unchecked'
    return { grade, note: typeof s?.note === 'string' ? s.note : '' }
  })
  const first = steps.findIndex((s) => !PASSING.has(s.grade))
  const fork = first === -1 ? null : first
  if (fork !== null) for (let i = fork + 1; i < steps.length; i++) steps[i] = { grade: 'unchecked', note: '' }
  if (fork !== null && steps[fork].grade === 'unchecked') steps[fork] = { grade: 'mistake', note: steps[fork].note }
  const options = fork === null || !Array.isArray(raw?.options) ? [] : raw.options.filter((o) => typeof o?.step === 'string').slice(0, 4)
  const text = (k) => (fork !== null && typeof raw?.[k] === 'string' ? raw[k].trim() : '')
  return { steps, fork, hint: text('hint'), fix: text('fix'), options, complete: fork === null && raw?.complete === true }
}

// Credit per accepted step: full for steps found unaided, less after a hint, little once the fix was shown.
const CREDIT = { brilliant: 1, good: 1, inaccuracy: 0.8 }
export function stepCredit(step) {
  if (step.grade === 'fixed') return step.reasoned ? 0.35 : 0.2
  return (CREDIT[step.grade] ?? 0) * (step.hinted ? 0.7 : 1)
}
export const workScore = (accepted) => (accepted.length ? Math.round((accepted.reduce((s, x) => s + stepCredit(x), 0) / accepted.length) * 100) : 0)
