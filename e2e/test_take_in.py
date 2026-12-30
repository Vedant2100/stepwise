import json, re, time
from urllib.parse import quote
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, OUT, check_errors, open_goals

# "Take them in" on Home reads every saved link it can. A link whose page
# can't be read from here (an X article) is named with the reason, kept in
# Library as needing its page, and no longer counted in Home's offer. Sending
# its page from the browser fills in the same entry.
now = int(time.time() * 1000)
X = 'https://x.com/someone/status/2131450862342173006'
BLOG = 'https://blog.example/memory-notes'
TEXT = {
    'https://blog.example/forget': 'Agents forget what falls out of the context window. ' * 12,
    'https://blog.example/edit': 'Agents remember more when they can edit their own notes. ' * 12,
    BLOG: 'Memory notes let an agent keep what matters between runs. ' * 12,
}
def unread(i, url, title, text):
    return {'id': f'u{i}', 'kind': 'reading', 'objective': url, 'title': title, 'source': text, 'concepts': [], 'log': [], 'createdAt': now - i,
            'reading': {'url': url, 'ideas': [], 'flow': [], 'highlights': [], 'glosses': {}, 'claims': [], 'status': 'unread', 'goalId': None}}
SEED = {'tracks': [
    unread(0, 'https://blog.example/forget', 'Why agents forget', TEXT['https://blog.example/forget']),
    unread(1, 'https://blog.example/edit', 'Editable memory', TEXT['https://blog.example/edit']),
    unread(2, BLOG, BLOG, ''),
    unread(3, X, X, ''),
], 'deleted': [], 'prefs': {'at': 0}, 'sync': {'version': 0, 'username': None}}
X_WHY = 'That’s an X article, which X shows only to signed-in browsers. Open it and use the Send to Stepwise button (it’s in Settings), or copy the text and paste it here.'
ARTICLE = 'An X article about agent memory and the notes agents keep. ' * 12

def ingest(route):
    body = json.loads(route.request.post_data)
    if 'html' in body: return route.fulfill(json={'title': 'Agent memory, the X article', 'text': ARTICLE})
    if body.get('url') == X: return route.fulfill(status=422, json={'error': X_WHY, 'code': 'x_article'})
    if body.get('url') == BLOG: return route.fulfill(json={'title': 'Memory notes', 'text': TEXT[BLOG]})
    route.fulfill(status=500, json={'error': 'Not mocked.'})

def tracks(p):
    return {t['id']: t for t in json.loads(p.evaluate("localStorage.getItem('stepwise.v1')"))['tracks']}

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
        expect(p.locator('.saved-posts')).to_contain_text('4 saved posts', timeout=15000)
        p.locator('.saved-posts').get_by_role('button', name='Take them in').click()
        expect(p.locator('.many')).to_be_visible(timeout=15000)
        t = tracks(p)
        assert t['u2']['source'].startswith('Memory notes') and t['u2']['title'] == 'Memory notes', t['u2']
        assert t['u3']['reading']['stuck']['reason'] == X_WHY, t['u3']['reading']
        print(f'1. at {width}px, the readable links are taken in, the blog link is filled in, and the X article is held back with its reason')
        p.locator('.many').get_by_role('button', name=re.compile('^(Stop|Close)$')).click()
        msg = p.locator('.msg', has_text='X shows only to signed-in browsers')
        expect(msg).to_be_visible(timeout=10000)
        expect(msg).to_contain_text('still in Library')
        expect(msg).to_contain_text('X post by @someone')
        p.screenshot(path=f'{OUT}/take-in-reason-{width}.png')
        print(f'2. at {width}px, the link that couldn’t be read is named, with why and what to do')
        expect(p.locator('.saved-posts')).to_contain_text('3 saved posts')
        open_goals(p)
        row = p.locator('.side-read', has_text='X post by @someone')
        expect(row).to_contain_text('Needs its page')
        p.wait_for_timeout(700)
        p.screenshot(path=f'{OUT}/take-in-library-{width}.png')
        p.keyboard.press('Escape')
        print(f'3. at {width}px, Home no longer offers it, and Library says it needs its page')

        n = ctx.new_page()
        n.on('pageerror', lambda e: errors.append(str(e)))
        n.add_init_script("const mark = () => document.documentElement?.setAttribute('data-stepwise-extension', '');"
                          "if (document.documentElement) mark(); else new MutationObserver((_, o) => { if (document.documentElement) { mark(); o.disconnect() } }).observe(document, { childList: true });"
                          "addEventListener('message', (e) => { if (e.source === window && e.data === 'stepwise-ready' && !window.__answered) { window.__answered = 1; postMessage({ type: 'stepwise-capture', title: 'Agent memory', url: '" + X + "', html: '<article><p>' + 'X article text. '.repeat(40) + '</p></article>' }, location.origin) } })")
        n.goto(BASE + '/#capture=' + quote(X, safe=''))
        expect(n.locator('.saved-note')).to_contain_text('Saved the page to Library', timeout=15000)
        t = tracks(n)
        assert len([x for x in t.values() if x['reading']['url'] == X]) == 1
        assert 'stuck' not in t['u3']['reading'] and t['u3']['source'].startswith('An X article'), t['u3']
        n.close()
        print(f'4. at {width}px, sending the X page from the browser fills in the same entry, so it can be taken in')
        ctx.close()
    check_errors(errors)
    b.close()
