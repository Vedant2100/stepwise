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

# The same World after the scheduled pass distilled the swarm island: its links
# are in one distillation, which the island opens.
swarm = [t for t in tracks if 'Swarm' in t['title']]
q = lambda a: {'setup': 'A team runs many small agents.', 'ask': a, 'options': ['They split the work', 'They share one context'], 'answer': 0}
session = {'id': 'sess-swarm', 'kind': 'reading', 'objective': ' '.join(t['reading']['url'] for t in swarm), 'title': '2 posts: how agent swarms scale', 'source': '', 'concepts': [], 'log': [],
           'createdAt': now - DAY, 'updatedAt': now - DAY, 'island': f'isle-{swarm[0]["id"]}',
           'reading': {'url': '', 'ideas': [], 'flow': [], 'highlights': [], 'glosses': {}, 'status': 'read', 'goalId': None,
                       'many': {'mode': 'cards', 'posts': [{'title': t['title'], 'url': t['reading']['url']} for t in swarm], 'threads': [], 'aside': [], 'tensions': [], 'work': {}, 'background': None, 'checks': [],
                                'ideas': [{'id': 'k0', 'claim': 'Swarms of **many small agents** scale with the number of workers, until coordination costs win.', 'thread': None, 'status': 'new', 'sources': [{'post': 0, 'quote': 'Swarm performance follows a scaling law.'}, {'post': 1, 'quote': 'Architectures differ in how agents coordinate.'}], 'check': q('What lets a swarm scale?')},
                                          {'id': 'k1', 'claim': 'How agents **coordinate** decides which swarm architecture wins.', 'thread': None, 'status': 'new', 'sources': [{'post': 1, 'quote': 'Architectures differ in how agents coordinate.'}], 'check': q('What separates swarm architectures?')}]}}}
distilled = {**data, 'tracks': [*({**t, 'reading': {**t['reading'], 'status': 'taken', 'manyId': 'sess-swarm'}} if t in swarm else t for t in tracks), session],
             'islands': {'v': 1, 'at': now - DAY, 'list': [{'id': f'isle-{swarm[0]["id"]}', 'name': 'How agent swarms scale', 'named': 'model', 'session': 'sess-swarm', 'distilled': ','.join(sorted(t['id'] for t in swarm)), 'links': [t['id'] for t in swarm]}]}}

errors = []
with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    for name, vp in (('desk', {'width': 1440, 'height': 900}), ('phone', {'width': 390, 'height': 844})):
        p = b.new_page(viewport=vp, color_scheme='dark')
        p.on('pageerror', lambda e: errors.append(str(e)))
        p.add_init_script(f"if (!sessionStorage.seeded) {{ localStorage.setItem('stepwise.v1', {json.dumps(json.dumps(data))}); sessionStorage.seeded = 1 }}")
        # Home first: its saved posts row only opens Library.
        p.goto(BASE + '/new')
        expect(p.locator('.saved-posts')).to_be_visible(timeout=15000)
        # A phone page can still be laying out on its first frame, which the browser can't capture yet.
        p.wait_for_timeout(1000)
        try: p.screenshot(path=f'{OUT}/world-{name}-home.png')
        except Exception: p.wait_for_timeout(1500); p.screenshot(path=f'{OUT}/world-{name}-home.png')
        print(name, 'home saved row:', p.locator('.saved-posts').inner_text().replace('\n', ' | '), '| buttons:', p.locator('.saved-posts').get_by_role('button').count())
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
            print(name, 'island sheet:', w.locator('.earth-sheet').first.inner_text()[:300].replace('\n', ' | '))
        p.close()
    for name, vp in (('desk', {'width': 1440, 'height': 900}), ('phone', {'width': 390, 'height': 844})):
        p = b.new_page(viewport=vp, color_scheme='dark')
        p.on('pageerror', lambda e: errors.append(str(e)))
        p.add_init_script(f"if (!sessionStorage.seeded) {{ localStorage.setItem('stepwise.v1', {json.dumps(json.dumps(distilled))}); sessionStorage.seeded = 1 }}")
        p.goto(BASE + '/earth')
        w = p.get_by_role('dialog', name='Your world')
        expect(w.locator('canvas')).to_have_count(1, timeout=120000)
        p.wait_for_timeout(1500)
        p.mouse.move(vp['width'] / 2, vp['height'] / 2)
        for _ in range(8): p.mouse.wheel(0, 900); p.wait_for_timeout(120)
        p.wait_for_timeout(1500)
        label = w.locator('.earth-label.region', has_text='How agent swarms scale')
        label.first.dispatch_event('click')
        p.wait_for_timeout(1500)
        p.screenshot(path=f'{OUT}/world-{name}-distilled-island.png')
        sheet = w.locator('.earth-sheet').first
        print(name, 'distilled island sheet:', sheet.inner_text()[:300].replace('\n', ' | '))
        assert 'Take in' not in sheet.inner_text()
        sheet.get_by_role('button', name='Open the distillation').click()
        d = p.locator('.many')
        expect(d).to_be_visible(timeout=15000)
        p.wait_for_timeout(1200)
        p.screenshot(path=f'{OUT}/world-{name}-distillation.png')
        print(name, 'distillation:', d.inner_text()[:300].replace('\n', ' | '))
        p.close()
    b.close()
check_errors(errors)
