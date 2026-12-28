import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { buildTrackFromSteps, ENV_SPECS } from '../src/lib/schemas.js'
import { createStepwiseMcpServer } from './mcp.js'
import { createStore } from './store.js'
import { load, save } from './sync.js'
import { textOnlyChanges } from './textedit.js'

const json = (r) => JSON.parse(r.content[0].text)
const ALICE = { userId: 'u-alice', username: 'alice', scope: 'stepwise:read stepwise:write' }
const BOB = { userId: 'u-bob', username: 'bob', scope: 'stepwise:read stepwise:write' }

async function connect(store, user, extra = {}) {
  const server = createStepwiseMcpServer({ store, user, allowExec: false, ...extra })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await server.connect(a)
  const client = new Client({ name: 'test-agent', version: '1.0.0' })
  await client.connect(b)
  return { call: async (name, args = {}) => json(await client.callTool({ name, arguments: args })), close: () => client.close() }
}

function climb(title) {
  const built = buildTrackFromSteps({
    title,
    objective: `Practice ${title}`,
    steps: [
      { id: 'clamp', name: 'Clamp', env: 'code', exercise: ENV_SPECS.code.example },
      { id: 'big-o', name: 'Big-O', env: 'drill', exercise: ENV_SPECS.drill.example },
      { id: 'stages', name: 'Stages', env: 'sort', exercise: ENV_SPECS.sort.example },
      { id: 'search', name: 'Search', env: 'trace', exercise: ENV_SPECS.trace.example },
      { id: 'cosine', name: 'Cosine', env: 'steps', exercise: ENV_SPECS.steps.example },
    ],
  })
  const track = built.track
  track.concepts[0] = { ...track.concepts[0], pL: 0.8, attempts: 3, misses: 1, review: { ease: 2.5, reps: 2, interval: 3, due: 1_900_000_000_000 } }
  track.log = [{ conceptId: 'clamp', env: 'code', score: 90, at: 1, ms: 1, note: 'fine' }]
  return track
}

async function seedAccount(store, user, tracks) {
  const cur = await load(store, user.userId)
  const res = await save(store, user.userId, { version: cur.version, tracks, deleted: [] })
  expect(res.status).toBe(200)
}

