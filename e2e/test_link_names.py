import json, time
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, check_errors

# A link saved without its page goes by its page's own title once Stepwise can
# look it up, not by words from its address. X links keep their author name.
# Three links that fail for the same reason are named "A, B and C".
now = int(time.time() * 1000)
RECIPE = 'https://karpathy.github.io/2019/04/25/recipe/'
AGENT = 'https://lilianweng.github.io/posts/2023-06-23-agent/'
XS = [f'https://x.com/{n}/status/213145086234217300{i}' for i, n in enumerate(('alice', 'bob', 'carol'))]
TITLES = {RECIPE: 'A Recipe for Training Neural Networks', AGENT: 'LLM Powered Autonomous Agents'}
def unread(i, url, text=''):
    return {'id': f'u{i}', 'kind': 'reading', 'objective': url, 'title': url, 'source': text, 'concepts': [], 'log': [], 'createdAt': now - i,
            'reading': {'url': url, 'ideas': [], 'flow': [], 'highlights': [], 'glosses': {}, 'claims': [], 'status': 'unread', 'goalId': None}}
def seed(tracks):
    return {'tracks': tracks, 'deleted': [], 'prefs': {'at': 0}, 'sync': {'version': 0, 'username': None}}
X_WHY = 'That’s an X article, which X shows only to signed-in browsers. Open it and send it with Dock, or copy the text and paste it here.'

def library(page):
    return {t['reading']['url']: t['title'] for t in json.loads(page.evaluate("localStorage.getItem('stepwise.v1')"))['tracks'] if t.get('kind') == 'reading'}

def context(b, width, height, data):
    ctx = b.new_context(viewport={'width': width, 'height': height})
    ctx.add_init_script("try { if (!localStorage.getItem('e2e.seeded')) { localStorage.clear(); localStorage.setItem('stepwise.access', 'x'); localStorage.setItem('stepwise.v1', " + json.dumps(json.dumps(data)) + "); localStorage.setItem('e2e.seeded', '1') } } catch {}")
    ctx.route('**/api/llm', lambda r: r.fulfill(status=503, json={'error': 'Not mocked in this test.'}))
    return ctx

asked = []
def title(route):
    url = json.loads(route.request.post_data)['titleOf']; asked.append(url)
    route.fulfill(json={'title': TITLES.get(url, '')})

errors = []
with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    for width, height in ((1280, 860), (390, 844)):
        asked.clear()
        ctx = context(b, width, height, seed([unread(0, RECIPE), unread(1, AGENT), unread(2, XS[0])]))
        ctx.route('**/api/ingest', lambda r: r.fulfill(status=500, json={'error': 'Not mocked.'}))
        ctx.route(lambda u: u.endswith('/api/ingest?title'), title)
        p = ctx.new_page()
        p.on('pageerror', lambda e: errors.append(str(e)))
        p.goto(BASE + '/')
        expect(p.locator('.saved-posts')).to_contain_text('3 saved posts', timeout=15000)
        p.wait_for_function("JSON.parse(localStorage.getItem('stepwise.v1')).tracks.filter((t) => t.title !== t.reading.url).length === 2", timeout=10000)
        names = library(p)
        assert names[RECIPE] == TITLES[RECIPE] and names[AGENT] == TITLES[AGENT], names
        assert names[XS[0]] == XS[0] and XS[0] not in asked, (names, asked)
        p.locator('.saved-posts .saved-open').click()
        expect(p.get_by_text(TITLES[RECIPE]).first).to_be_visible(timeout=10000)
        expect(p.get_by_text('X post by @alice').first).to_be_visible()
        print(f'1. at {width}px, saved links go by their pages\' own titles in Library, and the X link by its author')
        ctx.close()

        ready = [unread(i, f'https://blog.example/ready-{i}', f'Post {i} says agents keep notes they can edit. ' * 12) for i in range(3)]
        ctx = context(b, width, height, seed(ready + [unread(3 + i, u) for i, u in enumerate(XS)]))
        ctx.route('**/api/ingest', lambda r: r.fulfill(status=422, json={'error': X_WHY, 'code': 'x_article'}))
        p = ctx.new_page()
        p.on('pageerror', lambda e: errors.append(str(e)))
        p.goto(BASE + '/')
        expect(p.locator('.saved-posts')).to_contain_text('6 saved posts', timeout=15000)
        p.locator('.saved-posts').get_by_role('button', name='Take them in').click()
        expect(p.locator('.many')).to_be_visible(timeout=15000)
        p.locator('.many').get_by_role('button', name='Close').or_(p.locator('.many').get_by_role('button', name='Stop')).first.click()
        msg = p.locator('.msg', has_text='X post by @alice, X post by @bob and X post by @carol')
        expect(msg).to_be_visible(timeout=10000)
        expect(msg.locator('li')).to_have_count(0)
        print(f'2. at {width}px, three links that failed for one reason read "A, B and C" in one sentence')
        ctx.close()
    check_errors(errors)
    b.close()
