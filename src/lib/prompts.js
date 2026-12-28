import { bookText, passagesFor } from './book.js'
import { sourceImages } from './brief.js'
const SOURCE_LIMIT = 15_000
const MAP_LIMIT = 30_000

export function system(track) {
  return [
    'You are Stepwise, a strict and brief tutor. Your goal is real mastery, not encouragement.',
    track?.source
      ? 'Use the SOURCE you are given as the main material. Standard, well-established knowledge may fill gaps it leaves, but never contradict it. Ask about the ideas in it, never about its titles, numbering, links or layout.'
      : 'No source material was given, so use well-established, standard knowledge only.',
    ...(track?.context ? ["The learner's own material is the source of truth about them and their goal. Never contradict it or make up details it doesn't contain."] : []),
    'Write the way a careful teacher writes, not the way a chatbot does: plain words, no em dashes, no emoji, no hype or filler such as "delve", "unlock" or "great question". Every field the learner reads renders Markdown, and should look carefully typeset: titles, concept names, labels, questions, prompts, cards, choices, sort items, bucket names, interview questions, answers, hints and explanations as well as briefs. Format each one so it helps the learner understand the question at a glance, never as one run-on line: every formula, variable and number with units in $...$ (write $C = 6ND$ and $3 \\times 10^{20}$ FLOPs, not C=6ND or 3e20), `backticks` for code, function names and values, **bold** for the key term, quantity or ask, and a short list when a problem gives several values or asks several things. In longer fields (a brief, problem, intro or explanation), use a GFM table for givens or a comparison, a fenced code block with its language for code to read, and a ```mermaid fenced diagram (flowchart, sequence or state diagram) when a flow, pipeline or structure is clearer drawn than told; keep diagrams small and their labels plain words. Short fields (titles, names, labels, items, choices, spoken questions) take inline Markdown only: math, code, bold or italics, never headings, lists, tables or diagrams. Interview questions are read aloud with the Markdown removed, so they must still read naturally as spoken words. Short exact answers that the learner types back (the back of a card, a final answer) stay plain words and numbers, because they are matched as typed.',
    'Reply with a single JSON object and nothing else.',
  ].join('\n')
}

const sourceBlock = (source, limit = SOURCE_LIMIT) => (source ? `\nSOURCE:\n<<<\n${source.slice(0, limit)}\n>>>\n` : '')
const contextBlock = (context) => (context ? `\nTHE LEARNER'S OWN MATERIAL (source of truth about them and their goal: use these facts exactly as given, never contradict them, and never invent facts about the learner such as experience, numbers, dates, names or companies; if something you need is missing, ask the learner instead of guessing):\n<<<\n${context.slice(0, SOURCE_LIMIT)}\n>>>\n` : '')
export const readPastePrompt = (text) => `A learner pasted this message into a learning app:
<<<
${text.slice(0, SOURCE_LIMIT)}
>>>
Decide what it is.
- "notes": material to learn from (an article, lecture notes, documentation), with no instructions about what they want.
- "request": they describe what they want to learn or prepare for (it may include their background).
If it is a request, state their objective in one sentence, in their terms. Also list anything the message says is attached or included but is not actually in the message (for example "my resume" or "the two job descriptions"); list nothing if all is present.
Return: {"kind":"notes|request","objective":"one sentence, or empty for notes","missing":["short names"]}`

