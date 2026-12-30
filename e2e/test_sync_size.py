import json, secrets, time
from urllib.parse import quote
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, check_errors

# An account whose saved posts add up to well over the synced data's 1 MB
# limit still syncs, and a link saved on top of it reaches the account: each
# post's text is kept under its own key, and the synced data stays small.
USER = f'big{secrets.token_hex(3)}'
now = int(time.time() * 1000)
POSTS = 40
TEXT = 'Agents need memory they can edit, and they forget what falls out of the window. ' * 480
assert POSTS * len(TEXT) > 1_400_000
def post(i):
    return {'id': f'post-{i}', 'kind': 'reading', 'objective': f'https://blog.example/{i}', 'title': f'Post {i}', 'source': TEXT, 'concepts': [], 'log': [], 'createdAt': now - i, 'updatedAt': now - i,
            'reading': {'url': f'https://blog.example/{i}', 'ideas': [], 'flow': [], 'highlights': [], 'glosses': {}, 'claims': [], 'status': 'unread', 'goalId': None}}

errors = []
with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    ctx = b.new_context(viewport={'width': 1280, 'height': 860})
    assert ctx.request.post(BASE + '/api/auth', data={'action': 'register', 'username': USER, 'password': 'longenough'}).ok
    seed = {'tracks': [post(i) for i in range(POSTS)], 'deleted': [], 'prefs': {'at': 0}, 'sync': {'version': 0, 'username': USER}}
    ctx.add_init_script("try { if (!localStorage.getItem('e2e.seeded')) { localStorage.clear(); localStorage.setItem('stepwise.v1', " + json.dumps(json.dumps(seed)) + "); localStorage.setItem('e2e.seeded', '1') } } catch {}")
    p = ctx.new_page()
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.goto(BASE + '/')

    def account():
        return ctx.request.get(BASE + '/api/data').json()
    for _ in range(60):
        if len(account()['tracks']) == POSTS: break
        p.wait_for_timeout(500)
    data = account()
    assert len(data['tracks']) == POSTS, len(data['tracks'])
    assert len(json.dumps(data)) < 200_000, len(json.dumps(data))
    assert all(t['away'] and t['source'] == '' for t in data['tracks'])
    kept = ctx.request.get(BASE + '/api/data?away=post-3').json()
    assert kept['away']['source'] == TEXT
    assert p.get_by_text('couldn’t take this save').count() == 0
    assert TEXT in p.evaluate("localStorage.getItem('stepwise.v1')"), 'this device keeps its own text'
    print(f'1. {POSTS} posts ({POSTS * len(TEXT):,} characters) sync: each text is kept apart, and the synced data is {len(json.dumps(data)):,} characters')

    p.goto(BASE + '/?add=' + quote('https://blog.example/new-one', safe=''))
    expect(p.locator('.saved-note')).to_contain_text('Saved the link', timeout=15000)
    for _ in range(60):
        if any(t['reading']['url'] == 'https://blog.example/new-one' for t in account()['tracks'] if t.get('reading')): break
        p.wait_for_timeout(500)
    assert any(t['reading']['url'] == 'https://blog.example/new-one' for t in account()['tracks'] if t.get('reading')), 'the new link reached the account'
    print('2. a link saved on top of that reaches the account')

    q = b.new_context(viewport={'width': 390, 'height': 844})
    assert q.request.post(BASE + '/api/auth', data={'action': 'login', 'username': USER, 'password': 'longenough'}).ok
    q.add_init_script(f"try {{ if (!localStorage.getItem('e2e.seeded')) {{ localStorage.clear(); localStorage.setItem('stepwise.v1', JSON.stringify({{ tracks: [], deleted: [], prefs: {{ at: 0 }}, sync: {{ version: 0, username: '{USER}' }} }})); localStorage.setItem('e2e.seeded', '1') }} }} catch {{}}")
    n = q.new_page()
    n.on('pageerror', lambda e: errors.append(str(e)))
    n.goto(BASE + '/')
    def here():
        return json.loads(n.evaluate("localStorage.getItem('stepwise.v1')"))['tracks']
    for _ in range(60):
        got = {t['id']: t for t in here()}
        if len(got) > POSTS and got.get('post-7', {}).get('source') == TEXT: break
        n.wait_for_timeout(500)
    got = {t['id']: t for t in here()}
    assert got['post-7']['source'] == TEXT and not got['post-7'].get('away'), 'a new device fetches each post’s text'
    print('3. a phone signed in to the same account gets every post’s text back')

    check_errors(errors)
    b.close()
