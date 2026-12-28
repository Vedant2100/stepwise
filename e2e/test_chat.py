import json, re
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, OUT, PYO, check_errors, open_goals, message, fake_voice

SOURCE = ("Attention computes a weighted sum of values. Weights come from a softmax over scaled dot products. "
          "The scaling factor is one over the square root of the key dimension. ") * 6
PLAN = {"title": "Attention", "concepts": [
  {"id": "weighted-sum", "name": "Attention as a weighted sum", "type": "concept", "summary": "Why attention mixes values.", "prereqs": [], "quote": "Attention computes a weighted sum of values"},
  {"id": "softmax", "name": "Softmax by hand", "type": "procedure", "summary": "Compute softmax weights.", "prereqs": ["weighted-sum"], "quote": "Weights come from a softmax"},
  {"id": "impl", "name": "Implement softmax", "type": "skill", "summary": "Code it.", "prereqs": [], "quote": "this quote is invented"},
  {"id": "terms", "name": "Key terms", "type": "recall", "summary": "Names.", "prereqs": [], "quote": "square root of the key dimension"}]}
EX = {
  "explain-it-back question": {"question": "Why is attention a weighted sum?", "rubric": ["values are mixed", "weights sum to 1"], "reference": "Because..."},
  "worked problem": {"problem": "Softmax of [0, 0]", "steps": [{"expected": "exp gives [1,1]", "hint": "exponentiate"}, {"expected": "[0.5, 0.5]", "hint": "normalise"}]},
  "Python coding exercise": {"brief": "Write `softmax(xs)`.", "starter": "def softmax(xs):\n    pass\n", "hints": ["use math.exp"],
     "reference": "import math\ndef softmax(xs):\n    e = [math.exp(x) for x in xs]\n    return [v / sum(e) for v in e]\n",
     "tests": [{"name": "sums to one", "code": "assert abs(sum(softmax([1,2,3])) - 1) < 1e-9"}, {"name": "uniform", "code": "assert softmax([0,0]) == [0.5,0.5]"}, {"name": "bad", "code": "assert softmax([0,0]) == [1,0]"}]},
  "mock interview round": {"role": "Recruiter", "questions": [{"ask": "Tell me about yourself.", "seconds": 60, "strong": ["clear arc"], "followup": "Why this role?"}]},
  "retrieval drill": {"cards": [{"front": "Scaling factor?", "back": "1/sqrt(d_k)"}, {"front": "Normaliser?", "back": "softmax"}]},
}
ROUTES = {"dont wanna practice code": {"action": "adjust", "topic": "no code; focus on my pitch for a recruiter screen", "say": "Got it, reworking your climb.", "suggest": []},
          "hi there": {"action": "chat", "say": "Hi! You're 2 steps up Attention. Ready for the next one?", "suggest": ["next", "progress"]},
          "how am i doing": {"action": "progress", "say": "Here's where you are."},
          "switch to steps": {"action": "switch", "env": "steps", "say": ""},
          "what is a softmax": {"action": "help", "say": "Think about turning scores into probabilities."},
          "next": {"action": "next", "say": ""}}
calls = []
histories = []

def llm(route):
    p = json.loads(route.request.post_data)["prompt"]
    calls.append(p[:30])
    if "Decide what it is" in p: reply = {"kind": "notes", "objective": "", "missing": []}
    elif "LEARNER SAYS" in p:
        histories.append(json.loads(route.request.post_data).get("history") or [])
        said = re.search(r'LEARNER SAYS: """(.*?)"""', p, re.S).group(1).lower()
        reply = next((v for k, v in ROUTES.items() if k in said), {"action": "chat", "say": "ok"})
    elif "They asked to change it" in p: reply = {"title": "Attention, recruiter screen", "concepts": [PLAN["concepts"][0], {"id": "pitch", "name": "Pitch your background", "type": "interview", "summary": "60 seconds.", "prereqs": []}]}
    elif "Break the objective" in p: reply = PLAN
    elif "Grade strictly" in p: reply = {"score": 85, "verdict": "Solid.", "points": [{"met": True, "note": ""}, {"met": False, "note": "never said they sum to one"}]}
    elif "Is the learner's step correct" in p: reply = {"ok": True, "feedback": ""}
    else: reply = next(v for k, v in EX.items() if k in p)
    route.fulfill(json={"text": json.dumps(reply)})

