import { describe, expect, it, vi } from 'vitest'
import { createStore } from './store.js'
import { handleAuth } from '../api/auth.js'
import { handleData } from '../api/data.js'

const track = (id, extra = {}) => ({ id, objective: 'o', title: id, source: '', log: [], concepts: [], updatedAt: 1, ...extra })
const cookieOf = (r) => `sw_session=${r.token}`

describe('accounts', () => {
  it('registers, signs in and out, and never stores the password', async () => {
    const db = createStore({})
    const reg = await handleAuth({ method: 'POST', body: { action: 'register', username: 'Learner', password: 'correct horse' } }, db)
    expect(reg).toMatchObject({ status: 200, data: { username: 'learner' } })
    expect(JSON.stringify(await db.get('user:learner'))).not.toContain('correct horse')
    expect((await handleAuth({ method: 'GET', cookie: cookieOf(reg) }, db)).data.username).toBe('learner')

    const out = await handleAuth({ method: 'POST', body: { action: 'logout' }, cookie: cookieOf(reg) }, db)
    expect(out.token).toBe('')
    expect((await handleAuth({ method: 'GET', cookie: cookieOf(reg) }, db)).data.username).toBeNull()

    const back = await handleAuth({ method: 'POST', body: { action: 'login', username: 'learner', password: 'correct horse' } }, db)
    expect(back.status).toBe(200)
  })

  it('rejects taken usernames, weak input and wrong passwords, and rate-limits guessing', async () => {
    const db = createStore({})
    const body = { action: 'register', username: 'sam', password: 'longenough' }
    await handleAuth({ method: 'POST', body }, db)
    expect((await handleAuth({ method: 'POST', body }, db)).status).toBe(409)
    expect((await handleAuth({ method: 'POST', body: { ...body, username: 'x' } }, db)).status).toBe(400)
    expect((await handleAuth({ method: 'POST', body: { ...body, username: 'new', password: 'short' } }, db)).status).toBe(400)
    const wrong = { action: 'login', username: 'sam', password: 'wrongwrong' }
    for (let i = 0; i < 5; i++) expect((await handleAuth({ method: 'POST', body: wrong }, db)).status).toBe(401)
    expect((await handleAuth({ method: 'POST', body: { ...wrong, password: 'longenough' } }, db)).status).toBe(429)
  })

  it('ignores forged or malformed session cookies', async () => {
    const db = createStore({})
    for (const cookie of ['sw_session=abc', `sw_session=${'0'.repeat(64)}`, 'other=1'])
      expect((await handleAuth({ method: 'GET', cookie }, db)).data.username).toBeNull()
  })
})

