import base64, json, re
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, OUT, check_errors, route_reply, message

# Several posts at once: read in full, merged and checked against what you
# know, then played as an illustrated video (a picture and a self-drawing
# diagram per group of ideas). If no video can be made, comics come instead,
# and if those fail too, the ideas themselves. A worked example follows on its
# own page, and a recall check a day later scores the way.
POSTS = {
    'https://blog.example/forget': ('Why agents forget', 'Agents forget when their context window fills up. Old turns are dropped first, so early instructions vanish.'),
    'https://blog.example/edit': ('Editable memory', 'Memory works best when the agent can edit it. Agents forget when their context window fills up, unless they write notes.'),
    'https://blog.example/rag': ('Retrieval basics', 'Retrieval pulls stored notes back into context when they are relevant. Rereading everything is slower than retrieving.'),
}
CHECK = lambda k: {"setup": "An agent keeps notes between sessions.", "ask": f"Check {k}?", "options": [f"right {k}", f"wrong {k}"], "answer": 0}
PNG = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==')
SPACE = 'https://black-forest-labs-flux-1-schnell.hf.space'
prompts = []
mode = {'watch': True, 'comic': True, 'worked': True, 'pictures': True}
pictures = []
def llm(route):
    p = json.loads(route.request.post_data)['prompt']; prompts.append(p)
    if route_reply(p): return route.fulfill(json={'text': json.dumps(route_reply(p))})
    if 'SECTION 1 OF 1' in p:
        title = re.search(r'POST: (.*)', p).group(1)
        text = next(x for t, x in POSTS.values() if t == title)
        out = {"claims": [{"claim": s, "quote": s + '.', "kind": "mechanism", "weight": 3, "scope": ""} for s in text.rstrip('.').split('. ')]}
    elif 'Merge claims that say the same thing' in p:
        ids = re.findall(r'\[(p\d\.c0\.\d)\]', p)
        assert 'Retrieval beats rereading' in p, 'what you know is sent'
        out = {"theme": "agent memory", "ideas": [
            {"claim": "Agents forget when the context window fills.", "from": ['p0.c0.0', 'p1.c0.1'], "status": "new", "check": CHECK(0)},
            {"claim": "Editable memory works best.", "from": ['p1.c0.0'], "status": "new", "check": CHECK(1)},
            {"claim": "Rereading is slower than retrieving.", "from": ['p2.c0.1'], "status": "known", "check": CHECK(2)},
            {"claim": "Invented", "from": ['p9.c0.0'], "status": "new", "check": CHECK(3)}],
            "assumes": [{"term": "Context window", "primer": "The text a model can see at once.", "check": {"ask": "What is a context window?", "options": ["what the model sees at once", "a GPU"], "answer": 0}}]}
        assert {'p0.c0.0', 'p1.c0.1', 'p2.c0.1'} <= set(ids), ids
    elif 'Write 2 worked examples' in p:
        assert 'Rereading is slower' not in p, 'known ideas are skipped'
        out = {"examples": [] if not mode['worked'] else [
            {"setup": "A chat agent forgets the user's name after 50 turns.", "ask": "How do you fix it?", "result": "It remembers the name.", "steps": [
                {"text": "See that the context window filled and dropped early turns.", "idea": "k0"}, {"text": "Give it notes it can edit.", "idea": "k1"}]},
            {"setup": "A coding agent forgets the style guide.", "ask": "How do you fix it?", "result": "It follows the guide.", "steps": [
                {"text": "Check whether the guide fell out of context.", "idea": "k0"},
                {"text": "Save the guide in editable memory.", "idea": "k1", "options": ["Save the guide in editable memory.", "Restart the agent every hour."], "answer": 0}]}]}
    elif 'comic strip a learner takes in' in p:
        assert 'Rereading is slower' not in p, 'known ideas are skipped'
        out = {"strips": []} if not mode['comic'] else {"cast": [{"post": 0, "name": "Forgetful"}, {"post": 1, "name": "Notebook"}], "strips": [
            {"idea": "k0", "title": "Why the agent forgot", "panels": [
                {"who": "you", "says": "My agent forgot what I told it at the start.", "prop": "question", "face": "puzzled"},
                {"who": 0, "says": "Its context window filled up, so the oldest turns dropped.", "prop": "warning", "face": "worried"}],
             "guess": {"ask": "What keeps the early instructions?", "options": ["A bigger prompt", "Notes it can edit"], "answer": 1},
             "last": {"who": 1, "says": "Let it write notes it can edit, and nothing is lost.", "prop": "book", "face": "glad"}},
            {"idea": "k9", "title": "Not an idea", "panels": [], "guess": None, "last": None}]}
    elif 'diagram that draws itself while a narrator speaks' in p:
        assert 'Context window: The text a model can see at once.' in p, 'assumed terms are explained in the narration'
        out = {"scenes": []} if not mode['watch'] else {"open": "When an agent forgets, what should it keep, and where?", "close": "Let the agent write notes it can edit.", "scenes": [
            {"title": "Why early turns vanish", "picture": "A small robot watches old pages slide off a full desk.", "kind": "flow", "ideas": ["k0"], "nodes": [
                {"id": "ctx", "label": "Context window", "row": 0, "col": 0}, {"id": "full", "label": "Window fills", "row": 0, "col": 2}, {"id": "drop", "label": "Old turns dropped", "row": 1, "col": 2}],
             "edges": [{"id": "e1", "from": "ctx", "to": "full", "label": "grows"}, {"id": "e2", "from": "full", "to": "drop"}],
             "steps": [{"says": "An agent only sees what fits in its context window.", "show": ["ctx"], "idea": "k0"},
                       {"says": "As the chat grows, the window fills.", "show": ["full", "e1"]},
                       {"says": "Then the oldest turns are dropped first.", "show": ["drop", "e2"]}]}]}
    else:
        print('other model call:', p[:120].replace('\n', ' '))
        out = {}
    route.fulfill(json={'text': json.dumps(out)})

