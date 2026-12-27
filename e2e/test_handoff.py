import base64, json
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, OUT, check_errors

PKG = {
    'v': 1,
    'source': 'Placement portal',
    'role': {'title': 'Controls Engineer', 'company': 'Northwind Systems'},
    'skills': [
        {'name': 'PLC programming', 'required': True, 'evidenced': True},
        {'name': 'Ladder logic', 'required': True, 'evidenced': False},
        {'name': 'SCADA', 'required': False, 'evidenced': False},
    ],
    'facts': ['Wired and tested 12 conveyor stations.'],
    'interview': {'stage': 'recruiter'},
}


def link(pkg):
    return '#prep=' + base64.urlsafe_b64encode(json.dumps(pkg).encode()).decode().rstrip('=')


def page(b, local):
    p = b.new_page(viewport={'width': 1280, 'height': 820})
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.add_init_script("try { if (!sessionStorage.getItem('seeded')) { localStorage.clear(); localStorage.setItem('stepwise.code', 'x'); sessionStorage.setItem('seeded', '1') } } catch {}")
    p.route('**/api/llm', lambda r: r.fulfill(status=500, json={'error': 'no model calls expected'}))
    p.route('**/api/chatgpt', lambda r: r.fulfill(json={'local': True, 'signedIn': False}) if local else r.fulfill(status=404, json={'error': 'Not found'}))
    return p


def goals(p):
    return p.evaluate("(JSON.parse(localStorage.getItem('stepwise.v1') || '{}').tracks || []).map(t => t.title)")


errors = []
with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)

    p = page(b, local=True)
    p.goto(BASE + '/' + link(PKG))
    sheet = p.get_by_role('dialog', name='Prep for Controls Engineer')
    expect(sheet).to_contain_text('Northwind Systems, sent from Placement portal')
    expect(sheet).to_contain_text('2 skill gaps to close: Ladder logic, SCADA')
    expect(sheet).to_contain_text('A recruiter interview round with 9 questions')
    expect(sheet).to_contain_text('It stays on this computer.')
    assert '#prep=' not in p.url, p.url
    assert goals(p) == [], goals(p)
    p.screenshot(path=f'{OUT}/handoff-sheet.png')
    p.set_viewport_size({'width': 390, 'height': 844})
    expect(sheet.get_by_role('button', name='Add to Stepwise')).to_be_in_viewport()
    p.screenshot(path=f'{OUT}/handoff-sheet-phone.png')
    p.set_viewport_size({'width': 1280, 'height': 820})
    sheet.get_by_role('button', name='Add to Stepwise').click()
    expect(sheet).to_have_count(0)
    expect(p.get_by_role('heading', name='Gaps for Controls Engineer')).to_be_visible()
    expect(p.get_by_role('region', name='Next step').get_by_role('heading', name='Ladder logic')).to_be_visible()
    p.wait_for_function("(JSON.parse(localStorage.getItem('stepwise.v1') || '{}').tracks || []).length === 2")
    assert goals(p) == ['Gaps for Controls Engineer', 'Controls Engineer: recruiter round'], goals(p)
    print('1. the local app shows what a role package adds in its own window, and adds it on Add to Stepwise')
    p.close()

    p = page(b, local=True)
    p.goto(BASE + '/' + link(PKG))
    p.get_by_role('dialog', name='Prep for Controls Engineer').get_by_role('button', name='Not now').click()
    expect(p.get_by_role('dialog', name='Prep for Controls Engineer')).to_have_count(0)
    p.goto(BASE + '/' + link(PKG))
    p.keyboard.press('Escape')
    expect(p.get_by_role('dialog', name='Prep for Controls Engineer')).to_have_count(0)
    assert goals(p) == [], goals(p)
    print('2. Not now and Escape add nothing')
    p.close()

    p = page(b, local=False)
    p.goto(BASE + '/' + link(PKG))
    expect(p.get_by_text('This role only opens in Stepwise on your own computer')).to_be_visible()
    expect(p.get_by_role('dialog', name='Prep for Controls Engineer')).to_have_count(0)
    assert goals(p) == [], goals(p)
    print('3. the hosted site refuses a local-only package and keeps nothing')
    p.close()

    p = page(b, local=False)
    p.goto(BASE + '/' + link({**PKG, 'localOnly': False}))
    sheet = p.get_by_role('dialog', name='Prep for Controls Engineer')
    expect(sheet).to_be_visible()
    expect(sheet.get_by_text('It stays on this computer.')).to_have_count(0)
    print('4. a package the sender allows on the hosted site opens there, without the on-this-computer line')
    p.close()

    p = page(b, local=True)
    p.goto(BASE + '/#prep=damaged!!')
    expect(p.get_by_text('The role package in this link is damaged.')).to_be_visible()
    p.goto(BASE + '/' + link({**PKG, 'interview': {'stage': 'onsite'}}))
    expect(p.get_by_text('The interview stage must be one of recruiter, behavioral, technical.')).to_be_visible()
    print('5. a damaged or invalid package says why')
    b.close()

check_errors(errors)
