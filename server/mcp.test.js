import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { handleAuth } from '../api/auth.js'
import { handleData } from '../api/data.js'
import { handleMcpHttp } from '../api/mcp.js'
import { handleOAuthHttp } from '../api/oauth.js'
import { changePassword } from './auth.js'
import { envForConcept } from '../src/lib/planner.js'
import { ALL_ENVS, BASIC_ENVS, ENV_SPECS, validateExercise } from '../src/lib/schemas.js'
import { copyClimb } from '../src/lib/share.js'
import { parseData, validTracks } from '../src/lib/storage.js'
import { respond } from './http.js'
import { MCP_TOOLS } from './mcp.js'
import { cleanShare, handleShare } from './share.js'
import { createStore } from './store.js'
import { verifyExercisePayload } from './verify-local.js'

const parseToolJson = (result) => JSON.parse(result.content[0].text)

describe('Stepwise exercise schemas & local verification', () => {
  it('validates and verifies every built-in example across all 12 environments', async () => {
    expect(ALL_ENVS).toHaveLength(12)
    expect(BASIC_ENVS).toEqual(['code', 'explain', 'work', 'steps', 'drill', 'sort', 'readcode'])

    for (const env of ALL_ENVS) {
      const schema = validateExercise(env, ENV_SPECS[env].example)
      expect(schema.ok, `${env} schema errors: ${schema.errors.join('; ')}`).toBe(true)

      const verified = await verifyExercisePayload(env, ENV_SPECS[env].example, { allowExec: true })
      expect(verified.ok, `${env} verify errors: ${verified.errors.join('; ')}`).toBe(true)
      if (['code', 'readcode', 'trace', 'notebook', 'sim'].includes(env)) {
        expect(verified.runtimeChecked, `${env} should run real verification`).toBe(true)
      }
      if (env === 'readcode') {
        expect(verified.exercise.snippets[0].output.trim()).toBe('4')
        expect(verified.stats.debug.buggyFailed).toBeGreaterThan(0)
      }
      if (env === 'trace') {
        expect(verified.exercise.steps.length).toBeGreaterThanOrEqual(2)
      }
    }
  }, 30_000)

  it('catches broken code, buggy-passing readcode, missing trace calls, and broken simulations', async () => {
    const badCode = await verifyExercisePayload('code', {
      brief: 'Return x + 1',
      starter: 'def f(x): pass',
      reference: 'def f(x): return x - 1',
      tests: [
        { name: 'one', code: 'assert f(1) == 2' },
        { name: 'two', code: 'assert f(2) == 3' },
      ],
    }, { allowExec: true })
    expect(badCode.ok).toBe(false)
    expect(badCode.errors.join('\n')).toMatch(/failed/i)

    const badRead = await verifyExercisePayload('readcode', {
      snippets: [{ code: 'print(1)' }, { code: 'print(2)' }],
      debug: {
        brief: 'fix it',
        buggy: 'def f(x): return x',
        reference: 'def f(x): return x',
        tests: [{ name: 'id', code: 'assert f(1) == 1' }],
      },
    }, { allowExec: true })
    expect(badRead.ok).toBe(false)
    expect(badRead.errors.join('\n')).toMatch(/buggy version passed all tests/i)

    const badTrace = await verifyExercisePayload('trace', {
      brief: 'no trace',
      code: 'x = 1 + 1',
      questions: [],
    }, { allowExec: true })
    expect(badTrace.ok).toBe(false)
    expect(badTrace.errors.join('\n')).toMatch(/at least 2/i)

    const badSim = await verifyExercisePayload('sim', {
      intro: 'bad sim',
      params: [{ name: 'a', label: 'a', min: 0, max: 1, step: 0.1, value: 0.5 }],
      compute: 'return { labels: ["x"], values: [NaN] }',
      questions: [{ ask: 'q', answer: 'a' }],
    }, { allowExec: true })
    expect(badSim.ok).toBe(false)
    expect(badSim.errors.join('\n')).toMatch(/finite numbers/i)
  }, 20_000)
})

