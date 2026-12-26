import { fitClaims } from './distill.js'

// Taking in many posts at once, without reading them. Every session starts the
// same way: claims are pulled from each whole post, merged across posts into a
// handful of ideas, and checked against what the learner already knows (the
// knowledge diff), so known ideas are skipped. Then one of four ways teaches
// the new ideas, and a recall check a day and a week later shows which way
// actually sticks for this learner.
//
// The ways, and the research each rests on:
// - problem: try a problem the posts solve before seeing their answers
//   (productive failure; Sinha & Kapur 2021, g = 0.36).
// - bets: bet true or false, with confidence, on claims that are sometimes
//   quietly overstated; confident errors are corrected best (hypercorrection;
//   Butterfield & Metcalfe 2001) but return if not seen again (Butler 2011).
// - guess: guess each post's conclusion from its setup; guessing helps on what
//   was guessed (prequestions; St. Hilaire et al. 2023, g = 0.54).
// - cards: just the new ideas with their quotes, the plain baseline the other
//   three are compared against.

export const MODES = {
  problem: { name: 'Problem first', line: 'Try the problem these posts solve, then see where their answers differ from yours.' },
  bets: { name: 'Confidence bets', line: 'Bet true or false on each idea. Some are quietly overstated.' },
  guess: { name: 'Guess the conclusion', line: 'See what each post sets out to answer, and guess its answer in a line.' },
  cards: { name: 'Just the new ideas', line: 'Each new idea in a sentence, with the line it comes from.' },
}
export const MODE_KEYS = Object.keys(MODES)
export const DAY = 24 * 60 * 60 * 1000
export const CHECK_AFTER = [DAY, 7 * DAY]
const MAX_IDEAS = 12

const str = (x, n = 600) => (typeof x === 'string' ? x.trim().slice(0, n) : '')
const okQ = (q) => q && str(q.ask) && Array.isArray(q.options) && q.options.length >= 2 && q.options.length <= 5 && q.options.every((o) => str(o)) && Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.options.length

// What the learner already knows, from their climbs and the posts they took in.
export function knownFrom(tracks, max = 60) {
  const out = []
  for (const t of tracks) {
    if (t.kind === 'reading') for (const x of t.reading?.ideas ?? []) if (x.takeaway) out.push(x.takeaway)
    for (const c of t.concepts ?? []) if (c.pL >= 0.7) out.push(c.summary ? `${c.name}: ${c.summary}` : c.name)
  }
  return [...new Set(out)].slice(-max).map((s) => s.slice(0, 200))
}

export const mergePrompt = (posts, claims, known) => `A learner wants to take in ${posts.length} posts without reading them.
POSTS:
${posts.map((p, i) => `P${i}. ${p.title}`).join('\n')}

CLAIMS (id, post, claim, then the exact quote):
${claims.map((c) => `[${c.id}] P${c.post} (weight ${c.weight}${c.scope ? `, holds ${c.scope}` : ''}) ${c.claim}\n    QUOTE: ${c.quote}`).join('\n')}

WHAT THE LEARNER ALREADY KNOWS:
${known.length ? known.map((k) => `- ${k}`).join('\n') : '- (nothing recorded yet)'}

Merge claims that say the same thing across posts into ideas, and pick the ${MAX_IDEAS} or fewer ideas most worth knowing across ALL the posts. Keep disagreements between posts as separate ideas; never smooth them into one stronger claim, and keep each claim's stated scope.
For each idea:
- "claim": the idea in one plain sentence, no stronger than its quotes support.
- "from": the ids of the claims it merges (the first is the best quote).
- "status": "known" if the learner already knows it, "contradicts" if it contradicts something they believe, else "new".
- "check": a multiple-choice question that tests the idea later, applied rather than word matching, with a "setup" of 1–2 sentences so it stands alone; 3–4 short options; "answer" is the index of the right one.
Return JSON only: {"theme":"what these posts are about, 3–6 words","ideas":[{"claim":"","from":["c0.0"],"status":"new","check":{"setup":"","ask":"","options":[""],"answer":0}}]}`

export function normalizeMerge(raw, claims) {
  const byId = new Map(claims.map((c) => [c.id, c]))
  const ideas = (Array.isArray(raw?.ideas) ? raw.ideas : [])
    .map((x) => ({ x, from: (Array.isArray(x?.from) ? x.from : [x?.from]).map((id) => byId.get(str(id).replace(/^\[|\]$/g, ''))).filter(Boolean) }))
    .filter(({ x, from }) => str(x?.claim) && from.length && okQ(x.check))
    .slice(0, MAX_IDEAS)
    .map(({ x, from }, i) => ({
      id: `k${i}`,
      claim: str(x.claim, 400),
      status: ['known', 'contradicts', 'new'].includes(x.status) ? x.status : 'new',
      sources: from.map((c) => ({ post: c.post, quote: c.quote })),
      check: { setup: str(x.check.setup, 400), ask: str(x.check.ask, 300), options: x.check.options.map((o) => str(o, 200)), answer: x.check.answer },
    }))
  return { theme: str(raw?.theme, 80), ideas }
}

