#!/usr/bin/env python3
"""Download all NCAA Division I teams (plus a few extra schools, see EXTRAS) (names, colours, logos) from ESPN's public team list and pack
the logos into one sprite sheet so the app works offline.
Writes web/data/teams.json and web/assets/team-logos.webp. Re-run to refresh."""
import io, json, os, urllib.request
from concurrent.futures import ThreadPoolExecutor
from PIL import Image

ROOT = os.path.join(os.path.dirname(__file__), '..', 'web')
URL = 'https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/teams?limit=1000'
CELL, COLS = 160, 20
# Non-D1 schools to include: ESPN team id (from its college-football list) -> colour fixes.
EXTRAS = {
    '2237': {'abbreviation': 'FLC', 'color': '003087', 'alternateColor': 'ffc72c'},  # Fort Lewis Skyhawks (Durango, CO; D2)
}

def get(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'}), timeout=60).read()

teams = [t['team'] for t in json.loads(get(URL))['sports'][0]['leagues'][0]['teams']]
for tid, fix in EXTRAS.items():
    t = json.loads(get(f'https://site.api.espn.com/apis/site/v2/sports/football/college-football/teams/{tid}'))['team']
    teams.append({**t, **fix})
teams.sort(key=lambda t: t['displayName'])

def logo(t):
    logos = {tuple(l.get('rel', [])): l['href'] for l in t.get('logos', [])}
    for rel in (('full', 'dark'), ('full', 'default')):
        if rel in logos:
            try:
                im = Image.open(io.BytesIO(get(logos[rel]))).convert('RGBA')
                im.thumbnail((CELL - 8, CELL - 8), Image.LANCZOS)
                return im
            except Exception:
                pass
    return None

with ThreadPoolExecutor(16) as ex:
    images = list(ex.map(logo, teams))

rows = (len(teams) + COLS - 1) // COLS
sheet = Image.new('RGBA', (COLS * CELL, rows * CELL), (0, 0, 0, 0))
out = []
for i, (t, im) in enumerate(zip(teams, images)):
    cx, cy = (i % COLS) * CELL, (i // COLS) * CELL
    if im:
        sheet.alpha_composite(im, (cx + (CELL - im.width) // 2, cy + (CELL - im.height) // 2))
    out.append({
        'id': t['id'], 'name': t['displayName'], 'school': t.get('location', ''), 'mascot': t.get('name', ''),
        'abbr': t.get('abbreviation', ''), 'color': '#' + (t.get('color') or '444444'),
        'alt': '#' + (t.get('alternateColor') or 'ffffff'), 'logo': i if im else -1,
    })

os.makedirs(os.path.join(ROOT, 'data'), exist_ok=True)
with open(os.path.join(ROOT, 'data', 'teams.json'), 'w') as f:
    json.dump({'cell': CELL, 'cols': COLS, 'teams': out}, f, separators=(',', ':'))
sheet.save(os.path.join(ROOT, 'assets', 'team-logos.webp'), quality=88, method=6)
print(len(out), 'teams;', sum(1 for o in out if o['logo'] >= 0), 'logos;',
      os.path.getsize(os.path.join(ROOT, 'assets', 'team-logos.webp')) // 1024, 'KB')
