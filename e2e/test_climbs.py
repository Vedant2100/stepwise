import json, time
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, OUT, check_errors, open_goals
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
    dlg = me.get_by_role('dialog', name='Share this climb')
    expect(dlg.get_by_role('switch')).to_have_count(0)
    expect(dlg.get_by_role('button', name='Create link')).to_be_visible()
    print('1. a climb built from your own notes cannot be listed: the sheet offers a link only')

    me = page(b, {"tracks": [public], "deleted": []}); me.goto(BASE + '/goal/t1')
    me.get_by_role('button', name='Share').first.click()
    dlg = me.get_by_role('dialog', name='Share this climb'); dlg.get_by_role('switch', name='List it on the Climbs page').check()
    dlg.get_by_role('button', name='Publish').click()
    expect(dlg.get_by_label('Link to this climb')).to_have_value(__import__('re').compile('/c/'))
    print('2. published from the share dialog')

    them = page(b, size={'width': 390, 'height': 844}); them.goto(BASE + '/')
    open_goals(them); them.get_by_role('button', name='Browse climbs').click()
    expect(them).to_have_url(BASE + '/climbs')
    sheet = them.get_by_role('dialog', name='Climbs')
    expect(sheet.locator('.climbs-list').first.locator('li')).to_have_count(7)
    sheet.get_by_label('Search climbs').fill('sourdough')
    row = sheet.locator('.climbs-list button', has_text=title)
    expect(row).to_contain_text('0 started, 0 finished')
    them.wait_for_timeout(700); them.screenshot(path=f'{OUT}/climbs-phone.png')
    row.click()
    expect(them.locator('.ws.open')).to_have_count(1)
    assert them.url.startswith(BASE + '/goal/'), them.url
    print('3. Climbs opens over the app at /climbs; picking a learner climb starts it in the same window')

    them.get_by_role('button', name='Back', exact=True).click()
    them.keyboard.press('c')
    sheet = them.get_by_role('dialog', name='Climbs')
    sheet.get_by_label('Search climbs').fill('sourdough')
    expect(sheet.locator('.climbs-list button', has_text=title)).to_contain_text('1 started, 0 finished')
    expect(sheet.locator('.climbs-list button', has_text=title)).to_contain_text('Continue')
    them.evaluate('document.activeElement.blur()')
    them.keyboard.press('c'); expect(them.get_by_role('dialog', name='Climbs')).to_have_count(0)
    them.keyboard.press('c')
    them.get_by_role('dialog', name='Climbs').locator('.climbs-list button', has_text='Gradient').click()
    expect(them).to_have_url(__import__('re').compile('/goal/'), timeout=20000)
    print('4. starting counts, C toggles the sheet, and a featured climb starts in place')
    b.close()
check_errors(errors)
