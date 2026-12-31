import { describe, expect, it } from 'vitest'
import { createStore } from './store.js'
import { save } from './sync.js'
import { EVERY, dream } from './dream.js'
import { RETRY_AFTER, distillIslands, due, islandKey } from './distill-isles.js'
import { holdsAccess } from './access.js'

const vec = (text) => {
  const v = new Float32Array(64)
  for (const w of text.toLowerCase().match(/[a-z]{3,}/g) ?? []) { let h = 7; for (const c of w) h = (h * 31 + c.charCodeAt(0)) % 64; v[h] += 1 }
  const n = Math.hypot(...v) || 1
  return v.map((x) => x / n)
}
const embed = async (texts) => texts.map(vec)
const unread = (id, title, source) => ({ id, kind: 'reading', objective: `https://blog.example/${id}`, title, source, concepts: [], log: [], createdAt: 1, updatedAt: 1, reading: { url: `https://blog.example/${id}`, ideas: [], status: 'unread' } })
const MEM = 'Agents forget memory when the context window fills. Agents write memory notes they can edit.'

// The model, as the pass sees it: claims for each section of a post, then one merge.
function fakeAsk(calls = []) {
  return async (system, prompt) => {
    calls.push(prompt)
    if (/SECTION \d+ OF \d+/.test(prompt)) return { claims: [{ claim: 'Agents forget memory as the window fills', quote: 'Agents forget memory when the context window fills.', kind: 'mechanism', weight: 3, scope: '' }] }
    return { theme: 'how agents keep memory', ideas: [{ claim: 'Agents forget as the window fills.', from: ['p0.c0.0', 'p1.c0.0'], status: 'new', check: { setup: 'An agent.', ask: 'Why does it forget?', options: ['Window fills', 'Bad luck'], answer: 0 } }] }
  }
}

