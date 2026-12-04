// Quick reps: a stream of 10-second items you answer with a tap (or one word), with instant feedback.
// Effortless on purpose, but every item still makes you retrieve or predict, never just read.
import { isMastered } from './learner.js'

// Sets come from the shared cache. Each new set for a goal takes the next variant, so a repeat set is
// different but still instant once someone has seen it.
export const REPS_VARIANTS = 4
const SEEN = 'stepwise.reps'
export function repsVariant(trackId) {
  try {
    const seen = JSON.parse(localStorage.getItem(SEEN) || '{}')
    const v = seen[trackId] ?? 0
    seen[trackId] = (v + 1) % REPS_VARIANTS
    localStorage.setItem(SEEN, JSON.stringify(seen))
    return v
  } catch { return 0 }
}

export const SET_SIZE = 10
const KINDS = ['predict', 'why', 'bug', 'next', 'recall']

// Which concepts a set covers: what's due, then what you're learning now, then mastered ones to keep fresh.
export function repsConcepts(track, now = Date.now(), max = 4) {
  const done = (id) => isMastered(track.concepts.find((c) => c.id === id))
  const unlocked = track.concepts.filter((c) => c.prereqs.every(done))
  const due = unlocked.filter((c) => c.review && c.review.due <= now)
  const learning = unlocked.filter((c) => !isMastered(c) && !due.includes(c))
  const fresh = unlocked.filter((c) => isMastered(c) && !due.includes(c))
  return [...due, ...learning, ...fresh].slice(0, max)
}

export const repsPrompt = (concepts) => `Write ${SET_SIZE} quick practice items for these concepts, mixed together, each answerable in under 10 seconds:
${concepts.map((c) => `- id "${c.id}": ${c.name}: ${c.summary ?? ''}`).join('\n')}
Kinds (use a mix, mostly the tap ones):
- "predict": what does this code / formula / situation produce? (tap)
- "why": which explanation is right? (tap)
- "bug": which line or step is wrong? (tap)
- "next": what is the next step? (tap)
- "recall": a term or number they must produce themselves, one to three words (typed or said, no options)
Every question must stand on its own for someone who has NOT read the material: put a "setup" of 1–2 short sentences first that gives the situation and a concrete example, and briefly says what any name, system or term in the question is (e.g. not "MemRSI's manager…" but "MemRSI is a memory agent whose manager model rewrites its own training setup from logs of its mistakes."). Then the question itself in at most 20 words. Recall items need a setup too.
Rules: the prompt (setup excluded) is at most 25 words (a few lines of code is fine, in a fenced block). Tap items have 2-4 options, short, with plausible wrong ones that reveal a real misconception. "why" is one sentence shown after they answer, saying why the right answer is right. Never make an item about the app, the material's titles or links. Stick to the learner's material when there is some.
Return: {"items":[{"concept":"id","kind":"predict","setup":"","prompt":"","options":["",""],"answer":0,"accept":[],"why":""}]}`

// Keep only well-formed items, and shuffle options so the right one isn't always first.
export function normalizeReps(raw, concepts, rand = Math.random) {
  const ids = new Set(concepts.map((c) => c.id))
  const items = Array.isArray(raw?.items) ? raw.items : []
  return items.flatMap((x) => {
    if (!x || !ids.has(x.concept) || !KINDS.includes(x.kind) || typeof x.prompt !== 'string' || !x.prompt.trim()) return []
    const why = typeof x.why === 'string' ? x.why : ''
    const setup = typeof x.setup === 'string' ? x.setup.trim() : ''
    if (x.kind === 'recall') {
      const accept = (Array.isArray(x.accept) ? x.accept : []).filter((a) => typeof a === 'string' && a.trim())
      return accept.length ? [{ concept: x.concept, kind: 'recall', setup, prompt: x.prompt, accept, why }] : []
    }
    const options = Array.isArray(x.options) ? x.options.filter((o) => typeof o === 'string' && o.trim()) : []
    if (options.length < 2 || options.length > 4 || options.length !== x.options.length || !Number.isInteger(x.answer) || !options[x.answer]) return []
    const order = options.map((_, i) => i).sort(() => rand() - 0.5)
    return [{ concept: x.concept, kind: x.kind, setup, prompt: x.prompt, options: order.map((i) => options[i]), answer: order.indexOf(x.answer), why }]
  }).slice(0, SET_SIZE)
}

const norm = (s) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}.]+/gu, ' ').trim()
// A typed or spoken answer counts if it matches an accepted one, ignoring case, punctuation and filler.
export function recallCorrect(answer, accept) {
  const a = norm(answer)
  if (!a) return false
  return accept.some((x) => { const y = norm(x); return a === y || (y.length > 2 && a.includes(y)) || (a.length > 3 && y.includes(a)) })
}

// A tap is weaker evidence than a worked answer: more room to guess, smaller learning step.
export function updateQuick(pL, correct) {
  const slip = 0.1, guess = 0.35, learn = 0.08
  if (!correct) return (pL * slip) / (pL * slip + (1 - pL) * (1 - guess))
  const post = (pL * (1 - slip)) / (pL * (1 - slip) + (1 - pL) * guess)
  return post + (1 - post) * learn
}
