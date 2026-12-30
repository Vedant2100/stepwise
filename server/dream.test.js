import { describe, expect, it } from 'vitest'
import { dreamAccount, runDreams, consolidate } from './dream.js'
import { save, load } from './sync.js'
import { isUnread, isWaiting, unreadItem, keepConsolidation, keepSourcePages, restoreBatchSources } from '../src/lib/reading.js'
import { manyItem } from '../src/lib/many.js'
import { merge } from '../src/lib/sync.js'

const now = 1800000000000
const source = (name, text = '') => unreadItem({ title: name, url: 'https://example.org/' + name, text }, now - 100)
const store = () => {
  const map = new Map()
  return {
    get: async (k) => structuredClone(map.get(k)),
    del: async (k) => map.delete(k),
    set: async (k, value, opts) => { if (opts?.nx && map.has(k)) return false; map.set(k, structuredClone(value)); return true },
    swapIfVersion: async (k, v, next) => { if ((map.get(k)?.version ?? 0) !== v) return false; map.set(k, structuredClone(next)); return true },
  }
}
const answer = { ask: 'What is the result?', options: ['A', 'B'], answer: 0 }
const idea = { id: 'k0', claim: 'The model can retain useful evidence.', status: 'new', sources: [{ post: 0, quote: 'The model can retain useful evidence.' }], check: answer }
const page = (t) => ({ title: t.title, url: t.reading.url, text: t.source })
const batch = (pages) => {
  const t = manyItem({ posts: pages, theme: 'Memory', mode: 'cards', ideas: [idea] }, now)
  t.reading.many = { ...t.reading.many, dreamed: true, checks: [] }
  return t
}
const enabled = { at: now, dreaming: true, dreamingAt: now }
const initial = (tracks, prefs = enabled) => ({ version: 0, tracks, deleted: [], prefs })

describe('Library source preservation', () => {
  it('keeps source IDs and text after a batch, and does not treat raw sources as learned', () => {
    const a = source('article', 'The model can retain useful evidence.')
    const b = source('other', 'Other material remains waiting.')
    const result = keepConsolidation([a, b], batch([page(a), page(b)]), [page(a), page(b)], now)
    expect(result).toHaveLength(3)
    expect(result[1].id).toBe(a.id)
    expect(result[1].source).toBe(a.source)
    expect(isUnread(result[1])).toBe(true)
    expect(isWaiting(result[1])).toBe(false)
    expect(isWaiting(result[2])).toBe(true)
    expect(result[1].reading.consolidatedIn).toBe(result[0].id)
    expect(keepSourcePages(result, [{ ...page(a), text: 'Shorter' }])).toHaveLength(3)
  })
  it('backfills the known URLs from legacy distillations without inventing text', () => {
    const a = source('legacy', 'The original is not in the old session.')
    const old = batch([page(a)])
    const restored = restoreBatchSources([old], now)
    expect(restored).toHaveLength(2)
    expect(restored[1].reading.url).toBe(a.reading.url)
    expect(restored[1].source).toBe('')
    expect(restored[1].reading.consolidatedIn).toBe(old.id)
    expect(restoreBatchSources(restored, now)).toBe(restored)
  })
  it('later capture fills a previously URL-only source in place', () => {
    const a = source('blocked')
    const result = keepSourcePages([a], [{ ...page(a), text: 'A new source capture.' }], now)
    expect(result[0].id).toBe(a.id)
    expect(result[0].source).toBe('A new source capture.')
  })
  it('does not overwrite account consent with an unrelated preference change', () => {
    const a = { tracks: [], deleted: [], prefs: enabled }
    const b = { tracks: [], deleted: [], prefs: { at: now + 10, theme: 'dark' } }
    expect(merge(a, b).prefs).toMatchObject({ dreaming: true, theme: 'dark' })
  })
})
describe('unattended dreaming', () => {
  it('requires opt-in, fetches only saved links, preserves unreadable links, and is idempotent', async () => {
    const db = store()
    const a = source('readable'), b = source('blocked')
    await save(db, 'no', initial([a], { at: now }))
    await save(db, 'yes', initial([a,b]))
    const read = async (url) => { if (url.endsWith('blocked')) throw Error('Blocked'); return { title: 'Article', text: 'The model can retain useful evidence.' } }
    const o = { read, synthesize: async (pages) => batch(pages), now }
    expect(await dreamAccount(db, 'no', o)).toEqual({ status: 'disabled' })
    expect((await runDreams(db, o)).prepared).toBe(1)
    const after = await load(db, 'yes')
    expect(after.tracks).toHaveLength(3)
    expect(after.tracks[0].reading.many.checks).toEqual([])
    expect(after.tracks.find((t) => t.id === a.id).source).toBe('The model can retain useful evidence.')
    expect(after.tracks.find((t) => t.id === b.id).reading.dreamRetryAt).toBeGreaterThan(now)
    expect((await runDreams(db, o)).prepared).toBe(0)
    expect((await load(db, 'yes')).tracks).toHaveLength(3)
  })
  it('preserves conflicting concurrent edits, including opting out while the model is working', async () => {
    const db = store(), a = source('readable', 'The model can retain useful evidence.')
    await save(db, 'yes', initial([a]))
    const r = await dreamAccount(db, 'yes', {
      read: async () => { throw Error('not expected') },
      synthesize: async (pages) => {
        const cur = await load(db, 'yes')
        await save(db, 'yes', { ...cur, prefs: { at: now + 1, dreaming: false, dreamingAt: now + 1 } })
        return batch(pages)
      }, now,
    })
    expect(r.status).toBe('conflict')
    expect((await load(db, 'yes')).tracks).toHaveLength(1)
  })
  it('uses the actual quote-grounded distillation and prepares no recall checks', async () => {
    const text = 'The model can retain useful evidence.'
    const pages = [{ title: 'A', url: 'https://example.org/a', text }]
    const ask = async (_system, prompt) => prompt.includes('SECTION 1 OF 1')
      ? { claims: [{ claim: text, quote: text, kind: 'result', weight: 3 }] }
      : { theme: 'Memory', ideas: [{ claim: text, from: ['p0.c0.0'], status: 'new', check: answer }] }
    const r = await consolidate(pages, [], ask, now)
    expect(r.reading.many.ideas[0].sources[0].quote).toBe(text)
    expect(r.reading.many.dreamed).toBe(true)
    expect(r.reading.many.checks).toEqual([])
  })
})
