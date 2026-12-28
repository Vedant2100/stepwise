"""Checks that a web page on another site can ask the free FLUX.1 schnell Space
for a picture straight from the browser (CORS), as Stepwise would."""
import subprocess, time
from playwright.sync_api import sync_playwright
srv = subprocess.Popen(['python3', '-m', 'http.server', '8000', '--bind', '127.0.0.1'])
time.sleep(1)
JS = r"""
async () => {
  const host = 'https://black-forest-labs-flux-1-schnell.hf.space'
  const out = {}
  for (const base of [host + '/gradio_api', host]) {
    try {
      const r = await fetch(base + '/call/infer', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ data: ['A papercraft lighthouse on a calm sea, no text', 3, false, 832, 640, 4] }) })
      out[base] = { status: r.status, body: (await r.text()).slice(0, 300) }
      if (r.ok) {
        const { event_id } = JSON.parse(out[base].body)
        const s = await fetch(`${base}/call/infer/${event_id}`)
        const text = await s.text()
        out[base].stream = text.slice(0, 600)
        const m = text.match(/event: complete\ndata: (.*)/)
        if (m) { const url = JSON.parse(m[1])[0].url; const img = await fetch(url); out[base].image = { status: img.status, type: img.headers.get('content-type'), bytes: (await img.arrayBuffer()).byteLength } }
        break
      }
    } catch (e) { out[base] = { error: String(e) } }
  }
  return out
}
"""
with sync_playwright() as pw:
    b = pw.chromium.launch(); p = b.new_page()
    p.on('console', lambda m: print('console:', m.text[:300]))
    p.goto('http://127.0.0.1:8000/')
    print(p.evaluate(JS))
    b.close()
srv.kill()