export const planPrompt = (objective, source, context) => `The learner's objective: "${objective}"
${sourceBlock(source, MAP_LIMIT)}${contextBlock(context)}
Break the objective into 3–12 concepts the learner must master, ordered so every concept comes after its prerequisites.
The objective sets the scope. Material about the learner tells you who they are; it doesn't add topics they didn't ask to practice. If the objective names a kind of interview or practice (for example a recruiter screen, behavioral questions, no coding), every concept must fit it.
Label each with ONE task type:
- "concept": understanding an idea (why/what it means)
- "procedure": carrying out steps (a derivation, a calculation, an algorithm by hand)
- "skill": doing it in code
- "recall": remembering facts, terms, vocabulary
- "intuition": getting a feel for how something behaves as its inputs change (best explored with sliders); use only when a small numeric model captures it
- "reading": reading code: predicting what it prints, spotting and fixing bugs
- "ordering": putting steps in the right order, or sorting items into categories
- "data": exploring data or numerical results in Python with numpy, pandas or matplotlib
- "absorb": taking in and remembering a lot of new information from the learner's material (posts, papers, notes); prefer it when the learner wants to learn from material they gave
- "interview": answering interview questions out loud (telling their own background and stories, explaining why they want a role, explaining a technical topic clearly under time pressure)
- "algorithm": tracing how a specific algorithm or data structure changes state step by step (sorting, searching, graph traversal, dynamic programming), and its complexity
Also give each concept "envs": the 3 workspaces where it is best practiced, best first, from: explain (explain it back in words), work (work it out by hand), steps (solve step by step with hints), code (write code), drill (flashcards), sim (sliders on a small model), readcode (predict output and fix bugs), sort (order or categorize), notebook (explore data), trace (step through an algorithm), interview (answer out loud), absorb (read and retain material).
${source ? 'For each concept, copy a short exact quote (5–25 words) from the SOURCE that supports it.' : ''}
Return: {"title":"short title, inline markdown","concepts":[{"id":"kebab-id","name":"short name, inline markdown (e.g. $O(n \\log n)$ or \`softmax\`)","type":"concept|procedure|skill|recall|intuition|reading|ordering|data|algorithm|interview|absorb","summary":"one sentence","envs":["best","second","third"],"prereqs":["ids of earlier concepts"]${source ? ',"quote":"exact words from the source"' : ''}}]}`

export const adjustPrompt = (track, change) => `${planPrompt(track.objective, track.source, track.context)}

The learner already has this plan: ${JSON.stringify(track.concepts.map((c) => ({ id: c.id, name: c.name, type: c.type, mastered: c.pL >= 0.95 })))}
They asked to change it: """${change}"""
Their request overrides the earlier plan. If they narrow the focus (for example only the recruiter side, nothing technical, no code), drop every concept outside it, even ones already practiced, and replace them with concepts inside it. Keep a concept only if it fits the new focus as it stands, using its exact id. Return the full revised plan in the same JSON format.`

export const digestPrompt = (title) => `The SOURCE is a post titled "${title}". Pull out what a learner should take from it.
Return: {"summary":"one or two plain sentences","points":[{"point":"a key idea in your words","quote":"5-25 words copied exactly from the SOURCE that support it"}]} with 4-8 points, most important first.`

export const mapPrompt = (digests) => `A learner gave you this reading list and wants the big picture, not one post after another. Each key idea has an id in brackets.
${digests.map((d, i) => `[${i}] ${d.title}: ${d.summary}\n${d.points.map((p, k) => `  (${i}.${k}) ${p.point}`).join('\n')}`).join('\n')}
1. Consolidate: merge ideas that say the same thing across posts into one idea, and group the ideas under 2-4 themes. Each idea cites the ids of every key idea above that supports it. Put the ideas most posts agree on first. If posts disagree or answer the same question differently, say how in "split" (one sentence); otherwise "split" is "". Use only what the key ideas say.
2. Also give the best order to read the posts, the 2-3 ideas to take from each, and which posts build on which.
Return: {"themes":[{"name":"2-5 words","ideas":[{"name":"2-6 words","gist":"one plain sentence","from":["0.1","2.0"],"split":""}]}],"steps":[{"doc":0,"ideas":["2-3 short ideas"]}],"links":[{"from":0,"to":1,"why":"a few words"}]} where every id in "from" appears above, steps cover every post once in reading order, and links only connect posts that genuinely build on each other.`

