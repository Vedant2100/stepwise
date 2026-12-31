# Records the one-minute tour shown by "Watch 1 min": the ready-made climb, its workspaces, the panels and New goal.
# It makes no model calls, so the video matches what a new learner sees. Output: out/demo-raw.webm (1.6 s in, Home has finished drawing). To update the
# site's video (SCHEME=dark gives demo-raw-dark.webm: same lines with -dark names): ffmpeg -ss 1.6 -i out/demo-raw.webm -c:v libx264 -crf 24 -pix_fmt yuv420p -movflags +faststart -an ../public/demo.mp4
# and its poster, the first frame: ffmpeg -i ../public/demo.mp4 -frames:v 1 -q:v 3 ../public/demo-poster.jpg
import os
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, OUT, PYO, fake_voice

STEPS = ['Derive the gradient of mean squared error', 'The update rule, by heart', 'Code one gradient step', 'Trace descent on a parabola',
         'Find the bug in a training loop', 'Put a training step in order', 'Debug a diverging run, out loud']

def cdn(route):
    f = PYO / route.request.url.split('/full/')[1].split('?')[0]
    if not f.exists(): return route.fulfill(status=404, body='')
    ct = {'.wasm': 'application/wasm', '.json': 'application/json', '.zip': 'application/zip'}.get(f.suffix, 'text/javascript')
    route.fulfill(body=f.read_bytes(), headers={'content-type': ct, 'access-control-allow-origin': '*'})

SCHEME = os.environ.get('SCHEME', 'light')  # SCHEME=dark records the dark tour: demo-raw-dark.webm -> demo-dark.mp4, demo-poster-dark.jpg
SUFFIX = '' if SCHEME == 'light' else '-dark'

with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    # A 1024 x 640 page: the tour plays in the 420px side sheet, so a smaller page keeps its words readable there.
    ctx = b.new_context(viewport={'width': 1024, 'height': 640}, record_video_dir=f'{OUT}/rec', record_video_size={'width': 1024, 'height': 640}, device_scale_factor=1, color_scheme=SCHEME)
    p = ctx.new_page()
    p.add_init_script("try { if (!sessionStorage.getItem('seeded')) { localStorage.clear(); localStorage.setItem('stepwise.code', 'x'); sessionStorage.setItem('seeded', '1') } } catch {}")
    p.route('**/api/llm', lambda r: r.fulfill(status=500, json={'error': 'no model calls in the tour'}))
    fake_voice(p)
    p.route('https://cdn.jsdelivr.net/pyodide/**', cdn)
    pause = lambda s: p.wait_for_timeout(int(s * 1000))

    p.goto(BASE + '/'); pause(3.5)
    p.locator('.climb-hero').hover(); pause(1.5)
    p.locator('.climb-hero').get_by_role('button', name='Start the climb').click()
    ws = p.locator('.ws.open')
    expect(ws.locator('.tab.on')).to_have_attribute('aria-label', 'Simulation', timeout=20000); pause(6)
    for name in STEPS:
        ws.get_by_label('Jump to another step').click(); pause(1)
        ws.locator('.step-menu .step-list button', has_text=name).click()
        expect(ws.locator('.step-menu .title b')).to_have_text(name, timeout=60000)
        pause(5 if 'Code' in name or 'order' in name else 3.5)
    ws.get_by_role('button', name='Back', exact=True).click(); pause(2.5)
    p.get_by_role('button', name='Goals', exact=True).click(); pause(3)
    p.keyboard.press('Escape'); pause(1)
    p.get_by_role('button', name='New goal', exact=True).click(); pause(2)
    p.locator('.composer .att').first.click(); pause(3)
    p.keyboard.press('Escape'); pause(0.5)
    p.get_by_role('textbox').first.type('Learn how transformers attend', delay=60); pause(2.5)
    p.get_by_role('textbox').first.fill(''); pause(0.5)
    p.goto(BASE + '/climbs'); pause(3.5)
    p.goto(BASE + '/settings'); pause(3)
    path = p.video.path()
    ctx.close(); b.close()
    os.replace(path, f'{OUT}/demo-raw{SUFFIX}.webm')
    print('recorded', f'{OUT}/demo-raw{SUFFIX}.webm')
