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
// - worked: follow a solved problem step by step, then finish the next one;
//   for topics new to the learner, who learn more from guidance than from
//   working it out (expertise reversal; Tetzlaff et al. 2025, d = 0.51).
// - cards: just the new ideas with their quotes, the plain baseline the other
//   ways are compared against.
// - comic: each idea as a short comic strip with the posts as characters,
//   and a guess before the last panel shows. Words beside matching pictures
//   are recalled better than words alone (dual coding; Aleixo & Sumner 2016),
//   comics are read faster at the same understanding (Rasamimanana et al.
//   2025), and the guess adds the prequestion effect above.
// - watch: each group of ideas as a diagram that draws itself one step at a
//   time while the step is read aloud. Narrated pictures beat pictures with
//   printed words (modality; Berney & Bétrancourt 2016, g = 0.34 with
//   narration, 0.88 without on-screen text), most of all when what changes
//   is the point (Ploetzner et al. 2020).
// Before choosing, a background check asks about the terms the posts assume
// but never explain, and teaches the ones the learner doesn't know. How many
// they knew decides which ways are suggested: guided ones for a new topic,
// ones that make them work it out for a familiar one.

export const MODES = {
  problem: { name: 'Problem first', line: 'Try the problem these posts solve, then see where their answers differ from yours.' },
  bets: { name: 'Confidence bets', line: 'Bet true or false on each idea. Some are quietly overstated.' },
  guess: { name: 'Guess the conclusion', line: 'See what each post sets out to answer, and guess its answer in a line.' },
  worked: { name: 'Worked example', line: 'Follow a solved problem from the posts step by step, then finish the next one yourself.' },
  comic: { name: 'Comic strips', line: 'Each idea as a short comic with the posts as characters. Guess the last panel before it shows.' },
  watch: { name: 'Watch it build', line: 'Each group of ideas as a diagram that draws itself while it’s read aloud.' },
  cards: { name: 'Just the new ideas', line: 'Each new idea in a sentence, with the line it comes from.' },
}
export const MODE_KEYS = Object.keys(MODES)
export const GUIDED = ['worked', 'comic', 'watch', 'cards']
export const ACTIVE = ['problem', 'bets', 'guess', 'comic']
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
Organize them so they are easy to hold in mind together:
- Group the ideas into 2–6 "threads" (clusters), each a question or theme the posts speak to. Posts on different topics go in different threads; one post can feed several. Notes the learner wrote count as a source like any post. For each thread give a "name" (3–6 words) and a "link": one sentence on how the posts relate on it (they agree, one builds on another, or they disagree, and on what). A thread with one post says what that post adds. In the link, name posts by a short form of their title or site ("the Dreaming post"), never as P0 or P1. Call a source titled "Your notes" "your notes", and say what it records, not whose post it is.
- Prefer an idea that two or more posts support, or that they disagree on, over one more fact from the same post.
- Make a thread a question that two or more sources answer when the posts allow it, rather than one thread per post.
- Find the "tensions": up to 3 places where sources disagree, or where one source's result undercuts another's claim (including across threads). For each give "on", one plain sentence of 25 words or fewer saying what they disagree on and who holds which side, and "from", claim ids from BOTH sides. A learner remembers ideas best through these contrasts, so look hard for them, but list only real ones.
- Every post that is about the theme gives at least one idea. List posts that are off the theme (a job page, an admissions page, an unrelated post) in "aside", with the reason in a few words, and take no ideas from them.
For each idea:
- "claim": ONE idea in one plain sentence of 25 words or fewer, no stronger than its quotes support. Leave numbers and detail to the check.
- "thread": the index of its thread.
- "from": the ids of the claims it merges (the first is the best quote).
- "status": "known" if the learner already knows it, "contradicts" if it contradicts something they believe, else "new".
- "check": a multiple-choice question that tests the idea later, applied rather than word matching, with a "setup" of 1–2 sentences so it stands alone; 3–4 short options; "answer" is the index of the right one.
Also list up to 4 terms or ideas the posts ASSUME the reader knows but never explain, and that the ideas above depend on (skip any the learner already knows). For each: "term"; "primer", 2–3 plain sentences that explain it from scratch with a concrete example; and "check", a multiple-choice question someone who knows the term answers in seconds, with 3 short options.
Return JSON only: {"theme":"what these posts are about, 3–6 words","threads":[{"name":"","link":""}],"aside":[{"post":0,"why":""}],"tensions":[{"on":"","from":["c0.0","c1.0"]}],"ideas":[{"claim":"","thread":0,"from":["c0.0"],"status":"new","check":{"setup":"","ask":"","options":[""],"answer":0}}],"assumes":[{"term":"","primer":"","check":{"ask":"","options":[""],"answer":0}}]}`

export function normalizeMerge(raw, claims, posts = Infinity) {
  const byId = new Map(claims.map((c) => [c.id, c]))
  const threads = (Array.isArray(raw?.threads) ? raw.threads : []).filter((t) => str(t?.name)).slice(0, 6).map((t) => ({ name: str(t.name, 80), link: str(t.link, 300) }))
  const count = Number.isFinite(posts) ? posts : Math.max(0, ...claims.map((c) => c.post + 1))
  const aside = (Array.isArray(raw?.aside) ? raw.aside : []).filter((a) => Number.isInteger(a?.post) && a.post >= 0 && a.post < count).map((a) => ({ post: a.post, why: str(a.why, 120) }))
  const off = new Set(aside.map((a) => a.post))
  const ideas = (Array.isArray(raw?.ideas) ? raw.ideas : [])
    .map((x) => ({ x, from: (Array.isArray(x?.from) ? x.from : [x?.from]).map((id) => byId.get(str(id).replace(/^\[|\]$/g, ''))).filter(Boolean) }))
    .map(({ x, from }) => ({ x, from: from.filter((c) => !off.has(c.post)) }))
    .filter(({ x, from }) => str(x?.claim) && from.length && okQ(x.check))
    .slice(0, MAX_IDEAS)
    .map(({ x, from }, i) => ({
      id: `k${i}`,
      claim: str(x.claim, 400),
      thread: Number.isInteger(x.thread) && x.thread >= 0 && x.thread < threads.length ? x.thread : null,
      status: ['known', 'contradicts', 'new'].includes(x.status) ? x.status : 'new',
      sources: from.map((c) => ({ post: c.post, quote: c.quote })),
      check: { setup: str(x.check.setup, 400), ask: str(x.check.ask, 300), options: x.check.options.map((o) => str(o, 200)), answer: x.check.answer },
    }))
  const assumes = (Array.isArray(raw?.assumes) ? raw.assumes : [])
    .filter((a) => str(a?.term) && str(a.primer) && okQ(a.check))
    .slice(0, 4)
    .map((a) => ({ term: str(a.term, 80), primer: str(a.primer, 600), check: { setup: str(a.check.setup, 300), ask: str(a.check.ask, 300), options: a.check.options.map((o) => str(o, 200)), answer: a.check.answer } }))
  const tensions = (Array.isArray(raw?.tensions) ? raw.tensions : [])
    .map((t) => ({ on: str(t?.on, 300), from: (Array.isArray(t?.from) ? t.from : []).map((id) => byId.get(str(id).replace(/^\[|\]$/g, ''))).filter((c) => c && !off.has(c.post)) }))
    .filter((t) => t.on && new Set(t.from.map((c) => c.post)).size >= 2)
    .slice(0, 3)
    .map((t) => ({ on: t.on, sources: t.from.map((c) => ({ post: c.post, quote: c.quote })) }))
  return { theme: str(raw?.theme, 80), tensions, threads: ideas.some((x) => x.thread !== null) ? threads : [], aside, ideas, assumes }
}

// The posts an idea comes from, by title, each once.
export const sourcesOf = (idea, posts) => [...new Set(idea.sources.map((s) => s.post))].map((i) => posts[i]?.title).filter(Boolean)

// Post labels the model may still write (P0, P2) as the posts' titles.
export const namePosts = (text, posts) => text.replace(/\bP(\d+)\b/g, (m, n) => (posts[+n]?.title ? `“${posts[+n].title}”` : m))

// Ideas in their threads, in thread order; ideas with no thread come last.
export function byThread(ideas, threads = []) {
  const groups = threads.map((t, i) => ({ ...t, ideas: ideas.filter((x) => x.thread === i) })).filter((g) => g.ideas.length)
  const loose = ideas.filter((x) => x.thread == null || !threads[x.thread])
  return loose.length ? [...groups, { name: groups.length ? 'Also' : '', link: '', ideas: loose }] : groups
}

// How familiar the topic is, from the background check: the share of assumed
// terms the learner knew. Posts that assume nothing count as familiar enough.
export const familiarity = (answers = []) => (answers.length ? answers.filter(Boolean).length / answers.length : 1)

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

export const workedPrompt = (posts, ideas) => `IDEAS from ${posts.length} posts (${posts.map((p) => p.title).join('; ')}):
${ideas.map((x) => `[${x.id}] ${x.claim}`).join('\n')}
The learner is new to this topic. Write 2 worked examples: concrete problems a practitioner would face, each solved in 3–6 short steps that apply the ideas, so that together they use every idea.
The first example is fully worked. In the second, the LAST 2 steps are for the learner: give each of those "options", 3 short candidate steps, with "answer" the index of the right one; the wrong ones are plausible mistakes a beginner makes.
For each example: "setup" (2 sentences with concrete details), "ask" (at most 16 words), "steps": [{"text": the step and why, in one or two sentences, "idea": the id it applies, and for the learner's steps "options" and "answer"}], and "result" (one sentence: what the solution achieves).
Return JSON only: {"examples":[{"setup":"","ask":"","steps":[{"text":"","idea":"k0"}],"result":""}]}`

export function normalizeWorked(raw, ideas) {
  const ids = new Set(ideas.map((x) => x.id))
  return (Array.isArray(raw?.examples) ? raw.examples : [])
    .map((e) => ({
      setup: str(e?.setup), ask: str(e?.ask, 300), result: str(e?.result, 400),
      steps: (Array.isArray(e?.steps) ? e.steps : []).filter((st) => str(st?.text)).slice(0, 6).map((st) => ({
        text: str(st.text, 400), idea: ids.has(st.idea) ? st.idea : null,
        ...(okQ({ ask: 'x', options: st.options, answer: st.answer }) && { options: st.options.map((o) => str(o, 300)), answer: st.answer }),
      })),
    }))
    .filter((e) => e.ask && e.steps.length >= 2)
    .slice(0, 2)
}

// Comic strips. The posts are the characters, each drawn from a fixed cast so
// no image model is needed; "you" is the learner. Every line must rest on the
// idea and its quotes.
export const PROPS = ['search', 'book', 'chart', 'gear', 'moon', 'bulb', 'question', 'warning', 'none']
export const FACES = ['calm', 'glad', 'puzzled', 'worried']
export const comicPrompt = (posts, ideas, tensions = []) => `POSTS: ${posts.map((p, i) => `P${i}. ${p.title}`).join('; ')}
IDEAS, with the lines they rest on:
${ideas.map((x) => `[${x.id}] ${x.claim}\n${x.sources.map((s) => `   P${s.post}: "${s.quote}"`).join('\n')}`).join('\n')}
${tensions.length ? `WHERE THE POSTS DISAGREE:\n${tensions.map((t, i) => `[t${i}] ${t.on}\n${t.sources.map((s) => `   P${s.post}: "${s.quote}"`).join('\n')}`).join('\n')}` : ''}
Turn each idea and each disagreement into a comic strip a learner takes in within ten seconds. The characters are the posts: give each post that speaks a short "name" (at most 14 characters: its author, product or site, like "Letta"). "you" is the learner, who asks or gets it wrong first.
For each strip: "idea" (its id), "title" (at most 7 words), "panels": 2 or 3 panels before the guess, and "guess": {"ask" (at most 14 words), "options" (2 or 3 answers of at most 6 words), "answer" (index)}, and "last": the panel that answers the guess.
A panel is {"who": a post number or "you", "says": at most 20 words, "prop": one of ${PROPS.join(', ')}, "face": one of ${FACES.join(', ')}}. Use the prop that pictures what the line says.
In a disagreement the two posts argue; otherwise a post shows "you" the problem. The panels before the guess set up the question and must not say its answer, or a learner can read it off: the answer comes only in "last", which says it in plain words. Say only what the idea and its lines support: no new facts, numbers or names. Write the way people talk: no acronyms or jargon a newcomer wouldn't know, and at most one number in a strip.
A post's name is what a reader would recognise it by (its site, product or author, as in the title); never an abbreviation the title doesn't use.
Return JSON only: {"cast":[{"post":0,"name":""}],"strips":[{"idea":"k0","title":"","panels":[{"who":0,"says":"","prop":"none","face":"calm"}],"guess":{"ask":"","options":["",""],"answer":0},"last":{"who":0,"says":"","prop":"none","face":"glad"}}]}`

// A short name for a post that the model didn't name: its title up to the
// first break, cut at a word.
export function shortName(title = '') {
  const head = title.split(/[:|\u2013\u2014-]/)[0].trim() || title
  if (head.length <= 14) return head
  const cut = head.slice(0, 14)
  return cut.slice(0, cut.lastIndexOf(' ') > 3 ? cut.lastIndexOf(' ') : 14).trim()
}

function panel(p, posts) {
  const who = p?.who === 'you' ? 'you' : Number.isInteger(p?.who) && p.who >= 0 && p.who < posts.length ? p.who : null
  const says = str(p?.says, 200)
  if (who === null || !says) return null
  return { who, says, prop: PROPS.includes(p.prop) ? p.prop : 'none', face: FACES.includes(p.face) ? p.face : 'calm' }
}

export function normalizeComic(raw, posts, ideas, tensions = []) {
  const ids = new Set([...ideas.map((x) => x.id), ...tensions.map((_, i) => `t${i}`)])
  const named = new Map((Array.isArray(raw?.cast) ? raw.cast : []).filter((c) => Number.isInteger(c?.post) && str(c.name)).map((c) => [c.post, str(c.name, 14)]))
  const cast = posts.map((p, i) => named.get(i) || shortName(p.title))
  const seen = new Set()
  const strips = (Array.isArray(raw?.strips) ? raw.strips : [])
    .filter((s) => ids.has(s?.idea))
    .map((s) => ({ idea: s.idea, title: str(s.title, 80), panels: (Array.isArray(s.panels) ? s.panels : []).map((p) => panel(p, posts)).filter(Boolean).slice(0, 3), guess: okQ(s.guess) && s.guess.options.length <= 3 ? { ask: str(s.guess.ask, 200), options: s.guess.options.map((o) => str(o, 60)), answer: s.guess.answer } : null, last: panel(s.last, posts) }))
    .filter((s) => s.panels.length >= 1 && s.guess && s.last && !seen.has(s.idea) && seen.add(s.idea))
  const missing = ideas.map((x) => x.id).filter((id) => !seen.has(id))
  return { cast, strips, missing }
}

// Watch it build. One scene per group of ideas: a flow of boxes and arrows,
// or a trend (lines that rise, fall or level off, never numbers), shown one
// step at a time with a line to read aloud.
export const SHAPES = ['rise', 'fall', 'flat', 'plateau', 'late', 'peak']
export const watchPrompt = (posts, ideas, threads = [], terms = []) => `POSTS: ${posts.map((p, i) => `P${i}. ${p.title}`).join('; ')}
GROUPS: ${threads.map((t, i) => `T${i}. ${t.name}`).join('; ') || 'none'}
IDEAS, with their group and the lines they rest on:
${ideas.map((x) => `[${x.id}]${x.thread !== null && x.thread !== undefined ? ` T${x.thread}` : ''} ${x.claim}\n${x.sources.map((s) => `   P${s.post}: "${s.quote}"`).join('\n')}`).join('\n')}
${terms.length ? `TERMS the posts assume but never explain:\n${terms.map((t) => `- ${t.term}: ${t.primer}`).join('\n')}\nThe learner may not know them: the first time a step uses one, the narrator says what it means in a few plain words.\n` : ''}Explain each group (or each idea without one) as a diagram that draws itself while a narrator speaks. Make one scene per group, covering every idea in it.
A scene is either "flow" (boxes joined by arrows: how one thing leads to another, or what a system is made of) or "trend" (lines over an axis: how something changes as something else grows). Use "trend" only when the lines say how a thing changes; it shows shapes, never numbers.
flow: "nodes" (2 to 6: "id", "label" of at most 3 short words (about 20 letters, it sits in a small box), "row" 0 to 3, "col" 0 to 2, one node per cell) and "edges" ("id", "from", "to", optional "label" of at most 3 words).
trend: "x" and "y" (axis names of at most 5 words) and "lines" (1 to 3: "id", "label" of at most 3 words, "shape": one of ${SHAPES.join(', ')}). The id "cross" marks where two lines cross.
"steps": 2 to 6, each {"says": what the narrator says, at most 22 words, spoken plainly; "show": the ids that appear at this step; "idea": the idea id it explains, if any}. Start from the problem, end on the point. Say only what the ideas and their lines support.
Return JSON only: {"scenes":[{"title":"","ideas":["k0"],"kind":"flow","nodes":[{"id":"a","label":"","row":0,"col":0}],"edges":[{"id":"e1","from":"a","to":"b","label":""}],"steps":[{"says":"","show":["a"],"idea":"k0"}]}]}`

const id = (x) => (typeof x === 'string' && /^[A-Za-z][\w-]{0,19}$/.test(x) ? x : null)
function scene(raw, ideaIds) {
  const kind = raw?.kind === 'trend' ? 'trend' : raw?.kind === 'flow' ? 'flow' : null
  if (!kind) return null
  const ids = new Set()
  const cells = new Set()
  const nodes = kind !== 'flow' ? [] : (Array.isArray(raw.nodes) ? raw.nodes : [])
    .filter((n) => id(n?.id) && !ids.has(n.id) && str(n.label) && [0, 1, 2, 3].includes(n.row) && [0, 1, 2].includes(n.col) && !cells.has(`${n.row},${n.col}`) && cells.add(`${n.row},${n.col}`) && ids.add(n.id))
    .slice(0, 6).map((n) => ({ id: n.id, label: str(n.label, 40), row: n.row, col: n.col }))
  const edges = kind !== 'flow' ? [] : (Array.isArray(raw.edges) ? raw.edges : [])
    .filter((e) => id(e?.id) && !ids.has(e.id) && ids.has(e.from) && ids.has(e.to) && e.from !== e.to && ids.add(e.id))
    .slice(0, 8).map((e) => ({ id: e.id, from: e.from, to: e.to, label: str(e.label, 30) }))
  const lines = kind !== 'trend' ? [] : (Array.isArray(raw.lines) ? raw.lines : [])
    .filter((l) => id(l?.id) && l.id !== 'cross' && !ids.has(l.id) && str(l.label) && SHAPES.includes(l.shape) && ids.add(l.id))
    .slice(0, 3).map((l) => ({ id: l.id, label: str(l.label, 30), shape: l.shape }))
  if (lines.length >= 2) ids.add('cross')
  const steps = (Array.isArray(raw.steps) ? raw.steps : [])
    .map((st) => ({ says: str(st?.says, 220), show: (Array.isArray(st?.show) ? st.show : []).filter((x) => ids.has(x)), idea: ideaIds.has(st?.idea) ? st.idea : null }))
    .filter((st) => st.says).slice(0, 6)
  const ok = kind === 'flow' ? nodes.length >= 2 : lines.length >= 1
  if (!ok || steps.length < 2) return null
  return { title: str(raw.title, 80), kind, nodes, edges, lines, x: str(raw.x, 50), y: str(raw.y, 50), steps, ideas: (Array.isArray(raw.ideas) ? raw.ideas : []).filter((i) => ideaIds.has(i)) }
}

export function normalizeWatch(raw, ideas) {
  const ideaIds = new Set(ideas.map((x) => x.id))
  const scenes = (Array.isArray(raw?.scenes) ? raw.scenes : []).map((r) => scene(r, ideaIds)).filter(Boolean).slice(0, 8)
  const covered = new Set(scenes.flatMap((sc) => [...sc.ideas, ...sc.steps.map((st) => st.idea)]))
  return { scenes, missing: ideas.map((x) => x.id).filter((i) => !covered.has(i)) }
}

// A trend line's shape, as a height from 0 to 1 along the axis.
export function shapeAt(shape, t) {
  if (shape === 'rise') return 0.12 + 0.76 * t
  if (shape === 'fall') return 0.88 - 0.76 * t
  if (shape === 'flat') return 0.5
  if (shape === 'plateau') return 0.12 + 0.5 * (1 - Math.exp(-5 * t))
  if (shape === 'late') return 0.1 + 0.85 * t ** 2
  if (shape === 'peak') return 0.15 + 0.7 * Math.sin(Math.PI * t)
  return 0.5
}

// Where two trend lines first cross, as a point on the axis, or null.
export function crossing(a, b, n = 60) {
  let prev = shapeAt(a, 0) - shapeAt(b, 0)
  for (let i = 1; i <= n; i += 1) {
    const t = i / n
    const d = shapeAt(a, t) - shapeAt(b, t)
    if (Math.sign(d) !== Math.sign(prev) && prev !== 0) return { t, y: shapeAt(a, t) }
    prev = d
  }
  return null
}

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

export function manyItem({ posts, theme, ideas, mode, work = {}, background = null, threads = [], aside = [], tensions = [] }, now = Date.now()) {
  const taught = teachable(ideas)
  return {
    id: crypto.randomUUID(),
    kind: 'reading',
    objective: posts.map((p) => p.url || p.title).join(' '),
    title: theme ? `${postsLabel(posts)}: ${theme}` : postsLabel(posts),
    source: ideas.map((x) => `- ${x.claim}\n${x.sources.map((s) => `  > ${s.quote} (${posts[s.post]?.title ?? ''})`).join('\n')}`).join('\n').slice(0, 40000),
    concepts: [],
    log: [],
    createdAt: now,
    reading: { url: '', ideas: [], flow: [], highlights: [], glosses: {}, status: 'read', goalId: null, many: { mode, posts: posts.map((p) => ({ title: p.title, url: p.url ?? '' })), ideas, threads, aside, tensions, work, background, checks: checksFor(taught, mode, now) } },
  }
}

// "3 posts", or "3 posts and your notes" when notes typed beside the links
// came in as a source.
export const isNotes = (p) => !p?.url && p?.title === 'Your notes'
export function postsLabel(posts) {
  const n = posts.filter((p) => !isNotes(p)).length
  const label = `${n} post${n === 1 ? '' : 's'}`
  return posts.some(isNotes) ? `${label} and your notes` : label
}

export const isMany = (t) => Boolean(t?.reading?.many)
export const manySessions = (tracks) => tracks.filter(isMany).map((t) => t.reading.many)

// Picks a way that fits how familiar the topic is (guided ways when it is
// new, ways that make the learner work it out when it is not), and among
// those the one used least, so the comparison fills in evenly.
export function suggestMode(sessions, known = 1) {
  const n = Object.fromEntries(MODE_KEYS.map((m) => [m, 0]))
  for (const s of sessions) if (s.mode in n) n[s.mode] += 1
  const pool = known < 0.5 ? GUIDED : ACTIVE
  return pool.reduce((a, b) => (n[b] < n[a] ? b : a))
}
