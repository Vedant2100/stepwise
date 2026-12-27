"""Lists the API of free Hugging Face Spaces that run open video and image models."""
import os, sys
from gradio_client import Client
SPACES = os.environ.get('SPACES', 'Lightricks/ltx-video-distilled,zerogpu-aoti/wan2-2-fp8da-aoti-faster,multimodalart/wan2-1-fast,multimodalart/Hunyuan-Video-1-5,black-forest-labs/FLUX.1-schnell').split(',')
for s in SPACES:
    print(f'\n===== {s}', flush=True)
    try:
        c = Client(s, verbose=False)
        info = c.view_api(return_format='dict', print_info=False)
        for name, ep in (info.get('named_endpoints') or {}).items():
            params = [(p.get('parameter_name'), p.get('python_type', {}).get('type'), p.get('parameter_default')) for p in ep.get('parameters', [])]
            print('ENDPOINT', name, params, '->', [r.get('python_type', {}).get('type') for r in ep.get('returns', [])])
    except Exception as e:
        print('ERROR', type(e).__name__, str(e)[:300])
