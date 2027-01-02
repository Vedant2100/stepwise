import { fitClaims } from './distill.js'
import { consolidate, inheritLearning, introduced, nextCheckAt } from './knowledge.js'
export { introduced, nextCheckAt, knowledgeId, mergeLearning, syncLearning } from './knowledge.js'
import { buildTrackFromSteps } from './schemas.js'

// Taking in many posts at once, without reading them. Every session starts the
// same way: claims are pulled from each whole post, merged across posts into a
// handful of ideas, and checked against what the learner already knows (the
// knowledge diff), so known ideas are skipped. The chapter opens first. One of three ways teaches
// the new ideas, a worked example follows on its own page, and a recall check
// a day and a week later shows which way actually sticks for this learner.
//
// The ways, and the research each rests on:
// - watch, the optional illustrated video: each group of ideas as a
//   diagram that draws itself one step at a time while the step
//   is read aloud. Narrated pictures beat pictures with printed words
//   (modality; Berney & Bétrancourt 2016, g = 0.34 with narration, 0.88
//   without on-screen text), most of all when what changes is the point
//   (Ploetzner et al. 2020).
// - comic: each idea as a short comic strip with the posts as characters,
//   and a guess before the last panel shows. Words beside matching pictures
//   are recalled better than words alone (dual coding; Aleixo & Sumner 2016),
//   comics are read faster at the same understanding (Rasamimanana et al.
//   2025), and guessing first helps on what was guessed (prequestions;
//   St. Hilaire et al. 2023, g = 0.54).
// - cards: just the new ideas with their quotes, the plain baseline.
// After any of them, a worked example: a solved problem step by step, then
// one the learner finishes (worked examples; Tetzlaff et al. 2025, d = 0.51).
// If no video can be made, comic strips come next, and if those fail too, the
// ideas themselves; the screen says when that happens.

export const MODES = {
  watch: { name: 'Illustrated video', line: 'Each group of ideas as a diagram that builds while it’s read aloud.' },
  comic: { name: 'Comic strips', line: 'Each idea as a short comic with the posts as characters. Guess the last panel before it shows.' },
  cards: { name: 'Just the ideas', line: 'Each new idea in a sentence, with the line it comes from.' },
}
export const MODE_KEYS = Object.keys(MODES)
// Ways no longer offered on their own (the worked example now follows every
// way), named so sessions saved with them still show.
export const RETIRED = { problem: 'Problem first', bets: 'Confidence bets', guess: 'Guess the conclusion', worked: 'Worked example' }
export const modeName = (m) => MODES[m]?.name ?? RETIRED[m] ?? 'Distilled'
export const DAY = 24 * 60 * 60 * 1000
export const CHECK_AFTER = [DAY, 7 * DAY]
const MAX_IDEAS = 12

const str = (x, n = 600) => (typeof x === 'string' ? x.trim().slice(0, n) : '')
export const okQ = (q) => q && str(q.ask) && Array.isArray(q.options) && q.options.length >= 2 && q.options.length <= 5 && q.options.every((o) => str(o)) && Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.options.length

// What the learner already knows, from their climbs and the posts they took in.
export function knownFrom(tracks, max = 60) {
  const out = []
  for (const t of tracks) {
    // Extracting a takeaway is not evidence the learner remembers it.
    // Studied single posts already contribute through their climb concepts.
    const many = t.reading?.many
    if (many) {
      const recalled = new Set((many.checks ?? []).filter((c) => c.results.at(-1)?.ok).map((c) => c.idea))
      for (const x of many.ideas) if (recalled.has(x.id)) out.push(x.claim)
    }
    for (const c of t.concepts ?? []) if (c.pL >= 0.7) out.push(c.summary ? `${c.name}: ${c.summary}` : c.name)
  }
  return [...new Set(out)].slice(-max).map((s) => s.slice(0, 200))
}

