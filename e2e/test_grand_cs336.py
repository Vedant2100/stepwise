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
    expect(p.locator('article.climb-card', has_text='CS336')).to_have_count(0)
    p.get_by_role('button', name='Goals', exact=True).click(); p.get_by_role('button', name='Browse climbs').click()
    card = p.get_by_role('dialog', name='Climbs').locator('.climbs-list button', has_text='Stanford CS336')
    expect(card).to_contain_text('Start')
    card.click()
    ws = p.locator('.ws.open')
    expect(ws.locator('.step-menu .title b')).to_have_text('UTF-8 round trip', timeout=120000)
    expect(ws.locator('.tab.on')).to_have_attribute('aria-label', 'Code sandbox')
    assert not calls, f'model calls: {calls}'
    print('1. Stanford CS336 is on the Climbs page, not the home page; Start opens its first step from its own exercise, with no model call')

    ws.get_by_role('button', name='Back', exact=True).click()
    p.get_by_role('button', name='Goals', exact=True).click(); p.get_by_role('complementary', name='Objectives').get_by_role('button', name='Steps and progress').click()
    sheet = p.get_by_role('dialog', name='Steps and progress')
    grand = sheet.get_by_role('region', name='CS336')
    expect(grand).to_contain_text('0 of 6 climbs topped, 0/115 steps')
    steps = grand.locator('.grand-step')
    expect(steps).to_have_count(6)
    assert [steps.nth(i).get_attribute('aria-label').split(' — ')[0] for i in range(6)] == [f'CS336 {n}' for n in range(1, 7)]
    expect(steps.nth(0)).to_have_class('grand-step here')
    expect(grand.get_by_role('button', name='Next on CS336: CS336 1 — Transformer from Scratch')).to_be_visible()
    expect(sheet.get_by_role('region', name='Grand climb')).to_have_count(0)
    expect(sheet.locator('details.pg-climb')).to_have_count(6)
    p.screenshot(path=f'{OUT}/grand-cs336.png')
    p.keyboard.press('Escape')
    print('2. the six climbs stay separate climbs, shown together as the CS336 grand climb in course order')

    p.get_by_role('button', name='Goals', exact=True).click()
    side = p.get_by_role('complementary', name='Objectives')
    expect(side.locator('.side-grand')).to_contain_text('CS336')
    expect(side.locator('.side-grand small')).to_have_text('6 climbs · 0/115')
    expect(side.locator('.side-grand')).to_have_attribute('aria-expanded', 'true')
    expect(side.locator('.goal.in-grand')).to_have_count(6)
    expect(side.locator('.goal.in-grand').first.locator('span').first).to_have_text('Transformer from Scratch')
    expect(side.locator('.goal.in-grand .meter')).to_have_count(0)
    side.locator('.side-grand').click()
    expect(side.locator('.goal.in-grand')).to_have_count(0)
    side.locator('.side-grand').click()
    expect(side.locator('.goal.in-grand')).to_have_count(6)
    p.keyboard.press('Escape')
    print('3. the bar lists them on one CS336 shelf, open on the current climb, that folds away')

    p.reload()
    p.get_by_role('button', name='Goals', exact=True).click(); p.get_by_role('button', name='Browse climbs').click()
    expect(p.get_by_role('dialog', name='Climbs').locator('.climbs-list button', has_text='Stanford CS336')).to_contain_text('Continue')
    assert not calls, f'model calls: {calls}'
    print('4. once started, the featured card continues it instead of adding it twice')
    b.close()
check_errors(errors)
