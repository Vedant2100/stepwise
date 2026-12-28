"""Builds the illustrated, narrated video from plan.json.

Pictures come from SDXL-Turbo on this machine's CPU (or FLUX.1 schnell on its
free Hugging Face Space, PICTURES=flux), the voice is the
app's Kokoro voice (say*.wav, made beforehand by say.mjs), and every panel is the
app's own diagram rendered in the browser from scripts/video/frame.html. Each
picture drifts and zooms slowly while its scene plays, like NotebookLM's videos.

  python3 notebook_video.py plan.json workdir --lines   writes lines.json for say.mjs
  python3 notebook_video.py plan.json workdir           (BASE: the Vite dev server)
"""
import json, os, subprocess, sys, time
from pathlib import Path

import numpy as np
import soundfile as sf
from PIL import Image

W, H, FPS = 1080, 1920, 30
TOP = 820                      # height of the picture area behind the panel
PAPER = (251, 248, 241)
STYLE = ('Papercraft diorama made of layered cut paper, soft warm studio light, gentle muted colors, '
         'clean simple composition, shallow depth. No text, no letters, no numbers, no signs, no labels.')

plan = json.load(open(sys.argv[1]))
work = Path(sys.argv[2]); work.mkdir(exist_ok=True)
BASE = os.environ.get('BASE', 'http://127.0.0.1:5173')

# 1. One segment per spoken line, each with its picture and its panel.
n = sum(p['kind'] == 'scene' for p in plan['parts'])
segments, pictures = [], []
def picture(prompt):
    if prompt not in pictures: pictures.append(prompt)
    return pictures.index(prompt)
span = 0
for part in plan['parts']:
    pic = picture(part['picture'])
    if part['kind'] == 'open':
        segments.append(dict(pic=pic, span=span, says=part['says'], props=dict(kicker=f"{len(plan['posts'])} posts", title=(plan['theme'][:1].upper() + plan['theme'][1:]) or 'What these posts say', says=part['says'])))
    elif part['kind'] == 'close':
        segments.append(dict(pic=pic, span=span, says=part['says'], props=dict(kicker='The one thing to keep', title='Where they land', posts=plan['posts'], says=part['says'])))
    else:
        sc = part['scene']; i = sum(1 for s in segments if s.get('scene_start')) + 1
        for j, step in enumerate(sc['steps']):
            segments.append(dict(pic=pic, span=span, says=step['says'], scene_start=j == 0, props=dict(kicker=f'{i} of {n}', title=sc['title'], scene=sc, step=j, says=step['says'])))
    span += 1
print(f'{len(segments)} lines, {len(pictures)} pictures', flush=True)
if '--lines' in sys.argv:
    json.dump([s['says'] for s in segments], open(work / 'lines.json', 'w'))
    raise SystemExit

# 2. The voice: say.mjs has already written say{k}.wav for every line.
voice = []
for k in range(len(segments)):
    data, rate = sf.read(work / f'say{k}.wav', dtype='float32')
    if data.ndim > 1: data = data.mean(axis=1)
    voice.append((data, rate))
RATE = voice[0][1]
t = 0.6
for k, s in enumerate(segments):
    lead = 0.5 if (k == 0 or s['span'] != segments[k - 1]['span']) else 0.25
    s['start'], s['voice_at'] = t, t + lead
    t = s['voice_at'] + len(voice[k][0]) / RATE + 0.35
    s['end'] = t
total = t + 0.8
track = np.zeros(int(total * RATE) + 1, dtype=np.float32)
for s, (data, _) in zip(segments, voice):
    a = int(s['voice_at'] * RATE); track[a:a + len(data)] += data
sf.write(work / 'voice.wav', np.clip(track, -1, 1), RATE)
print(f'voice: {total:.1f}s', flush=True)

# 3. Pictures. By default SDXL-Turbo draws them on this machine's CPU, which
# needs no account. PICTURES=flux uses FLUX.1 schnell on its free Hugging Face
# Space instead; without a token that Space allows about one picture per machine.
# A failure stops the run: no picture is ever swapped for a placeholder.
def local_pictures():
    import torch
    from diffusers import AutoPipelineForText2Image
    torch.set_num_threads(os.cpu_count() or 4)
    print('loading SDXL-Turbo', flush=True)
    pipe = AutoPipelineForText2Image.from_pretrained('stabilityai/sdxl-turbo', torch_dtype=torch.float32, variant='fp16')
    for k, prompt in enumerate(pictures):
        t0 = time.time()
        im = pipe(prompt=f'{prompt} {STYLE}', num_inference_steps=2, guidance_scale=0.0, width=832, height=680,
                  generator=torch.Generator().manual_seed(11 + k)).images[0]
        im.save(work / f'pic{k}.png')
        print(f'picture {k + 1}/{len(pictures)} in {time.time() - t0:.0f}s: {prompt}', flush=True)

