#!/usr/bin/env python3
"""Build the college team list for Mile High Pong: every NCAA school (D1, D2, D3).

Sources: NCAA.com's school directory (names + logos for all divisions) merged with ESPN's public
team lists (nicknames, abbreviations, team colours, logos for D1 and many D2/D3 football schools).
Schools ESPN doesn't know get their colour picked from their logo.
Writes web/data/teams.json and web/assets/team-logos.webp (one sprite sheet, so the app works offline).
Needs Pillow, plus node + playwright (preinstalled Chromium) to turn NCAA's SVG logos into pictures.
Re-run to refresh:  python3 tools/fetch-teams.py"""
import html, io, json, os, re, subprocess, sys, tempfile, urllib.request, colorsys
from concurrent.futures import ThreadPoolExecutor
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'web')
CELL, COLS = 128, 32
ESPN = 'https://site.api.espn.com/apis/site/v2/sports'
# Colour / abbreviation fixes by ESPN id (ESPN lists some schools as plain black).
FIXES = {
    '2237': {'abbreviation': 'FLC', 'color': '003087', 'alternateColor': 'ffc72c'},  # Fort Lewis Skyhawks
}


def get(url, tries=3):
    for k in range(tries):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'}), timeout=60).read()
        except Exception:
            if k == tries - 1:
                raise


def norm(s):
    s = s.lower().replace('&', 'and').replace('saint ', 'st ').replace('st. ', 'st ')
    s = re.sub(r"\(([^)]*)\)", r' \1 ', s)
    s = re.sub(r"[^a-z0-9 ]", ' ', s)
    s = re.sub(r'\b(university|college|of|the|at)\b', ' ', s)
    s = re.sub(r'\bstate\b', 'st', s)
    return ' '.join(s.split())


# ---------------------------------------------------------------- NCAA directory
ncaa = []
for page in range(0, 60):
    try:
        html = get(f'https://www.ncaa.com/schools-index/{page}').decode('utf-8', 'replace')
    except urllib.error.HTTPError:
        break  # past the last page
    rows = re.findall(r'<a href="/schools/([^"]+)"><img[^>]*src="([^"]+)"[^>]*></a></div></td>\s*<td><a href="/schools/[^"]+">([^<]+)</a></td>\s*<td>([^<]*)</td>', html)
    if not rows:
        break
    for slug, logo, short, full in rows:
        ncaa.append({'slug': slug, 'logo': logo, 'short': short.strip().replace('&amp;', '&'), 'full': full.strip().replace('&amp;', '&')})
print('NCAA schools:', len(ncaa), file=sys.stderr)

# ---------------------------------------------------------------- ESPN (D1 basketball + all-division football)
def espn_list(path):
    d = json.loads(get(f'{ESPN}/{path}'))
    return [t['team'] for t in d['sports'][0]['leagues'][0]['teams']]

espn = {}
for t in espn_list('football/college-football/teams?limit=3000&groups=57') + espn_list('basketball/mens-college-basketball/teams?limit=1000'):
    espn[t['id']] = {**t, **FIXES.get(t['id'], {})}
d1_ids = {t['id'] for t in espn_list('basketball/mens-college-basketball/teams?limit=1000')}
by_loc = {}
for t in espn.values():
    for key in {norm(t.get('location', '')), norm(t.get('shortDisplayName', '')), norm(t.get('nickname', ''))}:
        if key:
            by_loc.setdefault(key, []).append(t)

def match(s):
    for key in (norm(s['short']), norm(s['full'])):
        c = by_loc.get(key)
        if c:
            c = sorted(c, key=lambda t: t['id'] not in d1_ids)
            return c[0]
    return None

# ---------------------------------------------------------------- merge
teams, used = [], set()
for s in ncaa:
    t = match(s)
    if t and t['id'] not in used:
        used.add(t['id'])
        logos = {tuple(l.get('rel', [])): l['href'] for l in t.get('logos', [])}
        bad = (t.get('color') or '000000').lower() in ('000000', 'ffffff')
        teams.append({
            'id': t['id'], 'name': t['displayName'], 'school': t.get('location') or s['short'], 'mascot': t.get('name', ''),
            'abbr': t.get('abbreviation', ''), 'color': None if bad else '#' + t['color'],
            'alt': '#' + (t.get('alternateColor') or 'ffffff'),
            'src': logos.get(('full', 'dark')) or logos.get(('full', 'default')) or s['logo'],
        })
    else:
        words = [w for w in re.split(r'[\s\-]+', s['short']) if w and w[0].isalpha()]
        teams.append({
            'id': 'ncaa-' + s['slug'], 'name': s['short'], 'school': s['short'], 'mascot': '',
            'abbr': ''.join(w[0] for w in words[:4]).upper(), 'color': None, 'alt': '#ffffff', 'src': s['logo'],
        })
