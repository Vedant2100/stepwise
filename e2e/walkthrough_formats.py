"""A phone-sized video of the two non-text ways, on a real batch with the real
model: the batch is taken in once as comic strips and once as diagrams that
draw themselves. Runs against the local server (BASE). Writes frames, a concat
list with the long waits sped up, and says.json: each narrated step and when
it starts in the finished video, for the voice track."""
import base64, json, os, time
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

BASE = os.environ.get('BASE', 'http://127.0.0.1:5199').rstrip('/')
OUT = Path(os.environ.get('OUT', 'walkthrough'))
LIST = Path(__file__).resolve().parents[1] / 'scripts' / os.environ.get('LIST', 'ingest-batch-memory.txt')
OUT.mkdir(exist_ok=True)
links, _, notes = LIST.read_text().partition('--- notes')
urls = [l.strip() for l in links.splitlines() if l.strip() and not l.startswith('#')]
message_text = '\n'.join(urls) + '\n\n' + notes.strip()

t0 = time.time()
now = lambda: time.time() - t0
marks = []
mark = lambda name, **kw: marks.append({'name': name, 't': round(now(), 2), **kw})
pause = lambda p, s=1.2: p.wait_for_timeout(int(s * 1000))

def take_in(p, mode):
    box = p.get_by_label('Message')
    box.click(); pause(p, 0.6)
    box.fill(message_text); pause(p, 2.5)
    box.press('Enter'); mark('wait_start')
    d = p.locator('.many')
    d.wait_for(timeout=300_000)
    d.locator('.reps-option, .many-mode').first.wait_for(timeout=900_000); mark('wait_end'); pause(p, 2)
    for k in range(8):
        go = d.get_by_role('button', name='Choose how to take them in')
        if d.locator('.many-mode').count(): break
        if not d.locator('.reps-option').count(): break
        (d.locator('.reps-option').first if k == 0 else d.locator('.reps-option', has_text='I don’t know this')).click()
        pause(p, 2.2)
        if go.is_visible(): go.click(); break
        d.get_by_role('button', name='Next term').click(); pause(p, 0.8)
    d.locator('.many-mode').first.wait_for(timeout=60_000); pause(p, 2)
    d.locator('.many-mode', has_text=mode).scroll_into_view_if_needed(); pause(p, 1.2)
    d.locator('.many-mode', has_text=mode).click(); mark('wait_start')
    d.locator('.comic-title').first.wait_for(timeout=600_000); mark('wait_end')
    return d

def next_or_finish(d):
    nxt = d.get_by_role('button', name='Next', exact=True)
    return nxt if nxt.count() else d.get_by_role('button', name='Finish', exact=True)

def done(p, d):
    expect(d.locator('.reps-score')).to_be_visible(timeout=30_000); pause(p, 2.5)
    for _ in range(4):
        p.mouse.wheel(0, 400); pause(p, 1.4)
    pause(p, 1)
    d.get_by_role('button', name='Done').click(); pause(p, 1.5)