// Compare a new batch with relevant, cited passages. Prior evidence is context,
// never evidence that the learner remembers it. Bound both posts and quotes.
const terms = text => new Set(text.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu)?.filter(w => !/^(that|this|with|when|from|their|they|into|more|than|which|have|does|about|these|only|will|what)$/.test(w)))
export function referencePosts(sessions, urls, incoming, { fallback = false } = {}) {
  const query = terms(incoming.map(c => c.claim).join(' '))
  const candidates = []
  for (const s of sessions) {
    for (const idea of s.ideas) {
      const overlap = [...terms(idea.claim)].filter(w => query.has(w)).length
      if (!fallback && overlap < 2) continue
      for (const source of idea.sources) {
        const post = s.posts[source.post]
        if (post?.url && urls.has(post.url) && source.quote) candidates.push({ post, idea, source, overlap })
      }
    }
  }
  const refs = new Map()
  for (const { post, idea, source } of candidates.sort((a, b) => b.overlap - a.overlap)) {
    if (!refs.has(post.url) && refs.size < 3) refs.set(post.url, { post: { ...post, referenceOnly: true }, claims: [] })
    const claims = refs.get(post.url)?.claims
    if (!claims || claims.length === 3 || claims.some(c => c.quote === source.quote)) continue
    claims.push({ id: 'c0.' + claims.length, claim: idea.claim, quote: source.quote, weight: 3, scope: source.scope || '', prior: true })
  }
  return [...refs.values()]
}

// Only retain prior articles actually cited in this session. Keep the new
// posts in their original order so article and media indices remain stable.
export function attachReferences(merged, posts, refs) {
  const kept = [...posts]
  const inputs = [...posts, ...refs.map(r => r.post)]
  // Resolve labels while they still refer to the prompt order.
  for (const t of merged.threads) t.link = namePosts(t.link, inputs)
  for (const t of merged.tensions) t.on = namePosts(t.on, inputs)
  const index = new Map()
  for (const item of [...merged.ideas, ...merged.tensions]) {
    if (item.connection) item.connection = namePosts(item.connection, inputs)
    for (const source of item.sources) {
      if (source.post < posts.length) continue
      if (!index.has(source.post)) index.set(source.post, kept.push(refs[source.post - posts.length].post) - 1)
      source.post = index.get(source.post)
    }
  }
  return kept
}

// Give the model the existing wording only when the exact evidence recurs.
// The candidate is not itself a citation or a sign of learner mastery.
function priorWording(posts, claims, sessions) {
  const key = (url, quote) => JSON.stringify([url, quote.trim().replace(/\s+/g, ' ')])
  const passages = new Map(claims.filter(c => !c.prior && posts[c.post]?.url).map(c => [key(posts[c.post].url, c.quote), c.id]))
  const matches = new Set()
  for (const s of sessions) {
    if (s.private) continue
    for (const idea of s.ideas) {
      for (const source of idea.sources) {
        const id = passages.get(key(s.posts[source.post]?.url, source.quote))
        if (id) matches.add(id + ' — ' + idea.claim)
        if (matches.size === 12) return [...matches]
      }
    }
  }
  return [...matches]
}

