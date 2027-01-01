import json
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, OUT, PYO, check_errors, open_goals, message, fake_voice

STEPS = [
    ('Feel the learning rate', 'Simulation'),
    ('Derive the gradient of mean squared error', 'Work it out'),
    ('The update rule, by heart', 'Retrieval drill'),
    ('Code one gradient step', 'Code sandbox'),
    ('Trace descent on a parabola', 'Algorithm tracer'),
    ('Find the bug in a training loop', 'Read & debug'),
    ('Put a training step in order', 'Sort & sequence'),
    ('Debug a diverging run, out loud', 'Interview room'),
]

calls = []
def cdn(route):
    f = PYO / route.request.url.split('/full/')[1].split('?')[0]
    if not f.exists(): return route.fulfill(status=404, body='')
    ct = {'.wasm': 'application/wasm', '.json': 'application/json', '.zip': 'application/zip'}.get(f.suffix, 'text/javascript')
    route.fulfill(body=f.read_bytes(), headers={'content-type': ct, 'access-control-allow-origin': '*'})
errors = []
with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    p = b.new_page(viewport={'width': 1280, 'height': 820})
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.add_init_script("try { if (!sessionStorage.getItem('seeded')) { localStorage.clear(); localStorage.setItem('stepwise.code', 'x'); sessionStorage.setItem('seeded', '1') } } catch {}")
    p.route('**/api/llm', lambda r: (calls.append(r.request.post_data), r.fulfill(status=500, json={"error": "no model calls expected"})))
    fake_voice(p)
    p.route('https://cdn.jsdelivr.net/pyodide/**', cdn)
    p.goto(BASE + '/')

    # Watch opens the tour in the shared side sheet: on the next frame the sheet is already there, opaque and over the dim,
    # so the page never shows through it while it slides in.
    p.locator('.climb-hero').get_by_role('button', name='Watch 1 min').click()
    first = p.evaluate('''new Promise((ok) => requestAnimationFrame(() => {
      const sheet = document.querySelector('.auth.watch-sheet'), card = sheet && sheet.querySelector('.auth-card')
      if (!card) return ok(null)
      let opacity = 1
      for (let n = card; n; n = n.parentElement) opacity *= Number(getComputedStyle(n).opacity)
      const r = card.getBoundingClientRect()
      ok({ opacity, dim: getComputedStyle(sheet, '::before').backgroundColor, left: r.left, top: r.top, width: r.width, height: r.height })
    }))''')
    assert first, 'the video sheet is not on screen the frame after Watch'
    assert first['opacity'] == 1, f"the sheet fades in, so the page shows through it: {first}"
    assert first['dim'] not in ('rgba(0, 0, 0, 0)', 'transparent'), f"no dim behind the sheet: {first}"
    p.wait_for_timeout(400)
    box = p.locator('.watch-card').bounding_box()
    vw = p.viewport_size['width']
    assert box['x'] < 100 and box['width'] <= 500 and box['height'] > 700, f'not the side sheet, which sits on the left at full height: {box}'
    assert box['x'] + box['width'] / 2 < vw / 3, f'centred pop-up: {box}'
    v = p.get_by_role('dialog', name='Stepwise in a minute').locator('video')
    vb = v.bounding_box()
    assert abs(vb['width'] / vb['height'] - 1.6) < 0.02, f"the video is letterboxed: {vb}"
    expect(v).to_have_attribute('src', '/demo.mp4')  # light page; a dark page plays /demo-dark.mp4
    p.wait_for_function("document.querySelector('.demo-video').readyState >= 1", timeout=20000)
    assert p.evaluate("document.querySelector('.demo-video').duration") > 60
    p.get_by_role('button', name='Close video').click()
    expect(p.locator('.demo-video')).to_have_count(0)
    p.locator('.climb-hero').get_by_role('button', name='Watch 1 min').click()
    p.keyboard.press('Escape')
    expect(p.locator('.demo-video')).to_have_count(0)
    print('0. the demo video plays from the start screen in the side sheet; Close and Escape shut it')
    p.locator('.climb-hero').get_by_role('button', name='Start the climb').click()
    ws = p.locator('.ws.open')
    expect(ws.locator('.tab.on')).to_have_attribute('aria-label', 'Simulation', timeout=20000)
    expect(ws.locator('.step-menu .title small')).to_have_count(0)
    p.screenshot(path=f'{OUT}/demo-sim.png')
    print('1. the demo opens straight into its first workspace')

    for name, env in STEPS[1:]:
        ws.get_by_label('Jump to another step').click()
        ws.locator('.step-menu .step-list button', has_text=name).click()
        try:
            expect(ws.locator('.step-menu .title b')).to_have_text(name, timeout=60000)
        except AssertionError:
            p.screenshot(path=f'{OUT}/demo-fail.png'); print(p.locator('body').inner_text()[-1500:]); raise
        expect(ws.locator('.tab.on')).to_have_attribute('aria-label', env)
        if env == 'Code sandbox':
            editor = ws.locator('.cm-content').first
            expect(editor).to_be_visible(timeout=15000)
            p.wait_for_function('''() => {
              const tokens = document.querySelectorAll('.ws.open .cm-content span')
              return new Set([...tokens].map(el => getComputedStyle(el).color)).size > 1
            }''', timeout=10000)
        p.screenshot(path=f'{OUT}/demo-{env.split()[0].lower()}.png')
    print('2. every step opens in its own workspace')
    expect(ws.locator('.tab.on')).to_have_attribute('aria-label', 'Interview room')
    assert not calls, f'{len(calls)} model calls'
    print('3. no model calls')

    ws.get_by_role('button', name='Back', exact=True).click()
    p.once('dialog', lambda d: d.accept())
    # A climb's steps and progress are on its own page, opened from Goals; there is no separate row, and no Steps today.
    open_goals(p)
    side = p.get_by_role('complementary', name='Objectives')
    expect(side.get_by_role('button', name='Steps and progress')).to_have_count(0)
    expect(side.get_by_text('Steps today')).to_have_count(0)
    side.locator('.goal', has_text='Gradient descent').click()
    expect(p.locator('.ws-ahead li').first).to_be_visible()
    expect(p.locator('.land-manage').get_by_role('button')).to_have_text(['Reset progress', 'Delete climb'])
    expect(p.locator('.ws-ahead li')).to_have_count(8)
    current = p.locator('.ws-ahead li.current')
    expect(current).to_have_css('box-shadow', 'none')
    expect(current).to_have_css('border-inline-start-width', '0px')
    p.wait_for_timeout(600); p.screenshot(path=f'{OUT}/climb-page.png')
    p.locator('.land-manage').get_by_role('button', name='Reset progress').click()  # its confirm is accepted by the handler set above
    expect(p.locator('.ws-ahead li.mastered')).to_have_count(0)
    expect(p.locator('.now-line')).to_have_attribute('aria-label', 'Progress up the climb: 0 of 8 mastered')
    # The all-climbs sheet is gone: neither its shortcut nor its address opens it.
    p.evaluate('document.activeElement && document.activeElement.blur()'); p.keyboard.press('p')
    p.wait_for_timeout(300)
    expect(p.get_by_role('dialog', name='Steps and progress')).to_have_count(0)
    print('4. a climb page lists its steps and resets its progress; P opens nothing')

    p.get_by_role('button', name='New goal', exact=True).click()
    expect(p.get_by_role('heading', name='What do you want to learn next?')).to_be_visible()
    message(p).press('Escape')
    expect(p.get_by_role('heading', name='What do you want to learn next?')).to_have_count(0)
    p.get_by_role('button', name='New goal', exact=True).click()
    message(p).press('Escape')
    expect(p.get_by_role('heading', name='What do you want to learn next?')).to_have_count(0)
    print('5. Cancel and Escape close the new-goal screen')
    b.close()
check_errors(errors)