describe('synced data', () => {
  async function signedIn(db, username) {
    const r = await handleAuth({ method: 'POST', body: { action: 'register', username, password: 'longenough' } }, db)
    return cookieOf(r)
  }

  it('requires a session and keeps each user’s data separate', async () => {
    const db = createStore({})
    expect((await handleData({ method: 'GET', cookie: '' }, db)).status).toBe(401)
    const a = await signedIn(db, 'alice')
    const b = await signedIn(db, 'bob')
    await handleData({ method: 'PUT', cookie: a, body: { version: 0, tracks: [track('t1')], deleted: [] } }, db)
    expect((await handleData({ method: 'GET', cookie: a }, db)).data.tracks).toHaveLength(1)
    expect((await handleData({ method: 'GET', cookie: b }, db)).data.tracks).toHaveLength(0)
  })

  it('answers 409 with the newer copy when another device saved first', async () => {
    const db = createStore({})
    const c = await signedIn(db, 'carol')
    expect((await handleData({ method: 'PUT', cookie: c, body: { version: 0, tracks: [track('t1')], deleted: [] } }, db)).data.version).toBe(1)
    const stale = await handleData({ method: 'PUT', cookie: c, body: { version: 0, tracks: [], deleted: [] } }, db)
    expect(stale.status).toBe(409)
    expect(stale.data).toMatchObject({ version: 1, tracks: [{ id: 't1' }] })
  })

  it('keeps each Library item’s whole text apart from the synced data, never shortening it', async () => {
    const db = createStore({})
    const e = await signedIn(db, 'erin')
    const f = await signedIn(db, 'frank')
    const put = (cookie, id, text) => handleData({ method: 'PUT', cookie, query: { source: id }, body: { text } }, db)
    const get = (cookie, id) => handleData({ method: 'GET', cookie, query: { source: id } }, db)
    const whole = 'Agents need memory. '.repeat(5000)
    expect((await put(e, 'item-1', whole)).status).toBe(200)
    expect((await get(e, 'item-1')).data.text).toBe(whole)
    await put(e, 'item-1', 'A shorter copy.')
    expect((await get(e, 'item-1')).data.text).toBe(whole)
    expect((await get(f, 'item-1')).status).toBe(404)
    expect((await put(e, '../x', 'x')).status).toBe(400)
    expect((await put(e, 'item-2', '   ')).status).toBe(400)
    expect((await handleData({ method: 'GET', cookie: e }, db)).data.tracks).toEqual([])
  })

  it('keeps each item’s big text under its own key, so saving never hits the synced data’s size limit', async () => {
    const db = createStore({})
    const e = await signedIn(db, 'erin')
    const f = await signedIn(db, 'frank')
    const away = { source: 'Agents need memory. '.repeat(60000), pages: [{ url: 'u', text: 'x' }] }
    expect(JSON.stringify(away).length).toBeGreaterThan(1_000_000)
    expect((await handleData({ method: 'PUT', cookie: e, query: { away: 'p1' }, body: { away } }, db)).status).toBe(200)
    expect((await handleData({ method: 'GET', cookie: e, query: { away: 'p1' } }, db)).data.away).toEqual(away)
    expect((await handleData({ method: 'GET', cookie: f, query: { away: 'p1' } }, db)).status).toBe(404)
    expect((await handleData({ method: 'PUT', cookie: e, query: { away: '../x' }, body: { away } }, db)).status).toBe(400)
    const many = Array.from({ length: 40 }, (_, i) => track(`t${i}`, { kind: 'reading', source: '', away: true }))
    expect((await handleData({ method: 'PUT', cookie: e, body: { version: 0, tracks: many, deleted: [] } }, db)).status).toBe(200)
  })

  it('fills in a link saved without its page when Dock sends the page, instead of saying it’s already saved', async () => {
    const { handleSave } = await import('../api/ingest.js')
    const db = createStore({})
    const k = await signedIn(db, 'kai')
    const url = 'https://x.com/someone/status/123'
    expect((await handleSave({ url, title: '' }, k, db)).data).toMatchObject({ saved: true })
    const userId = (await db.get('user:kai')).id
    const before = (await db.get(`data:${userId}`)).tracks[0]
    await db.set(`data:${userId}`, { ...(await db.get(`data:${userId}`)), tracks: [{ ...before, reading: { ...before.reading, stuck: { reason: 'X shows it only to signed-in browsers.', at: 1 } } }] })
    const html = `<article><p>${'Agents need memory they can edit. '.repeat(30)}</p></article>`
    expect((await handleSave({ url, title: 'Memory for agents', html }, k, db)).data).toMatchObject({ saved: true, title: 'Memory for agents' })
    const after = await db.get(`data:${userId}`)
    expect(after.tracks).toHaveLength(1)
    expect(after.tracks[0]).toMatchObject({ id: before.id, title: 'Memory for agents', reading: { status: 'unread' } })
    expect(after.tracks[0].reading.stuck).toBeUndefined()
    expect(after.tracks[0].source).toContain('Agents need memory')
    expect((await handleSave({ url, title: 'Again', html }, k, db)).data).toMatchObject({ saved: false })
  })

  it('saves a page from Dock into an account already past the size limit, and makes room by moving big text out', async () => {
    const { handleSave } = await import('../api/ingest.js')
    const db = createStore({})
    const g = await signedIn(db, 'gina')
    const r = await handleAuth({ method: 'GET', cookie: g }, db)
    expect(r.data.username).toBe('gina')
    const text = 'Agents need memory they can edit. '.repeat(1200)
    const big = Array.from({ length: 40 }, (_, i) => track(`old-${i}`, { kind: 'reading', source: text, reading: { url: `https://blog.example/${i}`, ideas: [], status: 'unread' } }))
    const userId = (await db.get('user:gina')).id
    await db.set(`data:${userId}`, { version: 3, tracks: big, deleted: [] })
    expect(JSON.stringify(await db.get(`data:${userId}`)).length).toBeGreaterThan(1_000_000)
    const saved = await handleSave({ url: 'https://blog.example/new', title: 'New post', html: `<article><p>${'Fresh idea. '.repeat(100)}</p></article>` }, g, db)
    expect(saved).toMatchObject({ status: 200, data: { saved: true } })
    const after = await db.get(`data:${userId}`)
    expect(JSON.stringify(after).length).toBeLessThan(100_000)
    expect(after.tracks.find((t) => t.reading?.url === 'https://blog.example/new')).toBeTruthy()
    expect((await handleData({ method: 'GET', cookie: g, query: { away: 'old-7' } }, db)).data.away.source).toBe(text)
  })

  it('accepts Dock captures when progress alone fills the old limit, then syncs and deduplicates', async () => {
    const { handleSave } = await import('../api/ingest.js')
    const db = createStore({})
    const cookie = await signedIn(db, 'dockuser')
    const userId = (await db.get('user:dockuser')).id
    const goal = track('course', { log: [{ note: 'x'.repeat(999_700) }] })
    const account = { version: 7, tracks: [goal], deleted: [], prefs: { at: 1, theme: 'dark' }, pro: true }
    expect(JSON.stringify(account).length).toBeLessThan(1_000_000)
    await db.set(`data:${userId}`, account)
    const page = { url: 'https://blog.example/dock', title: 'Saved from Brave', html: `<article><p>${'Learning by doing. '.repeat(200)}</p></article>` }
    expect(await handleSave(page, cookie, db)).toMatchObject({ status: 200, data: { saved: true, waiting: 1 } })
    expect((await handleSave(page, cookie, db)).data.saved).toBe(false)
    const { data } = await handleData({ method: 'GET', cookie }, db)
    expect(data).toMatchObject({ version: 8, pro: true, prefs: account.prefs })
    expect(data.tracks).toHaveLength(2)
    expect(data.tracks[1]).toEqual(goal)
    const post = data.tracks[0]
    expect(post).toMatchObject({ away: true, reading: { url: page.url, status: 'unread' } })
    expect((await handleData({ method: 'GET', cookie, query: { away: post.id } }, db)).data.away.source).toContain('Learning by doing')
    expect((await handleData({ method: 'PUT', cookie, body: data }, db)).status).toBe(200)
    expect((await handleData({ method: 'PUT', cookie, body: data }, db)).status).toBe(409)
  })

  it('rejects oversized UTF-8 writes without deleting or overwriting stored article text', async () => {
    const db = createStore({})
    const cookie = await signedIn(db, 'sizeguard')
    const original = 'original'.repeat(500)
    const put = (body) => handleData({ method: 'PUT', cookie, body }, db)
    expect((await put({ version: 0, tracks: [track('a', { source: original }), track('b', { source: original })], deleted: [] })).status).toBe(200)
    const tracks = [track('a', { source: 'changed'.repeat(500), log: [{ note: '文'.repeat(1_400_000) }] })]
    expect((await put({ version: 1, tracks, deleted: [{ id: 'b', at: 2 }] })).status).toBe(413)
    for (const id of ['a', 'b']) {
      expect((await handleData({ method: 'GET', cookie, query: { away: id } }, db)).data.away.source).toBe(original)
    }
  })

  it('removes an item’s kept text when the item is removed, and all of it with the account', async () => {
    const db = createStore({})
    const h = await signedIn(db, 'hana')
    const text = 'x'.repeat(5000)
    const one = await handleData({ method: 'PUT', cookie: h, body: { version: 0, tracks: [track('a', { source: text }), track('b', { source: text })], deleted: [] } }, db)
    expect(one.status).toBe(200)
    expect((await handleData({ method: 'GET', cookie: h, query: { away: 'a' } }, db)).status).toBe(200)
    await handleData({ method: 'PUT', cookie: h, query: { source: 'a' }, body: { text } }, db)
    await handleData({ method: 'PUT', cookie: h, query: { source: 'b' }, body: { text } }, db)
    await handleData({ method: 'PUT', cookie: h, body: { version: 1, tracks: [track('b', { source: '', away: true })], deleted: [{ id: 'a', at: 2 }] } }, db)
    expect((await handleData({ method: 'GET', cookie: h, query: { away: 'a' } }, db)).status).toBe(404)
    expect((await handleData({ method: 'GET', cookie: h, query: { source: 'a' } }, db)).status).toBe(404)
    expect((await handleData({ method: 'GET', cookie: h, query: { away: 'b' } }, db)).status).toBe(200)
    const userId = (await db.get('user:hana')).id
    expect((await handleAuth({ method: 'POST', cookie: h, body: { action: 'delete', password: 'longenough' } }, db)).status).toBe(200)
    expect(await db.get(`away:${userId}:b`)).toBeNull()
    expect(await db.get(`source:${userId}:b`)).toBeNull()
  })

  it('rejects malformed data', async () => {
    const db = createStore({})
    const c = await signedIn(db, 'dave')
    for (const body of [{ version: 0, tracks: [{ id: 1 }], deleted: [] }, { version: 'x', tracks: [], deleted: [] }, { version: 0, tracks: [], deleted: [{ id: 'x' }] }])
      expect((await handleData({ method: 'PUT', cookie: c, body }, db)).status).toBe(400)
  })
})

