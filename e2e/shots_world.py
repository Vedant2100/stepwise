"""World with the learner's real saved links and two goals, drawn with the real
sentence model, at computer and phone sizes. Saves world-*.png in OUT.
Run with the app up: python3 e2e/shots_world.py"""
import json, time
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, OUT, check_errors

DAY = 86_400_000
now = int(time.time() * 1000)
items = json.loads((Path(__file__).resolve().parents[1] / 'src/lib/fixtures/world-real.json').read_text())['items']
tracks = []
for k, x in enumerate([x for x in items if x['link']]):
    tracks.append({'id': x['trackId'], 'kind': 'reading', 'objective': x.get('url') or x['name'], 'title': x['name'], 'source': x['summary'], 'concepts': [], 'log': [],
                   'createdAt': now - (40 - k) * DAY, 'updatedAt': now - (40 - k) * DAY, 'reading': {'url': x.get('url') or f'https://example.com/{x["trackId"]}', 'ideas': [], 'status': 'unread'}})
for goal in ('recruiter', 'neetcode'):
    names = [x for x in items if x['trackId'] == goal]
    concepts = [{'id': f'c{j}', 'name': x['name'], 'type': 'concept', 'summary': '', 'quote': '', 'prereqs': [f'c{j - 1}'] if j else [], 'pL': 0.1, 'attempts': 0, 'misses': 0, 'review': None} for j, x in enumerate(names[:24])]
    tracks.append({'id': goal, 'objective': names[0]['trackName'], 'title': names[0]['trackName'], 'source': '', 'createdAt': now - 50 * DAY, 'log': [], 'concepts': concepts})
data = {'tracks': tracks, 'deleted': [], 'prefs': {'at': 0}, 'sync': {'version': 0, 'username': None}}

errors = []
with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    for name, vp in (('desk', {'width': 1440, 'height': 900}), ('phone', {'width': 390, 'height': 844})):
        p = b.new_page(viewport=vp, color_scheme='dark')
        p.on('pageerror', lambda e: errors.append(str(e)))
        p.add_init_script(f"if (!sessionStorage.seeded) {{ localStorage.setItem('stepwise.v1', {json.dumps(json.dumps(data))}); sessionStorage.seeded = 1 }}")
        p.goto(BASE + '/earth')
        w = p.get_by_role('dialog', name='Your world')
        expect(w.locator('canvas')).to_have_count(1, timeout=120000)
        p.wait_for_timeout(1500)
        stored = p.evaluate("JSON.parse(localStorage.getItem('stepwise.v1')).islands")
        titles = {t['id']: t['title'][:40] for t in tracks}
        print(name, 'stored islands:', json.dumps([[s['name'], [titles[i] for i in s['links']]] for s in stored['list']]))
        assert len(stored['list']) >= 3, stored
        p.mouse.move(vp['width'] / 2, vp['height'] / 2)
        for _ in range(8): p.mouse.wheel(0, 900); p.wait_for_timeout(120)
        p.wait_for_timeout(1500)
        p.screenshot(path=f'{OUT}/world-{name}-all.png')
        shown = w.locator('.earth-label.region').evaluate_all("els => els.filter(e => e.style.visibility === 'visible').map(e => e.textContent)")
        print(name, 'island names on screen:', shown)
        swarm = w.locator('.earth-label.region', has_text='Swarm')
        if swarm.count():
            swarm.first.dispatch_event('click')
            p.wait_for_timeout(1500)
            p.screenshot(path=f'{OUT}/world-{name}-island.png')
            print(name, 'island sheet:', w.locator('.earth-card, .earth-sheet').first.inner_text()[:300].replace('\n', ' | '))
        p.close()
    b.close()
check_errors(errors)
