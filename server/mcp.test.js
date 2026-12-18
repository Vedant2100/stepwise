import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { handleMcpHttp } from '../api/mcp.js'
import { envForConcept } from '../src/lib/planner.js'
import { ALL_ENVS, BASIC_ENVS, ENV_SPECS, validateExercise } from '../src/lib/schemas.js'
import { copyClimb } from '../src/lib/share.js'
import { parseData, validTracks } from '../src/lib/storage.js'
import { cleanShare, handleShare } from './share.js'
import { createStore } from './store.js'
import { verifyExercisePayload } from './verify-local.js'

const parseToolJson = (result) => JSON.parse(result.content[0].text)

describe('StepWise exercise schemas & local verification', () => {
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

describe('seeded climbs in /api/share', () => {
  it('validates, stores, and restores seeded exercises including explicit steps workspace', async () => {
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
    }
    const post = await handleShare({ method: 'POST', body: payload, ip: '10.0.0.1' }, store)
    expect(post.status).toBe(200)
    const got = await handleShare({ method: 'GET', query: { id: post.data.id } }, store)
    expect(got.status).toBe(200)
    expect(JSON.stringify(got.data)).not.toContain('extraSecret')
    expect(got.data.seeded.cosine.env).toBe('steps')

    const copied = copyClimb({ ...got.data, id: post.data.id })
    expect(validTracks([copied])).toBe(true)
    expect(envForConcept(copied.concepts[1], copied)).toBe('steps')
    expect(envForConcept(copied.concepts[0], copied)).toBe('code')
  })

  it('rejects seeded exercises with unknown concept IDs or invalid exercise payloads', () => {
    const concepts = [{ id: 'a', name: 'A', type: 'skill', summary: '', prereqs: [], pL: 0.1 }]
    expect(cleanShare({ title: 'T', objective: 'O', concepts, seeded: { nope: ENV_SPECS.code.example } })).toBeNull()
    expect(cleanShare({ title: 'T', objective: 'O', concepts, seeded: { a: { broken: true } } })).toBeNull()
  })
})

describe('StepWise MCP over stdio (real CLI subprocess)', () => {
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

  it('exposes tools, resources, and prompts', async () => {
    const { tools } = await client.listTools()
    expect(tools.map((t) => t.name)).toEqual(expect.arrayContaining([
      'list_environments',
      'get_environment_schema',
      'recommend_environment',
      'verify_exercise',
      'build_stepwise_import',
      'share_stepwise_climb',
      'import_github_exercises',
    ]))

    const { resources } = await client.listResources()
    expect(resources.map((r) => r.uri)).toEqual(expect.arrayContaining(['stepwise://environments', 'stepwise://track-format']))

    const codeRes = await client.readResource({ uri: 'stepwise://environments/code' })
    expect(JSON.parse(codeRes.contents[0].text)).toMatchObject({ env: 'code', tier: 'basic', taskType: 'skill' })

    const { prompts } = await client.listPrompts()
    expect(prompts.map((p) => p.name)).toEqual(expect.arrayContaining(['convert_exercise', 'convert_exercise_set']))
    const prompt = await client.getPrompt({ name: 'convert_exercise', arguments: { source_material: 'Write fib(n)' } })
    expect(prompt.messages[0].content.text).toContain('Write fib(n)')
  })

  it('recommends environments, verifies exercises with real Python, and builds valid StepWise import JSON on disk', async () => {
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
})

describe('StepWise MCP over Streamable HTTP (/api/mcp)', () => {
  let server
  let baseUrl
  let store

  beforeAll(async () => {
    store = createStore({})
    server = createServer((req, res) => {
      if (req.url === '/api/mcp') return handleMcpHttp(req, res, { store, allowExec: false, baseUrl })
      res.statusCode = 404
      res.end()
    })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    baseUrl = `http://127.0.0.1:${server.address().port}`
  })

  afterAll(() => {
    server?.close()
  })

  it('serves a discovery card on GET and supports full MCP tool calls + one-click sharing over Streamable HTTP', async () => {
    const info = await fetch(`${baseUrl}/api/mcp`).then((r) => r.json())
    expect(info).toMatchObject({ name: 'stepwise', transport: 'streamable-http', runtimeVerification: false })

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
        steps: [
          { name: 'Big-O flashcards', env: 'drill', exercise: ENV_SPECS.drill.example },
          { name: 'Training loop order', env: 'sort', prereqs: ['big-o-flashcards'], exercise: ENV_SPECS.sort.example },
        ],
      },
    }))
    expect(shared.ok).toBe(true)
    expect(shared.url).toMatch(new RegExp(`^${baseUrl}/c/[A-Za-z0-9]{10}$`))
    expect(shared.seededCount).toBe(2)

    const fetched = await handleShare({ method: 'GET', query: { id: shared.id } }, store)
    expect(fetched.status).toBe(200)
    expect(Object.keys(fetched.data.seeded)).toEqual(['big-o-flashcards', 'training-loop-order'])

    await client.close()
  }, 20_000)
})