// Claims from all posts, tagged with their post, inside the request budget:
// each post gets its share, so one long post can't crowd out the others.
export function pooledClaims(perPost, budget = 36_000) {
  const share = Math.floor(budget / Math.max(1, perPost.length))
  return perPost.flatMap((claims, post) => fitClaims(claims, share).map((c) => ({ ...c, id: `p${post}.${c.id}`, post })))
}

export const teachable = (ideas) => ideas.filter((x) => x.status !== 'known')

export const problemsPrompt = (posts, ideas) => `IDEAS from ${posts.length} posts (${posts.map((p) => p.title).join('; ')}):
${ideas.map((x) => `[${x.id}] ${x.claim}`).join('\n')}
Write 2 or 3 concrete problems that a practitioner would face, each one these posts together answer. Each problem should need 2–5 of the ideas, and every idea should be needed by some problem. The learner will try each problem BEFORE seeing any idea, so do not hint at the answers.
For each: "setup" (2–3 sentences: the situation, with concrete numbers or details), "ask" (one question, at most 20 words), "uses" (idea ids), and "points": for each idea it uses, {"idea": id, "point": what a good answer says, in one sentence}.
Return JSON only: {"problems":[{"setup":"","ask":"","uses":["k0"],"points":[{"idea":"k0","point":""}]}]}`

export function normalizeProblems(raw, ideas) {
  const ids = new Set(ideas.map((x) => x.id))
  return (Array.isArray(raw?.problems) ? raw.problems : [])
    .map((p) => ({ setup: str(p?.setup), ask: str(p?.ask, 300), points: (Array.isArray(p?.points) ? p.points : []).filter((x) => ids.has(x?.idea) && str(x.point)).map((x) => ({ idea: x.idea, point: str(x.point, 300) })) }))
    .filter((p) => p.ask && p.points.length)
    .slice(0, 3)
}

export const gradeAttemptPrompt = (problem, attempt) => `PROBLEM: ${problem.setup} ${problem.ask}
A GOOD ANSWER MAKES THESE POINTS:
${problem.points.map((p, i) => `${i}. ${p.point}`).join('\n')}
THE LEARNER'S ATTEMPT (written before seeing anything):
"""
${attempt.slice(0, 4000)}
"""
For each point, did the attempt make it, in substance (not wording)? Be strict but fair. "note" is one short sentence to the learner: what they had, or what they missed.
Return JSON only: {"points":[{"hit":true,"note":""}]} with one entry per point, in order.`

export function normalizeGrade(raw, problem) {
  const got = Array.isArray(raw?.points) ? raw.points : []
  return problem.points.map((p, i) => ({ idea: p.idea, hit: got[i]?.hit === true, note: str(got[i]?.note, 300) }))
}

export const betsPrompt = (ideas) => `IDEAS, each stated as its sources support it:
${ideas.map((x) => `[${x.id}] ${x.claim}`).join('\n')}
Turn each idea into a statement a learner bets on as true or false. Make about half of them false by quietly overstating the idea the way careless summaries do: widen its scope ("for all models" when it held for some), turn a tendency into a rule ("always", "guarantees"), or combine two results into a conclusion neither supports. False ones must be plausible and differ from the idea in one specific way. True ones restate the idea faithfully in new words.
For each: "idea" (id), "statement" (one sentence), "true" (boolean), "why" (one sentence: what the sources actually say).
Return JSON only: {"bets":[{"idea":"k0","statement":"","true":false,"why":""}]}`

export function normalizeBets(raw, ideas) {
  const ids = new Set(ideas.map((x) => x.id))
  const seen = new Set()
  return (Array.isArray(raw?.bets) ? raw.bets : [])
    .filter((b) => ids.has(b?.idea) && !seen.has(b.idea) && seen.add(b.idea) && str(b.statement) && typeof b.true === 'boolean')
    .map((b) => ({ idea: b.idea, statement: str(b.statement, 400), true: b.true, why: str(b.why, 400) }))
}

// A bet scores like a calibrated wager: a sure win counts most, a sure loss
// costs most, a hedge little either way.
export const betScore = (bet, saidTrue, sure) => (saidTrue === bet.true ? (sure ? 2 : 1) : sure ? -2 : -1)

export const guessPrompt = (posts, ideas) => `POSTS and the ideas taken from them:
${posts.map((p, i) => `P${i}. ${p.title}\n${ideas.filter((x) => x.sources.some((s) => s.post === i)).map((x) => `   [${x.id}] ${x.claim}`).join('\n')}`).join('\n')}
For each post that has ideas, write what a learner sees BEFORE guessing: "setup", 1–2 sentences on the question or problem the post takes on, giving away nothing of its answer; "ask", the question itself in at most 16 words; and "answer", the post's conclusion in one or two sentences, built only from its ideas listed above. "ideas" lists the ids the answer covers.
Return JSON only: {"guesses":[{"post":0,"setup":"","ask":"","answer":"","ideas":["k0"]}]}`