export const mergePrompt = (posts, claims, known, sessions = []) => `A learner wants to take in ${posts.length} posts without reading them.
POSTS:
${posts.map((p, i) => `P${i}. ${p.title}${p.referenceOnly ? ' (earlier evidence)' : ''}`).join('\n')}

CLAIMS (id, post, claim, then the exact quote):
${claims.map((c) => `[${c.id}] P${c.post} (weight ${c.weight}${c.scope ? `, holds ${c.scope}` : ''}) ${c.claim}\n    QUOTE: ${c.quote}`).join('\n')}

EARLIER WORDING FOR THE SAME PASSAGE (reuse exactly only if meaning, scope, numbers and direction are unchanged, even when the new extraction paraphrases it):
${priorWording(posts, claims, sessions).join('\n') || '(none)'}

WHAT THE LEARNER ALREADY KNOWS:
${known.length ? known.map((k) => `- ${k}`).join('\n') : '- (nothing recorded yet)'}

Compare each new claim with other posts and earlier evidence first. Use earlier evidence only in a comparison with new material. Never count it as learned or select it on its own.
For independent corroboration reuse the earlier claim verbatim if it still holds, set "relation" to "supports", and cite both passages. If a source adds a condition, mechanism or application, keep the extension as a distinct idea with "relation" set to "extends". For both relations give a short "connection" explaining which finding corroborates or extends which. Describe the evidence itself. The UI supplies source labels, so omit titles, author names and post numbers. Cite at least two distinct posts and verify each against its own quote. If they disagree, use tensions. Omit the relation when the only connection is topic.
Merge claims that say the same thing across posts into ideas, and pick the ${MAX_IDEAS} or fewer ideas most worth knowing across ALL the posts. Keep disagreements between posts as separate ideas; never smooth them into one stronger claim, and keep each claim's stated scope.
Organize them so they are easy to hold in mind together:
- Group the ideas into 2–6 "threads" (clusters), each a question or theme the posts speak to. Posts on different topics go in different threads; one post can feed several. Notes the learner wrote count as a source like any post. For each thread give a "name" (3–6 words) and a "link": one sentence on how the posts relate on it (they agree, one builds on another, or they disagree, and on what). A thread with one post says what that post adds. Describe the actual point of agreement or difference, without repeating the source labels.
- Prefer an idea that two or more posts support, or that they disagree on, over one more fact from the same post.
- Make a thread a question that two or more sources answer when the posts allow it, rather than one thread per post.
- Find the "tensions": up to 3 places where sources disagree, or where one source's result undercuts another's claim (including across threads). For each give "on", one plain sentence of 25 words or fewer saying what they disagree on and who holds which side, and "from", claim ids from BOTH sides. A learner remembers ideas best through these contrasts, so look hard for them, but list only real ones.
- Every new post that is about the theme gives at least one idea. Do not include earlier evidence in aside. List posts that are off the theme (a job page, an admissions page, an unrelated post) in "aside", with the reason in a few words, and take no ideas from them.
For each idea:
- "name": a specific two-to-six-word heading naming the mechanism, decision or tradeoff. Avoid generic headings like "Key insight".
- "claim": ONE precise idea in one plain sentence of 25 words or fewer, no stronger than its quotes support. Preserve conditions and direction.
- "explanation": teach this to someone who has not read the posts. In two or three short sentences explain how it works and why it matters. Use a concrete observation, example or constraint from the cited passages and a consequence the learner can apply. Spell out unfamiliar terms. Do not restate the claim, invent outcomes or assert causality from correlation. Keep any limits on when it applies.
- In all prose, use numbers and units only if present verbatim in the cited quotes. Omit article labels, titles, attribution, claim IDs, boilerplate and filler. Evidence and citations appear separately. If the evidence cannot support an explanation, omit that field.
- "thread": the index of its thread.
- "from": the ids of the claims it merges (the first is the best quote).
- "status": "known" if the learner already knows it, "contradicts" if it contradicts something they believe, else "new".
- "check": a multiple-choice question that tests the idea later, applied rather than word matching, with a "setup" of 1–2 sentences so it stands alone; 3–4 short options; "answer" is the index of the right one.
Also list up to 4 terms or ideas the posts ASSUME the reader knows but never explain, and that the ideas above depend on (skip any the learner already knows). For each: "term"; "primer", 2–3 plain sentences that explain it from scratch with a concrete example; and "check", a multiple-choice question someone who knows the term answers in seconds, with 3 short options.
Return JSON only: {"theme":"what these posts are about, 3–6 words","threads":[{"name":"","link":""}],"aside":[{"post":0,"why":""}],"tensions":[{"on":"","from":["p0.c0.0","p1.c0.0"]}],"ideas":[{"name":"","claim":"","explanation":"","relation":"","connection":"","thread":0,"from":["p0.c0.0"],"status":"new","check":{"setup":"","ask":"","options":[""],"answer":0}}],"assumes":[{"term":"","primer":"","check":{"ask":"","options":[""],"answer":0}}]}`

// Only the verified passage may supply a quantity. Keep signs, percentages
// and multipliers distinct. The model's own extraction is not corroboration.
const quantities = text => text.replace(/\bP\d+\b/g, '').match(/[+−-]?\d+(?:[.,]\d+)*(?:%|×|x\b)?/gu) ?? []
function supportedNumbers(text, from) {
  const numbers = quantities(text)
  if (!numbers.length) return true
  const evidence = new Set(from.flatMap(c => quantities(c.quote)))
  return numbers.every(n => evidence.has(n))
}

