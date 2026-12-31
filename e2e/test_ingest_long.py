import os, subprocess
import json, re
from urllib.parse import quote, unquote
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, OUT, check_errors, route_reply, message

# A long post (well past what one model call takes): it is read in full, section
# by section, and its ideas can come from anywhere in it, including the end.
def sentence(k, i):
    return f"Part {k} point {i} says memory agents should keep what they will need again."
PARTS = 10
POST = '\n\n'.join(
    f"## Part {k}\n\n" + '\n\n'.join(' '.join(sentence(k, p * 10 + i) for i in range(10)) for p in range(6))
    for k in range(PARTS))
assert len(POST) > 30000

def q(k):
    return {"setup": "A memory agent stores notes between sessions.", "ask": f"What does part {k} argue?", "options": [f"right {k}", f"wrong {k}"], "answer": 0}

prompts = []
def llm(route):
    p = json.loads(route.request.post_data)['prompt']; prompts.append(p)
    if route_reply(p): return route.fulfill(json={'text': json.dumps(route_reply(p))})
    m = re.search(r'SECTION (\d+) OF (\d+)', p)
    if m:
        parts = [int(x) for x in re.findall(r'## Part (\d+)', p)]
        out = {"claims": [{"claim": f"Claim from part {part}", "quote": sentence(part, 0), "kind": "mechanism", "weight": 3, "scope": ""} for part in parts]
                         + [{"claim": "Invented", "quote": "A sentence that is nowhere in the post at all.", "kind": "result", "weight": 3, "scope": ""}]}
        return route.fulfill(json={'text': json.dumps(out)})
    if 'has been read in full' not in p: return route.fulfill(status=503, json={'error': 'Not mocked in this test.'})
    ids = re.findall(r'\[(c\d+\.\d+)\] \(mechanism, weight 3\) Claim from part (\d+)', p)
    pick = [ids[0], ids[len(ids) // 2], ids[-1]]
    out = {"title": "Memory agents, end to end", "ideas": [
        {"name": f"Part {part} idea", "from": cid, "predict": q(part), "takeaway": f"Part {part} in a line.", "gloss": "", "recall": q(part)} for cid, part in pick],
        "flow": [{"from": 0, "to": 1, "label": "leads to"}], "highlights": [ids[1][0]]}
    route.fulfill(json={'text': json.dumps(out)})

errors = []
with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    ctx = b.new_context(viewport={'width': 1280, 'height': 860})
    # Seeded once for the whole browser, so the tabs opened below share what earlier ones saved.
    ctx.add_init_script("try { if (!localStorage.getItem('e2e.seeded')) { localStorage.clear(); localStorage.setItem('stepwise.code', 'x'); localStorage.setItem('e2e.seeded', '1') } } catch {}")
    ctx.route('**/api/llm', llm)
    sent = []
    def ingest(route):
        body = json.loads(route.request.post_data); sent.append(body)
        if body.get('url', '').startswith('https://x.com'):
            return route.fulfill(status=422, json={"code": "x_article", "error": "That’s an X article, which X shows only to signed-in browsers. Open it and send it from Dock, or copy its text and paste it here."})
        route.fulfill(json={"title": "Memory agents", "text": POST})
    ctx.route('**/api/ingest', ingest)
    p = ctx.new_page()
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.goto(BASE + '/')
    message(p).fill('https://blog.example/memory'); message(p).press('Enter')
    d = p.locator('.ingest')
    expect(d.locator('.reps-progress li')).to_have_count(3)
    sections = [x for x in prompts if 'SECTION ' in x]
    assert len(sections) >= 3, len(sections)
    assert all(len(x) < 60000 for x in prompts), [len(x) for x in prompts]
    print(f'1. a {len(POST):,}-character post is read in all {len(sections)} sections, each request under the size limit')
    expect(d.locator('.skim-dot')).to_have_count(3)
    expect(d.locator('.skim-text .key', has_text=sentence(PARTS - 1, 0))).to_have_count(1)
    p.screenshot(path=f'{OUT}/ingest-long.png')
    print('2. an idea from the last part of the post is placed and highlighted, invented quotes are dropped')
    data = json.loads(p.evaluate("localStorage.getItem('stepwise.v1')"))
    r = data['tracks'][0]['reading']
    assert len(r['claims']) == PARTS, len(r['claims'])
    assert sentence(PARTS - 1, 0) in data['tracks'][0]['source']
    print('3. the saved post keeps its claims and the paragraphs its ideas come from')
    p.get_by_role('button', name='Stop').click()

    message(p).fill('https://x.com/someone/status/123'); message(p).press('Enter')
    expect(p.get_by_text('X shows only to signed-in browsers')).to_be_visible()
    assert any(t.get('reading', {}).get('url') == 'https://x.com/someone/status/123' for t in json.loads(p.evaluate("localStorage.getItem('stepwise.v1')"))['tracks']), 'the X link is kept'
    print('4. an X article the server can’t read explains how to send it from the browser, and the link is kept in Library')

    # Settings no longer offers the bookmark, but bookmarks people already made keep working: build the same one.
    js = "import('./src/lib/capture.js').then((m) => process.stdout.write(m.bookmarklet(process.argv[1])))"
    href = subprocess.run(['node', '--input-type=module', '-e', js, BASE], capture_output=True, text=True, check=True, cwd=os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')).stdout
    code = unquote(href[len('javascript:'):])
    p.goto(BASE + '/?article')
    p.evaluate("document.body.insertAdjacentHTML('beforeend', '<article><h1>An X article</h1><p>' + 'Agents need memory they can edit. '.repeat(40) + '</p></article>')")
    with ctx.expect_page() as popup_info:
        p.evaluate(code)
    popup = popup_info.value
    popup.on('pageerror', lambda e: errors.append(str(e)))
    expect(popup.locator('.saved-note')).to_contain_text('Saved to Library', timeout=15000)
    expect(popup.locator('.ingest')).to_have_count(0)
    cap = next(s for s in sent if 'html' in s)
    assert 'Agents need memory they can edit.' in cap['html'], 'the page text is sent'
    assert '<script' not in cap['html'].lower(), 'scripts are stripped'
    assert cap['url'].startswith(BASE), cap['url']
    llm_calls = len(prompts)
    def saved(page):
        return [t for t in json.loads(page.evaluate("localStorage.getItem('stepwise.v1')"))['tracks'] if t.get('reading', {}).get('status') == 'unread']
    assert saved(popup)[0]['reading']['url'] == cap['url'] and sentence(0, 0) in saved(popup)[0]['source']
    popup.close()
    print('5. an older Send to Stepwise bookmark still hands over the page you are looking at, scripts stripped, and Stepwise saves it in Library without reading it yet')

    def saves(path, link, said='Saved the link to Library'):
        n = ctx.new_page()
        n.on('pageerror', lambda e: errors.append(str(e)))
        before = len(sent)
        n.goto(BASE + path)
        expect(n.locator('.saved-note')).to_contain_text(said, timeout=15000)
        expect(n.locator('.ingest')).to_have_count(0)
        assert any(t['reading']['url'] == link for t in saved(n)), (link, [t['reading']['url'] for t in saved(n)])
        assert '#capture' not in n.url and 'add=' not in n.url and 'share_' not in n.url, n.url
        n.close()
        return sent[before:]
    assert saves('/#capture=' + quote('https://blog.example/cut', safe=''), 'https://blog.example/cut') == []
    print('6. when a site cuts the tie between its tab and Stepwise’s window (Hugging Face, GitHub), Stepwise keeps the link to read later and opens nothing')
    assert saves('/?add=' + quote('https://blog.example/added', safe=''), 'https://blog.example/added') == []
    print('7. /?add=<link> saves the link in Library')
    assert saves('/?share_title=A+post&share_text=' + quote('Worth reading https://blog.example/shared', safe='') + '&share_url=', 'https://blog.example/shared') == []
    print('8. the phone’s Share menu hands over the link, even inside the shared text as Android does, and it is saved')
    saves('/?add=' + quote('https://www.blog.example/added/?utm_source=x', safe=''), 'https://blog.example/added', 'Already in Library')
    print('9. the same post sent twice is kept once')

    # An older Dock's content script, as the page sees it: it marks the page before the app runs and answers on the window itself.
    def extension(answer):
        return ("const mark = () => document.documentElement?.setAttribute('data-stepwise-extension', '');"
                "if (document.documentElement) mark(); else new MutationObserver((_, o) => { if (document.documentElement) { mark(); o.disconnect() } }).observe(document, { childList: true });"
                "addEventListener('message', (e) => { if (e.source === window && e.data === 'stepwise-ready' && !window.__answered) { window.__answered = 1; postMessage(" + answer + ", location.origin) } })")
    n = ctx.new_page()
    n.on('pageerror', lambda e: errors.append(str(e)))
    n.add_init_script(extension("{ type: 'stepwise-capture', title: 'From Dock', url: 'https://blog.example/dock', html: '<article><h1>From Dock</h1><p>' + 'Agents need memory they can edit. '.repeat(40) + '</p></article>' }"))
    n.goto(BASE + '/#capture=' + quote('https://blog.example/dock', safe='') + '&n=abc')
    expect(n.locator('.saved-note')).to_contain_text('Saved to Library', timeout=15000)
    cap = [s for s in sent if s.get('url') == 'https://blog.example/dock']
    assert cap and 'html' in cap[-1] and 'Agents need memory they can edit.' in cap[-1]['html'], cap
    n.close()
    print('10. a page an older Dock hands over is saved the same way')
    assert len(prompts) == llm_calls, 'saving a page calls no model'

    n = ctx.new_page()
    n.on('pageerror', lambda e: errors.append(str(e)))
    before_home = len(sent)
    n.goto(BASE + '/')
    card = n.locator('.saved-posts')
    # The five sent pages, and the X link from step 4, which was kept in Library though it couldn't be read.
    expect(card).to_contain_text('6 saved posts')
    # Its own row above the climbs, not a line among them, and it opens Library.
    assert n.evaluate("() => { const r = document.querySelector('.saved-posts'), c = [...document.querySelectorAll('.climb-hero, .climb-cards')]; return c.length > 0 && c.every((x) => r.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_FOLLOWING) }")
    n.screenshot(path=f'{OUT}/saved-posts.png')
    card.locator('.saved-open').click()
    expect(n.locator('.side-reading')).to_be_in_viewport()
    expect(n.locator('.side-read-open').first).to_be_focused()
    n.keyboard.press('Escape')
    expect(n.locator('.side.open')).to_have_count(0)
    # Home itself reads none of the saved links; Distill them does.
    fetched = {s.get('url') for s in sent[before_home:]}
    assert not fetched & {'https://blog.example/cut', 'https://blog.example/added', 'https://blog.example/shared'}, fetched
    before = len(sent)
    card.get_by_role('button', name='Distill them').click()
    expect(n.locator('.many[role="dialog"]')).to_be_visible(timeout=15000)
    fetched = {s.get('url') for s in sent[before:]}
    assert {'https://blog.example/cut', 'https://blog.example/added', 'https://blog.example/shared'} <= fetched, fetched
    n.close()
    print('11. with a few saved, Home shows a row that opens Library and offers to take them in, and reads the saved links only then')
    check_errors(errors)
    b.close()
