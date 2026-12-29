# TEMP: pictures of the goal page and a flashcard step at computer and phone sizes, for review.
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, OUT

with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    for label, vp in (('pc', {'width': 1280, 'height': 820}), ('phone', {'width': 390, 'height': 844})):
        p = b.new_page(viewport=vp)
        p.route('**/api/llm', lambda r: r.fulfill(status=500, json={'error': 'no model calls'}))
        p.goto(BASE + '/'); p.locator('.climb-hero').get_by_role('button', name='Start the climb').click()
        ws = p.locator('.ws.open'); expect(ws.locator('.tab.on')).to_have_attribute('aria-label', 'Simulation', timeout=20000)
        ws.get_by_label('Jump to another step').click(); ws.locator('.step-menu .step-list button', has_text='The update rule, by heart').click()
        expect(ws.locator('.step-menu .title b')).to_have_text('The update rule, by heart', timeout=30000)
        p.wait_for_timeout(600); p.screenshot(path=f'{OUT}/step-{label}-drill.png')
        ws.get_by_role('button', name='Show answer').click(); p.wait_for_timeout(400); p.screenshot(path=f'{OUT}/step-{label}-answer.png')
        ws.get_by_role('button', name='Back', exact=True).click(); p.wait_for_timeout(600); p.screenshot(path=f'{OUT}/step-{label}-goal.png', full_page=True)
        p.close()
    b.close()