describe('seeded climbs and quick reps in /api/share', () => {
  it('validates, stores, and restores seeded exercises, steps env, and seededReps', async () => {
    const store = createStore({})
    const payload = {
      title: 'Seeded Climb',
      objective: 'Master two basics',
      concepts: [
        { id: 'clamp', name: 'Clamp', type: 'skill', summary: 'Clamp values', envs: ['code', 'work', 'readcode'], prereqs: [], pL: 0.1 },
        { id: 'cosine', name: 'Cosine similarity', type: 'procedure', summary: 'Step-by-step cosine', envs: ['steps', 'work', 'sort'], prereqs: ['clamp'], pL: 0.1 },
      ],
      seeded: {
        clamp: { ...ENV_SPECS.code.example, extraSecret: 'should be stripped' },
        cosine: { ...ENV_SPECS.steps.example, env: 'steps' },
      },
      seededReps: [
        { concept: 'clamp', kind: 'predict', setup: 'clamp(x, lo, hi) constrains x to [lo, hi].', prompt: 'What does clamp(15, 0, 10) return?', options: ['10', '15', '0'], answer: 0, why: '15 exceeds hi=10.' },
        { concept: 'cosine', kind: 'recall', setup: 'Cosine similarity divides dot product by the product of vector norms.', prompt: 'What is ||[3, 4]||?', accept: ['5'], why: 'sqrt(9 + 16) = 5.' },
      ],
    }
    const post = await handleShare({ method: 'POST', body: payload, ip: '10.0.0.1' }, store)
    expect(post.status).toBe(200)
    const got = await handleShare({ method: 'GET', query: { id: post.data.id } }, store)
    expect(got.status).toBe(200)
    expect(JSON.stringify(got.data)).not.toContain('extraSecret')
    expect(got.data.seeded.cosine.env).toBe('steps')
    expect(got.data.seededReps).toHaveLength(2)

    const copied = copyClimb({ ...got.data, id: post.data.id })
    expect(validTracks([copied])).toBe(true)
    expect(envForConcept(copied.concepts[1], copied)).toBe('steps')
    expect(envForConcept(copied.concepts[0], copied)).toBe('code')
    expect(copied.seededReps).toHaveLength(2)
  })

  it('rejects seeded exercises with unknown concept IDs or invalid exercise payloads', () => {
    const concepts = [{ id: 'a', name: 'A', type: 'skill', summary: '', prereqs: [], pL: 0.1 }]
    expect(cleanShare({ title: 'T', objective: 'O', concepts, seeded: { nope: ENV_SPECS.code.example } })).toBeNull()
    expect(cleanShare({ title: 'T', objective: 'O', concepts, seeded: { a: { broken: true } } })).toBeNull()
    expect(cleanShare({ title: 'T', objective: 'O', concepts, seededReps: [{ concept: 'nope', kind: 'recall', prompt: 'x', accept: ['y'] }] })).toBeNull()
  })
})