with sync_playwright() as pw:
    b = pw.chromium.launch(args=['--no-proxy-server'])
    phone = {**pw.devices['iPhone 13'], 'viewport': {'width': 390, 'height': 844}, 'device_scale_factor': 3}
    ctx = b.new_context(**phone)
    ctx.add_init_script("try { if (!sessionStorage.getItem('seeded')) { localStorage.clear(); localStorage.setItem('stepwise.watch.voice', 'off'); sessionStorage.setItem('seeded', '1') } } catch {}")
    p = ctx.new_page()
    frames = []
    cdp = ctx.new_cdp_session(p)
    def on_frame(e):
        n = len(frames)
        (OUT / f'frame{n:05d}.jpg').write_bytes(base64.b64decode(e['data']))
        frames.append(now())
        cdp.send('Page.screencastFrameAck', {'sessionId': e['sessionId']})
    cdp.on('Page.screencastFrame', on_frame)
    cdp.send('Page.startScreencast', {'format': 'jpeg', 'quality': 88, 'maxWidth': 1170, 'maxHeight': 2532, 'everyNthFrame': 1})
    try:
        p.goto(BASE + '/'); pause(p, 2)
        close = p.get_by_role('button', name='Close your world')
        if close.is_visible(): close.click(); pause(p, 1)

        # Comic strips: the first four at reading pace, the rest sped up.
        d = take_in(p, 'Comic strips')
        n = 0
        while True:
            card = d.locator('.reps-card')
            card.wait_for(timeout=60_000)
            slow = n < 4
            if n == 4: mark('fast_start')
            if d.locator('.comic-guess').count():
                pause(p, 4 if slow else 0.3)
                d.locator('.comic-guess').scroll_into_view_if_needed(); pause(p, 2 if slow else 0.2)
                d.locator('.comic-guess .reps-option').first.click(); pause(p, 3 if slow else 0.3)
                if n == 0:
                    d.get_by_text('Where this comes from').click(); pause(p, 1.5)
                    d.locator('.comic-src').scroll_into_view_if_needed(); pause(p, 3)
            else:
                pause(p, 2 if slow else 0.3)
            btn = next_or_finish(d)
            btn.scroll_into_view_if_needed(); pause(p, 0.8 if slow else 0.1)
            last = btn.inner_text() == 'Finish'
            btn.click(); n += 1
            if last: break
        mark('fast_end')
        done(p, d)

        # Watch it build: every step, at the pace it would be read aloud.
        d = take_in(p, 'Watch it build')
        while True:
            d.locator('.reps-card').wait_for(timeout=60_000)
            if d.locator('.watch-says').count():
                says = d.locator('.watch-says').inner_text()
                mark('say', text=says)
                pause(p, max(4.0, len(says.split()) / 2.5 + 1.2))
                nxt = d.get_by_role('button', name='Next step', exact=True)
                if nxt.count():
                    nxt.click(); pause(p, 0.4); continue
                src = d.get_by_text('Where this comes from')
                if src.count():
                    src.click(); pause(p, 1)
                    d.locator('.comic-src').scroll_into_view_if_needed(); pause(p, 2.5)
            else:
                pause(p, 3)
            btn = next_or_finish(d)
            last = btn.inner_text() == 'Finish'
            btn.scroll_into_view_if_needed(); btn.click(); pause(p, 0.6)
            if last: break
        done(p, d)
        mark('end')
    except Exception:
        p.screenshot(path=str(OUT / 'stuck.png'))
        print('STUCK', base64.b64encode((OUT / 'stuck.png').read_bytes()).decode())
        print('TEXT', p.locator('body').inner_text()[:3000])
        raise
    finally:
        cdp.send('Page.stopScreencast')
        ctx.close()

# Speed up the waits for the model, and the strips after the fourth, to about
# three seconds each; map every mark onto the finished video's clock.
spans = []
starts = [m['t'] for m in marks if m['name'] in ('wait_start', 'fast_start')]
ends = [m['t'] for m in marks if m['name'] in ('wait_end', 'fast_end')]
for a, z in zip(starts, ends):
    if z - a > 3: spans.append((a, z, 3 / (z - a)))
def scale(t):
    return next((s for a, z, s in spans if a <= t < z), 1.0)
lines, out_t, clock = [], [], 0.0
for i, ts in enumerate(frames):
    dur = (frames[i + 1] - ts) if i + 1 < len(frames) else 1.0
    dur *= scale(ts)
    out_t.append(clock); clock += dur
    lines += [f"file 'frame{i:05d}.jpg'", f'duration {max(0.001, dur):.3f}']
lines.append(f"file 'frame{len(frames) - 1:05d}.jpg'")
(OUT / 'frames.txt').write_text('\n'.join(lines))
def at(t):
    k = max((i for i, ts in enumerate(frames) if ts <= t), default=0)
    return out_t[k] + (t - frames[k]) * scale(t)
(OUT / 'says.json').write_text(json.dumps([{'t': round(at(m['t']) + 0.3, 2), 'text': m['text']} for m in marks if m['name'] == 'say']))
print('frames', len(frames), 'video seconds', round(clock, 1))
print('MARKS', json.dumps(marks))
