import json
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, PYO, check_errors, route_reply, message

SHA = 'c' * 40
PROBLEM = '"""\nExercise 01: Add and divide\n\nDifficulty: Easy\n\nImplement add(a, b) and safe_div(a, b).\n"""\n\ndef add(a, b):\n    pass\n\ndef safe_div(a, b):\n    pass\n'
SOLUTION = 'def add(a, b):\n    return a + b\n\ndef safe_div(a, b):\n    return a / b\n'
TESTS = 'import pytest\nfrom .solution import add, safe_div\n\nclass TestAdd:\n    def test_small(self):\n        assert add(1, 2) == 3\n\n    def test_float(self):\n        assert add(0.1, 0.2) == pytest.approx(0.3)\n\ndef test_div_zero():\n    with pytest.raises(ZeroDivisionError):\n        safe_div(1, 0)\n'
method = lambda c, m: f"_t = {c}()\nif hasattr(_t, 'setup_method'): _t.setup_method(None)\n_t.{m}()"
EXERCISES = [
    {"id": "ex/01_basics/ex01_add", "title": "Add and divide", "section": "Basics", "difficulty": "Easy", "brief": PROBLEM.split('"""')[1].strip(), "runtime": "browser", "needs": [],
     "files": {"problem": {"path": "ex/01_basics/ex01_add/problem.py", "text": PROBLEM}, "solution": {"path": "ex/01_basics/ex01_add/solution.py", "text": SOLUTION}, "tests": {"path": "ex/01_basics/ex01_add/test_solution.py", "text": TESTS}},
     "tests": [{"name": "Add: small", "call": method("TestAdd", "test_small")}, {"name": "Add: float", "call": method("TestAdd", "test_float")}, {"name": "div zero", "call": "test_div_zero()"}], "module": "solution.py"},
    {"id": "ex/02_torch/ex01_rmsnorm", "title": "RMSNorm", "section": "Torch", "difficulty": "Medium", "brief": "Implement RMSNorm.", "runtime": "server", "needs": ["torch"],
     "files": {"problem": {"path": "ex/02_torch/ex01_rmsnorm/problem.py", "text": "import torch\n\ndef rms_norm(x):\n    pass\n"}, "solution": {"path": "ex/02_torch/ex01_rmsnorm/solution.py", "text": "import torch\n"}, "tests": {"path": "ex/02_torch/ex01_rmsnorm/test_solution.py", "text": "import torch\n\ndef test_shape():\n    pass\n"}},
     "tests": [{"name": "shape", "call": "test_shape()"}], "module": "solution.py"},
]
PACK = {"kind": "stepwise.exercise-pack", "version": 1, "source": {"url": "https://github.com/acme/drills", "owner": "acme", "repo": "drills", "ref": SHA, "path": ""}, "title": "Drills", "exercises": EXERCISES}
asked = []
def ingest(route):
    body = json.loads(route.request.post_data); asked.append(body.get('repo'))
    route.fulfill(json=PACK)
def llm(route):
    p = json.loads(route.request.post_data)["prompt"]
    if route_reply(p): return route.fulfill(json={"text": json.dumps(route_reply(p))})
    raise AssertionError('an imported exercise asked the model for: ' + p[:80])
def cdn(route):
    f = PYO / route.request.url.split('/full/')[1].split('?')[0]
    if not f.exists(): return route.fulfill(status=404, body='')
    ct = {'.wasm': 'application/wasm', '.json': 'application/json', '.zip': 'application/zip'}.get(f.suffix, 'text/javascript')
    route.fulfill(body=f.read_bytes(), headers={'content-type': ct, 'access-control-allow-origin': '*'})

