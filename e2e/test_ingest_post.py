import json
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, OUT, check_errors, route_reply, open_goals, message

POST = ("A short intro paragraph that sets the scene for the reader.\n\n"
        "Attention lets every token look at every other token. That is the core move.\n\n"
        "Scores are scaled by the square root of the key size so softmax does not saturate.\n\n"
        "Multiple heads let the model attend to different relationships at once.\n\n"
        "Positional encodings tell the model where each token sits in the sequence.")
def idea(name, excerpt, k):
    return {"name": name, "excerpt": excerpt, "takeaway": f"{name} in one line.", "gloss": "Each word's vector is compared with every other word's." if k == 1 else "",
            "predict": {"ask": f"Guess: why {name.lower()}?", "options": [f"right {k}", f"wrong {k}a", f"wrong {k}b"], "answer": 0},
            "recall": {"ask": f"Recall: {name.lower()}?", "options": [f"yes {k}", f"no {k}"], "answer": 0}}
IDEAS = {"title": "Attention, briefly", "ideas": [
    idea("Every token sees all", "Attention lets every token look at every other token.", 1),
    idea("Scaling", "Scores are scaled by the square root of the key size so softmax does not saturate.", 2),
    idea("Made up", "This sentence is not in the post at all, it was invented by the model.", 9),
    idea("Many heads", "Multiple heads let the model attend to different relationships at once.", 3),
], "flow": [{"from": 0, "to": 1, "label": "needs"}, {"from": 1, "to": 3, "label": "enables"}, {"from": 2, "to": 3, "label": "dropped"}],
   "highlights": ["Positional encodings tell the model where each token sits in the sequence.", "Not a sentence from the post at all, made up."]}
calls = []
held = []
def llm(route):
    p = json.loads(route.request.post_data)["prompt"]; calls.append(p)
    if held and held[0] is None: held[0] = route; return
    if route_reply(p): return route.fulfill(json={"text": json.dumps(route_reply(p))})
    route.fulfill(json={"text": json.dumps(IDEAS)})

