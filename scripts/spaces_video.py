"""Makes one agent-memory scene with free Hugging Face Spaces that run open
models: a still from FLUX.1 schnell, then that still brought to life by each
open video model, plus LTX straight from text. Prints every result as base64."""
import base64, os, shutil, time, traceback
from pathlib import Path
from gradio_client import Client, handle_file

OUT = Path('spaces_out'); OUT.mkdir(exist_ok=True)
STILL = ('A small friendly robot sits at a wooden desk in a cozy library at night. Behind it, a tall wall of small labeled drawers '
         'holds its memories. Warm lamp light, soft shadows, papercraft diorama style, layered paper cutouts, no text.')
MOTION = 'The robot reaches up, pulls a glowing card out of one drawer and reads it, smiling. The camera slowly pushes in. Smooth natural motion.'
T2V = STILL.replace('no text.', '') + ' ' + MOTION
results = []

def save(name, got):
    path = got['video'] if isinstance(got, dict) and 'video' in got else got.get('path') if isinstance(got, dict) else got
    dst = OUT / f'{name}{Path(path).suffix or ".mp4"}'
    shutil.copy(path, dst)
    return dst

def attempt(name, fn):
    t0 = time.time()
    try:
        got = fn()
        first = got[0] if isinstance(got, (list, tuple)) else got
        dst = save(name, first)
        results.append((name, 'ok', round(time.time() - t0), dst.stat().st_size))
        print(f'OK {name} in {time.time() - t0:.0f}s -> {dst}', flush=True)
        return dst
    except Exception as e:
        results.append((name, f'failed: {type(e).__name__}: {str(e)[:240]}', round(time.time() - t0), 0))
        print(f'FAILED {name}: {type(e).__name__}: {str(e)[:600]}', flush=True)
        return None

still = attempt('flux_still', lambda: Client('black-forest-labs/FLUX.1-schnell', verbose=False).predict(
    prompt=STILL, seed=7, randomize_seed=False, width=832, height=480, num_inference_steps=4, api_name='/infer'))

attempt('ltx_text', lambda: Client('Lightricks/ltx-video-distilled', verbose=False).predict(
    prompt=T2V, negative_prompt='worst quality, inconsistent motion, blurry, jittery, distorted, text', input_image_filepath=None, input_video_filepath=None,
    height_ui=480, width_ui=832, mode='text-to-video', duration_ui=5, ui_frames_to_use=9, seed_ui=7, randomize_seed=False, ui_guidance_scale=1, improve_texture_flag=True, api_name='/text_to_video'))

if still:
    img = handle_file(str(still))
    attempt('ltx_image', lambda: Client('Lightricks/ltx-video-distilled', verbose=False).predict(
        prompt=MOTION, negative_prompt='worst quality, inconsistent motion, blurry, jittery, distorted, text', input_image_filepath=img, input_video_filepath=None,
        height_ui=480, width_ui=832, mode='image-to-video', duration_ui=5, ui_frames_to_use=9, seed_ui=7, randomize_seed=False, ui_guidance_scale=1, improve_texture_flag=True, api_name='/image_to_video'))
    attempt('wan22_image', lambda: Client('zerogpu-aoti/wan2-2-fp8da-aoti-faster', verbose=False).predict(input_image=img, prompt=MOTION, steps=6, api_name='/generate_video'))
    attempt('wan21_image', lambda: Client('multimodalart/wan2-1-fast', verbose=False).predict(input_image=img, prompt=MOTION, height=480, width=832, api_name='/generate_video'))
    attempt('hunyuan15_image', lambda: Client('multimodalart/Hunyuan-Video-1-5', verbose=False).predict(input_image=img, prompt=MOTION, length=61, steps=6, api_name='/generate'))

print('\nSUMMARY')
for r in results: print('RESULT', *r)
for f in sorted(OUT.iterdir()):
    data = base64.b64encode(f.read_bytes()).decode()
    for i in range(0, len(data), 400000):
        print(f'FILE {f.name} {i // 400000:04d} {data[i:i + 400000]}')