describe('shared climbs', async () => {
  const { handleShare, cleanShare } = await import('./share.js')
  const { createStore } = await import('./store.js')
  const concepts = [{ id: 'a', name: 'A', type: 'recall', summary: 's', prereqs: [], pL: 0.5, attempts: 3, misses: 1 }, { id: 'b', name: 'B', type: 'concept', prereqs: ['a'], pL: 0.1 }]
  const climb = { title: 'T', objective: 'o', concepts, startedAt: 1, source: 'private notes', log: [{ answer: 'secret' }] }

  it('publishes only whitelisted fields and serves them back', async () => {
    const db = createStore({})
    const { status, data } = await handleShare({ method: 'POST', body: climb, ip: '1.1.1.1' }, db)
    expect(status).toBe(200)
    expect(data.id).toMatch(/^[A-Za-z0-9]{10}$/)
    const got = await handleShare({ method: 'GET', query: { id: data.id } }, db)
    expect(JSON.stringify(got.data)).not.toMatch(/private notes|secret|attempts|misses/)
    expect(got.data.concepts.map((c) => c.name)).toEqual(['A', 'B'])
  })

  it('shares a climb imported from GitHub with its repo pointer, up to 300 steps', async () => {
    const db = createStore({})
    const many = Array.from({ length: 117 }, (_, i) => ({ id: `ex${i}`, name: `Exercise ${i}`, type: 'skill', summary: 'RL, Easy', prereqs: i ? [`ex${i - 1}`] : [], pL: 0.1 }))
    const pack = { url: 'https://github.com/acme/drills', owner: 'acme', repo: 'drills', ref: 'c'.repeat(40), path: '' }
    const { status, data } = await handleShare({ method: 'POST', body: { title: 'Drills', objective: pack.url, concepts: many, pack, publish: true }, ip: '3.3.3.3' }, db)
    expect(status).toBe(200)
    const got = await handleShare({ method: 'GET', query: { id: data.id } }, db)
    expect(got.data.pack).toEqual(pack)
    expect(got.data.concepts).toHaveLength(117)
    const { copyClimb } = await import('../src/lib/share.js')
    expect(copyClimb(got.data).pack).toEqual(pack)
    const tooMany = await handleShare({ method: 'POST', body: { title: 'Notes', objective: 'o', concepts: many }, ip: '3.3.3.3' }, db)
    expect(tooMany).toMatchObject({ status: 400, data: { error: 'That climb has 117 steps, and a shared climb can have at most 40.' } })
    for (const bad of [{ ...pack, url: 'https://evil.example/acme/drills' }, { ...pack, ref: 'main; rm' }, { ...pack, path: '../x' }, { ...pack, owner: 'a/b' }]) {
      expect(cleanShare({ title: 'Drills', objective: 'o', concepts: many, pack: bad })).toBeNull()
    }
  })

  it('rejects bad shapes, bad ids, and too many links from one IP', async () => {
    const db = createStore({})
    expect(cleanShare({ ...climb, concepts: [{ ...concepts[1], prereqs: ['zzz'] }] })).toBeNull()
    expect(cleanShare({ ...climb, concepts: [{ ...concepts[0], type: 'virus' }] })).toBeNull()
    expect((await handleShare({ method: 'GET', query: { id: '../etc' } }, db)).status).toBe(400)
    expect((await handleShare({ method: 'GET', query: { id: 'AAAAAAAAAA' } }, db)).status).toBe(404)
    for (let i = 0; i < 20; i++) await handleShare({ method: 'POST', body: climb, ip: '2.2.2.2' }, db)
    expect((await handleShare({ method: 'POST', body: climb, ip: '2.2.2.2' }, db)).status).toBe(429)
    expect((await handleShare({ method: 'POST', body: climb, ip: '3.3.3.3' }, db)).status).toBe(200)
  })
})