errors = []
with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    p = b.new_page(viewport={'width': 1280, 'height': 860})
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.add_init_script("try { if (!sessionStorage.getItem('seeded')) { localStorage.clear(); localStorage.setItem('stepwise.code', 'x'); sessionStorage.setItem('seeded', '1') } } catch {}")
    p.route('**/api/llm', llm)
    p.route('**/api/ingest', lambda r: r.fulfill(json={"title": "Attention post", "text": POST}))
    p.goto(BASE + '/')
    message(p).fill('https://blog.example/attention'); message(p).press('Enter')
    d = p.locator('.ingest')
    expect(d).to_have_attribute('role', 'dialog')
    expect(d.locator('.reps-progress li')).to_have_count(3)
    print('1. the post is read for its ideas; the one whose quote is not in the post is dropped (3 of 4 kept)')

    expect(d.locator('.skim-text .key:not(.soft)')).to_have_count(3)
    expect(d.locator('.skim-text .key.soft')).to_have_count(1)
    expect(d.locator('.gloss')).to_have_count(0)
    d.locator('.key.has-note').click()
    expect(d.locator('.gloss')).to_have_text("Each word's vector is compared with every other word's.")
    d.locator('.gloss').click(); expect(d.locator('.gloss')).to_have_count(0)
    expect(d.locator('p', has_text='A short intro paragraph')).to_have_count(0)
    expect(d.locator('.fold-text', has_text='A short intro paragraph')).to_have_count(1)
    d.locator('.fold').first.click()
    intro = d.locator('p.hazy', has_text='A short intro paragraph')
    expect(intro).to_have_count(1)
    expect(d.locator('.skim-meta')).to_contain_text('% of the post')
    expect(d.locator('.im-node')).to_have_count(3)
    intro.click()
    expect(d.locator('p.hazy', has_text='A short intro paragraph')).to_have_count(0)
    expect(d.locator('.skim-dot')).to_have_count(3)
    expect(d.locator('.skim-link')).to_have_text(['needs idea 1', 'enables idea 2'])
    d.locator('.skim-dot').nth(2).click()
    expect(d.locator('.skim-row.active .skim-name')).to_have_text('Many heads')
    p.wait_for_timeout(500); p.screenshot(path=f'{OUT}/skim.png')
    print('1b. skim: ideas highlighted on the post, invented links and sentences dropped, the flow follows your reading')
    data = json.loads(p.evaluate("localStorage.getItem('stepwise.v1')"))
    assert [t.get('kind') for t in data['tracks']] == ['reading'] and data['tracks'][0]['concepts'] == []
    print('1c. skimming files the post in Library; no climb is made')
    d.get_by_role('button', name='Remember it', exact=True).first.click()
    print('2. remember it: straight from skimming to recall, no second read')

    for k, ans in enumerate(['yes 1', 'no 2', 'yes 3']):
        expect(d.locator('.reps-kind')).to_contain_text('Recall')
        d.locator('.reps-option', has_text=ans).click()
        if ans.startswith('no'): d.get_by_role('button', name='Next').click()
    expect(d.locator('.reps-score')).to_have_text('2 of 3 recalled')
    expect(d.locator('.ingest-notes li')).to_have_count(3)
    p.screenshot(path=f'{OUT}/ingest-done.png')
    print('3. recall at the end; a missed one shows the takeaway')

    d.get_by_role('button', name='Done').click()
    expect(p.locator('.side .goal', has_text='Attention, briefly')).to_have_count(1)
    expect(p.locator('.side-read', has_text='Attention, briefly')).to_contain_text('Climb')
    data = json.loads(p.evaluate("localStorage.getItem('stepwise.v1')"))
    assert len(data['tracks']) == 1, [t['title'] for t in data['tracks']]
    t = next(t for t in data['tracks'] if t['title'] == 'Attention, briefly')
    assert [c['type'] for c in t['concepts']] == ['absorb'] * 3 and 'square root' in t['source']
    assert t['concepts'][0]['pL'] > t['concepts'][1]['pL'], [c['pL'] for c in t['concepts']]
    print('4. the post becomes a climb grounded in it; what you recalled starts further up')

    n = len(calls)
    open_goals(p)
    p.locator('.side-read-open', has_text='Attention, briefly').click()
    expect(p.locator('.skim-dot')).to_have_count(3)
    assert len(calls) == n, 'reopening a saved post called the model'
    p.get_by_role('button', name='Stop').click()
    # Closing a post opened from Library goes back to Library, not to the last climb.
    expect(p.locator('.side-read-open', has_text='Attention, briefly')).to_be_visible()
    p.get_by_role('button', name='Close goals').click()
    print('5. reopening a post from Library is instant: no model call; closing it goes back to Library')

    p.route('**/api/ingest', lambda r: r.fulfill(json={"title": "Post " + json.loads(r.request.post_data)['url'][-1], "text": POST}))
    message(p).fill('https://blog.example/a https://blog.example/b'); message(p).press('Enter')
    p.locator('.many').get_by_role('button', name='One post at a time').click()
    d = p.locator('.ingest:not(.many)')
    expect(d.locator('.ingest-phase')).to_have_text('Post 1 of 2')
    expect(d.locator('.skim-dot')).to_have_count(3)
    d.locator('.skim-end').scroll_into_view_if_needed(); p.wait_for_timeout(400)
    for _ in range(6): p.mouse.move(500, 400); p.mouse.wheel(0, 200); p.wait_for_timeout(120)
    expect(d.locator('.ingest-phase')).to_have_text('Post 2 of 2')
    expect(d.locator('.skim-dot')).to_have_count(3)
    d.locator('.skim-end').scroll_into_view_if_needed()
    d.get_by_label('Goal to add this post to').select_option(label='Attention, briefly')
    d.get_by_role('button', name='Add', exact=True).click()
    expect(d.locator('.skim-choose-help')).to_contain_text('Added its 3 ideas to “Attention, briefly”')
    d.get_by_role('button', name='Done').click()
    expect(p.get_by_text('2 posts filed in Library, 1 added to a goal.')).to_be_visible()
    data = json.loads(p.evaluate("localStorage.getItem('stepwise.v1')"))
    goals = [t for t in data['tracks'] if t.get('kind') != 'reading']
    reads = [t for t in data['tracks'] if t.get('kind') == 'reading']
    assert len(goals) == 1 and len(goals[0]['concepts']) == 6 and len(reads) == 2, ([len(g['concepts']) for g in goals], len(reads))
    assert {r['reading']['status'] for r in reads} == {'read', 'added'}
    expect(p.locator('.side-read')).to_have_count(3)
    p.screenshot(path=f'{OUT}/reading-sidebar.png')
    print('6. two links: scroll past the first into the second; adding to a goal puts its ideas there; both stay in Library')

    n = len(calls)
    message(p).fill('https://www.blog.example/a/?utm_source=newsletter'); message(p).press('Enter')
    expect(p.locator('.skim-dot')).to_have_count(3)
    expect(p.get_by_text('You already have this post in Library, so I opened it.')).to_have_count(1)
    assert len(calls) == n, 'a post already in Library was read again'
    p.get_by_role('button', name='Stop').click()
    data = json.loads(p.evaluate("localStorage.getItem('stepwise.v1')"))
    assert len([t for t in data['tracks'] if t.get('reading')]) == 3
    print('7. sending a post you already have opens the saved one: no model call, no second entry')

    held.append(None)
    message(p).fill('https://blog.example/c'); message(p).press('Enter')
    expect(p.locator('.ingest')).to_be_visible()
    p.wait_for_function("() => JSON.parse(localStorage.getItem('stepwise.v1')).tracks.some((t) => t.reading?.status === 'unread')")
    p.get_by_role('button', name='Stop').click()
    expect(p.get_by_text('1 saved in Library to read later.')).to_have_count(1)
    open_goals(p)
    expect(p.locator('.side-read', has_text='Post c').get_by_role('img', name='Unread')).to_be_visible()
    expect(p.locator('.side-read', has_text='Post c')).not_to_contain_text('Not read yet')
    try: held[0].abort()
    except Exception: pass
    held.clear()
    p.locator('.side-read-open', has_text='Post c').click()
    expect(p.locator('.skim-dot')).to_have_count(3)
    data = json.loads(p.evaluate("localStorage.getItem('stepwise.v1')"))
    reads = [t for t in data['tracks'] if t.get('reading')]
    assert len(reads) == 4 and not [t for t in reads if t['reading']['status'] == 'unread'], [(t['title'], t['reading']['status']) for t in reads]
    print('8. a post is saved the moment it arrives; closed mid-read it waits in Library, and opening it reads it into the same entry')
    b.close()
check_errors(errors)
