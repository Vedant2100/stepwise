import { STUCK, isMastered } from './learner.js'
import { interactiveLabFor } from './interactiveLabs.js'

export const TASK_TYPES = ['concept', 'procedure', 'skill', 'recall', 'intuition', 'reading', 'ordering', 'data', 'algorithm', 'interview', 'absorb']

export const ENVIRONMENTS = {
  explain: { label: 'Explain it back', for: 'concept' },
  work: { label: 'Work it out', for: 'procedure' },
  steps: { label: 'Step workspace' },
  code: { label: 'Code sandbox', for: 'skill' },
  drill: { label: 'Retrieval drill', for: 'recall' },
  sim: { label: 'Simulation', for: 'intuition' },
  readcode: { label: 'Read & debug', for: 'reading' },
  sort: { label: 'Sort & sequence', for: 'ordering' },
  notebook: { label: 'Data notebook', for: 'data' },
  trace: { label: 'Algorithm tracer', for: 'algorithm' },
  interview: { label: 'Interview room', for: 'interview' },
  absorb: { label: 'Read & retain', for: 'absorb' },
}

const ALTERNATIVES = {
  explain: ['work', 'drill'], work: ['steps', 'explain'], steps: ['work', 'sort'], code: ['work', 'readcode'], drill: ['absorb', 'explain'],
  sim: ['explain', 'drill'], readcode: ['code', 'trace'], sort: ['drill', 'explain'], notebook: ['code', 'work'],
  trace: ['work', 'code'], interview: ['explain', 'drill'], absorb: ['drill', 'explain'],
}
export function alternativesFor(env, tracks) {
  const used = new Set(tracks.flatMap((t) => t.log.map((l) => l.env)))
  return [...ALTERNATIVES[env]].sort((a, b) => used.has(a) - used.has(b))
}

export const topEnvs = (type, picked = []) => {
  const own = Object.keys(ENVIRONMENTS).find((k) => ENVIRONMENTS[k].for === type)
  return [...new Set([own, ...picked, ...(ALTERNATIVES[own] ?? [])].filter(Boolean))].slice(0, 3)
}

export const envFor = (type) => Object.keys(ENVIRONMENTS).find((k) => ENVIRONMENTS[k].for === type)

export const envForConcept = (concept, track) => {
  const seeded = track?.seeded?.[concept?.id]?.env
  return seeded && seeded in ENVIRONMENTS ? seeded : interactiveLabFor(track, concept)?.checkpointEnv ?? envFor(concept?.type)
}

const priority = (c) => {
  const misses = c.misses ?? 0
  if (misses >= STUCK) return 3
  if (misses > 0) return 0
  return c.attempts === 0 ? 1 : 2
}
export function nextStep(concepts, now) {
  const byId = Object.fromEntries(concepts.map((c) => [c.id, c]))
  const due = concepts.filter((c) => c.review && c.review.due <= now).sort((a, b) => a.review.due - b.review.due)
  if (due.length) return { concept: due[0], mode: 'review' }

  const ready = concepts
    .map((c, i) => ({ c, i }))
    .filter(({ c }) => !isMastered(c) && c.prereqs.every((id) => isMastered(byId[id])))
    .sort((a, b) => priority(a.c) - priority(b.c) || a.i - b.i)
  if (ready.length) return { concept: ready[0].c, mode: 'learn' }
  return null
}

export function nextReviewAt(concepts) {
  const times = concepts.filter((c) => c.review).map((c) => c.review.due)
  return times.length ? Math.min(...times) : null
}
