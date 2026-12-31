import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('node:dns/promises', () => ({ lookup: async () => [{ address: '93.184.215.14', family: 4 }] }))
import { handleIngest, handleSave, handleTitle, titleFrom } from './ingest.js'
import { createStore } from '../server/store.js'

const env = { ANTHROPIC_API_KEY: 'k', STEPWISE_ACCESS_CODE: 'c' }
const reply = (content) => vi.fn(async () => ({ ok: true, json: async () => ({ content }) }))
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('ingest', () => {
  it('needs the access code and a valid http(s) link', async () => {
    expect((await handleIngest({ url: 'https://a.com' }, 'x', env, createStore({}))).status).toBe(401)
    expect((await handleIngest({ url: 'file:///etc/passwd' }, 'c', env, createStore({}))).status).toBe(400)
    expect((await handleIngest({ url: 'not a url' }, 'c', env, createStore({}))).status).toBe(400)
  })

  it('imports a GitHub repo’s exercises without the model, then serves that commit from the cache', async () => {
    const { gzipSync } = await import('node:zlib')
    const entry = (name, body, type = '0') => {
      const head = Buffer.alloc(512)
      head.write(name, 0)
      head.write(Buffer.byteLength(body).toString(8).padStart(11, '0'), 124)
      head.write(type, 156)
      const data = Buffer.from(body)
      return [head, data, Buffer.alloc((512 - (data.length % 512)) % 512)]
    }
    const sha = 'b'.repeat(40)
    const tarball = gzipSync(Buffer.concat([
      ...entry('pax_global_header', `52 comment=${sha}\n`, 'g'),
      ...entry('drills-main/ex/add/problem.py', 'def add(a, b):\n    pass\n'),
      ...entry('drills-main/ex/add/solution.py', 'def add(a, b):\n    return a + b\n'),
      ...entry('drills-main/ex/add/test_solution.py', 'def test_add():\n    assert add(1, 2) == 3\n'),
      Buffer.alloc(1024),
    ]))
    const fetch = vi.fn(async () => new Response(tarball))
    vi.stubGlobal('fetch', fetch)
    const store = createStore({})
    expect((await handleIngest({ repo: 'https://gitlab.com/a/b' }, 'c', env, store)).status).toBe(400)
    const a = await handleIngest({ repo: 'https://github.com/acme/drills' }, 'c', {}, store)
    expect(a.status).toBe(200)
    expect(fetch.mock.calls[0][0]).toBe('https://github.com/acme/drills/archive/HEAD.tar.gz')
    expect(a.data.source).toMatchObject({ url: 'https://github.com/acme/drills', ref: sha, path: '' })
    expect(a.data.exercises.map((x) => [x.id, x.tests.length])).toEqual([['ex/add', 1]])
    await handleIngest({ repo: `https://github.com/acme/drills/tree/${sha}` }, 'c', {}, store)
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('reads a plain page directly, without the model, and caches it', async () => {
    const html = `<html><head><title>Post</title><script>x()</script></head><body><nav>menu</nav><article><h1>Big idea</h1><p>${'Real words. '.repeat(60)}</p><p>Second &amp; last.</p></article></body></html>`
    const fetch = vi.fn(async () => new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } }))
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

  it('reads an X post that links to an article as that article, through X\'s embed', async () => {
    const html = `<html><head><title>Swarms</title></head><body><article><h1>Swarms</h1><p>${'Swarms scale context. '.repeat(60)}</p></article></body></html>`
    const embed = '<blockquote class="twitter-tweet"><p lang="en" dir="ltr">Our new post on swarms <a href="https://t.co/abc">https://t.co/abc</a></p>&mdash; Letta (@Letta_AI) <a href="https://twitter.com/Letta_AI/status/1">Dec 16</a></blockquote>'
    const fetch = vi.fn(async (u) => {
      if (u.startsWith('https://publish.twitter.com/oembed')) return Response.json({ html: embed, author_name: 'Letta' })
      if (u === 'https://t.co/abc') return new Response('', { status: 301, headers: { location: 'https://letta.com/blog/swarms' } })
      return new Response(html, { headers: { 'content-type': 'text/html' } })
    })
    vi.stubGlobal('fetch', fetch)
    const r = await handleIngest({ url: 'https://x.com/Letta_AI/status/1?s=09' }, 'c', env, createStore({}))
    expect(r.status).toBe(200)
    expect(r.data.title).toBe('Swarms')
    expect(r.data.via).toEqual({ url: 'https://x.com/Letta_AI/status/1?s=09', post: 'Our new post on swarms https://t.co/abc', author: 'Letta' })
    expect(decodeURIComponent(fetch.mock.calls[0][0])).toMatch(/url=https:\/\/x.com\/Letta_AI\/status\/1$/)
    expect(fetch.mock.calls.at(-1)[0]).toBe('https://letta.com/blog/swarms')
  })

  it('says how to send an X article, a long post or a short post instead', async () => {
    const { X_MESSAGES } = await import('./ingest.js')
    const cases = [
      ['<p>The long read <a href="https://t.co/a">https://t.co/a</a></p>', 'https://x.com/i/article/9', 'x_article'],
      ['<p>Exciting results from our team. Ephyra uses… <a href="https://t.co/v">pic.twitter.com/v</a></p>', 'https://x.com/o/status/2/video/1', 'x_long'],
      ['<p>gm</p>', null, 'x_short'],
    ]
    for (const [p, to, code] of cases) {
      vi.stubGlobal('fetch', vi.fn(async (u) => (u.includes('oembed') ? Response.json({ html: p }) : new Response('', { status: 301, headers: { location: to } }))))
      const r = await handleIngest({ url: 'https://x.com/o/status/2' }, 'c', env, createStore({}))
      expect([r.status, r.data.code, r.data.error]).toEqual([422, code, X_MESSAGES[code]])
    }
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
    expect(fetch).toHaveBeenCalledTimes(2)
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

describe('link safety', () => {
  it('refuses private and local addresses, including names that resolve to them', async () => {
    const { assertPublic } = await import('./ingest.js')
    for (const u of ['http://127.0.0.1/', 'http://10.0.0.5/x', 'http://[::1]/', 'http://169.254.169.254/latest/meta-data', 'http://localhost:3000', 'file:///etc/passwd', 'http://[::ffff:127.0.0.1]/'])
      await expect(assertPublic(u), u).rejects.toThrow('private address')
    await expect(assertPublic('http://93.184.215.14/')).resolves.toBeUndefined()
  })

  it('reads a page sent from the learner’s own browser, without fetching anything', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const html = `<html><head><title>Thread / X</title></head><body><nav>Home Explore</nav><article><h1>An X article</h1><p>${'Agents need memory they can edit. '.repeat(30)}</p><p>${'Retrieval beats rereading. '.repeat(20)}</p></article></body></html>`
    const a = await handleIngest({ html, url: 'https://x.com/someone/article/1' }, 'c', env, createStore({}))
    expect(a.status).toBe(200)
    expect(a.data.text).toContain('Agents need memory they can edit.')
    expect(a.data.text).not.toContain('Home Explore')
    expect(fetch).not.toHaveBeenCalled()
    expect((await handleIngest({ html: 'x'.repeat(4_000_001), url: 'https://x.com/a' }, 'c', env, createStore({}))).status).toBe(413)
    expect((await handleIngest({ html: '<p>tiny</p>', url: 'https://x.com/a' }, 'c', env, createStore({}))).status).toBe(422)
    expect((await handleIngest({ html, url: 'https://x.com/a' }, 'wrong', env, createStore({}))).status).toBe(401)
  })
})

describe('what a failed read says', () => {
  it('names the real reason, not a bad link, when something else breaks', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed') }))
    const r = await handleIngest({ url: 'https://supermemory.ai/blog/memory' }, 'c', env, createStore({}))
    expect(r.status).toBe(502)
    expect(r.data.error).toMatch(/couldn’t read that page just now/)
    expect(r.data.error).not.toMatch(/valid link/)
    vi.stubGlobal('fetch', vi.fn(async (u) => (String(u).includes('anthropic') ? new Response(JSON.stringify({ error: { message: 'overloaded_error: internal detail' } }), { status: 529 }) : new Response('', { status: 404 }))))
    const m = await handleIngest({ url: 'https://supermemory.ai/blog/other' }, 'c', env, createStore({}))
    expect(m).toEqual({ status: 503, data: { error: 'The AI is busy right now. Try again in a moment.', code: 'busy' } })
    expect((await handleIngest({ url: 'https://' }, 'c', env, createStore({}))).data.error).toBe('That doesn’t look like a valid link.')
  })
})

describe('saving a page from Dock', () => {
  const COOKIE = `sw_session=${'a'.repeat(64)}`
  const html = `<html><head><title>Agents need memory</title></head><body><article><h1>Agents need memory</h1><p>${'Agents need memory they can edit, and a way to forget. '.repeat(20)}</p></article></body></html>`
  async function signedIn() {
    const db = createStore({})
    await db.set(`session:${'a'.repeat(64)}`, { userId: 'u1', username: 'v' })
    return db
  }
  it('needs a Stepwise sign-in and a web page', async () => {
    const db = await signedIn()
    expect((await handleSave({ save: true, url: 'https://a.com/p' }, '', db)).status).toBe(401)
    expect((await handleSave({ save: true, url: 'javascript:alert(1)' }, COOKIE, db)).status).toBe(400)
    expect((await handleSave({ save: true, url: 'not a url' }, COOKIE, db)).status).toBe(400)
  })
  it('saves the page unread, with its text, without the model, once', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const db = await signedIn()
    const a = await handleSave({ save: true, url: 'https://blog.example/memory', title: 'Agents need memory', html }, COOKIE, db)
    expect(a).toEqual({ status: 200, data: { saved: true, title: 'Agents need memory', waiting: 1 } })
    const data = await db.get('data:u1')
    expect(data.version).toBe(1)
    expect(data.tracks[0].reading.status).toBe('unread')
    expect(data.tracks[0].source).toContain('Agents need memory they can edit')
    const again = await handleSave({ save: true, url: 'https://www.blog.example/memory/?utm_source=x', html }, COOKIE, db)
    expect(again.data).toEqual({ saved: false, title: 'Agents need memory', waiting: 1 })
    expect((await db.get('data:u1')).tracks).toHaveLength(1)
    const link = await handleSave({ save: true, url: 'https://blog.example/other', title: 'Other' }, COOKIE, db)
    expect(link.data).toEqual({ saved: true, title: 'Other', waiting: 2 })
    expect((await db.get('data:u1')).tracks[0].source).toBe('')
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('naming a saved link from its page', () => {
  const COOKIE = `sw_session=${'b'.repeat(64)}`
  it('takes og:title, then <title>, without the site name', () => {
    expect(titleFrom('<meta property="og:title" content="LLM Powered Autonomous Agents"><title>x</title>')).toBe('LLM Powered Autonomous Agents')
    expect(titleFrom('<title>A Recipe for Training Neural Networks</title>')).toBe('A Recipe for Training Neural Networks')
    expect(titleFrom('<title>Attention &amp; memory | Letta</title>', 'https://www.letta.com/blog/m')).toBe('Attention & memory')
    expect(titleFrom('<title>Scaling laws - explained</title>', 'https://blog.example/laws')).toBe('Scaling laws - explained')
    expect(titleFrom('<p>no title</p>')).toBe('')
    expect(titleFrom("<title>Understanding LSTM Networks -- colah's blog</title>", 'https://colah.github.io/posts/2015-08-Understanding-LSTMs/')).toBe('Understanding LSTM Networks')
    expect(titleFrom('<title>Building effective agents \\ Anthropic</title>', 'https://www.anthropic.com/research/x')).toBe('Building effective agents')
    expect(titleFrom('<title>Why agents fail | by Ann Lee | Medium</title>', 'https://medium.com/@ann/why')).toBe('Why agents fail')
    expect(titleFrom('<title>Error-correcting codes - Wikipedia</title>', 'https://en.wikipedia.org/wiki/X')).toBe('Error-correcting codes')
  })
  it('skips titles that name nothing', () => {
    for (const t of ['Just a moment...', 'Sign Up', 'Log in', 'Attention Required! | Cloudflare', '404 Not Found', 'Loading…']) expect(titleFrom(`<title>${t}</title>`)).toBe('')
    expect(titleFrom('<title>Sign up for agents: a guide</title>')).toBe('Sign up for agents: a guide')
  })
  it('needs a code or a sign-in, looks the title up, and skips X', async () => {
    const page = '<html><head><title>A Recipe for Training Neural Networks</title></head><body>hi</body></html>'
    const fetch = vi.fn(async () => new Response(page, { headers: { 'content-type': 'text/html' } }))
    vi.stubGlobal('fetch', fetch)
    const db = createStore({})
    await db.set(`session:${'b'.repeat(64)}`, { userId: 'u2', username: 'v' })
    const env = { STEPWISE_ACCESS_CODE: 'c' }
    expect((await handleTitle({ titleOf: 'https://karpathy.github.io/2019/04/25/recipe/' }, '', '', env, db)).status).toBe(401)
    expect((await handleTitle({ titleOf: 'file:///etc' }, 'c', '', env, db)).status).toBe(400)
    expect((await handleTitle({ titleOf: 'https://karpathy.github.io/2019/04/25/recipe/' }, 'c', '', env, db)).data.title).toBe('A Recipe for Training Neural Networks')
    expect((await handleTitle({ titleOf: 'https://karpathy.github.io/2019/04/25/recipe/' }, '', COOKIE, env, db)).data.title).toBe('A Recipe for Training Neural Networks')
    expect((await handleTitle({ titleOf: 'https://x.com/a/status/1' }, 'c', '', env, db)).data.title).toBe('')
    expect(fetch).toHaveBeenCalledTimes(2)
  })
  it('names a link Dock saves without its page or title', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<meta property="og:title" content="LLM Powered Autonomous Agents"><title>LLM Powered Autonomous Agents | Lil&#39;Log</title>', { headers: { 'content-type': 'text/html' } })))
    const db = createStore({})
    await db.set(`session:${'b'.repeat(64)}`, { userId: 'u2', username: 'v' })
    const r = await handleSave({ save: true, url: 'https://lilianweng.github.io/posts/2023-06-23-agent/' }, COOKIE, db)
    expect(r.data.title).toBe('LLM Powered Autonomous Agents')
  })
})
