#!/usr/bin/env python3
"""Generate an image asset with the OpenAI Images API.
Usage: gen-image.py OUT.png "prompt" [--size 1024x1024] [--transparent] [--max 512]
Needs network access to api.openai.com with an API key (OPENAI_API_KEY, or a proxy that injects it)."""
import argparse, base64, io, json, os, sys, urllib.request
from PIL import Image

ap = argparse.ArgumentParser()
ap.add_argument('out'); ap.add_argument('prompt')
ap.add_argument('--size', default='1024x1024'); ap.add_argument('--transparent', action='store_true')
ap.add_argument('--max', type=int, default=512); ap.add_argument('--model', default='gpt-image-2')
ap.add_argument('--quality', default='medium')
a = ap.parse_args()
body = {'model': a.model, 'prompt': a.prompt, 'size': a.size, 'quality': a.quality, 'n': 1}
if a.transparent:
    body['background'] = 'transparent'
    body['output_format'] = 'png'
req = urllib.request.Request('https://api.openai.com/v1/images/generations', data=json.dumps(body).encode(),
    headers={'Content-Type': 'application/json', 'Authorization': 'Bearer ' + os.environ.get('OPENAI_API_KEY', 'proxy-injected')})
try:
    res = json.load(urllib.request.urlopen(req, timeout=300))
except urllib.error.HTTPError as e:
    sys.exit(f'HTTP {e.code}: {e.read().decode()[:500]}')
img = Image.open(io.BytesIO(base64.b64decode(res['data'][0]['b64_json'])))
img.thumbnail((a.max, a.max), Image.LANCZOS)
img.save(a.out, optimize=True)
print(a.out, img.size, os.path.getsize(a.out), 'bytes')
