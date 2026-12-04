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

// Plain words a grader sometimes uses instead of the six grades.
const SAME = { correct: 'good', right: 'good', ok: 'good', fine: 'good', excellent: 'brilliant', great: 'brilliant', sloppy: 'inaccuracy', minor: 'inaccuracy', wrong: 'mistake', incorrect: 'mistake', error: 'mistake', fatal: 'blunder' }

// Trust only what's consistent: grades in range, the fork is the first step graded wrong.
// A step the grader skipped is not a mistake: only an explicit mistake or blunder is a fork.
export function normalizeGrading(raw, count) {
  const byN = new Map((Array.isArray(raw?.steps) ? raw.steps : []).map((s) => [Number(s?.n), s]))
  const steps = Array.from({ length: count }, (_, i) => {
    const s = byN.get(i + 1) ?? raw?.steps?.[i]
    const said = typeof s?.grade === 'string' ? s.grade.trim().toLowerCase() : ''
    const grade = GRADES.includes(said) ? said : SAME[said] ?? 'unchecked'
    return { grade, note: typeof s?.note === 'string' ? s.note : '' }
  })
  const first = steps.findIndex((s) => s.grade === 'mistake' || s.grade === 'blunder')
  const fork = first === -1 ? null : first
  // No wrong step, and the grader says the route is complete: steps it didn't comment on are fine.
  if (fork === null && raw?.complete === true) for (const s of steps) if (s.grade === 'unchecked') s.grade = 'good'
  if (fork !== null) for (let i = fork + 1; i < steps.length; i++) steps[i] = { grade: 'unchecked', note: '' }
  if (fork !== null && steps[fork].grade === 'unchecked') steps[fork] = { grade: 'mistake', note: steps[fork].note }
  const options = fork === null || !Array.isArray(raw?.options) ? [] : raw.options.filter((o) => typeof o?.step === 'string').slice(0, 4)
  const text = (k) => (fork !== null && typeof raw?.[k] === 'string' ? raw[k].trim() : '')
  return { steps, fork, hint: text('hint'), fix: text('fix'), options, complete: fork === null && raw?.complete === true && steps.every((s) => PASSING.has(s.grade)) }
}

// Credit per accepted step: full for steps found unaided, less after a hint, little once the fix was shown.
const CREDIT = { brilliant: 1, good: 1, inaccuracy: 0.8 }
export function stepCredit(step) {
  if (step.grade === 'fixed') return step.reasoned ? 0.35 : 0.2
  return (CREDIT[step.grade] ?? 0) * (step.hinted ? 0.7 : 1)
}
export const workScore = (accepted) => (accepted.length ? Math.round((accepted.reduce((s, x) => s + stepCredit(x), 0) / accepted.length) * 100) : 0)
