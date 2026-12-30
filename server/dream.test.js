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
  it('reads saved links that came in with no text, keeps it whole, and places every link on World, only adding', async () => {
    const db = createStore({})
    const tracks = [
      unread('a', 'https://blog.example/a'),
      unread('b', 'https://blog.example/b', { title: 'Editable agent memory', source: 'Agents write memory notes they can edit.' }),
      unread('c', 'https://blog.example/c'),
    ]
    expect((await save(db, 'u1', { version: 0, tracks, deleted: [], places: { 'b:link': { x: 3, z: 4, v: 2 } } })).status).toBe(200)
    expect((await db.get(USERS)).items).toEqual(['u1'])
    const asked = []
    const readLink = async (url) => { asked.push(url); return url.endsWith('/a') ? { title: 'Why agents forget', text: PAGE } : null }
    const now = 10 * EVERY
    const [out] = await dream(db, { now, embed, readLink })
    expect(out).toMatchObject({ userId: 'u1', read: 1, placed: 1 })
    expect(asked).toEqual(['https://blog.example/a', 'https://blog.example/c'])
    const data = await db.get('data:u1')
    const a = data.tracks.find((t) => t.id === 'a')
    expect(a.title).toBe('Why agents forget')
    expect(a.source.length).toBe(1500)
    expect((await db.get('source:u1:a')).text).toBe(PAGE)
    expect(data.tracks.find((t) => t.id === 'b').source).toBe(tracks[1].source)
    expect(data.places['b:link']).toEqual({ x: 3, z: 4, v: 2 })
    // c could not be read and has only its address, so it waits off World.
    expect(Object.keys(data.places).sort()).toEqual(['a:link', 'b:link'])
    expect(data.version).toBe(2)

    // Within two days it leaves the account alone; after, it adds only what's new.
    expect((await dream(db, { now: now + 1000, embed, readLink }))[0]).toMatchObject({ skipped: 'recent' })
    const [again] = await dream(db, { now: now + EVERY, embed, readLink })
    expect(again).toMatchObject({ read: 0, placed: 0 })
    expect((await db.get('data:u1')).version).toBe(2)
  })

  it('keeps places when an app saves without them', async () => {
    const db = createStore({})
    await save(db, 'u2', { version: 0, tracks: [unread('a', 'https://blog.example/a')], deleted: [], places: { 'a:link': { x: 1, z: 2, v: 2 } } })
    await save(db, 'u2', { version: 1, tracks: [unread('a', 'https://blog.example/a')], deleted: [] })
    expect((await db.get('data:u2')).places).toEqual({ 'a:link': { x: 1, z: 2, v: 2 } })
  })

  it('drops the spots of an item once it is removed', async () => {
    const db = createStore({})
    const two = [unread('a', 'https://blog.example/a'), unread('b', 'https://blog.example/b')]
    await save(db, 'u3', { version: 0, tracks: two, deleted: [], places: { 'a:link': { x: 1, z: 2, v: 2 }, 'b:link': { x: 3, z: 4, v: 2 } } })
    await save(db, 'u3', { version: 1, tracks: [two[0]], deleted: [{ id: 'b', at: 1 }] })
    expect((await db.get('data:u3')).places).toEqual({ 'a:link': { x: 1, z: 2, v: 2 } })
  })
})