const sourceLabel = /\b(?:p\d+(?:\.c\d+\.\d+)?|(?:post|article|source)\s+(?:\d+|[A-Z])\b)|^(?:according to|(?:this|the|both) (?:articles?|posts?|sources?)\b)/i
const filler = /^(?:(?:the )?(?:key|main|core|important|essential) (?:ideas?|insights?|takeaways?|points?|concepts?)|overview|summary|introduction|why (?:this|it) matters|what you need to know)\W*$/i
const sameText = (a, b) => a.toLowerCase().replace(/[^\p{L}\p{N}]+$/u, '') === b.toLowerCase().replace(/[^\p{L}\p{N}]+$/u, '')

// Optional teaching copy can be discarded independently of a valid claim
// and its question. Avoid storing a clipped sentence or a duplicated quote.
function teachingCopy(x, from) {
  const name = str(x.name, 81)
  const text = str(x.explanation, 601)
  const clean = s => s && !sourceLabel.test(s) && !sameText(s, x.claim) && supportedNumbers(s, from)
  const out = {}
  if (clean(name) && name.length <= 80 && name.split(/\s+/).length <= 8 && !filler.test(name)) out.name = name
  if (!clean(text) || text.length > 600 || text.split(/\s+/).length < 9 || from.some(c => sameText(text, c.quote))) return out
  const evidence = terms(from.map(c => c.quote).join(' '))
  const words = [...terms(text)]
  const claim = terms(x.claim)
  if (words.filter(w => evidence.has(w)).length >= 2 && words.some(w => !claim.has(w))) out.explanation = text
  return out
}

