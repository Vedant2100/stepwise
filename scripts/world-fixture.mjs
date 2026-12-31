// Rebuilds the vectors in src/lib/fixtures/world-real.json, the World tests'
// real data (the learner's goals and saved links: titles and opening text read
// from the live site), with the same sentence model and the same text the app
// uses. Saved links keep full float vectors (field f), since grouping them sits
// close to its threshold; goal ideas keep 8-bit ones (field v).
// Run: node scripts/world-fixture.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { embedTexts } from '../server/embed.js'
import { ideaText } from '../src/lib/semantic.js'

const path = new URL('../src/lib/fixtures/world-real.json', import.meta.url)
const { items } = JSON.parse(readFileSync(path, 'utf8'))
const vectors = await embedTexts(items.map((x) => ideaText({ name: x.name, summary: x.summary, quote: x.quote })))
const int8 = (v) => Buffer.from(Int8Array.from(v, (x) => Math.max(-127, Math.min(127, Math.round(x * 127))))).toString('base64')
const f32 = (v) => Buffer.from(Float32Array.from(v).buffer).toString('base64')
const out = items.map(({ v: _v, f: _f, ...x }, i) => (x.link ? { ...x, f: f32(vectors[i]) } : { ...x, v: int8(vectors[i]) }))
writeFileSync(path, JSON.stringify({ items: out }))
console.log(items.length, 'items')
