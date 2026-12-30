import json, re, time
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, check_errors

# Links that fail to read for the same reason share one line in the message.
# A link that failed for a passing reason (a busy server) isn't offered again
# on Home during this visit; opening Stepwise afresh offers it again.
now = int(time.time() * 1000)
XA = 'https://x.com/alice/status/2131450862342173001'
XB = 'https://x.com/bob/status/2131450862342173002'
DOWN = 'https://blog.example/busy-server'
READY = ['https://blog.example/one', 'https://blog.example/two', 'https://blog.example/three']
def unread(i, url, text=''):
    return {'id': f'u{i}', 'kind': 'reading', 'objective': url, 'title': url, 'source': text, 'concepts': [], 'log': [], 'createdAt': now - i,
            'reading': {'url': url, 'ideas': [], 'flow': [], 'highlights': [], 'glosses': {}, 'claims': [], 'status': 'unread', 'goalId': None}}
SEED = {'tracks': [unread(i, u, f'Post {i} says agents keep notes they can edit. ' * 12) for i, u in enumerate(READY)]
        + [unread(3, XA), unread(4, XB), unread(5, DOWN)], 'deleted': [], 'prefs': {'at': 0}, 'sync': {'version': 0, 'username': None}}
X_WHY = 'That’s an X article, which X shows only to signed-in browsers. Open it and send it with Dock, or copy the text and paste it here.'

def ingest(route):
    url = json.loads(route.request.post_data).get('url')
    if url in (XA, XB): return route.fulfill(status=422, json={'error': X_WHY, 'code': 'x_article'})
    if url == DOWN: return route.fulfill(status=503, json={'error': 'The AI is busy right now. Try again in a moment.', 'code': 'busy'})
    route.fulfill(status=500, json={'error': 'Not mocked.'})

errors = []
with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    for width, height in ((1280, 860), (390, 844)):
        ctx = b.new_context(viewport={'width': width, 'height': height})
        ctx.add_init_script("try { if (!localStorage.getItem('e2e.seeded')) { localStorage.clear(); localStorage.setItem('stepwise.code', 'x'); localStorage.setItem('stepwise.v1', " + json.dumps(json.dumps(SEED)) + "); localStorage.setItem('e2e.seeded', '1') } } catch {}")
        ctx.route('**/api/ingest', ingest)
        ctx.route('**/api/llm', lambda r: r.fulfill(status=503, json={'error': 'Not mocked in this test.'}))
        p = ctx.new_page()
        p.on('pageerror', lambda e: errors.append(str(e)))
        p.goto(BASE + '/')
        expect(p.locator('.saved-posts')).to_contain_text('6 saved posts', timeout=15000)
        p.locator('.saved-posts').get_by_role('button', name='Take them in').click()
        expect(p.locator('.many')).to_be_visible(timeout=15000)
        p.locator('.many').get_by_role('button', name=re.compile('^(Stop|Close)$')).click()
        msg = p.locator('.msg', has_text='3 links couldn’t be read')
        expect(msg).to_be_visible(timeout=10000)
        expect(msg.locator('li')).to_have_count(2)
        x_line = msg.locator('li', has_text='X post by @alice')
        expect(x_line).to_contain_text('X post by @bob')
        assert msg.inner_text().count('signed-in browsers') == 1, msg.inner_text()
        expect(msg.locator('li', has_text=re.compile('busy.server', re.I))).to_contain_text('busy right now')
        print(f'1. at {width}px, the two X links that failed for the same reason share one line, and the busy one has its own')
        expect(p.locator('.saved-posts')).to_contain_text('3 saved posts')
        print(f'2. at {width}px, Home stops offering the X links and, for this visit, the link that met a busy server')
        p.reload()
        expect(p.locator('.saved-posts')).to_contain_text('4 saved posts', timeout=15000)
        print(f'3. at {width}px, opening Stepwise afresh offers the busy link again, but not the X links')
        ctx.close()
    check_errors(errors)
    b.close()
