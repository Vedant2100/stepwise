"""Makes one short clip with an open video model on CPU, for free on a GitHub
runner: LTX-Video (2B) through diffusers. The text encoder runs first and is
freed before the video model loads, so both fit in the runner's memory."""
import gc, os, sys, time
import torch
from diffusers import LTXPipeline
from diffusers.utils import export_to_video

PROMPT = os.environ.get('PROMPT') or (
    'A small friendly robot in a cozy library at night files glowing paper notes into a wooden card catalog, '
    'then falls asleep at the desk while the notes float up and rearrange themselves into a neat glowing map. '
    'Warm lamp light, soft shadows, slow camera push-in, 3D animated film style.')
NEG = 'worst quality, blurry, jittery, distorted, text, watermark'
W, H, FRAMES, STEPS = int(os.environ.get('W', 704)), int(os.environ.get('H', 480)), int(os.environ.get('FRAMES', 73)), int(os.environ.get('STEPS', 30))
torch.set_num_threads(os.cpu_count())
t0 = time.time()
log = lambda *a: print(f'[{time.time() - t0:6.0f}s]', *a, flush=True)

pipe = LTXPipeline.from_pretrained('Lightricks/LTX-Video', torch_dtype=torch.bfloat16, transformer=None, vae=None)
log('text encoder loaded')
with torch.no_grad():
    pe, pm, ne, nm = pipe.encode_prompt(PROMPT, NEG, do_classifier_free_guidance=True, max_sequence_length=128, device='cpu')
del pipe; gc.collect()
log('prompt encoded')
pipe = LTXPipeline.from_pretrained('Lightricks/LTX-Video', torch_dtype=torch.bfloat16, text_encoder=None, tokenizer=None)
log('video model loaded')
step_t = [time.time()]
def cb(p, i, t, kw):
    log(f'step {i + 1}/{STEPS}'); return kw
with torch.no_grad():
    frames = pipe(prompt_embeds=pe, prompt_attention_mask=pm, negative_prompt_embeds=ne, negative_prompt_attention_mask=nm,
                  width=W, height=H, num_frames=FRAMES, num_inference_steps=STEPS, guidance_scale=3.0,
                  generator=torch.Generator().manual_seed(7), callback_on_step_end=cb).frames[0]
log('decoded', len(frames), 'frames')
export_to_video(frames, 'clip.mp4', fps=24)
log('saved clip.mp4')
