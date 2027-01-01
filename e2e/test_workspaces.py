import json, re
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, OUT, PYO, check_errors, route_reply, message

SOURCE = ("Attention computes a weighted sum of values. Weights come from a softmax over scaled dot products. "
          "The scaling factor is one over the square root of the key dimension. Temperature sharpens or flattens the softmax. ") * 5
C = lambda i, n, t, q: {"id": i, "name": n, "type": t, "summary": f"About {n}.", "prereqs": [], "quote": q}
PLAN = {"title": "Attention", "concepts": [
  C("why", "Attention as a weighted sum", "concept", "Attention computes a weighted sum of values"),
  C("by-hand", "Softmax by hand", "procedure", "Weights come from a softmax"),
  C("impl", "Implement softmax", "skill", "scaled dot products"),
  C("terms", "Key terms", "recall", "square root of the key dimension"),
  C("temp", "Temperature intuition", "intuition", "Temperature sharpens or flattens the softmax")]}
EX = {
  "explain-it-back question": {"question": "Why is attention a weighted sum?", "rubric": ["values are mixed", "weights sum to 1"], "reference": "Because..."},
  "works out on their own": {"problem": "Compute $\\mathrm{softmax}([0, \\ln 3])$", "reference": ["exponentiate: [1, 3]", "sum: 4", "divide: [0.25, 0.75]"], "answer": "[0.25, 0.75]"},
  "worked problem": {"problem": "Compute $\\mathrm{softmax}([0,0])$", "steps": [{"expected": "$e^0 = 1$", "hint": "exponentiate"}, {"expected": "[0.5, 0.5]", "hint": "normalise"}]},
  "Python coding exercise": {"brief": "Write `softmax(xs)`.", "starter": "def softmax(xs):\n    pass\n", "hints": ["use math.exp", "divide by the sum"],
     "reference": "import math\ndef softmax(xs):\n    e = [math.exp(x) for x in xs]\n    return [v / sum(e) for v in e]\n",
     "tests": [{"name": "sums to one", "code": "assert abs(sum(softmax([1,2,3])) - 1) < 1e-9"}, {"name": "uniform", "code": "assert softmax([0,0]) == [0.5,0.5]"}, {"name": "bad", "code": "assert softmax([0,0]) == [1,0]"}]},
  "retrieval drill": {"cards": [{"front": "Scaling factor?", "back": "1/sqrt(d_k)"}, {"front": "Normaliser?", "back": "softmax"}]},
  "interactive simulation": {"intro": "Move **temperature** and watch the weights.", "chart": "softmax weights",
     "params": [{"name": "t", "label": "Temperature", "min": 0.1, "max": 5, "step": 0.1, "value": 1}],
     "compute": "const s=[2,1,0.5].map(x=>Math.exp(x/p.t)); const z=s.reduce((a,b)=>a+b,0); try{fetch('https://example.com')}catch(e){} return {labels:['a','b','c'], values:s.map(v=>v/z)}",
     "questions": [{"ask": "What happens as temperature goes to 0.1?", "answer": "The largest score takes almost all the weight."}]},
}
calls, grades = [], []
def llm(route):
    p = json.loads(route.request.post_data)["prompt"]; calls.append(p[:25])
    if route_reply(p): return route.fulfill(json={"text": json.dumps(route_reply(p))})
    if "Decide what it is" in p: reply = {"kind": "notes", "objective": "", "missing": []}
    elif "Break the objective" in p: reply = PLAN
    elif "Grade strictly" in p: reply = {"score": 85, "verdict": "Half there.", "points": [{"met": True, "note": "good"}, {"met": False, "note": "never said they sum to one"}]}
    elif "Is the learner's step correct" in p: reply = {"ok": True, "feedback": ""}
    elif "Grade the learner's own attempt" in p:
        grades.append(p)
        first = "STEPS ALREADY ACCEPTED: none" in p
        if len(grades) <= 2:
            reply = {"steps": ([{"n": 1, "grade": "good", "note": "right"}] if first else []) + [{"n": 2 if first else 1, "grade": "blunder", "note": "you divided before adding"}, {"n": 3 if first else 2, "grade": "good"}],
                     "fork": 2 if first else 1, "hint": "Add the exponentials first.", "fix": "sum: 1 + 3 = 4",
                     "options": [{"step": "sum: 1 + 3 = 4", "verdict": "best", "why": "the normaliser"}, {"step": "divide by 3", "verdict": "weak", "why": "that is the max, not the sum"}], "complete": False}
        else: reply = {"steps": [{"n": 1, "grade": "brilliant", "note": "clean"}], "fork": None, "complete": True}
    elif "Does their explanation" in p: reply = {"ok": True, "feedback": "Yes: the weights must sum to one."}
    else: reply = next(v for k, v in EX.items() if k in p)
    route.fulfill(json={"text": json.dumps(reply)})
