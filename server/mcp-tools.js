import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, join, relative, resolve } from 'node:path'
import { z } from 'zod'
import { passagesFor, sections } from '../src/lib/book.js'
import { today } from '../src/lib/daily.js'
import { normalizeIngest } from '../src/lib/ingestion.js'
import { SHAPES, manyItem, normalizeMerge, normalizeWatch, okQ } from '../src/lib/many.js'
import { buildPrep, describePrep, encodeHandoff, normalizeHandoff } from '../src/lib/handoff.js'
import { seededPlan } from '../src/lib/interviews.js'
import { BKT, isMastered, recordAttempt } from '../src/lib/learner.js'
import { mergePlan } from '../src/lib/plan.js'
import { ENVIRONMENTS, envForConcept, nextReviewAt, nextStep } from '../src/lib/planner.js'
import { isGoal, isReading, readingItem } from '../src/lib/reading.js'
import { normalizeReps, recallCorrect } from '../src/lib/reps.js'
import { validateExercise } from '../src/lib/schemas.js'
import { copyClimb } from '../src/lib/share.js'
import { sameStep } from '../src/lib/stepcheck.js'
import { parseData, validTracks } from '../src/lib/storage.js'
import { normalizeGrading, workScore } from '../src/lib/work.js'
import { buildPack } from './pack.js'
import { handleShare, listClimbs } from './share.js'
import { load as loadAccount, save as saveAccount } from './sync.js'
import { editableFields, textOnlyChanges } from './textedit.js'

const SKIP_DIRS = new Set(['.git', 'node_modules', '.venv', 'venv', '__pycache__', 'dist', 'build', '.pytest_cache', '.mypy_cache', '.ruff_cache'])
const TEXT_EXT = /\.(py|md|markdown|json|toml|txt|ya?ml|cfg|ini|sh)$/i
const MAX_WALK_FILES = 2000
const MAX_FILE_BYTES = 2_000_000

const REP_ITEM = z.object({
  concept: z.string().min(1),
  kind: z.enum(['predict', 'why', 'bug', 'next', 'recall']),
  setup: z.string().optional(),
  prompt: z.string().min(1),
  options: z.array(z.string()).optional(),
  answer: z.number().int().optional(),
  accept: z.array(z.string()).optional(),
  why: z.string().optional(),
})

const READING_Q = z.object({
  setup: z.string().optional(),
  ask: z.string().min(1),
  options: z.array(z.string()).min(2),
  answer: z.number().int().min(0),
})

