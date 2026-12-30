// Reads each link in ingest-urls.txt through the live /api/ingest, as "Take them in" does, and prints what came back.
import { readFileSync } from 'node:fs'
const urls = readFileSync(new URL('./ingest-urls.txt', import.meta.url), 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#') && !l.startsWith('---')).filter((l) => /^https?:/.test(l))
const one = async (url) => {
  const t = Date.now()
  try {
    const res = await fetch('https://trystepwise.vercel.app/api/ingest', { method: 'POST', headers: { 'content-type': 'application/json', 'x-access-code': process.env.CODE ?? '' }, body: JSON.stringify({ url }), signal: AbortSignal.timeout(130000) })
    const text = await res.text()
    let d = {}; try { d = JSON.parse(text) } catch { d = { raw: text.slice(0, 200) } }
    console.log(`PROBE ${res.status} ${Date.now() - t}ms ${url} :: ${d.error ?? ''} ${d.code ?? ''} title=${(d.title ?? '').slice(0, 60)} text=${d.text?.length ?? 0} pdf=${Boolean(d.pdf)} ${d.raw ?? ''}`)
  } catch (e) { console.log(`PROBE ERR ${Date.now() - t}ms ${url} :: ${e.message}`) }
}
console.log('code set:', Boolean(process.env.CODE))
await Promise.all(urls.slice(0, 6).map(one))
for (const u of urls.slice(6)) await one(u)
