import json, re
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, OUT, check_errors, route_reply, message

# Several posts at once: read in full, merged and checked against what you
# know, then opened as a chapter with optional video (a Markdown diagram that draws
# itself per group of ideas, no generated photos). If no video can be made, comics come instead,
# and if those fail too, the ideas themselves. A worked example follows on its
# own page, and a recall check a day later scores the way.
POSTS = {
    'https://blog.example/forget': ('Why agents forget', 'Agents forget when their context window fills up. Old turns are dropped first, so early instructions vanish.'),
    'https://blog.example/edit': ('Editable memory', 'Memory works best when the agent can edit it. Agents forget when their context window fills up, unless they write notes.'),
    'https://blog.example/rag': ('Retrieval basics', 'Retrieval pulls stored notes back into context when they are relevant. Rereading everything is slower than retrieving.'),
}
CHECK = lambda k: {"setup": "An agent keeps notes between sessions.", "ask": f"Check {k}?", "options": [f"right {k}", f"wrong {k}"], "answer": 0}
prompts = []
mode = {'watch': True, 'comic': True, 'worked': True, 'hold': True}
held = []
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
        # The first merge waits, so the test can see the run's steps and time left.
        if mode['hold']:
            mode['hold'] = False
            return held.append((route, out))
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
        assert '"picture"' not in p and '"canvas"' in p, 'scenes ask for Markdown, never a photo'
        out = {"scenes": []} if not mode['watch'] else {"open": "When an agent forgets, what should it keep, and where?", "close": "Let the agent write notes it can edit.", "scenes": [
            {"title": "Why **early** turns vanish", "canvas": "| Kept | Dropped |\n|---|---|\n| new turns | old turns |", "kind": "flow", "ideas": ["k0"], "nodes": [
                {"id": "ctx", "label": "Context window", "row": 0, "col": 0}, {"id": "full", "label": "Window fills", "row": 0, "col": 2}, {"id": "drop", "label": "**Old turns** dropped", "row": 1, "col": 2}],
             "edges": [{"id": "e1", "from": "ctx", "to": "full", "label": "grows"}, {"id": "e2", "from": "full", "to": "drop"}],
             "steps": [{"says": "An agent only sees what fits in its context window.", "show": ["ctx"], "idea": "k0"},
                       {"says": "As the chat grows, the window fills.", "show": ["full", "e1"]},
                       {"says": "Then the oldest turns are dropped first.", "show": ["drop", "e2"]}]}]}
    else:
        print('other model call:', p[:120].replace('\n', ' '))
        out = {}
    route.fulfill(json={'text': json.dumps(out)})

def ingest(route):
    url = json.loads(route.request.post_data)['url']
    t, text = POSTS[url]; route.fulfill(json={'title': t, 'text': text})

