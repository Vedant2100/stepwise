import json, time
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, OUT, check_errors

now = int(time.time() * 1000)
def con(i): return {"id": f"c{i}", "name": f"Step number {i}", "type": "concept", "summary": "s", "prereqs": [], "pL": 0.1, "attempts": 0, "misses": 0, "review": None}
DATA = {"tracks": [{"id": "t1", "title": "Long climb", "objective": "Long climb", "source": "", "concepts": [con(i) for i in range(1, 31)], "log": [], "createdAt": now}], "deleted": []}
EXPLAIN = {"question": "Explain it.", "rubric": ["a point"], "reference": "Because..."}

errors = []
with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    p = b.new_page(viewport={'width': 1280, 'height': 720})
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.add_init_script(f"if (!sessionStorage.getItem('seeded')) {{ localStorage.setItem('stepwise.v1', {json.dumps(json.dumps(DATA))}); localStorage.setItem('stepwise.code', 'x'); sessionStorage.setItem('seeded', '1') }}")
    p.route('**/api/llm', lambda r: r.fulfill(json={"text": json.dumps(EXPLAIN)}))
    p.goto(BASE + '/goal/t1')
    p.get_by_role('button', name='Start', exact=True).click()
    ws = p.locator('.ws.open')
    expect(ws.locator('.step-menu .title b')).to_have_text('Step number 1')
    ws.get_by_label('Jump to another step').click()
    items = ws.locator('.step-menu .step-list button')
    expect(items.first).to_be_focused()
    for _ in range(24): p.keyboard.press('ArrowDown')
    expect(items.nth(24)).to_be_focused()
    assert ws.locator('.step-list').evaluate('l => l.scrollTop') > 0
    p.keyboard.press('ArrowUp'); expect(items.nth(23)).to_be_focused()
    p.keyboard.press('End'); expect(items.last).to_be_focused()
    p.keyboard.press('Home'); expect(items.first).to_be_focused()
    p.keyboard.press('End'); p.keyboard.press('Enter')
    expect(ws.locator('.step-menu .title b')).to_have_text('Step number 30', timeout=20000)
    ws.get_by_label('Jump to another step').click(); expect(items.last).to_be_focused()
    p.keyboard.press('Escape')
    expect(ws.locator('.step-menu')).not_to_have_attribute('open', '')
    expect(p.locator('.ws.open')).to_have_count(1)
    print('step menu: opens on the current step; arrows, Home and End move and scroll; Enter jumps; Esc closes the menu only')
    b.close()
check_errors(errors)