describe('account abuse limits', () => {
  it('limits new accounts per network and answers unknown users like wrong passwords', async () => {
    const db = createStore({})
    for (let i = 0; i < 10; i++) expect((await handleAuth({ method: 'POST', body: { action: 'register', username: `user${i}x`, password: 'correct horse' }, ip: '9.9.9.9' }, db)).status).toBe(200)
    expect((await handleAuth({ method: 'POST', body: { action: 'register', username: 'user99x', password: 'correct horse' }, ip: '9.9.9.9' }, db)).status).toBe(429)
    expect((await handleAuth({ method: 'POST', body: { action: 'register', username: 'other', password: 'correct horse' }, ip: '8.8.8.8' }, db)).status).toBe(200)
    const missing = await handleAuth({ method: 'POST', body: { action: 'login', username: 'nobody', password: 'correct horse' } }, db)
    expect(missing).toMatchObject({ status: 401, data: { error: 'Wrong username or password.' } })
  })
})

describe('every route answers JSON', () => {
  it('turns an unexpected exception into a JSON 500', async () => {
    const { safely } = await import('./http.js')
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const r = await safely(async () => { throw new Error('boom') }, 'test')
    expect(r.status).toBe(500)
    expect(r.data.error).toMatch(/Something went wrong/)
    spy.mockRestore()
  })
})

