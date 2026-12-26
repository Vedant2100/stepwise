import json, time
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, OUT, check_errors
now = int(time.time()*1000)
def con(i, n, pL, pre=None): return {"id": i, "name": n, "type": "recall", "summary": "s", "prereqs": pre or [], "pL": pL, "attempts": 2, "misses": 0, "review": {"due": now + 86400000*5, "interval": 5, "ease": 2.5, "reps": 2} if pL > .95 else None}
data = {"tracks": [{"id": "t1", "title": "Order food in Spanish", "objective": "Order food in Spanish", "source": "", "concepts": [con("a", "Greetings", 0.97), con("b", "Ordering", 0.97, ["a"]), con("c", "Paying", 0.9, ["b"])], "log": [], "createdAt": now - 86400000*4}], "deleted": []}
DRILL = {"cards": [{"front": "Q?", "back": "a"}]}
errors = []
with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    for size, name in [({'width': 1280, 'height': 860}, 'desktop'), ({'width': 390, 'height': 844}, 'phone')]:
        p = b.new_context(viewport=size).new_page()
        p.route('**/api/llm', lambda r: r.fulfill(json={"text": json.dumps(DRILL)}))
        p.on('pageerror', lambda e: errors.append(str(e)))
        p.add_init_script(f"if (!sessionStorage.seeded) {{ localStorage.setItem('stepwise.v1', {json.dumps(json.dumps(data))}); sessionStorage.seeded = 1 }}")
        p.goto(BASE + '/goal/t1')
        p.get_by_role('button', name='Goals', exact=True).click(); p.get_by_role('complementary', name='Objectives').get_by_role('button', name='Steps and progress').click(); p.locator('.pg-step', has_text='Paying').click()
        expect(p.locator('.ws.open')).to_have_count(1)
        p.get_by_label('Your answer').fill('a'); p.get_by_label('Your answer').press('Enter')
        p.get_by_role('button', name='Record it').click()
        dlg = p.get_by_role('dialog', name='Top of Order food in Spanish')
        expect(dlg).to_be_visible()
        expect(dlg).to_contain_text('3 steps mastered in 4 days, 1 try')
        p.wait_for_timeout(1800); p.screenshot(path=f'{OUT}/summit-{name}.png')
        if name == 'desktop':
            dlg.get_by_role('button', name='Find your next climb').click()
            expect(p.get_by_role('dialog', name='Climbs')).to_be_visible()
            p.reload(); expect(p.get_by_role('dialog', name='Top of Order food in Spanish')).to_have_count(0)
            print('1. mastering the last step shows the summit once; Find your next climb opens Climbs')
        else:
            p.keyboard.press('Escape'); expect(dlg).to_have_count(0)
            print('2. on a phone it fits and Escape closes it')
    b.close()
check_errors(errors)