# The free picture service, answered here: a call, its event stream, the file.
def space(route):
    url = route.request.url
    if url.endswith('/gradio_api/call/infer'):
        body = json.loads(route.request.post_data)
        pictures.append(body['data'][0])
        if not mode['pictures']: return route.fulfill(status=429, body='busy')
        return route.fulfill(json={'event_id': 'ev1'}, headers={'access-control-allow-origin': '*'})
    if '/gradio_api/call/infer/' in url:
        return route.fulfill(body=f'event: complete\ndata: [{{"url": "{SPACE}/gradio_api/file=/tmp/pic.png"}}, 11]\n\n', headers={'access-control-allow-origin': '*', 'content-type': 'text/event-stream'})
    return route.fulfill(body=PNG, headers={'access-control-allow-origin': '*', 'content-type': 'image/png'})

def ingest(route):
    url = json.loads(route.request.post_data)['url']
    t, text = POSTS[url]; route.fulfill(json={'title': t, 'text': text})

SEED = {"tracks": [{"id": "known1", "kind": "reading", "objective": "u", "title": "Old post", "source": "x", "concepts": [], "log": [], "createdAt": 1,
                    "reading": {"url": "", "ideas": [{"name": "r", "takeaway": "Retrieval beats rereading", "excerpt": "e"}], "flow": [], "highlights": [], "glosses": {}, "status": "read", "goalId": None}}],
        "deleted": [], "prefs": {"at": 0}, "sync": {"version": 0, "username": None}}

def close_world(p):
    p.wait_for_timeout(500)
    btn = p.get_by_role('button', name='Close your world')
    if btn.is_visible(): btn.click()