export function normalizeMerge(raw, claims, posts = Infinity) {
  const byId = new Map(claims.map((c) => [c.id, c]))
  const threads = (Array.isArray(raw?.threads) ? raw.threads : []).filter((t) => str(t?.name)).slice(0, 6).map((t) => ({ name: str(t.name, 80), link: str(t.link, 300) }))
  const count = Number.isFinite(posts) ? posts : Math.max(0, ...claims.map((c) => c.post + 1))
  const aside = (Array.isArray(raw?.aside) ? raw.aside : []).filter((a) => Number.isInteger(a?.post) && a.post >= 0 && a.post < count && !claims.some(c => c.post === a.post && c.prior)).map((a) => ({ post: a.post, why: str(a.why, 120) }))
  const off = new Set(aside.map((a) => a.post))
  const ideas = (Array.isArray(raw?.ideas) ? raw.ideas : [])
    .map((x) => ({ x, from: (Array.isArray(x?.from) ? x.from : [x?.from]).map((id) => byId.get(str(id).replace(/^\[|\]$/g, ''))).filter(Boolean) }))
    .map(({ x, from }) => ({ x, from: from.filter((c) => !off.has(c.post)) }))
    .filter(({ x, from }) => str(x?.claim) && from.some(c => !c.prior) && okQ(x.check) && supportedNumbers(x.claim, from))
    .slice(0, MAX_IDEAS)
    .map(({ x, from }, i) => ({
      id: `k${i}`,
      claim: str(x.claim, 400),
      ...teachingCopy(x, from),
      thread: Number.isInteger(x.thread) && x.thread >= 0 && x.thread < threads.length ? x.thread : null,
      status: ['known', 'contradicts', 'new'].includes(x.status) ? x.status : 'new',
      ...(new Set(from.map(c => c.post)).size > 1 && ['supports', 'extends'].includes(x.relation) && str(x.connection) && supportedNumbers(x.connection, from)
        ? { relation: x.relation, connection: str(x.connection, 300) } : {}),
      sources: from.map((c) => ({ post: c.post, quote: c.quote, ...(c.scope && { scope: c.scope }) })),
      check: { setup: str(x.check.setup, 400), ask: str(x.check.ask, 300), options: x.check.options.map((o) => str(o, 200)), answer: x.check.answer },
    }))
  const assumes = (Array.isArray(raw?.assumes) ? raw.assumes : [])
    .filter((a) => str(a?.term) && str(a.primer) && okQ(a.check))
    .slice(0, 4)
    .map((a) => ({ term: str(a.term, 80), primer: str(a.primer, 600), check: { setup: str(a.check.setup, 300), ask: str(a.check.ask, 300), options: a.check.options.map((o) => str(o, 200)), answer: a.check.answer } }))
  const tensions = (Array.isArray(raw?.tensions) ? raw.tensions : [])
    .map((t) => ({ on: str(t?.on, 300), from: (Array.isArray(t?.from) ? t.from : []).map((id) => byId.get(str(id).replace(/^\[|\]$/g, ''))).filter((c) => c && !off.has(c.post)) }))
    .filter((t) => t.on && supportedNumbers(t.on, t.from) && t.from.some(c => !c.prior) && new Set(t.from.map((c) => c.post)).size >= 2)
    .slice(0, 3)
    .map((t) => ({ on: t.on, sources: t.from.map((c) => ({ post: c.post, quote: c.quote, ...(c.scope && { scope: c.scope }) })) }))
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

// Claims from all posts, tagged with their post, inside the request budget:
// each post gets its share, so one long post can't crowd out the others.
export function pooledClaims(perPost, budget = 36_000) {
  const share = Math.floor(budget / Math.max(1, perPost.length))
  return perPost.flatMap((claims, post) => fitClaims(claims, share).map((c) => ({ ...c, id: `p${post}.${c.id}`, post })))
}

export const teachable = (ideas) => ideas.filter((x) => x.status !== 'known')

export const workedPrompt = (posts, ideas) => `IDEAS from ${posts.length} posts (${posts.map((p) => p.title).join('; ')}):
${ideas.map((x) => `[${x.id}] ${x.claim}`).join('\n')}
The learner has just taken in these ideas. Write 2 worked examples: concrete problems a practitioner would face, each solved in 3–6 short steps that apply the ideas, so that together they use every idea.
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

// The worked examples as a practice climb, opened in the workspace with the
// chat beside it: each example is a guided step-by-step problem, each step
// checked on its own, with the idea it applies as its hint. The session's
// ideas and quotes are the climb's source, so the chat stays grounded in them.
export function practiceTrack({ examples, ideas, title, source, key = '' }, now = Date.now()) {
  // Step ids carry the session's key, so two practices never share an id.
  const sid = (i) => `${key ? `${key}-` : ''}example-${i}`
  const byId = new Map(ideas.map((x) => [x.id, x]))
  const built = buildTrackFromSteps({
    title: `Practice: ${title}`.slice(0, 200),
    // Goals with the same objective count as one, so each session's practice has its own.
    objective: `Practice: ${title}${key ? ` (${key})` : ''}`.slice(0, 500),
    source,
    steps: examples.map((ex, i) => ({
      id: sid(i + 1),
      name: ex.ask,
      env: 'steps',
      summary: ex.result,
      prereqs: i ? [sid(i)] : [],
      exercise: {
        problem: `${ex.setup}\n\n**${ex.ask}**`,
        steps: ex.steps.map((st) => ({ expected: st.text, hint: byId.get(st.idea) ? `The idea behind this step: ${byId.get(st.idea).claim}` : '' })),
      },
    })),
  }, now)
  if (!built.ok) throw new Error(`Couldn’t set up the practice: ${built.errors[0]}`)
  return built.track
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
flow: "nodes" (2 to 6: "id", "label" of at most 3 short words (about 20 letters, it sits in a small box; plain words, **bold** at most, no formulas), "row" 0 to 3, "col" 0 to 2, one node per cell) and "edges" ("id", "from", "to", optional "label" of at most 3 words).
trend: "x" and "y" (axis names of at most 5 plain words) and "lines" (1 to 3: "id", "label" of at most 3 plain words, "shape": one of ${SHAPES.join(', ')}). The id "cross" marks where two lines cross.
"steps": 2 to 6, each {"says": what the narrator says, at most 22 words, spoken plainly; "show": the ids that appear at this step; "idea": the idea id it explains, if any}. Start from the problem, end on the point. Say only what the ideas and their lines support.
"canvas" (optional): Markdown shown under the diagram when the scene compares things side by side or rests on a formula: a small table (at most 4 rows and 3 columns, a few words a cell) or one LaTeX formula in $$…$$. Leave it "" otherwise. Only what the ideas and their lines support.
Also write "open", what the narrator says before the first scene (at most 26 words: the question these posts answer between them and why it matters, plain words, no numbers), and "close", what the narrator says last (at most 26 words: the one thing to remember, ending on the open question if the posts leave one).
Return JSON only: {"open":"","close":"","scenes":[{"title":"","canvas":"","ideas":["k0"],"kind":"flow","nodes":[{"id":"a","label":"","row":0,"col":0}],"edges":[{"id":"e1","from":"a","to":"b","label":""}],"steps":[{"says":"","show":["a"],"idea":"k0"}]}]}`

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
  return { title: str(raw.title, 80), canvas: str(raw.canvas, 600), kind, nodes, edges, lines, x: str(raw.x, 50), y: str(raw.y, 50), steps, ideas: (Array.isArray(raw.ideas) ? raw.ideas : []).filter((i) => ideaIds.has(i)) }
}