describe('textOnlyChanges', () => {
  it('lets text change and names every other field that differs', () => {
    const before = ENV_SPECS.code.example
    expect(textOnlyChanges('code', before, { ...before, brief: '**Write** `clamp(x, lo, hi)`.', hints: ['$x$ first', 'Use `min`'] })).toEqual({
      changed: ['brief', 'hints[0]', 'hints[1]'], errors: [], warnings: [],
    })
    const iv = ENV_SPECS.interview.example
    expect(textOnlyChanges('interview', iv, { ...iv, role: '**Systems** interviewer' }).warnings).toEqual(['role shows as plain text in Stepwise, so its Markdown formatting is not shown.'])
    expect(textOnlyChanges('interview', iv, { ...iv, questions: iv.questions.map((q) => ({ ...q, seconds: 30 })) }).errors[0]).toMatch(/^questions\[0\]\.seconds is not text/)
    const bad = textOnlyChanges('code', before, { ...before, reference: 'def clamp(x, lo, hi):\n    return x\n', tests: before.tests.slice(1) })
    expect(bad.errors.join(' ')).toMatch(/^reference is not text/)
    expect(bad.errors.join(' ')).toMatch(/tests has 4 entries; keep all 4/)
    expect(textOnlyChanges('code', before, { ...before, hints: [before.hints[0]] }).errors).toEqual(['hints has 2 entries; keep all 2, in the same order.'])
    const renamed = textOnlyChanges('code', before, { ...before, tests: before.tests.map((t, i) => (i === 1 ? { ...t, name: 'Below' } : t)) })
    expect(renamed.errors[0]).toMatch(/^tests\[1\]\.name is not text/)
    const { starter: _s, ...noStarter } = before
    expect(textOnlyChanges('code', before, noStarter).errors).toEqual(['starter is missing; send back every field exactly as saved.'])
    expect(textOnlyChanges('code', before, { ...before, extra: 'x' }).errors).toEqual(['extra is new; only existing text fields may change.'])
  })

  it('keeps figures, answers the learner types, answer indexes and sort items', () => {
    const fig = { ...ENV_SPECS.explain.example, question: 'Look: ![softmax curve](https://example.org/a.png) Why?' }
    expect(textOnlyChanges('explain', fig, { ...fig, question: 'Why is **softmax** stable?' }).errors[0]).toMatch(/question dropped its figure/)
    expect(textOnlyChanges('explain', fig, { ...fig, question: '![softmax curve](https://example.org/a.png)\n\nWhy is **softmax** stable?' }).errors).toEqual([])

    const drill = ENV_SPECS.drill.example
    const cards = (back) => ({ cards: drill.cards.map((c, i) => (i === 0 ? { ...c, back } : c)) })
    expect(textOnlyChanges('drill', drill, cards('`O(1)`')).errors).toEqual([])
    expect(textOnlyChanges('drill', drill, cards('$O(1)$')).changed).toEqual(['cards[0].back'])
    expect(textOnlyChanges('drill', drill, cards('O(n)')).errors[0]).toMatch(/^cards\[0\]\.back changed from "O\(1\)" to "O\(n\)": the learner types this answer/)
    expect(textOnlyChanges('drill', drill, cards('constant, O(1)')).errors).toHaveLength(1)

    const steps = ENV_SPECS.steps.example
    const expected = (v) => ({ ...steps, steps: steps.steps.map((s, i) => (i === 2 ? { ...s, expected: v } : s)) })
    expect(textOnlyChanges('steps', steps, expected('$cos(θ) = 24 / (5 * 5) = 0.96$')).errors).toEqual([])
    expect(textOnlyChanges('steps', steps, expected('**cos(θ) = 0.96**')).errors[0]).toMatch(/^steps\[2\]\.expected changed/)

    const trace = ENV_SPECS.trace.example
    const q = trace.questions[0]
    expect(textOnlyChanges('trace', trace, { ...trace, questions: [{ ...q, choices: q.choices.map((c) => `**${c}**`) }] }).errors).toEqual([])
    expect(textOnlyChanges('trace', trace, { ...trace, questions: [{ ...q, answer: 1 }] }).errors[0]).toMatch(/^questions\[0\]\.answer is not text/)

    const sort = ENV_SPECS.sort.example
    expect(textOnlyChanges('sort', sort, { ...sort, prompt: '**Order** the stages.', why: 'Each stage *depends* on the last.' }).errors).toEqual([])
    expect(textOnlyChanges('sort', sort, { ...sort, items: sort.items.map((x) => `**${x}**`) }).errors[0]).toMatch(/^items\[0\] is not text/)
    expect(textOnlyChanges('sort', sort, { ...sort, items: [...sort.items].reverse() }).errors[0]).toMatch(/^items\[0\] is not text/)

    expect(textOnlyChanges('code', ENV_SPECS.code.example, { ...ENV_SPECS.code.example, brief: '   ' }).errors).toEqual(['brief must stay a non-empty string.'])
  })
})

