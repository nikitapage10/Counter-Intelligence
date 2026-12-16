#!/usr/bin/env python3
"""Build the NFL team list for Mile High (football): all 32 teams from ESPN's public API.

Writes web/data/nfl.json and web/assets/nfl-logos.webp (a small sprite sheet of its own, so the big
college sheet from fetch-teams.py is not touched and the app keeps working offline).
Needs Pillow.  Re-run to refresh:  python3 tools/fetch-nfl.py"""
import io, json, os, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'web')
CELL, COLS = 192, 8  # bigger cells than the college sheet: the logo is painted large at midfield
URL = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams'


def get(url, tries=3):
    for k in range(tries):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'}), timeout=60).read()
        except Exception:
            if k == tries - 1:
                raise


raw = [t['team'] for t in json.loads(get(URL))['sports'][0]['leagues'][0]['teams']]
raw.sort(key=lambda t: t['displayName'])
teams = []
for t in raw:
    logos = {tuple(l.get('rel', [])): l['href'] for l in t.get('logos', [])}
    teams.append({
        'id': 'nfl-' + t['abbreviation'].lower(), 'name': t['displayName'], 'school': t.get('location', ''),
        'mascot': t.get('name', ''), 'abbr': t['abbreviation'], 'color': '#' + (t.get('color') or '444444'),
        'alt': '#' + (t.get('alternateColor') or 'ffffff'), 'league': 'nfl',
        'src': logos.get(('full', 'dark')) or logos.get(('full', 'default')),
    })


def load(t):
    try:
        im = Image.open(io.BytesIO(get(t['src']))).convert('RGBA')
        bbox = im.getbbox()
        if bbox:
            im = im.crop(bbox)
        im.thumbnail((CELL - 8, CELL - 8), Image.LANCZOS)
        return im
    except Exception as e:
        print('logo failed:', t['name'], e, file=sys.stderr)
        return None


with ThreadPoolExecutor(8) as ex:
    ims = list(ex.map(load, teams))
rows = (len(teams) + COLS - 1) // COLS
sheet = Image.new('RGBA', (COLS * CELL, rows * CELL), (0, 0, 0, 0))
for i, (t, im) in enumerate(zip(teams, ims)):
    if im:
        cx, cy = (i % COLS) * CELL, (i // COLS) * CELL
        sheet.alpha_composite(im, (cx + (CELL - im.width) // 2, cy + (CELL - im.height) // 2))
    t['logo'] = i if im else -1
    del t['src']

os.makedirs(os.path.join(ROOT, 'data'), exist_ok=True)
with open(os.path.join(ROOT, 'data', 'nfl.json'), 'w') as f:
    json.dump({'cell': CELL, 'cols': COLS, 'teams': teams}, f, separators=(',', ':'))
out = os.path.join(ROOT, 'assets', 'nfl-logos.webp')
sheet.save(out, quality=86, method=6)
print(len(teams), 'NFL teams;', os.path.getsize(out) // 1024, 'KB')
