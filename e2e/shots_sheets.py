# TEMP: pictures of every side sheet (Goals, Steps and progress, Climbs, Settings) at computer and phone sizes, for review of text styles.
import json, time
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, OUT, open_goals

now = int(time.time() * 1000)
def con(i, n, pL=0.1, section=None):
    c = {"id": i, "name": n, "type": "skill", "summary": "s", "prereqs": [], "pL": pL, "attempts": 0, "misses": 0, "review": None}
    if section is not None: c["section"] = section
    return c
def track(i, title, cs, **kw): return {"id": i, "title": title, "objective": title, "source": "", "concepts": cs, "log": [], "createdAt": now - 86400000 * 3, **kw}
def reading(i, title, status='unread'):
    return {"id": i, "kind": "reading", "objective": f"https://blog.example/{i}", "title": title, "source": "", "concepts": [], "log": [], "createdAt": now - i_len(i),
            "reading": {"url": f"https://blog.example/{i}", "ideas": [], "flow": [], "highlights": [], "glosses": {}, "claims": [], "status": status, "goalId": None}}
def i_len(i): return len(i) * 1000
TRACKS = [track("ideas", "Ideas — Frontier AI, RL & Personal Agents", [con(f"i{k}", f"Idea {k}") for k in range(10)]),
          track("nc", "NeetCode 150", [con(f"n{k}", f"Problem {k}", section='Arrays & Hashing' if k < 9 else 'Two Pointers') for k in range(150)], pack={"url": "https://github.com/neetcode-gh/leetcode", "owner": "neetcode-gh", "repo": "leetcode", "ref": "e" * 40, "path": ""})]
for k, name in enumerate(['Rate limiter', 'URL shortener', 'Chat service', 'News feed', 'Search index']):
    TRACKS.append(track(f"sd{k}", f"System Design Lab {k + 1}: {name}", [con(f"sd{k}-{j}", f"Part {j}") for j in range(16)], grand={"id": "sdl", "title": "System Design Lab", "order": k}))
for k, name in enumerate(['SQL', 'Statistics', 'Product sense']):
    TRACKS.append(track(f"ds{k}", f"Data Science Interviews {k + 1}: {name}", [con(f"ds{k}-{j}", f"Part {j}") for j in range(8)], grand={"id": "dsi", "title": "Data Science Interviews", "order": k}))
for k in range(4): TRACKS.append(track(f"x{k}", f"Extra goal {k + 1}", [con(f"x{k}-{j}", f"Step {j}") for j in range(5)]))
TRACKS += [reading("intellect", "INTELLECT-4"), reading("llm26", "LLM Architecture Trends 2026 | Philipp Nazari"),
           reading("ocean", "Enceladus: Exploring A Habitable Ocean Beyond Earth - Astrobiology", 'read'), reading("kv", "The KV Cache Optimization Handbook: From Attention to Infrastructure"),
           reading("r5", "Post five"), reading("r6", "Post six")]
SEED = json.dumps({"tracks": TRACKS, "deleted": []})

with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    for label, vp in (('pc', {'width': 1280, 'height': 900}), ('phone', {'width': 390, 'height': 844})):
        p = b.new_context(viewport=vp).new_page()
        p.route('**/api/llm', lambda r: r.fulfill(status=500, json={"error": "no model calls"}))
        p.add_init_script(f"if (!sessionStorage.seeded) {{ localStorage.setItem('stepwise.v1', {json.dumps(SEED)}); localStorage.setItem('stepwise.code', 'x'); sessionStorage.seeded = 1 }}")
        p.goto(BASE + '/goal/nc'); p.wait_for_timeout(1500)
        open_goals(p); p.wait_for_timeout(700); p.screenshot(path=f'{OUT}/sheet-{label}-goals.png')
        side = p.get_by_role('complementary', name='Objectives')
        side.evaluate('(e) => e.scrollTo(0, e.scrollHeight)'); p.wait_for_timeout(300); p.screenshot(path=f'{OUT}/sheet-{label}-goals-end.png')
        side.get_by_role('button', name='Steps and progress').click(); p.wait_for_timeout(900); p.screenshot(path=f'{OUT}/sheet-{label}-progress.png')
        p.keyboard.press('Escape'); p.wait_for_timeout(400)
        p.goto(BASE + '/goal/sd1'); p.wait_for_timeout(1200); open_goals(p); p.wait_for_timeout(700); p.screenshot(path=f'{OUT}/sheet-{label}-shelf.png')
        p.goto(BASE + '/climbs'); p.wait_for_timeout(1500); p.screenshot(path=f'{OUT}/sheet-{label}-climbs.png')
        p.goto(BASE + '/settings'); p.wait_for_timeout(1500); p.screenshot(path=f'{OUT}/sheet-{label}-settings.png')
        p.close()
    b.close()
