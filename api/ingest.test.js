import { afterEach, describe, expect, it, vi } from 'vitest'
import { handleIngest } from './ingest.js'
import { createStore } from '../server/store.js'

const env = { ANTHROPIC_API_KEY: 'k', STEPWISE_ACCESS_CODE: 'c' }
const reply = (content) => vi.fn(async () => ({ ok: true, json: async () => ({ content }) }))
afterEach(() => vi.unstubAllGlobals())

describe('ingest', () => {
  it('needs the access code and a valid http(s) link', async () => {
    expect((await handleIngest({ url: 'https://a.com' }, 'x', env, createStore({}))).status).toBe(401)
    expect((await handleIngest({ url: 'file:///etc/passwd' }, 'c', env, createStore({}))).status).toBe(400)
    expect((await handleIngest({ url: 'not a url' }, 'c', env, createStore({}))).status).toBe(400)
  })

  it('reads a plain page directly, without the model, and caches it', async () => {
    const html = `<html><head><title>Post</title><script>x()</script></head><body><nav>menu</nav><article><h1>Big idea</h1><p>${'Real words. '.repeat(60)}</p><p>Second &amp; last.</p></article></body></html>`
    const fetch = vi.fn(async () => ({ ok: true, headers: new Headers({ 'content-type': 'text/html; charset=utf-8' }), text: async () => html }))
    vi.stubGlobal('fetch', fetch)
    const store = createStore({})
    const a = await handleIngest({ url: 'https://blog.example/post' }, 'c', env, store)
    await handleIngest({ url: 'https://blog.example/post' }, 'c', env, store)
    expect(a.data.title).toBe('Post')
    expect(a.data.text).toContain('Big idea')
    expect(a.data.text).toContain('Second & last.')
    expect(a.data.text).not.toMatch(/menu|x\(\)/)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch.mock.calls[0][0]).toBe('https://blog.example/post')
  })

  it('keeps the post\'s figures and captions, drops icons and pixels', async () => {
    const { htmlToText } = await import('./ingest.js')
    const html = '<article><p>Intro.</p><figure><img src="/img/diagram.png" alt="The [model] diagram"><figcaption>Figure 1. The model.</figcaption></figure><img src="https://t.co/pixel.gif" width="1"><img src="/logo.svg"><img data-src="https://cdn.x/plot.jpg" src="data:image/gif;base64,AA"></article>'
    const { text } = htmlToText(html, 'https://blog.example/post/')
    expect(text).toContain('![The model diagram](https://blog.example/img/diagram.png)')
    expect(text).toContain('_Figure 1. The model.')
    expect(text).toContain('](https://cdn.x/plot.jpg)')
    expect(text).not.toMatch(/pixel|logo|data:/)
  })

  it('refuses private addresses', async () => {
    vi.stubGlobal('fetch', vi.fn())
    for (const url of ['http://localhost:3000/x', 'http://127.0.0.1/', 'http://192.168.1.4/admin', 'http://169.254.169.254/latest']) {
      expect((await handleIngest({ url }, 'c', env, createStore({}))).status).toBe(400)
    }
  })

  it('falls back to the model fetch tool when the direct read fails, and caches it per URL', async () => {
    const fetch = reply([{ type: 'web_fetch_tool_result', content: { type: 'web_fetch_result', url: 'https://a.com/x', content: { type: 'document', title: 'X', source: { type: 'text', media_type: 'text/plain', data: 'page text' } } } }])
    vi.stubGlobal('fetch', fetch)
    const store = createStore({})
    const a = await handleIngest({ url: 'https://a.com/x' }, 'c', env, store)
    const b = await handleIngest({ url: 'https://a.com/x' }, 'c', env, store)
    expect(a.data).toEqual({ title: 'X', text: 'page text' })
    expect(b.data).toEqual(a.data)
    expect(fetch).toHaveBeenCalledTimes(2) // the direct read (which fails here), then the model
    expect(JSON.parse(fetch.mock.calls[1][1].body).tools[0].type).toBe('web_fetch_20250910')
  })

  it('explains fetch errors and rejects unsupported images', async () => {
    vi.stubGlobal('fetch', reply([{ type: 'web_fetch_tool_result', content: { type: 'web_fetch_tool_error', error_code: 'url_not_accessible' } }]))
    const r = await handleIngest({ url: 'https://private.example' }, 'c', env, createStore({}))
    expect(r.status).toBe(422)
    expect(r.data.error).toMatch(/couldn’t be opened/)
    expect((await handleIngest({ image: { mediaType: 'image/svg+xml', data: 'x' } }, 'c', env, createStore({}))).status).toBe(400)
  })

  it('turns an image into notes', async () => {
    vi.stubGlobal('fetch', reply([{ type: 'text', text: '# Notes' }]))
    const r = await handleIngest({ image: { mediaType: 'image/png', data: 'aGk=', name: 'board.png' } }, 'c', env, createStore({}))
    expect(r.data).toEqual({ title: 'board.png', text: '# Notes' })
  })
})

describe('discover', () => {
  const search = { type: 'web_search_tool_result', content: [{ url: 'https://a.com/foundation', title: 'A' }, { url: 'https://b.com/new', title: 'B' }, { url: 'https://c.com/newer', title: 'C' }] }
  const answer = (items) => ({ type: 'text', text: JSON.stringify({ field: 'RL for LLMs', items }) })

  it('keeps only links that came back from the search, foundations first', async () => {
    vi.stubGlobal('fetch', reply([search, answer([
      { url: 'https://a.com/foundation', kind: 'foundation', why: 'Where it starts.' },
      { url: 'https://made-up.com/x', kind: 'recent', why: 'Invented.' },
      { url: 'https://b.com/new', kind: 'recent', why: 'New result.' },
      { url: 'https://c.com/newer', kind: 'recent', why: 'Newer result.' },
      { url: 'https://c.com/newer', kind: 'recent', why: 'Duplicate.' },
    ])]))
    const r = await handleIngest({ discover: 'catch me up on RL for LLMs' }, 'c', env, createStore({}))
    expect(r.status).toBe(200)
    expect(r.data.items.map((x) => x.url)).toEqual(['https://a.com/foundation', 'https://b.com/new', 'https://c.com/newer'])
    expect(r.data.items[0].kind).toBe('foundation')
  })

  it('says so when too few real sources are found', async () => {
    vi.stubGlobal('fetch', reply([search, answer([{ url: 'https://made-up.com/x', why: 'Invented.' }])]))
    const r = await handleIngest({ discover: 'something obscure' }, 'c', env, createStore({}))
    expect(r.status).toBe(422)
  })
})