export function sourceFor(track, concept) {
  if (track.book) {
    const text = bookText(track.id)
    const got = text && concept && passagesFor(text, track.book.map, concept)
    return got ? `${track.book.title}, the sections about this concept:\n\n${got}` : track.source
  }
  if (!track.pages?.length || !concept?.quote) return track.source
  const q = concept.quote.toLowerCase().replace(/\s+/g, ' ')
  const page = track.pages.find((p) => p.text.toLowerCase().replace(/\s+/g, ' ').includes(q))
  return page ? `${page.title}\n${page.url}\n\n${page.text}` : track.source
}

const SHAPES = {
  absorb: `a read-and-retain session over the material for this concept. Split it into 3-5 short chunks in reading order. Copy each excerpt exactly from the SOURCE (1-4 sentences); if there is no SOURCE, write a short, clear passage instead. Return: {"chunks":[{"excerpt":"","key":"the takeaway in one sentence, markdown","cue":"markdown: a question that makes the learner recall the takeaway without seeing the excerpt"}],"connect":"markdown: one question that links these ideas to each other or to what the learner already knows"}`,
  explain: `an explain-it-back question. Return: {"question":"markdown","rubric":["3–5 key points a full answer must contain"],"reference":"model answer, markdown"}`,
  work: `a problem the learner works out on their own from start to finish: a derivation, calculation, proof sketch, design or plan, whatever practices this concept. Return: {"problem":"markdown: the task and everything given","reference":["one valid expert solution as 3-8 short steps; hidden from the learner and used only for grading"],"answer":"the final result in a few words"}`,
  steps: `a worked problem the learner solves one step at a time. Return: {"problem":"markdown","steps":[{"expected":"what this step should produce","hint":"a nudge, not the answer, markdown"}]} with 3–7 steps`,
  code: `a Python coding exercise using only the standard library. Return: {"brief":"task, markdown, with the function signature","starter":"starter code with the signature and a pass body","reference":"full correct solution","hints":["2–3 nudges, mildest first"],"tests":[{"name":"short name","code":"assert statements calling the function"}]} with 4–8 tests including edge cases`,
  drill: `a retrieval drill. Return: {"cards":[{"front":"prompt, markdown","back":"short exact answer, plain text"}]} with 4–8 cards`,
  readcode: `a code-reading exercise in Python (standard library only). Part 1: 3–4 short snippets (under 15 lines) whose printed output the learner must predict; each must print something and must not read input. Part 2: one function with a single realistic bug, plus tests that the fixed version passes and the buggy version fails. Return: {"snippets":[{"code":"","ask":"one line of markdown, e.g. What does this print?"}],"debug":{"brief":"markdown: what the function should do","buggy":"code with exactly one bug","reference":"the fixed code","tests":[{"name":"","code":"assert ..."}]}}`,
  sort: `a sorting exercise. Either "order" (put items in the correct sequence) or "buckets" (sort items into 2–4 named categories). Items are short phrases in inline markdown, 5–9 of them, all different. Return either {"mode":"order","prompt":"markdown","items":["in the correct order"],"why":"markdown: one or two sentences on the logic of the order"} or {"mode":"buckets","prompt":"markdown","buckets":[{"name":"inline markdown","items":["inline markdown"]}],"why":"markdown"}`,
  notebook: `a small data-exploration notebook in Python using numpy, pandas and/or matplotlib. Make your own small dataset in the setup code (seeded, no files or network). Each task asks the learner to compute or plot something and store it in a named variable; its check is hidden assert code that reads that variable. Return: {"intro":"markdown","setup":"code that creates the data","tasks":[{"ask":"markdown; name the variable to create","solution":"reference code for this task","check":"assert ..."}]} with 2–4 tasks`,
  trace: `an algorithm-tracing exercise. Write a short Python implementation (standard library only, under 30 lines) that runs on a small fixed input and calls trace(name=value, ...) after each meaningful step, recording 1–3 simple state variables (lists, numbers, strings; e.g. the array after each swap, or the queue and visited set as a list). Use 4–12 trace calls in total. The code must run the algorithm on the input at the top level (call the function; no __main__ guard), so trace() fires when the file is executed as is. trace() is provided by the runtime: do not define or import it. Then 2 multiple-choice questions on complexity or behavior. Return: {"brief":"markdown: the algorithm and what each traced variable means","code":"the implementation including the input and the trace() calls","questions":[{"ask":"markdown","choices":["markdown","markdown"],"answer":0,"why":""}]}`,
  interview: `a mock interview round on this concept, asked out loud one question at a time, by the kind of interviewer who would really ask it. If the concept is a recruiter or behavioral question, ask it the way interviewers actually do (the concept name is the core question) plus natural variations and follow-ups, conversationally. If it is a technical area, ask what an interviewer for this role would ask about it. Use what you know about the learner to make the questions specific to them; never assume facts about them they haven't given. Never ask the candidate about the interview process, its format or this practice; ask what the interviewer actually wants to learn about them. Return: {"role":"who is asking, e.g. Recruiter or Hiring manager","questions":[{"ask":"the question as spoken, inline markdown: one sentence, under 25 words, asking one thing","seconds":60,"strong":["3–5 things a strong answer does or covers"],"followup":"a probing follow-up to ask if the answer is weak, written out in full (no placeholders or brackets)"}]} with 2–4 questions; seconds is the target answer length (30–150)`,
  sim: `an interactive simulation the learner explores with sliders, then predict-and-check questions. "compute" is the BODY of a plain JavaScript function of one argument p (an object of the parameter values). It returns either bars, {"labels":[strings],"values":[finite numbers]} (at most 24 bars), or, when the quantity changes along a continuous axis (time, step, x), a line chart, {"kind":"line","labels":[x values],"series":[{"name":"","values":[finite numbers]}],"logy":false} (1-4 series, each with one value per label, at most 200 points; "logy": true draws a log scale and needs every value above 0). Use only Math and plain JS: no DOM, network, or globals. Return: {"intro":"one or two sentences, markdown","params":[{"name":"jsIdentifier","label":"","min":0,"max":1,"step":0.1,"value":0.5}],"compute":"...","chart":"what the chart shows","questions":[{"ask":"markdown: a prediction to make by moving a slider","answer":"markdown: what actually happens and why"}]} with 1–4 params and 2–4 questions`,
}

