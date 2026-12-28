"""Screenshots of the visuals in the featured climbs: line-chart simulations
and figures in step text, at desktop and phone widths, for review. Not a test:
run it by hand (python3 e2e/shots_climbs.py) or with the Screenshots workflow."""
import json
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, OUT, PYO, open_goals

# (card on the Climbs page, climb index in the grand climb, step id, shot name)
GRAND = [
    ('Stanford CS336', 0, 'basics-lr-schedule-sim', 'cs336-1-lr-schedule'),
    ('Stanford CS336', 0, 'bpe-merge', 'cs336-1-bpe-merge'),
    ('Stanford CS336', 1, 'arithmetic-intensity', 'cs336-2-roofline'),
    ('Stanford CS336', 2, 'isoflop-frontier', 'cs336-3-isoflop'),
    ('Stanford CS336', 2, 'budget', 'cs336-3-budget'),
    ('Stanford CS336', 4, 'group-advantages', 'cs336-5-grpo'),
    ('Stanford CS336', 5, 'prefill-decode', 'cs336-6-prefill-decode'),
    ('CS336 lectures', 0, 'l1-train-bpe', 'lec-01-bpe'),
    ('CS336 lectures', 1, 'l2-roofline', 'lec-02-roofline'),
    ('CS336 lectures', 5, 'l6-tiled-matmul', 'lec-06-tiled-matmul'),
    ('CS336 lectures', 7, 'l8-bubble', 'lec-08-bubble'),
    ('CS336 lectures', 9, 'l10-paged-kv', 'lec-10-paged-kv'),
    ('CS336 lectures', 13, 'l14-minhash-lsh', 'lec-14-minhash'),
    ('CS336 lectures', 16, 'l17-anyres', 'lec-17-anyres'),
    ('CS336 lectures', 17, 'l18-loop-transient', 'lec-18-loop'),
]
DEMO = [('Feel the learning rate', 'gd-lr-sim'), ('Derive the gradient of mean squared error', 'gd-derive'), ('Find the bug in a training loop', 'gd-bug')]
PHONE = {'gd-lr-sim', 'cs336-1-bpe-merge', 'lec-08-bubble'}


def cdn(route):
    f = PYO / route.request.url.split('/full/')[1].split('?')[0]
    if not f.exists(): return route.fulfill(status=404, body='')
    ct = {'.wasm': 'application/wasm', '.json': 'application/json', '.zip': 'application/zip'}.get(f.suffix, 'text/javascript')
    route.fulfill(body=f.read_bytes(), headers={'content-type': ct, 'access-control-allow-origin': '*'})


def settle(p):
    p.wait_for_timeout(900)
    p.evaluate("Promise.all([...document.images].map(i => i.complete ? 1 : new Promise(r => { i.onload = i.onerror = r })))")
    p.wait_for_timeout(300)


def run(b, kind, width, height):
    p = b.new_page(viewport={'width': width, 'height': height})
    p.add_init_script("try { if (!sessionStorage.getItem('seeded')) { localStorage.clear(); localStorage.setItem('stepwise.code', 'x'); sessionStorage.setItem('seeded', '1') } } catch {}")
    p.route('**/api/llm', lambda r: r.fulfill(status=500, json={"error": "no model in the screenshots"}))
    p.route('https://cdn.jsdelivr.net/pyodide/**', cdn)
    want = lambda name: kind == 'desk' or name in PHONE
    snap = lambda name: p.screenshot(path=f'{OUT}/{kind}-climb-{name}.png')
    p.goto(BASE + '/'); p.wait_for_timeout(600)
    snap('00-home')
    # Gradient descent, the home page's own climb.
    p.locator('.climb-hero').get_by_role('button', name='Start the climb').click()
    ws = p.locator('.ws.open')
    expect(ws.locator('.tab.on')).to_have_attribute('aria-label', 'Simulation', timeout=20000)
    for title, name in DEMO:
        if not want(name): continue
        if ws.locator('.step-menu .title b').inner_text() != title:
            ws.get_by_label('Jump to another step').click()
            ws.locator('.step-menu .step-list button', has_text=title).click()
            expect(ws.locator('.step-menu .title b')).to_have_text(title, timeout=20000)
        settle(p); snap(name)
    ws.get_by_role('button', name='Back', exact=True).click()
    # The two CS336 grand climbs: start each once, then open steps by address.
    started = set()
    for card, climb, step, name in GRAND:
        if not want(name): continue
        if card not in started:
            p.goto(BASE + '/')
            open_goals(p); p.get_by_role('button', name='Browse climbs').click()
            p.get_by_role('dialog', name='Climbs').locator('.climbs-list button', has_text=card).first.click()
            expect(p.locator('.ws.open')).to_have_count(1, timeout=120000)
            started.add(card)
        grand = 'cs336' if card == 'Stanford CS336' else 'cs336-lectures'
        tid = p.evaluate("([g, n]) => JSON.parse(localStorage.getItem('stepwise.v1')).tracks.find(t => t.grand && t.grand.id === g && t.grand.order === n).id", [grand, climb + 1])
        p.goto(f'{BASE}/goal/{tid}/step/{step}')
        expect(p.locator('.ws.open')).to_have_count(1, timeout=60000)
        settle(p); snap(name)
        if name == 'cs336-1-bpe-merge':
            p.locator('.ws.open .md-fig-open').first.click()
            expect(p.locator('dialog.fig-big')).to_be_visible()
            settle(p); snap(name + '-enlarged')
            p.keyboard.press('Escape')
            expect(p.locator('dialog.fig-big')).to_have_count(0)
    p.close()


with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    run(b, 'desk', 1280, 860)
    run(b, 'phone', 390, 844)
    b.close()
print('shots in', OUT)