describe('Stepwise MCP over stdio (real CLI subprocess)', () => {
  let client
  let transport
  let tmpDir

  beforeAll(async () => {
    tmpDir = mkdtempSync(join(tmpdir(), 'sw-mcp-stdio-'))
    transport = new StdioClientTransport({
      command: process.execPath,
      args: ['bin/stepwise-mcp.mjs'],
      cwd: process.cwd(),
    })
    client = new Client({ name: 'test-agent', version: '1.0.0' })
    await client.connect(transport)
  }, 20_000)

  afterAll(async () => {
    await client?.close().catch(() => {})
    rmSync(tmpDir, { recursive: true, force: true })
  })

  it('exposes all 18 tools, 3 resources, and 2 prompts', async () => {
    const { tools } = await client.listTools()
    for (const tool of tools) {
      expect(tool.annotations).toMatchObject({
        readOnlyHint: expect.any(Boolean),
        openWorldHint: expect.any(Boolean),
        destructiveHint: expect.any(Boolean),
      })
    }
    expect(tools.map((t) => t.name)).toEqual(expect.arrayContaining(MCP_TOOLS))

    const { resources } = await client.listResources()
    expect(resources.map((r) => r.uri)).toEqual(expect.arrayContaining(['stepwise://environments', 'stepwise://track-format']))

    const codeRes = await client.readResource({ uri: 'stepwise://environments/code' })
    expect(JSON.parse(codeRes.contents[0].text)).toMatchObject({ env: 'code', tier: 'basic', taskType: 'skill' })

    const { prompts } = await client.listPrompts()
    expect(prompts.map((p) => p.name)).toEqual(expect.arrayContaining(['convert_exercise', 'convert_exercise_set']))
    const prompt = await client.getPrompt({ name: 'convert_exercise', arguments: { source_material: 'Write fib(n)' } })
    expect(prompt.messages[0].content.text).toContain('Write fib(n)')
  })

  it('recommends environments, verifies exercises with real Python, and builds valid Stepwise import JSON on disk', async () => {
    const basic = parseToolJson(await client.callTool({ name: 'list_environments', arguments: { tier: 'basic' } }))
    expect(basic.environments.map((e) => e.env)).toEqual(BASIC_ENVS)

    const rec = parseToolJson(await client.callTool({
      name: 'recommend_environment',
      arguments: { description: 'Implement a Python function binary_search(nums, target) with unit tests.' },
    }))
    expect(rec.recommendations[0].env).toBe('code')
    expect(rec.topSchema.env).toBe('code')

    const verified = parseToolJson(await client.callTool({
      name: 'verify_exercise',
      arguments: { env: 'readcode', exercise: ENV_SPECS.readcode.example },
    }))
    expect(verified.ok).toBe(true)
    expect(verified.runtimeChecked).toBe(true)
    expect(verified.exercise.snippets[0].output.trim()).toBe('4')

    const outPath = join(tmpDir, 'climb.json')
    const built = parseToolJson(await client.callTool({
      name: 'build_stepwise_import',
      arguments: {
        title: 'Python Fundamentals',
        objective: 'Practice clamping, conceptual stability, and guided cosine similarity',
        output_path: outPath,
        steps: [
          { name: 'Clamp a number', env: 'code', summary: 'Write clamp(x, lo, hi)', exercise: ENV_SPECS.code.example },
          { name: 'Stable softmax', env: 'explain', summary: 'Why subtracting max prevents overflow', prereqs: ['clamp-a-number'], exercise: ENV_SPECS.explain.example },
          { name: 'Cosine similarity', env: 'steps', summary: 'Guided dot product and norm', prereqs: ['clamp-a-number'], exercise: ENV_SPECS.steps.example },
        ],
      },
    }))
    expect(built.ok).toBe(true)
    expect(built.savedTo).toBe(outPath)
    const parsed = parseData(readFileSync(outPath, 'utf8'))
    expect(parsed.tracks).toHaveLength(1)
    expect(parsed.tracks[0].concepts.map((c) => c.id)).toEqual(['clamp-a-number', 'stable-softmax', 'cosine-similarity'])
    expect(parsed.tracks[0].seeded['cosine-similarity'].env).toBe('steps')
  }, 25_000)

  it('builds Reading items, Interview climbs, Quick Reps, Document chunks/passages, and deterministic scores', async () => {
    const post = 'Active retrieval strengthens long-term memory far more than re-reading notes. Spacing sessions across days slows short-term fluency but prevents rapid forgetting.'
    const reading = parseToolJson(await client.callTool({
      name: 'build_reading_item',
      arguments: {
        title: 'Memory Systems',
        url: 'https://example.com/memory',
        text: post,
        ideas: [{
          name: 'Retrieval effect',
          excerpt: 'Active retrieval strengthens long-term memory far more than re-reading notes.',
          takeaway: 'Self-quizzing outperforms passive re-reading.',
          predict: { ask: 'Which builds stronger retention?', options: ['Retrieval', 'Re-reading'], answer: 0 },
          recall: { ask: 'Why test yourself instead of re-reading?', options: ['Stronger long-term memory', 'Takes less effort'], answer: 0 },
        }],
        highlights: ['Spacing sessions across days slows short-term fluency but prevents rapid forgetting.'],
      },
    }))
    expect(reading.ok).toBe(true)
    expect(reading.stats).toMatchObject({ keptIdeas: 1, keptHighlights: 1 })
    expect(parseData(JSON.stringify(reading.importJson)).tracks[0].kind).toBe('reading')

    const check = { ask: 'What fills up?', options: ['The context', 'The disk'], answer: 0 }
    const video = parseToolJson(await client.callTool({
      name: 'build_post_video',
      arguments: {
        posts: [{ title: 'Why agents forget', url: 'https://a.example', text: 'An agent only sees what fits. Early turns fall out of the window.' }, { title: 'Editable memory' }],
        theme: 'agent memory',
        ideas: [
          { claim: 'Early turns fall out of the context window.', sources: [{ post: 0, quote: 'Early turns fall out of the window.' }], check },
          { claim: 'A made-up quote is dropped.', sources: [{ post: 0, quote: 'This line is not in the post at all.' }], check },
          { claim: 'Editable memory keeps what matters.', sources: [{ post: 1, quote: 'Agents should edit their own memory.' }], check },
        ],
        video: {
          open: 'What should an agent keep?',
          scenes: [{ title: 'Why early turns vanish', picture: 'A robot drops old pages off a desk.', ideas: ['k2'], kind: 'flow',
            nodes: [{ id: 'ctx', label: 'Context', row: 0, col: 0 }, { id: 'old', label: 'Old turns', row: 0, col: 1 }], edges: [{ id: 'e', from: 'ctx', to: 'old', label: 'drops' }],
            steps: [{ says: 'The window fills.', show: ['ctx'], idea: 'k0' }, { says: 'Old turns drop out.', show: ['old', 'e'] }] }],
        },
      },
    }))
    expect(video.ok).toBe(true)
    expect(video.stats).toMatchObject({ keptIdeas: 2, droppedIdeas: 1, droppedQuotes: ['idea 1, quote 0'], scenes: 1 })
    const session = parseData(JSON.stringify(video.importJson)).tracks[0].reading.many
    expect(session.mode).toBe('watch')
    expect(session.work.scenes[0].picture).toBe('A robot drops old pages off a desk.')
    // The caller's k2 is the second idea kept, so it becomes k1.
    expect(session.work.scenes[0].ideas).toEqual(['k1'])
    expect(session.work.scenes[0].steps[0].idea).toBe('k0')
    expect(session.work.open).toBe('What should an agent keep?')

    const interview = parseToolJson(await client.callTool({
      name: 'build_interview_climb',
      arguments: {
        format: 'recruiter',
        objective: 'Robotics field engineer recruiter screen',
        context: 'Built autonomous warehouse robots in C++ and ROS2.',
      },
    }))
    expect(interview.ok).toBe(true)
    expect(interview.summary).toMatchObject({ format: 'recruiter', hasContext: true })
    expect(interview.importJson.tracks[0].concepts.some((c) => c.id === 'field')).toBe(true)

    const prep = parseToolJson(await client.callTool({
      name: 'build_role_prep',
      arguments: {
        role: { title: 'Controls Engineer', company: 'Northwind Systems' },
        skills: [{ name: 'PLC programming', required: true, evidenced: true }, { name: 'Ladder logic', required: true, evidenced: false }, { name: 'SCADA', required: false, evidenced: false }],
        facts: ['Wired 12 conveyor stations.'],
        interview: { stage: 'behavioral' },
        source: 'Placement portal',
      },
    }))
    expect(prep.ok).toBe(true)
    expect(prep.summary).toMatchObject({ gaps: ['Ladder logic', 'SCADA'], stage: 'behavioral' })
    expect(prep.fragment.startsWith('#prep=')).toBe(true)
    expect(parseData(JSON.stringify(prep.importJson)).tracks.map((t) => t.concepts[0].name)).toEqual(['Ladder logic', 'A time you took ownership'])
    const refused = parseToolJson(await client.callTool({ name: 'build_role_prep', arguments: { role: { title: 'Dev' }, interview: { stage: 'technical' } } }))
    expect(refused).toMatchObject({ ok: false, error: 'A technical round needs at least one required skill to ask about.' })

    const reps = parseToolJson(await client.callTool({
      name: 'build_quick_reps',
      arguments: {
        track: interview.importJson.tracks[0],
        items: [{
          concept: 'intro',
          kind: 'recall',
          setup: 'Recruiter screens open with a tight background pitch.',
          prompt: 'Target length in seconds for your opener?',
          accept: ['60', '60-90', '90'],
          why: 'Keep the opener concise at 60-90 seconds.',
        }],
      },
    }))
    expect(reps.ok).toBe(true)
    expect(reps.importJson.tracks[0].seededReps).toHaveLength(1)

    const docText = '# Attention\nScaled dot-product attention divides by sqrt(d_k) so softmax gradients do not saturate.\n\n' + 'Padding text. '.repeat(500) + '\n\n# RoPE\nRotary positional embeddings rotate query and key pairs by angle m*theta so dot products depend on relative offset.'
    const chunks = parseToolJson(await client.callTool({ name: 'chunk_document', arguments: { text: docText, title: 'Transformer Notes' } }))
    expect(chunks.ok).toBe(true)
    expect(chunks.sectionCount).toBeGreaterThanOrEqual(2)

    const passages = parseToolJson(await client.callTool({
      name: 'extract_passages',
      arguments: { text: docText, concept: { name: 'RoPE rotary embeddings', summary: 'Relative offset via rotation' }, budget: 2000 },
    }))
    expect(passages.ok).toBe(true)
    expect(passages.passages).toContain('Rotary positional embeddings')

    const attempt = parseToolJson(await client.callTool({ name: 'score_practice_attempt', arguments: { action: 'record_attempt', score: 100, now: 1_000_000 } }))
    expect(attempt.ok).toBe(true)
    expect(attempt.concept.pL).toBeGreaterThan(0.1)

    const stepEq = parseToolJson(await client.callTool({ name: 'score_practice_attempt', arguments: { action: 'check_step', answer: '$x + 1$', expected: 'x+1.' } }))
    expect(stepEq.match).toBe(true)

    const recallEq = parseToolJson(await client.callTool({ name: 'score_practice_attempt', arguments: { action: 'check_recall', answer: 'O(log n)', accept: ['o(log n)'] } }))
    expect(recallEq.match).toBe(true)

    const work = parseToolJson(await client.callTool({
      name: 'score_practice_attempt',
      arguments: { action: 'score_work', raw_grading: { steps: [{ n: 1, grade: 'good' }, { n: 2, grade: 'brilliant' }], complete: true }, step_count: 2 },
    }))
    expect(work.score).toBe(100)
  }, 20_000)

  it('imports local exercise directories and inventories CS336-style adapter repos', async () => {
    const stdDir = join(tmpDir, 'std-repo', '01_math')
    mkdirSync(stdDir, { recursive: true })
    writeFileSync(join(tmpDir, 'std-repo', 'README.md'), '# Local Math Pack\n')
    writeFileSync(join(stdDir, 'problem.py'), '"""Add two numbers."""\ndef add(a, b):\n    pass\n')
    writeFileSync(join(stdDir, 'solution.py'), 'def add(a, b):\n    return a + b\n')
    writeFileSync(join(stdDir, 'test_solution.py'), 'from .solution import add\ndef test_pos():\n    assert add(2, 3) == 5\ndef test_zero():\n    assert add(0, 0) == 0\n')

    const imported = parseToolJson(await client.callTool({ name: 'import_local_exercises', arguments: { directory: join(tmpDir, 'std-repo') } }))
    expect(imported.ok).toBe(true)
    expect(imported.importedCount).toBe(1)
    expect(validTracks(imported.importJson.tracks)).toBe(true)

    const csDir = join(tmpDir, 'cs336-like', 'tests')
    mkdirSync(csDir, { recursive: true })
    writeFileSync(join(tmpDir, 'cs336-like', 'pyproject.toml'), 'dependencies = ["torch~=2.11", "einops>=0.8", "jaxtyping>=0.3"]\n')
    writeFileSync(join(tmpDir, 'cs336-like', 'assignment1.pdf'), '%PDF-1.4')
    writeFileSync(join(csDir, 'adapters.py'), 'def run_softmax(x, dim: int):\n    raise NotImplementedError\n')
    writeFileSync(join(csDir, 'test_nn.py'), 'def test_softmax(numpy_snapshot):\n    pass\n')

    const inv = parseToolJson(await client.callTool({ name: 'import_local_exercises', arguments: { directory: join(tmpDir, 'cs336-like') } }))
    expect(inv.ok).toBe(true)
    expect(inv.autoImported).toBe(false)
    expect(inv.adapters[0].functions[0].name).toBe('run_softmax')
    expect(inv.testFiles[0].tests[0]).toEqual({ name: 'test_softmax', params: 'numpy_snapshot' })
    expect(inv.pdfs).toEqual(['assignment1.pdf'])
    expect(inv.dependencies).toEqual(expect.arrayContaining(['torch', 'einops', 'jaxtyping']))
  })

  it('tracks learner progress and merges climbs into a local library JSON preserving mastery', async () => {
    const libPath = join(tmpDir, 'library.json')
    const saved1 = parseToolJson(await client.callTool({
      name: 'save_climb_to_library',
      arguments: {
        library_path: libPath,
        title: 'Core ML',
        objective: 'Master softmax and clamp',
        steps: [
          { id: 'clamp', name: 'Clamp', env: 'code', exercise: ENV_SPECS.code.example },
          { id: 'softmax', name: 'Softmax', env: 'explain', prereqs: ['clamp'], exercise: ENV_SPECS.explain.example },
        ],
      },
    }))
    expect(saved1.ok).toBe(true)
    expect(saved1.action).toBe('added')

    const lib = parseData(readFileSync(libPath, 'utf8'))
    lib.tracks[0].concepts[0].pL = 0.96
    lib.tracks[0].concepts[0].attempts = 2
    lib.tracks[0].concepts[0].review = { ease: 2.5, reps: 1, interval: 1, due: 1_000 }
    lib.tracks[0].concepts[1].misses = 1
    lib.tracks[0].log.push({ conceptId: 'softmax', env: 'explain', score: 45, at: Date.now(), ms: 1000, note: 'missed underflow point' })
    writeFileSync(libPath, JSON.stringify(lib, null, 2))

    const progress = parseToolJson(await client.callTool({ name: 'get_learner_progress', arguments: { library_path: libPath } }))
    expect(progress.ok).toBe(true)
    expect(progress.tracks[0].mastered).toBe(1)
    expect(progress.tracks[0].dueReviews).toHaveLength(1)
    expect(progress.tracks[0].weakSpots[0]).toMatchObject({ id: 'softmax', misses: 1, recentNotes: ['missed underflow point'] })

    const merged = parseToolJson(await client.callTool({
      name: 'save_climb_to_library',
      arguments: {
        library_path: libPath,
        title: 'Core ML',
        objective: 'Master softmax and clamp',
        mode: 'merge',
        steps: [
          { id: 'clamp', name: 'Clamp', env: 'code', exercise: ENV_SPECS.code.example },
          { id: 'softmax', name: 'Softmax', env: 'explain', prereqs: ['clamp'], exercise: ENV_SPECS.explain.example },
          { id: 'drill-ml', name: 'ML Recall', env: 'drill', prereqs: ['softmax'], exercise: ENV_SPECS.drill.example },
        ],
      },
    }))
    expect(merged.ok).toBe(true)
    expect(merged.action).toBe('merged')
    const after = parseData(readFileSync(libPath, 'utf8'))
    expect(after.tracks).toHaveLength(1)
    expect(after.tracks[0].concepts).toHaveLength(3)
    expect(after.tracks[0].concepts[0].pL).toBe(0.96)
  }, 20_000)

  it('patches one step of a saved climb and leaves everything else as it was', async () => {
    const libPath = join(tmpDir, 'patch-library.json')
    const saved = parseToolJson(await client.callTool({
      name: 'save_climb_to_library',
      arguments: {
        library_path: libPath,
        title: 'Patch me',
        objective: 'Change one field only',
        steps: [
          { id: 'clamp', name: 'Clamp', env: 'code', exercise: ENV_SPECS.code.example },
          { id: 'softmax', name: 'Softmax', env: 'explain', prereqs: ['clamp'], exercise: ENV_SPECS.explain.example },
        ],
      },
    }))
    expect(saved.ok).toBe(true)
    const lib = JSON.parse(readFileSync(libPath, 'utf8'))
    lib.tracks[0].concepts[1].pL = 0.7
    lib.tracks[0].log.push({ conceptId: 'softmax', env: 'explain', score: 60, at: 1, ms: 1, note: 'n' })
    writeFileSync(libPath, JSON.stringify(lib, null, 2))
    const before = JSON.parse(readFileSync(libPath, 'utf8'))

    const call = async (args) => parseToolJson(await client.callTool({ name: 'patch_exercise', arguments: { library_path: libPath, track_id: saved.trackId, ...args } }))
    const patched = await call({ step_id: 'softmax', exercise_fields: { question: 'Why subtract the max before exponentiating in softmax?' }, step_fields: { summary: 'Stable softmax' } })
    expect(patched).toMatchObject({ ok: true, stepId: 'softmax', changed: { exercise: ['question'], step: ['summary'] }, verification: { env: 'explain', ok: true } })

    const after = JSON.parse(readFileSync(libPath, 'utf8'))
    expect(after.tracks[0].seeded.softmax.question).toBe('Why subtract the max before exponentiating in softmax?')
    expect(after.tracks[0].concepts[1].summary).toBe('Stable softmax')
    const strip = (d) => {
      const t = structuredClone(d.tracks[0])
      delete t.updatedAt
      delete t.seeded.softmax.question
      delete t.concepts[1].summary
      return t
    }
    expect(strip(after)).toEqual(strip(before))

    const removed = await call({ step_id: 'softmax', exercise_fields: { reference: null } })
    expect(removed.ok).toBe(true)
    expect(JSON.parse(readFileSync(libPath, 'utf8')).tracks[0].seeded.softmax).not.toHaveProperty('reference')

    const unchanged = readFileSync(libPath, 'utf8')
    const broken = await call({ step_id: 'softmax', exercise_fields: { rubric: [] } })
    expect(broken.ok).toBe(false)
    expect(broken.verification.ok).toBe(false)
    expect((await call({ step_id: 'nope', step_fields: { name: 'X' } })).error).toMatch(/no step with id "nope"/)
    expect((await call({ step_id: 'clamp', step_fields: { prereqs: ['clamp'] } })).ok).toBe(false)
    expect((await call({ step_id: 'clamp' })).ok).toBe(false)
    expect(readFileSync(libPath, 'utf8')).toBe(unchanged)
  }, 20_000)
})