errors = []
with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    ctx = b.new_context(viewport={'width': 1280, 'height': 820})
    p = ctx.new_page()
    p.route('**/api/ingest', ingest); p.route('**/api/llm', llm); p.route('https://cdn.jsdelivr.net/pyodide/**', cdn)
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.goto(BASE + '/')
    message(p).fill('https://github.com/acme/drills'); message(p).press('Enter')
    expect(p.get_by_text('Imported 2 exercises from Drills.', exact=True)).to_be_visible()
    ws = lambda: p.locator('.ws.open')
    expect(ws().locator('.tab.on')).to_have_attribute('aria-label', 'Code sandbox', timeout=120000)
    expect(ws().locator('.cm-content')).to_contain_text('def safe_div(a, b):')
    expect(ws().get_by_text('Implement add(a, b) and safe_div(a, b).')).to_be_visible()
    assert ws().locator('.pane').first.locator('a').count() == 0, 'the task pane has no file links'
    assert '"""' not in ws().locator('.cm-content').inner_text(), 'the description is not repeated in the editor'
    ws().get_by_role('button', name='Run tests').click()
    expect(ws().locator('.score')).to_contain_text('0/3', timeout=120000)
    ws().locator('.cm-content').click(); p.keyboard.press('Control+A'); p.keyboard.press('Delete')
    p.keyboard.insert_text(SOLUTION)
    expect(ws().locator('.score')).to_contain_text('3/3', timeout=60000)
    print('1. a GitHub repo link imports its own exercises: the starter file, the task text, and its pytest tests run unchanged against your code (0/3, then 3/3)')
    ws().get_by_role('button', name='Record 100/100').click()
    p.get_by_role('button', name='Start', exact=True).click()
    run = lambda: ws().get_by_role('button', name='Run tests')
    expect(run()).to_be_visible(timeout=60000)
    p.route('**/api/pytorch', lambda r: r.fulfill(status=503, json={"error": "PyTorch runs aren’t available right now. Try again later."}))
    run().click()
    expect(ws().get_by_text('PyTorch runs aren’t available right now.')).to_be_visible()
    sent, codes = [], []
    def colab(route):
        sent.append(json.loads(route.request.post_data))
        if not codes: return route.fulfill(status=401, json={"error": "Sign in to Google to use Colab.", "signIn": "https://accounts.google.com/o/oauth2/auth?x=1"})
        route.fulfill(json={"setup": None, "stdout": "torch 2.6", "tests": [{"name": "shape", "ok": True, "err": "", "ms": 3.1}]})
    def signin(route):
        codes.append(json.loads(route.request.post_data)['code'])
        route.fulfill(json={"ok": True})
    p.unroute('**/api/pytorch'); p.route('**/api/pytorch', colab); p.route('**/api/pytorch/signin', signin)
    run().click()
    expect(ws().get_by_role('link', name='Sign in with Google')).to_have_attribute('href', 'https://accounts.google.com/o/oauth2/auth?x=1')
    ws().get_by_label('Hint or solution').click(); expect(ws().get_by_role('button', name='Solution (caps score at 50)')).to_be_visible(); ws().get_by_label('Hint or solution').click()
    ws().get_by_label('Google authorization code').fill('4/abc')
    ws().get_by_role('button', name='Continue').click()
    expect(ws().locator('.score')).to_contain_text('1/1')
    assert codes == ['4/abc'] and len(sent) == 2, (codes, sent)
    assert sent[0]['module'] == 'solution.py' and sent[0]['code'].startswith('import torch') and 'test_shape()' in sent[0]['tests'][0]['code'], sent
    ws().get_by_role('button', name='Record 100/100').click()
    print('2. a PyTorch exercise runs its own tests on the server, shows its errors, and signs in to Google inside the page when the local version uses Colab')
    message(p).fill('https://github.com/acme/drills'); message(p).press('Enter')
    expect(p.get_by_text('You already imported these exercises, so I opened them.')).to_be_visible()
    t = json.loads(p.evaluate("localStorage.getItem('stepwise.v1')"))['tracks']
    goals = [x for x in t if x.get('pack')]
    sources = [x for x in t if x.get('reading', {}).get('url') == 'https://github.com/acme/drills']
    assert len(goals) == 1 and len(sources) == 1 and goals[0]['pack']['ref'] == SHA and 'seeded' not in goals[0] and len(json.dumps(goals[0])) < 3000, t
    print('3. the climb stores only the repo and commit, not the files, and the same link opens it instead of importing twice')
    check_errors(errors)
    b.close()
