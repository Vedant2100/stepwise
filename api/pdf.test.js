import { afterEach, expect, it, vi } from 'vitest'
import { createStore } from '../server/store.js'
import { handleSave } from './ingest.js'
import { handleData } from './data.js'
import { callLLM } from './llm.js'
import { distill, postClaims } from '../src/lib/distill.js'
import { save } from '../server/sync.js'

const text = 'A learner reads the whole article. The middle explains the chart. The conclusion gives a final example for practice.'
const stream = `BT /F1 8 Tf 10 700 Td (${text}) Tj ET`
const objects = [
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 800 800] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
]
let file = '%PDF-1.4\n'
const offsets = objects.map((o, i) => {
  const offset = file.length
  file += `${i + 1} 0 obj\n${o}\nendobj\n`
  return String(offset).padStart(10, '0') + ' 00000 n \n'
})
file += `xref\n0 6\n0000000000 65535 f \n${offsets.join('')}trailer\n<< /Root 1 0 R /Size 6 >>\nstartxref\n${file.length}\n%%EOF`
const pdf = Buffer.from(file).toString('base64')
const page = { url: 'https://example.org/article', title: 'A lesson', text, pdf }
const cookie = 'sw_session=' + 'a'.repeat(64)
async function setup() {
  const db = createStore({})
  await db.set('session:' + 'a'.repeat(64), { userId: 'one' })
  await db.set('session:' + 'b'.repeat(64), { userId: 'two' })
  return db
}
afterEach(() => vi.unstubAllGlobals())

it('rejects missing passages, invalid files and unauthenticated saves without recording a link', async () => {
  const db = await setup()
  expect((await handleSave(page, '', db)).status).toBe(401)
  for (const bad of [{ pdf: 'invalid' }, { text: text.replace('middle', 'missing paragraph') }, { text: text + ' missing end' }]) {
    expect((await handleSave({ ...page, ...bad }, cookie, db)).status).toBe(422)
  }
  expect(await db.get('data:one')).toBeNull()
})

it('upgrades a saved link, sends the exact private PDF once per read and deletes it with its item', async () => {
  const db = await setup()
  await handleSave({ url: page.url, title: page.title }, cookie, db)
  expect((await handleSave(page, cookie, db)).data).toMatchObject({ saved: true, pdf: true })
  expect((await handleSave(page, cookie, db)).data.saved).toBe(false)
  const { tracks, version } = await db.get('data:one')
  expect(tracks).toHaveLength(1)
  expect(JSON.stringify(tracks)).not.toContain(pdf)
  const query = { pdf: tracks[0].reading.pdf }
  const download = who => handleData({ cookie: who, query, method: 'GET' }, db)
  expect((await download(cookie)).pdf).toBe(pdf)
  const other = 'sw_session=' + 'b'.repeat(64)
  expect((await download(other)).status).toBe(404)
  const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ content: [{ text: '{}' }] }) }))
  vi.stubGlobal('fetch', fetch)
  const model = (who, prompt, opts) => callLLM({ system: 'Read', prompt, cache: {}, ...opts }, '', { ANTHROPIC_API_KEY: 'mock' }, {}, { cookie: who, db })
  expect((await model(other, 'read', query)).status).toBe(404)
  const ask = async (_, prompt, opts) => {
    expect(prompt).not.toContain(text)
    expect((await model(cookie, prompt, opts)).status).toBe(200)
    return { claims: [{ claim: 'Read', quote: text }] }
  }
  const post = { title: page.title, text, ...query }
  await distill(post, ask)
  await postClaims(post, ask)
  expect(fetch).toHaveBeenCalledTimes(2)
  for (const [, init] of fetch.mock.calls) {
    const blocks = JSON.parse(init.body).messages[0].content
    expect(blocks[0]).toEqual({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: pdf } })
    expect(blocks[1].type).toBe('text')
  }
  await save(db, 'one', { version, tracks: [], deleted: [{ id: tracks[0].id, at: 1 }] })
  expect((await download(cookie)).status).toBe(404)
})
