import json, re, time
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, OUT, FAKE_EMBED, route_reply, message, open_goals

# Review shots of Library, saved links on World and an island taken in, at computer and phone sizes.
now = int(time.time() * 1000)
TEXTS = {
    'https://blog.example/forget': ('Why agents forget memory', 'Agents forget memory when their context window fills up. Old memory turns are dropped first.'),
    'https://blog.example/edit': ('Editable agent memory', 'Agent memory works best when agents can edit memory notes. Agents forget memory unless they write notes.'),
}
def unread(i, url):
    title, text = TEXTS[url]
    return {'id': f'u{i}', 'kind': 'reading', 'objective': url, 'title': title, 'source': text, 'concepts': [], 'log': [], 'createdAt': now - i,
            'reading': {'url': url, 'ideas': [], 'flow': [], 'highlights': [], 'glosses': {}, 'claims': [], 'status': 'unread', 'goalId': None}}
SEED = {'tracks': [unread(i, u) for i, u in enumerate(TEXTS)], 'deleted': [], 'prefs': {'at': 0}, 'sync': {'version': 0, 'username': None}}
CHECK = lambda k: {"setup": "An agent keeps notes.", "ask": f"Check {k}?", "options": [f"right {k}", f"wrong {k}"], "answer": 0}

def llm(route):
    p = json.loads(route.request.post_data)['prompt']
    if route_reply(p): return route.fulfill(json={'text': json.dumps(route_reply(p))})
    if 'SECTION 1 OF 1' in p:
        title = re.search(r'POST: (.*)', p).group(1)
        text = next((x for t, x in TEXTS.values() if t == title), 'Nothing here.')
        out = {"claims": [{"claim": s, "quote": s + '.', "kind": "mechanism", "weight": 3, "scope": ""} for s in text.rstrip('.').split('. ')]}
    elif 'Merge claims that say the same thing' in p:
        out = {"theme": "agent memory", "ideas": [
            {"claim": "Agents forget when the context window fills.", "from": ['p0.c0.0', 'p1.c0.1'], "status": "new", "check": CHECK(0)},
            {"claim": "Editable memory works best.", "from": ['p1.c0.0'], "status": "new", "check": CHECK(1)}]}
    else:
        out = {}
    route.fulfill(json={'text': json.dumps(out)})

def step(name, f):
    try:
        f(); print('ok', name)
    except Exception as e:
        print('FAILED', name, str(e).splitlines()[0])

with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    for width, height in ((1280, 860), (390, 844)):
        p = b.new_page(viewport={'width': width, 'height': height})
        p.add_init_script(FAKE_EMBED)
        p.add_init_script("try { if (!sessionStorage.getItem('seeded')) { localStorage.clear(); localStorage.setItem('stepwise.code', 'x'); localStorage.setItem('stepwise.v1', " + json.dumps(json.dumps(SEED)) + "); sessionStorage.setItem('seeded', '1') } } catch {}")
        p.route('**/api/llm', llm)
        p.route('**/api/ingest', lambda r: r.fulfill(status=422, json={'error': 'That page couldn’t be fetched.'}))
        p.goto(BASE + '/')
        def saved():
            message(p).fill('https://blog.example/blocked'); message(p).press('Enter')
            expect(p.get_by_text('The link is saved in Library.')).to_be_visible(timeout=15000)
            p.wait_for_timeout(500); p.screenshot(path=f'{OUT}/rev-home-saved-{width}.png')
        step('home saved', saved)
        def lib():
            open_goals(p); p.wait_for_timeout(700); p.screenshot(path=f'{OUT}/rev-library-unread-{width}.png')
            p.keyboard.press('Escape')
        step('library unread', lib)
        def world():
            p.goto(BASE + '/earth')
            w = p.get_by_role('dialog', name='Your world')
            expect(w.locator('canvas')).to_have_count(1, timeout=20000)
            p.wait_for_timeout(2500); p.screenshot(path=f'{OUT}/rev-world-links-{width}.png')
            if width < 761:
                w.locator('.earth-label.region.isle-bubble', has_text='Memory').dispatch_event('click')
                p.wait_for_timeout(1500); p.screenshot(path=f'{OUT}/rev-world-isle-{width}.png')
                w.locator('.earth-idea').get_by_role('button', name=re.compile('Take in .* links')).click()
                expect(p.locator('.many .ingest-phase')).to_have_text('Just the ideas', timeout=15000)
                p.wait_for_timeout(800); p.screenshot(path=f'{OUT}/rev-distillation-{width}.png')
                return
            label = w.locator('.earth-label.idea', has_text='Why agents forget memory')
            expect(label).to_be_visible(timeout=15000)
            label.dispatch_event('click'); p.wait_for_timeout(600)
            p.screenshot(path=f'{OUT}/rev-world-linkcard-{width}.png')
            w.locator('.earth-idea').get_by_role('button', name=re.compile('Take in .* links on this island')).click()
            expect(p.locator('.many .ingest-phase')).to_have_text('Just the ideas', timeout=15000)
            p.wait_for_timeout(800); p.screenshot(path=f'{OUT}/rev-distillation-{width}.png')
        step('world', world)
        def taken():
            p.goto(BASE + '/'); p.wait_for_timeout(800)
            open_goals(p); p.wait_for_timeout(700); p.screenshot(path=f'{OUT}/rev-library-taken-{width}.png')
            p.keyboard.press('Escape')
            p.goto(BASE + '/earth'); p.wait_for_timeout(3000)
            p.screenshot(path=f'{OUT}/rev-world-taken-{width}.png')
        step('taken', taken)
        p.close()
    b.close()
