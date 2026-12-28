// Turns an ingest audit (posts merged, then a narrated diagram per scene) into
// the plan for an illustrated, narrated video: an opening, one picture per
// scene, and a closing. The diagrams and their lines come from the app itself.
import { readFileSync, writeFileSync } from 'node:fs'
import { parseJSON } from '../../src/lib/llm.js'

const audit = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const pick = (k) => audit.out.find((r) => r[k])?.[k]
const watch = pick('watch')
const posts = pick('posts')
const many = pick('many')
if (!watch || watch.error || !watch.scenes?.length) throw new Error(`no diagram scenes: ${watch?.error ?? 'none made'}`)

const prompt = `Posts: ${posts.map((p) => p.title).join('; ')}
Theme: ${many?.theme ?? ''}
A narrated video teaches these posts in ${watch.scenes.length} scenes. Each scene is a diagram drawn step by step while a narrator speaks:
${watch.scenes.map((s, i) => `Scene ${i}: ${s.title}\n${s.steps.map((t) => `- ${t.says}`).join('\n')}`).join('\n')}

Write what goes around the diagrams:
- open: what the narrator says first, at most 26 words. Name the question these posts answer between them and why it matters to someone building agents. Plain words, no jargon, no numbers.
- close: what the narrator says last, at most 26 words. The one thing to remember, said in a fresh way, ending on the open question if the posts leave one.
- cover: a picture for the opening.
- pictures: one picture per scene, in order.
Each picture is one sentence describing a concrete scene that shows the idea as a visual metaphor: real objects, one clear subject, a simple background. Never ask for writing, letters, numbers, labels, signs, screens, charts or diagrams in the picture, because the diagram carries the words. The same small robot can appear across pictures so they feel like one story.

Return JSON only: {"open":"","close":"","cover":"","pictures":[""]}`

const res = await fetch('https://api.anthropic.com/v1/messages', {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
  body: JSON.stringify({ model: process.env.STEPWISE_MODEL || 'claude-sonnet-5-5', max_tokens: 2000, system: 'You write tight narration and picture briefs for short explainer videos. Reply with JSON only.', messages: [{ role: 'user', content: prompt }] }),
  signal: AbortSignal.timeout(120_000),
})
const data = await res.json()
if (!res.ok) throw new Error(`model API ${res.status}: ${data?.error?.message ?? ''}`)
const got = parseJSON(data.content.map((c) => c.text ?? '').join(''))
const pictures = Array.isArray(got?.pictures) ? got.pictures : []
if (!got?.open || !got?.close || !got?.cover || pictures.length < watch.scenes.length) throw new Error(`plan incomplete: ${JSON.stringify(got).slice(0, 400)}`)

const plan = {
  theme: many?.theme ?? '',
  posts: posts.map((p) => p.title),
  parts: [
    { kind: 'open', picture: got.cover, says: got.open },
    ...watch.scenes.map((scene, i) => ({ kind: 'scene', picture: pictures[i], scene })),
    { kind: 'close', picture: got.cover, says: got.close },
  ],
}
writeFileSync(process.argv[3], JSON.stringify(plan, null, 2))
console.log(JSON.stringify({ open: got.open, close: got.close, cover: got.cover, pictures }, null, 2))
