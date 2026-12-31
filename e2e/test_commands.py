import json
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, check_errors, route_reply, message

POST = "Sakana's continuous memory model keeps a running state across steps so each step builds on the last.\n\nIt avoids rereading the whole context. That makes long tasks cheaper.\n\nThe model learns what to write and what to forget."
def idea(name, excerpt):
    return {"name": name, "excerpt": excerpt, "takeaway": name + ".", "gloss": "",
            "predict": {"ask": "Guess?", "options": ["a", "b"], "answer": 0}, "recall": {"ask": "Recall?", "options": ["a", "b"], "answer": 0}}
IDEAS = {"title": "Continuous memory", "ideas": [idea("Running state", "keeps a running state across steps so each step builds on the last"), idea("No rereading", "It avoids rereading the whole context."), idea("Learned forgetting", "The model learns what to write and what to forget.")], "flow": [], "highlights": []}
errs = []
with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    p = b.new_page(viewport={'width': 1280, 'height': 820})
    p.on('pageerror', lambda e: errs.append(str(e)))
    p.add_init_script("try { if (!sessionStorage.getItem('seeded')) { localStorage.clear(); localStorage.setItem('stepwise.code', 'x'); sessionStorage.setItem('seeded', '1') } } catch {}")
    fetched = []
    p.route('**/api/ingest', lambda r: (fetched.append(json.loads(r.request.post_data).get('url')), r.fulfill(json={"title": "Sakana CMM", "text": POST}))[1])
    p.route('**/api/llm', lambda r: r.fulfill(json={"text": json.dumps(route_reply(json.loads(r.request.post_data)["prompt"]) or IDEAS)}))
    p.goto(BASE + '/')
    box = message(p)
    box.fill('/')
    menu = p.get_by_role('listbox', name='Commands')
    expect(menu).to_be_visible()
    expect(menu.get_by_role('option')).not_to_have_count(0)
    box.fill('/bl')
    expect(menu.get_by_role('option')).to_have_count(1)
    box.press('Tab')
    expect(box).to_have_value('/read ')
    print('1. typing / opens the command menu; /bl narrows it to /read and Tab fills it in')
    box.fill('')
    expect(p.get_by_role('group', name='What Stepwise can do')).to_have_count(0)
    expect(p.get_by_role('link', name='Connect your AI')).to_have_count(0)
    add = p.get_by_role('button', name='Import', exact=True)
    if p.viewport_size['width'] > 760:  # New goal is a plain field on a hairline, with + on its left: no outline, no rounded box
        bar = p.locator('.composer.centered .cbar')
        look = bar.evaluate("e => { const c = getComputedStyle(e); return [c.borderTopWidth, c.borderLeftWidth, c.borderBottomWidth, c.borderTopLeftRadius, c.boxShadow] }")
        assert look == ['0px', '0px', '1px', '0px', 'none'], look
        assert add.bounding_box()['x'] < box.bounding_box()['x'], 'the + sits on the left of the field'
    add.click()
    menu = p.get_by_role('menu', name='Import')
    expect(menu.get_by_role('menuitem').locator('b')).to_have_text(['Import from GitHub', 'Key ideas from a post', 'Climb from posts', 'Merge several posts', 'Practice from your notes', 'Attach a file'])
    menu.get_by_role('menuitem', name='Key ideas from a post').click()
    expect(menu).to_have_count(0)
    chip = p.locator('.mode-chip')
    expect(chip).to_contain_text('Key ideas from a post')
    expect(box).to_have_attribute('placeholder', 'Paste links to posts, one per line'); expect(box).to_be_focused()
    expect(p.locator('.cbar > .btn').last).to_have_accessible_name('Go')
    box.press('Escape'); expect(chip).to_have_count(0)
    add.click(); menu.get_by_role('menuitem', name='Key ideas from a post').click()
    chip.get_by_role('button', name='Clear Key ideas from a post').click(); expect(chip).to_have_count(0)
    add.click(); p.keyboard.press('Escape'); expect(menu).to_have_count(0)
    print('2. + opens a menu of what you can bring in; one sets what the box is for, and Escape or the chip\'s x clears it')
    add.click(); menu.get_by_role('menuitem', name='Key ideas from a post').click()
    box.fill('https://pub.sakana.ai/cmm/'); box.press('Enter')
    expect(p.locator('.skim-dot')).to_have_count(3)
    assert fetched == ['https://pub.sakana.ai/cmm/'], fetched
    print('3. Distill a post with a link reads the post in the reader, the same as /blog')
    b.close()
check_errors(errs)
