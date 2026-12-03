import json
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, OUT, check_errors, route_reply

# The ingestion engine: a post on its own is taken in idea by idea (guess, read the author's words,
# recall at the end) and becomes a climb grounded in the post. Ideas whose quote isn't in the post are dropped.
POST = ("Attention lets every token look at every other token. "
        "Scores are scaled by the square root of the key size so softmax does not saturate. "
        "Multiple heads let the model attend to different relationships at once. "
        "Positional encodings tell the model where each token sits in the sequence.")
def idea(name, excerpt, k):
    return {"name": name, "excerpt": excerpt, "takeaway": f"{name} in one line.",
            "predict": {"ask": f"Guess: why {name.lower()}?", "options": [f"right {k}", f"wrong {k}a", f"wrong {k}b"], "answer": 0},
            "recall": {"ask": f"Recall: {name.lower()}?", "options": [f"yes {k}", f"no {k}"], "answer": 0}}
IDEAS = {"title": "Attention, briefly", "ideas": [
    idea("Every token sees all", "Attention lets every token look at every other token.", 1),
    idea("Scaling", "Scores are scaled by the square root of the key size so softmax does not saturate.", 2),
    idea("Made up", "This sentence is not in the post at all, it was invented by the model.", 9),
    idea("Many heads", "Multiple heads let the model attend to different relationships at once.", 3),
]}
calls = []
def llm(route):
    p = json.loads(route.request.post_data)["prompt"]; calls.append(p)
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
    p.get_by_label('Message').fill('https://blog.example/attention'); p.get_by_label('Message').press('Enter')
    d = p.locator('.ingest')
    expect(d).to_have_attribute('role', 'dialog')
    expect(d.locator('.reps-progress li')).to_have_count(3)
    print('1. the post is read for its ideas; the one whose quote is not in the post is dropped (3 of 4 kept)')

    for k, (right, quote) in enumerate([('right 1', 'every other token'), ('wrong 2a', 'square root'), ('right 3', 'Multiple heads')]):
        expect(d.locator('.reps-kind')).to_contain_text('guess first')
        d.locator('.reps-option', has_text=right).click()
        expect(d.locator('.ingest-quote')).to_contain_text(quote)
        if k == 1: p.screenshot(path=f'{OUT}/ingest-read.png')
        d.get_by_role('button', name='Next idea' if k < 2 else 'Recall them all').click()
    print('2. each idea: guess first, then the author words')

    for k, ans in enumerate(['yes 1', 'no 2', 'yes 3']):
        expect(d.locator('.reps-kind')).to_contain_text('recall')
        d.locator('.reps-option', has_text=ans).click()
        if ans.startswith('no'): d.get_by_role('button', name='Next').click()
    expect(d.locator('.reps-score')).to_have_text('2 of 3 recalled')
    expect(d.locator('.ingest-notes li')).to_have_count(3)
    p.screenshot(path=f'{OUT}/ingest-done.png')
    print('3. recall at the end; a missed one shows the takeaway')

    d.get_by_role('button', name='Done').click()
    expect(p.locator('.side .goal', has_text='Attention, briefly')).to_have_count(1)
    data = json.loads(p.evaluate("localStorage.getItem('stepwise.v1')"))
    t = next(t for t in data['tracks'] if t['title'] == 'Attention, briefly')
    assert [c['type'] for c in t['concepts']] == ['absorb'] * 3 and 'square root' in t['source']
    assert t['concepts'][0]['pL'] > t['concepts'][1]['pL'], [c['pL'] for c in t['concepts']]
    print('4. the post becomes a climb grounded in it; what you recalled starts further up')
    b.close()
check_errors(errors)
