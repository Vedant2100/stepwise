// Usage: URL=https://... CODE=... node scripts/warm.mjs
import { readFileSync } from 'node:fs'
import { loadPyodide } from 'pyodide'
import { parseJSON } from '../src/lib/llm.js'
import { validatePlan } from '../src/lib/plan.js'
import { envFor } from '../src/lib/planner.js'
import { VALID, VARIANTS } from '../src/lib/exercise.js'
import { exercisePrompt, planPrompt, system } from '../src/lib/prompts.js'
import { STARTERS, WARM_LEVELS, isLinkStarter } from '../src/lib/starters.js'
import { DEMOS, demoTrack } from '../src/lib/demos.js'
import { REPS_VARIANTS, normalizeReps, repsConcepts, repsPrompt } from '../src/lib/reps.js'
import { BKT } from '../src/lib/learner.js'
import { INTERVIEW_NOTE, TECHNICAL_NOTE, asInterview, interviewFormat, isInterview, seededPlan } from '../src/lib/interviews.js'
import { ingestPrompt } from '../src/lib/ingestion.js'
import { verifyNotebook, verifyReadCode, verifyTrace } from '../src/lib/verify.js'

const { URL, CODE = '' } = process.env
const read = (f) => readFileSync(new globalThis.URL(`../src/lib/${f}`, import.meta.url), 'utf8')
const [TESTS, RUN, CELL] = ['harness.py', 'harness_run.py', 'harness_cell.py'].map(read)
const py = await loadPyodide()
let calls = 0, stored = 0, cached = 0, failed = 0

async function pyRun(harness, vars, code) {
  await py.loadPackagesFromImports(code)
  for (const [k, v] of Object.entries(vars)) py.globals.set(k, v)
  return JSON.parse(py.runPython(harness))
}
const node = {
  runTests: (code, tests) => pyRun(TESTS, { USER: code, TESTS_JSON: JSON.stringify(tests) }, code),
  runCode: (code) => pyRun(RUN, { CODE: code }, code),
  runCell: (nb, code) => pyRun(CELL, { CODE: code, NB: nb, MODE: 'run' }, code),
  checkCell: (nb, code) => pyRun(CELL, { CODE: code, NB: nb, MODE: 'check' }, code),
  resetNotebook: (nb) => pyRun(CELL, { CODE: '', NB: nb, MODE: 'reset' }, ''),
}
async function verifyCode(x) {
  const r = await node.runTests(x.reference, x.tests)
  if (r.setup || r.tests.filter((t) => t.ok).length < 2) throw new Error('reference fails its tests')
}
const VERIFY = { code: verifyCode, readcode: (x) => verifyReadCode(x, node), trace: (x) => verifyTrace(x, node), notebook: (x) => verifyNotebook(x, node) }

async function ask(sys, prompt, share) {
  calls++
  const res = await fetch(`${URL}/api/llm`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-access-code': CODE },
    body: JSON.stringify({ system: sys, prompt, cache: share && { variant: share.variant, fresh: share.fresh }, long: Boolean(share?.long) }),
  })
  const data = await res.json()
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${data.error}`)
  data.cached ? cached++ : stored++
  return parseJSON(data.text)
}

async function warmExercise(env, concept, track) {
  for (const fresh of [false, true]) {
    try {
      const x = await ask(system(track), exercisePrompt(env, concept, track, 'learn'), { variant: concept.attempts % VARIANTS, fresh })
      if (!VALID[env](x)) throw new Error('incomplete')
      await VERIFY[env]?.(x)
      return
    } catch (e) {
      if (fresh || e.message.startsWith('HTTP')) { failed++; console.log(`  ! ${concept.name} [${env}]: ${e.message}`); return }
    }
  }
}

// Quick reps for a goal that was just started: every variant, so repeat sets are instant too.
async function warmReps(track) {
  const concepts = repsConcepts(track, Date.now())
  if (!concepts.length) return
  await Promise.all(Array.from({ length: REPS_VARIANTS }, async (_, variant) => {
    try {
      const x = await ask(system(track), repsPrompt(concepts), { variant })
      if (normalizeReps(x, concepts).length < 5) throw new Error('too few items')
    } catch (e) { failed++; console.log(`  ! reps v${variant}: ${e.message}`) }
  }))
}

for (const raw of STARTERS.filter((s) => DEMOS[s])) {
  console.log(`${raw}: hand-written; warming quick reps`)
  await warmReps(demoTrack(raw))
}

// Plans are built exactly as the app builds them (App.jsx learn/planFor), so the cache keys match.
for (const raw of STARTERS.filter((s) => !DEMOS[s] && !isLinkStarter(s))) {
  const objective = raw.replace(/\s+/g, ' ').trim()
  const interview = isInterview(objective) ? (interviewFormat(objective) ?? 'technical') : null
  let plan
  if (interview && interview !== 'technical') plan = seededPlan(interview, objective)
  else {
    plan = validatePlan(await ask(system({ source: '', context: '' }), planPrompt(objective, '', '') + (interview ? TECHNICAL_NOTE + INTERVIEW_NOTE : ''), { variant: 0 }), '')
    if (interview) plan = asInterview(plan, interview === 'technical')
  }
  const track = { objective, source: '', ...(interview && { interview }), ...plan }
  console.log(`${plan.title}: ${plan.concepts.length} concepts`)
  const jobs = plan.concepts.flatMap((c) => WARM_LEVELS.flatMap(({ pL, attempts }) => attempts.map((a) => () => warmExercise(envFor(c.type), { ...c, pL, attempts: a }, track))))
  for (let i = 0; i < jobs.length; i += 4) await Promise.all(jobs.slice(i, i + 4).map((j) => j()))
  await warmReps({ ...track, concepts: plan.concepts.map((c) => ({ ...c, pL: BKT.init, attempts: 0, misses: 0, review: null })) })
}
// The blog post climb: read the post the way the app does (api/ingest, first 15,000 characters), then
// its ideas, questions and bubbles, as IngestFlow asks for them.
for (const url of STARTERS.filter(isLinkStarter)) {
  try {
    const res = await fetch(`${URL}/api/ingest`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-access-code': CODE }, body: JSON.stringify({ url }) })
    const page = await res.json()
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${page.error}`)
    const out = await ask(system(), ingestPrompt(page.title, page.text.slice(0, 15_000)), { variant: 0, long: true })
    console.log(`${page.title}: ${out.ideas?.length ?? 0} ideas`)
  } catch (e) { failed++; console.log(`  ! ${url}: ${e.message}`) }
}

console.log(`\n${calls} requests: ${stored} newly stored, ${cached} already cached, ${failed} failed`)
if (failed > calls * 0.2) process.exit(1)