def flux_pictures():
    from gradio_client import Client
    flux = Client('black-forest-labs/FLUX.1-schnell', verbose=False)
    for k, prompt in enumerate(pictures):
        got = flux.predict(prompt=f'{prompt} {STYLE}', seed=11 + k, randomize_seed=False, width=1024, height=832, num_inference_steps=4, api_name='/infer')
        path = got[0]['path'] if isinstance(got[0], dict) else got[0]
        Image.open(path).convert('RGB').save(work / f'pic{k}.png')
        print(f'picture {k + 1}/{len(pictures)}: {prompt}', flush=True)

(flux_pictures if os.environ.get('PICTURES') == 'flux' else local_pictures)()

# 4. Panels: the app's diagram, rendered by the browser over a clear top.
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
    browser = pw.chromium.launch()
    page = browser.new_page(viewport={'width': W, 'height': H}, device_scale_factor=1)
    print('opening the panel page', flush=True)
    page.on('console', lambda m: print('page:', m.text[:200], flush=True) if m.type == 'error' else None)
    page.goto(f'{BASE}/scripts/video/frame.html')
    page.wait_for_function('window.frameReady === true', timeout=60000)
    for k, s in enumerate(segments):
        page.evaluate('p => window.renderFrame(p)', s['props'])
        page.wait_for_timeout(120)
        page.screenshot(path=str(work / f'panel{k}.png'), omit_background=True)
    browser.close()
print('panels rendered', flush=True)

# 5. Frames: each picture drifts and zooms across its span, panels cross-fade.
def cover(im, w, h):
    s = max(w / im.width, h / im.height)
    im = im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS)
    x, y = (im.width - w) // 2, (im.height - h) // 2
    return im.crop((x, y, x + w, y + h))
BW, BH = int(W * 1.2), int(TOP * 1.2)
pics = [cover(Image.open(work / f'pic{k}.png'), BW, BH) for k in range(len(pictures))]
panels = [Image.open(work / f'panel{k}.png').convert('RGBA') for k in range(len(segments))]
spans = {}
for s in segments: spans.setdefault(s['span'], [s['start'], s['end']])[1] = s['end']
spans[segments[0]['span']][0] = 0.0
spans[segments[-1]['span']][1] = total

def drift(si, p):
    pic = pics[segments[[s['span'] for s in segments].index(si)]['pic']]
    z = 1.0 + 0.16 * (p if si % 2 == 0 else 1 - p)
    ww, hh = BW / z, BH / z
    dx = (BW - ww) * (0.5 + (0.35 if si % 3 == 0 else -0.35 if si % 3 == 1 else 0) * (p - 0.5))
    dy = (BH - hh) * (0.5 + 0.25 * (0.5 - p))
    return pic.resize((W, TOP), Image.BILINEAR, box=(dx, dy, dx + ww, dy + hh))

def frame_at(t):
    k = max(i for i, s in enumerate(segments) if s['start'] <= t or i == 0)
    s = segments[k]
    si = s['span']; a, b = spans[si]
    top = drift(si, (t - a) / max(b - a, 1e-6))
    fade = 0.5
    if si != segments[0]['span'] and t - a < fade:
        prev = si - 1
        pa, pb = spans[prev]
        top = Image.blend(drift(prev, min(1.0, (t - pa) / max(pb - pa, 1e-6))), top, (t - a) / fade)
    canvas = Image.new('RGBA', (W, H), PAPER + (255,))
    canvas.paste(top, (0, 0))
    panel = panels[k]
    if k > 0 and t - s['start'] < 0.3:
        panel = Image.blend(panels[k - 1], panel, (t - s['start']) / 0.3)
    return Image.alpha_composite(canvas, panel).convert('RGB')

out = work / 'notebook-video.mp4'
ff = subprocess.Popen(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-',
                       '-i', str(work / 'voice.wav'), '-c:v', 'libx264', '-preset', 'medium', '-crf', '24', '-pix_fmt', 'yuv420p',
                       '-c:a', 'aac', '-b:a', '128k', '-shortest', '-movflags', '+faststart', str(out)], stdin=subprocess.PIPE)
frames = int(total * FPS)
t0 = time.time()
for f in range(frames):
    ff.stdin.write(frame_at(f / FPS).tobytes())
    if f % (FPS * 10) == 0: print(f'frame {f}/{frames} ({time.time() - t0:.0f}s)', flush=True)
ff.stdin.close()
if ff.wait() != 0: raise SystemExit('ffmpeg failed')
print(f'VIDEO_DONE {out} {out.stat().st_size} bytes, {total:.1f}s', flush=True)
json.dump([dict(says=s['says'], start=round(s['start'], 2), picture=pictures[s['pic']]) for s in segments], open(work / 'timeline.json', 'w'), indent=1)
