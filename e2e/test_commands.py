import json
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, check_errors, route_reply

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
    box = p.get_by_label('Message')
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
    feats = p.get_by_role('group', name='What Stepwise can do')
    expect(feats.get_by_role('button')).to_have_text(['Read posts', 'Big picture', 'Climb from posts', 'Your notes', 'Import from GitHub'])
    expect(feats.get_by_role('link', name='Connect your AI')).to_have_attribute('href', '/mcp')
    read = feats.get_by_role('button', name='Read posts')
    read.click(); expect(read).to_have_attribute('aria-pressed', 'true')
    expect(box).to_have_attribute('placeholder', 'Paste links to posts, one per line'); expect(box).to_be_focused()
    expect(p.locator('.cbar .btn').last).to_have_text('Go')
    box.press('Escape'); expect(read).to_have_attribute('aria-pressed', 'false')
    read.click(); read.click(); expect(read).to_have_attribute('aria-pressed', 'false')
    print('2. buttons under the message box name each feature; one sets what the box is for, and Escape or a second click clears it')
    read.click()
    box.fill('https://pub.sakana.ai/cmm/'); box.press('Enter')
    expect(p.locator('.skim-dot')).to_have_count(3)
    assert fetched == ['https://pub.sakana.ai/cmm/'], fetched
    print('3. Read posts with a link reads the post in the reader, the same as /blog')
    b.close()
check_errors(errs)
