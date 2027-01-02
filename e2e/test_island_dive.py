import json, re, time
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, OUT, FAKE_EMBED, check_errors, route_reply

# Saved links that sit together on World form an island. Tapping its bubble
# shows its links and takes them in together, opening on one distillation:
# the merged ideas, no picture or script made. Comics or a video come only
# when asked for, and replace the way on the same session.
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

prompts = []
def llm(route):
    p = json.loads(route.request.post_data)['prompt']; prompts.append(p)
    if route_reply(p): return route.fulfill(json={'text': json.dumps(route_reply(p))})
    if 'SECTION 1 OF 1' in p:
        title = re.search(r'POST: (.*)', p).group(1)
        text = next(x for t, x in TEXTS.values() if t == title)
        out = {"claims": [{"claim": s, "quote": s + '.', "kind": "mechanism", "weight": 3, "scope": ""} for s in text.rstrip('.').split('. ')]}
    elif 'Merge claims that say the same thing' in p:
        out = {"theme": "agent memory", "ideas": [
            {"claim": "Agents forget when the context window fills.", "from": ['p0.c0.0', 'p1.c0.1'], "status": "new", "check": CHECK(0)},
            {"claim": "Editable memory works best.", "from": ['p1.c0.0'], "status": "new", "check": CHECK(1)}]}
    elif 'comic strip a learner takes in' in p:
        out = {"cast": [{"post": 0, "name": "Forgetful"}, {"post": 1, "name": "Notebook"}], "strips": [
            {"idea": "k0", "title": "Why the agent forgot", "panels": [
                {"who": "you", "says": "My agent forgot what I said.", "prop": "question", "face": "puzzled"},
                {"who": 0, "says": "Its context window filled up.", "prop": "warning", "face": "worried"}],
             "guess": {"ask": "What keeps the early instructions?", "options": ["A bigger prompt", "Notes it can edit"], "answer": 1},
             "last": {"who": 1, "says": "Let it write notes it can edit.", "prop": "book", "face": "glad"}}]}
    else:
        out = {}
    route.fulfill(json={'text': json.dumps(out)})

def sessions(page):
    return [t for t in json.loads(page.evaluate("localStorage.getItem('stepwise.v1')"))['tracks'] if t.get('reading', {}).get('many')]

