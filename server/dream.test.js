import { describe, expect, it } from 'vitest'
import { createStore } from './store.js'
import { USERS, save } from './sync.js'
import { EVERY, dream } from './dream.js'

const vec = (text) => {
  const v = new Float32Array(64)
  for (const w of text.toLowerCase().match(/[a-z]{3,}/g) ?? []) { let h = 7; for (const c of w) h = (h * 31 + c.charCodeAt(0)) % 64; v[h] += 1 }
  const n = Math.hypot(...v) || 1
  return v.map((x) => x / n)
}
const embed = async (texts) => texts.map(vec)
const unread = (id, url, extra = {}) => ({ id, kind: 'reading', objective: url, title: url, source: '', concepts: [], log: [], createdAt: 1, updatedAt: 1, reading: { url, ideas: [], status: 'unread' }, ...extra })
const PAGE = 'Agents forget memory when the context window fills. '.repeat(30)

describe('the scheduled pass', () => {
  it('reads saved links that came in with no text, keeps it whole, groups them into stored islands and places them, only adding', async () => {
    const db = createStore({})
    const tracks = [
      unread('a', 'https://blog.example/a'),
      unread('b', 'https://blog.example/b', { title: 'Editable agent memory', source: 'Agents write memory notes they can edit.' }),
      unread('c', 'https://blog.example/c'),
      unread('d', 'https://blog.example/d', { title: 'Sourdough starter feeding schedule', source: 'Flour, water and a warm kitchen for the starter.' }),
    ]
    expect((await save(db, 'u1', { version: 0, tracks, deleted: [] })).status).toBe(200)
    expect((await db.get(USERS)).items).toEqual(['u1'])
    const asked = []
    const readLink = async (url) => { asked.push(url); return url.endsWith('/a') ? { title: 'Why agents forget memory', text: PAGE } : null }
    const now = 10 * EVERY
    const [out] = await dream(db, { now, embed, readLink })
    // c came in as a bare address and couldn't be read, so it waits in Library, off World.
    expect(out).toMatchObject({ userId: 'u1', read: 1, placed: 3, islands: 2 })
    expect(asked).toEqual(['https://blog.example/a', 'https://blog.example/c'])
    const data = await db.get('data:u1')
    const a = data.tracks.find((t) => t.id === 'a')
    expect(a.title).toBe('Why agents forget memory')
    expect(a.source.length).toBe(1500)
    expect((await db.get('source:u1:a')).text).toBe(PAGE)
    expect(data.tracks.find((t) => t.id === 'b').source).toBe(tracks[1].source)
    expect(data.islands.list.map((s) => s.links)).toEqual([['a', 'b'], ['d']])
    expect(data.islands.list[1].name).toBe('Sourdough starter feeding schedule')
    expect(Object.keys(data.places).sort()).toEqual(['a:link', 'b:link', 'd:link'])
    expect(data.places['a:link'].isle).toBe('isle-a')
    expect(data.places['b:link'].isle).toBe('isle-a')
    expect(data.places['d:link'].isle).toBe('isle-d')
    expect(data.version).toBe(2)

    // Within two days it leaves the account alone; after, it adds only what's new.
    expect((await dream(db, { now: now + 1000, embed, readLink }))[0]).toMatchObject({ skipped: 'recent' })
    const [again] = await dream(db, { now: now + EVERY, embed, readLink })
    expect(again).toMatchObject({ read: 0, placed: 0 })
    expect((await db.get('data:u1')).version).toBe(2)
  })

  it('moves a link whose spot was given on another island, and keeps the rest where they are', async () => {
    const db = createStore({})
    const tracks = [unread('b', 'https://blog.example/b', { title: 'Editable agent memory', source: 'Agents write memory notes they can edit.' })]
    await save(db, 'u4', { version: 0, tracks, deleted: [], places: { 'b:link': { x: 3, z: 4, isle: 'isle-old' } } })
    const [out] = await dream(db, { now: 10 * EVERY, embed, readLink: async () => null })
    expect(out).toMatchObject({ placed: 1, islands: 1 })
    expect((await db.get('data:u4')).places['b:link'].isle).toBe('isle-b')
    const [again] = await dream(db, { now: 12 * EVERY, embed, readLink: async () => null })
    expect(again).toMatchObject({ placed: 0 })
  })

  it('groups a link whose text the account keeps apart by that text, not its title alone', async () => {
    const db = createStore({})
    const long = 'Swarm agents coordinate many workers. '.repeat(80)
    const tracks = [
      unread('s1', 'https://blog.example/s1', { title: 'Notes from Tuesday', source: long }),
      unread('s2', 'https://blog.example/s2', { title: 'Swarm agents coordinate workers', source: 'Swarm agents coordinate many workers.' }),
    ]
    await save(db, 'u5', { version: 0, tracks, deleted: [] })
    expect((await db.get('data:u5')).tracks[0].away).toBe(true)
    await dream(db, { now: 10 * EVERY, embed, readLink: async () => null })
    expect((await db.get('data:u5')).islands.list.map((s) => s.links)).toEqual([['s1', 's2']])
  })

  it('reserves room for incoming Dock links when background work would fill the account', async () => {
    const db = createStore({})
    const item = unread('old', 'https://blog.example/old', { log: [{ note: 'x'.repeat(3_600_000) }] })
    expect((await save(db, 'full', { version: 0, tracks: [item], deleted: [] })).status).toBe(200)
    expect(await dream(db, { now: 10 * EVERY, embed, readLink: async () => ({ text: PAGE }) })).toEqual([{ userId: 'full', skipped: 'too big' }])
    const tracks = [unread('new', 'https://blog.example/new'), item]
    expect((await save(db, 'full', { version: 1, tracks, deleted: [] })).status).toBe(200)
  })

  it('keeps places when an app saves without them', async () => {
    const db = createStore({})
    await save(db, 'u2', { version: 0, tracks: [unread('a', 'https://blog.example/a')], deleted: [], places: { 'a:link': { x: 1, z: 2 } } })
    await save(db, 'u2', { version: 1, tracks: [unread('a', 'https://blog.example/a')], deleted: [] })
    expect((await db.get('data:u2')).places).toEqual({ 'a:link': { x: 1, z: 2 } })
  })

  it('drops the spots of an item once it is removed', async () => {
    const db = createStore({})
    const two = [unread('a', 'https://blog.example/a'), unread('b', 'https://blog.example/b')]
    await save(db, 'u3', { version: 0, tracks: two, deleted: [], places: { 'a:link': { x: 1, z: 2 }, 'b:link': { x: 3, z: 4 } } })
    await save(db, 'u3', { version: 1, tracks: [two[0]], deleted: [{ id: 'b', at: 1 }] })
    expect((await db.get('data:u3')).places).toEqual({ 'a:link': { x: 1, z: 2 } })
  })
})

it('retries unreadable pages without letting a full batch of them starve later links', async () => {
  const db = createStore({})
  const tracks = Array.from({ length: 13 }, (_, i) => unread(String(i), 'https://blog.example/' + i))
  await save(db, 'queue', { version: 0, tracks, deleted: [] }, { pro: true })
  const now = 10 * EVERY
  const calls = []
  const readLink = async url => {
    calls.push(url)
    if (calls.length < 13) throw Error('temporary failure')
    return { title: 'Agent memory', text: PAGE }
  }
  await dream(db, { now, embed, readLink })
  const first = await db.get('data:queue')
  expect(calls).toHaveLength(12)
  expect(first.tracks[0].reading.processing).toMatchObject({ status: 'failed', at: now })
  expect(first.tracks[12].reading.processing).toBeUndefined()
  await dream(db, { now: now + EVERY, embed, readLink })
  const second = await db.get('data:queue')
  expect(calls[12]).toBe('https://blog.example/12')
  expect(second.tracks[12].reading.processing.status).toBe('pending')
  await dream(db, { now: now + EVERY * 2, embed, readLink })
  const third = await db.get('data:queue')
  expect(third.tracks.every(t => t.source && t.reading.processing.status === 'pending')).toBe(true)
})
