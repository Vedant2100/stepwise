import json
from urllib.parse import quote
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, OUT, FAKE_EMBED, check_errors, message

# Every link sent to Stepwise is kept in Library, even when its page can't be
# read right now (the site blocks servers, the access code is missing, the
# server fails) and even when the device is out of storage, where it says so.

def library(page):
    return [t for t in json.loads(page.evaluate("localStorage.getItem('stepwise.v1')"))['tracks'] if t.get('kind') == 'reading']

def urls(page):
    return [t['reading']['url'] for t in library(page)]

errors = []
with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    ctx = b.new_context(viewport={'width': 1280, 'height': 860})
    ctx.add_init_script("try { if (!localStorage.getItem('e2e.seeded')) { localStorage.clear(); localStorage.setItem('stepwise.code', 'x'); localStorage.setItem('e2e.seeded', '1') } } catch {}")
    ctx.route('**/api/llm', lambda r: r.fulfill(status=503, json={'error': 'Not mocked in this test.'}))
    ctx.route('**/api/ingest', lambda r: r.fulfill(status=422, json={'error': 'That page couldn’t be fetched.'}))
    p = ctx.new_page()
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.goto(BASE + '/')

    message(p).fill('https://blog.example/blocked'); message(p).press('Enter')
    expect(p.get_by_text('The link is saved in Library.')).to_be_visible(timeout=15000)
    assert urls(p) == ['https://blog.example/blocked'], urls(p)
    assert library(p)[0]['reading']['status'] == 'unread'
    print('1. a pasted link whose page can’t be read is kept in Library, unread')

    message(p).fill('https://blog.example/one https://blog.example/two'); message(p).press('Enter')
    expect(p.get_by_text('They’re saved in Library.')).to_be_visible(timeout=15000)
    assert {'https://blog.example/one', 'https://blog.example/two'} <= set(urls(p)), urls(p)
    message(p).fill('https://www.blog.example/blocked/?utm_source=x'); message(p).press('Enter')
    expect(p.get_by_text('The link is saved in Library.')).to_be_visible(timeout=15000)
    assert len(urls(p)) == 3, urls(p)
    print('2. several links are all kept, and the same link sent again is kept once')

    def extension(answer):
        return ("const mark = () => document.documentElement?.setAttribute('data-stepwise-extension', '');"
                "if (document.documentElement) mark(); else new MutationObserver((_, o) => { if (document.documentElement) { mark(); o.disconnect() } }).observe(document, { childList: true });"
                "addEventListener('message', (e) => { if (e.source === window && e.data === 'stepwise-ready' && !window.__answered) { window.__answered = 1; postMessage(" + answer + ", location.origin) } })")
    n = ctx.new_page()
    n.on('pageerror', lambda e: errors.append(str(e)))
    n.route('**/api/ingest', lambda r: r.fulfill(status=500, json={'error': 'Something went wrong reading that page.'}))
    n.add_init_script(extension("{ type: 'stepwise-capture', title: 'From Dock', url: 'https://blog.example/dock', html: '<article><p>' + 'Agents need memory. '.repeat(40) + '</p></article>' }"))
    n.goto(BASE + '/#capture=' + quote('https://blog.example/dock', safe=''))
    expect(n.locator('.saved-note')).to_contain_text('Saved the link to Library', timeout=15000)
    kept = next(t for t in library(n) if t['reading']['url'] == 'https://blog.example/dock')
    assert kept['title'] == 'From Dock' and kept['reading']['status'] == 'unread', kept
    n.close()
    print('3. a page Dock sends is kept by its link when the server can’t read it')

    n = ctx.new_page()
    n.on('pageerror', lambda e: errors.append(str(e)))
    n.route('**/api/ingest', lambda r: r.fulfill(status=401, json={'error': 'Enter the access code in Settings.'}))
    n.add_init_script(extension("{ type: 'stepwise-capture', title: 'No code', url: 'https://blog.example/nocode', html: '<article><p>' + 'Agents need memory. '.repeat(40) + '</p></article>' }"))
    n.goto(BASE + '/#capture=' + quote('https://blog.example/nocode', safe=''))
    expect(n.locator('.saved-note')).to_contain_text('Saved the link to Library', timeout=15000)
    assert 'https://blog.example/nocode' in urls(n), urls(n)
    n.close()
    print('4. without the access code the link is still kept')

    n = ctx.new_page()
    n.on('pageerror', lambda e: errors.append(str(e)))
    n.add_init_script(FAKE_EMBED)
    n.goto(BASE + '/earth')
    w = n.get_by_role('dialog', name='Your world')
    expect(w.locator('canvas')).to_have_count(1, timeout=20000)
    n.wait_for_function("Object.keys(JSON.parse(localStorage.getItem('stepwise.v1')).places || {}).length >= 2", timeout=20000)
    places = json.loads(n.evaluate("localStorage.getItem('stepwise.v1')")).get('places', {})
    # Links Dock sent with a real title can be placed by it; the bare addresses wait in Library for their page.
    titled = {t['id'] for t in library(n) if t['reading']['url'] in ('https://blog.example/dock', 'https://blog.example/nocode')}
    assert {k[:-len(':link')] for k in places if k.endswith(':link')} == titled, (places, [(t['id'], t['title'], t['reading']['url']) for t in library(n)])
    n.wait_for_timeout(800)
    n.screenshot(path=f'{OUT}/intake-world.png')
    n.close()
    print('5. saved links with a real title are on World before they are read, their spots kept with the synced data; bare addresses wait in Library')

    n = ctx.new_page()
    n.on('pageerror', lambda e: errors.append(str(e)))
    n.add_init_script("""(() => {
      const set = Storage.prototype.setItem
      Storage.prototype.setItem = function (k, v) { if (k === 'stepwise.v1' && v.includes('blog.example/full')) throw new DOMException('full', 'QuotaExceededError'); return set.call(this, k, v) }
    })()""")
    n.goto(BASE + '/?add=' + quote('https://blog.example/full', safe=''))
    expect(n.locator('.saved-note')).to_contain_text('out of storage', timeout=15000)
    n.close()
    print('6. a device with no room left says so instead of dropping the link silently')

    check_errors(errors)
    b.close()
