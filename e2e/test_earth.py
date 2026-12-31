import json, re, time
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, OUT, FAKE_EMBED, check_errors, route_reply

DAY = 86_400_000
now = int(time.time() * 1000)
def c(id, name, pL, prereqs=(), review=None, summary='', quote=''):
    return {'id': id, 'name': name, 'type': 'concept', 'summary': summary or f'{name} in one line.', 'quote': quote, 'prereqs': list(prereqs), 'pL': pL, 'attempts': 2 if pL > 0.1 else 0, 'misses': 0, 'review': review}
goal = {'id': 'g1', 'objective': 'Understand attention', 'title': 'Attention', 'source': '', 'createdAt': now - 30 * DAY, 'log': [
    {'conceptId': 'qkv', 'env': 'code', 'score': 90, 'at': now - 20 * DAY, 'ms': 1, 'mode': 'learn'},
    {'conceptId': 'softmax', 'env': 'code', 'score': 95, 'at': now - 20 * DAY, 'ms': 1, 'mode': 'learn'}],
  'concepts': [
    c('qkv', 'Queries, keys, values', 0.97, review={'ease': 2.5, 'reps': 2, 'interval': 6, 'due': now + 3 * DAY}, quote='Each token emits a query, a key and a value.'),
    c('softmax', 'Softmax weights', 0.97, ['qkv'], review={'ease': 2.5, 'reps': 2, 'interval': 6, 'due': now - 2 * DAY}),
    c('scale', 'Scaling by root d', 0.85, ['softmax'], quote='Dividing by the square root of the key size keeps gradients healthy.'),
    c('heads', 'Multi-head attention', 0.55, ['scale']),
    c('mask', 'Causal masking', 0.28, ['heads']),
    c('kv', 'KV cache', 0.1, ['mask'])]}
post = {'id': 'r1', 'kind': 'reading', 'objective': 'https://blog.example/memory', 'title': 'Agent memory', 'source': 'x', 'concepts': [], 'log': [], 'createdAt': now - DAY,
  'reading': {'url': 'https://blog.example/memory', 'ideas': [
    {'name': 'Write vs forget', 'takeaway': 'The model learns what to keep and what to drop.', 'excerpt': 'The model learns what to write and what to forget.', 'gloss': '',
     'predict': {'setup': 'A memory agent keeps a running state.', 'ask': 'What decides what it keeps?', 'options': ['A learned policy', 'A fixed window'], 'answer': 0},
     'recall': {'setup': 'Same agent, a long task.', 'ask': 'What does it learn besides writing?', 'options': ['Forgetting', 'Compression ratios'], 'answer': 0}},
    {'name': 'Running state', 'takeaway': 't', 'excerpt': 'e', 'gloss': '', 'predict': {'ask': 'q', 'options': ['x', 'y'], 'answer': 0}, 'recall': {'ask': 'q', 'options': ['x', 'y'], 'answer': 0}}],
  'flow': [], 'highlights': [], 'glosses': {}, 'status': 'read', 'goalId': None}}
data = {'tracks': [goal, post], 'deleted': [], 'prefs': {'at': 0}, 'sync': {'version': 0, 'username': None}}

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

        w.get_by_role('button', name='See it mastered').click()
        expect(w.get_by_role('button', name='Next stop')).to_have_count(0)
        expect(w.locator('.earth-idea')).to_have_count(0)
        p.wait_for_timeout(900); p.screenshot(path=f'{OUT}/earth-mastered.png')
        w.get_by_role('button', name='Back to now').click()
        expect(w.locator('.earth-idea')).to_have_count(0)
        print('1b. See it mastered shows the same world with every idea at the summit, and Back to now restores it')

        w.get_by_role('button', name='Next stop').click()
        card = w.locator('.earth-idea')
        expect(card.locator('h2')).to_have_text('Softmax weights')
        expect(card.locator('.now-label')).to_have_text('Fading, was Summit')
        expect(card.get_by_role('button', name='Review it')).to_be_visible()
        p.wait_for_timeout(900); p.screenshot(path=f'{OUT}/earth-idea.png')
        print('2. Next stop flies to the most urgent idea: the fading one')

        expect(w.locator('.earth-head')).to_have_class(re.compile('is-compact'))
        expect(w.get_by_role('list', name='Next stops')).to_have_count(0)
        visible = w.locator('.earth-label.idea').evaluate_all("els => els.filter(e => e.style.visibility === 'visible').length")
        assert visible <= 10, visible
        print('2b. with an idea open, the world card shrinks to its title, and at most 10 idea labels show')
        card.get_by_role('button', name='Close this idea').click()
        w.locator('.earth-label.idea', has_text='Write vs forget').dispatch_event('click')
        expect(card.locator('.now-label')).to_have_text('Fog')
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
        expect(p.get_by_role('dialog', name='Take in: Agent memory')).to_be_visible()
        p.keyboard.press('Escape')
        expect(p.get_by_role('dialog', name='Take in: Agent memory')).to_have_count(0)
        print('5. the whole post is still a click away in the reader, above the map')

        w.locator('.earth-label.idea', has_text='Causal masking').dispatch_event('click')
        expect(card.locator('.now-label')).to_have_text('Outline')
        expect(card).not_to_contain_text('Causal masking in one line.')
        expect(card).to_contain_text('To reach Gist: answer the recall questions.')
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

        expect(w.locator('.earth-dock').get_by_label('Message')).to_be_visible()
        print('7. the composer sits on the map, so new goals and links start here')
        p.close()
    p = b.new_page(viewport={'width': 1280, 'height': 820})
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.add_init_script(FAKE_EMBED)
    p.add_init_script("const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (k, ...a) { return /webgl/.test(k) ? null : get.call(this, k, ...a) }")
    p.add_init_script(f"if (!sessionStorage.seeded) {{ localStorage.setItem('stepwise.v1', {json.dumps(json.dumps(data))}); sessionStorage.seeded = 1 }}")
    p.goto(BASE + '/')
    expect(p).to_have_url(BASE + '/new')
    expect(p.get_by_role('dialog', name='Your world')).to_have_count(0)
    p.goto(BASE + '/earth')
    alert = p.get_by_role('dialog', name='Your world').get_by_role('alert')
    expect(alert.get_by_role('heading')).to_have_text('The map can’t be drawn here')
    alert.get_by_role('button', name='Close').click()
    expect(p.get_by_role('dialog', name='Your world')).to_have_count(0)
    p.reload()
    expect(p.get_by_role('dialog', name='Your world')).to_have_count(0)
    print('8. without WebGL the app opens on New goal, not the map; /earth says so plainly, and Close and reload stay out of the map')
    p.close()
    b.close()
check_errors(errors)
