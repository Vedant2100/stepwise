import json
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, check_errors, route_reply

# Brave (and the Android app) have no working speech service: the interview room records the
# microphone itself and transcribes on the device. Chrome's fake microphone plays a beep; the
# speech model is replaced by a stub worker so the test needs no download.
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
Object.defineProperty(window, 'speechSynthesis', { value: { speak(){}, cancel(){} } });
window.__stt = { loads: 0, pieces: 0 };
window.__stepwiseSttWorker = () => {
  const w = { onmessage: null, postMessage(m) {
    if (m.type === 'load') { window.__stt.loads++; setTimeout(() => { w.onmessage({ data: { type: 'progress', loaded: 5, total: 10 } }); w.onmessage({ data: { type: 'ready' } }) }, 50) }
    if (m.type === 'transcribe') { window.__stt.pieces++; const n = window.__stt.pieces; setTimeout(() => w.onmessage({ data: { type: 'text', id: m.id, text: n === 1 ? 'the halving step assumes order' : 'so unsorted input breaks it' } }), 300) }
  } };
  return w;
};
"""
errors = []
with sync_playwright() as pw:
    b = pw.chromium.launch(**{**LAUNCH, 'args': LAUNCH['args'] + ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']})
    ctx = b.new_context(viewport={'width': 1280, 'height': 860}, permissions=['microphone'])
    p = ctx.new_page()
    p.add_init_script(BRAVE); p.route('**/api/llm', llm); p.on('pageerror', lambda e: errors.append(str(e)))
    p.goto(BASE + '/')
    p.get_by_label('Message').fill('Binary search interview'); p.get_by_label('Message').press('Enter')
    ws = p.locator('.ws.open')
    expect(ws.get_by_role('button', name='Start answering')).to_be_visible()
    ws.get_by_role('button', name='Start answering').click()
    expect(ws.locator('.live')).to_be_visible()
    p.wait_for_timeout(4500)  # a few seconds of the fake microphone's beeps
    ws.get_by_role('button', name='Done answering').click()
    expect(ws.locator('.score')).to_contain_text('82', timeout=20000)
    stt = p.evaluate('window.__stt')
    assert stt['loads'] == 1 and stt['pieces'] >= 1, stt
    assert 'the halving step assumes order' in graded[-1], graded[-1][-400:]
    assert p.evaluate("localStorage.getItem('stepwise.stt')") is None, 'Brave goes straight to the device engine'
    print(f"dictation on the device: microphone recorded, {stt['pieces']} piece(s) transcribed, the full answer was graded")
    b.close()
check_errors(errors)
