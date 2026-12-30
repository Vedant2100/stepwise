// Builds src/lib/fixtures/world-real.json, the placing test's real data: the
// learner's goals and saved links, with vectors from the same sentence model
// World uses. Run: node scripts/world-fixture.mjs input.json
// input.json: { goals: { id: [title, [idea names]] }, links: [{ id, url, title, text }] }
import { readFileSync, writeFileSync } from 'node:fs'
import { embedTexts } from '../server/embed.js'
import { ideaText } from '../src/lib/semantic.js'

const { goals, links } = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const items = []
for (const [id, [title, names]] of Object.entries(goals)) {
  names.forEach((name, j) => items.push({ id: `${id}:${j}`, trackId: id, trackName: title, post: false, link: false, name, summary: '', quote: '', after: j ? `${id}:${j - 1}` : null }))
}
for (const l of links.filter((l) => l.text.trim() || !/^(https?:\/\/|X post by )/.test(l.title))) items.push({ id: `${l.id}:link`, trackId: l.id, trackName: l.title, post: true, link: true, name: l.title, summary: l.text.slice(0, 600), quote: '', after: null, url: l.url })
const vectors = await embedTexts(items.map(ideaText))
const pack = (v) => Buffer.from(Int8Array.from(v, (x) => Math.max(-127, Math.min(127, Math.round(x * 127))))).toString('base64')
writeFileSync(new URL('../src/lib/fixtures/world-real.json', import.meta.url), JSON.stringify({ items: items.map((x, i) => ({ ...x, v: pack(vectors[i]) })) }))
console.log(items.length, 'items')