describe('Stepwise MCP over Streamable HTTP (/api/mcp) + account sync + PyTorch sandbox hook', () => {
  let server
  let baseUrl
  let store

  beforeAll(async () => {
    store = createStore({})
    server = createServer(async (req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1')
      if (url.pathname === '/api/mcp') return handleMcpHttp(req, res, { store, allowExec: false, baseUrl })
      let raw = ''
      for await (const chunk of req) raw += chunk
      const body = raw ? JSON.parse(raw) : null
      if (url.pathname === '/api/data') return respond(res, await handleData({ method: req.method, body, cookie: req.headers.cookie ?? '' }, store), false)
      if (url.pathname === '/api/pytorch') {
        return respond(res, { status: 200, data: { setup: null, stdout: '', tests: body.tests.map((t) => ({ name: t.name, ok: true, err: '', ms: 2 })) } }, false)
      }
      res.statusCode = 404
      res.end()
    })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    baseUrl = `http://127.0.0.1:${server.address().port}`
  })

  afterAll(() => {
    server?.close()
  })

  it('supports sharing, listing, fetching/remixing climbs, synced account push/read, and blocks local filesystem on HTTP', async () => {
    const info = await fetch(`${baseUrl}/api/mcp`).then((r) => r.json())
    expect(info).toMatchObject({ name: 'stepwise', transport: 'streamable-http', runtimeVerification: false, tools: MCP_TOOLS })

    const client = new Client({ name: 'remote-agent', version: '1.0.0' })
    const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/api/mcp`))
    await client.connect(transport)

    const schema = parseToolJson(await client.callTool({ name: 'get_environment_schema', arguments: { env: 'drill' } }))
    expect(schema.env).toBe('drill')

    const shared = parseToolJson(await client.callTool({
      name: 'share_stepwise_climb',
      arguments: {
        title: 'Complexity Drill',
        objective: 'Memorize core complexities and order training steps',
        publish: true,
        steps: [
          { name: 'Big-O flashcards', env: 'drill', exercise: ENV_SPECS.drill.example },
          { name: 'Training loop order', env: 'sort', prereqs: ['big-o-flashcards'], exercise: ENV_SPECS.sort.example },
        ],
      },
    }))
    expect(shared.ok).toBe(true)
    expect(shared.url).toMatch(new RegExp(`^${baseUrl}/c/[A-Za-z0-9]{10}$`))
    expect(shared.seededCount).toBe(2)

    const listed = parseToolJson(await client.callTool({ name: 'list_public_climbs', arguments: { query: 'complexity' } }))
    expect(listed.ok).toBe(true)
    expect(listed.climbs.map((c) => c.id)).toContain(shared.id)

    const fetched = parseToolJson(await client.callTool({ name: 'get_shared_climb', arguments: { id_or_url: shared.id } }))
    expect(fetched.ok).toBe(true)
    expect(fetched.seededCount).toBe(2)
    expect(validTracks(fetched.importJson.tracks)).toBe(true)

    const localBlocked = parseToolJson(await client.callTool({ name: 'import_local_exercises', arguments: { directory: '.' } }))
    expect(localBlocked.ok).toBe(false)

    const reg = await handleAuth({ method: 'POST', body: { action: 'register', username: 'mcpuser', password: 'correct horse' } }, store)
    const cookie = `sw_session=${reg.token}`
    const synced = parseToolJson(await client.callTool({
      name: 'save_climb_to_library',
      arguments: { session_cookie: cookie, base_url: baseUrl, track: fetched.importJson.tracks[0] },
    }))
    expect(synced.ok).toBe(true)
    expect(synced.version).toBe(1)

    const remoteProg = parseToolJson(await client.callTool({
      name: 'get_learner_progress',
      arguments: { session_cookie: cookie, base_url: baseUrl },
    }))
    expect(remoteProg.ok).toBe(true)
    expect(remoteProg.tracks[0].title).toBe('Complexity Drill')

    const read = parseToolJson(await client.callTool({ name: 'get_climb_exercises', arguments: { session_cookie: cookie, base_url: baseUrl, track_id: 'Complexity Drill' } }))
    expect(read.ok).toBe(true)
    const step = read.steps[0]
    const cards = step.exercise.cards.map((c) => ({ ...c, front: `**${c.front}**` }))
    const reformatted = parseToolJson(await client.callTool({
      name: 'reformat_exercise_text',
      arguments: { session_cookie: cookie, base_url: baseUrl, track_id: read.trackId, edits: [{ step_id: step.id, exercise: { ...step.exercise, cards } }] },
    }))
    expect(reformatted).toMatchObject({ ok: true, version: 2 })
    const reread = parseToolJson(await client.callTool({ name: 'get_climb_exercises', arguments: { session_cookie: cookie, base_url: baseUrl, track_id: read.trackId } }))
    expect(reread.steps[0].exercise.cards).toEqual(cards)

    await client.close()
  }, 20_000)

  it('verifies server-runtime PyTorch code exercises against /api/pytorch when opted in', async () => {
    const res = await verifyExercisePayload('code', {
      brief: 'Use a non-installed module on server sandbox.',
      starter: 'import _stepwise_fake_torch\ndef f(x): pass\n',
      reference: 'import _stepwise_fake_torch\ndef f(x): return x\n',
      runtime: 'server',
      needs: ['_stepwise_fake_torch'],
      tests: [
        { name: 'one', code: 'assert f(1) == 1' },
        { name: 'two', code: 'assert f(2) == 2' },
      ],
    }, { allowExec: true, pytorchUrl: `${baseUrl}/api/pytorch` })
    expect(res.ok).toBe(true)
    expect(res.runtimeChecked).toBe(true)
    expect(res.stats.sandbox).toBe('pytorch')
  })
})

describe('Stepwise hosted MCP OAuth 2.1 flow (ChatGPT / Claude / Cursor)', () => {
  let server
  let baseUrl
  let store

  beforeAll(async () => {
    store = createStore({})
    server = createServer((req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1')
      if (url.pathname === '/api/mcp') return handleMcpHttp(req, res, { store, allowExec: false, baseUrl, requireAuth: true })
      if (url.pathname === '/api/oauth' || url.pathname.startsWith('/oauth/') || url.pathname.startsWith('/.well-known/oauth-')) {
        return handleOAuthHttp(req, res, { store, baseUrl, secure: false })
      }
      res.statusCode = 404
      res.end()
    })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    baseUrl = `http://127.0.0.1:${server.address().port}`
  })

  afterAll(() => {
    server?.close()
  })

  it('challenges unauthenticated callers with 401 + WWW-Authenticate, completes PKCE OAuth login, syncs directly to the user account, refreshes, and revokes on password change', async () => {
    const unauth = await fetch(`${baseUrl}/api/mcp`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
    expect(unauth.status).toBe(401)
    expect(unauth.headers.get('www-authenticate')).toContain(`${baseUrl}/.well-known/oauth-protected-resource/api/mcp`)

    const resMeta = await fetch(`${baseUrl}/.well-known/oauth-protected-resource/api/mcp`).then((r) => r.json())
    expect(resMeta).toMatchObject({ resource: `${baseUrl}/api/mcp`, authorization_servers: [baseUrl] })

    const asMeta = await fetch(`${baseUrl}/.well-known/oauth-authorization-server`).then((r) => r.json())
    expect(asMeta).toMatchObject({
      issuer: baseUrl,
      authorization_endpoint: `${baseUrl}/oauth/authorize`,
      token_endpoint: `${baseUrl}/oauth/token`,
      registration_endpoint: `${baseUrl}/oauth/register`,
      code_challenge_methods_supported: ['S256'],
    })

    const redirectUri = 'https://chatgpt.com/connector_platform_oauth_redirect'
    const regRes = await fetch(asMeta.registration_endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ client_name: 'ChatGPT', redirect_uris: [redirectUri], token_endpoint_auth_method: 'none' }),
    })
    expect(regRes.status).toBe(201)
    const { client_id: clientId } = await regRes.json()

    const verifier = 'a'.repeat(48)
    const challenge = createHash('sha256').update(verifier).digest('base64url')
    const authUrl = `${asMeta.authorization_endpoint}?response_type=code&client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent(redirectUri)}&code_challenge=${encodeURIComponent(challenge)}&code_challenge_method=S256&state=st123`

    const begin = async () => {
      const res = await fetch(authUrl, { redirect: 'manual' })
      expect(res.status).toBe(302)
      expect(res.headers.get('location')).toMatch(/^\/connect#[\w-]{32}$/)
      return { csrf: res.headers.get('location').split('#')[1], cookie: res.headers.get('set-cookie').split(';')[0] }
    }
    const post = (flow, cookie, decision, proof = '') => fetch(asMeta.authorization_endpoint, {
      method: 'POST', redirect: 'manual', headers: { cookie },
      body: new URLSearchParams({ csrf: flow.csrf, decision, proof }),
    })
    const first = await begin()
    const second = await begin()
    expect((await post(first, second.cookie, 'inspect')).status).toBe(400)
    const cookies = `${first.cookie}; ${second.cookie}`
    const guest = await (await post(first, cookies, 'inspect')).json()
    expect(guest).toMatchObject({ username: null, clientName: 'ChatGPT', host: 'chatgpt.com' })
    expect((await post(first, cookies, 'approve')).status).toBe(303)

    const account = await handleAuth({ method: 'POST', body: {
      action: 'register', username: 'oauthuser', password: 'correct horse battery',
    } }, store)
    const sessionCookieHeader = `sw_session=${account.token}`
    const signedIn = `${cookies}; ${sessionCookieHeader}`
    const details = await (await post(first, signedIn, 'inspect')).json()
    expect(details.username).toBe('oauthuser')
    const submitRes = await post(first, signedIn, 'approve', details.proof)
    expect(submitRes.status).toBe(302)
    expect((await post(first, signedIn, 'approve', details.proof)).status).toBe(303)
    const callback = new URL(submitRes.headers.get('location'))
    expect(`${callback.origin}${callback.pathname}`).toBe(redirectUri)
    expect(callback.searchParams.get('state')).toBe('st123')
    const code = callback.searchParams.get('code')
    expect(code).toMatch(/^sw_code_/)
    const badPkce = await fetch(asMeta.token_endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri, client_id: clientId, code_verifier: 'b'.repeat(48) }),
    })
    expect(badPkce.status).toBe(400)

    const { proof } = await (await post(second, signedIn, 'inspect')).json()
    const other = await handleAuth({ method: 'POST', body: {
      action: 'register', username: 'anotheruser', password: 'another test password',
    } }, store)
    const changed = await post(second, `${cookies}; sw_session=${other.token}`, 'approve', proof)
    expect(changed.headers.get('location')).toBe('/connect#expired')
    const submitRes2 = await post(second, signedIn, 'approve', proof)
    const code2 = new URL(submitRes2.headers.get('location')).searchParams.get('code')

    const tokRes = await fetch(asMeta.token_endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code: code2, redirect_uri: redirectUri, client_id: clientId, code_verifier: verifier }),
    })
    expect(tokRes.status).toBe(200)
    const tokens = await tokRes.json()
    expect(tokens.token_type).toBe('Bearer')
    expect(tokens.access_token).toMatch(/^sw_at_/)
    expect(tokens.refresh_token).toMatch(/^sw_rt_/)

    const client = new Client({ name: 'chatgpt-connector', version: '1.0.0' })
    const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/api/mcp`), {
      requestInit: { headers: { authorization: `Bearer ${tokens.access_token}` } },
    })
    await client.connect(transport)

    const who = parseToolJson(await client.callTool({ name: 'whoami', arguments: {} }))
    expect(who).toMatchObject({ authenticated: true, username: 'oauthuser', canReadAccount: true, canWriteAccount: true })

    const saved = parseToolJson(await client.callTool({
      name: 'save_climb_to_library',
      arguments: {
        title: 'OAuth Synced Climb',
        objective: 'Verify direct account save from ChatGPT',
        steps: [{ name: 'Big-O recall', env: 'drill', exercise: ENV_SPECS.drill.example }],
      },
    }))
    expect(saved).toMatchObject({ ok: true, account: 'oauthuser', action: 'added', version: 1, totalTracks: 1 })

    const prog = parseToolJson(await client.callTool({ name: 'get_learner_progress', arguments: {} }))
    expect(prog).toMatchObject({ ok: true, account: { username: 'oauthuser', version: 1 }, goalCount: 1 })
    expect(prog.tracks[0].title).toBe('OAuth Synced Climb')

    await client.close()

    const refreshed = await fetch(asMeta.token_endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: clientId }),
    }).then((r) => r.json())
    expect(refreshed.access_token).toMatch(/^sw_at_/)
    expect(refreshed.refresh_token).not.toBe(tokens.refresh_token)

    await changePassword(store, sessionCookieHeader, { password: 'correct horse battery', next: 'brand new secret pass' })
    const revoked = await fetch(`${baseUrl}/api/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${refreshed.access_token}` },
      body: '{}',
    })
    expect(revoked.status).toBe(401)
    expect(revoked.headers.get('www-authenticate')).toContain('error="invalid_token"')
  }, 20_000)
})