const ENV_NAMES = { explain: 'Explain it back', work: 'Work it out', steps: 'Step workspace', code: 'Code sandbox', drill: 'Retrieval drill', sim: 'Simulation', readcode: 'Read & debug', sort: 'Sort & sequence', notebook: 'Data notebook', trace: 'Algorithm tracer', interview: 'Interview room', absorb: 'Read & retain', ingest: 'Ingest pass' }

export function pastBlock(track, concept) {
  const past = track.log.filter((l) => l.conceptId === concept.id && l.env !== 'reps').slice(-3)
  if (!past.length) return ''
  const lines = past.map((l) => `- ${ENV_NAMES[l.env] ?? l.env}: ${l.score}/100${l.note ? `; went wrong: ${l.note}` : ''}`)
  return `Their earlier attempts at this concept:\n${lines.join('\n')}\nAim this exercise at what they got wrong, from a new angle; don't repeat an earlier exercise.\n`
}

// What every exercise carries, whoever writes it: the in-app generator
// (QUALITY), the pack writer (fromSolutionPrompt) and agents authoring over
// MCP (AUTHORING_QUALITY in schemas.js).
export const EXERCISE_RULES = [
  'Self-contained context: state every definition, value and assumption the task needs, so the learner never has to open the paper, lecture or source to do it.',
  'A worked example distinct from the task: one short solved case, with different values or a different case, in the brief, problem, intro, prompt or question; never the task itself solved. Flashcards, read-and-retain chunks and spoken interview questions skip it.',
  'A precise task: say exactly what to produce, naming the function, variable or quantity, its shape or units, and the form of the answer.',
  'A verifiable answer: one concrete result that the tests, checks, rubric or reference confirm.',
]
export const SOURCE_LINK = 'To point to the source, link a few words of the context inline, like [the original paper](url), using only a URL you were given. Never add a separate "Source:" or "Official source:" line.'
const bullets = (lines) => lines.map((l) => `- ${l}`).join('\n')

