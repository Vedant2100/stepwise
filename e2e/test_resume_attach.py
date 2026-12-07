import json
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, check_errors, route_reply
JD = b'Research Engineer at Engramme. You will run the on-call rotation for our inference fleet and lead incident reviews. ' * 4
RESUME = b'Jordan Lee. Senior software engineer at Acme, 2019-2025. Led the on-call rotation for the payments API and cut paging by 40%. ' * 4
PLAN = {"title": "On-call interview", "concepts": [{"id": "incident-response", "name": "Incident response", "type": "interview", "summary": "Walk through an outage you handled.", "prereqs": []}]}
BAD = {"title": "Broken", "concepts": [{"name": "", "type": "nonsense"}]}
IV = {"role": "Hiring manager", "questions": [{"ask": "Tell me about an outage you led.", "seconds": 60, "strong": ["timeline"], "followup": "What changed after?"}]}
seen = []
def llm(route):
    p = json.loads(route.request.post_data)["prompt"]; seen.append(p)
    if route_reply(p): return route.fulfill(json={"text": json.dumps(route_reply(p))})
    if 'Break the objective' in p: return route.fulfill(json={"text": json.dumps(BAD if 'quantum' in p else PLAN)})
    route.fulfill(json={"text": json.dumps(IV)})
errors = []
with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    p = b.new_page(viewport={'width': 1280, 'height': 860})
    p.route('**/api/llm', llm); p.on('pageerror', lambda e: errors.append(str(e)))
    p.goto(BASE + '/')
    p.locator('input[type=file]').set_input_files([{'name': 'Engramme JD.txt', 'mimeType': 'text/plain', 'buffer': JD}, {'name': 'resume.txt', 'mimeType': 'text/plain', 'buffer': RESUME}])
    expect(p.locator('.composer .file-chip')).to_have_count(2)
    expect(p.locator('.composer .file-chip').nth(1)).to_contain_text('resume.txt')
    p.get_by_label('Message').fill('Help me prepare for a senior engineer on call interview.'); p.get_by_label('Message').press('Enter')
    expect(p.locator('.composer .file-chip')).to_have_count(0)
    expect(p.locator('.ws.open')).to_have_count(1)
    sent = json.loads(p.evaluate("JSON.stringify([...document.querySelectorAll('.msg-files .file-chip')].map(e => e.textContent))"))
    assert sent[-2:] == ['Engramme JD.txt', 'resume.txt'], sent
    plan = next(x for x in seen if 'Break the objective' in x)
    assert "THE LEARNER'S OWN MATERIAL" in plan and 'SOURCE:' not in plan, plan[:400]
    assert 'Engramme JD.txt:\nResearch Engineer' in plan and 'resume.txt:\nJordan Lee' in plan, plan[:600]
    t = json.loads(p.evaluate("localStorage.getItem('stepwise.v1')"))['tracks'][0]
    assert t['source'] == '' and 'Led the on-call rotation' in t['context'] and 'inference fleet' in t['context'], t
    print('1. a job description and a resume attached together both go to an interview goal as the learner\'s material, not as source')
    p.get_by_role('button', name='Back', exact=True).click()
    p.get_by_role('button', name='New goal').click()
    p.locator('input[type=file]').set_input_files({'name': 'qec notes.txt', 'mimeType': 'text/plain', 'buffer': b'Surface codes and stabilizers. ' * 30})
    p.get_by_label('Message').fill('/notes'); p.get_by_label('Message').press('Enter'); p.get_by_label('Message').press('Enter')
    expect(p.get_by_text('Got qec notes.txt as your notes.')).to_be_visible()
    expect(p.locator('.composer .file-chip')).to_contain_text('qec notes.txt')
    p.get_by_label('Message').fill('Understand quantum error correction'); p.get_by_label('Message').press('Enter')
    expect(p.get_by_text('None of the planned concepts were usable.')).to_be_visible()
    expect(p.locator('.composer .file-chip')).to_contain_text('qec notes.txt')
    expect(p.get_by_role('heading', name='What do you want to learn next?')).to_be_visible()
    expect(p.get_by_role('heading', name='On-call interview')).to_have_count(0)
    print('2. /notes keeps the file attached; a plan that fails leaves you on the new-goal screen with the error and the file still attached')
    check_errors(errors)
    b.close()
