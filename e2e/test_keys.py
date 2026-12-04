from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, check_errors

# The top bar from the keyboard, and Home: one key each, never while typing.
errs = []
with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    p = b.new_page(viewport={'width': 1280, 'height': 820})
    p.on('pageerror', lambda e: errs.append(str(e)))
    p.add_init_script("try { if (!sessionStorage.getItem('seeded')) { localStorage.clear(); sessionStorage.setItem('seeded', '1') } } catch {}")
    p.goto(BASE + '/')
    p.locator('.climb-hero').get_by_role('button', name='Start the climb').click()
    expect(p.locator('.ws.open')).to_be_visible(timeout=20000)
    p.get_by_role('button', name='Back').first.click()
    expect(p.locator('.ws.open')).to_have_count(0)
    p.keyboard.press('Backslash'); expect(p.locator('.topbar-glass')).to_have_count(0)
    p.keyboard.press('Backslash'); expect(p.locator('.topbar-glass')).to_be_visible()
    p.keyboard.press('g'); expect(p.locator('aside.side.open')).to_have_count(1)
    p.keyboard.press('ArrowDown'); p.keyboard.press('Escape'); expect(p.locator('aside.side.open')).to_have_count(0)
    p.keyboard.press(','); expect(p).to_have_url(BASE + '/settings')
    p.keyboard.press(','); expect(p).not_to_have_url(BASE + '/settings')
    p.keyboard.press('p'); expect(p).to_have_url(BASE + '/progress')
    p.keyboard.press('p'); expect(p).not_to_have_url(BASE + '/progress')
    p.keyboard.press('/'); expect(p.get_by_role('listbox', name='Commands')).to_be_visible()
    p.get_by_label('Message').fill('hg'); expect(p.locator('.topbar-glass')).to_be_visible()  # typing doesn't trigger keys
    p.get_by_label('Message').fill(''); p.locator('h1').first.click()
    p.keyboard.press('Shift+?'); expect(p.get_by_role('heading', name='Keyboard shortcuts')).to_be_visible(); p.keyboard.press('Escape')
    print('1. \\ G , / ? all work from the keyboard, and not while typing')
    p.get_by_role('button', name='Home').click()
    expect(p).to_have_url(BASE + '/home')
    expect(p.get_by_role('heading', name='What do you want to learn next?')).to_be_visible()
    p.locator('.your-goals button').first.click()
    expect(p.locator('.now-card')).to_be_visible()
    p.keyboard.press('h'); expect(p).to_have_url(BASE + '/home')
    print('2. Home (and New goal) is one screen: your goals to continue, then the ready-made climbs')
    b.close()
check_errors(errs)