export function normalizeGuesses(raw, posts, ideas) {
  const ids = new Set(ideas.map((x) => x.id))
  const seen = new Set()
  return (Array.isArray(raw?.guesses) ? raw.guesses : [])
    .filter((g) => Number.isInteger(g?.post) && g.post >= 0 && g.post < posts.length && !seen.has(g.post) && seen.add(g.post) && str(g.ask) && str(g.answer))
    .map((g) => ({ post: g.post, setup: str(g.setup, 400), ask: str(g.ask, 300), answer: str(g.answer, 600), ideas: (Array.isArray(g.ideas) ? g.ideas : []).filter((id) => ids.has(id)) }))
}

export const gradeGuessPrompt = (g, guess) => `QUESTION: ${g.setup} ${g.ask}
THE POST'S ANSWER: ${g.answer}
THE LEARNER'S GUESS (made before seeing it): """${guess.slice(0, 1500)}"""
Score the guess: 2 if it gets the substance of the answer, 1 if partly, 0 if not. "gap" is one short sentence to the learner on what their guess missed, or "" if nothing.
Return JSON only: {"score":0,"gap":""}`

export const normalizeGuessGrade = (raw) => ({ score: [0, 1, 2].includes(raw?.score) ? raw.score : 0, gap: str(raw?.gap, 300) })

// The recall check: every taught idea is asked again a day and a week later,
// whichever way it was taught, so the ways can be compared on the same test.
export function checksFor(ideas, mode, now = Date.now()) {
  return ideas.map((x) => ({ idea: x.id, mode, due: CHECK_AFTER.map((d) => now + d), results: [] }))
}

export function dueChecks(session, now = Date.now()) {
  return (session?.checks ?? []).filter((c) => c.results.length < c.due.length && c.due[c.results.length] <= now)
}

// Confident misses come first: those are the errors most worth fixing, and
// the ones most likely to come back if they are not seen again.
export function orderChecks(session, due) {
  const missedSure = new Set()
  const { bets = [], picks = [] } = session.work ?? {}
  picks.forEach((p, i) => { if (p?.sure && bets[i] && p.saidTrue !== bets[i].true) missedSure.add(bets[i].idea) })
  return [...due].sort((a, b) => missedSure.has(b.idea) - missedSure.has(a.idea))
}

export function recordCheck(session, idea, ok, now = Date.now()) {
  return { ...session, checks: session.checks.map((c) => (c.idea === idea && c.results.length < c.due.length ? { ...c, results: [...c.results, { at: now, ok }] } : c)) }
}

// How well each way's ideas were recalled at one day and one week, across
// every session the learner has done.
export function modeStats(sessions) {
  const stats = Object.fromEntries(MODE_KEYS.map((m) => [m, { sessions: 0, day: [0, 0], week: [0, 0] }]))
  for (const s of sessions) {
    const st = stats[s?.mode]
    if (!st) continue
    st.sessions += 1
    for (const c of s.checks ?? []) {
      c.results.forEach((r, i) => { const slot = i === 0 ? st.day : st.week; slot[0] += r.ok ? 1 : 0; slot[1] += 1 })
    }
  }
  return stats
}

export const pct = ([ok, n]) => (n ? Math.round((100 * ok) / n) : null)

export function manyItem({ posts, theme, ideas, mode, work = {} }, now = Date.now()) {
  const taught = teachable(ideas)
  return {
    id: crypto.randomUUID(),
    kind: 'reading',
    objective: posts.map((p) => p.url || p.title).join(' '),
    title: theme ? `${posts.length} posts: ${theme}` : `${posts.length} posts`,
    source: ideas.map((x) => `- ${x.claim}\n${x.sources.map((s) => `  > ${s.quote} (${posts[s.post]?.title ?? ''})`).join('\n')}`).join('\n').slice(0, 40000),
    concepts: [],
    log: [],
    createdAt: now,
    reading: { url: '', ideas: [], flow: [], highlights: [], glosses: {}, status: 'read', goalId: null, many: { mode, posts: posts.map((p) => ({ title: p.title, url: p.url ?? '' })), ideas, work, checks: checksFor(taught, mode, now) } },
  }
}

export const isMany = (t) => Boolean(t?.reading?.many)
export const manySessions = (tracks) => tracks.filter(isMany).map((t) => t.reading.many)

// Picks the way the learner has used least, so the comparison fills in evenly.
export function suggestMode(sessions) {
  const n = Object.fromEntries(MODE_KEYS.map((m) => [m, 0]))
  for (const s of sessions) if (s.mode in n) n[s.mode] += 1
  return MODE_KEYS.reduce((a, b) => (n[b] < n[a] ? b : a))
}
