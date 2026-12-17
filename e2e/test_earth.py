import json, time
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, check_errors, route_reply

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
  'reading': {'url': 'https://blog.example/memory', 'ideas': [{'name': 'Write vs forget', 'takeaway': 't', 'excerpt': 'e', 'gloss': '', 'predict': {}, 'recall': {}}, {'name': 'Running state', 'takeaway': 't', 'excerpt': 'e', 'gloss': '', 'predict': {}, 'recall': {}}], 'flow': [], 'highlights': [], 'glosses': {}, 'status': 'read', 'goalId': None}}
data = {'tracks': [goal, post], 'deleted': [], 'prefs': {'at': 0}, 'sync': {'version': 0, 'username': None}}

def llm(route):
    p = json.loads(route.request.post_data)['prompt']
    if route_reply(p): return route.fulfill(json={'text': json.dumps(route_reply(p))})
    route.fulfill(json={'text': json.dumps({'question': 'Why mask future tokens?', 'rubric': ['no peeking'], 'reference': 'So training matches generation.', 'cards': [{'front': 'q', 'back': 'a'}]})})

errors = []
with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    for dark in (False, True):
        p = b.new_page(viewport={'width': 1280, 'height': 820}, color_scheme='dark' if dark else 'light')
        p.on('pageerror', lambda e: errors.append(str(e)))
        p.route('**/api/llm', llm)
        p.add_init_script("window.__stepwiseNoEmbedModel = true"); p.add_init_script(f"if (!sessionStorage.seeded) {{ localStorage.setItem('stepwise.v1', {json.dumps(json.dumps(data))}); sessionStorage.seeded = 1 }}")
        p.goto(BASE + '/')
        p.get_by_role('button', name='Your world').click()
        w = p.get_by_role('dialog', name='Your world')
        expect(w.locator('.earth-stats')).to_have_text('8 ideas · 1 at summit · 1 fading', timeout=3000)
        expect(w.locator('canvas')).to_have_count(1, timeout=20000)
        p.wait_for_timeout(600)
        p.screenshot(path=f'e2e/out/earth-overview{"-dark" if dark else ""}.png')
        if dark: p.close(); continue
        expect(w.locator('.earth-hud b')).not_to_be_empty()
        print('1. the map opens from the bar: 8 ideas over two regions, one summit, one fading; the HUD names where you are')
        fuzzy = w.locator('.earth-list b')
        expect(fuzzy.first).to_have_text('Softmax weights')
        fuzzy.first.click()
        panel = w.locator('.earth-panel')
        expect(panel.locator('.earth-level')).to_contain_text('Detail')
        expect(panel.locator('.earth-fading')).to_have_text('Fading, was Summit')
        expect(panel).to_contain_text('Builds on Queries, keys, values. Leads to Scaling by root d.')
        p.wait_for_timeout(900)
        p.screenshot(path='e2e/out/earth-zoomed.png')
        print('2. a fading idea flies in: level dropped from Summit to Detail')
        panel.get_by_role('button', name='Close this idea').click()
        w.locator('.earth-list button', has_text='Write vs forget').click()
        expect(panel.locator('.earth-level')).to_have_text('Fog')
        expect(panel.get_by_role('button', name='Take in this post')).to_be_visible()
        expect(panel.get_by_role('link', name='Original post')).to_have_attribute('href', 'https://blog.example/memory')
        panel.get_by_role('button', name='Close this idea').click()
        w.locator('.earth-list button', has_text='Causal masking').click()
        expect(panel.locator('.earth-level')).to_have_text('Outline')
        expect(panel.locator('p', has_text='Causal masking in one line')).to_have_count(0)
        expect(panel).to_contain_text('To sharpen it to Gist: answer the recall questions.')
        print('3. resolution gates detail: fog shows only the name, outline hides the gist until earned; the post is never locked')
        panel.get_by_role('button', name='Take a quick check').click()
        expect(p.get_by_role('dialog', name='Your world')).to_have_count(0)
        expect(p.locator('.ws.open')).to_have_count(1)
        print('4. a quick check leaves the map and opens a workspace on that idea')
        p.close()
    b.close()
check_errors(errors)
