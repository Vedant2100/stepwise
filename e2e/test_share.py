import json, time
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, OUT, PYO, check_errors, open_goals, open_steps
now = int(time.time()*1000)
def con(i, n, pL, pre=None, review=None): return {"id": i, "name": n, "type": "recall", "summary": "s", "prereqs": pre or [], "pL": pL, "attempts": 2 if pL > .1 else 0, "misses": 0, "review": review}
cs = [con("a","Greetings",0.97, review={"due": now-1000, "interval": 1, "ease": 2.5, "reps": 1}), con("b","Ordering",0.9,["a"]), con("c","Paying",0.1,["b"]), con("d","Numbers",0.1)]
data = {"tracks": [{"id": "t1", "title": "Order food in Spanish", "objective": "Order food in Spanish", "source": "MY PRIVATE NOTES", "concepts": cs, "log": [], "createdAt": now-86400000*3}], "deleted": []}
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
    me = page(b, data); me.goto(BASE + '/goal/t1')
    expect(me.locator('.now-label')).to_have_text('Review')
    expect(me.locator('.now-card').get_by_role('button', name='Start')).to_be_visible()
    me.wait_for_timeout(1000); me.screenshot(path=f'{OUT}/m1-welcome.png')
    print('1. a due review is the next step on the focus screen')

    open_steps(me); me.locator('.pg-step', has_text='Ordering').click(); 
    expect(me.locator('.ws.open')).to_have_count(1)
    me.get_by_label('Your answer').fill('a'); me.get_by_label('Your answer').press('Enter')
    me.get_by_role('button', name='Record it').click()
    expect(me.locator('.badge.mastered')).to_have_text('Mastered Ordering')
    expect(me.locator('.badge.unlocked')).to_have_text('Unlocked Paying')
    expect(me.locator('.gain')).to_be_visible()
    me.wait_for_timeout(1200); me.screenshot(path=f'{OUT}/m2-badges.png')
    expect(me.get_by_text('Steps today')).to_have_count(0)
    print('2. progress bar + Mastered and Unlocked badges; no steps-today line')

    me.get_by_role('button', name='Share').click()
    dlg = me.get_by_role('dialog', name='Share this climb')
    # The shared side sheet, not a centered pop-up: it sits against the right edge, with no count line and no Cancel.
    card = dlg.locator('.settings-card').bounding_box()
    assert card['x'] > me.viewport_size['width'] / 2 and card['x'] + card['width'] >= me.viewport_size['width'] - 24, card
    expect(dlg.get_by_text('mastered')).to_have_count(0)
    expect(dlg.get_by_role('button', name='Cancel')).to_have_count(0)
    dlg.get_by_role('button', name='Create link').click()
    url = dlg.get_by_label('Link to this climb').input_value()
    me.screenshot(path=f'{OUT}/m3-share.png')
    assert '/c/' in url, url; print('3. link created:', url)

    them = page(b, size={'width': 390, 'height': 844}); them.goto(url)
    expect(them.get_by_role('heading', name='Order food in Spanish')).to_be_visible()
    expect(them.get_by_text('MY PRIVATE NOTES')).to_have_count(0)
    them.wait_for_timeout(1000); them.screenshot(path=f'{OUT}/m4-shared.png', full_page=True)
    them.get_by_role('button', name='Start this climb').click()
    expect(them.locator('.ws.open')).to_have_count(1)
    them.get_by_role('button', name='Back', exact=True).click()
    open_goals(them)
    expect(them.locator('.goal')).to_have_text('Order food in Spanish0/4')
    print('4. visitor opened the link, started a fresh copy at the bottom (notes not included)')
    them.reload(); expect(them.locator('.goal')).to_have_count(1)
    bad = page(b); bad.goto(BASE + '/c/AAAAAAAAAA'); expect(bad.get_by_role('heading', name='Climb not found')).to_be_visible()
    print('5. reload does not duplicate; unknown link shows not found')
    other = {"tracks": [{**data["tracks"][0], "id": "t9", "title": "Tie sailing knots", "objective": "Tie sailing knots"}], "deleted": []}
    seasoned = page(b, other); seasoned.goto(url)
    seasoned.get_by_role('button', name='Start this climb').click()
    expect(seasoned.locator('.ws.open')).to_have_count(1)
    expect(seasoned.get_by_role('dialog', name='Your world')).to_have_count(0)
    assert '/earth' not in seasoned.url, seasoned.url
    print('6. on a computer with goals already, a started link opens the climb, not your world')
    b.close()
check_errors(errors)
