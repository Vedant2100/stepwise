import { mkdtempSync, readFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createStore, fileStore } from './store.js'
import { cachedByKey, callLLM } from '../api/llm.js'

const path = () => join(mkdtempSync(join(tmpdir(), 'sw-store-')), 'stepwise', 'data.json')

describe('local storage', () => {
  it('keeps everything across restarts in an owner-only file, and drops what expired', async () => {
    const file = path()
    const a = createStore({ STEPWISE_STORE_FILE: file })
    expect(a.kind).toBe('file')
    await a.set('user:sam', { id: 1 })
    await a.set('gone', 1, { ttl: -1 })
    expect(await a.set('user:sam', { id: 2 }, { nx: true })).toBe(false)
    await a.incr('count', 3600)
    expect(await a.swapIfVersion('data:1', 0, { version: 1, tracks: [] })).toBe(true)
    expect(statSync(file).mode & 0o777).toBe(0o600)
    const b = fileStore(file)
    expect(await b.get('user:sam')).toEqual({ id: 1 })
    expect(await b.get('count')).toBe(1)
    expect(await b.get('data:1')).toEqual({ version: 1, tracks: [] })
    expect(await b.get('gone')).toBe(null)
    expect(readFileSync(file, 'utf8')).not.toContain('"gone"')
  })

  it('uses the site’s shared cache by key alone, and keeps the answer locally', async () => {
    const asked = []
    const upstream = async (key) => { asked.push(key); return '{"from":"site"}' }
    const store = fileStore(path())
    const body = { system: 'S', prompt: 'my private notes', model: 'haiku', cache: { variant: 0 } }
    expect((await callLLM(body, '', { STEPWISE_ACCESS_CODE: 'x' }, store, { upstream })).data).toEqual({ text: '{"from":"site"}', cached: true })
    expect(asked).toHaveLength(1)
    expect(asked[0]).toMatch(/^[0-9a-f]{64}$/)
    expect((await callLLM(body, '', {}, store, { upstream })).data.cached).toBe(true)
    expect(asked).toHaveLength(1)
    expect((await callLLM({ ...body, prompt: 'other' }, '', { STEPWISE_ACCESS_CODE: 'x' }, store, { upstream: async () => null })).status).toBe(401)
  })

  it('the site answers a cache lookup by key, and only by a well-formed key', async () => {
    const store = createStore({})
    await store.set('a'.repeat(64), 'cached text')
    expect(await cachedByKey('a'.repeat(64), store)).toEqual({ status: 200, data: { text: 'cached text' } })
    expect((await cachedByKey('b'.repeat(64), store)).status).toBe(404)
    expect((await cachedByKey('../etc', store)).status).toBe(400)
  })
})
