import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { assertPublic, handleIngest } from '../api/ingest.js'
import { BKT } from '../src/lib/learner.js'
import { ENVIRONMENTS } from '../src/lib/planner.js'
import {
  ALL_ENVS,
  AUTHORING_QUALITY,
  BASIC_ENVS,
  ENV_SPECS,
  SPECIALIZED_ENVS,
  buildTrackFromSteps,
  recommendEnvironments,
} from '../src/lib/schemas.js'
import { validTracks } from '../src/lib/storage.js'
import { registerExtendedTools } from './mcp-tools.js'
import { createStore } from './store.js'
import { verifyExercisePayload } from './verify-local.js'

export const MCP_NAME = 'stepwise'
export const MCP_VERSION = '0.1.0'
export const MCP_TOOLS = [
  'whoami',
  'list_environments',
  'get_environment_schema',
  'recommend_environment',
  'verify_exercise',
  'build_stepwise_import',
  'share_stepwise_climb',
  'import_github_exercises',
  'import_local_exercises',
  'build_reading_item',
  'build_post_video',
  'build_interview_climb',
  'build_role_prep',
  'build_quick_reps',
  'list_public_climbs',
  'get_shared_climb',
  'get_learner_progress',
  'save_climb_to_library',
  'patch_exercise',
  'get_climb_exercises',
  'reformat_exercise_text',
  'chunk_document',
  'extract_passages',
  'score_practice_attempt',
]