def cdn(route):
    f = PYO / route.request.url.split('/full/')[1].split('?')[0]
    if not f.exists(): return route.fulfill(status=404, body='')
    ct = {'.wasm': 'application/wasm', '.json': 'application/json', '.zip': 'application/zip'}.get(f.suffix, 'text/javascript')
    route.fulfill(body=f.read_bytes(), headers={'content-type': ct, 'access-control-allow-origin': '*'})

errors, net = [], []
with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    page = b.new_context(viewport={'width': 1280, 'height': 820}).new_page()
    page.route('**/api/llm', llm); page.route('https://cdn.jsdelivr.net/pyodide/**', cdn)
    page.route('https://fonts.googleapis.com/**', lambda r: r.fulfill(body='', headers={'content-type': 'text/css'}))
    page.on('request', lambda r: 'example.com' in r.url and net.append(r.url))
    page.on('pageerror', lambda e: errors.append(f'{e} {e.stack}'))
    page.on('console', lambda m: m.type == 'error' and 'Content Security Policy' not in m.text and errors.append(m.text))
    page.goto(BASE + '/')
    send = lambda t: (message(page).fill(t), message(page).press('Enter'))
    send(SOURCE); expect(page.get_by_text('treat that as source material')).to_be_visible(); send('Understand attention')
    ws = lambda: page.locator('.ws.open')
    shot = lambda n: page.screenshot(path=f'{OUT}/ws-{n}.png')
    record = lambda: ws().get_by_role('button', name=re.compile('^Record'))

    expect(ws()).to_have_count(1); expect(ws().locator('.tab.on')).to_have_attribute('aria-label', 'Explain it back')
    expect(ws().locator('ul.points li', has_text='…')).to_have_count(2)
    nxt = ws().get_by_role('button', name='Next', exact=True)
    expect(nxt).to_be_disabled()  # beside Back, live once the step is done
    expect(ws().get_by_role('button', name='Submit')).to_be_disabled()
    ws().get_by_label('Your explanation').fill('Attention mixes the values together.')
    expect(ws().get_by_role('button', name='Submit')).to_be_enabled()
    ws().get_by_role('button', name='Submit').click()
    expect(ws().get_by_text('1 of 2 points covered')).to_be_visible()
    expect(ws().get_by_text('never said they sum to one')).to_have_count(0)
    ws().locator('.points li.missed .point-row').click()
    expect(ws().get_by_text('never said they sum to one')).to_be_visible()
    expect(ws().get_by_text('From your source')).to_be_visible()
    expect(nxt).to_be_enabled()
    shot('explain'); nxt.click()
    expect(ws().locator('.tab.on')).to_have_attribute('aria-label', 'Work it out')
    assert any(l['score'] == 85 and l['env'] == 'explain' for t in json.loads(page.evaluate("localStorage.getItem('stepwise.v1')"))['tracks'] for l in t['log'])
    print('explain: rubric checklist + source passage; Next is locked until graded, then records and opens the next step')

    expect(ws().locator('.tab.on')).to_have_attribute('aria-label', 'Work it out')
    attempt = ws().get_by_label('Your attempt')
    attempt.fill('1. exponentiate: [1, 3]\n2. divide by 3\n3. answer [0.33, 1]')
    ws().get_by_role('button', name='Grade my steps').click()
    expect(ws().locator('.work-step .grade')).to_have_text(['Good', 'Blunder', 'Not checked'])
    expect(ws().get_by_text('Add the exponentials first.')).to_be_visible()
    expect(ws().get_by_role('button', name='Show the fix')).to_have_count(0)
    expect(attempt).to_have_value('divide by 3\nanswer [0.33, 1]')
    shot('work-fork')
    ws().get_by_role('button', name='Grade my steps').click()
    expect(ws().get_by_role('button', name='Show the fix')).to_be_visible()
    ws().get_by_role('button', name='Show the fix').click()
    expect(ws().locator('.work-options li')).to_have_count(2)
    ws().get_by_label('Why is this the right step? In your own words.').fill('the weights have to add up to one')
    ws().get_by_role('button', name='Check my reason').click()
    expect(ws().get_by_label('Your attempt')).to_be_visible()
    expect(ws().get_by_text('Continue from step 3')).to_be_visible()
    assert 'STEPS ALREADY ACCEPTED: \n1. exponentiate: [1, 3]' in grades[-1], grades[-1][:400]
    ws().get_by_label('Your attempt').fill('divide: [0.25, 0.75]')
    ws().get_by_role('button', name='Grade my steps').click()
    expect(ws().locator('.work-step .grade')).to_have_text(['Good', 'Shown', 'Brilliant'])
    expect(ws().locator('.score')).to_contain_text('78')
    assert 'sum: 1 + 3 = 4' in grades[-1], 'the shown step is part of the accepted route'
    shot('work-done')
    ws().get_by_label('Ways to practice', exact=True).click(); ws().get_by_role('button', name='Step workspace').click()
    expect(ws().locator('.tab.on')).to_have_attribute('aria-label', 'Step workspace')
    n0 = len(calls)
    ws().get_by_label('Current step').fill('$e^{0} = 1$'.replace('{0}', '0'))
    expect(ws().locator('.katex').first).to_be_visible()
    ws().get_by_label('Current step').press('Control+Enter')
    expect(ws().get_by_text('Step 2', exact=True)).to_be_visible()
    assert len(calls) == n0, 'exact step should not call the model'
    ws().get_by_role('button', name='Back', exact=True).click(); expect(ws()).to_have_count(0)
    page.get_by_role('button', name='Resume').click(); expect(ws()).to_have_count(1)
    ws().get_by_label('Current step').fill('each is one half'); ws().get_by_role('button', name='Check step').click()
    shot('steps'); record().click()
    print('work it out: every step graded, hint at the wrong step, fix + reason, continue from there (78); step workspace still checks locally')

    page.get_by_role('button', name='Start', exact=True).click()
    expect(ws().locator('.tab.on')).to_have_attribute('aria-label', 'Code sandbox', timeout=120000)
    ws().get_by_role('button', name='Run tests').click()
    expect(ws().get_by_text('0/2', exact=False).first).to_be_visible(timeout=120000)
    expect(ws().get_by_label('Editor theme')).to_have_count(0)
    expect(ws().locator('.cm-editor')).to_have_css('background-color', 'rgb(255, 255, 255)')
    ws().locator('.cm-content').click(); page.keyboard.press('ControlOrMeta+a'); page.keyboard.press('Delete')
    page.keyboard.insert_text("import math\ndef softmax(xs):\n    e=[math.exp(x) for x in xs]\n    print('ran')\n    return [v/sum(e) for v in e]\n")
    expect(ws().locator('.score')).to_contain_text('2/2', timeout=60000)
    ws().get_by_role('tab', name='Console').click()
    expect(ws().locator('.console')).to_contain_text('ran')
    shot('code'); record().click()
    print('code IDE: task beside the editor, tests and console in tabs under it, reran tests as I typed')

    page.get_by_role('button', name='Start', exact=True).click()
    expect(ws().locator('.tab.on')).to_have_attribute('aria-label', 'Retrieval drill')
    ws().get_by_label('Your answer').fill('1/sqrt(d_k)'); ws().get_by_label('Your answer').press('Enter')
    ws().get_by_label('Your answer').press('Enter')
    expect(ws().locator('.flash .back')).to_have_count(0)
    ws().get_by_role('button', name='Show answer').click()
    expect(ws().locator('.flash .back')).to_have_text('softmax'); shot('drill')
    page.keyboard.press('2'); expect(ws().locator('.score')).to_have_text('2/2'); record().click()
    print('drill: exact answer auto-counted, blank Enter does nothing, Show answer flips, key 2 = had it')

    page.get_by_role('button', name='Start', exact=True).click()
    expect(ws().locator('.tab.on')).to_have_attribute('aria-label', 'Simulation')
    frame = ws().frame_locator('iframe.sim')
    expect(frame.locator('svg rect')).to_have_count(3)
    first = frame.locator('svg text').first.text_content()
    frame.locator('input[type=range]').fill('0.1')
    expect(frame.locator('svg text').first).not_to_have_text(first)
    assert ws().locator('iframe.sim').get_attribute('sandbox') == 'allow-scripts'
    leak = frame.locator('body').evaluate("() => { try { return String(localStorage.length) } catch (e) { return 'blocked' } }")
    ws().get_by_label('Your prediction').fill('The biggest one takes everything')
    ws().get_by_role('button', name='Check').click(); shot('sim')
    ws().get_by_role('button', name='I predicted that').click(); record().click()
    print(f'simulation: bars redraw on slider, sandboxed; storage from inside frame: {leak}; network from model code: {net or "blocked"}')
    b.close()
print('model calls:', len(calls)); check_errors(errors, allow=('about:srcdoc',))
