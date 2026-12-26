import json, re
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, OUT, check_errors, route_reply

def chapter(name, topic): return f"{name}\n\n" + "\n\n".join(f"Paragraph {i} about {topic}. " + "More words on the same idea. " * 8 for i in range(60))
BOOK = "\n\n".join([chapter('Chapter 1: Tokenizers', 'byte pair encoding merges'), chapter('Chapter 2: Attention', 'softmax attention heads'), chapter('Chapter 3: Optimizers', 'adam momentum warmup')] * 3)
PLAN = {"title": "The book", "concepts": [{"id": "att", "name": "Attention heads", "type": "recall", "summary": "how softmax attention heads weigh tokens", "prereqs": []}]}
DRILL = {"cards": [{"front": "Q?", "back": "a"}]}
calls = []
def llm(route):
    body = json.loads(route.request.post_data); p = body["prompt"]; calls.append(body)
    if route_reply(p): return route.fulfill(json={"text": json.dumps(route_reply(p))})
    if "consecutive sections of" in p:
        n = len(re.findall(r"SECTION \d+:", p))
        return route.fulfill(json={"text": json.dumps({"sections": [{"title": f"Sec {i}", "summary": "about " + ("attention" if "softmax" in p else "other things")} for i in range(n)]})})
    route.fulfill(json={"text": json.dumps(PLAN if "Break the objective" in p else DRILL)})
errors = []
with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    p = b.new_context(viewport={'width': 1280, 'height': 860}).new_page()
    p.route('**/api/llm', llm); p.on('pageerror', lambda e: errors.append(str(e)))
    p.goto(BASE + '/')
    p.locator('input[type=file]').set_input_files({'name': 'book.txt', 'mimeType': 'text/plain', 'buffer': BOOK.encode()})
    expect(p.locator('.file-chip')).to_contain_text('book.txt')
    msg = p.get_by_role('textbox').first; msg.fill('Learn this book'); msg.press('Enter')
    expect(p.locator('.ws.open')).to_have_count(1, timeout=30000)
    maps = [c for c in calls if "consecutive sections of" in c["prompt"]]
    assert len(BOOK) > 100_000 and len(maps) >= 2 and all(c["model"] == "haiku" for c in maps), (len(BOOK), len(maps))
    plan = next(c for c in calls if "Break the objective" in c["prompt"])
    assert "a map of its" in plan["prompt"] and len(plan["prompt"]) < 40_000 and plan["model"] == "sonnet", (len(plan["prompt"]), plan["model"])
    print(f'1. a {len(BOOK)//1000}k-character file is mapped with Haiku in {len(maps)} calls; the plan sees the map, not the whole book')
    step = calls[-1]["prompt"]
    assert "the sections about this concept" in step and "softmax attention heads" in step and "byte pair" not in step, step[:400]
    print('2. the step gets only the passages about its concept')
    t = p.evaluate("JSON.parse(localStorage.getItem('stepwise.v1')).tracks[0]")
    assert len(json.dumps(t)) < 60_000 and 'book' in t, len(json.dumps(t))
    print('3. what syncs is the map, not the book:', len(json.dumps(t)), 'bytes')
    p.goto(BASE + '/goal/' + t['id']); calls.clear()
    p.get_by_role('button', name='Goals', exact=True).click(); p.get_by_role('complementary', name='Objectives').get_by_role('button', name='Steps and progress').click(); p.locator('.pg-step', has_text='Attention heads').click()
    expect(p.locator('.ws.open')).to_have_count(1)
    p.wait_for_timeout(500)
    assert any("the sections about this concept" in c["prompt"] for c in calls), [c["prompt"][:120] for c in calls]
    print('4. after a reload the full text comes back from this device')
    b.close()
check_errors(errors)