def cdn(route):
    f = PYO / route.request.url.split('/full/')[1].split('?')[0]
    if not f.exists(): return route.fulfill(status=404, body='')
    ct = {'.wasm': 'application/wasm', '.json': 'application/json', '.zip': 'application/zip'}.get(f.suffix, 'text/javascript')
    route.fulfill(body=f.read_bytes(), headers={'content-type': ct, 'access-control-allow-origin': '*'})

errors = []
with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    page = b.new_context(viewport={'width': 1100, 'height': 900}).new_page()
    page.route('**/api/llm', llm); page.route('https://cdn.jsdelivr.net/pyodide/**', cdn)
    fake_voice(page)
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: m.type == 'error' and errors.append(m.text))
    page.goto(BASE + '/')
    send = lambda t: (message(page).fill(t), message(page).press('Enter'))
    ws = lambda: page.locator('.ws.open')
    expect(page.get_by_role('heading', name='What do you want to learn?')).to_be_visible()

    send(SOURCE)
    expect(page.get_by_text("I’ll treat that as source material")).to_be_visible()
    expect(page.locator('.composer .file-chip')).to_contain_text('Pasted text')
    send('Understand and implement attention')
    expect(page.get_by_text(re.compile(r'^Your climb has \d+ steps\.$'))).to_be_visible()
    expect(page.locator('.warn')).to_have_count(1)
    print('1. paste read as notes -> source; objective -> plan (1 ungrounded quote flagged)')

    expect(ws().locator('.tab.on')).to_have_attribute('aria-label', 'Explain it back')
    ws().get_by_label('Your explanation').fill('Attention mixes values with softmax weights.')
    ws().get_by_role('button', name='Submit').click()
    expect(ws().get_by_text('Solid.')).to_be_visible()
    ws().locator('.points li.missed .point-row').first.click()
    expect(ws().get_by_text('never said they sum to one')).to_be_visible()
    ws().get_by_role('button', name='Record it').click()
    expect(ws()).to_have_count(0)
    expect(page.get_by_text('85/100 on Attention as a weighted sum')).to_be_visible()
    print('2. explain-back graded point by point, workspace closes, score reported')

    page.get_by_role('button', name='Start', exact=True).click()
    expect(ws().locator('.tab.on')).to_have_attribute('aria-label', 'Code sandbox', timeout=120000)
    ws().get_by_role('button', name='Run tests').click()
    expect(ws().get_by_text('0/2')).to_be_visible(timeout=120000)
    ws().locator('.cm-content').click(); page.keyboard.press('Control+A'); page.keyboard.press('Delete')
    page.keyboard.insert_text("import math\ndef softmax(xs):\n    e=[math.exp(x) for x in xs]\n    return [v/sum(e) for v in e]\n")
    ws().get_by_role('button', name='Run tests').click()
    expect(ws().get_by_text('2/2')).to_be_visible(timeout=60000)
    page.screenshot(path=f'{OUT}/chat-code-light.png')
    ws().get_by_role('button', name=re.compile('Record 100')).click()
    print('3. code sandbox: real Python, the bad generated test dropped')

    page.get_by_role('button', name='Start', exact=True).click()
    expect(ws().locator('.tab.on')).to_have_attribute('aria-label', 'Retrieval drill')
    ws().get_by_label('Your answer').fill('1/sqrt(d_k)'); ws().get_by_label('Your answer').press('Enter')
    ws().get_by_label('Your answer').fill('normalize'); ws().get_by_role('button', name='Check').click()
    ws().get_by_role('button', name='Missed it').click()
    ws().get_by_role('button', name='Record it').click()
    print('4. retrieval drill')

    page.get_by_role('button', name='Start', exact=True).click()
    expect(ws().locator('.tab.on')).to_have_attribute('aria-label', 'Retrieval drill')
    expect(ws().locator('.nudge')).to_contain_text('Not clicking yet?')
    ws().get_by_label('Ways to practice', exact=True).click(); ws().get_by_role('button', name='More ways to practice').click()
    expect(ws().locator('.ws-rail .tab:not(.rail-more)')).to_have_count(12)
    page.screenshot(path=f'{OUT}/nudge.png')
    ws().get_by_role('button', name='Keep going').click()
    expect(ws().locator('.nudge')).to_have_count(0)
    print('4b. after a miss, the retry offers other workspaces; tabs show the alternatives')
    ws().get_by_role('button', name='Back', exact=True).click()
    send('switch to steps please')
    expect(ws().locator('.tab.on')).to_have_attribute('aria-label', 'Step workspace')
    ws().get_by_role('button', name='Back', exact=True).click()
    page.locator('details.earlier > summary').click()
    expect(page.locator('details.earlier .launch', has_text='Switched to another workspace')).not_to_have_count(0)
    page.locator('details.earlier > summary').click()
    expect(page.locator('.now-card')).not_to_contain_text('In progress')
    expect(page.locator('.now-card').get_by_role('button', name='Skip')).to_have_count(0)
    page.get_by_role('button', name='Resume').click()
    ws().get_by_role('button', name='Back', exact=True).click()
    send('what is a softmax?')
    expect(page.get_by_text('Think about turning scores')).to_be_visible()
    page.get_by_role('button', name='Resume').click()
    for k, a in enumerate(['exp gives 1,1', '0.5 each']):
        ws().get_by_label('Current step').fill(a); ws().get_by_role('button', name='Check step').click()
        expect(ws().get_by_text(f'{k + 1} of 2 steps')).to_be_visible()
    ws().get_by_role('button', name='Record it').click()
    print('5. switch via chat -> step workspace; a question is answered while it is open')

    send('how am i doing')
    expect(page.get_by_role('dialog', name='Steps and progress').locator('details.pg-climb')).to_have_count(1)
    page.get_by_role('button', name='Close steps and progress').click()
    expect(page.get_by_role('dialog', name='Steps and progress')).to_have_count(0)
    if page.locator('.ws.open').count(): page.locator('.ws.open').get_by_role('button', name='Back', exact=True).click()
    page.get_by_role('button', name='Settings').click()
    page.get_by_role('radio', name='Dark').click(); page.wait_for_timeout(400)
    page.screenshot(path=f'{OUT}/settings.png')
    page.get_by_role('button', name='Close settings').click()
    expect(page.locator('html')).to_have_attribute('data-theme', 'dark')
    open_goals(page); page.get_by_role('complementary', name='Objectives').get_by_role('button', name='Steps and progress').click()
    page.screenshot(path=f'{OUT}/chat-progress-dark.png')
    page.keyboard.press('Escape')
    print('6. progress card + dark mode')

    send('hi there')
    expect(page.get_by_text("Hi! You're 2 steps up Attention")).to_be_visible()
    reply = page.locator('.msg.t').last
    expect(reply.get_by_role('button', name='Next exercise')).to_be_visible()
    expect(reply.get_by_role('button', name='How am I doing?')).to_be_visible()
    last = histories[-1]
    assert last and last[-1]['role'] == 'assistant' and any('how am i doing' in m['content'] for m in last), last
    reply.get_by_role('button', name='How am I doing?').click()
    expect(page.get_by_role('dialog', name='Steps and progress').locator('details.pg-climb')).to_have_count(1)
    page.get_by_role('button', name='Close steps and progress').click()
    print('6b. greeting answered with suggestion buttons; recent conversation sent as history')

    send('btw I dont wanna practice code, recruiter screen')
    expect(page.get_by_text('Updated climb: Attention, recruiter screen')).to_be_visible()
    expect(page.locator('.plan-diff')).to_contain_text('Added Pitch your background')
    expect(page.locator('.plan-diff')).to_contain_text('Removed Softmax by hand')
    t = json.loads(page.evaluate("localStorage.getItem('stepwise.v1')"))['tracks'][0]
    assert [c['id'] for c in t['concepts']] == ['weighted-sum', 'pitch'], t['concepts']
    assert t['concepts'][0]['attempts'] == 1 and t['concepts'][0]['pL'] > 0.1, t['concepts'][0]
    print('6c. asking to change the climb rewrites it; kept concepts keep their progress')
    page.reload()
    expect(page.locator('.now-card, .ws.inline').first).to_be_visible()  # a step in the URL reopens in the page
    expect(page.locator('.feed.notice')).to_have_count(0)
    t = json.loads(page.evaluate("localStorage.getItem('stepwise.v1')"))['tracks'][0]
    log = [(l['conceptId'], l['env'], l['defaultEnv'], l['score']) for l in t['log']]
    assert [x[0] for x in log][:4] == ['weighted-sum', 'impl', 'terms', 'terms'] and log[-1][1] == 'steps' and log[-1][2] == 'drill', log
    print('7. persisted; log records recommended vs used environment:', log)
    b.close()
print('model calls:', len(calls)); check_errors(errors)
