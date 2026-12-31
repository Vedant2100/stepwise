import json
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, check_errors, message

calls = []
def llm(route):
    req = route.request
    body = json.loads(req.post_data)
    calls.append((req.headers.get('x-access-code', ''), body['prompt']))
    if req.headers.get('x-access-code') != 'good':
        return route.fulfill(status=401, json={'error': 'Access code required.'})
    route.fulfill(json={'text': json.dumps({'action': 'chat', 'say': 'Hello there.', 'suggest': []})})

with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    p = b.new_page(); errs = []
    p.on('pageerror', lambda e: errs.append(str(e)))
    p.route('https://fonts.googleapis.com/**', lambda r: r.fulfill(body='', headers={'content-type': 'text/css'}))
    p.route('**/api/llm', llm)
    p.goto(BASE + '/')
    message(p).fill('hi'); message(p).press('Enter')
    expect(p.get_by_text('Access code required.')).to_be_visible()
    expect(p.locator('.msg').get_by_label('Access code')).to_have_count(0)
    expect(p.locator('.msg').get_by_role('button')).to_have_count(0)
    p.get_by_role('button', name='Settings').first.click()
    s = p.get_by_role('dialog', name='Settings')
    code = s.get_by_label('Access code')
    code.fill('good'); s.get_by_role('button', name='Save').click()
    s.get_by_role('button', name='Close settings').click()
    message(p).fill('hi'); message(p).press('Enter')
    expect(p.get_by_text('Hello there.')).to_be_visible()
    assert [c for c, _ in calls] == ['', 'good'], calls
    print('a missing access code is a plain error; the code is entered only in Settings')

    # Taking in saved links from Home without a code stays on Home with the same plain line, instead of opening a climb.
    now = 1798650000000
    def unread(i, url):
        return {'id': f'u{i}', 'kind': 'reading', 'objective': url, 'title': url, 'source': '', 'concepts': [], 'log': [], 'createdAt': now - i,
                'reading': {'url': url, 'ideas': [], 'flow': [], 'highlights': [], 'glosses': {}, 'claims': [], 'status': 'unread', 'goalId': None}}
    goal = {'id': 'g1', 'objective': 'Agent memory', 'title': 'Agent memory', 'source': '', 'createdAt': now - 9, 'log': [],
            'concepts': [{'id': 'c1', 'name': 'Editable notes', 'type': 'absorb', 'summary': 's', 'prereqs': [], 'pL': 0.1, 'attempts': 0, 'review': None}]}
    seed = {'tracks': [unread(i, f'https://blog.example/post-{i}') for i in range(3)] + [goal], 'deleted': [], 'prefs': {'at': 0}, 'sync': {'version': 0, 'username': None}}
    h = b.new_page(); h.on('pageerror', lambda e: errs.append(str(e)))
    h.route('https://fonts.googleapis.com/**', lambda r: r.fulfill(body='', headers={'content-type': 'text/css'}))
    h.route('**/api/ingest', lambda r: r.fulfill(status=401, json={'error': 'Wrong or missing access code.'}))
    h.add_init_script("try { if (!sessionStorage.getItem('seeded')) { localStorage.clear(); localStorage.setItem('stepwise.v1', " + json.dumps(json.dumps(seed)) + "); sessionStorage.setItem('seeded', '1') } } catch {}")
    h.goto(BASE + '/new')
    h.locator('.saved-posts').get_by_role('button', name='Distill them').click()
    expect(h.get_by_text('Access code required.')).to_be_visible()
    expect(h.locator('.saved-posts')).to_be_visible()
    expect(h.get_by_role('heading', name='Agent memory')).to_have_count(0)
    print('taking in saved links without a code stays on Home with the same plain line'); b.close()
check_errors(errs)
