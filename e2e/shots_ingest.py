"""Screenshots of every screen the ingest work touches, beside the screens next
to it, at desktop and phone widths, for a design review. Not a test: run it by
hand (python3 e2e/shots_ingest.py) or with the Screenshots workflow."""
import json, re, sys
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, OUT, route_reply

POSTS = {
    'https://blog.example/forget': ('Why agents forget', 'Agents forget when their context window fills up. Old turns are dropped first, so early instructions vanish.'),
    'https://blog.example/edit': ('Editable memory', 'Memory works best when the agent can edit it. Agents forget when their context window fills up, unless they write notes.'),
    'https://blog.example/rag': ('Retrieval basics', 'Retrieval pulls stored notes back into context when they are relevant. Rereading everything is slower than retrieving.'),
}
ONE = ("A short intro paragraph that sets the scene for the reader.\n\n"
       "Attention lets every token look at every other token. That is the core move.\n\n"
       "Scores are scaled by the square root of the key size so softmax does not saturate.\n\n"
       "Multiple heads let the model attend to different relationships at once.")
CHECK = lambda k: {"setup": "An agent keeps notes between sessions.", "ask": f"Which is true of idea {k}?", "options": [f"The right answer {k}", f"A wrong answer {k}"], "answer": 0}

def llm(route):
    p = json.loads(route.request.post_data)['prompt']
    if route_reply(p): return route.fulfill(json={'text': json.dumps(route_reply(p))})
    if 'SECTION 1 OF 1' in p:
        title = re.search(r'POST: (.*)', p).group(1)
        text = next((x for t, x in POSTS.values() if t == title), ONE)
        out = {"claims": [{"claim": s, "quote": s + '.', "kind": "mechanism", "weight": 3, "scope": ""} for s in text.rstrip('.').split('. ')]}
    elif 'Merge claims that say the same thing' in p:
        out = {"theme": "agent memory",
               "threads": [{"name": "Why agents lose what they knew", "link": "P0 and P1 agree that a full context window drops early turns."},
                           {"name": "Getting it back", "link": "P2 adds retrieval as the way back in."}],
               "tensions": [{"on": "P1 says editable notes fix forgetting, while P2 says retrieving stored notes is enough.", "from": ['p1.c0.0', 'p2.c0.0']}],
               "ideas": [
                   {"claim": "Agents forget when the context window fills.", "thread": 0, "from": ['p0.c0.0', 'p1.c0.1'], "status": "new", "check": CHECK(0)},
                   {"claim": "Editable memory works best.", "thread": 0, "from": ['p1.c0.0'], "status": "new", "check": CHECK(1)},
                   {"claim": "Retrieval pulls stored notes back when relevant.", "thread": 1, "from": ['p2.c0.0'], "status": "contradicts", "check": CHECK(2)}],
               "assumes": [{"term": "Context window", "primer": "The text a model can see at once. Anything older than that is gone unless it is stored somewhere.", "check": {"ask": "What is a context window?", "options": ["What the model sees at once", "A GPU"], "answer": 0}}]}
    elif 'bets on as true or false' in p:
        out = {"bets": [{"idea": "k0", "statement": "Agents always forget everything after one session.", "true": False, "why": "Only when the context fills."}]}
    elif 'has been read in full' in p or 'SOURCE' in p:
        ids = re.findall(r'\[(c\d+\.\d+)\]', p)
        def idea(name, excerpt):
            return {"name": name, "from": ids[min(len(out_ideas), len(ids) - 1)] if ids else '', "excerpt": excerpt, "takeaway": f"{name} in one line.", "gloss": "",
                    "predict": {"ask": f"Guess: why {name.lower()}?", "options": ["The right one", "A wrong one"], "answer": 0}, "recall": {"ask": f"Recall: {name.lower()}?", "options": ["Yes", "No"], "answer": 0}}
        out_ideas = []
        for n, e in [("Every token sees all", "Attention lets every token look at every other token."), ("Scaling", "Scores are scaled by the square root of the key size so softmax does not saturate."), ("Many heads", "Multiple heads let the model attend to different relationships at once.")]:
            out_ideas.append(idea(n, e))
        out = {"title": "Attention, briefly", "ideas": out_ideas, "flow": [{"from": 0, "to": 1, "label": "needs"}], "highlights": []}
    else:
        out = {}
    route.fulfill(json={'text': json.dumps(out)})

