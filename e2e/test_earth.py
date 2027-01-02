import json, re
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, OUT, FAKE_EMBED, check_errors, route_reply
from _earth import data

def llm(route):
    p = json.loads(route.request.post_data)['prompt']
    if route_reply(p): return route.fulfill(json={'text': json.dumps(route_reply(p))})
    if 'Grade strictly' in p: out = {'score': 85, 'verdict': 'Mostly there.', 'points': [{'met': True, 'note': 'good'}, {'met': False, 'note': 'missed the diagonal'}]}
    else: out = {'question': 'Why mask future tokens?', 'rubric': ['no peeking ahead', 'matches generation'], 'reference': 'So training matches generation.'}
    route.fulfill(json={'text': json.dumps(out)})

errors = []
with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    for dark in (False, True):
        p = b.new_page(viewport={'width': 1280, 'height': 820}, color_scheme='dark' if dark else 'light')
        p.on('pageerror', lambda e: errors.append(str(e)))
        p.route('**/api/llm', llm)
        p.add_init_script(FAKE_EMBED)
        p.add_init_script(f"if (!sessionStorage.seeded) {{ localStorage.setItem('stepwise.v1', {json.dumps(json.dumps(data))}); sessionStorage.seeded = 1 }}")
        p.goto(BASE + '/')
        expect(p).to_have_url(BASE + '/new')
        expect(p.get_by_role('dialog', name='Your world')).to_have_count(0)
        p.get_by_role('button', name='Your world').click()
        w = p.get_by_role('dialog', name='Your world')
        expect(w.locator('canvas')).to_have_count(1, timeout=20000)
        expect(w.locator('.earth-meta, .earth-hint, kbd')).to_have_count(0)
        expect(p).to_have_url(BASE + '/earth')
        p.wait_for_timeout(800)
        p.screenshot(path=f'{OUT}/earth-home{"-dark" if dark else ""}.png')
        if dark: p.close(); continue
        print('1. with goals saved, the app opens on New goal; the World icon opens the map: plain counts, the island under you as the title')
        expect(w.locator('.earth-head')).not_to_have_class(re.compile('earth-card'))
        expect(w.get_by_role('list', name='Next stops')).to_have_count(0)
        bubble = w.locator('.earth-label.region.isle-bubble').first
        expect(bubble.locator('.isle-name')).not_to_be_empty()
        expect(bubble.locator('.isle-dots, .lv')).to_have_count(0)
        assert bubble.evaluate("b => getComputedStyle(b).backgroundColor === 'rgba(0, 0, 0, 0)' && getComputedStyle(b).boxShadow === 'none'"), 'island names are plain words, not bubbles'
        boxes = w.evaluate('''w => { const r = (n) => n.getBoundingClientRect(); const shown = [...w.querySelectorAll('.earth-label')].filter((n) => n.style.visibility === 'visible').map(r)
          const solid = [...w.querySelectorAll('.earth-head, .earth-dock')].map(r)
          const hit = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
          return { n: shown.length, overlap: shown.some((a, i) => shown.some((b, j) => j > i && hit(a, b))), under: shown.some((a) => solid.some((b) => hit(a, b))), off: shown.some((a) => a.left < 0 || a.top < 0 || a.right > innerWidth || a.bottom > innerHeight) } }''')
        assert boxes['n'] >= 1 and not boxes['overlap'] and not boxes['under'] and not boxes['off'], boxes
        w.get_by_role('button', name='Key', exact=True).click()
        expect(w.get_by_role('list', name='Key').get_by_role('listitem')).to_have_text(['Fog', 'Outline', 'Gist', 'Detail', 'Summit'])
        p.screenshot(path=f'{OUT}/earth-key.png')
        w.get_by_role('button', name='Hide the key').click()
        expect(w.get_by_role('list', name='Key')).to_have_count(0)
        p.mouse.move(640, 400)
        for _ in range(6): p.mouse.wheel(0, 900); p.wait_for_timeout(120)
        p.wait_for_timeout(1200)
        p.screenshot(path=f'{OUT}/earth-bubbles.png')
        for _ in range(6): p.mouse.wheel(0, -900); p.wait_for_timeout(120)
        p.wait_for_timeout(800)
        print('1a. island names are plain words: no bubble, dots or counts, none under the title or message bar, none overlapping')

        tilt = w.get_by_role('button', name='Tilt to 3D view')
        tilt.click()
        expect(w.get_by_role('button', name='Top-down 2D view')).to_have_attribute('aria-pressed', 'true', timeout=5000)
        compass = w.locator('.earth-compass')
        cb = compass.bounding_box()
        p.mouse.move(cb['x'] + cb['width'] / 2, cb['y'] + cb['height'] / 2)
        p.mouse.down()
        p.mouse.move(cb['x'] + cb['width'] / 2 + 50, cb['y'] + cb['height'] / 2, steps=6)
        p.mouse.up()
        p.wait_for_timeout(200)
        assert w.locator('.earth-compass-needle').evaluate('n => n.style.transform') not in ('', 'rotate(0deg)', 'rotate(0.0deg)'), 'dragging compass rotates the map'
        compass.click()
        expect(w.get_by_role('button', name='Tilt to 3D view')).to_have_attribute('aria-pressed', 'false', timeout=5000)
        print('1a2. 3D/2D tilt toggles perspective; dragging the compass orbits and clicking resets north')

        w.get_by_role('button', name='See it mastered').click()
        expect(w.get_by_role('button', name='Next stop')).to_have_count(0)
        expect(w.locator('.earth-sheet')).to_have_count(0)
        p.wait_for_timeout(900); p.screenshot(path=f'{OUT}/earth-mastered.png')
        w.get_by_role('button', name='Back to now').click()
        expect(w.locator('.earth-sheet')).to_have_count(0)
        print('1b. See it mastered shows the same world with every idea at the summit, and Back to now restores it')

        w.get_by_role('button', name='Next stop').click()
        card = w.locator('.earth-sheet')
        expect(card.locator('h2')).to_have_text('Softmax weights')
        expect(card.get_by_role('button', name='Review it')).to_be_visible()
        p.wait_for_timeout(900); p.screenshot(path=f'{OUT}/earth-idea.png')
        print('2. Next stop flies to the most urgent idea: the fading one')

        expect(w.locator('.earth-head')).to_be_visible()
        expect(w.get_by_role('list', name='Next stops')).to_have_count(0)
        card_box = card.bounding_box()
        assert card_box['height'] < p.viewport_size['height'] * 0.5, card_box
        visible = w.locator('.earth-label.idea').evaluate_all("els => els.filter(e => e.style.visibility === 'visible').length")
        assert visible <= 10, visible
        print('2b. with an idea open, a compact floating glass popover opens while map controls stay live, and at most 10 idea labels show')
        card.get_by_role('button', name='Close', exact=True).click()
        w.locator('.earth-label.idea', has_text='Write vs forget').dispatch_event('click')
        card.get_by_role('button', name='Learn it here').click()
        learn = w.get_by_role('region', name='Learn Write vs forget')
        expect(learn.locator('.now-label')).to_have_text('Predict')
        learn.get_by_role('button', name='A learned policy').click()
        learn.get_by_role('button', name='Read the answer').click()
        expect(learn.locator('blockquote')).to_have_text('The model learns what to write and what to forget.')
        p.wait_for_timeout(600); p.screenshot(path=f'{OUT}/earth-learn.png')
        learn.get_by_role('button', name='Check I’ve got it').click()
        learn.get_by_role('button', name='Forgetting').click()
        expect(learn).to_contain_text('Recalled. The fog lifts here.')
        learn.get_by_role('button', name='Done').click()
        expect(card.locator('h2')).to_have_text('Write vs forget')
        expect(card.locator('.earth-change')).to_have_text('Sharpened from Fog to Gist.')
        print('3. a post in fog is learned on the land: predict, read, recall on a card pinned to the spot, and the fog lifts to Gist')

        p.wait_for_timeout(1500)
        card.get_by_role('button', name='Street view').click()
        expect(w.get_by_role('button', name='Back to the map')).to_be_visible()
        expect(w.get_by_role('region', name='Street view').locator('kbd')).to_have_count(0)
        p.wait_for_timeout(1200); p.keyboard.down('w'); p.wait_for_timeout(500); p.keyboard.up('w'); p.wait_for_timeout(300)
        p.screenshot(path=f'{OUT}/earth-street.png')
        w.get_by_role('button', name='Back to the map').click()
        expect(w.get_by_role('button', name='Back to the map')).to_have_count(0)
        print('4. street view drops to ground level beside the idea, walks with WASD, and flies back up')

        card.get_by_role('button', name='Read the whole post').click()
        expect(p.get_by_role('dialog', name='Reading: Agent memory')).to_be_visible()
        p.keyboard.press('Escape')
        expect(p.get_by_role('dialog', name='Reading: Agent memory')).to_have_count(0)
        print('5. the whole post is still a click away in the reader, above the map')

        w.locator('.earth-label.idea', has_text='Causal masking').dispatch_event('click')
        expect(card).not_to_contain_text('Causal masking in one line.')
        card.get_by_role('button', name='Quick check').click()
        ws = p.locator('.ws.open')
        expect(ws).to_have_count(1)
        ws.get_by_label('Your explanation').fill('So the model cannot peek at future tokens.')
        ws.get_by_role('button', name='Submit').click()
        ws.get_by_role('button', name=re.compile('^Record')).click()
        expect(p.locator('.ws.open')).to_have_count(0)
        expect(card.locator('h2')).to_have_text('Causal masking')
        expect(card.locator('.earth-change')).to_have_text('Sharpened from Outline to Detail.')
        expect(card).to_contain_text('Causal masking in one line.')
        p.wait_for_timeout(900); p.screenshot(path=f'{OUT}/earth-sharpened.png')
        print('6. a quick check opens over the map; a passed explanation brings you back to the idea, sharpened to Detail, with its gist unlocked')

        expect(w.locator('.earth-dock').get_by_label('Message')).to_have_count(0)
        expect(p.get_by_role('button', name='Quick add')).to_have_count(0)
        print('7. the map stays clean without a composer bar or Quick add rail button')
        p.close()
    b.close()
check_errors(errors)
