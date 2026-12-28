"""The imported course uses the real external route in a sandboxed iframe.
The fixture is deliberately synthetic: browser integration tests must not depend
on the upstream site or mutate an actual learner's progress.
"""
import json, time
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, check_errors

ROOT = 'https://sohumdamani.github.io/SystemDesign-Projects/'
def concept(id, title, kind='concept'):
    return {"id": id, "name": title, "type": kind, "summary": title,
            "prereqs": [], "pL": .3, "attempts": 2, "misses": 0, "review": None}

def launch(id, build=False):
    route = '#/build/rate-limiter' if build else '#/learn/' + id
    label = 'drag-and-connect build challenge' if build else 'interactive lesson'
    return f'[Open the original {label} ↗]({ROOT}{route})\n\n'

track = {"id": "system-design-fixture", "title": "System Design Lab 1 — Foundations",
         "objective": "Interactive lab course", "source": "Original interactive course: " + ROOT,
         "grand": {"id": "system-design-lab", "title": "System Design Lab", "order": 1},
         "concepts": [concept('scale', 'Scale from zero to millions'),
                      concept('estimation', 'Estimation', 'procedure'),
                      concept('rate-limiter-build', 'Rate limiter build challenge')],
         "seeded": {
             "scale": {"question": launch('scale') + "Complete its interactive experiments, calculations, source-code inspection and interview prompts where provided. Then attempt this independent Stepwise checkpoint.\n\n**Your task:** Explain the bottleneck.", "rubric": ["capacity", "bottleneck"], "reference": "The database limits capacity."},
             "estimation": {"problem": launch('estimation') + "Compute 100 + 20.", "steps": [{"expected": "100 + 20", "hint": "Add the values."}, {"expected": "120", "hint": "Sum."}]},
             "rate-limiter-build": {"question": launch('rate-limiter-build', True) + "Explain your design.", "rubric": ["routes", "shared state"], "reference": "Use a shared limiter."}},
         "log": [], "createdAt": int(time.time() * 1000)}
data = {"tracks": [track], "deleted": []}
fixture = """<!doctype html><html><body>
<h1 id="route"></h1><button id="run">Run simulation</button><output id="result">0</output>
<script>document.getElementById('route').textContent=location.hash;
document.getElementById('run').onclick=()=>{const el=document.getElementById('result');el.textContent=String(Number(el.textContent)+1)}</script>
</body></html>"""

errors, llm_calls = [], []
with sync_playwright() as pw:
    browser = pw.chromium.launch(**LAUNCH)
    page = browser.new_page(viewport={"width": 1280, "height": 820})
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.add_init_script(f"if (!sessionStorage.getItem('lab-fixture')) {{ localStorage.setItem('stepwise.v1', {json.dumps(json.dumps(data))}); localStorage.setItem('stepwise.code', 'x'); sessionStorage.setItem('lab-fixture', '1') }}")
    page.route(ROOT + '**', lambda r: r.fulfill(status=200, body=fixture, content_type='text/html'))
    def llm(route):
        llm_calls.append(route.request.url)
        route.fulfill(status=500, body='Unexpected generation')
    page.route('**/api/llm', llm)
    page.goto(BASE + '/goal/system-design-fixture')
    page.get_by_role('button', name='Start', exact=True).click()
    ws = page.locator('.ws.open')
    expect(ws.get_by_role('button', name='Interactive lab', exact=True)).to_have_attribute('aria-current', 'true')
    iframe = ws.locator('iframe.interactive-lab-frame')
    expect(iframe).to_have_attribute('src', ROOT + '#/learn/scale')
    expect(iframe).to_have_attribute('referrerpolicy', 'no-referrer')
    assert 'allow-top-navigation' not in iframe.get_attribute('sandbox')
    f = ws.frame_locator('iframe.interactive-lab-frame')
    expect(f.get_by_role('heading')).to_have_text('#/learn/scale')
    f.get_by_role('button', name='Run simulation').click()
    expect(f.locator('#result')).to_have_text('1')
    ws.get_by_role('button', name='Checkpoint', exact=True).click()
    expect(ws.get_by_text('Explain the bottleneck.', exact=False)).to_be_visible()
    expect(ws.get_by_text('Open the original interactive lesson', exact=False)).to_have_count(0)
    ws.get_by_label('Your explanation').fill('The database is the bottleneck.')
    ws.get_by_role('button', name='Interactive lab', exact=True).click()
    expect(f.locator('#result')).to_have_text('1')
    ws.get_by_role('button', name='Checkpoint', exact=True).click()
    expect(ws.get_by_label('Your explanation')).to_have_value('The database is the bottleneck.')
    # Same workspace, with no fresh model calls even on a previously attempted step.
    assert not llm_calls, llm_calls
    ws.get_by_label('Jump to another step').click()
    ws.get_by_role('button', name='Estimation', exact=False).click()
    expect(ws.locator('iframe.interactive-lab-frame')).to_have_attribute('src', ROOT + '#/learn/estimation')
    ws.get_by_role('button', name='Checkpoint', exact=True).click()
    expect(ws.get_by_text('Compute 100 + 20.', exact=False)).to_be_visible()
    ws.get_by_label('Jump to another step').click()
    ws.get_by_role('button', name='Rate limiter build challenge', exact=False).click()
    expect(ws.locator('iframe.interactive-lab-frame')).to_have_attribute('src', ROOT + '#/build/rate-limiter')
    expect(ws.frame_locator('iframe.interactive-lab-frame').get_by_role('heading')).to_have_text('#/build/rate-limiter')
    assert page.url.startswith(BASE), page.url
    assert not llm_calls, llm_calls
    print('interactive lab: inside Stepwise, exact lesson/build URLs, sandbox, preserved lab and checkpoint state, old estimation schema and review reuse')
    browser.close()
check_errors(errors)