errors = []
with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    p = b.new_page(viewport={'width': 1280, 'height': 860})
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.add_init_script("try { if (!sessionStorage.getItem('seeded')) { localStorage.clear(); localStorage.setItem('stepwise.code', 'x'); localStorage.setItem('stepwise.v1', " + json.dumps(json.dumps(SEED)) + "); sessionStorage.setItem('seeded', '1') } } catch {}")
    p.route('**/api/llm', llm); p.route('**/api/ingest', ingest); p.route(SPACE + '/**', space)
    p.goto(BASE + '/')
    close_world(p)
    p.evaluate("localStorage.setItem('stepwise.watch.voice', 'off')")

    message(p).fill(' '.join(POSTS)); message(p).press('Enter')
    d = p.locator('.many')
    expect(d.locator('.reps-kind')).to_contain_text('1 of 4')
    expect(d.locator('.comic-title')).to_have_text('3 posts')
    expect(d.locator('.watch-says')).to_have_text('When an agent forgets, what should it keep, and where?')
    p.set_viewport_size({'width': 390, 'height': 844}); p.wait_for_timeout(1500)
    d.locator('.reps-card.watch').screenshot(path=f'{OUT}/many-open.png')
    print('DEBUG tall:', p.evaluate("""() => [...document.querySelectorAll('.reps-card.watch *')].map(e => { const r = e.getBoundingClientRect(); return [e.tagName + '.' + (e.getAttribute('class') || '') + (e.getAttribute('aria-label') ? '[' + e.getAttribute('aria-label') + ']' : ''), Math.round(r.width), Math.round(r.height)] }).filter(x => x[2] > 150)"""))
    p.set_viewport_size({'width': 1280, 'height': 860})
    expect(d.locator('.reps-option')).to_have_count(0)
    assert sum('SECTION 1 OF 1' in x for x in prompts) == 3
    expect(d.locator('.watch-pic img')).to_have_count(1)
    assert pictures and pictures[0].startswith('A small robot watches old pages slide off a full desk.') and 'No text' in pictures[0], pictures
    print('1. three links go straight to an illustrated video: no questions first, every post read in full, and a picture drawn for the scene')
    d.get_by_role('button', name='Play from the start').click()
    expect(d.locator('.reps-kind')).to_contain_text('Step 1 of 3', timeout=8000)
    expect(d.locator('.comic-title')).to_have_text('Why early turns vanish')
    expect(d.locator('.dia-node')).to_have_count(1)
    expect(d.locator('.watch-says')).to_have_text('An agent only sees what fits in its context window.')
    expect(d.get_by_label('Voice')).not_to_be_checked()
    expect(d.locator('.reps-kind')).to_contain_text('Step 2 of 3', timeout=8000)
    expect(d.locator('.dia-node')).to_have_count(2)
    expect(d.locator('.dia-edge')).to_have_count(1)
    d.get_by_role('button', name='Pause').click()
    d.get_by_role('button', name='Next', exact=True).click()
    expect(d.locator('.dia-node')).to_have_count(3)
    expect(d.locator('.dia-part.new .dia-label')).to_have_text('Old turns dropped')
    d.get_by_text('Where this comes from').click()
    expect(d.locator('.comic-src .many-quote cite')).to_have_text(['Why agents forget', 'Editable memory'])
    p.set_viewport_size({'width': 390, 'height': 844}); p.wait_for_timeout(1500)
    p.screenshot(path=f'{OUT}/many-watch.png')
    d.locator('.reps-card.watch').screenshot(path=f'{OUT}/many-watchcard.png')
    p.set_viewport_size({'width': 1280, 'height': 860})
    d.get_by_role('button', name='Back').click()
    expect(d.locator('.reps-kind')).to_contain_text('Step 2 of 3')
    d.get_by_role('button', name='Next', exact=True).click()
    d.get_by_role('button', name='Next', exact=True).click()
    expect(d.locator('.comic-title')).to_have_text('One more idea')
    expect(d.locator('.ingest-ask')).to_have_text('Editable memory works best.')
    d.get_by_role('button', name='Next', exact=True).click()
    expect(d.locator('.comic-title')).to_have_text('The one thing to keep')
    expect(d.locator('.watch-says')).to_have_text('Let the agent write notes it can edit.')
    print('2. the video plays on its own and can be paused, stepped and rewound; it ends on the one thing to keep')

    d.get_by_role('button', name='Finish').click()
    ws = lambda: p.locator('.ws.open')
    expect(ws()).to_have_count(1, timeout=10000)
    expect(ws()).to_contain_text("A chat agent forgets the user's name after 50 turns.")
    expect(ws().get_by_label('Current step')).to_be_visible()
    expect(p.locator('.many')).to_have_count(0)
    p.set_viewport_size({'width': 390, 'height': 844}); p.wait_for_timeout(1500)
    p.screenshot(path=f'{OUT}/many-practice.png')
    p.set_viewport_size({'width': 1280, 'height': 860})
    data = json.loads(p.evaluate("localStorage.getItem('stepwise.v1')"))
    climb = next(t for t in data['tracks'] if t['title'] == 'Practice: 3 posts: agent memory')
    ids = [c['id'] for c in climb['concepts']]
    assert len(ids) == 2 and all(re.fullmatch(r'[a-z0-9]{8}-example-\d', i) for i in ids) and climb['seeded'][ids[0]]['steps'][0]['hint'].startswith('The idea behind this step:'), climb
    print('3. then the worked examples open as a practice climb in the workspace, with the chat beside it')

    ws().get_by_role('button', name='Back', exact=True).click()
    side = p.locator('.side-read', has_text='3 posts: agent memory')
    if not side.is_visible(): p.get_by_role('button', name='Goals', exact=True).click()
    side.locator('.side-read-open').click()
    d = p.locator('.many')
    expect(d.locator('.reps-score')).to_have_text('2 new ideas')
    expect(d.get_by_text('Skipped 1 you already knew.')).to_be_visible()
    expect(d.locator('.many-scenes figure')).to_have_count(1)
    expect(d.locator('.many-scenes .many-scene-pic')).to_have_count(1)
    expect(d.locator('.many-scenes .dia-node')).to_have_count(3)
    expect(d.get_by_text('Your recall check on these is due in 1 day.')).to_be_visible()
    p.set_viewport_size({'width': 390, 'height': 844}); p.wait_for_timeout(1500)
    p.screenshot(path=f'{OUT}/many-done.png', full_page=True)
    p.set_viewport_size({'width': 1280, 'height': 860})
    d.get_by_role('button', name='Open the practice').click()
    expect(ws()).to_have_count(1)
    data = json.loads(p.evaluate("localStorage.getItem('stepwise.v1')"))
    assert sum(t['title'].startswith('Practice: ') for t in data['tracks']) == 1, 'the practice opens again rather than being made twice'
    ws().get_by_role('button', name='Back', exact=True).click()
    print('4. the summary is the pictures and finished diagrams; the practice opens again from it')

    data = json.loads(p.evaluate("localStorage.getItem('stepwise.v1')"))
    s = next(t for t in data['tracks'] if t.get('reading', {}).get('many'))
    many = s['reading']['many']
    assert s['title'] == '3 posts: agent memory' and [c['idea'] for c in many['checks']] == ['k0', 'k1']
    assert many['mode'] == 'watch' and many['work']['pictures'][0].startswith('data:image/jpeg'), 'the picture is kept with the session'
    for c in many['checks']: c['due'][0] = 1
    p.evaluate("(d) => localStorage.setItem('stepwise.v1', d)", json.dumps(data))
    p.reload()
    close_world(p)
    expect(p.get_by_text('Your recall check on “3 posts: agent memory” is due.')).to_be_visible()
    side = p.locator('.side-read', has_text='3 posts: agent memory')
    if not side.is_visible(): p.get_by_role('button', name='Goals', exact=True).click()
    expect(side).to_contain_text('Check due')
    side.locator('.side-read-open').click()
    d = p.locator('.many')
    expect(d.locator('.reps-kind')).to_contain_text('Recall check 1 of 2')
    expect(d.locator('.reps-prompt')).to_have_text('Check 0?')
    d.locator('.reps-option', has_text='right 0').click(); d.get_by_role('button', name='Next').click()
    d.locator('.reps-option', has_text='wrong 1').click(); d.get_by_role('button', name='See results').click()
    expect(d.locator('.many-stats tbody tr')).to_have_count(1)
    expect(d.locator('.many-stats tbody tr')).to_contain_text('Illustrated video')
    expect(d.locator('.many-stats tbody tr')).to_contain_text('50%')
    d.get_by_role('button', name='Done').click()
    print('5. a day later: the recall check, and the video gets its score')

    mode['watch'] = False
    message(p).fill(' '.join(POSTS)); message(p).press('Enter')
    d = p.locator('.many')
    expect(d.locator('.many-instead')).to_have_text('Couldn’t make a video from these posts, so here they are as comic strips.')
    expect(d.locator('.comic-title')).to_have_text('Why the agent forgot')
    expect(d.locator('.comic-panel')).to_have_count(2)
    expect(d.locator('.comic-fig figcaption')).to_have_text(['You', 'Forgetful'])
    expect(d.get_by_text('Let it write notes it can edit')).to_have_count(0)
    d.locator('.reps-option', has_text='A bigger prompt').click()
    expect(d.locator('.comic-panel')).to_have_count(3)
    expect(d.locator('.many-score')).to_have_text('Not quite: Notes it can edit.')
    d.get_by_text('Where this comes from').click()
    expect(d.locator('.comic-src .many-quote cite')).to_have_text(['Why agents forget', 'Editable memory'])
    p.set_viewport_size({'width': 390, 'height': 844}); p.wait_for_timeout(1500)
    p.screenshot(path=f'{OUT}/many-comic.png')
    p.set_viewport_size({'width': 1280, 'height': 860})
    d.get_by_role('button', name='Next').click()
    expect(d.locator('.reps-kind')).to_contain_text('No comic for this one')
    print('DEBUG before finish:', p.evaluate('location.pathname'), 'earth:', p.locator('.earth').count())
    d.get_by_role('button', name='Finish').click()
    for _ in range(30):
        print('DEBUG t:', p.evaluate('location.pathname'), 'ws:', ws().count(), 'wsany:', p.locator('.ws').count(), 'earth:', p.locator('.earth').count(), 'many:', p.locator('.many').count())
        p.wait_for_timeout(100)
    expect(ws()).to_have_count(1, timeout=10000)
    p.evaluate("window.__m = 0; new MutationObserver((l) => { window.__m += l.length }).observe(document.body, { childList: true, subtree: true })")
    p.wait_for_timeout(3000)
    print('DEBUG mutations in 3s:', p.evaluate('window.__m'), 'ws:', ws().count(), 'busy:', p.locator('[role=status]').all_inner_texts()[:5])
    print('DEBUG body:', p.locator('body').inner_text()[:1200].replace('\n', ' | '))
    print('DEBUG errors:', errors)
    ws().get_by_role('button', name='Back', exact=True).click()
    print('6. when no video can be made, the screen says so and comics come instead, with the practice after')

    mode['comic'] = False; mode['worked'] = False
    message(p).fill(' '.join(POSTS)); message(p).press('Enter')
    d = p.locator('.many')
    expect(d.locator('.many-instead')).to_have_text('Couldn’t make a video or comics from these posts, so here are the ideas themselves.')
    expect(d.locator('.reps-kind')).to_contain_text('Idea 1 of 2')
    d.get_by_role('button', name='Next idea').click()
    d.get_by_role('button', name='Finish').click()
    expect(d.get_by_text('Couldn’t write a worked example from these posts.')).to_be_visible()
    d.get_by_role('button', name='Skip to the summary').click()
    expect(d.locator('.reps-score')).to_have_text('2 new ideas')
    d.get_by_role('button', name='Done').click()
    print('7. when comics fail too, the plain ideas come instead; a worked example that can’t be written says so and can be skipped')

    mode.update({'watch': True, 'comic': True, 'worked': True, 'pictures': False})
    message(p).fill(' '.join(POSTS)); message(p).press('Enter')
    d = p.locator('.many')
    expect(d.get_by_text('Pictures couldn’t be drawn: The free picture service has used up its free pictures for now. The diagrams and the voice carry the ideas.')).to_be_visible()
    expect(d.locator('.watch-pic')).to_have_count(0)
    d.get_by_role('button', name='Next', exact=True).click()
    expect(d.locator('.dia-node')).to_have_count(1)
    mode['pictures'] = True
    d.get_by_role('button', name='Try the pictures again').click()
    expect(d.locator('.watch-pic img')).to_have_count(1)
    print('8. when the free picture service is busy, the video says so and plays on with its diagrams; the pictures can be tried again')
    p.get_by_role('button', name='Stop').click()


    check_errors(errors)
    b.close()
