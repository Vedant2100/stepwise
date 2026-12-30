# TEMP: pictures of the page a learner lands on after importing a repo, making a climb from a post, and starting a climb, at computer and phone sizes, for review.
import json
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, OUT, PYO, route_reply, message

SECTIONS = [('Arrays & Hashing', 9), ('Two Pointers', 5), ('Sliding Window', 6), ('Stack', 7), ('Binary Search', 7), ('Linked List', 11), ('Trees', 15), ('Tries', 3),
            ('Heap / Priority Queue', 7), ('Backtracking', 9), ('Graphs', 13), ('Advanced Graphs', 6), ('1-D Dynamic Programming', 12), ('2-D Dynamic Programming', 11),
            ('Greedy', 8), ('Intervals', 6), ('Math & Geometry', 8), ('Bit Manipulation', 7)]
NAMES = {'Arrays & Hashing': ['Contains Duplicate', 'Valid Anagram', 'Two Sum', 'Group Anagrams', 'Top K Frequent Elements', 'Encode and Decode Strings', 'Product of Array Except Self', 'Valid Sudoku', 'Longest Consecutive Sequence']}
SOL = 'class Solution:\n    def solve(self, nums):\n        return nums\n'
def ex(i, sec, k):
    title = NAMES.get(sec, [])[k] if k < len(NAMES.get(sec, [])) else f'{sec} problem {k + 1}'
    return {"id": f"python/{i:04d}.py", "title": title, "section": sec, "difficulty": ['Easy', 'Medium', 'Hard'][k % 3], "brief": "", "link": f"https://leetcode.com/problems/p{i}/", "hints": [], "runtime": "python",
            "files": {"problem": None, "solution": {"path": f"python/{i:04d}.py", "text": SOL}, "tests": None}, "tests": [], "module": "", "write": True}
xs = []
for sec, n in SECTIONS:
    for k in range(n): xs.append(ex(len(xs), sec, k))
PACK = {"kind": "stepwise.exercise-pack", "version": 1, "source": {"url": "https://github.com/neetcode-gh/leetcode", "owner": "neetcode-gh", "repo": "leetcode", "ref": 'e' * 40, "path": ""}, "title": "NeetCode 150", "exercises": xs}
WRITTEN = {"brief": "Return `true` if any value appears at least twice in `nums`.", "starter": "class Solution:\n    def containsDuplicate(self, nums):\n        pass\n",
           "tests": [{"name": "dup", "code": "assert Solution().containsDuplicate([1, 2, 1])"}]}
POST = ("Attention lets every token look at every other token. That is the core move.\n\n"
        "Scores are scaled by the square root of the key size so softmax does not saturate.\n\n"
        "Multiple heads let the model attend to different relationships at once.")
def idea(name, excerpt, k):
    return {"name": name, "excerpt": excerpt, "takeaway": f"{name} in one line.", "gloss": "",
            "predict": {"ask": f"Guess: why {name.lower()}?", "options": [f"right {k}", f"wrong {k}a"], "answer": 0},
            "recall": {"ask": f"Recall: {name.lower()}?", "options": [f"yes {k}", f"no {k}"], "answer": 0}}
IDEAS = {"title": "Attention, briefly", "ideas": [idea("Every token sees all", "Attention lets every token look at every other token.", 1),
         idea("Scaling", "Scores are scaled by the square root of the key size so softmax does not saturate.", 2), idea("Many heads", "Multiple heads let the model attend to different relationships at once.", 3)],
         "flow": [{"from": 0, "to": 1, "label": "needs"}], "highlights": []}
def llm(route):
    p = json.loads(route.request.post_data)["prompt"]
    if route_reply(p): return route.fulfill(json={"text": json.dumps(route_reply(p))})
    if 'Write a practice version' in p: return route.fulfill(json={"text": json.dumps(WRITTEN)})
    route.fulfill(json={"text": json.dumps(IDEAS)})
def cdn(route):
    f = PYO / route.request.url.split('/full/')[1].split('?')[0]
    if not f.exists(): return route.fulfill(status=404, body='')
    ct = {'.wasm': 'application/wasm', '.json': 'application/json', '.zip': 'application/zip'}.get(f.suffix, 'text/javascript')
    route.fulfill(body=f.read_bytes(), headers={'content-type': ct, 'access-control-allow-origin': '*'})

def page(b, vp):
    p = b.new_context(viewport=vp).new_page()
    p.add_init_script("try { if (!sessionStorage.getItem('seeded')) { localStorage.clear(); localStorage.setItem('stepwise.code', 'x'); sessionStorage.setItem('seeded', '1') } } catch {}")
    p.route('**/api/llm', llm); p.route('https://cdn.jsdelivr.net/pyodide/**', cdn)
    return p

with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    for label, vp in (('pc', {'width': 1280, 'height': 820}), ('phone', {'width': 390, 'height': 844})):
        # 1. Import a repo.
        p = page(b, vp); p.route('**/api/ingest', lambda r: r.fulfill(json=PACK))
        p.goto(BASE + '/'); p.wait_for_timeout(800)
        message(p).fill('/import https://github.com/neetcode-gh/leetcode'); message(p).press('Enter')
        p.wait_for_timeout(6000); p.screenshot(path=f'{OUT}/land-{label}-repo.png')
        print('EDGES', label, p.evaluate('''() => { const r = (s) => { const e = document.querySelector(s); return e ? Math.round(e.getBoundingClientRect().right) : null }
          return { share: r('.share-btn svg'), bar: r('.now-line'), count: r('.now-climb p'), section: r('.outline-chev'), row: r('.ws-ahead li .row-go svg'), head: r('.main-head'), wrap: r('.wrap.now .ws-ahead') } }''')); p.screenshot(path=f'{OUT}/land-{label}-repo-full.png', full_page=True)
        p.close()
        # 2. A climb from one post.
        p = page(b, vp); p.route('**/api/ingest', lambda r: r.fulfill(json={"title": "Attention post", "text": POST}))
        p.goto(BASE + '/'); p.wait_for_timeout(800)
        message(p).fill('https://blog.example/attention'); message(p).press('Enter')
        d = p.locator('.ingest'); expect(d.locator('.reps-progress li')).to_have_count(3, timeout=20000)
        d.get_by_role('button', name='Remember it', exact=True).first.click()
        for ans in ['yes 1', 'yes 2', 'yes 3']:
            d.locator('.reps-option', has_text=ans).click()
        d.get_by_role('button', name='Done').click(); p.wait_for_timeout(2500)
        p.screenshot(path=f'{OUT}/land-{label}-post.png')
        p.close()
        # 3. Start the featured climb from Home.
        p = page(b, vp); p.route('**/api/ingest', lambda r: r.fulfill(status=500, json={}))
        p.goto(BASE + '/'); p.locator('.climb-hero').get_by_role('button', name='Start the climb').click()
        p.wait_for_timeout(4000); p.screenshot(path=f'{OUT}/land-{label}-climb.png')
        p.close()
    b.close()
