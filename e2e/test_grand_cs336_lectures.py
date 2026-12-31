import json
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, OUT, PYO, check_errors, open_goals

calls = []
def llm(route):
    calls.append(json.loads(route.request.post_data).get('prompt', '')[:80])
    route.fulfill(status=500, json={"error": "no model in this test"})
def cdn(route):
    f = PYO / route.request.url.split('/full/')[1].split('?')[0]
    if not f.exists(): return route.fulfill(status=404, body='')
    ct = {'.wasm': 'application/wasm', '.json': 'application/json', '.zip': 'application/zip'}.get(f.suffix, 'text/javascript')
    route.fulfill(body=f.read_bytes(), headers={'content-type': ct, 'access-control-allow-origin': '*'})

errors = []
with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    p = b.new_context(viewport={'width': 1280, 'height': 860}).new_page()
    p.route('**/api/llm', llm); p.route('https://cdn.jsdelivr.net/pyodide/**', cdn)
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.goto(BASE + '/')
    open_goals(p); p.get_by_role('button', name='Browse climbs').click()
    p.get_by_role('dialog', name='Climbs').locator('.climbs-list button', has_text='CS336 lectures').click()
    ws = p.locator('.ws.open')
    expect(ws.locator('.step-menu .title b')).to_have_text('Why build from scratch', timeout=120000)
    expect(ws.locator('.tab.on')).to_have_attribute('aria-label', 'Retrieval drill')
    assert not calls, f'model calls: {calls}'
    print('1. the CS336 lectures card starts lecture 1 from its own exercise, with no model call')

    ws.get_by_role('button', name='Back', exact=True).click()
    open_goals(p)
    side = p.get_by_role('complementary', name='Objectives')
    shelf = side.locator('.side-grand', has_text='CS336 Lectures')
    expect(shelf.locator('small')).to_have_text('0/143')
    expect(shelf).not_to_contain_text('18 climbs')
    expect(side.locator('.goal.in-grand')).to_have_count(5)
    expect(side.locator('.goal.in-grand').first.locator('span').first).to_have_text('Overview and tokenization')
    side.get_by_role('button', name='Show all 18 climbs').click()
    expect(side.locator('.goal.in-grand')).to_have_count(18)
    p.screenshot(path=f'{OUT}/grand-cs336-lectures.png')
    p.keyboard.press('Escape')
    print('2. the bar shows the current lecture and the next few on one CS336 Lectures shelf, and all 18 on request')

    p.reload()
    open_goals(p); p.get_by_role('button', name='Browse climbs').click()
    climbs = p.get_by_role('dialog', name='Climbs')
    expect(climbs.locator('.climbs-list button', has_text='CS336 lectures')).to_contain_text('Continue')
    expect(climbs.locator('.climbs-list button', has_text='Stanford CS336')).to_contain_text('Start')
    assert not calls, f'model calls: {calls}'
    print('3. once started it continues, and the assignments climb is still offered separately')

    climbs.locator('.climbs-list button', has_text='Stanford CS336').click()
    ws = p.locator('.ws.open')
    expect(ws.locator('.step-menu .title b')).to_have_text('UTF-8 round trip', timeout=120000)
    ws.get_by_role('button', name='Back', exact=True).click()
    open_goals(p)
    side = p.get_by_role('complementary', name='Objectives')
    expect(side.locator('.side-grand')).to_have_count(1)
    expect(side.locator('.side-grand > span')).to_have_text('CS336')
    expect(side.locator('.side-grand small')).to_have_text('0/266')
    side.get_by_role('button', name='Show all 24 climbs').click()
    names = side.locator('.goal.in-grand > span')
    expect(names).to_have_count(24)
    expect(names.nth(0)).to_have_text('Transformer from Scratch')
    expect(names.nth(6)).to_have_text('Lecture 1 — Overview and tokenization')
    p.screenshot(path=f'{OUT}/grand-cs336-one-shelf.png')
    assert not calls, f'model calls: {calls}'
    print('4. with the assignments started too, the goals list shows one CS336 shelf: the six climbs, then each lecture by number')
    b.close()
check_errors(errors)