export function normalizeWatch(raw, ideas) {
  const ideaIds = new Set(ideas.map((x) => x.id))
  const scenes = (Array.isArray(raw?.scenes) ? raw.scenes : []).map((r) => scene(r, ideaIds)).filter(Boolean).slice(0, 8)
  const covered = new Set(scenes.flatMap((sc) => [...sc.ideas, ...sc.steps.map((st) => st.idea)]))
  return { open: str(raw?.open, 260), close: str(raw?.close, 260), scenes, missing: ideas.map((x) => x.id).filter((i) => !covered.has(i)) }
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
  return ideas.map((x) => ({ idea: x.id, mode, introducedAt: now, due: CHECK_AFTER.map((d) => now + d), results: [] }))
}

export function pendingIdeas(many) {
  const seen = new Set((many.checks ?? []).filter(introduced).map((c) => c.idea))
  return teachable(many.ideas).filter((x) => !seen.has(x.id))
}

export function introduceIdeas(many, ids, now = Date.now()) {
  const selected = new Set(ids)
  const first = pendingIdeas(many).filter((x) => selected.has(x.id))
  if (!first.length) return many
  const checks = new Map((many.checks ?? []).map((c) => [c.idea, c]))
  for (const c of checksFor(first, many.mode, now)) checks.set(c.idea, c)
  return { ...many, checks: [...checks.values()] }
}

export function dueChecks(session, now = Date.now()) {
  return (session?.checks ?? []).filter((c) => (nextCheckAt(c) ?? Infinity) <= now)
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
  return { ...session, checks: session.checks.map((c) => (c.idea === idea && (nextCheckAt(c) ?? Infinity) <= now ? { ...c, results: [...c.results, { at: now, ok }] } : c)) }
}

// How well each way's ideas were recalled at one day and one week, across
// every session the learner has done.
export function modeStats(sessions) {
  const stats = Object.fromEntries([...MODE_KEYS, ...Object.keys(RETIRED)].map((m) => [m, { sessions: 0, day: [0, 0], week: [0, 0] }]))
  for (const s of sessions) {
    const st = stats[s?.mode]
    if (!st) continue
    st.sessions += 1
    for (const c of s.checks ?? []) {
      c.results.slice(0, 2).forEach((r, i) => { const slot = i === 0 ? st.day : st.week; slot[0] += r.ok ? 1 : 0; slot[1] += 1 })
    }
  }
  return stats
}

export const pct = ([ok, n]) => (n ? Math.round((100 * ok) / n) : null)

export function manyItem({ posts, theme, ideas, mode, work = {}, background = null, assumes = [], threads = [], aside = [], tensions = [], previous = null, tracks = [], retainedUrls }, now = Date.now()) {
  const many = consolidate({ posts, ideas, mode, work, background, assumes, threads, aside, tensions, generatedAt: now }, previous, tracks, retainedUrls)
  many.checks = teachable(many.ideas).map((x) => ({ idea: x.id, mode, due: [], results: [] }))
  const item = {
    id: previous?.id ?? crypto.randomUUID(),
    kind: 'reading',
    objective: many.posts.map((p) => p.url || p.title).join(' '),
    title: theme ? `${postsLabel(many.posts)}: ${theme}` : postsLabel(many.posts),
    source: many.ideas.map((x) => `- ${x.claim}\n${x.sources.map((s) => `  > ${s.quote} (${many.posts[s.post]?.title ?? ''})`).join('\n')}`).join('\n').slice(0, 40000),
    concepts: [],
    log: [],
    createdAt: previous?.createdAt ?? now,
    ...(previous && { updatedAt: now }),
    ...(previous?.island && { island: previous.island }),
    reading: { url: '', ideas: [], flow: [], highlights: [], glosses: {}, status: 'read', goalId: null, many },
  }
  return inheritLearning(item, tracks, previous)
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