const ENV_ENUM = z.enum(ALL_ENVS)
const withoutHeader = (code) => code.replace(/^(?:[ \t]*#[^\n]*\n|[ \t]*\n)*/, '').replace(/^[rRuU]?("""|''')[\s\S]*?\1[ \t]*\n+/, '')

const jsonResult = (data, isError = false) => ({
  ...(isError ? { isError: true } : {}),
  content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
})

const STEP_INPUT = z.object({
  id: z.string().optional().describe('Optional kebab-case concept id (auto-generated from name if omitted).'),
  name: z.string().min(1).describe('Short title of this practice step.'),
  env: ENV_ENUM.describe('Target Stepwise workspace environment (prefer basic envs: code, explain, work, steps, drill, sort, readcode).'),
  summary: z.string().optional().describe('One-sentence summary of what this step practices.'),
  prereqs: z.array(z.string()).optional().describe('IDs of earlier steps that must be mastered before this step.'),
  quote: z.string().optional().describe('Optional short quote from source material supporting this concept.'),
  exercise: z.record(z.string(), z.unknown()).describe('Exercise payload matching the schema for env.'),
})

const TRACK_FORMAT_GUIDE = {
  format: 'Stepwise Track Export JSON',
  importLocation: 'Stepwise Web or local app -> Settings -> Your data -> Import JSON',
  topLevelShape: {
    tracks: [
      {
        id: 'UUID string',
        title: 'Short climb title',
        objective: 'Learning objective sentence',
        source: 'Optional source notes/text (empty string if none)',
        concepts: [
          {
            id: 'kebab-case-id',
            name: 'Step title',
            type: 'concept|procedure|skill|recall|intuition|reading|ordering|data|algorithm|interview|absorb',
            summary: 'One-sentence summary',
            envs: ['primaryEnv', 'secondEnv', 'thirdEnv'],
            quote: '',
            grounded: null,
            prereqs: ['earlier-concept-id'],
            pL: BKT.init,
            attempts: 0,
            misses: 0,
            review: null,
          },
        ],
        seeded: {
          'kebab-case-id': 'Verified exercise object matching the environment schema (include "env": "steps" for Step workspace).',
        },
        seededReps: 'Optional array of verified Quick Rep items (built via build_quick_reps).',
        log: [],
        createdAt: 1700000000000,
      },
    ],
  },
  notes: [
    'Every concept in tracks[].concepts can have a pre-authored exercise in tracks[].seeded[concept.id].',
    'When opened in Stepwise, seeded exercises load immediately without needing an LLM call to generate them.',
    'Code, readcode, trace, and notebook exercises are verified by Stepwise in-browser (Pyodide) or on the PyTorch server sandbox when runtime="server".',
    'Reading items use kind="reading" (built via build_reading_item); interview climbs attach interview and context (built via build_interview_climb).',
    'You can also share a climb with seeded exercises via share_stepwise_climb to get a one-click /c/<id> link.',
  ],
}

async function assertSafeOrigin(origin) {
  let parsed
  try {
    parsed = new URL(origin)
  } catch {
    return 'Invalid base_url.'
  }
  const isLocal = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost'
  if (!isLocal) {
    if (parsed.protocol !== 'https:') return 'Remote base_url must use https://.'
    try {
      await assertPublic(parsed.href)
    } catch (e) {
      return e.message
    }
  }
  return null
}

function packToTrack(pack, objective, limit) {
  const slice = pack.exercises.slice(0, limit)
  const needsAuthoring = slice.filter((x) => x.write)
  if (needsAuthoring.length === slice.length) {
    return {
      ok: true,
      title: pack.title,
      totalInRepo: pack.exercises.length,
      needsAuthoring: true,
      note: 'This repository provides reference solutions without problem statements or tests (e.g. NeetCode). Convert each item into a Stepwise "code" exercise (brief, starter, reference, tests) and verify with verify_exercise.',
      exercises: slice.map((x) => ({
        id: x.id,
        title: x.title,
        section: x.section,
        difficulty: x.difficulty,
        link: x.link ?? '',
        hints: x.hints ?? [],
        solution: x.files.solution?.text ?? '',
      })),
    }
  }

  const steps = []
  for (const [i, x] of slice.entries()) {
    if (x.write || !x.files.problem || !x.files.tests) continue
    const testFile = x.files.tests.path.split('/').at(-1)
    const tests = x.tests.map((t) => ({ name: t.name, code: `__file__ = '/ex/${testFile}'\n__package__ = 'ex'\n${x.files.tests.text}\n${t.call}\n` }))
    if (!tests.length) continue
    steps.push({
      id: x.id,
      name: x.title,
      env: 'code',
      summary: [x.section, x.difficulty].filter(Boolean).join(', '),
      prereqs: i > 0 && slice[i - 1].section && slice[i - 1].section === x.section ? [slice[i - 1].id] : [],
      exercise: {
        brief: x.brief || `Solve **${x.title}**.`,
        starter: withoutHeader(x.files.problem.text),
        reference: x.files.solution?.text || withoutHeader(x.files.problem.text),
        hints: x.hints ?? [],
        tests,
        module: x.module,
        ...(x.runtime === 'server' ? { runtime: 'server' } : {}),
        ...(x.needs?.length ? { needs: x.needs } : {}),
      },
    })
  }

  const built = buildTrackFromSteps({ title: pack.title, objective, steps })
  if (!built.ok) return { ok: false, errors: built.errors, warnings: built.warnings }
  built.track.pack = pack.source
  return {
    ok: true,
    title: pack.title,
    totalInRepo: pack.exercises.length,
    importedCount: built.track.concepts.length,
    warnings: built.warnings,
    importJson: { tracks: [built.track] },
  }
}

async function verifyAndBuild({ title, objective, source = '', steps, verify = true, dropFailing = false, allowExec = true, pytorchUrl = null }) {
  const verifiedSteps = []
  const verification = []
  const errors = []
  const warnings = []

  for (const [i, step] of steps.entries()) {
    if (!verify) {
      verifiedSteps.push(step)
      verification.push({ step: i + 1, name: step.name, env: step.env, ok: true, runtimeChecked: false })
      continue
    }
    const res = await verifyExercisePayload(step.env, step.exercise, { allowExec, dropFailing, pytorchUrl })
    verification.push({
      step: i + 1,
      name: step.name,
      env: step.env,
      ok: res.ok,
      runtimeChecked: res.runtimeChecked,
      ...(res.stats ? { stats: res.stats } : {}),
      ...(res.errors.length ? { errors: res.errors } : {}),
      ...(res.warnings.length ? { warnings: res.warnings } : {}),
    })
    for (const w of res.warnings) warnings.push(`Step ${i + 1} (${step.name}): ${w}`)
    if (!res.ok) {
      for (const e of res.errors) errors.push(`Step ${i + 1} (${step.name}): ${e}`)
    } else {
      verifiedSteps.push({ ...step, exercise: res.exercise })
    }
  }

  if (errors.length) return { ok: false, errors, warnings, verification }
  const built = buildTrackFromSteps({ title, objective, source, steps: verifiedSteps })
  if (!built.ok) return { ok: false, errors: built.errors, warnings: [...warnings, ...built.warnings], verification }
  return {
    ok: true,
    errors: [],
    warnings: [...warnings, ...built.warnings],
    verification,
    track: built.track,
    importJson: built.importJson,
  }
}

export function createStepwiseMcpServer(options = {}) {
  const {
    allowExec = true,
    allowWrite = false,
    baseUrl = process.env.STEPWISE_SITE || 'https://trystepwise.vercel.app',
    share = null,
    store = createStore({}),
    user = null,
  } = options

  const writeJsonFile = (outputPath, data) => {
    if (!outputPath) return { savedTo: null, warning: null }
    if (!allowWrite) return { savedTo: null, warning: 'output_path is only supported on the local stdio MCP; returning importJson inline instead.' }
    const target = resolve(outputPath)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, JSON.stringify(data, null, 2) + '\n', 'utf8')
    return { savedTo: target, warning: null }
  }

  const server = new McpServer({ name: MCP_NAME, version: MCP_VERSION })

  server.registerResource(
    'environments',
    'stepwise://environments',
    { title: 'Stepwise Exercise Environments', description: 'Catalog of all 12 Stepwise workspaces, highlighting the basic default environments.', mimeType: 'application/json' },
    async () => ({
      contents: [{
        uri: 'stepwise://environments',
        mimeType: 'application/json',
        text: JSON.stringify({
          basicDefaults: BASIC_ENVS,
          specialized: SPECIALIZED_ENVS,
          authoringQuality: AUTHORING_QUALITY,
          environments: ALL_ENVS.map((env) => ({
            env,
            label: ENV_SPECS[env].label,
            tier: ENV_SPECS[env].tier,
            taskType: ENV_SPECS[env].taskType,
            verification: ENV_SPECS[env].verification,
            whenToUse: ENV_SPECS[env].whenToUse,
          })),
        }, null, 2),
      }],
    }),
  )

  server.registerResource(
    'environment-schema',
    new ResourceTemplate('stepwise://environments/{env}', { list: async () => ({ resources: ALL_ENVS.map((env) => ({ uri: `stepwise://environments/${env}`, name: `${env} (${ENV_SPECS[env].label})`, mimeType: 'application/json' })) }) }),
    { title: 'Stepwise Environment Schema', description: 'Complete JSON schema and verified example for a specific Stepwise workspace.', mimeType: 'application/json' },
    async (uri, { env }) => {
      const key = String(env)
      const spec = ENV_SPECS[key]
      if (!spec) throw new Error(`Unknown Stepwise environment "${key}". Valid: ${ALL_ENVS.join(', ')}`)
      return {
        contents: [{
          uri: uri.href,
          mimeType: 'application/json',
          text: JSON.stringify({ ...spec, authoringQuality: AUTHORING_QUALITY }, null, 2),
        }],
      }
    },
  )

  server.registerResource(
    'track-format',
    'stepwise://track-format',
    { title: 'Stepwise Track Import Format', description: 'JSON schema and import instructions for Stepwise tracks with seeded exercises.', mimeType: 'application/json' },
    async () => ({
      contents: [{ uri: 'stepwise://track-format', mimeType: 'application/json', text: JSON.stringify(TRACK_FORMAT_GUIDE, null, 2) }],
    }),
  )

  server.registerTool(
    'list_environments',
    {
      annotations: { readOnlyHint: true, openWorldHint: false, destructiveHint: false },
      title: 'List Stepwise Environments',
      description: 'List the exercise workspace environments supported by Stepwise. Basic environments (code, explain, work, steps, drill, sort, readcode) are recommended defaults for general exercises; specialized environments (sim, notebook, trace, interview, absorb) cover interactive simulations, data notebooks, algorithm tracing, spoken interviews, and active reading.',
      inputSchema: {
        tier: z.enum(['all', 'basic', 'specialized']).optional().describe('Filter by tier: "all" (default), "basic" (recommended defaults), or "specialized".'),
        include_examples: z.boolean().optional().describe('Include a concrete working example for each environment (default false).'),
      },
    },
    async ({ tier = 'all', include_examples = false }) => {
      const envs = tier === 'basic' ? BASIC_ENVS : tier === 'specialized' ? SPECIALIZED_ENVS : ALL_ENVS
      return jsonResult({
        basicDefaults: BASIC_ENVS,
        specialized: SPECIALIZED_ENVS,
        environments: envs.map((env) => {
          const s = ENV_SPECS[env]
          return {
            env: s.env,
            label: s.label,
            tier: s.tier,
            taskType: s.taskType,
            verification: s.verification,
            whenToUse: s.whenToUse,
            requiredFields: s.jsonSchema.required ?? ['mode', 'prompt', 'items|buckets'],
            ...(include_examples ? { example: s.example } : {}),
          }
        }),
      })
    },
  )

  server.registerTool(
    'get_environment_schema',
    {
      annotations: { readOnlyHint: true, openWorldHint: false, destructiveHint: false },
      title: 'Get Stepwise Environment Schema',
      description: 'Get the exact JSON Schema, authoring guidelines, verification behavior, and a verified working example for any Stepwise workspace environment.',
      inputSchema: {
        env: ENV_ENUM.describe('One of: code, explain, work, steps, drill, sort, readcode, sim, notebook, trace, interview, absorb.'),
      },
    },
    async ({ env }) => jsonResult({ ...ENV_SPECS[env], authoringQuality: AUTHORING_QUALITY }),
  )

  server.registerTool(
    'recommend_environment',
    {
      annotations: { readOnlyHint: true, openWorldHint: false, destructiveHint: false },
      title: 'Recommend Stepwise Environment',
      description: 'Given any source exercise, prompt, problem text, or topic, recommend the best-fitting Stepwise workspace environments (preferring basic defaults unless a specialized workspace fits better) and return the full schema for the top match.',
      inputSchema: {
        description: z.string().min(1).describe('The raw exercise text, problem statement, or description of what the learner should practice.'),
        prefer_basic: z.boolean().optional().describe('Prefer basic environments (code, explain, work, steps, drill, sort, readcode) when tied (default true).'),
      },
    },
    async ({ description, prefer_basic = true }) => {
      const recommendations = recommendEnvironments(description, { preferBasic: prefer_basic })
      const top = ENV_SPECS[recommendations[0].env]
      return jsonResult({
        recommendations,
        topSchema: {
          env: top.env,
          label: top.label,
          tier: top.tier,
          taskType: top.taskType,
          jsonSchema: top.jsonSchema,
          example: top.example,
        },
        authoringQuality: AUTHORING_QUALITY,
      })
    },
  )

  server.registerTool(
    'verify_exercise',
    {
      annotations: { readOnlyHint: true, openWorldHint: true, destructiveHint: false },
      title: 'Verify Stepwise Exercise',
      description: 'Validate and verify a single exercise payload for a Stepwise environment. Checks exact Stepwise schema compliance, normalizes defaults, and (when running locally with Python/Node) executes reference solutions, unit tests, code-reading snippets, debug bugs, trace() snapshots, notebook cells, or JS simulations using Stepwise’s actual harnesses.',
      inputSchema: {
        env: ENV_ENUM.describe('Target Stepwise environment.'),
        exercise: z.record(z.string(), z.unknown()).describe('Exercise JSON payload to validate and verify.'),
        run_checks: z.boolean().optional().describe('Execute runtime verification harnesses when available (default true).'),
        drop_failing: z.boolean().optional().describe('For code/notebook, drop individual failing tests/tasks if enough pass (default false).'),
        use_pytorch_sandbox: z.boolean().optional().describe('If local Python lacks PyTorch on a server-runtime code exercise, run verification against Stepwise’s /api/pytorch sandbox (default false).'),
        base_url: z.string().optional().describe('Stepwise origin for PyTorch sandbox verification when use_pytorch_sandbox is true.'),
      },
    },
    async ({ env, exercise, run_checks = true, drop_failing = false, use_pytorch_sandbox = false, base_url }) => {
      let pytorchUrl = null
      if (use_pytorch_sandbox) {
        const origin = String(base_url || baseUrl).replace(/\/+$/, '')
        const bad = await assertSafeOrigin(origin)
        if (bad) return jsonResult({ ok: false, error: bad }, true)
        pytorchUrl = `${origin}/api/pytorch`
      }
      const res = await verifyExercisePayload(env, exercise, { allowExec: allowExec && run_checks, dropFailing: drop_failing, pytorchUrl })
      return jsonResult(res, !res.ok)
    },
  )

  server.registerTool(
    'build_stepwise_import',
    {
      annotations: { readOnlyHint: !allowWrite, openWorldHint: false, destructiveHint: allowWrite },
      title: 'Build Stepwise Import JSON',
      description: 'Assemble one or more exercises into a complete, validated Stepwise Track Import JSON ({ "tracks": [...] }) ready for Settings -> Import JSON in Stepwise. Automatically validates and (when local) runtime-verifies every exercise, wires prerequisite IDs, and populates seeded exercises.',
      inputSchema: {
        title: z.string().min(1).describe('Short climb title shown in Stepwise.'),
        objective: z.string().min(1).describe('Learning goal sentence for the climb.'),
        source: z.string().optional().describe('Optional source notes/text grounded with this climb.'),
        steps: z.array(STEP_INPUT).min(1).max(30).describe('Ordered list of 1-30 exercise steps.'),
        verify: z.boolean().optional().describe('Validate and run verification harnesses on every step (default true).'),
        drop_failing: z.boolean().optional().describe('Drop failing tests/tasks if enough pass (default false).'),
        output_path: z.string().optional().describe('Optional file path to save the Stepwise import JSON on disk (local stdio MCP only).'),
      },
    },
    async ({ title, objective, source = '', steps, verify = true, drop_failing = false, output_path }) => {
      const res = await verifyAndBuild({ title, objective, source, steps, verify, dropFailing: drop_failing, allowExec })
      if (!res.ok) return jsonResult({ ok: false, errors: res.errors, warnings: res.warnings, verification: res.verification }, true)

      const saved = writeJsonFile(output_path, res.importJson)
      if (saved.warning) res.warnings.push(saved.warning)

      return jsonResult({
        ok: true,
        summary: {
          title: res.track.title,
          objective: res.track.objective,
          steps: res.track.concepts.length,
          environments: res.track.concepts.map((c) => ({ id: c.id, name: c.name, env: res.track.seeded[c.id]?.env ?? Object.keys(ENVIRONMENTS).find((k) => ENVIRONMENTS[k].for === c.type) })),
        },
        ...(saved.savedTo ? { savedTo: saved.savedTo } : {}),
        warnings: res.warnings,
        verification: res.verification,
        instructions: 'Import this JSON in Stepwise via Settings -> Your data -> Import JSON, or pass importJson.tracks[0] to share_stepwise_climb for a one-click link.',
        importJson: res.importJson,
      })
    },
  )

  server.registerTool(
    'share_stepwise_climb',
    {
      annotations: { readOnlyHint: false, openWorldHint: true, destructiveHint: false },
      title: 'Create One-Click Stepwise Link',
      description: 'Publish a validated Stepwise climb (including all seeded exercises and Quick Reps) to Stepwise /api/share and return a one-click /c/<id> URL that opens the climb directly in Stepwise. Accepts either a pre-built track object or { title, objective, steps } directly.',
      inputSchema: {
        track: z.record(z.string(), z.unknown()).optional().describe('A Stepwise track object (e.g., importJson.tracks[0] from build_stepwise_import).'),
        title: z.string().optional().describe('Climb title (when passing steps directly instead of track).'),
        objective: z.string().optional().describe('Learning objective (when passing steps directly instead of track).'),
        steps: z.array(STEP_INPUT).min(1).max(30).optional().describe('Steps to verify, build, and share in one call.'),
        publish: z.boolean().optional().describe('Also list on the public Stepwise Climbs directory (default false = unlisted link).'),
        base_url: z.string().optional().describe('Stepwise instance origin (defaults to https://trystepwise.vercel.app or the current server).'),
      },
    },
    async ({ track, title, objective, steps, publish = false, base_url }) => {
      let targetTrack = track
      let warnings = []
      let verification = null

      if (!targetTrack) {
        if (!title || !objective || !steps?.length) {
          return jsonResult({ ok: false, error: 'Provide either "track" or "title", "objective", and "steps".' }, true)
        }
        const built = await verifyAndBuild({ title, objective, steps, verify: true, allowExec })
        if (!built.ok) return jsonResult({ ok: false, errors: built.errors, warnings: built.warnings, verification: built.verification }, true)
        targetTrack = built.track
        warnings = built.warnings
        verification = built.verification
      } else if (!validTracks([targetTrack])) {
        return jsonResult({ ok: false, error: 'Provided track does not satisfy Stepwise validTracks format.' }, true)
      }

      const payload = {
        publish: Boolean(publish),
        title: targetTrack.title,
        objective: targetTrack.objective,
        startedAt: targetTrack.createdAt ?? Date.now(),
        concepts: targetTrack.concepts.map(({ id, name, type, summary, envs, prereqs, pL }) => ({
          id,
          name,
          type,
          summary: summary ?? '',
          ...(envs?.length ? { envs } : {}),
          prereqs: prereqs ?? [],
          pL: typeof pL === 'number' ? pL : BKT.init,
        })),
        ...(targetTrack.seeded && Object.keys(targetTrack.seeded).length ? { seeded: targetTrack.seeded } : {}),
        ...(targetTrack.seededReps?.length ? { seededReps: targetTrack.seededReps } : {}),
      }

      const origin = String(base_url || baseUrl).replace(/\/+$/, '')

      if (share && !base_url) {
        const res = await share(payload)
        if (res.status !== 200) {
          return jsonResult({ ok: false, status: res.status, error: res.data?.error || 'Could not create share link.', importJson: { tracks: [targetTrack] } }, true)
        }
        return jsonResult({
          ok: true,
          id: res.data.id,
          url: `${origin}/c/${res.data.id}`,
          published: Boolean(publish),
          steps: targetTrack.concepts.length,
          seededCount: Object.keys(targetTrack.seeded ?? {}).length,
          seededRepsCount: targetTrack.seededReps?.length ?? 0,
          warnings,
          ...(verification ? { verification } : {}),
        })
      }

      const bad = await assertSafeOrigin(origin)
      if (bad) return jsonResult({ ok: false, error: bad }, true)

      try {
        const res = await fetch(`${origin}/api/share`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'user-agent': 'StepwiseMCP/1.0' },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(15_000),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok || !data.id) {
          return jsonResult({
            ok: false,
            status: res.status,
            error: data.error || 'Stepwise /api/share rejected the climb.',
            fallback: 'You can still import importJson manually via Stepwise Settings -> Import JSON.',
            importJson: { tracks: [targetTrack] },
          }, true)
        }
        return jsonResult({
          ok: true,
          id: data.id,
          url: `${origin}/c/${data.id}`,
          published: Boolean(publish),
          steps: targetTrack.concepts.length,
          seededCount: Object.keys(targetTrack.seeded ?? {}).length,
          seededRepsCount: targetTrack.seededReps?.length ?? 0,
          warnings,
          ...(verification ? { verification } : {}),
        })
      } catch (e) {
        return jsonResult({
          ok: false,
          error: `Could not reach ${origin}/api/share: ${e.message}`,
          fallback: 'You can still import importJson manually via Stepwise Settings -> Import JSON.',
          importJson: { tracks: [targetTrack] },
        }, true)
      }
    },
  )

  server.registerTool(
    'import_github_exercises',
    {
      annotations: { readOnlyHint: true, openWorldHint: true, destructiveHint: false },
      title: 'Import Exercises from a GitHub Repository',
      description: 'Parse a public GitHub repository of coding exercises (problem/solution/test folders, single-file STUDENT CODE STARTS HERE assignments, or NeetCode) using Stepwise’s exercise pack parser and convert them into Stepwise import JSON.',
      inputSchema: {
        repo_url: z.string().url().describe('Public GitHub repo or subfolder URL, e.g. https://github.com/owner/repo or https://github.com/owner/repo/tree/main/exercises.'),
        limit: z.number().int().min(1).max(30).optional().describe('Maximum number of exercises to include in the generated track (default 15, max 30).'),
      },
    },
    async ({ repo_url, limit = 15 }) => {
      const got = await handleIngest({ repo: repo_url }, undefined, {}, store)
      if (got.status !== 200) return jsonResult({ ok: false, error: got.data?.error || 'Could not import repository.' }, true)
      const pack = got.data
      if (!pack?.exercises?.length) {
        return jsonResult({
          ok: false,
          error: 'No Stepwise-recognized coding exercises found in this repository. Supported layouts: problem/solution/test files per folder, single-file STUDENT CODE STARTS HERE assignments, or NeetCode .problemSiteData.json.',
        }, true)
      }
      const res = packToTrack(pack, repo_url, limit)
      return jsonResult(res, !res.ok)
    },
  )

  registerExtendedTools(server, {
    allowExec,
    allowWrite,
    baseUrl,
    share,
    store,
    user,
    STEP_INPUT,
    verifyAndBuild,
    verifyExercisePayload,
    packToTrack,
    jsonResult,
    writeJsonFile,
    assertSafeOrigin,
  })

  server.registerPrompt(
    'convert_exercise',
    {
      title: 'Convert an Exercise to Stepwise Format',
      description: 'Guide an AI agent to convert any given exercise into a verified Stepwise exercise and ready-to-import track.',
      argsSchema: {
        source_material: z.string().describe('The raw exercise, question, problem statement, or snippet to convert.'),
        preferred_env: z.string().optional().describe('Optional target Stepwise environment (defaults to best basic environment).'),
      },
    },
    async ({ source_material, preferred_env }) => ({
      messages: [{
        role: 'user',
        content: {
          type: 'text',
          text: [
            'Convert the following exercise into Stepwise format using the attached Stepwise MCP tools:',
            '',
            preferred_env
              ? `1. Call get_environment_schema with env="${preferred_env}" to inspect the exact schema and quality guidelines.`
              : '1. Call recommend_environment on the exercise to pick the best-fitting Stepwise environment (preferring basic environments: code, explain, work, steps, drill, sort, readcode unless a specialized workspace fits better).',
            '2. Author the exercise faithfully in that exact schema, following its authoringQuality: senior-practitioner quality, self-contained context, a worked example distinct from the task, a precise task and a verifiable answer.',
            '3. Call verify_exercise to validate the schema and run automated Python/JS verification where applicable. Fix any errors and re-verify until ok=true.',
            '4. Call build_stepwise_import to produce a ready-to-import Stepwise Track JSON (and optionally share_stepwise_climb for a one-click Stepwise link).',
            '',
            'SOURCE EXERCISE:',
            source_material,
          ].join('\n'),
        },
      }],
    }),
  )

  server.registerPrompt(
    'convert_exercise_set',
    {
      title: 'Convert a Problem Set or Notes into a Stepwise Climb',
      description: 'Guide an AI agent to turn a multi-exercise worksheet, textbook chapter, or problem set into a prerequisite-ordered Stepwise climb.',
      argsSchema: {
        topic: z.string().describe('Topic or title of the learning climb.'),
        source_material: z.string().describe('The exercises, worksheet, or notes to turn into a Stepwise climb.'),
      },
    },
    async ({ topic, source_material }) => ({
      messages: [{
        role: 'user',
        content: {
          type: 'text',
          text: [
            `Turn the following material on "${topic}" into a prerequisite-ordered Stepwise climb (3-12 steps):`,
            '',
            '1. Call list_environments to review the Stepwise workspaces (prefer basic defaults: code, explain, work, steps, drill, sort, readcode; use sim, notebook, trace, interview, absorb where genuinely best).',
            '2. Map each exercise/concept to the best-fitting workspace and order steps so prerequisites always come earlier.',
            '3. Call get_environment_schema for each workspace type you plan to use.',
            '4. Author each step following the schema\'s authoringQuality (self-contained context, a worked example distinct from the task, a precise task, a verifiable answer) and verify every step via verify_exercise (fixing any failed tests, snippets, traces, or simulations).',
            '5. Call build_stepwise_import to generate the complete Stepwise import JSON, and call share_stepwise_climb if the user wants a direct clickable Stepwise URL.',
            '',
            'SOURCE MATERIAL:',
            source_material,
          ].join('\n'),
        },
      }],
    }),
  )

  return server
}