def ingest(route):
    body = json.loads(route.request.post_data)
    url = body.get('url', '')
    if 'x.com' in url: return route.fulfill(status=422, json={"code": "x_article", "error": "That’s an X article, which X shows only to signed-in browsers. Open it and use the Send to Stepwise button (it’s in Settings), or copy the text and paste it here."})
    if url in POSTS:
        t, text = POSTS[url]; return route.fulfill(json={'title': t, 'text': text})
    route.fulfill(json={'title': 'Attention post', 'text': ONE, 'partial': True})

NOTES = 'My notes. ' + 'Agents lose early turns when the window fills, and editable notes help them keep what matters. ' * 6

def shots(b, name, width, height):
    p = b.new_page(viewport={'width': width, 'height': height})
    p.add_init_script("try { if (!sessionStorage.getItem('seeded')) { localStorage.clear(); localStorage.setItem('stepwise.code', 'x'); sessionStorage.setItem('seeded', '1') } } catch {}")
    p.route('**/api/llm', llm); p.route('**/api/ingest', ingest)
    snap = lambda s: p.screenshot(path=f'{OUT}/{name}-{s}.png')
    p.goto(BASE + '/'); p.wait_for_timeout(600)
    snap('00-home')
    # One post: the existing flow, as the reference for the new screens.
    p.get_by_label('Message').fill('https://blog.example/attention'); p.get_by_label('Message').press('Enter')
    p.wait_for_timeout(1500); snap('01-one-post')
    close = p.locator('.ingest').get_by_role('button', name='Close')
    if close.count(): close.first.click()
    else: p.keyboard.press('Escape')
    p.wait_for_timeout(400)
    snap('02-chat-after-one-post')
    # An X article, then links with notes.
    p.get_by_label('Message').fill('https://x.com/someone/status/123'); p.get_by_label('Message').press('Enter')
    p.wait_for_timeout(800); snap('03-chat-x-article')
    p.get_by_label('Message').fill(' '.join(POSTS) + ' https://x.com/someone/status/9\n\n' + NOTES); p.get_by_label('Message').press('Enter')
    d = p.locator('.many')
    expect(d.locator('.ingest-ask')).to_have_text('Context window'); snap('04-many-background')
    d.locator('.reps-option', has_text='I don’t know this').click(); p.wait_for_timeout(200); snap('05-many-primer')
    d.get_by_role('button', name='Choose how to take them in').click(); p.wait_for_timeout(300); snap('06-many-pick')
    d.locator('.many-mode', has_text='Just the new ideas').click(); p.wait_for_timeout(500); snap('07-many-card')
    for i in range(5):
        btn = d.get_by_role('button', name='Next idea')
        if not btn.is_visible(): break
        btn.click(); p.wait_for_timeout(200)
        snap(f'08-many-card-{i + 2}')
    d.get_by_role('button', name='Finish').click(); p.wait_for_timeout(300); snap('09-many-summary')
    d.get_by_role('button', name='Done').click(); p.wait_for_timeout(300); snap('10-chat-after-many')
    side = p.locator('.side-read').first
    if not side.is_visible():
        g = p.get_by_role('button', name='Goals', exact=True)
        if g.count(): g.click(); p.wait_for_timeout(300)
    snap('10b-sidebar')
    p.goto(BASE + '/settings'); p.wait_for_timeout(500)
    sec = p.get_by_text('Send pages to Stepwise').first
    if sec.is_visible(): sec.scroll_into_view_if_needed()
    snap('11-settings')
    p.close()

with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    for name, w, h in [('desk', 1280, 860), ('phone', 390, 844)]:
        try:
            shots(b, name, w, h)
        except Exception as e:  # keep the shots taken so far
            print(f'{name}: stopped at {e}', file=sys.stderr)
    print('shots done')