describe('the climbs page', () => {
  it('lists published climbs only, counts one start and finish per network, and ranks by finishing', async () => {
    const { handleShare } = await import('./share.js')
    const { createStore } = await import('./store.js')
    const store = createStore({})
    const climb = (title) => ({ title, objective: title, concepts: [{ id: 'a', name: 'A', type: 'concept', summary: '', prereqs: [], pL: 0.1 }] })
    const pub = (await handleShare({ method: 'POST', body: { ...climb('Listed'), publish: true }, ip: '1' }, store)).data.id
    const pub2 = (await handleShare({ method: 'POST', body: { ...climb('Finished one'), publish: true }, ip: '1' }, store)).data.id
    const priv = (await handleShare({ method: 'POST', body: climb('Private link'), ip: '1' }, store)).data.id
    for (const ip of ['a', 'a', 'b']) await handleShare({ method: 'POST', query: { id: pub, stat: 'start' }, ip }, store)
    await handleShare({ method: 'POST', query: { id: pub2, stat: 'start' }, ip: 'c' }, store)
    await handleShare({ method: 'POST', query: { id: pub2, stat: 'finish' }, ip: 'c' }, store)
    expect((await handleShare({ method: 'POST', query: { id: priv, stat: 'start' }, ip: 'a' }, store)).status).toBe(404)
    const { climbs } = (await handleShare({ method: 'GET', query: { list: '1' } }, store)).data
    expect(climbs.map((c) => c.title)).toEqual(['Finished one', 'Listed'])
    expect(climbs[1]).toMatchObject({ started: 2, finished: 0, steps: 1 })
  })
})

