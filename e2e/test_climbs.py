import json, time
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, OUT, check_errors
now = int(time.time()*1000)
title = f"Bake sourdough {now % 100000}"
def con(i, n, pre=None): return {"id": i, "name": n, "type": "recall", "summary": "s", "prereqs": pre or [], "pL": 0.1, "attempts": 0, "misses": 0, "review": None}
public = {"id": "t1", "title": title, "objective": title, "source": "", "concepts": [con("a", "Starter"), con("b", "Shaping", ["a"])], "log": [], "createdAt": now}
private = {**public, "id": "t2", "title": "From my notes", "objective": "From my notes", "source": "MY NOTES"}
DRILL = {"cards": [{"front": "Q?", "back": "a"}]}
errors = []
def page(b, seed=None, size={'width': 1280, 'height': 860}):
    p = b.new_context(viewport=size).new_page()
    p.route('**/api/llm', lambda r: r.fulfill(json={"text": json.dumps(DRILL)}))
    p.on('pageerror', lambda e: errors.append(str(e)))
    if seed: p.add_init_script(f"if (!sessionStorage.seeded) {{ localStorage.setItem('stepwise.v1', {json.dumps(json.dumps(seed))}); sessionStorage.seeded = 1 }}")
    return p
with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    me = page(b, {"tracks": [private], "deleted": []}); me.goto(BASE + '/goal/t2')
    me.get_by_role('button', name='Share').first.click()
    dlg = me.get_by_role('dialog')
    expect(dlg.get_by_role('checkbox')).to_be_disabled()
    print('1. a climb built from your own notes cannot be listed')

    me = page(b, {"tracks": [public], "deleted": []}); me.goto(BASE + '/goal/t1')
    me.get_by_role('button', name='Share').first.click()
    dlg = me.get_by_role('dialog'); dlg.get_by_role('checkbox').check()
    dlg.get_by_role('button', name='Publish').click()
    expect(dlg.get_by_label('Link to this climb')).to_have_value(__import__('re').compile('/c/'))
    print('2. published from the share dialog')

    them = page(b, size={'width': 390, 'height': 844}); them.goto(BASE + '/climbs')
    expect(them.get_by_role('heading', name='Climbs', exact=True)).to_be_visible()
    expect(them.locator('.climbs-list').first.locator('li')).to_have_count(3)
    them.get_by_label('Search climbs').fill('sourdough')
    row = them.locator('.climbs-list a', has_text=title)
    expect(row).to_contain_text('0 started, 0 finished')
    them.screenshot(path=f'{OUT}/climbs-phone.png', full_page=True)
    row.click()
    them.get_by_role('button', name='Start this climb').click()
    expect(them.locator('.ws.open')).to_have_count(1)
    them.goto(BASE + '/climbs')
    expect(them.locator('.climbs-list a', has_text=title)).to_contain_text('1 started, 0 finished')
    print('3. listed on /climbs, searchable, and starting it counts')

    them.locator('.climbs-list button', has_text='Gradient').click()
    expect(them).to_have_url(__import__('re').compile('/goal/'), timeout=20000)
    print('4. a featured climb starts in the app')
    b.close()
check_errors(errors)
