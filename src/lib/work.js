export const GRADES = ['brilliant', 'good', 'inaccuracy', 'mistake', 'blunder', 'unchecked']
export const PASSING = new Set(['brilliant', 'good', 'inaccuracy'])
export const LABEL = { brilliant: 'Brilliant', good: 'Good', inaccuracy: 'Inaccuracy', mistake: 'Mistake', blunder: 'Blunder', unchecked: 'Not checked', fixed: 'Shown' }

export const splitSteps = (text) =>
  text
    .split('\n')
    .map((l) => l.replace(/^\s*(?:\d+[.)]|[-*•])\s+/, '').trim())
    .filter(Boolean)

const SAME = { correct: 'good', right: 'good', ok: 'good', fine: 'good', excellent: 'brilliant', great: 'brilliant', sloppy: 'inaccuracy', minor: 'inaccuracy', wrong: 'mistake', incorrect: 'mistake', error: 'mistake', fatal: 'blunder' }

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
  if (fork === null && raw?.complete === true) for (const s of steps) if (s.grade === 'unchecked') s.grade = 'good'
  if (fork !== null) for (let i = fork + 1; i < steps.length; i++) steps[i] = { grade: 'unchecked', note: '' }
  if (fork !== null && steps[fork].grade === 'unchecked') steps[fork] = { grade: 'mistake', note: steps[fork].note }
  const options = fork === null || !Array.isArray(raw?.options) ? [] : raw.options.filter((o) => typeof o?.step === 'string').slice(0, 4)
  const text = (k) => (fork !== null && typeof raw?.[k] === 'string' ? raw[k].trim() : '')
  return { steps, fork, hint: text('hint'), fix: text('fix'), options, complete: fork === null && raw?.complete === true && steps.every((s) => PASSING.has(s.grade)) }
}

const CREDIT = { brilliant: 1, good: 1, inaccuracy: 0.8 }
export function stepCredit(step) {
  if (step.grade === 'fixed') return step.reasoned ? 0.35 : 0.2
  return (CREDIT[step.grade] ?? 0) * (step.hinted ? 0.7 : 1)
}
export const workScore = (accepted) => (accepted.length ? Math.round((accepted.reduce((s, x) => s + stepCredit(x), 0) / accepted.length) * 100) : 0)