export function registerExtendedTools(server, ctx) {
  const { allowExec, allowWrite, baseUrl, share, store, user, STEP_INPUT, verifyAndBuild, verifyExercisePayload, packToTrack, jsonResult, writeJsonFile, assertSafeOrigin } = ctx

  const NO_LIBRARY = 'Sign in with Stepwise OAuth, or provide "library_path" (local stdio) or "session_cookie".'
  const lacksScope = (scope) => Boolean(user?.scope && !user.scope.includes(scope))
  const LIBRARY_INPUT = {
    library_path: z.string().optional().describe('Local Stepwise JSON library file (stdio only).'),
    session_cookie: z.string().optional().describe('Optional Stepwise session cookie ("sw_session=...") to use a synced account via /api/data.'),
    base_url: z.string().optional().describe('Stepwise server origin when using session_cookie.'),
  }

  // The climb a tool names: its id, or else its exact title when only one climb has it.
  const findTrack = (tracks, key) => {
    const byId = tracks.filter((t) => t.id === key)
    const found = byId.length ? byId : tracks.filter((t) => t.title === key)
    if (found.length === 1) return { track: found[0] }
    return { error: found.length ? `More than one climb is titled "${key}"; pass its id.` : `No climb with id or title "${key}".` }
  }

  // The learner's saved tracks, from a local library file (stdio), a synced
  // account via session_cookie, or the connected OAuth account, in that order.
  // Returns { tracks, account? } or { error, status? }.
  async function readLibrary({ library_path, session_cookie, base_url }) {
    if (library_path) {
      if (!allowWrite) return { error: 'library_path is only available on the local stdio MCP.' }
      try {
        return { tracks: parseData(readFileSync(resolve(library_path), 'utf8')).tracks }
      } catch (e) {
        return { error: `Could not read Stepwise library file: ${e.message}` }
      }
    }
    if (session_cookie) {
      const origin = String(base_url || baseUrl).replace(/\/+$/, '')
      const bad = await assertSafeOrigin(origin)
      if (bad) return { error: bad }
      try {
        const res = await fetch(`${origin}/api/data`, { headers: { cookie: session_cookie, 'user-agent': 'StepwiseMCP/1.0' }, signal: AbortSignal.timeout(15_000) })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) return { status: res.status, error: data.error || 'Could not load synced Stepwise account.' }
        if (!validTracks(data.tracks)) return { error: `${origin}/api/data did not return valid Stepwise data.` }
        return { tracks: data.tracks }
      } catch (e) {
        return { error: `Could not reach ${origin}/api/data: ${e.message}` }
      }
    }
    if (user) {
      if (lacksScope('stepwise:read')) return { error: 'OAuth token lacks stepwise:read scope.' }
      const saved = await loadAccount(store, user.userId)
      return { tracks: saved.tracks ?? [], account: { username: user.username, version: saved.version } }
    }
    return { error: NO_LIBRARY }
  }

  // Applies edit(tracks) to the same three places and saves the result. edit
  // returns { error } to save nothing, or { tracks, ... }. Returns { error,
  // status? } when the library can't be read or written, else { res, extra }.
  async function editLibrary({ library_path, session_cookie, base_url }, edit) {
    if (library_path) {
      if (!allowWrite) return { error: 'library_path is only supported on the local stdio MCP.' }
      const abs = resolve(library_path)
      if (!existsSync(abs)) return { error: `No library file at ${abs}.` }
      let lib
      try {
        const text = readFileSync(abs, 'utf8')
        parseData(text)
        lib = JSON.parse(text)
      } catch (e) {
        return { error: `library_path is not valid Stepwise JSON: ${e.message}` }
      }
      const res = await edit(lib.tracks)
      if (res.error) return { res }
      const saved = writeJsonFile(abs, { ...lib, tracks: res.tracks })
      return { res, extra: { savedTo: saved.savedTo } }
    }
    if (session_cookie) {
      const origin = String(base_url || baseUrl).replace(/\/+$/, '')
      const bad = await assertSafeOrigin(origin)
      if (bad) return { error: bad }
      try {
        const getRes = await fetch(`${origin}/api/data`, { headers: { cookie: session_cookie, 'user-agent': 'StepwiseMCP/1.0' }, signal: AbortSignal.timeout(15_000) })
        const cur = await getRes.json().catch(() => ({}))
        if (!getRes.ok) return { status: getRes.status, error: cur.error || 'Could not fetch synced account data.' }
        const res = await edit(cur.tracks ?? [])
        if (res.error) return { res }
        const putRes = await fetch(`${origin}/api/data`, {
          method: 'PUT',
          headers: { 'content-type': 'application/json', cookie: session_cookie, 'user-agent': 'StepwiseMCP/1.0' },
          body: JSON.stringify({ version: cur.version ?? 0, tracks: res.tracks, deleted: cur.deleted ?? [], ...(cur.prefs ? { prefs: cur.prefs } : {}) }),
          signal: AbortSignal.timeout(15_000),
        })
        const saved = await putRes.json().catch(() => ({}))
        if (!putRes.ok) return { status: putRes.status, error: saved.error || 'Could not save synced account data.' }
        return { res, extra: { version: saved.version } }
      } catch (e) {
        return { error: `Could not sync with ${origin}/api/data: ${e.message}` }
      }
    }
    if (user) {
      if (lacksScope('stepwise:write')) return { error: 'OAuth token lacks stepwise:write scope.' }
      let cur = await loadAccount(store, user.userId)
      for (let attempt = 0; attempt < 2; attempt++) {
        const res = await edit(cur.tracks ?? [])
        if (res.error) return { res }
        const saved = await saveAccount(store, user.userId, { version: cur.version ?? 0, tracks: res.tracks, deleted: cur.deleted ?? [], ...(cur.prefs ? { prefs: cur.prefs } : {}) })
        if (saved.status === 200) return { res, extra: { account: user.username, version: saved.data.version } }
        if (saved.status !== 409) return { status: saved.status, error: saved.data?.error || 'Could not save to Stepwise account.' }
        cur = saved.data
      }
      return { status: 409, error: 'Account was updated simultaneously; retry the change.' }
    }
    return { error: NO_LIBRARY }
  }
  const libraryFailed = (out) => jsonResult({ ok: false, ...(out.status ? { status: out.status } : {}), error: out.error }, true)

  server.registerTool(
    'whoami',
    {
      annotations: { readOnlyHint: true, openWorldHint: false, destructiveHint: false },
      title: 'Check Stepwise Account Connection',
      description: 'Check whether this MCP connection is signed into a Stepwise account via OAuth and whether direct library read/write sync is active.',
      inputSchema: {},
    },
    async () => jsonResult({
      authenticated: Boolean(user),
      username: user?.username ?? null,
      scope: user?.scope ?? null,
      canReadAccount: Boolean(user && (!user.scope || user.scope.includes('stepwise:read'))),
      canWriteAccount: Boolean(user && (!user.scope || user.scope.includes('stepwise:write'))),
      storage: store.kind,
    }),
  )

  server.registerTool(
    'build_reading_item',
    {
      annotations: { readOnlyHint: !allowWrite, openWorldHint: false, destructiveHint: allowWrite },
      title: 'Build Stepwise Reading Item',
      description: 'Turn a post, paper, or article into a verified Stepwise Reading Inbox item (folded reader with exact-substring excerpt/highlight checks, glosses, idea-flow graph, and predict/recall questions) ready for Settings -> Import JSON.',
      inputSchema: {
        title: z.string().min(1).describe('Short title of the post or paper.'),
        url: z.string().optional().describe('Optional source URL.'),
        text: z.string().min(30).describe('Full source text of the post or article.'),
        ideas: z.array(z.object({
          name: z.string().min(1),
          excerpt: z.string().min(20).describe('1-3 consecutive sentences copied verbatim from text.'),
          takeaway: z.string().min(1),
          gloss: z.string().optional(),
          predict: READING_Q,
          recall: READING_Q,
        })).min(1).max(7).describe('Key ideas in reading order with verbatim excerpts and predict/recall MCQs.'),
        flow: z.array(z.object({ from: z.number().int().min(0), to: z.number().int().min(0), label: z.string() })).optional().describe('Directed idea links by 0-based index into ideas.'),
        highlights: z.array(z.union([z.string(), z.object({ text: z.string(), gloss: z.string().optional() })])).optional().describe('Up to 8 additional verbatim sentences worth skimming.'),
        output_path: z.string().optional().describe('Optional local file path to save the Stepwise import JSON (stdio only).'),
      },
    },
    async ({ title, url = '', text, ideas, flow = [], highlights = [], output_path }) => {
      const normalized = normalizeIngest({ title, ideas, flow, highlights }, text, () => 0.5)
      if (!normalized.ideas.length) {
        return jsonResult({
          ok: false,
          error: 'No ideas matched the source text. Every idea.excerpt must be >20 characters and copied verbatim from text, with valid predict and recall questions.',
        }, true)
      }
      const item = readingItem({ title: normalized.title || title, url, text, ...normalized })
      if (!validTracks([item])) return jsonResult({ ok: false, error: 'Constructed reading item failed Stepwise validTracks check.' }, true)
      const importJson = { tracks: [item] }
      const saved = writeJsonFile(output_path, importJson)
      return jsonResult({
        ok: true,
        stats: {
          keptIdeas: normalized.ideas.length,
          droppedIdeas: ideas.length - normalized.ideas.length,
          keptHighlights: normalized.highlights.length,
          flowLinks: normalized.flow.length,
        },
        ...(saved.savedTo ? { savedTo: saved.savedTo } : {}),
        ...(saved.warning ? { warnings: [saved.warning] } : {}),
        instructions: 'Import this JSON in Stepwise via Settings -> Your data -> Import JSON. It will appear under Reading.',
        importJson,
      })
    },
  )

  server.registerTool(
    'build_post_video',
    {
      annotations: { readOnlyHint: !allowWrite, openWorldHint: false, destructiveHint: allowWrite },
      title: 'Build Stepwise Illustrated Video from Posts',
      description: 'Turn several posts you have read into a Stepwise illustrated video: the merged ideas, each tied to quotes from its posts, and a script of scenes, each a picture brief plus a diagram that builds step by step while a narrator reads each step. Stepwise draws the pictures and reads the script aloud in the app. Returns JSON for Settings -> Import JSON; it appears under Reading and opens as the video, followed by a worked example and recall checks a day and a week later.',
      inputSchema: {
        posts: z.array(z.object({
          title: z.string().min(1),
          url: z.string().optional(),
          text: z.string().optional().describe('Full text of the post. When given, every quote from this post must appear in it (spacing aside), or that quote is dropped.'),
        })).min(1).max(12).describe('The posts, in order. Ideas and steps refer to them by 0-based index.'),
        theme: z.string().optional().describe('What the posts are about, in 3-6 words.'),
        threads: z.array(z.object({ name: z.string().min(1), link: z.string().optional() })).max(6).optional().describe('Groups of ideas, each a scene of the video.'),
        ideas: z.array(z.object({
          claim: z.string().min(1).describe('The idea in one sentence, as its quotes support it.'),
          thread: z.number().int().min(0).optional().describe('0-based index into threads.'),
          sources: z.array(z.object({ post: z.number().int().min(0), quote: z.string().min(10).describe('A line copied verbatim from that post.') })).min(1),
          check: READING_Q.describe('A recall question asked a day and a week later.'),
        })).min(1).max(12).describe('The ideas in teaching order. They get the ids k0, k1, ... in this order; the video refers to them by these ids.'),
        video: z.object({
          open: z.string().optional().describe('What the narrator says first, at most 26 words.'),
          close: z.string().optional().describe('What the narrator says last, at most 26 words.'),
          scenes: z.array(z.object({
            title: z.string().min(1),
            picture: z.string().optional().describe('One sentence: a concrete visual metaphor for the scene, no writing, letters, numbers, screens or charts in it.'),
            ideas: z.array(z.string()).optional().describe('Idea ids the scene covers, like k0.'),
            kind: z.enum(['flow', 'trend']),
            nodes: z.array(z.object({ id: z.string(), label: z.string().describe('At most 3 short words.'), row: z.number().int().min(0).max(3), col: z.number().int().min(0).max(2) })).optional().describe('flow only: 2 to 6 boxes, one per cell.'),
            edges: z.array(z.object({ id: z.string(), from: z.string(), to: z.string(), label: z.string().optional() })).optional().describe('flow only: arrows between boxes.'),
            x: z.string().optional().describe('trend only: x axis name.'),
            y: z.string().optional().describe('trend only: y axis name.'),
            lines: z.array(z.object({ id: z.string(), label: z.string(), shape: z.enum(SHAPES) })).optional().describe('trend only: 1 to 3 lines; the id "cross" marks where two cross.'),
            steps: z.array(z.object({ says: z.string().min(1).describe('At most 22 words, read aloud.'), show: z.array(z.string()).describe('Ids of the parts that appear at this step.'), idea: z.string().optional() })).min(2).max(6),
          })).min(1).max(8),
        }),
        output_path: z.string().optional().describe('Optional local file path to save the Stepwise import JSON (stdio only).'),
      },
    },
    async ({ posts, theme = '', threads = [], ideas, video, output_path }) => {
      const flat = (t) => String(t ?? '').replace(/\s+/g, ' ').trim().toLowerCase()
      const texts = posts.map((p) => (p.text ? flat(p.text) : null))
      const claims = []
      const dropped = []
      const raw = {
        theme,
        threads,
        ideas: ideas.map((x, i) => ({
          claim: x.claim,
          thread: x.thread,
          status: 'new',
          check: x.check,
          from: x.sources.flatMap((s, j) => {
            const ok = s.post < posts.length && (texts[s.post] === null || texts[s.post].includes(flat(s.quote)))
            if (!ok) { dropped.push(`idea ${i}, quote ${j}`); return [] }
            claims.push({ id: `c${i}.${j}`, post: s.post, quote: s.quote })
            return [`c${i}.${j}`]
          }),
        })),
      }
      // Only ideas that will be kept go in, so their ids stay in step with the caller's.
      const keep = raw.ideas.map((x, i) => (String(x.claim).trim() && x.from.length && okQ(x.check) ? i : -1)).filter((i) => i >= 0)
      const merged = normalizeMerge({ ...raw, ideas: keep.map((i) => raw.ideas[i]) }, claims, posts.length)
      const rename = new Map(keep.map((orig, n) => [`k${orig}`, `k${n}`]))
      const fix = (id) => rename.get(id) ?? null
      const script = {
        open: video.open,
        close: video.close,
        scenes: video.scenes.map((sc) => ({ ...sc, ideas: (sc.ideas ?? []).map(fix).filter(Boolean), steps: sc.steps.map((st) => ({ ...st, idea: st.idea ? fix(st.idea) : undefined })) })),
      }
      const watch = normalizeWatch(script, merged.ideas)
      if (!merged.ideas.length || !watch.scenes.length) {
        return jsonResult({
          ok: false,
          error: !merged.ideas.length
            ? 'No ideas kept. Each idea needs a claim, at least one quote found in its post, and a recall check with 2-5 options.'
            : 'No scenes kept. A flow scene needs 2+ boxes with unique ids, each in its own cell; a trend scene needs 1+ lines with a shape; every scene needs 2+ steps that say something.',
          droppedQuotes: dropped,
        }, true)
      }
      const item = manyItem({ posts, theme: merged.theme, ideas: merged.ideas, threads: merged.threads, aside: [], tensions: [], mode: 'watch', work: { ...watch, seen: 0, pictures: [] } })
      if (!validTracks([item])) return jsonResult({ ok: false, error: 'Constructed session failed the Stepwise validTracks check.' }, true)
      const importJson = { tracks: [item] }
      const saved = writeJsonFile(output_path, importJson)
      return jsonResult({
        ok: true,
        stats: { keptIdeas: merged.ideas.length, droppedIdeas: ideas.length - merged.ideas.length, droppedQuotes: dropped, scenes: watch.scenes.length, droppedScenes: video.scenes.length - watch.scenes.length, ideasNotInVideo: watch.missing.length },
        ...(saved.savedTo ? { savedTo: saved.savedTo } : {}),
        ...(saved.warning ? { warnings: [saved.warning] } : {}),
        instructions: 'Import this JSON in Stepwise via Settings -> Your data -> Import JSON. It appears under Reading and opens as the illustrated video.',
        importJson,
      })
    },
  )

  server.registerTool(
    'build_interview_climb',
    {
      annotations: { readOnlyHint: !allowWrite, openWorldHint: false, destructiveHint: allowWrite },
      title: 'Build Stepwise Interview Climb',
      description: 'Build a Stepwise Interview Room climb (recruiter, behavioral, or technical) with optional candidate resume/JD context attached for resume-grounded grading. Uses Stepwise’s built-in templates when steps are omitted for recruiter or behavioral rounds.',
      inputSchema: {
        format: z.enum(['recruiter', 'behavioral', 'technical']).describe('Interview round type.'),
        objective: z.string().min(1).describe('Target role / interview objective, e.g. "Robotics field engineer recruiter screen".'),
        title: z.string().optional().describe('Optional custom title.'),
        context: z.string().optional().describe('Candidate resume and/or job description text used to ground interview feedback.'),
        steps: z.array(STEP_INPUT).min(1).max(30).optional().describe('Optional custom seeded steps (required for technical rounds; optional for recruiter/behavioral).'),
        verify: z.boolean().optional().describe('Verify custom steps (default true).'),
        output_path: z.string().optional().describe('Optional local file path to save the Stepwise import JSON (stdio only).'),
      },
    },
    async ({ format, objective, title, context = '', steps, verify = true, output_path }) => {
      let track
      let warnings = []
      let verification = null

      if (steps?.length) {
        const built = await verifyAndBuild({ title: title || objective, objective, steps, verify, allowExec })
        if (!built.ok) return jsonResult({ ok: false, errors: built.errors, warnings: built.warnings, verification: built.verification }, true)
        track = { ...built.track, interview: format, ...(context.trim() ? { context: context.slice(0, 15_000) } : {}) }
        warnings = built.warnings
        verification = built.verification
      } else {
        if (format === 'technical') {
          return jsonResult({ ok: false, error: 'Technical interview climbs require explicit "steps" (coding, debugging, architecture, and/or spoken interview steps).' }, true)
        }
        const plan = seededPlan(format, objective)
        track = {
          id: crypto.randomUUID(),
          objective: objective.trim(),
          title: (title || plan.title).trim(),
          source: '',
          interview: format,
          ...(context.trim() ? { context: context.slice(0, 15_000) } : {}),
          concepts: plan.concepts,
          log: [],
          createdAt: Date.now(),
        }
      }

      if (!validTracks([track])) return jsonResult({ ok: false, error: 'Constructed interview climb failed Stepwise validTracks check.' }, true)
      const importJson = { tracks: [track] }
      const saved = writeJsonFile(output_path, importJson)
      if (saved.warning) warnings.push(saved.warning)
      return jsonResult({
        ok: true,
        summary: { title: track.title, format, steps: track.concepts.length, hasContext: Boolean(track.context), seededSteps: Object.keys(track.seeded ?? {}).length },
        ...(saved.savedTo ? { savedTo: saved.savedTo } : {}),
        warnings,
        ...(verification ? { verification } : {}),
        instructions: 'Import this JSON in Stepwise via Settings -> Your data -> Import JSON.',
        importJson,
      })
    },
  )

  server.registerTool(
    'build_role_prep',
    {
      annotations: { readOnlyHint: !allowWrite, openWorldHint: false, destructiveHint: allowWrite },
      title: 'Build Stepwise Role Prep',
      description: 'Turn one role someone is applying for (from an application tracker or placement portal) into Stepwise climbs: one that closes the skill gaps, required skills first, and, when an interview stage is given, one that practices that round, graded against the role and the candidate\'s verified facts. Invalid packages are refused with the reason. No model call. Returns import JSON and a #prep= fragment that opens the same package in local Stepwise (npx getstepwise). Format: docs/handoff.md.',
      inputSchema: {
        role: z.object({
          title: z.string().min(1),
          company: z.string().optional(),
          summary: z.string().optional().describe('Role summary or posting text.'),
          brief: z.string().optional().describe('Short note about the company.'),
        }),
        skills: z.array(z.object({
          name: z.string().min(1),
          required: z.boolean().describe('True for required, false for preferred.'),
          evidenced: z.boolean().describe('True when the candidate\'s record already shows it.'),
        })).max(40).optional(),
        facts: z.array(z.string()).max(60).optional().describe('The candidate\'s verified facts; interview grading treats only these as claims about the candidate.'),
        interview: z.object({ stage: z.enum(['recruiter', 'behavioral', 'technical']) }).optional().describe('The interview round to practice. Leave out for the skill gaps only.'),
        source: z.string().optional().describe('Name of the sending app, shown to the learner.'),
        local_only: z.boolean().optional().describe('True (the default) means only Stepwise on the learner\'s own computer opens the #prep= link.'),
        output_path: z.string().optional().describe('Optional local file path to save the Stepwise import JSON (stdio only).'),
      },
    },
    async ({ role, skills, facts, interview, source, local_only, output_path }) => {
      const got = normalizeHandoff({ v: 1, role, skills, facts, interview, source, localOnly: local_only })
      if (!got.ok) return jsonResult({ ok: false, error: got.error }, true)
      const tracks = buildPrep(got.handoff)
      if (!validTracks(tracks)) return jsonResult({ ok: false, error: 'Constructed climbs failed Stepwise validTracks check.' }, true)
      const importJson = { tracks }
      const saved = writeJsonFile(output_path, importJson)
      return jsonResult({
        ok: true,
        summary: describePrep(got.handoff, tracks),
        fragment: encodeHandoff(got.handoff),
        ...(saved.savedTo ? { savedTo: saved.savedTo } : {}),
        warnings: saved.warning ? [saved.warning] : [],
        instructions: 'Open local Stepwise with the fragment appended (for example http://127.0.0.1:5199/ + fragment), run `npx getstepwise prep role.json`, or import this JSON via Settings -> Your data -> Import JSON.',
        importJson,
      })
    },
  )

  server.registerTool(
    'build_quick_reps',
    {
      annotations: { readOnlyHint: !allowWrite, openWorldHint: false, destructiveHint: allowWrite },
      title: 'Build Verified Quick Reps',
      description: 'Validate and normalize 10-second Quick Reps (predict, why, bug, next, recall) against Stepwise’s normalizeReps rules, and optionally attach them as track.seededReps so Quick Reps launch immediately.',
      inputSchema: {
        concepts: z.array(z.object({ id: z.string().min(1), name: z.string().optional() })).optional().describe('Concept list whose IDs items[].concept must reference (optional if track is provided).'),
        items: z.array(REP_ITEM).min(1).max(20).describe('Up to 10 Quick Rep items (kept in order up to Stepwise’s set size of 10).'),
        track: z.record(z.string(), z.unknown()).optional().describe('Optional Stepwise track to attach seededReps to.'),
        output_path: z.string().optional().describe('Optional local file path to save the updated track import JSON (stdio only, requires track).'),
      },
    },
    async ({ concepts, items, track, output_path }) => {
      if (track && !validTracks([track])) return jsonResult({ ok: false, error: 'Provided track does not satisfy Stepwise validTracks format.' }, true)
      const conceptList = track ? track.concepts : concepts
      if (!Array.isArray(conceptList) || !conceptList.length) {
        return jsonResult({ ok: false, error: 'Provide either "track" or a non-empty "concepts" array with concept ids.' }, true)
      }
      const normalized = normalizeReps({ items }, conceptList, () => 0.5)
      if (!normalized.length) {
        return jsonResult({
          ok: false,
          error: 'No Quick Rep items passed validation. Ensure each concept matches an id in concepts, tap items have 2-4 options with valid answer index, and recall items have non-empty accept strings.',
        }, true)
      }
      if (!track) return jsonResult({ ok: true, count: normalized.length, dropped: items.length - normalized.length, items: normalized })

      const updated = { ...track, seededReps: normalized }
      const importJson = { tracks: [updated] }
      const saved = writeJsonFile(output_path, importJson)
      return jsonResult({
        ok: true,
        count: normalized.length,
        dropped: items.length - normalized.length,
        items: normalized,
        ...(saved.savedTo ? { savedTo: saved.savedTo } : {}),
        ...(saved.warning ? { warnings: [saved.warning] } : {}),
        importJson,
      })
    },
  )

  server.registerTool(
    'list_public_climbs',
    {
      annotations: { readOnlyHint: true, openWorldHint: true, destructiveHint: false },
      title: 'Browse Published Stepwise Climbs',
      description: 'Search and list climbs published to the Stepwise Climbs directory so agents can discover existing climbs before creating duplicates or pick one to inspect/remix.',
      inputSchema: {
        query: z.string().optional().describe('Optional case-insensitive filter matched against title and objective.'),
        limit: z.number().int().min(1).max(100).optional().describe('Maximum results to return (default 20).'),
        base_url: z.string().optional().describe('Stepwise instance origin (defaults to configured site).'),
      },
    },
    async ({ query = '', limit = 20, base_url }) => {
      const origin = String(base_url || baseUrl).replace(/\/+$/, '')
      let climbs
      if (share && !base_url) {
        climbs = await listClimbs(store)
      } else {
        const bad = await assertSafeOrigin(origin)
        if (bad) return jsonResult({ ok: false, error: bad }, true)
        try {
          const res = await fetch(`${origin}/api/share?list=1`, { headers: { 'user-agent': 'StepwiseMCP/1.0' }, signal: AbortSignal.timeout(15_000) })
          const data = await res.json().catch(() => ({}))
          if (!res.ok) return jsonResult({ ok: false, error: data.error || `HTTP ${res.status} fetching climbs list.` }, true)
          climbs = Array.isArray(data.climbs) ? data.climbs : []
        } catch (e) {
          return jsonResult({ ok: false, error: `Could not reach ${origin}/api/share: ${e.message}` }, true)
        }
      }
      const q = query.trim().toLowerCase()
      const filtered = q ? climbs.filter((c) => `${c.title} ${c.objective}`.toLowerCase().includes(q)) : climbs
      return jsonResult({
        ok: true,
        total: filtered.length,
        climbs: filtered.slice(0, limit).map((c) => ({ ...c, url: `${origin}/c/${c.id}` })),
      })
    },
  )

  server.registerTool(
    'get_shared_climb',
    {
      annotations: { readOnlyHint: true, openWorldHint: true, destructiveHint: false },
      title: 'Fetch Shared Stepwise Climb',
      description: 'Fetch a shared Stepwise climb by its 10-character ID or full /c/<id> URL, returning its concepts, any seeded exercises/reps, and a ready-to-remix Stepwise import JSON.',
      inputSchema: {
        id_or_url: z.string().min(1).describe('10-character share ID or full Stepwise /c/<id> URL.'),
        base_url: z.string().optional().describe('Stepwise instance origin (inferred from id_or_url if a full URL is given).'),
      },
    },
    async ({ id_or_url, base_url }) => {
      const raw = id_or_url.trim()
      const urlMatch = raw.match(/^(https?:\/\/[^/]+)\/c\/([A-Za-z0-9]{10})\/?$/)
      const id = urlMatch ? urlMatch[2] : /^[A-Za-z0-9]{10}$/.test(raw) ? raw : null
      if (!id) return jsonResult({ ok: false, error: 'Expected a 10-character share ID or a /c/<id> Stepwise URL.' }, true)
      const origin = String(base_url || urlMatch?.[1] || baseUrl).replace(/\/+$/, '')

      let snap
      if (share && !base_url && !urlMatch) {
        const res = await handleShare({ method: 'GET', query: { id } }, store)
        if (res.status !== 200) return jsonResult({ ok: false, status: res.status, error: res.data?.error || 'Climb not found.' }, true)
        snap = res.data
      } else {
        const bad = await assertSafeOrigin(origin)
        if (bad) return jsonResult({ ok: false, error: bad }, true)
        try {
          const res = await fetch(`${origin}/api/share?id=${id}`, { headers: { 'user-agent': 'StepwiseMCP/1.0' }, signal: AbortSignal.timeout(15_000) })
          const data = await res.json().catch(() => ({}))
          if (!res.ok) return jsonResult({ ok: false, status: res.status, error: data.error || 'Climb not found.' }, true)
          snap = data
        } catch (e) {
          return jsonResult({ ok: false, error: `Could not reach ${origin}/api/share: ${e.message}` }, true)
        }
      }

      const copied = copyClimb({ ...snap, id })
      return jsonResult({
        ok: true,
        id,
        url: `${origin}/c/${id}`,
        seededCount: Object.keys(snap.seeded ?? {}).length,
        seededRepsCount: snap.seededReps?.length ?? 0,
        climb: snap,
        importJson: { tracks: [copied] },
      })
    },
  )

  server.registerTool(
    'get_learner_progress',
    {
      annotations: { readOnlyHint: true, openWorldHint: true, destructiveHint: false },
      title: 'Analyze Learner Progress & Due Reviews',
      description: 'Inspect a learner’s Stepwise tracks — automatically from the connected Stepwise OAuth account when signed in, or from inline tracks, a local export JSON file on stdio, or a session cookie — returning daily streak, due SM-2 reviews, next unlocked steps, and logged weak spots.',
      inputSchema: {
        tracks: z.array(z.record(z.string(), z.unknown())).optional().describe('Stepwise tracks array passed directly (optional when signed in via OAuth).'),
        library_path: z.string().optional().describe('Local Stepwise JSON export file path (stdio only).'),
        session_cookie: z.string().optional().describe('Optional Stepwise session cookie (e.g. "sw_session=...") to read synced account data via /api/data.'),
        base_url: z.string().optional().describe('Stepwise server origin when using session_cookie.'),
        now: z.number().optional().describe('Optional epoch ms timestamp for review due checks (defaults to Date.now()).'),
      },
    },
    async ({ tracks, library_path, session_cookie, base_url, now = Date.now() }) => {
      let list = tracks
      let account = null
      if (!list && (library_path || session_cookie || user)) {
        const got = await readLibrary({ library_path, session_cookie, base_url })
        if (got.error) return libraryFailed(got)
        list = got.tracks
        account = got.account ?? null
      }

      if (!Array.isArray(list) || !validTracks(list)) {
        return jsonResult({ ok: false, error: 'Sign in with Stepwise OAuth, or provide a valid "tracks" array, a local "library_path", or a "session_cookie".' }, true)
      }

      const goals = list.filter(isGoal)
      const readings = list.filter(isReading)
      const daily = today(goals, now)
      const summary = goals.map((t) => {
        const step = nextStep(t.concepts, now)
        const mastered = t.concepts.filter(isMastered).length
        const dueReviews = t.concepts.filter((c) => c.review && c.review.due <= now).map((c) => ({ id: c.id, name: c.name, due: c.review.due }))
        const weakSpots = t.concepts
          .filter((c) => (c.misses ?? 0) > 0 || t.log.some((l) => l.conceptId === c.id && l.score < 70))
          .map((c) => ({
            id: c.id,
            name: c.name,
            env: envForConcept(c, t),
            pL: Math.round(c.pL * 100) / 100,
            misses: c.misses ?? 0,
            recentNotes: t.log.filter((l) => l.conceptId === c.id && l.note).slice(-2).map((l) => l.note),
          }))
        return {
          id: t.id,
          title: t.title,
          objective: t.objective,
          mastered,
          total: t.concepts.length,
          nextStep: step ? { id: step.concept.id, name: step.concept.name, env: envForConcept(step.concept, t), mode: step.mode } : null,
          nextReviewAt: nextReviewAt(t.concepts),
          dueReviews,
          weakSpots,
        }
      })

      return jsonResult({ ok: true, ...(account ? { account } : {}), daily, goalCount: goals.length, readingCount: readings.length, tracks: summary })
    },
  )

  server.registerTool(
    'save_climb_to_library',
    {
      annotations: { readOnlyHint: false, openWorldHint: true, destructiveHint: true },
      title: 'Save or Merge Climb into Stepwise Library',
      description: 'Add a validated climb, interview, or reading item (or merge revised steps via mergePlan, preserving existing mastery) directly into the connected Stepwise OAuth account, a local Stepwise JSON library file (stdio), or a synced account via session_cookie.',
      inputSchema: {
        track: z.record(z.string(), z.unknown()).optional().describe('Pre-built Stepwise track object (climb, interview, or reading item).'),
        title: z.string().optional().describe('Climb title (when passing steps directly).'),
        objective: z.string().optional().describe('Learning objective (when passing steps directly).'),
        steps: z.array(STEP_INPUT).min(1).max(30).optional().describe('Steps to verify, build, and save.'),
        mode: z.enum(['add', 'merge']).optional().describe('"merge" (default) updates an existing climb with matching id/title/objective while keeping progress; "add" always appends.'),
        library_path: z.string().optional().describe('Local Stepwise JSON library file to update (stdio only).'),
        session_cookie: z.string().optional().describe('Optional Stepwise session cookie ("sw_session=...") to sync via /api/data.'),
        base_url: z.string().optional().describe('Stepwise server origin when using session_cookie.'),
      },
    },
    async ({ track, title, objective, steps, mode = 'merge', library_path, session_cookie, base_url }) => {
      if (!library_path && !session_cookie && !user) {
        return jsonResult({ ok: false, error: 'Sign in with Stepwise OAuth, or provide "library_path" (local stdio) or "session_cookie".' }, true)
      }
      let target = track
      let warnings = []
      if (!target) {
        if (!title || !objective || !steps?.length) return jsonResult({ ok: false, error: 'Provide either "track" or "title", "objective", and "steps".' }, true)
        const built = await verifyAndBuild({ title, objective, steps, verify: true, allowExec })
        if (!built.ok) return jsonResult({ ok: false, errors: built.errors, warnings: built.warnings, verification: built.verification }, true)
        target = built.track
        warnings = built.warnings
      } else if (!validTracks([target])) {
        return jsonResult({ ok: false, error: 'Provided track does not satisfy Stepwise validTracks format.' }, true)
      }

      const mergeInto = (existingTracks) => {
        const norm = (s = '') => s.toLowerCase().replace(/\s+/g, ' ').trim()
        const idx = mode === 'merge'
          ? existingTracks.findIndex((t) => t.id === target.id || (norm(t.title) === norm(target.title) && norm(t.objective) === norm(target.objective)))
          : -1
        if (idx < 0) return { action: 'added', tracks: [target, ...existingTracks], trackId: target.id }
        const prev = existingTracks[idx]
        const merged = {
          ...prev,
          title: target.title,
          objective: target.objective,
          ...(target.source ? { source: target.source } : {}),
          concepts: mergePlan(prev.concepts, target.concepts),
          ...(prev.seeded || target.seeded ? { seeded: { ...(prev.seeded ?? {}), ...(target.seeded ?? {}) } } : {}),
          ...(target.seededReps ? { seededReps: target.seededReps } : {}),
          updatedAt: Date.now(),
        }
        const nextTracks = existingTracks.map((t, i) => (i === idx ? merged : t))
        return { action: 'merged', tracks: nextTracks, trackId: merged.id }
      }

      if (!library_path && !session_cookie && user) {
        if (user.scope && !user.scope.includes('stepwise:write')) {
          return jsonResult({ ok: false, error: 'OAuth token lacks stepwise:write scope.' }, true)
        }
        let cur = await loadAccount(store, user.userId)
        for (let attempt = 0; attempt < 2; attempt++) {
          const res = mergeInto(cur.tracks ?? [])
          const saved = await saveAccount(store, user.userId, {
            version: cur.version ?? 0,
            tracks: res.tracks,
            deleted: cur.deleted ?? [],
            ...(cur.prefs ? { prefs: cur.prefs } : {}),
          })
          if (saved.status === 200) {
            return jsonResult({ ok: true, account: user.username, action: res.action, trackId: res.trackId, version: saved.data.version, totalTracks: res.tracks.length, warnings })
          }
          if (saved.status !== 409) {
            return jsonResult({ ok: false, status: saved.status, error: saved.data?.error || 'Could not save to Stepwise account.' }, true)
          }
          cur = saved.data
        }
        return jsonResult({ ok: false, status: 409, error: 'Account was updated simultaneously; retry saving.' }, true)
      }

      if (library_path) {
        if (!allowWrite) return jsonResult({ ok: false, error: 'library_path is only supported on the local stdio MCP.' }, true)
        const abs = resolve(library_path)
        let existing = []
        if (existsSync(abs)) {
          try {
            existing = parseData(readFileSync(abs, 'utf8')).tracks
          } catch (e) {
            return jsonResult({ ok: false, error: `Existing library_path is not valid Stepwise JSON: ${e.message}` }, true)
          }
        }
        const res = mergeInto(existing)
        const saved = writeJsonFile(abs, { tracks: res.tracks })
        return jsonResult({ ok: true, action: res.action, trackId: res.trackId, totalTracks: res.tracks.length, savedTo: saved.savedTo, warnings })
      }

      const origin = String(base_url || baseUrl).replace(/\/+$/, '')
      const bad = await assertSafeOrigin(origin)
      if (bad) return jsonResult({ ok: false, error: bad }, true)
      try {
        const getRes = await fetch(`${origin}/api/data`, { headers: { cookie: session_cookie, 'user-agent': 'StepwiseMCP/1.0' }, signal: AbortSignal.timeout(15_000) })
        const cur = await getRes.json().catch(() => ({}))
        if (!getRes.ok) return jsonResult({ ok: false, status: getRes.status, error: cur.error || 'Could not fetch synced account data.' }, true)
        const res = mergeInto(cur.tracks ?? [])
        const putRes = await fetch(`${origin}/api/data`, {
          method: 'PUT',
          headers: { 'content-type': 'application/json', cookie: session_cookie, 'user-agent': 'StepwiseMCP/1.0' },
          body: JSON.stringify({ version: cur.version ?? 0, tracks: res.tracks, deleted: cur.deleted ?? [], ...(cur.prefs ? { prefs: cur.prefs } : {}) }),
          signal: AbortSignal.timeout(15_000),
        })
        const saved = await putRes.json().catch(() => ({}))
        if (!putRes.ok) return jsonResult({ ok: false, status: putRes.status, error: saved.error || 'Could not save synced account data.' }, true)
        return jsonResult({ ok: true, action: res.action, trackId: res.trackId, version: saved.version, totalTracks: res.tracks.length, warnings })
      } catch (e) {
        return jsonResult({ ok: false, error: `Could not sync with ${origin}/api/data: ${e.message}` }, true)
      }
    },
  )

  server.registerTool(
    'patch_exercise',
    {
      annotations: { readOnlyHint: false, openWorldHint: true, destructiveHint: true },
      title: 'Patch One Step of a Saved Climb',
      description: 'Change specific fields of one step in a climb already in the learner’s Stepwise library, and nothing else. Pass the climb and the step id, then only the fields to change: exercise_fields are merged into that step’s seeded exercise (null removes a field), step_fields change the step’s name, summary, quote or prereqs. The patched exercise is verified for its workspace before saving; progress, the log and every other step stay exactly as they were. Saves to the connected Stepwise OAuth account, a local library JSON file (stdio), or a synced account via session_cookie.',
      inputSchema: {
        track_id: z.string().min(1).describe('The climb to change: its id, or its exact title.'),
        step_id: z.string().min(1).describe('The id of the step (concept) to change.'),
        exercise_fields: z.record(z.string(), z.unknown()).optional().describe('Fields to set on the step’s seeded exercise, e.g. { "brief": "..." }. A null value removes that field.'),
        step_fields: z.object({
          name: z.string().min(1).optional(),
          summary: z.string().optional(),
          quote: z.string().optional(),
          prereqs: z.array(z.string()).optional(),
        }).strict().optional().describe('Step fields to change.'),
        verify: z.boolean().optional().describe('Verify the patched exercise before saving (default true).'),
        library_path: z.string().optional().describe('Local Stepwise JSON library file to update (stdio only).'),
        session_cookie: z.string().optional().describe('Optional Stepwise session cookie ("sw_session=...") to sync via /api/data.'),
        base_url: z.string().optional().describe('Stepwise server origin when using session_cookie.'),
      },
    },
    async ({ track_id, step_id, exercise_fields, step_fields, verify = true, library_path, session_cookie, base_url }) => {
      if (!library_path && !session_cookie && !user) return jsonResult({ ok: false, error: NO_LIBRARY }, true)
      const exKeys = Object.keys(exercise_fields ?? {})
      const stepKeys = Object.keys(step_fields ?? {})
      if (!exKeys.length && !stepKeys.length) return jsonResult({ ok: false, error: 'Nothing to change: pass exercise_fields and/or step_fields.' }, true)

      const patch = async (tracks) => {
        const found = findTrack(tracks, track_id)
        if (found.error) return found
        const { track } = found
        const concept = track.concepts.find((c) => c.id === step_id)
        if (!concept) return { error: `Climb "${track.title}" has no step with id "${step_id}". Steps: ${track.concepts.map((c) => c.id).join(', ')}.` }

        let seeded = track.seeded
        let verification = null
        if (exKeys.length) {
          const current = track.seeded?.[step_id]
          if (!current) return { error: `Step "${step_id}" has no saved exercise to patch. Save one with save_climb_to_library first.` }
          const env = current.env ?? Object.keys(ENVIRONMENTS).find((k) => ENVIRONMENTS[k].for === concept.type)
          const next = { ...current }
          for (const [k, v] of Object.entries(exercise_fields)) {
            if (k === 'env') return { error: 'exercise_fields cannot change "env"; the workspace stays the same.' }
            if (v === null) delete next[k]
            else next[k] = v
          }
          if (verify) {
            const { env: _env, ...body } = next
            const res = await verifyExercisePayload(env, body, { allowExec })
            verification = { env, ok: res.ok, runtimeChecked: res.runtimeChecked, ...(res.errors.length ? { errors: res.errors } : {}), ...(res.warnings.length ? { warnings: res.warnings } : {}) }
            if (!res.ok) return { error: 'The patched exercise did not verify; nothing was saved.', verification }
          }
          seeded = { ...track.seeded, [step_id]: next }
        }

        let concepts = track.concepts
        if (stepKeys.length) {
          if (step_fields.prereqs) {
            const ids = new Set(track.concepts.map((c) => c.id))
            const bad = step_fields.prereqs.filter((id) => id === step_id || !ids.has(id))
            if (bad.length) return { error: `prereqs must be other steps of this climb; not found or self: ${bad.join(', ')}.` }
          }
          concepts = track.concepts.map((c) => (c.id === step_id ? { ...c, ...step_fields } : c))
        }

        const updated = { ...track, concepts, ...(seeded ? { seeded } : {}), updatedAt: Date.now() }
        if (!validTracks([updated])) return { error: 'The patched climb would not be valid Stepwise data; nothing was saved.' }
        return {
          tracks: tracks.map((t) => (t === track ? updated : t)),
          trackId: track.id,
          changed: { ...(exKeys.length ? { exercise: exKeys } : {}), ...(stepKeys.length ? { step: stepKeys } : {}) },
          verification,
        }
      }
      const done = (res, extra) => jsonResult({ ok: true, trackId: res.trackId, stepId: step_id, changed: res.changed, ...(res.verification ? { verification: res.verification } : {}), ...extra })
      const failed = (res) => jsonResult({ ok: false, error: res.error, ...(res.verification ? { verification: res.verification } : {}) }, true)

      const out = await editLibrary({ library_path, session_cookie, base_url }, patch)
      if (out.error) return libraryFailed(out)
      if (out.res.error) return failed(out.res)
      return done(out.res, out.extra)
    },
  )

  server.registerTool(
    'get_climb_exercises',
    {
      annotations: { readOnlyHint: true, openWorldHint: true, destructiveHint: false },
      title: 'Read a Saved Climb’s Exercises',
      description: 'Read the learner’s own saved climbs from their Stepwise library. Without track_id, lists every climb with its id, title and how many steps have a saved exercise. With track_id, returns each step (id, name, type, summary, workspace) with its complete saved exercise payload, exactly as stored, plus which fields of it are text that reformat_exercise_text may change. Long climbs come in pages: pass the returned "next" as from. Reads the connected Stepwise OAuth account, a local library JSON file (stdio), or a synced account via session_cookie.',
      inputSchema: {
        track_id: z.string().min(1).optional().describe('The climb to read: its id, or its exact title. Leave out to list the climbs.'),
        from: z.number().int().min(0).optional().describe('First step to return, 0-based (default 0); use the "next" of the previous page.'),
        max_chars: z.number().int().min(2_000).max(400_000).optional().describe('Size budget for one page of steps, in characters of JSON (default 120000). A page always holds at least one step.'),
        ...LIBRARY_INPUT,
      },
    },
    async ({ track_id, from = 0, max_chars = 120_000, library_path, session_cookie, base_url }) => {
      const got = await readLibrary({ library_path, session_cookie, base_url })
      if (got.error) return libraryFailed(got)
      const account = got.account ? { account: got.account } : {}
      if (!track_id) {
        return jsonResult({
          ok: true,
          ...account,
          total: got.tracks.length,
          climbs: got.tracks.map((t) => ({
            id: t.id,
            title: t.title,
            objective: t.objective,
            kind: isReading(t) ? 'reading' : t.interview ? 'interview' : 'climb',
            steps: t.concepts.length,
            savedExercises: t.concepts.filter((c) => t.seeded?.[c.id]).length,
            ...(t.updatedAt ? { updatedAt: t.updatedAt } : {}),
          })),
        })
      }
      const found = findTrack(got.tracks, track_id)
      if (found.error) return jsonResult({ ok: false, error: found.error }, true)
      const { track } = found
      if (from > 0 && from >= track.concepts.length) return jsonResult({ ok: false, error: `from is ${from} but "${track.title}" has ${track.concepts.length} steps (0-${track.concepts.length - 1}).` }, true)
      const steps = []
      let size = 0
      for (let i = from; i < track.concepts.length; i++) {
        const c = track.concepts[i]
        const env = envForConcept(c, track)
        const exercise = track.seeded?.[c.id] ?? null
        const step = {
          index: i,
          id: c.id,
          name: c.name,
          type: c.type,
          summary: c.summary ?? '',
          env,
          prereqs: c.prereqs,
          attempts: c.attempts,
          ...(exercise ? { shownNext: Boolean(track.pack) || !c.attempts } : {}),
          exercise,
          ...(exercise ? { editable: editableFields(env) } : { note: 'No saved exercise: Stepwise writes a fresh exercise for this step each time it opens, so there is no stored text to reformat.' }),
        }
        const n = JSON.stringify(step).length
        if (steps.length && size + n > max_chars) break
        steps.push(step)
        size += n
      }
      const next = from + steps.length < track.concepts.length ? from + steps.length : null
      return jsonResult({
        ok: true,
        ...account,
        trackId: track.id,
        title: track.title,
        objective: track.objective,
        totalSteps: track.concepts.length,
        from,
        next,
        steps,
        howToEdit: 'To reformat, send each step back to reformat_exercise_text with the whole exercise as returned here, changing only the strings at the paths in editable.text (GitHub-flavored Markdown with headings, lists, tables, code blocks, ```mermaid diagrams and images, plus $...$ and $$...$$ TeX, renders there). Paths in editable.formatOnly are answers the learner types; only formatting the answer check ignores may change. Every other field must stay exactly as it is. shownNext is false for a step the learner has already practiced: Stepwise writes them a fresh exercise next time, so the saved one is seen again only in shared copies and exports.',
      })
    },
  )

  server.registerTool(
    'reformat_exercise_text',
    {
      annotations: { readOnlyHint: false, openWorldHint: true, destructiveHint: true },
      title: 'Reformat the Text of a Saved Climb’s Exercises',
      description: 'Rewrite the learner-facing text of one or more steps of a climb in the learner’s Stepwise library, for example to format it in rich Markdown, while guaranteeing the exercises work and score exactly as before. Read the climb first with get_climb_exercises, then send each step’s whole exercise back with only its text fields changed (editable.text: briefs, problems, questions, prompts, hints, rubric points, choices, explanations, interview asks; GitHub-flavored Markdown (headings, lists, tables, code blocks, images) and $...$ TeX render there) and, optionally, the step’s name and summary. Drill card backs and step answers (editable.formatOnly) may change only in formatting the answer check ignores. The edit is refused, naming each field, if anything else differs: code, starters, references, tests and their names, checks, setup, solutions, compute, slider params, answer indexes, sort items, bucket names, recorded outputs, env, runtime, the number or order of list entries, or a figure dropped from the text. All steps are checked and validated for their workspace before anything is saved; if any step fails, nothing is saved. The learner’s progress (mastery, attempts, misses, reviews), the log and every other step and climb stay exactly as they were. Saves to the connected Stepwise OAuth account, a local library JSON file (stdio), or a synced account via session_cookie.',
      inputSchema: {
        track_id: z.string().min(1).describe('The climb to change: its id, or its exact title.'),
        edits: z.array(z.object({
          step_id: z.string().min(1).describe('The id of the step (concept) to change.'),
          exercise: z.record(z.string(), z.unknown()).optional().describe('The step’s whole saved exercise as get_climb_exercises returned it, with only text fields changed.'),
          name: z.string().min(1).optional().describe('New step title.'),
          summary: z.string().optional().describe('New one-sentence step summary.'),
        }).strict()).min(1).max(30).describe('One entry per step to change, at most 30 per call.'),
        ...LIBRARY_INPUT,
      },
    },
    async ({ track_id, edits, library_path, session_cookie, base_url }) => {
      if (!library_path && !session_cookie && !user) return jsonResult({ ok: false, error: NO_LIBRARY }, true)
      const ids = edits.map((e) => e.step_id)
      const twice = ids.filter((id, i) => ids.indexOf(id) !== i)
      if (twice.length) return jsonResult({ ok: false, error: `Each step may appear once per call; repeated: ${[...new Set(twice)].join(', ')}.` }, true)
      const empty = edits.filter((e) => !e.exercise && e.name === undefined && e.summary === undefined).map((e) => e.step_id)
      if (empty.length) return jsonResult({ ok: false, error: `Nothing to change for ${empty.join(', ')}: pass exercise, name and/or summary.` }, true)

      const reformat = (tracks) => {
        const found = findTrack(tracks, track_id)
        if (found.error) return found
        const { track } = found
        const errors = []
        const warnings = []
        const changed = []
        const seeded = { ...(track.seeded ?? {}) }
        const steps = new Map()
        for (const e of edits) {
          const concept = track.concepts.find((c) => c.id === e.step_id)
          if (!concept) {
            errors.push(`Climb "${track.title}" has no step with id "${e.step_id}". Steps: ${track.concepts.map((c) => c.id).join(', ')}.`)
            continue
          }
          const fields = []
          if (e.exercise) {
            const current = track.seeded?.[e.step_id]
            if (!current) {
              errors.push(`${e.step_id}: has no saved exercise to reformat.`)
              continue
            }
            const env = envForConcept(concept, track)
            const diff = textOnlyChanges(env, current, e.exercise)
            if (diff.errors.length) {
              for (const err of diff.errors) errors.push(`${e.step_id}: ${err}`)
              continue
            }
            const { env: _env, ...body } = e.exercise
            const checked = validateExercise(env, body)
            if (!checked.ok) {
              for (const err of checked.errors) errors.push(`${e.step_id}: ${err}`)
              continue
            }
            warnings.push(...diff.warnings.map((w) => `${e.step_id}: ${w}`))
            if (diff.changed.length) seeded[e.step_id] = e.exercise
            fields.push(...diff.changed.map((f) => `exercise.${f}`))
          }
          const step = {}
          if (e.name !== undefined && e.name !== concept.name) step.name = e.name
          if (e.summary !== undefined && e.summary !== (concept.summary ?? '')) step.summary = e.summary
          if (Object.keys(step).length) steps.set(e.step_id, step)
          fields.push(...Object.keys(step))
          if (fields.length) changed.push({ stepId: e.step_id, fields })
        }
        if (errors.length) return { error: `Nothing was saved. ${errors.length === 1 ? 'One problem' : `${errors.length} problems`}: ${errors.join(' ')}`, errors }
        if (!changed.length) return { error: 'Nothing was saved: every edit matches what is already saved.' }
        const concepts = track.concepts.map((c) => (steps.has(c.id) ? { ...c, ...steps.get(c.id) } : c))
        const updated = { ...track, concepts, ...(track.seeded ? { seeded } : {}), updatedAt: Date.now() }
        if (!validTracks([updated])) return { error: 'The reformatted climb would not be valid Stepwise data; nothing was saved.' }
        return { tracks: tracks.map((t) => (t === track ? updated : t)), trackId: track.id, changed, warnings }
      }

      const out = await editLibrary({ library_path, session_cookie, base_url }, reformat)
      if (out.error) return libraryFailed(out)
      if (out.res.error) return jsonResult({ ok: false, error: out.res.error, ...(out.res.errors ? { errors: out.res.errors } : {}) }, true)
      return jsonResult({
        ok: true,
        trackId: out.res.trackId,
        changed: out.res.changed,
        warnings: out.res.warnings,
        ...out.extra,
        note: 'Progress, the log and every other field are unchanged. Stepwise tabs that are already open pick up the new text when reloaded; reload them before practicing this climb there.',
      })
    },
  )

  server.registerTool(
    'import_local_exercises',
    {
      annotations: { readOnlyHint: true, openWorldHint: false, destructiveHint: false },
      title: 'Import Exercises from a Local Directory',
      description: 'Parse a local exercise repository or folder on disk (stdio only) using Stepwise’s buildPack parser. If the repo uses a non-standard layout (such as CS336 adapters.py + pytest suites), returns a structured inventory of adapter stubs, tests, PDFs, and dependencies so the agent can adapt them into Stepwise exercises.',
      inputSchema: {
        directory: z.string().min(1).describe('Absolute or relative path to the local directory or repository.'),
        limit: z.number().int().min(1).max(30).optional().describe('Maximum exercises to include (default 15, max 30).'),
      },
    },
    async ({ directory, limit = 15 }) => {
      if (!allowWrite) return jsonResult({ ok: false, error: 'import_local_exercises is only available on the local stdio MCP.' }, true)
      const root = resolve(directory)
      if (!existsSync(root) || !statSync(root).isDirectory()) {
        return jsonResult({ ok: false, error: `Directory not found: ${root}` }, true)
      }

      const files = []
      const pdfs = []
      const stack = [root]
      while (stack.length && files.length < MAX_WALK_FILES) {
        const dir = stack.pop()
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
          const full = join(dir, entry.name)
          const rel = relative(root, full).replace(/\\/g, '/')
          if (entry.isDirectory()) {
            if (!SKIP_DIRS.has(entry.name)) stack.push(full)
            continue
          }
          if (!entry.isFile()) continue
          if (/\.pdf$/i.test(entry.name)) { pdfs.push(rel); continue }
          if (!TEXT_EXT.test(entry.name)) continue
          const st = statSync(full)
          if (st.size > MAX_FILE_BYTES) continue
          try {
            files.push({ path: rel, text: readFileSync(full, 'utf8') })
          } catch {}
        }
      }

      const repoName = basename(root)
      const pack = buildPack(files, { url: `file://${root}`, owner: 'local', repo: repoName, ref: 'local', path: '' })
      if (pack.exercises.length) return jsonResult(packToTrack(pack, `Local exercises: ${repoName}`, limit))

      const adapters = files.filter((f) => /(?:^|\/)adapters\.py$/i.test(f.path)).map((f) => ({
        path: f.path,
        functions: [...f.text.matchAll(/^def\s+(\w+)\s*\(([\s\S]*?)\)\s*(?:->\s*([^:\n]+))?:/gm)].map((m) => ({
          name: m[1],
          signature: `def ${m[1]}(${m[2].replace(/\s+/g, ' ').trim()})${m[3] ? ` -> ${m[3].trim()}` : ''}`,
        })),
      }))
      const testFiles = files.filter((f) => /(?:^|\/)test_[^/]+\.py$/i.test(f.path)).map((f) => ({
        path: f.path,
        tests: [...f.text.matchAll(/^def\s+(test_\w+)\s*\(([^)]*)\)/gm)].map((m) => ({ name: m[1], params: m[2].trim() })),
      }))
      const pyproject = files.find((f) => f.path === 'pyproject.toml')?.text ?? ''
      const deps = [...pyproject.matchAll(/"([A-Za-z0-9_.-]+)(?:[~><=!][^"]*)?"/g)].map((m) => m[1]).slice(0, 30)

      return jsonResult({
        ok: true,
        autoImported: false,
        directory: root,
        scannedTextFiles: files.length,
        pdfs,
        adapters,
        testFiles,
        dependencies: deps,
        guidance: 'No standard Stepwise pack layout matched. Use the detected adapter signatures, test files, and PDFs to author self-contained Stepwise exercises across fitting workspaces (code, work, explain, trace, notebook, sim), verify with verify_exercise, and assemble with build_stepwise_import.',
      })
    },
  )

  server.registerTool(
    'chunk_document',
    {
      annotations: { readOnlyHint: true, openWorldHint: false, destructiveHint: false },
      title: 'Chunk Long Document into Stepwise Sections',
      description: 'Split a long document, notes, or textbook text (up to 600,000 chars) into Stepwise sections using Stepwise’s section boundary splitter so an agent can map it without overflowing context.',
      inputSchema: {
        text: z.string().min(1).describe('Full document text.'),
        title: z.string().optional().describe('Optional document title.'),
      },
    },
    async ({ text, title = 'Document' }) => {
      const secs = sections(text)
      return jsonResult({
        ok: true,
        title,
        totalChars: text.length,
        sectionCount: secs.length,
        sections: secs.map((s, i) => ({
          index: i,
          title: s.title,
          start: s.start,
          end: s.end,
          length: s.end - s.start,
          preview: text.slice(s.start, Math.min(s.end, s.start + 240)).replace(/\s+/g, ' ').trim(),
        })),
      })
    },
  )

  server.registerTool(
    'extract_passages',
    {
      annotations: { readOnlyHint: true, openWorldHint: false, destructiveHint: false },
      title: 'Extract Grounding Passages for a Concept',
      description: 'Use Stepwise’s TF-IDF passage retriever (passagesFor) to pull only the sections of a long document most relevant to a given concept name, summary, and quote.',
      inputSchema: {
        text: z.string().min(1).describe('Full document text.'),
        sections: z.array(z.object({ title: z.string(), summary: z.string().optional(), start: z.number().int().min(0), end: z.number().int().min(0) })).optional().describe('Optional precomputed sections map (auto-computed if omitted).'),
        concept: z.object({ name: z.string().min(1), summary: z.string().optional(), quote: z.string().optional() }).describe('Concept to ground.'),
        budget: z.number().int().min(500).max(40_000).optional().describe('Character budget for returned passages (default 15000).'),
      },
    },
    async ({ text, sections: map, concept, budget = 15_000 }) => {
      const secMap = map?.length ? map.map((s) => ({ ...s, summary: s.summary ?? '' })) : sections(text).map((s) => ({ ...s, summary: '' }))
      const passages = passagesFor(text, secMap, concept, budget)
      return jsonResult({ ok: true, chars: passages.length, passages })
    },
  )

  server.registerTool(
    'score_practice_attempt',
    {
      annotations: { readOnlyHint: true, openWorldHint: false, destructiveHint: false },
      title: 'Run Stepwise Deterministic Scoring & BKT/SM-2 Updates',
      description: 'Run Stepwise’s exact deterministic scoring and learner-model math for headless practice loops: update BKT mastery + SM-2 review schedules (record_attempt), check step equivalence (check_step), score Work it out grades (score_work), or check Quick Reps recall (check_recall).',
      inputSchema: {
        action: z.enum(['record_attempt', 'check_step', 'score_work', 'check_recall']).describe('Scoring operation to run.'),
        concept: z.object({
          id: z.string().optional(),
          pL: z.number().min(0).max(1).optional(),
          attempts: z.number().int().min(0).optional(),
          misses: z.number().int().min(0).optional(),
          review: z.object({ ease: z.number(), reps: z.number(), interval: z.number(), due: z.number() }).nullable().optional(),
        }).optional().describe('For record_attempt: current concept mastery state.'),
        score: z.number().min(0).max(100).optional().describe('For record_attempt: attempt score (0-100).'),
        now: z.number().optional().describe('For record_attempt: epoch ms timestamp (defaults to Date.now()).'),
        answer: z.string().optional().describe('For check_step / check_recall: learner answer.'),
        expected: z.string().optional().describe('For check_step: expected step expression.'),
        accept: z.array(z.string()).optional().describe('For check_recall: accepted short answers.'),
        raw_grading: z.record(z.string(), z.unknown()).optional().describe('For score_work: raw model grading JSON to normalize.'),
        step_count: z.number().int().min(1).optional().describe('For score_work: number of submitted steps when normalizing raw_grading.'),
        accepted_steps: z.array(z.object({ grade: z.string(), hinted: z.boolean().optional(), reasoned: z.boolean().optional() })).optional().describe('For score_work: accepted steps to compute final 0-100 score.'),
      },
    },
    async ({ action, concept, score, now = Date.now(), answer, expected, accept, raw_grading, step_count, accepted_steps }) => {
      if (action === 'record_attempt') {
        if (score == null) return jsonResult({ ok: false, error: 'record_attempt requires "score" (0-100).' }, true)
        const base = { id: concept?.id ?? 'concept', pL: concept?.pL ?? BKT.init, attempts: concept?.attempts ?? 0, misses: concept?.misses ?? 0, review: concept?.review ?? null }
        const updated = recordAttempt(base, score, now)
        return jsonResult({ ok: true, concept: updated, mastered: isMastered(updated) })
      }
      if (action === 'check_step') {
        if (typeof answer !== 'string' || typeof expected !== 'string') return jsonResult({ ok: false, error: 'check_step requires "answer" and "expected".' }, true)
        return jsonResult({ ok: true, match: sameStep(answer, expected) })
      }
      if (action === 'check_recall') {
        if (typeof answer !== 'string' || !Array.isArray(accept) || !accept.length) return jsonResult({ ok: false, error: 'check_recall requires "answer" and non-empty "accept".' }, true)
        return jsonResult({ ok: true, match: recallCorrect(answer, accept) })
      }
      if (action === 'score_work') {
        const normalized = raw_grading && step_count ? normalizeGrading(raw_grading, step_count) : null
        const stepsToScore = accepted_steps ?? normalized?.steps ?? []
        return jsonResult({ ok: true, ...(normalized ? { grading: normalized } : {}), score: workScore(stepsToScore) })
      }
      return jsonResult({ ok: false, error: `Unknown action "${action}".` }, true)
    },
  )
}
