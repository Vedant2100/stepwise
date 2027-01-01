import json, re
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, PYO, check_errors, message

SHA = 'e' * 40
REVERSE = '# Definition for singly-linked list.\n# class ListNode:\n#     def __init__(self, x):\n#         self.val = x\n#         self.next = None\n\n\nclass Solution:\n    def reverseList(self, head: ListNode) -> ListNode:\n        prev, curr = None, head\n\n        while curr:\n            temp = curr.next\n            curr.next = prev\n            prev = curr\n            curr = temp\n        return prev\n'
TWO_SUM = 'class Solution:\n    def twoSum(self, nums: List[int], target: int) -> List[int]:\n        prevMap = {}  # val -> index\n\n        for i, n in enumerate(nums):\n            diff = target - n\n            if diff in prevMap:\n                return [prevMap[diff], i]\n            prevMap[n] = i\n'
ex = lambda code, title, section, diff, slug, hints: {"id": f"python/{code}.py", "title": title, "section": section, "difficulty": diff, "brief": "", "link": f"https://leetcode.com/problems/{slug}/", "hints": hints, "runtime": "browser", "needs": [],
    "files": {"problem": None, "solution": {"path": f"python/{code}.py", "text": REVERSE if 'reverse' in code else TWO_SUM}, "tests": None}, "tests": [], "module": "", "write": True}
PACK = {"kind": "stepwise.exercise-pack", "version": 1, "source": {"url": "https://github.com/neetcode-gh/leetcode", "owner": "neetcode-gh", "repo": "leetcode", "ref": SHA, "path": ""}, "title": "NeetCode 150",
        "exercises": [ex("0206-reverse-linked-list", "Reverse Linked List", "Linked List", "Easy", "reverse-linked-list", ["Use two pointers."]), ex("0001-two-sum", "Two Sum", "Arrays & Hashing", "Easy", "two-sum", [])]}
HELP = "def build(xs):\n    head = None\n    for v in reversed(xs):\n        head = ListNode(v, head)\n    return head\n\ndef out(h):\n    r = []\n    while h:\n        r.append(h.val)\n        h = h.next\n    return r\n"
WRITTEN = {"brief": "Turn a singly linked list around so the last node comes first. For `1 -> 2 -> 3` return `3 -> 2 -> 1`.",
           "starter": "from typing import Optional\n\nclass ListNode:\n    def __init__(self, val=0, next=None):\n        self.val = val\n        self.next = next\n\nclass Solution:\n    def reverseList(self, head: Optional[ListNode]) -> Optional[ListNode]:\n        pass\n",
           "tests": [{"name": "three nodes", "code": HELP + "assert out(Solution().reverseList(build([1, 2, 3]))) == [3, 2, 1]"},
                     {"name": "empty", "code": HELP + "assert Solution().reverseList(None) is None"},
                     {"name": "one node", "code": HELP + "assert out(Solution().reverseList(build([7]))) == [7]"},
                     {"name": "wrong on purpose", "code": HELP + "assert out(Solution().reverseList(build([1, 2]))) == [1, 2]"}]}
ANSWER = "from typing import Optional\n\nclass ListNode:\n    def __init__(self, val=0, next=None):\n        self.val = val\n        self.next = next\n\nclass Solution:\n    def reverseList(self, head):\n        prev = None\n        while head:\n            head.next, prev, head = prev, head, head.next\n        return prev\n"
prompts = []
def llm(route):
    p = json.loads(route.request.post_data)["prompt"]; prompts.append(p)
    assert 'Write a practice version of this problem' in p and 'def reverseList' in p, p[:200]
    route.fulfill(json={"text": json.dumps(WRITTEN)})
def cdn(route):
    f = PYO / route.request.url.split('/full/')[1].split('?')[0]
    if not f.exists(): return route.fulfill(status=404, body='')
    ct = {'.wasm': 'application/wasm', '.json': 'application/json', '.zip': 'application/zip'}.get(f.suffix, 'text/javascript')
    route.fulfill(body=f.read_bytes(), headers={'content-type': ct, 'access-control-allow-origin': '*'})

errors = []
with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    p = b.new_context(viewport={'width': 1280, 'height': 820}).new_page()
    p.route('**/api/ingest', lambda r: r.fulfill(json=PACK)); p.route('**/api/llm', llm); p.route('https://cdn.jsdelivr.net/pyodide/**', cdn)
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.goto(BASE + '/')
    p.get_by_role('button', name='Import', exact=True).click()
    p.get_by_role('menuitem', name='Import from GitHub').click()
    expect(p.locator('.mode-chip')).to_contain_text('Import from GitHub')
    expect(message(p)).to_have_attribute('placeholder', 'Paste a GitHub repository link')
    expect(message(p)).to_be_focused()
    p.keyboard.type('https://github.com/neetcode-gh/leetcode'); p.keyboard.press('Enter')
    expect(p.locator('.main-head h1')).to_have_text('NeetCode 150', timeout=20000)
    expect(p.locator('.main-head h1 a.land-source')).to_have_attribute('href', 'https://github.com/neetcode-gh/leetcode')
    expect(p.locator('.main-head h1 a.land-source')).to_have_attribute('aria-label', 'Source: neetcode-gh/leetcode on GitHub')
    expect(p.locator('.echo')).to_have_count(0)
    expect(p.locator('.outline-part summary')).to_have_text([re.compile('^Linked List\\s*1 step'), re.compile('^Arrays & Hashing\\s*1 step')])
    expect(p.locator('.outline-part[open]')).to_have_count(1)
    expect(p.locator('.ws-ahead li.current .grow')).to_have_text('Reverse Linked List')
    expect(p.locator('.now-card h2')).to_have_count(0)
    print('0. the import lands on the climb: title with a source link icon, its sections with step counts, and the next step marked; no echo of the link')
    p.get_by_role('button', name='Start', exact=True).click()
    ws = lambda: p.locator('.ws.open')
    expect(ws().get_by_text('Turn a singly linked list around')).to_be_visible(timeout=60000)
    assert ws().locator('.pane').first.locator('a').count() == 0, 'the task pane has no links'
    expect(ws().locator('.tt')).to_have_count(3)
    assert 'wrong on purpose' not in ws().locator('.tests').inner_text()
    print('1. Import from GitHub takes a repo link; a NeetCode problem opens with a description and tests Stepwise wrote, checked against NeetCode\'s own solution (the test it fails is dropped)')
    ws().get_by_role('button', name='Run tests').click()
    expect(ws().locator('.score')).to_contain_text('1/3', timeout=60000)
    ws().locator('.cm-content').click(); p.keyboard.press('ControlOrMeta+a'); p.keyboard.insert_text(ANSWER)
    expect(ws().locator('.score')).to_contain_text('3/3', timeout=60000)
    ws().get_by_label('Hint or solution').click(); ws().get_by_role('button', name='Show a hint').click()
    expect(ws().get_by_text('Use two pointers.')).to_be_visible()
    ws().get_by_label('Hint or solution').click(); ws().get_by_role('button', name='Solution (caps score at 50)').click()
    expect(ws().get_by_text('# Solution by NeetCode, MIT License')).to_be_visible()
    print('2. the starter only passes the empty-list case, a correct answer passes 3/3, NeetCode\'s hint shows, and the revealed solution credits NeetCode')
    assert len(prompts) == 1, len(prompts)
    check_errors(errors)
    b.close()