SEED = {"tracks": [{"id": "known1", "objective": "u", "title": "Old post", "source": "x", "concepts": [
                        {"id": "retrieval", "name": "Retrieval", "summary": "Retrieval beats rereading", "type": "absorb", "prereqs": [], "pL": 0.9, "attempts": 2, "review": None}], "log": [], "createdAt": 1,
                    "reading": {"url": "", "ideas": [{"name": "r", "takeaway": "Retrieval beats rereading", "excerpt": "e"}], "flow": [], "highlights": [], "glosses": {}, "status": "remembered", "goalId": None}}],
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
    p.route('**/api/llm', llm); p.route('**/api/ingest', ingest)
    p.goto(BASE + '/')
    close_world(p)
    p.evaluate("localStorage.setItem('stepwise.watch.voice', 'off')")

    message(p).fill(' '.join(POSTS)); message(p).press('Enter')
    d = p.locator('.many')
    for _ in range(100):
        if held: break
        p.wait_for_timeout(100)
    assert held, 'the merge was asked for'
    steps = d.locator('.many-progress li')
    expect(steps).to_have_count(2)
    expect(steps.nth(0)).to_have_class('done')
    expect(steps.nth(0)).to_have_text('Read 3 posts (3 of 3)')
    expect(steps.nth(1)).to_have_class('now')
    expect(steps.nth(1)).to_have_attribute('aria-current', 'step')
    expect(d.locator('.many-eta')).to_have_text(re.compile(r'^About \d+ (seconds|minutes?) left$'))
    p.set_viewport_size({'width': 390, 'height': 844})
    p.wait_for_timeout(400)  # the dialog fades in again when the layout switches to the phone's
    p.screenshot(path=f'{OUT}/many-progress.png')
    p.set_viewport_size({'width': 1280, 'height': 860})
    p.wait_for_timeout(400)
    p.screenshot(path=f'{OUT}/many-progress-computer.png')
    route, out = held.pop()
    route.fulfill(json={'text': json.dumps(out)})
    def play_video():
        expect(d.locator('.skim-head h1')).to_have_text('Agent memory')
        expect(d.locator('.chapter-idea')).to_have_count(2)
        d.get_by_role('button', name='Comics or video').click()
        d.locator('.many-mode', has_text='Illustrated video').click()
    expect(d.locator('.reader-map-node')).to_have_count(2)
    d.locator('.reader-map-node').last.click()
    d.locator('.chapter-idea').last.locator('summary').first.click()
    expect(d.locator('.chapter-idea').last.locator('blockquote').last).to_be_visible()
    play_video()
    print('0. the chapter opens first, with a topic map and source passages')
    expect(d.locator('.watch-doc h2')).to_have_text('Agent memory')
    expect(d.locator('.watch-doc').first).to_contain_text('When an agent forgets, what should it keep, and where?')
    expect(d.locator('.reps-option')).to_have_count(0)
    expect(d.locator('.reps-kind')).to_have_count(0)
    expect(d.locator('img')).to_have_count(0)
    expect(d.get_by_role('button', name=re.compile('^Play'))).to_have_count(1)
    assert sum('SECTION 1 OF 1' in x for x in prompts) == 3
    print('1. three links open an optional video titled by its theme: no questions first, every post read in full, one Play, no photos')
    eta = json.loads(p.evaluate("localStorage.getItem('stepwise.eta')") or '{}')
    assert {'read', 'merge', 'watch'} <= set(eta) and all(len(v) == 1 and v[0] > 0 for v in eta.values()), eta
    print('1b. each step of making the video is timed, so the next run can say how long is left')
    generated = json.loads(p.evaluate("localStorage.getItem('stepwise.v1')"))
    pending = next(t['reading']['many'] for t in generated['tracks'] if t.get('reading', {}).get('many'))
    assert all(not c['due'] for c in pending['checks']), 'generation does not schedule recall'
    nodes = d.locator('.watch-doc svg g.node')
    d.get_by_role('button', name='Play').click()
    expect(d.locator('.watch-doc').first).to_contain_text('An agent only sees what fits in its context window.', timeout=8000)
    expect(d.locator('.watch-doc h2')).to_have_text('Why early turns vanish')
    expect(d.locator('.watch-doc h2 strong')).to_have_text('early')
    expect(nodes).to_have_count(1, timeout=8000)
    expect(d.locator('.watch-doc table')).to_contain_text('Dropped')
    expect(d.get_by_label('Voice')).not_to_be_checked()
    expect(d.locator('.watch-doc').first).to_contain_text('As the chat grows, the window fills.', timeout=8000)
    expect(nodes).to_have_count(2)
    expect(d.locator('.watch-doc svg')).to_contain_text('grows')
    d.get_by_role('button', name='Pause').click()
    d.get_by_role('button', name='Next', exact=True).click()
    expect(nodes).to_have_count(3)
    expect(d.locator('.watch-doc svg')).to_contain_text(re.compile(r'Old turns\s*dropped'))
    expect(d.locator('.watch-doc svg')).not_to_contain_text('**')
    assert d.locator('.watch-doc svg').evaluate("s => [...s.querySelectorAll('*')].some((e) => e.textContent.trim() === 'Old turns' && (getComputedStyle(e).fontWeight >= 600 || e.getAttribute('font-weight') === 'bold'))"), 'a bold label renders bold'
    expect(d.get_by_text('Drawing the diagram')).not_to_be_visible()
    d.get_by_text('Where this comes from').click()
    expect(d.locator('.comic-src .many-quote cite')).to_have_text(['Why agents forget', 'Editable memory'])
    p.set_viewport_size({'width': 390, 'height': 844})
    p.wait_for_timeout(400)  # the dialog fades in again when the layout switches to the phone's
    p.screenshot(path=f'{OUT}/many-watch.png')
    p.set_viewport_size({'width': 1280, 'height': 860})
    p.wait_for_timeout(400)
    p.screenshot(path=f'{OUT}/many-watch-computer.png')
    d.get_by_role('button', name='Back').click()
    expect(d.locator('.watch-doc').first).to_contain_text('As the chat grows, the window fills.')
    expect(d.locator('.watch-doc').first).not_to_contain_text('Then the oldest turns')
    d.get_by_role('button', name='Next', exact=True).click()
    d.get_by_role('button', name='Next', exact=True).click()
    expect(d.locator('.watch-doc h2')).to_have_text('One more idea')
    expect(d.locator('.watch-doc')).to_contain_text('Editable memory works best.')
    d.get_by_role('button', name='Next', exact=True).click()
    expect(d.locator('.watch-doc h2')).to_have_text('The one thing to keep')
    expect(d.locator('.watch-doc').first).to_contain_text('Let the agent write notes it can edit.')
    print('2. the video plays on its own and can be paused, stepped and rewound; it ends on the one thing to keep')

    d.get_by_role('button', name='Finish').click()
    ws = lambda: p.locator('.ws.open')
    expect(ws()).to_have_count(1, timeout=10000)
    expect(ws()).to_contain_text("A chat agent forgets the user's name after 50 turns.")
    expect(ws().get_by_label('Current step')).to_be_visible()
    expect(p.locator('.many')).to_have_count(0)
    p.set_viewport_size({'width': 390, 'height': 844})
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
    expect(d.locator('.chapter-count')).to_have_text('2 new ideas')
    expect(d.get_by_text('Skipped 1 you already knew.')).to_be_visible()
    d.get_by_text('Illustrated diagrams').click()
    expect(d.locator('.many-scenes .watch-doc')).to_have_count(1)
    expect(d.locator('.many-scenes img')).to_have_count(0)
    expect(d.locator('.many-scenes svg g.node')).to_have_count(3)
    expect(d.locator('.many-scenes table')).to_contain_text('old turns')
    expect(d.get_by_text('Your recall check on these is due in 1 day.')).to_be_visible()
    p.screenshot(path=f'{OUT}/many-done.png')
    d.get_by_role('button', name='Open the practice').click()
    expect(ws()).to_have_count(1)
    data = json.loads(p.evaluate("localStorage.getItem('stepwise.v1')"))
    assert sum(t['title'].startswith('Practice: ') for t in data['tracks']) == 1, 'the practice opens again rather than being made twice'
    ws().get_by_role('button', name='Back', exact=True).click()
    print('4. the summary is the finished diagrams and their tables; the practice opens again from it')

    data = json.loads(p.evaluate("localStorage.getItem('stepwise.v1')"))
    s = next(t for t in data['tracks'] if t.get('reading', {}).get('many'))
    many = s['reading']['many']
    assert s['title'] == '3 posts: agent memory' and [c['idea'] for c in many['checks']] == ['k0', 'k1']
    assert many['mode'] == 'watch' and 'pictures' not in many['work'], 'no pictures are made or kept'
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
    play_video()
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
    p.set_viewport_size({'width': 390, 'height': 844})
    p.screenshot(path=f'{OUT}/many-comic.png')
    p.set_viewport_size({'width': 1280, 'height': 860})
    d.get_by_role('button', name='Next').click()
    expect(d.locator('.reps-kind')).to_contain_text('No comic for this one')
    d.get_by_role('button', name='Finish').click()
    expect(ws()).to_have_count(1, timeout=10000)
    ws().get_by_role('button', name='Back', exact=True).click()
    print('6. when no video can be made, the screen says so and comics come instead, with the practice after')

    mode['comic'] = False; mode['worked'] = False
    message(p).fill(' '.join(POSTS)); message(p).press('Enter')
    d = p.locator('.many')
    play_video()
    expect(d.locator('.many-instead')).to_have_text('Couldn’t make a video or comics from these posts, so here are the ideas themselves.')
    expect(d.locator('.reps-kind')).to_contain_text('Idea 1 of 2')
    d.get_by_role('button', name='Next idea').click()
    d.get_by_role('button', name='Finish').click()
    expect(d.get_by_text('Couldn’t write a worked example from these posts.')).to_be_visible()
    d.get_by_role('button', name='Skip to the summary').click()
    expect(d.locator('.chapter-count')).to_have_text('2 new ideas')
    d.get_by_role('button', name='Done').click()
    print('7. when comics fail too, the plain ideas come instead; a worked example that can’t be written says so and can be skipped')

    mode['hold'] = True
    before = sum(1 for t in json.loads(p.evaluate("localStorage.getItem('stepwise.v1')"))['tracks'] if t.get('reading', {}).get('many'))
    message(p).fill(' '.join(POSTS)); message(p).press('Enter')
    d = p.locator('.many')
    for _ in range(100):
        if held: break
        p.wait_for_timeout(100)
    assert held, 'the merge was asked for'
    one = d.get_by_role('button', name='One post at a time')
    ink2 = p.evaluate("() => { const e = document.createElement('i'); e.style.color = 'var(--ink-2)'; document.body.append(e); const c = getComputedStyle(e).color; e.remove(); return c }")
    assert one.evaluate("e => getComputedStyle(e).color") == ink2, 'the other way is plain grey words, not the accent'
    expect(d.get_by_role('button', name='Close')).to_have_count(0)
    d.get_by_role('button', name='Cancel').click()
    expect(p.locator('.many')).to_have_count(0)
    route, out = held.pop()
    try: route.fulfill(json={'text': json.dumps(out)})
    except Exception: pass
    p.wait_for_timeout(1500)
    after = sum(1 for t in json.loads(p.evaluate("localStorage.getItem('stepwise.v1')"))['tracks'] if t.get('reading', {}).get('many'))
    assert after == before, f'a cancelled run saves nothing ({before} then {after})'
    expect(p.locator('.many')).to_have_count(0)
    print('8. Cancel stops the run for real: the screen closes and nothing half-made is saved')

    check_errors(errors)
    b.close()
