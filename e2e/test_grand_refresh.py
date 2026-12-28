import json
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, PYO, check_errors, open_goals

def cdn(route):
    f = PYO / route.request.url.split('/full/')[1].split('?')[0]
    if not f.exists(): return route.fulfill(status=404, body='')
    ct = {'.wasm': 'application/wasm', '.json': 'application/json', '.zip': 'application/zip'}.get(f.suffix, 'text/javascript')
    route.fulfill(body=f.read_bytes(), headers={'content-type': ct, 'access-control-allow-origin': '*'})

errors = []
with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    p = b.new_context(viewport={'width': 1280, 'height': 860}).new_page()
    p.route('**/api/llm', lambda r: r.fulfill(status=500, json={"error": "no model in this test"}))
    p.route('https://cdn.jsdelivr.net/pyodide/**', cdn)
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.goto(BASE + '/')
    open_goals(p); p.get_by_role('button', name='Browse climbs').click()
    p.get_by_role('dialog', name='Climbs').locator('.climbs-list button', has_text='Stanford CS336').click()
    expect(p.locator('.ws.open')).to_have_count(1, timeout=120000)
    p.wait_for_timeout(1500)
    # Turn the third climb into an older copy: old text, a step missing, no version mark, and some progress.
    tid = p.evaluate("""() => {
      const d = JSON.parse(localStorage.getItem('stepwise.v1'))
      const t = d.tracks.find(t => t.grand && t.grand.id === 'cs336' && t.grand.order === 3)
      t.seeded.budget = { ...t.seeded.budget, problem: 'OLD COPY. Under approximation C=6ND, C=3e20 FLOPs and N=5e9 parameters.' }
      t.concepts = t.concepts.filter(c => c.id !== 'isoflop-frontier')
      delete t.seeded['isoflop-frontier']
      delete t.seededRev
      const c = t.concepts.find(c => c.id === 'budget'); c.attempts = 2; c.pL = 0.6
      localStorage.setItem('stepwise.v1', JSON.stringify(d))
      return t.id
    }""")
    p.goto(f'{BASE}/goal/{tid}')
    p.wait_for_function("""(id) => { const t = JSON.parse(localStorage.getItem('stepwise.v1')).tracks.find(t => t.id === id); return t.seededRev && t.seeded['isoflop-frontier'] }""", arg=tid, timeout=30000)
    t = p.evaluate("(id) => JSON.parse(localStorage.getItem('stepwise.v1')).tracks.find(t => t.id === id)", tid)
    budget = next(c for c in t['concepts'] if c['id'] == 'budget')
    assert budget['attempts'] == 2 and budget['pL'] == 0.6, budget
    assert 'OLD COPY' not in t['seeded']['budget']['problem']
    assert any(c['id'] == 'isoflop-frontier' for c in t['concepts'])
    print('1. a started grand climb takes the shipped steps and text on load, and keeps the progress made on it')
    b.close()
check_errors(errors)
