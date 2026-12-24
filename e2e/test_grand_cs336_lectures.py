import json
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, OUT, PYO, check_errors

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
    card = p.locator('article.climb-card', has_text='CS336 lectures, Spring 2026')
    expect(card).to_contain_text('all 18 Spring 2026 lectures, 129 steps')
    card.get_by_role('button', name='Start').click()
    ws = p.locator('.ws.open')
    expect(ws.locator('.step-menu .title b')).to_have_text('Why build from scratch', timeout=120000)
    expect(ws.locator('.tab.on')).to_have_attribute('aria-label', 'Retrieval drill')
    assert not calls, f'model calls: {calls}'
    print('1. the CS336 lectures card starts lecture 1 from its own exercise, with no model call')

    ws.get_by_role('button', name='Back', exact=True).click()
    p.get_by_role('button', name='Goals and reading').click()
    side = p.get_by_role('complementary', name='Objectives')
    shelf = side.locator('.side-grand', has_text='CS336 Lectures')
    expect(shelf.locator('small')).to_have_text('18 climbs · 0/129')
    expect(side.locator('.goal.in-grand')).to_have_count(18)
    expect(side.locator('.goal.in-grand').first.locator('span').first).to_have_text('Overview and tokenization')
    p.screenshot(path=f'{OUT}/grand-cs336-lectures.png')
    p.keyboard.press('Escape')
    print('2. the bar shows all 18 lectures on one CS336 Lectures shelf, named by topic')

    p.reload()
    p.get_by_role('button', name='New goal', exact=True).click()
    expect(p.locator('article.climb-card', has_text='CS336 lectures, Spring 2026').get_by_role('button', name='Continue')).to_be_visible()
    expect(p.locator('article.climb-card', has_text='Stanford CS336').get_by_role('button', name='Start')).to_be_visible()
    assert not calls, f'model calls: {calls}'
    print('3. once started it continues, and the assignments climb is still offered separately')
    b.close()
check_errors(errors)