describe('get_climb_exercises and reformat_exercise_text on the OAuth account', () => {
  let store
  let alice
  let bob
  let mine
  let theirs

  beforeEach(async () => {
    store = createStore({})
    mine = climb('Alice climb')
    theirs = climb('Bob climb')
    await seedAccount(store, ALICE, [mine])
    await seedAccount(store, BOB, [theirs])
    alice = await connect(store, ALICE)
    bob = await connect(store, BOB)
  })

  afterAll(async () => {
    await alice?.close()
    await bob?.close()
  })

  it('lists the climbs and returns every step’s full saved exercise, page by page', async () => {
    const list = await alice.call('get_climb_exercises')
    expect(list).toMatchObject({ ok: true, account: { username: 'alice' }, total: 1, climbs: [{ id: mine.id, title: 'Alice climb', kind: 'climb', steps: 5, savedExercises: 5 }] })

    const all = await alice.call('get_climb_exercises', { track_id: 'Alice climb' })
    expect(all).toMatchObject({ ok: true, trackId: mine.id, totalSteps: 5, from: 0, next: null })
    expect(all.steps.map((s) => s.id)).toEqual(['clamp', 'big-o', 'stages', 'search', 'cosine'])
    for (const s of all.steps) expect(s.exercise).toEqual(mine.seeded[s.id])
    expect(all.steps[0]).toMatchObject({ env: 'code', attempts: 3, editable: { text: ['brief', 'hints[]'], formatOnly: [] } })
    expect(all.steps[1].editable).toEqual({ text: ['cards[].front'], formatOnly: ['cards[].back'] })

    const first = await alice.call('get_climb_exercises', { track_id: mine.id, max_chars: 2_000 })
    expect(first.steps.length).toBeLessThan(5)
    let next = first.next
    const ids = first.steps.map((s) => s.id)
    while (next !== null) {
      const page = await alice.call('get_climb_exercises', { track_id: mine.id, from: next, max_chars: 2_000 })
      expect(page.steps.length).toBeGreaterThan(0)
      ids.push(...page.steps.map((s) => s.id))
      next = page.next
    }
    expect(ids).toEqual(['clamp', 'big-o', 'stages', 'search', 'cosine'])
    expect((await alice.call('get_climb_exercises', { track_id: mine.id, from: 5 })).error).toMatch(/has 5 steps/)
  })

  it('saves text-only changes and leaves progress, the log and everything else as they were', async () => {
    const { steps } = await alice.call('get_climb_exercises', { track_id: mine.id })
    const code = steps[0].exercise
    const drill = steps[1].exercise
    const res = await alice.call('reformat_exercise_text', {
      track_id: mine.id,
      edits: [
        { step_id: 'clamp', exercise: { ...code, brief: '## Clamp\n\nWrite `clamp(x, lo, hi)` that returns $x$ limited to $[lo, hi]$:\n\n- **inclusive** bounds' }, name: 'Clamp a value' },
        { step_id: 'big-o', exercise: { ...drill, cards: drill.cards.map((c) => ({ front: `**${c.front}**`, back: `\`${c.back}\`` })) } },
      ],
    })
    expect(res).toMatchObject({ ok: true, trackId: mine.id, account: 'alice', version: 2 })
    expect(res.changed).toEqual([
      { stepId: 'clamp', fields: ['exercise.brief', 'name'] },
      { stepId: 'big-o', fields: ['exercise.cards[0].front', 'exercise.cards[0].back', 'exercise.cards[1].front', 'exercise.cards[1].back', 'exercise.cards[2].front', 'exercise.cards[2].back', 'exercise.cards[3].front', 'exercise.cards[3].back'] },
    ])

    const after = (await load(store, ALICE.userId)).tracks[0]
    expect(after.seeded.clamp.brief).toMatch(/^## Clamp/)
    expect(after.seeded['big-o'].cards[0]).toEqual({ front: '**Average-case lookup time in a hash table**', back: '`O(1)`' })
    expect(after.concepts[0].name).toBe('Clamp a value')
    expect(after.updatedAt).toBeGreaterThan(0)
    expect(after.log).toEqual(mine.log)
    for (const [i, c] of after.concepts.entries()) {
      const was = mine.concepts[i]
      expect({ pL: c.pL, attempts: c.attempts, misses: c.misses, review: c.review, prereqs: c.prereqs, type: c.type, id: c.id })
        .toEqual({ pL: was.pL, attempts: was.attempts, misses: was.misses, review: was.review, prereqs: was.prereqs, type: was.type, id: was.id })
    }
    const strip = (t) => {
      const x = structuredClone(t)
      delete x.updatedAt
      delete x.seeded.clamp.brief
      delete x.seeded['big-o']
      delete x.concepts[0].name
      return x
    }
    expect(strip(after)).toEqual(strip(mine))
    expect((await load(store, BOB.userId)).tracks[0]).toEqual(theirs)
  })

  it('refuses any change to code, tests, answers or sort items, naming the field, and saves nothing', async () => {
    const { steps } = await alice.call('get_climb_exercises', { track_id: mine.id })
    const [code, drill, sort, trace] = steps.map((s) => s.exercise)
    const before = await load(store, ALICE.userId)
    const refuse = async (edits, pattern) => {
      const res = await alice.call('reformat_exercise_text', { track_id: mine.id, edits })
      expect(res.ok).toBe(false)
      expect(res.error).toMatch(/^Nothing was saved\./)
      expect(res.error).toMatch(pattern)
      expect(await load(store, ALICE.userId)).toEqual(before)
    }
    await refuse([{ step_id: 'clamp', exercise: { ...code, reference: 'def clamp(x, lo, hi):\n    return lo\n' } }], /clamp: reference is not text/)
    await refuse([{ step_id: 'clamp', exercise: { ...code, tests: code.tests.map((t, i) => (i ? t : { ...t, code: 'assert True' })) } }], /clamp: tests\[0\]\.code is not text/)
    await refuse([{ step_id: 'search', exercise: { ...trace, questions: trace.questions.map((q) => ({ ...q, answer: 2 })) } }], /search: questions\[0\]\.answer is not text/)
    await refuse([{ step_id: 'big-o', exercise: { ...drill, cards: drill.cards.map((c, i) => (i === 3 ? { ...c, back: 'O(log2 n)' } : c)) } }], /big-o: cards\[3\]\.back changed from "O\(log n\)" to "O\(log2 n\)"/)
    await refuse([{ step_id: 'stages', exercise: { ...sort, items: sort.items.map((x) => `*${x}*`) } }], /stages: items\[0\] is not text/)
    // One bad step stops the good one too: no partial writes.
    await refuse([
      { step_id: 'clamp', exercise: { ...code, brief: '**Fine** text' } },
      { step_id: 'stages', exercise: { ...sort, mode: 'buckets' } },
    ], /stages: mode is not text/)
    await refuse([{ step_id: 'clamp', exercise: { ...code, brief: '' } }], /clamp: brief must stay a non-empty string/)
    await refuse([{ step_id: 'nope', name: 'X' }], /no step with id "nope"/)

    expect((await alice.call('reformat_exercise_text', { track_id: mine.id, edits: [{ step_id: 'clamp', exercise: code }] })).error).toMatch(/every edit matches what is already saved/)
    expect((await alice.call('reformat_exercise_text', { track_id: mine.id, edits: [{ step_id: 'clamp' }] })).error).toMatch(/Nothing to change for clamp/)
    expect((await alice.call('reformat_exercise_text', { track_id: mine.id, edits: [{ step_id: 'clamp', name: 'A' }, { step_id: 'clamp', name: 'B' }] })).error).toMatch(/repeated: clamp/)
    expect(await load(store, ALICE.userId)).toEqual(before)
  })

  it('never reads or writes another user’s climb, and needs the right scope', async () => {
    const bobBefore = await load(store, BOB.userId)
    expect((await alice.call('get_climb_exercises', { track_id: theirs.id })).error).toMatch(/No climb with id or title/)
    expect((await alice.call('get_climb_exercises', { track_id: 'Bob climb' })).error).toMatch(/No climb with id or title/)
    const code = theirs.seeded.clamp
    expect((await alice.call('reformat_exercise_text', { track_id: theirs.id, edits: [{ step_id: 'clamp', exercise: { ...code, brief: '**Hi**' } }] })).error).toMatch(/No climb with id or title/)
    expect(await load(store, BOB.userId)).toEqual(bobBefore)
    expect((await alice.call('get_climb_exercises')).climbs.map((c) => c.id)).toEqual([mine.id])

    const readOnly = await connect(store, { ...ALICE, scope: 'stepwise:read' })
    expect((await readOnly.call('get_climb_exercises', { track_id: mine.id })).ok).toBe(true)
    expect((await readOnly.call('reformat_exercise_text', { track_id: mine.id, edits: [{ step_id: 'clamp', name: 'X' }] })).error).toBe('OAuth token lacks stepwise:write scope.')
    await readOnly.close()

    const guest = await connect(store, null)
    expect((await guest.call('get_climb_exercises')).error).toMatch(/^Sign in with Stepwise OAuth/)
    expect((await guest.call('reformat_exercise_text', { track_id: mine.id, edits: [{ step_id: 'clamp', name: 'X' }] })).error).toMatch(/^Sign in with Stepwise OAuth/)
    await guest.close()
  })
})

describe('reformat_exercise_text on a local library file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sw-reformat-'))
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  it('rewrites only the text in the file and keeps its other keys', async () => {
    const path = join(dir, 'library.json')
    const track = climb('Local climb')
    writeFileSync(path, JSON.stringify({ tracks: [track], prefs: { at: 5 } }))
    const local = await connect(createStore({}), null, { allowWrite: true })
    const read = await local.call('get_climb_exercises', { track_id: track.id, library_path: path })
    const sort = read.steps[2].exercise
    const res = await local.call('reformat_exercise_text', { track_id: track.id, library_path: path, edits: [{ step_id: 'stages', exercise: { ...sort, prompt: '**Order** the stages of one *gradient descent* step.' }, summary: 'One **training step**' }] })
    expect(res).toMatchObject({ ok: true, changed: [{ stepId: 'stages', fields: ['exercise.prompt', 'summary'] }], savedTo: path })
    const saved = JSON.parse(readFileSync(path, 'utf8'))
    expect(saved.prefs).toEqual({ at: 5 })
    expect(saved.tracks[0].seeded.stages.prompt).toBe('**Order** the stages of one *gradient descent* step.')
    expect(saved.tracks[0].seeded.stages.items).toEqual(track.seeded.stages.items)
    expect(saved.tracks[0].concepts[0]).toEqual(track.concepts[0])
    await local.close()
  })
})
