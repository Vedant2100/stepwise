import json
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, check_errors, route_reply
RESUME = b'Jordan Lee. Senior software engineer at Acme, 2019-2025. Led the on-call rotation for the payments API and cut paging by 40%. ' * 4
PLAN = {"title": "On-call interview", "concepts": [{"id": "incident-response", "name": "Incident response", "type": "interview", "summary": "Walk through an outage you handled.", "prereqs": []}]}
IV = {"role": "Hiring manager", "questions": [{"ask": "Tell me about an outage you led.", "seconds": 60, "strong": ["timeline"], "followup": "What changed after?"}]}
seen = []
def llm(route):
    p = json.loads(route.request.post_data)["prompt"]; seen.append(p)
    if route_reply(p): return route.fulfill(json={"text": json.dumps(route_reply(p))})
    route.fulfill(json={"text": json.dumps(PLAN if 'Break the objective' in p else IV)})
errors = []
with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    p = b.new_page(viewport={'width': 1280, 'height': 860})
    p.route('**/api/llm', llm); p.on('pageerror', lambda e: errors.append(str(e)))
    p.goto(BASE + '/')
    p.locator('input[type=file]').set_input_files({'name': 'resume.txt', 'mimeType': 'text/plain', 'buffer': RESUME})
    expect(p.locator('.pkg', has_text='attached')).to_contain_text('resume.txt')
    p.get_by_label('Message').fill('Help me prepare for a senior engineer on call interview.'); p.get_by_label('Message').press('Enter')
    expect(p.locator('.ws.open')).to_have_count(1)
    plan = next(x for x in seen if 'Break the objective' in x)
    assert "THE LEARNER'S OWN MATERIAL" in plan and 'Led the on-call rotation' in plan and 'SOURCE:' not in plan, plan[:400]
    t = json.loads(p.evaluate("localStorage.getItem('stepwise.v1')"))['tracks'][0]
    assert t['source'] == '' and 'Led the on-call rotation' in t['context'], t
    expect(p.get_by_text('Add your resume with +')).to_have_count(0)
    print('1. a file attached to an interview goal is planned as the resume, not as source material')
    check_errors(errors)
    b.close()