describe('distilling islands ahead of time', () => {
  it('distills an island of two links once, names it from the distillation, and marks its links', async () => {
    const tracks = [unread('a', 'Why agents forget', MEM), unread('b', 'Editable agent memory', MEM)]
    const islands = { v: 1, at: 1, list: [{ id: 'isle-a', name: 'Agent memory', links: ['a', 'b'] }] }
    const calls = []
    const got = await distillIslands({ tracks, islands }, { ask: fakeAsk(calls), textOf: async (t) => t.source, now: 5 })
    expect(got.done).toEqual([{ island: 'isle-a', posts: 2, ideas: 1 }])
    const isle = got.islands.list[0]
    expect(isle).toMatchObject({ name: 'How agents keep memory', named: 'model', distilled: islandKey(isle) })
    const session = got.tracks.find((t) => t.id === isle.session)
    expect(session.reading.many.posts.map((p) => p.title)).toEqual(['Why agents forget', 'Editable agent memory'])
    expect(got.tracks.filter((t) => t.reading.status === 'taken').map((t) => t.reading.manyId)).toEqual([isle.session, isle.session])
    expect(due(got.islands)).toEqual([])
    // A link joining the island makes it due again, and the session is replaced in place.
    const more = { ...got.islands, list: [{ ...isle, links: [...isle.links, 'c'] }] }
    const again = await distillIslands({ tracks: [...got.tracks, unread('c', 'Agent memory notes', MEM)], islands: more }, { ask: fakeAsk(), textOf: async (t) => t.source, now: 9 })
    expect(again.islands.list[0].session).toBe(isle.session)
    expect(again.tracks.filter((t) => t.reading.many).length).toBe(1)
  })

  it('leaves an island waiting when too few of its links have text, and records a model failure without losing data', async () => {
    const tracks = [unread('a', 'Why agents forget', MEM), unread('b', 'Editable agent memory', '')]
    const islands = { v: 1, at: 1, list: [{ id: 'isle-a', name: 'Agent memory', links: ['a', 'b'] }] }
    const quiet = { warn: () => {}, error: () => {} }
    expect((await distillIslands({ tracks, islands }, { ask: fakeAsk(), textOf: async (t) => t.source, log: quiet })).done).toEqual([])
    const broken = async () => { throw new Error('model down') }
    const both = [tracks[0], unread('b', 'Editable agent memory', MEM)]
    const got = await distillIslands({ tracks: both, islands }, { ask: broken, textOf: async (t) => t.source, log: quiet, now: 100 })
    expect(got.done[0]).toMatchObject({ island: 'isle-a', failed: expect.any(String) })
    expect(got.tracks).toEqual(both)
    expect(got.islands.list[0]).toMatchObject({ failedAt: 100, links: ['a', 'b'] })
    // It waits a few days before it's tried again.
    expect(due(got.islands, both, 100 + 86_400_000)).toEqual([])
    expect(due(got.islands, both, 100 + RETRY_AFTER + 1)).toHaveLength(1)
  })

  it('doesn’t let islands that can’t be read hold up the ones that can', async () => {
    const tracks = [unread('a', 'A', ''), unread('b', 'B', ''), unread('c', 'C', ''), unread('d', 'D', ''), unread('e', 'Why agents forget', MEM), unread('f', 'Editable agent memory', MEM)]
    const islands = { v: 1, at: 1, list: [{ id: 'i1', name: 'x', links: ['a', 'b'] }, { id: 'i2', name: 'y', links: ['c', 'd'] }, { id: 'i3', name: 'z', links: ['e', 'f'] }] }
    const got = await distillIslands({ tracks, islands }, { ask: fakeAsk(), textOf: async (t) => t.source, log: { warn: () => {} } })
    expect(got.islands.list.find((s) => s.id === 'i3').session).toBeTruthy()
  })

  it('takes as an island’s session one its links were already distilled into by hand, and treats a removed session as missing', async () => {
    const tracks = [{ ...unread('a', 'A', MEM), reading: { ...unread('a', 'A', MEM).reading, status: 'taken', manyId: 's1' } }, { ...unread('b', 'B', MEM), reading: { ...unread('b', 'B', MEM).reading, status: 'taken', manyId: 's1' } }, { id: 's1', kind: 'reading', title: '2 posts', reading: { many: { ideas: [] } } }]
    const islands = { v: 1, at: 1, list: [{ id: 'i1', name: 'x', links: ['a', 'b'] }] }
    const calls = []
    const got = await distillIslands({ tracks, islands }, { ask: fakeAsk(calls), textOf: async (t) => t.source })
    expect(got.islands.list[0]).toMatchObject({ session: 's1', distilled: 'a,b' })
    expect(calls).toEqual([])
    expect(due(got.islands, tracks)).toEqual([])
    expect(due(got.islands, tracks.slice(0, 2))).toHaveLength(1)
  })

  it('runs in the scheduled pass only for a Pro account, which a save from a device with the access code marks', async () => {
    const db = createStore({})
    const tracks = [unread('a', 'Why agents forget memory', MEM), unread('b', 'Editable agent memory', MEM)]
    await save(db, 'free', { version: 0, tracks, deleted: [] })
    await save(db, 'pro', { version: 0, tracks, deleted: [] }, { pro: true })
    await save(db, 'pro', { version: 1, tracks, deleted: [] })
    expect((await db.get('data:pro')).pro).toBe(true)
    expect((await db.get('data:free')).pro).toBeUndefined()
    const out = await dream(db, { now: 10 * EVERY, embed, readLink: async () => null, ask: fakeAsk() })
    expect(out.find((x) => x.userId === 'pro').distilled).toHaveLength(1)
    expect(out.find((x) => x.userId === 'free').distilled).toBeUndefined()
    expect((await db.get('data:pro')).islands.list[0].session).toBeTruthy()
  })

  it('counts only the deployment’s own access code as Pro', () => {
    const env = { STEPWISE_ACCESS_CODE: 'secret' }
    expect(holdsAccess('secret', env)).toBe(true)
    expect(holdsAccess('secreT', env)).toBe(false)
    expect(holdsAccess('', env)).toBe(false)
    expect(holdsAccess('secret', {})).toBe(false)
  })
})