describe('browser reminders', () => {
  it('saves a subscription per account and sends one note to accounts with reviews due', async () => {
    const { handlePush, sendReminders } = await import('./push.js')
    const { createStore } = await import('./store.js')
    const { register } = await import('./auth.js')
    const store = createStore({})
    const reg = await register(store, { username: 'remindme', password: 'correct horse battery' }, '1')
    const cookie = `sw_session=${reg.token}`
    const sub = { endpoint: 'https://push.example.com/abc', keys: { p256dh: 'p', auth: 'a' } }
    expect((await handlePush({ method: 'POST', body: { subscription: sub }, cookie: '' }, store)).status).toBe(401)
    expect((await handlePush({ method: 'POST', body: { subscription: { endpoint: 'http://x' } }, cookie }, store)).status).toBe(400)
    expect((await handlePush({ method: 'POST', body: { subscription: sub }, cookie }, store)).status).toBe(200)
    const s = (await store.get('push:users')).items[0]
    await store.set(`data:${s}`, { version: 1, deleted: [], tracks: [{ id: 't', objective: 'o', title: 'o', concepts: [{ id: 'a', review: { due: 1 } }, { id: 'b', review: { due: Date.now() + 1e9 } }] }] })
    const sent = []
    const env = { VAPID_PUBLIC_KEY: 'k', VAPID_PRIVATE_KEY: 'p' }
    expect(await sendReminders(store, env, async (to, payload) => sent.push([to.endpoint, JSON.parse(payload).body]))).toEqual({ sent: 1 })
    expect(sent).toEqual([['https://push.example.com/abc', '1 review due. About five minutes.']])
    await sendReminders(store, env, async () => { throw Object.assign(new Error('gone'), { statusCode: 410 }) })
    expect(await store.get(`push:sub:${s}`)).toEqual([])
  })
})

describe('account settings', () => {
  it('changing the password ends other sessions; deleting the account erases it', async () => {
    const { handleAuth } = await import('../api/auth.js')
    const { createStore } = await import('./store.js')
    const db = createStore({})
    const a = await handleAuth({ method: 'POST', body: { action: 'register', username: 'leaver', password: 'first password' }, ip: '9' }, db)
    const b = await handleAuth({ method: 'POST', body: { action: 'login', username: 'leaver', password: 'first password' } }, db)
    const ca = `sw_session=${a.token}`, cb = `sw_session=${b.token}`
    expect((await handleAuth({ method: 'POST', body: { action: 'password', password: 'wrong one!', next: 'second password' }, cookie: ca }, db)).status).toBe(403)
    expect((await handleAuth({ method: 'POST', body: { action: 'password', password: 'first password', next: 'second password' }, cookie: ca }, db)).status).toBe(200)
    expect((await handleAuth({ method: 'GET', cookie: cb }, db)).data.username).toBe(null)
    expect((await handleAuth({ method: 'GET', cookie: ca }, db)).data.username).toBe('leaver')
    expect((await handleAuth({ method: 'POST', body: { action: 'delete', password: 'first password' }, cookie: ca }, db)).status).toBe(403)
    expect((await handleAuth({ method: 'POST', body: { action: 'delete', password: 'second password' }, cookie: ca }, db)).status).toBe(200)
    expect((await handleAuth({ method: 'GET', cookie: ca }, db)).data.username).toBe(null)
    expect((await handleAuth({ method: 'POST', body: { action: 'login', username: 'leaver', password: 'second password' } }, db)).status).toBe(401)
  })
})

