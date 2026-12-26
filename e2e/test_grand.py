import json, time
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, OUT, check_errors
now = int(time.time()*1000)
def con(i, n, pL, pre=None): return {"id": i, "name": n, "type": "recall", "summary": "s", "prereqs": pre or [], "pL": pL, "attempts": 2, "misses": 0, "review": {"due": now + 86400000*5, "interval": 5, "ease": 2.5, "reps": 2} if pL > .95 else None}
def track(i, title, *cs): return {"id": i, "title": title, "objective": title, "source": "", "concepts": list(cs), "log": [], "createdAt": now - 86400000*3}
TRACKS = [
    track("chess", "Chess openings", con("c1", "Center control", 0.97), con("c2", "Italian game", 0.3, ["c1"]), con("c3", "Sicilian", 0.1, ["c2"])),
    track("spanish", "Order food in Spanish", con("s1", "Greetings", 0.97), con("s2", "Paying", 0.97, ["s1"])),
    track("python", "Python basics", con("p1", "Lists", 0.97), con("p2", "Dicts", 0.97, ["p1"]), con("p3", "Generators", 0.4, ["p2"])),
]
DRILL = {"cards": [{"front": "Q?", "back": "a"}]}
errors = []
with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    for size, name in [({'width': 1280, 'height': 860}, 'desktop'), ({'width': 390, 'height': 844}, 'phone')]:
        p = b.new_context(viewport=size).new_page()
        p.route('**/api/llm', lambda r: r.fulfill(json={"text": json.dumps(DRILL)}))
        p.on('pageerror', lambda e: errors.append(str(e)))
        p.add_init_script(f"if (!sessionStorage.seeded) {{ localStorage.setItem('stepwise.v1', {json.dumps(json.dumps({'tracks': TRACKS, 'deleted': []}))}); sessionStorage.seeded = 1 }}")
        p.goto(BASE + '/goal/chess')
        p.get_by_role('button', name='Goals', exact=True).click(); p.get_by_role('complementary', name='Objectives').get_by_role('button', name='Steps and progress').click()
        sheet = p.get_by_role('dialog', name='Steps and progress')
        grand = sheet.get_by_role('region', name='Grand climb')
        expect(grand).to_contain_text('1 of 3 climbs topped, 5/8 steps')
        steps = grand.locator('.grand-step')
        expect(steps).to_have_count(3)
        assert [steps.nth(i).get_attribute('aria-label') for i in range(3)] == ['Order food in Spanish: 2 of 2 steps', 'Python basics: 2 of 3 steps', 'Chess openings: 1 of 3 steps']
        expect(steps.nth(0)).to_have_class('grand-step topped')
        expect(steps.nth(1)).to_have_class('grand-step here')
        p.wait_for_timeout(400); p.screenshot(path=f'{OUT}/grand-{name}.png')
        python = sheet.locator('details.pg-climb[data-climb="python"]')
        expect(python).not_to_have_attribute('open', '')
        steps.nth(1).click()
        expect(python).to_have_attribute('open', '')
        expect(python.locator('.pg-step', has_text='Generators')).to_be_in_viewport()
        if name == 'desktop':
            print('1. with several climbs, the progress sheet opens on the grand climb: one step per climb, topped ones lowest, the flag on the closest to its top; a step opens that climb')
            grand.get_by_role('button', name='Next on the grand climb: Python basics').click()
            expect(sheet).to_have_count(0)
            ws = p.locator('.ws.open')
            expect(ws).to_have_count(1, timeout=60000)
            expect(ws.locator('.step-menu .title b')).to_have_text('Generators', timeout=60000)
            print('2. Next on the grand climb practices the next step of that climb')
        else:
            p.keyboard.press('Escape'); expect(sheet).to_have_count(0)
            print('3. on a phone the grand climb fits above the climbs')
    one = b.new_context().new_page()
    one.on('pageerror', lambda e: errors.append(str(e)))
    one.add_init_script(f"if (!sessionStorage.seeded) {{ localStorage.setItem('stepwise.v1', {json.dumps(json.dumps({'tracks': TRACKS[1:2], 'deleted': []}))}); sessionStorage.seeded = 1 }}")
    one.goto(BASE + '/goal/spanish')
    one.get_by_role('button', name='Goals', exact=True).click(); one.get_by_role('complementary', name='Objectives').get_by_role('button', name='Steps and progress').click()
    expect(one.get_by_role('dialog', name='Steps and progress').locator('details.pg-climb')).to_have_count(1)
    expect(one.locator('.grand')).to_have_count(0)
    print('4. with one climb there is no grand climb')
    b.close()
check_errors(errors)