export const QUALITY = `Write it the way a senior practitioner in this field would, not a textbook:
- Test the part an expert knows matters: a failure mode, an edge case, a tradeoff, a "what happens if", not a definition.
- Every question or prompt asks one thing, in one or two short sentences. No preamble ("Suppose I hand you…", "Imagine that…"), no stacked questions, no restating what the learner can already see. Context and the worked example go before the ask as their own short paragraphs.
- Use concrete, specific values and situations over vague ones.
Every exercise has:
${bullets(EXERCISE_RULES)}
${SOURCE_LINK}`

// Figures stay in the source as ![caption](url) lines. Only an image the
// SOURCE itself holds survives in a generated step (keepSourceImages), so the
// note appears only when the part of the source the model sees has one.
export const FIGURE_NOTE = 'The SOURCE shows its figures as lines like ![caption](url). If one of them shows what this exercise is about, you may put that line in a Markdown field (a brief, problem, intro, excerpt or card) on a line of its own, with the URL copied exactly and a short caption of the figure in the brackets. Never write any other image link.'

export function exercisePrompt(env, concept, track, mode) {
  const level = concept.pL < 0.3 ? 'introductory' : concept.pL < 0.7 ? 'intermediate' : 'challenging'
  const source = sourceFor(track, concept)
  const figures = sourceImages(source?.slice(0, SOURCE_LIMIT)).size > 0
  return `Objective: "${track.objective}"
Concept: ${concept.name} (${concept.type}) — ${concept.summary}
${concept.quote ? `Supporting quote: "${concept.quote}"` : ''}
${sourceBlock(source)}${track.interview ? '' : contextBlock(track.context)}
${pastBlock(track, concept)}${mode === 'review' ? 'This is a short spaced review of a concept the learner already mastered.' : `Difficulty: ${level}.`}
${QUALITY}
Write ${SHAPES[env]}${figures ? `\n${FIGURE_NOTE}` : ''}`
}

export const gradeExplainPrompt = (exercise, answer) => `Question: ${exercise.question}
Rubric: ${JSON.stringify(exercise.rubric)}
Learner's answer: """${answer}"""
Grade strictly against the rubric, point by point, in the rubric's order. Return: {"score":0-100,"verdict":"one line","points":[{"met":true|false,"note":"short reason"}]}`

export const gradeInterviewPrompt = (question, strong, answer, target, took, resume = '') => `Mock interview question: ${question}
A strong answer: ${JSON.stringify(strong)}${resume ? `
THE CANDIDATE'S RESUME (what they have really done; never invent anything beyond it):
<<<
${resume.slice(0, 8000)}
>>>
Also judge the answer against the resume: say if it left out their strongest relevant experience from it, or said something the resume contradicts. Build "tighter" and "followup" from their real experience in it.` : ''}
Target length: ${target} seconds. The learner took ${took} seconds.
Their answer (spoken and transcribed, so ignore filler words and transcription slips): """${answer}"""
Grade it as the interviewer would: content, structure, specifics, and fit to the time.
"tighter" rewrites THEIR answer in their own voice and words, keeping only facts they actually said (never add facts about them), short enough to say in the target time.
Return: {"score":0-100,"verdict":"one line","weak":"the main weakness, one or two sentences","missing":["what a strong answer had that theirs didn't"],"tighter":"the tighter spoken version","followup":"the one probing question a real interviewer would ask next, built on what they actually said (use their specifics, written out in full; no placeholders or brackets)"}`