errors = []
with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    for width, height in ((1280, 860), (390, 844)):
        p = b.new_page(viewport={'width': width, 'height': height})
        p.on('pageerror', lambda e: errors.append(str(e)))
        p.add_init_script(FAKE_EMBED)
        p.add_init_script("try { if (!sessionStorage.getItem('seeded')) { localStorage.clear(); localStorage.setItem('stepwise.code', 'x'); localStorage.setItem('stepwise.v1', " + json.dumps(json.dumps(SEED)) + "); sessionStorage.setItem('seeded', '1') } } catch {}")
        p.route('**/api/llm', llm)
        p.route('**/api/ingest', lambda r: r.fulfill(status=500, json={'error': 'Not mocked.'}))
        del prompts[:]
        p.goto(BASE + '/earth')
        w = p.get_by_role('dialog', name='Your world')
        expect(w.locator('.earth-head h1')).to_be_visible(timeout=20000)
        expect(w.locator('.earth-meta')).to_have_count(0)
        expect(w.locator('canvas')).to_have_count(1, timeout=20000)
        box = w.locator('canvas').bounding_box()
        p.mouse.move(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
        # A phone starts further back, where islands wear their names, so it begins at the island; a computer starts close.
        if width >= 761:
            # Up close the map labels each link; its card takes the whole island in.
            label = w.locator('.earth-label.idea', has_text='Why agents forget memory')
            expect(label).to_be_visible(timeout=15000)
            label.dispatch_event('click')
            card = w.locator('.earth-sheet')
            expect(card.get_by_role('button', name='Distill 2 links now')).to_be_visible()
            expect(card.get_by_role('button', name='Just this post')).to_be_visible()
            card.get_by_role('button', name='Close', exact=True).click()
            print(f'0. at {width}px, a saved link’s card offers its whole island, or just the post')
        # Zoomed out, the island wears its bubble.
        for _ in range(8): p.mouse.wheel(0, 900); p.wait_for_timeout(120)
        bubble = w.locator('.earth-label.region.isle-bubble')
        expect(bubble).to_have_count(1)
        expect(bubble).to_be_visible(timeout=15000)
        bubble.dispatch_event('click')
        isle = w.locator('.earth-sheet')
        expect(isle.locator('.earth-isle-links li')).to_have_count(2)
        expect(isle.locator('.earth-meta')).to_have_count(0)
        p.screenshot(path=f'{OUT}/island-card-{width}.png')
        print(f'1. at {width}px, the two saved links sit on one island, and its bubble lists them')

        isle.get_by_role('button', name='Distill now').click()
        d = p.locator('.many')
        expect(d.locator('.ingest-phase')).to_have_text('Just the ideas', timeout=15000)
        assert sum('SECTION 1 OF 1' in x for x in prompts) == 2, 'both posts are read'
        assert not any('comic strip a learner takes in' in x or 'diagram that draws itself' in x for x in prompts), 'no comic or video is made unasked'
        assert len(sessions(p)) == 1, 'one session is saved'
        tracks = json.loads(p.evaluate("localStorage.getItem('stepwise.v1')"))['tracks']
        originals = {t['reading']['url']: t for t in tracks if t.get('reading', {}).get('status') == 'taken'}
        assert set(originals) == set(TEXTS), 'the original links stay in Library'
        assert all(originals[u]['source'] == TEXTS[u][1] and originals[u]['reading']['manyId'] == sessions(p)[0]['id'] for u in TEXTS), 'each keeps its text, tied to the session'
        p.screenshot(path=f'{OUT}/island-distillation-{width}.png')
        print(f'2. at {width}px, taking in the island opens on one distillation, with no comic or video made, and the original links stay in Library')

        d.get_by_role('button', name='Comics or video').click()
        d.locator('.reps-option', has_text='Comic strips').click()
        expect(d.locator('.comic-panel').first).to_be_visible(timeout=15000)
        assert len(sessions(p)) == 1 and sessions(p)[0]['reading']['many']['mode'] == 'comic', 'the way is replaced on the same session'
        p.screenshot(path=f'{OUT}/island-comics-{width}.png')
        print(f'3. at {width}px, comics come only when asked for, on the same session')
        if width >= 761:
            # Return to the same island with just the second idea still to learn.
            data = json.loads(p.evaluate("localStorage.getItem('stepwise.v1')"))
            many = next(t['reading']['many'] for t in data['tracks'] if t.get('reading', {}).get('many'))
            assert len(set(x['knowledgeId'] for x in many['ideas'])) == 2
            many['checks'][0].update(introducedAt=now, due=[now + 86400000, now + 7 * 86400000])
            assert not many['checks'][1]['due'], 'an unseen idea is not scheduled'
            p.evaluate("(d) => localStorage.setItem('stepwise.v1', d)", json.dumps(data))
            p.reload()
            expect(w.locator('canvas')).to_have_count(1, timeout=20000)
            expect(w.locator('.earth-label.region')).to_have_count(1)
            expect(w.locator('.earth-label.idea')).to_have_count(4)
            w.get_by_role('button', name='Next stop').click()
            expect(isle.locator('h2')).to_have_text('Editable memory works best.')
            isle.get_by_role('button', name='Learn this idea').click()
            expect(d.locator('.ingest-ask')).to_have_text('Editable memory works best.')
            d.get_by_role('button', name='Finish').click()
            expect(d).to_have_count(0)
            data = json.loads(p.evaluate("localStorage.getItem('stepwise.v1')"))
            many = next(t['reading']['many'] for t in data['tracks'] if t.get('reading', {}).get('many'))
            assert len(many['checks'][1]['due']) == 2
            # The due location offers its check without showing the answer first.
            many['checks'][1]['due'][0] = 1
            p.evaluate("(d) => localStorage.setItem('stepwise.v1', d)", json.dumps(data))
            p.reload()
            expect(w.locator('canvas')).to_have_count(1, timeout=20000)
            w.get_by_role('button', name='Next stop').click()
            expect(w.get_by_text('Editable memory works best.')).to_have_count(0)
            expect(isle.locator('blockquote')).to_have_count(0)
            isle.get_by_role('button', name='Review this idea').click()
            expect(d.locator('.reps-prompt')).to_have_text('Check 1?')
            d.locator('.reps-option', has_text='right 1').click()
            d.get_by_role('button', name='Return to World').click()
            expect(isle.locator('h2')).to_have_text('Editable memory works best.')
            expect(isle).to_contain_text('You recalled this idea.')
            isle.get_by_text('Source passages').click()
            expect(isle.locator('blockquote')).to_contain_text('Agent memory works best when agents can edit memory notes.')
            print('4. Next stop opens the selected idea, schedules it after learning, then returns from recall with its sources')
        p.close()

    check_errors(errors)
    b.close()
