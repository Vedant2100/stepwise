from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH

# Every screen has its own URL: links open it, Back returns, and a refresh lands in the same place.
errors = []
with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    p = b.new_page(viewport={'width': 1280, 'height': 820})
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.add_init_script("try { if (!sessionStorage.getItem('seeded')) { localStorage.clear(); sessionStorage.setItem('seeded', '1') } } catch {}")
    p.goto(BASE + '/')
    p.locator('.climb-hero').get_by_role('button', name='Start the climb').click()
    expect(p.locator('.ws.open')).to_be_visible(timeout=20000)
    step = p.evaluate('location.pathname')
    assert step.startswith('/goal/') and step.endswith('/step/gd-lr'), step
    goal = step.rsplit('/step/', 1)[0]
    print('1. a step has its own URL:', step)
    p.go_back()
    expect(p.locator('.ws.open')).to_have_count(0)
    assert p.evaluate('location.pathname') == goal
    print('2. Back closes the step and returns to the goal')
    p.get_by_role('button', name='Settings').first.click()
    expect(p).to_have_url(BASE + '/settings')
    p.go_back()
    expect(p.locator('.settings')).to_have_count(0)
    print('3. settings has a URL; Back closes it')
    p.goto(BASE + step)
    expect(p.locator('.ws.open')).to_be_visible(timeout=20000)
    assert p.evaluate('location.pathname') == step
    p.goto(BASE + goal + '/reps')
    expect(p.locator('.reps')).to_be_visible()
    p.wait_for_timeout(500)
    assert p.evaluate('location.pathname') == goal + '/reps'
    print('4. opening a step or quick reps URL directly lands there')
    p.goto(BASE + '/goal/not-a-goal')
    p.wait_for_timeout(800)
    expect(p.get_by_role('heading', level=1)).to_be_visible()
    print('5. a link to something that is not there falls back to the home screen')
    b.close()
print('page errors:', errors or 'none')
assert not errors
