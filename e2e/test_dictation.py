import json
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, check_errors, route_reply, message, fake_voice

PLAN = {"title": "Binary search interview", "concepts": [{"id": "sorted", "name": "Sorted-input precondition", "type": "interview", "summary": "Why sorted input.", "prereqs": []}]}
IV = {"role": "Software engineer interviewer", "questions": [{"ask": "Why does binary search need sorted input?", "seconds": 30, "strong": ["halving relies on order"], "followup": ""}]}
graded = []
def llm(route):
    p = json.loads(route.request.post_data)["prompt"]
    if route_reply(p): return route.fulfill(json={"text": json.dumps(route_reply(p))})
    if 'Break the objective' in p: out = PLAN
    elif 'Mock interview question' in p:
        graded.append(p); out = {"score": 82, "verdict": "Clear", "weak": "", "missing": [], "tighter": "", "followup": ""}
    else: out = IV
    route.fulfill(json={"text": json.dumps(out)})

BRAVE = """
Object.defineProperty(navigator, 'brave', { value: { isBrave: () => Promise.resolve(true) } });
Object.defineProperty(window, 'speechSynthesis', { value: { speak(){}, cancel(){}, getVoices(){ return [] } } });
"""
errors = []
with sync_playwright() as pw:
    b = pw.chromium.launch(**{**LAUNCH, 'args': LAUNCH['args'] + ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']})
    ctx = b.new_context(viewport={'width': 1280, 'height': 860}, permissions=['microphone'])
    p = ctx.new_page()
    p.add_init_script(BRAVE); p.route('**/api/llm', llm); pieces = []
    fake_voice(p, heard=lambda n: (pieces.append(n), 'the halving step assumes order' if n == 1 else 'so unsorted input breaks it')[1]); p.on('pageerror', lambda e: errors.append(str(e)))
    p.goto(BASE + '/')
    message(p).fill('Binary search interview'); message(p).press('Enter')
    ws = p.locator('.ws.open')
    expect(ws.get_by_role('button', name='Start answering')).to_be_visible()
    ws.get_by_role('button', name='Start answering').click()
    expect(ws.locator('.live')).to_be_visible()
    p.wait_for_timeout(4500)
    ws.get_by_role('button', name='Done answering').click()
    expect(ws.locator('.score')).to_contain_text('82', timeout=20000)
    assert len(pieces) >= 1, pieces
    expect(ws.get_by_text('one-time download')).to_have_count(0)
    assert 'the halving step assumes order' in graded[-1], graded[-1][-400:]
    assert p.evaluate("localStorage.getItem('stepwise.stt')") is None, 'Brave goes straight to the server engine'
    print(f"dictation on the server: microphone recorded, {len(pieces)} piece(s) transcribed, the full answer was graded")
    b.close()
check_errors(errors)
