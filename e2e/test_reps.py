import json, time
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, OUT, check_errors

now = int(time.time() * 1000)
def con(i, n, t, pL=0.3): return {"id": i, "name": n, "type": t, "summary": "s", "prereqs": [], "pL": pL, "attempts": 1, "misses": 0, "review": None}
DATA = {"tracks": [{"id": "t1", "title": "Attention", "objective": "Attention", "source": "", "concepts": [con("w", "Weighted sums", "concept"), con("s", "Scaling factor", "recall")], "log": [], "createdAt": now}], "deleted": []}
ITEMS = {"items": [
    {"concept": "s", "kind": "predict", "prompt": "Scores grow with $d_k$. Without scaling, softmax becomes…", "options": ["nearly one-hot", "uniform"], "answer": 0, "why": "Large logits saturate softmax."},
    {"concept": "w", "kind": "why", "prompt": "Why do attention weights sum to 1?", "options": ["softmax normalises them", "they are probabilities from the data"], "answer": 0, "why": "Softmax divides by the sum."},
    {"concept": "s", "kind": "recall", "prompt": "The scaling factor is…", "accept": ["1/sqrt(d_k)", "one over root d k"], "why": "It keeps the variance near 1."},
]}
EXPLAIN = {"question": "Why is attention a weighted sum?", "rubric": ["values are mixed"], "reference": "Because..."}
calls = {"reps": 0}
asked = []
def llm(route):
    body = json.loads(route.request.post_data); p = body["prompt"]
    if 'quick practice items' in p:
        calls["reps"] += 1; out = ITEMS
    elif 'asks you something' in p:
        asked.append(body); out = {"answer": "Look at your second sentence: what makes the weights **sum to one**?"}
    else: out = EXPLAIN
    route.fulfill(json={"text": json.dumps(out)})

errors = []
with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    p = b.new_page(viewport={'width': 1280, 'height': 820})
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.add_init_script(f"if (!sessionStorage.getItem('seeded')) {{ localStorage.setItem('stepwise.v1', {json.dumps(json.dumps(DATA))}); localStorage.setItem('stepwise.access', 'x'); sessionStorage.setItem('seeded', '1') }}")
    p.route('**/api/llm', llm)
    p.goto(BASE + '/goal/t1')

    p.get_by_role('button', name='Quick reps').click()
    reps = p.locator('.reps')
    expect(reps.locator('.reps-kind')).to_have_text('Predict')
    p.wait_for_timeout(500); p.screenshot(path=f'{OUT}/reps.png')
    reps.locator('.reps-option', has_text='nearly one-hot').click()
    expect(reps.locator('.reps-kind')).to_have_text('Why')
    reps.locator('.reps-option', has_text='they are probabilities').click()
    expect(reps.locator('.reps-why')).to_contain_text('Softmax divides by the sum.')
    expect(reps.locator('.reps-option.is-answer')).to_contain_text('softmax normalises them')
    p.keyboard.press('Enter')
    expect(reps.locator('.reps-kind')).to_have_text('Recall')
    reps.get_by_label('Your answer').fill('1/sqrt(d_k)'); reps.get_by_label('Your answer').press('Enter')
    expect(reps.locator('.reps-score')).to_have_text('2 of 3')
    assert calls["reps"] == 2, f'the next set should be prefetched while playing ({calls})'
    stored = json.loads(p.evaluate("localStorage.getItem('stepwise.v1')"))
    t = stored['tracks'][0]
    pl = {c['id']: c['pL'] for c in t['concepts']}
    assert pl['s'] > 0.3 and pl['w'] < 0.3, pl
    assert sorted(l['conceptId'] for l in t['log'] if l['env'] == 'reps') == ['s', 'w'], t['log']
    reps.get_by_role('button', name='Another set').click()
    expect(reps.locator('.reps-kind')).to_have_text('Predict')
    assert calls["reps"] == 3, calls
    print('quick reps: instant feedback, combo, mastery and log updated, next set prefetched')
    reps.get_by_role('button', name='Done').first.click()
    expect(p.locator('.reps')).to_have_count(0)

    p.get_by_role('button', name='Start', exact=True).click()
    ws = p.locator('.ws.open')
    ws.get_by_label('Your explanation').fill('Each value gets a weight and we add them up.')
    p.keyboard.press('Control+e')
    pop = p.get_by_role('dialog', name='Ask about this exercise')
    expect(pop).to_be_visible(); expect(pop).to_have_css('position', 'fixed')
    expect(pop).to_have_css('right', '0px'); p.wait_for_timeout(300)  # flush with the right edge
    box = pop.bounding_box(); assert abs(box['x'] + box['width'] - p.viewport_size['width']) < 2 and abs(box['height'] - p.viewport_size['height']) < 2, box
    sep = pop.get_by_role('separator', name='Resize'); sb = sep.bounding_box()
    p.mouse.move(sb['x'] + 4, sb['y'] + sb['height'] / 2); p.mouse.down(); p.mouse.move(sb['x'] - 96, sb['y'] + sb['height'] / 2); p.mouse.up()
    assert pop.bounding_box()['width'] > box['width'] + 80, pop.bounding_box()
    expect(p.get_by_label('Your question')).to_be_focused()
    p.keyboard.press('Escape'); expect(pop).to_have_count(0)
    ws.get_by_role('button', name='Ask', exact=True).click()
    p.get_by_label('Your question').fill('Give me a hint'); p.get_by_label('Your question').press('Enter')
    expect(p.locator('.ask-a').last).to_contain_text('sum to one')
    prompt = asked[-1]['prompt']
    assert 'Each value gets a weight and we add them up.' in prompt and 'Why is attention a weighted sum?' in prompt, prompt[:600]
    p.get_by_label('Your question').fill('and what about the scaling?'); p.get_by_label('Your question').press('Enter')
    expect(p.locator('.ask-turn')).to_have_count(2)
    assert asked[-1]['history'][0]['content'] == 'Give me a hint', asked[-1]['history']
    p.screenshot(path=f'{OUT}/ask.png')
    ws.get_by_role('button', name='Back', exact=True).click()
    expect(p.locator('.notice')).to_have_count(0)
    print('ask: a glass panel at the right edge that drags wider (Ctrl/Cmd+E or the Ask icon, Esc closes) that sees the exercise and the typed work, keeps the thread, stays out of the main screen')
    b.close()
check_errors(errors)
