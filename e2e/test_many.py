import json, re
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, OUT, check_errors, route_reply, message

# Several posts at once: read in full, merged, checked against what you know,
# taught one of four ways, then a recall check a day later compares the ways.
POSTS = {
    'https://blog.example/forget': ('Why agents forget', 'Agents forget when their context window fills up. Old turns are dropped first, so early instructions vanish.'),
    'https://blog.example/edit': ('Editable memory', 'Memory works best when the agent can edit it. Agents forget when their context window fills up, unless they write notes.'),
    'https://blog.example/rag': ('Retrieval basics', 'Retrieval pulls stored notes back into context when they are relevant. Rereading everything is slower than retrieving.'),
}
CHECK = lambda k: {"setup": "An agent keeps notes between sessions.", "ask": f"Check {k}?", "options": [f"right {k}", f"wrong {k}"], "answer": 0}
prompts = []
watch_ok = [False]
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
            "assumes": [{"term": "Context window", "primer": "The text a model can see at once.", "check": {"ask": "What is a context window?", "options": ["what the model sees at once", "a GPU"], "answer": 0}},
                        {"term": "Embedding", "primer": "A list of numbers that stands for a piece of text.", "check": {"ask": "What is an embedding?", "options": ["numbers for text", "a database"], "answer": 0}}]}
        assert {'p0.c0.0', 'p1.c0.1', 'p2.c0.1'} <= set(ids), ids
    elif 'bets on as true or false' in p:
        assert 'Rereading is slower' not in p, 'known ideas are skipped'
        out = {"bets": [{"idea": "k0", "statement": "Agents always forget everything after one session.", "true": False, "why": "Only when the context fills."},
                        {"idea": "k1", "statement": "Memory the agent can edit works best.", "true": True, "why": "The post says so."}]}
    elif 'Write 2 worked examples' in p:
        out = {"examples": [
            {"setup": "A chat agent forgets the user's name after 50 turns.", "ask": "How do you fix it?", "result": "It remembers the name.", "steps": [
                {"text": "See that the context window filled and dropped early turns.", "idea": "k0"}, {"text": "Give it notes it can edit.", "idea": "k1"}]},
            {"setup": "A coding agent forgets the style guide.", "ask": "How do you fix it?", "result": "It follows the guide.", "steps": [
                {"text": "Check whether the guide fell out of context.", "idea": "k0"},
                {"text": "Save the guide in editable memory.", "idea": "k1", "options": ["Save the guide in editable memory.", "Restart the agent every hour."], "answer": 0}]}]}
    elif 'Write 2 or 3 concrete problems' in p:
        out = {"problems": [{"setup": "Your support agent loses the user's name after 50 turns.", "ask": "What would you change?", "points": [{"idea": "k0", "point": "The context fills, so early turns drop."}, {"idea": "k1", "point": "Let it write editable notes."}]}]}
    elif 'comic strip a learner takes in' in p:
        assert 'Rereading is slower' not in p, 'known ideas are skipped'
        out = {"cast": [{"post": 0, "name": "Forgetful"}, {"post": 1, "name": "Notebook"}], "strips": [
            {"idea": "k0", "title": "Why the agent forgot", "panels": [
                {"who": "you", "says": "My agent forgot what I told it at the start.", "prop": "question", "face": "puzzled"},
                {"who": 0, "says": "Its context window filled up, so the oldest turns dropped.", "prop": "warning", "face": "worried"}],
             "guess": {"ask": "What keeps the early instructions?", "options": ["A bigger prompt", "Notes it can edit"], "answer": 1},
             "last": {"who": 1, "says": "Let it write notes it can edit, and nothing is lost.", "prop": "book", "face": "glad"}},
            {"idea": "k9", "title": "Not an idea", "panels": [], "guess": None, "last": None}]}
    elif 'diagram that draws itself while a narrator speaks' in p and not watch_ok[0]:
        out = {"scenes": []}
    elif 'diagram that draws itself while a narrator speaks' in p:
        assert 'Context window: The text a model can see at once.' in p, 'assumed terms are explained in the narration'
        out = {"scenes": [
            {"title": "Why early turns vanish", "kind": "flow", "ideas": ["k0"], "nodes": [
                {"id": "ctx", "label": "Context window", "row": 0, "col": 0}, {"id": "full", "label": "Window fills", "row": 0, "col": 2}, {"id": "drop", "label": "Old turns dropped", "row": 1, "col": 2}],
             "edges": [{"id": "e1", "from": "ctx", "to": "full", "label": "grows"}, {"id": "e2", "from": "full", "to": "drop"}],
             "steps": [{"says": "An agent only sees what fits in its context window.", "show": ["ctx"], "idea": "k0"},
                       {"says": "As the chat grows, the window fills.", "show": ["full", "e1"]},
                       {"says": "Then the oldest turns are dropped first.", "show": ["drop", "e2"]}]}]}
    elif 'A GOOD ANSWER MAKES THESE POINTS' in p:
        out = {"points": [{"hit": True, "note": "You saw the context limit."}, {"hit": False, "note": "No notes the agent can edit."}]}
    else:
        raise AssertionError(p[:300])
    route.fulfill(json={'text': json.dumps(out)})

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
    p.route('**/api/llm', llm); p.route('**/api/ingest', ingest)
    p.goto(BASE + '/')
    close_world(p)
    message(p).fill(' '.join(POSTS)); message(p).press('Enter')
    d = p.locator('.many')
    expect(d.get_by_text('Couldn’t draw diagrams from these posts. Try another way.')).to_be_visible()
    d.get_by_role('button', name='Pick another way').click()
    d = p.locator('.many')
    expect(d.locator('.reps-kind')).to_contain_text('Before you start: 1 of 2')
    expect(d.locator('.ingest-ask')).to_have_text('Context window')
    d.locator('.reps-option', has_text='what the model sees at once').click()
    expect(d.get_by_text('You know this one.')).to_be_visible()
    d.get_by_role('button', name='Next term').click()
    d.locator('.reps-option', has_text='I don’t know this').click()
    expect(d.get_by_text('A list of numbers that stands for a piece of text.')).to_be_visible()
    d.get_by_role('button', name='Choose how to take them in').click()
    print('0. before choosing: a quick check on the terms the posts assume, with a primer for the one you didn’t know')
    expect(d.get_by_role('heading', name='How do you want to take these in?')).to_be_visible()
    expect(d.locator('.many-mode')).to_have_count(7)
    expect(d.locator('.many-mode.suggested')).to_contain_text('Problem first')
    expect(d.get_by_text('You know the background')).to_be_visible()
    p.screenshot(path=f'{OUT}/many-pick.png')
    print('1. three links: pick a way to take them in; knowing the background, a work-it-out way is suggested')

    d.locator('.many-mode', has_text='Confidence bets').click()
    expect(d.locator('.ingest-ask')).to_have_text('Agents always forget everything after one session.')
    assert sum('SECTION 1 OF 1' in x for x in prompts) == 3
    print('2. every post is read in full, merged, and what you already know is left out; an idea shows a quote from each post it comes from')
    d.get_by_role('button', name='True, sure').click()
    expect(d.locator('.reps-card.wrong')).to_be_visible()
    expect(d.get_by_text('You were sure, so this one comes back first')).to_be_visible()
    expect(d.locator('.many-quote cite')).to_have_text(['Why agents forget', 'Editable memory'])
    d.get_by_role('button', name='Next bet').click()
    p.keyboard.press('2')
    expect(d.locator('.reps-card.right')).to_be_visible()
    d.get_by_role('button', name='Finish').click()
    expect(d.locator('.reps-score')).to_have_text('2 new ideas')
    expect(d.get_by_text('Skipped 1 you already knew.')).to_be_visible()
    expect(d.get_by_text('Your recall check on these is due in 1 day.')).to_be_visible()
    p.screenshot(path=f'{OUT}/many-done.png')
    d.get_by_role('button', name='Done').click()
    print('3. confidence bets: an overstated claim caught, the source quote shown, a check due tomorrow')

    data = json.loads(p.evaluate("localStorage.getItem('stepwise.v1')"))
    s = next(t for t in data['tracks'] if t.get('reading', {}).get('many'))
    assert s['title'] == '3 posts: agent memory' and [c['idea'] for c in s['reading']['many']['checks']] == ['k0', 'k1']
    for c in s['reading']['many']['checks']: c['due'][0] = 1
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
    expect(d.locator('.many-stats tbody tr')).to_contain_text('50%')
    d.get_by_role('button', name='Done').click()
    print('4. a day later: the recall check, confident miss first, and the way it was taught gets its score')

    def background(known):
        for k, opt in enumerate(known):
            d.locator('.reps-option', has_text=opt).click()
            d.get_by_role('button', name='Next term' if k == 0 else 'Choose how to take them in').click()

    message(p).fill(' '.join(POSTS)); message(p).press('Enter')
    d = p.locator('.many')
    expect(d.get_by_text('Couldn’t draw diagrams from these posts. Try another way.')).to_be_visible()
    d.get_by_role('button', name='Pick another way').click()
    d = p.locator('.many')
    background(['I don’t know this', 'I don’t know this'])
    expect(d.locator('.many-mode.suggested')).to_contain_text('Worked example')
    expect(d.get_by_text('This topic looks new to you')).to_be_visible()
    expect(d.locator('.many-stats')).to_contain_text('Confidence bets')
    d.locator('.many-mode', has_text='Worked example').click()
    expect(d.locator('.reps-kind')).to_contain_text('Watch it worked out')
    d.get_by_role('button', name='Next step').click()
    d.get_by_role('button', name='Next example').click()
    d.get_by_role('button', name='Next step').click()
    expect(d.get_by_text('What’s the next step?')).to_be_visible()
    d.locator('.reps-option', has_text='Restart the agent every hour.').click()
    expect(d.locator('.many-steps .why', has_text='Save the guide in editable memory.')).to_be_visible()
    d.get_by_role('button', name='Finish').click()
    expect(d.locator('.reps-score')).to_have_text('2 new ideas')
    d.get_by_role('button', name='Done').click()
    print('5. a new topic: guided worked examples are suggested; you watch one solved, then finish the next yourself')

    message(p).fill(' '.join(POSTS)); message(p).press('Enter')
    d = p.locator('.many')
    expect(d.get_by_text('Couldn’t draw diagrams from these posts. Try another way.')).to_be_visible()
    d.get_by_role('button', name='Pick another way').click()
    d = p.locator('.many')
    background(['what the model sees at once', 'numbers for text'])
    expect(d.locator('.many-mode.suggested')).to_contain_text('Problem first')
    d.locator('.many-mode', has_text='Problem first').click()
    expect(d.locator('.q-setup')).to_have_text("Your support agent loses the user's name after 50 turns.")
    d.get_by_label('Your answer').fill('Its context fills up so old turns drop.')
    d.get_by_role('button', name='Check my answer').click()
    expect(d.locator('.many-score')).to_have_text('You had 1 of 2 points the posts make.')
    expect(d.locator('.many-points li.miss .many-quote')).to_have_count(1)
    p.screenshot(path=f'{OUT}/many-problem.png')
    print('6. problem first: you try before seeing anything, then see the points you missed with their quotes')
    d.get_by_role('button', name='Finish').click()
    d.get_by_role('button', name='Done').click()

    message(p).fill(' '.join(POSTS)); message(p).press('Enter')
    d = p.locator('.many')
    expect(d.get_by_text('Couldn’t draw diagrams from these posts. Try another way.')).to_be_visible()
    d.get_by_role('button', name='Pick another way').click()
    d = p.locator('.many')
    background(['what the model sees at once', 'numbers for text'])
    d.locator('.many-mode', has_text='Comic strips').click()
    expect(d.locator('.comic-title')).to_have_text('Why the agent forgot')
    expect(d.locator('.comic-panel')).to_have_count(2)
    expect(d.locator('.comic-fig figcaption')).to_have_text(['You', 'Forgetful'])
    expect(d.locator('.comic-bubble').nth(1)).to_have_text('Its context window filled up, so the oldest turns dropped.')
    expect(d.get_by_text('Let it write notes it can edit')).to_have_count(0)
    d.locator('.reps-option', has_text='A bigger prompt').click()
    expect(d.locator('.comic-panel')).to_have_count(3)
    expect(d.locator('.comic-fig figcaption').nth(2)).to_have_text('Notebook')
    expect(d.locator('.many-score')).to_have_text('Not quite: Notes it can edit.')
    expect(d.locator('.reps-card.wrong')).to_be_visible()
    d.get_by_text('Where this comes from').click()
    expect(d.locator('.comic-src .many-quote cite')).to_have_text(['Why agents forget', 'Editable memory'])
    p.set_viewport_size({'width': 390, 'height': 844})
    p.screenshot(path=f'{OUT}/many-comic.png')
    p.set_viewport_size({'width': 1280, 'height': 860})
    d.get_by_role('button', name='Next').click()
    expect(d.locator('.reps-kind')).to_contain_text('No comic for this one')
    expect(d.locator('.ingest-ask')).to_have_text('Editable memory works best.')
    d.get_by_role('button', name='Finish').click()
    expect(d.locator('.reps-score')).to_have_text('2 new ideas')
    print('7. comic strips: the posts as characters, a guess before the last panel, sources one tap away, and an idea with no strip still shown')
    d.get_by_role('button', name='Done').click()

    p.evaluate("localStorage.setItem('stepwise.watch.voice', 'off')")
    watch_ok[0] = True
    message(p).fill(' '.join(POSTS)); message(p).press('Enter')
    d = p.locator('.many')
    expect(d.locator('.comic-title')).to_have_text('Why early turns vanish')
    expect(d.locator('.reps-option')).to_have_count(0)
    expect(d.locator('.reps-kind')).to_contain_text('Step 1 of 3')
    expect(d.locator('.dia-node')).to_have_count(1)
    expect(d.locator('.watch-says')).to_have_text('An agent only sees what fits in its context window.')
    expect(d.get_by_label('Voice')).not_to_be_checked()
    d.get_by_role('button', name='Play from the start').click()
    expect(d.locator('.reps-kind')).to_contain_text('Step 2 of 3', timeout=8000)
    expect(d.locator('.dia-node')).to_have_count(2)
    expect(d.locator('.dia-edge')).to_have_count(1)
    d.get_by_role('button', name='Pause').click()
    d.get_by_role('button', name='Next', exact=True).click()
    expect(d.locator('.dia-node')).to_have_count(3)
    expect(d.locator('.dia-part.new .dia-label')).to_have_text('Old turns dropped')
    d.get_by_text('Where this comes from').click()
    expect(d.locator('.comic-src .many-quote cite')).to_have_text(['Why agents forget', 'Editable memory'])
    p.set_viewport_size({'width': 390, 'height': 844})
    p.screenshot(path=f'{OUT}/many-watch.png')
    p.set_viewport_size({'width': 1280, 'height': 860})
    d.get_by_role('button', name='Back').click()
    expect(d.locator('.reps-kind')).to_contain_text('Step 2 of 3')
    d.get_by_role('button', name='Next', exact=True).click()
    d.get_by_role('button', name='Next', exact=True).click()
    expect(d.locator('.comic-title')).to_have_text('One more idea')
    expect(d.locator('.ingest-ask')).to_have_text('Editable memory works best.')
    d.get_by_role('button', name='Finish').click()
    expect(d.locator('.reps-score')).to_have_text('2 new ideas')
    expect(d.locator('.many-scenes figure')).to_have_count(1)
    expect(d.locator('.many-scenes .dia-node')).to_have_count(3)
    print('8. straight to a diagram: no questions first, it plays on its own, terms explained in the narration, and the summary is the finished diagrams')
    check_errors(errors)
    b.close()
