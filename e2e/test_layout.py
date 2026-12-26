from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, check_errors, open_goals

with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    errs = []
    for look in ('solid',):
        for w, h in ((390, 844), (1280, 800)):
            p = b.new_page(viewport={'width': w, 'height': h})
            p.on('pageerror', lambda e: errs.append(str(e)))
            p.route('https://fonts.googleapis.com/**', lambda r: r.fulfill(body='', headers={'content-type': 'text/css'}))
            p.add_init_script("localStorage.setItem('stepwise.look', 'glass')")
            p.goto(BASE + '/')
            expect(p.get_by_role('heading', name='What do you want to learn?')).to_be_visible()
            assert p.evaluate("document.documentElement.dataset.look") is None, 'the retired glass look must not apply'
            side = p.locator('aside.side')
            if w > 760:
                expect(p.locator('.topbar-glass')).to_have_count(0)
                expect(side).to_be_visible()
                sb = side.bounding_box()
                assert sb['x'] == 0 and sb['height'] >= h - 1 and sb['width'] < 300, (w, sb)
                mb = p.locator('.main').bounding_box()
                assert mb['x'] >= sb['width'] - 1, ('content sits beside the sidebar', mb, sb)
            else:
                bar = p.locator('.topbar-glass')
                expect(bar).to_be_visible()
                assert bar.evaluate('e => getComputedStyle(e).position') == 'fixed'
                bb = bar.bounding_box()
                assert bb['x'] >= 0 and bb['x'] + bb['width'] <= w, (look, w, bb)
                expect(side).to_be_hidden()
                open_goals(p)
                expect(side).to_be_visible()
                sb = side.bounding_box()
                assert sb['x'] >= 0 and sb['x'] + sb['width'] <= w, (look, w, sb)
                p.keyboard.press('Escape')
                expect(side).to_be_hidden()
            sh = p.evaluate('document.scrollingElement.scrollHeight')
            assert sh <= h + 1, (look, w, 'page scrolls', sh, p.evaluate("[...document.querySelectorAll('.hero, .home, .composer, .features, .main')].map(e => e.className + ':' + Math.round(e.getBoundingClientRect().top) + '+' + Math.round(e.getBoundingClientRect().height))"))
            p.close()
    print('computers get a left sidebar beside the content; phones keep the tab bar and the goals sheet'); b.close()
check_errors(errs)