describe('password reset', () => {
  it('stores an optional recovery email, updates or clears it with the current password, and never enumerates accounts', async () => {
    const db = createStore({})
    const reg = await handleAuth({ method: 'POST', body: { action: 'register', username: 'maya', password: 'first password', email: 'Maya@Example.com' }, ip: '1.2.3.4' }, db)
    expect(reg).toMatchObject({ status: 200, data: { username: 'maya', email: 'maya@example.com' } })
    const cookie = cookieOf(reg)
    expect((await handleAuth({ method: 'GET', cookie }, db)).data).toMatchObject({ username: 'maya', email: 'maya@example.com' })

    expect((await handleAuth({ method: 'POST', body: { action: 'email', password: 'first password', email: 'not-an-email' }, cookie }, db)).status).toBe(400)
    expect((await handleAuth({ method: 'POST', body: { action: 'email', password: 'wrong password', email: 'other@example.com' }, cookie }, db)).status).toBe(403)
    expect((await handleAuth({ method: 'POST', body: { action: 'email', password: 'first password', email: 'new@example.com' }, cookie }, db)).data).toMatchObject({ ok: true, email: 'new@example.com' })
    expect((await handleAuth({ method: 'POST', body: { action: 'email', password: 'first password', email: '' }, cookie }, db)).data).toMatchObject({ ok: true, email: null })

    expect((await handleAuth({ method: 'POST', body: { action: 'requestReset', username: 'maya' }, ip: '1.2.3.4' }, db, { env: {} })).status).toBe(503)

    const sent = []
    const sendEmail = async (mail, meta) => sent.push({ mail, meta })
    const noEmail = await handleAuth({ method: 'POST', body: { action: 'requestReset', username: 'maya' }, ip: '1.2.3.4' }, db, { sendEmail })
    const missing = await handleAuth({ method: 'POST', body: { action: 'requestReset', username: 'nobody' }, ip: '1.2.3.4' }, db, { sendEmail })
    expect(noEmail.status).toBe(200)
    expect(missing).toEqual(noEmail)
    expect(sent).toHaveLength(0)
  })

  it('sends a single-use hashed reset link, clears lockouts, revokes old sessions and agent access, and rate-limits requests', async () => {
    const db = createStore({})
    const reg = await handleAuth({ method: 'POST', body: { action: 'register', username: 'alex', password: 'old password', email: 'alex@example.com' }, ip: '5.5.5.5' }, db)
    const oldCookie = cookieOf(reg)
    for (let i = 0; i < 5; i++) await handleAuth({ method: 'POST', body: { action: 'login', username: 'alex', password: 'wrong password' } }, db)
    expect((await handleAuth({ method: 'POST', body: { action: 'login', username: 'alex', password: 'old password' } }, db)).status).toBe(429)

    const sent = []
    const sendEmail = async (mail, meta) => sent.push({ mail, meta })
    const first = await handleAuth({ method: 'POST', body: { action: 'requestReset', username: 'alex' }, ip: '5.5.5.5', origin: 'https://stepwise.test' }, db, { env: {}, sendEmail })
    expect(first.status).toBe(200)
    expect(sent).toHaveLength(1)
    expect(sent[0].mail.to).toEqual(['alex@example.com'])
    expect(sent[0].meta.link).toBe(`https://stepwise.test/reset?token=${encodeURIComponent(sent[0].meta.token)}`)
    expect(await db.get(`reset:${sent[0].meta.token}`)).toBeNull()

    await handleAuth({ method: 'POST', body: { action: 'requestReset', username: 'alex' }, ip: '5.5.5.5', origin: 'https://stepwise.test' }, db, { env: {}, sendEmail })
    expect(sent).toHaveLength(2)
    expect((await handleAuth({ method: 'POST', body: { action: 'resetPassword', token: sent[0].meta.token, next: 'brand new password' }, ip: '5.5.5.5' }, db)).status).toBe(400)
    expect((await handleAuth({ method: 'POST', body: { action: 'resetPassword', token: 'short', next: 'brand new password' }, ip: '5.5.5.5' }, db)).status).toBe(400)

    const { id } = await db.get('user:alex')
    await db.set(`oauth:user:${id}`, ['access:agent'])
    await db.set('oauth:access:agent', { userId: id })
    const done = await handleAuth({ method: 'POST', body: { action: 'resetPassword', token: sent[1].meta.token, next: 'brand new password' }, ip: '5.5.5.5' }, db)
    expect(done).toMatchObject({ status: 200, data: { username: 'alex', email: 'alex@example.com' } })
    expect(await db.get('oauth:access:agent')).toBeNull()
    expect((await handleAuth({ method: 'GET', cookie: oldCookie }, db)).data.username).toBeNull()
    expect((await handleAuth({ method: 'GET', cookie: cookieOf(done) }, db)).data.username).toBe('alex')
    expect((await handleAuth({ method: 'POST', body: { action: 'resetPassword', token: sent[1].meta.token, next: 'another password' }, ip: '5.5.5.5' }, db)).status).toBe(400)
    expect((await handleAuth({ method: 'POST', body: { action: 'login', username: 'alex', password: 'old password' } }, db)).status).toBe(401)
    expect((await handleAuth({ method: 'POST', body: { action: 'login', username: 'alex', password: 'brand new password' } }, db)).status).toBe(200)

    for (let i = 0; i < 5; i++) await handleAuth({ method: 'POST', body: { action: 'requestReset', username: 'nobody' }, ip: '6.6.6.6' }, db, { sendEmail })
    expect((await handleAuth({ method: 'POST', body: { action: 'requestReset', username: 'nobody' }, ip: '6.6.6.6' }, db, { sendEmail })).status).toBe(429)
  })

  it('clears pending reset tokens on delivery failure, password change, and account deletion', async () => {
    const db = createStore({})
    const reg = await handleAuth({ method: 'POST', body: { action: 'register', username: 'zoe', password: 'first password', email: 'zoe@example.com' }, ip: '7.7.7.7' }, db)
    const cookie = cookieOf(reg)
    const fail = await handleAuth({ method: 'POST', body: { action: 'requestReset', username: 'zoe' }, ip: '7.7.7.7' }, db, { sendEmail: async () => { throw new Error('resend down') } })
    expect(fail.status).toBe(502)

    const tokens = []
    await handleAuth({ method: 'POST', body: { action: 'requestReset', username: 'zoe' }, ip: '7.7.7.8' }, db, { sendEmail: async (_, meta) => tokens.push(meta.token) })
    await handleAuth({ method: 'POST', body: { action: 'password', password: 'first password', next: 'second password' }, cookie }, db)
    expect((await handleAuth({ method: 'POST', body: { action: 'resetPassword', token: tokens[0], next: 'third password' }, ip: '7.7.7.8' }, db)).status).toBe(400)

    await handleAuth({ method: 'POST', body: { action: 'requestReset', username: 'zoe' }, ip: '7.7.7.9' }, db, { sendEmail: async (_, meta) => tokens.push(meta.token) })
    await handleAuth({ method: 'POST', body: { action: 'delete', password: 'second password' }, cookie }, db)
    expect((await handleAuth({ method: 'POST', body: { action: 'resetPassword', token: tokens[1], next: 'third password' }, ip: '7.7.7.9' }, db)).status).toBe(400)
  })
})

