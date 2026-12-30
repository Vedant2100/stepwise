import json, time
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, OUT, FAKE_EMBED, check_errors

now = int(time.time() * 1000)
DAY = 86_400_000
def c(id, name, pL, review=None):
    return {'id': id, 'name': name, 'type': 'skill', 'summary': 's', 'prereqs': [], 'pL': pL, 'attempts': 1 if review else 0, 'misses': 0, 'review': review}
first = {'id': 'a', 'objective': 'CS336 1', 'title': 'CS336 1 — Transformer from Scratch', 'source': '', 'log': [],
         'concepts': [c('utf8', 'UTF-8 round trip', 0.97, {'ease': 2.5, 'reps': 2, 'interval': 6, 'due': now - DAY}), c('bpe', 'BPE merges', 0.1)]}
second = {'id': 'b', 'objective': 'CS336 6', 'title': 'CS336 6 — Inference', 'source': '', 'log': [],
          'concepts': [c('kv', 'KV cache', 0.1), c('spec', 'Speculative decoding', 0.1)]}
data = {'tracks': [first, second], 'deleted': [], 'prefs': {'at': 0}, 'sync': {'version': 0, 'username': None}}

errors = []
with sync_playwright() as pw:
    b = pw.chromium.launch(**{**LAUNCH, 'args': LAUNCH['args'] + ['--disable-webgl']})
    for width in (1440, 390):
        p = b.new_page(viewport={'width': width, 'height': 860})
        p.on('pageerror', lambda e: errors.append(str(e)))
        p.add_init_script(FAKE_EMBED)
        p.add_init_script(f"localStorage.setItem('stepwise.v1', {json.dumps(json.dumps(data))})")
        p.goto(BASE + '/goal/b')
        card = p.get_by_role('region', name='Next step')
        # On the climb's own page the next step is marked in the list, not named again above Play.
        expect(card.locator('h2')).to_have_count(0)
        expect(card.locator('.now-goal')).to_have_count(0)
        expect(p.locator('.ws-ahead li.current .grow')).to_have_text('KV cache')
        expect(card.locator('.now-climb p')).to_have_count(0)
        expect(card.locator('.now-line')).to_have_attribute('aria-label', 'Progress up the climb: 0 of 2 mastered')
        box = card.bounding_box()
        assert box['x'] + box['width'] <= width, box
        if width > 900:  # the climb's progress is a full-width bar above Play, and the card stays short
            row, climb = card.locator('.row').bounding_box(), card.locator('.now-climb').bounding_box()
            assert climb['y'] + climb['height'] <= row['y'] and climb['width'] >= box['width'] - 2 and box['height'] <= 200, (box, row, climb)
        p.screenshot(path=f'{OUT}/now-{width}.png')
        p.goto(BASE + '/goal/a')
        expect(p.locator('.ws-ahead li.current .grow')).to_have_text('UTF-8 round trip')
        expect(p.locator('.ws-ahead li.current small')).to_have_text('Review')
        expect(card.locator('.now-label')).to_have_count(0)
        p.close()
    print('1. a climb marks its own next step in its list, not a review due in another climb; no step name or count above Play; the progress is a full bar above Play on a wide screen')
    b.close()
check_errors(errors)