export const checkStepPrompt = (exercise, index, done, answer) => `Problem: ${exercise.problem}
Steps completed so far: ${JSON.stringify(done)}
Step ${index + 1} should produce: ${exercise.steps[index].expected}
Learner's step: """${answer}"""
Is the learner's step correct and equivalent in substance to the expected step? Accept different notation, wording, rounding, or a shorter answer that gives the key result; reject only if it is wrong or answers a different step. Return: {"ok":true|false,"feedback":"one sentence; if wrong, say what is off without giving the answer"}`

export const gradeWorkPrompt = (exercise, accepted, steps) => `Grade the learner's own attempt one step at a time, the way a coach grades each move of a chess game.
PROBLEM: ${exercise.problem}
REFERENCE SOLUTION (hidden from the learner; one valid route, accept any other correct route): ${exercise.reference.map((r, i) => `\n${i + 1}. ${r}`).join('')}
FINAL ANSWER: ${exercise.answer ?? ''}
STEPS ALREADY ACCEPTED: ${accepted.length ? accepted.map((a, i) => `\n${i + 1}. ${a}`).join('') : 'none'}
THE LEARNER'S NEW STEPS, continuing from there (numbered from 1): ${steps.map((t, i) => `\n${i + 1}. """${t}"""`).join('')}
Return exactly one entry in "steps" for each of the ${steps.length} new step${steps.length > 1 ? 's' : ''}, n from 1 to ${steps.length}, using only these six grades. Grade each new step: "brilliant" (correct and more insightful than needed), "good" (correct), "inaccuracy" (correct but sloppy, unjustified or roundabout), "mistake" (wrong, but the route can recover), "blunder" (wrong in a way that derails what follows). A step that only restates the problem is "good". Different notation, wording or rounding is fine.
"fork" is the number of the first new step graded mistake or blunder, or null if there is none.
If there is a fork: "hint" nudges toward fixing that step without giving it away; "fix" is the correct version of that step, continuing from the learner's own steps before it (not a jump to the reference's wording); "options" lists 2-4 plausible next steps at that point, including the right one, each with a verdict (best, ok or weak) and a few words on why, so the learner sees what an expert weighs there.
"complete" is true only when the accepted steps plus the correct new steps fully reach the final answer.
Return: {"steps":[{"n":1,"grade":"good","note":"one short line on what is good or what is off, without giving away the fix"}],"fork":null,"hint":"","fix":"","options":[{"step":"","verdict":"best","why":""}],"complete":false}`

export const checkReasonPrompt = (exercise, accepted, fix, reason) => `PROBLEM: ${exercise.problem}
STEPS SO FAR: ${accepted.map((a, i) => `\n${i + 1}. ${a}`).join('')}
THE NEXT STEP (shown to the learner after they got stuck): ${fix}
The learner explains in their own words why this is the right next step: """${reason}"""
Does their explanation show they understand why this step is right (not just restate it)? Be fair: short and informal is fine. Return: {"ok":true|false,"feedback":"one sentence: what they got, or what their reason misses"}`

export const fromSolutionPrompt = (x) => `Problem: ${x.title} (${x.difficulty}, ${x.section}). It is LeetCode's "${x.title}".
A correct reference solution, which the tests will be checked against:
\`\`\`python
${x.solution}
\`\`\`
Write a practice version of this problem as a Python coding exercise.
- "brief": the task in your own words, in markdown, with one small worked example of your own. Never copy LeetCode's statement or examples.
- "starter": self-contained Python the learner edits: the imports it needs (e.g. from typing import List, Optional), the ListNode or TreeNode class if the problem uses one (fields val/next, val/left/right), then class Solution with the reference's method signature and a pass body.
- "tests": 6–8 tests, each plain assert code calling Solution().<method>(...) on fresh inputs, covering edge cases. Build linked lists and trees inside the test from Python lists with a small helper you write in that test. When several answers are valid, assert on a canonical form (sorted, set, length).
Every exercise has:
${bullets(EXERCISE_RULES)}
${SOURCE_LINK}
Return: {"brief":"","starter":"","tests":[{"name":"short name","code":""}]}`
