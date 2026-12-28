import re
import json, time
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, OUT, check_errors, open_goals, message

now = int(time.time() * 1000)
def con(i, n, t): return {"id": i, "name": n, "type": t, "summary": "s", "prereqs": [], "pL": 0.1, "attempts": 0, "misses": 0, "review": None}
DATA = {"tracks": [{"id": "t1", "title": "Attention", "objective": "Attention", "source": "", "concepts": [con("w", "Weighted sums", "concept"), con("s", "Scaling factor", "recall")], "log": [], "createdAt": now}], "deleted": []}
EXPLAIN = {"question": "Why is attention a weighted sum?", "rubric": ["values are mixed"], "reference": "Because..."}
DRILL = {"cards": [{"front": "Scaling factor?", "back": "1/sqrt(d_k)"}]}
def llm(route):
    p = json.loads(route.request.post_data)["prompt"]
    route.fulfill(json={"text": json.dumps(DRILL if 'retrieval drill' in p else EXPLAIN)})

errors = []
with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    p = b.new_page(viewport={'width': 1280, 'height': 820})
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.add_init_script(f"if (!sessionStorage.getItem('seeded')) {{ localStorage.setItem('stepwise.v1', {json.dumps(json.dumps(DATA))}); localStorage.setItem('stepwise.code', 'x'); sessionStorage.setItem('seeded', '1') }}")
    p.route('**/api/llm', llm)
    p.add_init_script("const f = window.fetch; window.fetch = (u, o) => String(u).includes('/api/llm') ? new Promise((r) => setTimeout(r, 1500)).then(() => f(u, o)) : f(u, o)")
    p.goto(BASE + '/goal/t1')
    open_goals(p); p.get_by_role('complementary', name='Objectives').get_by_role('button', name='Steps and progress').click()
    expect(p.get_by_role('dialog').locator('.pg-env svg')).to_have_count(2)
    p.get_by_role('button', name='Close steps and progress').click()
    print('1. every step in the climb shows its workspace icon')

    p.get_by_role('button', name='Start', exact=True).click()
    ws = p.locator('.ws.open')
    expect(ws.locator('.tab.on')).to_have_attribute('aria-label', 'Explain it back')
    ws.get_by_label('Ways to practice', exact=True).click(); ws.get_by_role('button', name='Retrieval drill').click()
    expect(ws.locator('.ws-loading')).to_contain_text('Building retrieval drill for “Weighted sums”')
    expect(p.locator('.ws.open')).to_have_count(1)
    p.screenshot(path=f'{OUT}/rail-loading.png')
    spinners = ws.locator('.tab.loading').evaluate("t => ['::before', '::after'].filter((k) => getComputedStyle(t, k).animationName === 'spin').length")
    assert spinners == 1, f'{spinners} spinners on the loading rail button'
    expect(ws.locator('.tab.on')).to_have_attribute('aria-label', 'Retrieval drill')
    expect(p.locator('.ws.open')).to_have_count(1)
    print('2. switching workspace loads in place, no trip back to the main screen')

    ws.get_by_label('Jump to another step').click()
    ws.locator('.step-menu .step-list button', has_text='Scaling factor').click()
    expect(ws.locator('.ws-loading')).to_contain_text('“Scaling factor”')
    expect(ws.locator('.step-menu .title b')).to_have_text('Scaling factor')
    expect(ws.locator('.step-menu .title small')).to_have_count(0)
    p.screenshot(path=f'{OUT}/rail.png')
    print('3. the step menu jumps to another step in place')

    ws.get_by_role('button', name='Back', exact=True).click()
    theme = p.evaluate("document.documentElement.dataset.theme || ''")
    p.keyboard.press('d')
    expect(p.locator('html')).not_to_have_attribute('data-theme', theme)
    print('4. theme toggles from the keyboard')
    p.get_by_role('button', name='New goal', exact=True).click()
    expect(p.get_by_role('heading', name='What do you want to learn next?')).to_be_visible()
    expect(p.locator('.climb-hero')).not_to_have_count(0)
    expect(p.locator('.side').get_by_text('Ready-made climbs')).to_have_count(0)
    message(p).press('Escape')
    expect(p.locator('.now-card')).to_be_visible()
    print('5. ready-made climbs show under New goal, not in the sidebar')
    b.close()
check_errors(errors)
