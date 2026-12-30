// Reads each link in ingest-urls.txt through the live /api/ingest and prints title and opening text as JSON.
import { readFileSync } from 'node:fs'
const urls = readFileSync(new URL('./ingest-urls.txt', import.meta.url), 'utf8').split('\n').map((l) => l.trim()).filter((l) => /^https?:/.test(l))
const out = []
for (const url of urls) {
  try {
    const res = await fetch('https://trystepwise.vercel.app/api/ingest', { method: 'POST', headers: { 'content-type': 'application/json', 'x-access-code': process.env.CODE ?? '' }, body: JSON.stringify({ url }), signal: AbortSignal.timeout(130000) })
    const d = await res.json().catch(() => ({}))
    out.push({ url, status: res.status, title: d.title ?? '', text: (d.text ?? '').slice(0, 1500) })
  } catch (e) { out.push({ url, status: 0, title: '', text: '' }) }
}
console.log('PAGES ' + Buffer.from(JSON.stringify(out)).toString('base64'))