# keep any D1 team the directory missed
for tid in d1_ids - used:
    t = espn[tid]
    logos = {tuple(l.get('rel', [])): l['href'] for l in t.get('logos', [])}
    teams.append({'id': tid, 'name': t['displayName'], 'school': t.get('location', ''), 'mascot': t.get('name', ''),
                  'abbr': t.get('abbreviation', ''), 'color': '#' + (t.get('color') or '444444'), 'alt': '#' + (t.get('alternateColor') or 'ffffff'),
                  'src': logos.get(('full', 'dark')) or logos.get(('full', 'default'))})
teams.sort(key=lambda t: t['name'].lower())
print('teams:', len(teams), '| ESPN matched:', len(used), file=sys.stderr)

# ---------------------------------------------------------------- logos
work = tempfile.mkdtemp(prefix='logos-')
def download(i):
    src = teams[i]['src']
    if not src:
        return
    try:
        data = get(src)
    except Exception:
        return
    ext = '.svg' if src.endswith('.svg') else '.png'
    with open(os.path.join(work, f'{i}{ext}'), 'wb') as f:
        f.write(data)

with ThreadPoolExecutor(16) as ex:
    list(ex.map(download, range(len(teams))))
# SVG -> PNG with the preinstalled Chromium
svgs = [f for f in os.listdir(work) if f.endswith('.svg')]
if svgs:
    subprocess.run(['node', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'rasterize-svg.js'), work, str(CELL - 8)], check=True)


def dominant(im):
    """Most common saturated colour in a logo (ignores transparent, near-white, near-black)."""
    small = im.copy()
    small.thumbnail((48, 48))
    counts = {}
    for r, g, b, a in small.getdata():
        if a < 128:
            continue
        h, l, sat = colorsys.rgb_to_hls(r / 255, g / 255, b / 255)
        if l > 0.9 or l < 0.08 or sat < 0.25:
            continue
        key = (r // 24, g // 24, b // 24)
        counts[key] = counts.get(key, 0) + 1
    if not counts:
        return '#8090a0'
    r, g, b = max(counts, key=counts.get)
    return '#%02x%02x%02x' % (r * 24 + 12, g * 24 + 12, b * 24 + 12)


rows = (len(teams) + COLS - 1) // COLS
sheet = Image.new('RGBA', (COLS * CELL, rows * CELL), (0, 0, 0, 0))
nlogo = 0
for i, t in enumerate(teams):
    path = next((os.path.join(work, f'{i}{e}') for e in ('.png', '.svg.png') if os.path.exists(os.path.join(work, f'{i}{e}'))), None)
    im = None
    if path:
        try:
            im = Image.open(path).convert('RGBA')
            bbox = im.getbbox()
            if bbox:
                im = im.crop(bbox)
            im.thumbnail((CELL - 8, CELL - 8), Image.LANCZOS)
        except Exception:
            im = None
    if im:
        cx, cy = (i % COLS) * CELL, (i // COLS) * CELL
        sheet.alpha_composite(im, (cx + (CELL - im.width) // 2, cy + (CELL - im.height) // 2))
        nlogo += 1
    t['logo'] = i if im else -1
    if not t['color']:
        t['color'] = dominant(im) if im else '#8090a0'
    del t['src']

def tidy(name):
    """NCAA short names abbreviate: 'Colorado St.-Pueblo' -> 'Colorado State-Pueblo', 'Colorado Col.' -> 'Colorado College'."""
    name = html.unescape(name)
    name = re.sub(r'\bSt\.(?=$|[\s-])', 'State', name)
    name = re.sub(r'\bCol\.(?=$|[\s-])', 'College', name)
    name = re.sub(r'\bU\.(?=$|[\s-])', 'University', name)
    name = re.sub(r'^Saint\b|^St\.', 'St.', name)
    return name


os.makedirs(os.path.join(ROOT, 'data'), exist_ok=True)
for t in teams:
    if t['id'].startswith('ncaa-'):
        t['name'] = tidy(t['name'])
teams.sort(key=lambda t: t['name'].lower())
with open(os.path.join(ROOT, 'data', 'teams.json'), 'w') as f:
    json.dump({'cell': CELL, 'cols': COLS, 'teams': teams}, f, separators=(',', ':'))
sheet.save(os.path.join(ROOT, 'assets', 'team-logos.webp'), quality=84, method=6)
print(len(teams), 'teams;', nlogo, 'logos;', os.path.getsize(os.path.join(ROOT, 'assets', 'team-logos.webp')) // 1024, 'KB')
