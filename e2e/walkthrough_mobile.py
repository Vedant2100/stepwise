"""A phone-sized video of the live site taking in a batch of posts: paste the
links, the background check, the cards, and the summary in clusters. Uses the
real model, so it needs the access code (CODE). Writes walkthrough.webm and
marks.json (when the long waits start and end, for speeding them up)."""
import json, os, time
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

BASE = os.environ.get('BASE', 'https://trystepwise.vercel.app').rstrip('/')
CODE = os.environ['CODE']
OUT = Path(os.environ.get('OUT', 'walkthrough'))
LIST = Path(__file__).resolve().parents[1] / 'scripts' / os.environ.get('LIST', 'ingest-urls.txt')
OUT.mkdir(exist_ok=True)
urls = [l.strip() for l in LIST.read_text().split('--- notes')[0].splitlines() if l.strip() and not l.startswith('#')]

t0 = time.time()
marks = []
mark = lambda name: marks.append({'name': name, 't': round(time.time() - t0, 2)})
pause = lambda p, s=1.2: p.wait_for_timeout(int(s * 1000))

with sync_playwright() as pw:
    b = pw.chromium.launch(args=['--no-proxy-server'])
    phone = {**pw.devices['iPhone 13'], 'viewport': {'width': 390, 'height': 844}, 'device_scale_factor': 3}
    ctx = b.new_context(**phone)
    ctx.add_init_script("try { if (!sessionStorage.getItem('seeded')) { localStorage.clear(); localStorage.setItem('stepwise.access', " + json.dumps(CODE) + "); sessionStorage.setItem('seeded', '1') } } catch {}")
    p = ctx.new_page()
    # Record at the phone's full resolution: Chrome's screencast at 3x, each
    # frame saved with its time, joined into a video afterwards.
    frames = []
    cdp = ctx.new_cdp_session(p)
    def on_frame(e):
        n = len(frames)
        (OUT / f'frame{n:05d}.jpg').write_bytes(__import__('base64').b64decode(e['data']))
        frames.append(e['metadata']['timestamp'])
        cdp.send('Page.screencastFrameAck', {'sessionId': e['sessionId']})
    cdp.on('Page.screencastFrame', on_frame)
    cdp.send('Page.startScreencast', {'format': 'jpeg', 'quality': 88, 'maxWidth': 1170, 'maxHeight': 2532, 'everyNthFrame': 1})
    t0 = time.time()
    p.goto(BASE + '/'); pause(p, 2.5)
    p.screenshot(path=str(OUT / 'home.png'))
    box = p.get_by_label('Message')
    box.click(); pause(p, 0.6)
    box.fill('\n'.join(urls)); pause(p, 2.5)
    box.press('Enter'); mark('read_start')
    d = p.locator('.many')
    try:
        d.wait_for(timeout=300_000)
    except Exception:
        import base64
        p.screenshot(path=str(OUT / 'stuck.png'))
        print('STUCK', base64.b64encode((OUT / 'stuck.png').read_bytes()).decode())
        print('TEXT', p.locator('body').inner_text()[:3000])
        raise
    # Reading every post in full and merging them takes a few minutes.
    first = d.locator('.reps-option, .many-mode').first
    first.wait_for(timeout=600_000); mark('read_end'); pause(p, 2)
    # The background check: answer one term, skip the rest.
    for k in range(6):
        nxt = d.get_by_role('button', name='Next term')
        go = d.get_by_role('button', name='Choose how to take them in')
        if not d.locator('.reps-option').count(): break
        d.locator('.reps-option').first.click() if k == 0 else d.locator('.reps-option', has_text='I don’t know this').click()
        pause(p, 2.5)
        if go.is_visible(): go.click(); break
        nxt.click(); pause(p, 1)
    d.locator('.many-mode').first.wait_for(timeout=60_000); pause(p, 2.5)
    p.mouse.wheel(0, 500); pause(p, 1.5); p.mouse.wheel(0, -500); pause(p, 1)
    d.locator('.many-mode', has_text='Just the new ideas').click(); mark('cards')
    for _ in range(20):
        d.locator('.reps-card').first.wait_for(timeout=60_000); pause(p, 3.5)
        p.mouse.wheel(0, 400); pause(p, 1.2)
        nxt = d.get_by_role('button', name='Next idea')
        if nxt.is_visible(): nxt.click(); pause(p, 0.6); continue
        d.get_by_role('button', name='Finish').click(); break
    mark('summary')
    expect(d.locator('.reps-score')).to_be_visible(timeout=30_000); pause(p, 3)
    for _ in range(10):
        p.mouse.wheel(0, 350); pause(p, 1.8)
    pause(p, 2)
    mark('end')
    cdp.send('Page.stopScreencast')
    ctx.close()
    # A concat list: each frame shown until the next one arrived.
    lines = []
    for i, ts in enumerate(frames):
        dur = (frames[i + 1] - ts) if i + 1 < len(frames) else 1.0
        lines += [f"file 'frame{i:05d}.jpg'", f'duration {max(0.001, dur):.3f}']
    lines.append(f"file 'frame{len(frames) - 1:05d}.jpg'")
    (OUT / 'frames.txt').write_text('\n'.join(lines))
    (OUT / 'marks.json').write_text(json.dumps(marks))
    print('frames', len(frames))
    print('marks', marks)
