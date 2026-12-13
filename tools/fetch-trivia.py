#!/usr/bin/env python3
"""Download a bundled multiple-choice trivia bank for Party Trivia (web/js/scenes/partytrivia.js).

Source: Open Trivia Database (https://opentdb.com), licensed CC BY-SA 4.0.
The party runs offline, so this builds web/data/trivia.json ahead of time.

  python3 tools/fetch-trivia.py            # fetch everything the API allows, merge into the bank
  python3 tools/fetch-trivia.py --dry-run  # fetch, filter and report, but don't write

How it works
- Takes a session token, so the API never hands out the same question twice.
- Walks a list of party-friendly categories; for each it asks api_count.php how many verified
  questions exist, then pages through them 50 at a time until the token reports "exhausted".
- Respects the rate limit: one request every 5 seconds (plus retries with backoff on network errors
  and on response_code 5 "rate limit").
- Decodes HTML entities, keeps only 4-option multiple-choice questions, drops anything offensive,
  and drops "too obscure" ones (hard questions outside the general-audience categories, very long
  questions or answers, trick formats). Easy / medium are preferred; hard ones are kept only from
  general-audience categories and are tagged so the game can use them sparingly.
- Each question gets a stable id (hash of its text) so the game can remember which ones were
  already asked across nights, and so re-running merges instead of duplicating.
"""

import argparse
import hashlib
import html
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

API = 'https://opentdb.com'
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'web', 'data', 'trivia.json')
RATE = 5.2  # seconds between requests (API limit: 1 per 5 s per IP)

# OpenTDB category id -> (party category shown in the game, keep hard questions?)
CATEGORIES = {
    9: ('General Knowledge', True),
    10: ('Books', False),
    11: ('Movies', True),
    12: ('Music', True),
    13: ('Movies', False),  # musicals & theatre
    14: ('TV', True),
    15: ('Video Games', False),
    16: ('Games', False),  # board games
    17: ('Science', True),
    18: ('Tech', False),
    19: ('Science', False),  # mathematics
    20: ('Mythology', False),
    21: ('Sports', True),
    22: ('Geography', True),
    23: ('History', True),
    25: ('Art', False),
    26: ('Celebrities', False),
    27: ('Animals', True),
    28: ('Vehicles', False),
    29: ('Comics', False),
    30: ('Tech', False),  # gadgets
    32: ('Cartoons', False),
}
# Left out on purpose: 24 Politics (not party-friendly), 31 Japanese Anime & Manga (too niche).

OFFENSIVE = re.compile(r"""\b(
    sex|sexual(ly)?|sexy|porn\w*|rap(e|ed|ist)|nude|naked|nudity|genital\w*|penis|vagina|testic\w*|breasts?|orgasm|
    erotic\w*|prostitut\w*|brothel|condom|fetish|incest|pedophil\w*|paedophil\w*|molest\w*|
    nazis?|hitler|holocaust|genocide|ethnic\s+cleansing|slaves?|slavery|kkk|ku\s+klux|lynch\w*|
    terroris\w*|isis|al.qaeda|9/11|bomb(ing|er)s?|massacre\w*|beheaded|torture\w*|execution|
    suicide|self.harm|overdose|cocaine|heroin|meth(amphetamine)?|abortion|
    racis\w*|racial\s+slur|slur|n.word|retard\w*|faggot|whore|slut|bitch|cunt|fuck\w*|shit\w*|
    serial\s+killer|murder(er|ed|s)?|cannibal\w*
)\b""", re.I | re.X)

OBSCURE_HINTS = re.compile(r"""(
    \bin\s+the\s+(game|anime|manga|visual\s+novel)\b.*\b(what|which|who)\b.*\b(name|called)\b|
    \bversion\s+\d|\bpatch\b|\bspeedrun|\bsteam\b|\bfirmware|\bopcode|\bassembly\s+language|
    \bisbn\b|\bcatalog(ue)?\s+number|\bepisode\s+\d+|\bseason\s+\d+\s+episode|
    \bwhat\s+is\s+the\s+\d+(st|nd|rd|th)\s+(digit|decimal)
)""", re.I | re.X)

DIFF = {'easy': 'e', 'medium': 'm', 'hard': 'h'}


class Api:
    def __init__(self):
        self.last = 0.0
        self.requests = 0

    def get(self, path, params, tries=20):
        url = f'{API}/{path}?{urllib.parse.urlencode(params)}'
        wait = RATE
        for attempt in range(tries):
            gap = time.time() - self.last
            if gap < RATE:
                time.sleep(RATE - gap)
            self.last = time.time()
            self.requests += 1
            try:
                req = urllib.request.Request(url, headers={'User-Agent': 'party-trivia-fetcher/1.0'})
                with urllib.request.urlopen(req, timeout=30) as r:
                    data = json.loads(r.read().decode('utf-8'))
            except (urllib.error.URLError, TimeoutError, ConnectionError, json.JSONDecodeError, OSError) as e:
                print(f'  network error ({e}); retry {attempt + 1}/{tries}', flush=True)
                time.sleep(wait)
                wait = min(60, wait * 1.6)
                continue
            if data.get('response_code') == 5:  # rate limited
                print('  rate limited; backing off', flush=True)
                time.sleep(wait)
                wait = min(60, wait * 1.6)
                continue
            return data
        raise RuntimeError(f'giving up on {url}')


def clean(s):
    s = html.unescape(html.unescape(s or ''))  # some entries are double-encoded
    s = s.replace('\u00a0', ' ').replace('\u200b', '').replace('\u00ad', '')  # nbsp, zero-width space, soft hyphen
    s = re.sub(r'\s+', ' ', s).strip()
    return s


def qid(question, correct):
    return hashlib.sha1(f'{question.lower()}|{correct.lower()}'.encode('utf-8')).hexdigest()[:10]


def reject_reason(q, cat_keep_hard):
    text = ' '.join([q['q'], q['a'], *q['w']])
    if OFFENSIVE.search(text):
        return 'offensive'
    if q['d'] == 'h' and not cat_keep_hard:
        return 'obscure-hard'
    if len(q['q']) > 170 or len(q['q']) < 12:
        return 'length'
    if any(len(x) > 48 for x in [q['a'], *q['w']]):
        return 'long-answer'
    if len({x.lower() for x in [q['a'], *q['w']]}) < 4:
        return 'dup-options'
    if OBSCURE_HINTS.search(q['q']):
        return 'obscure'
    if q['d'] == 'h' and (len(q['q']) > 120 or any(len(x) > 32 for x in [q['a'], *q['w']])):
        return 'obscure-hard'
    if re.search(r'\b(all|none) of the (above|these)\b', text, re.I):
        return 'trick'
    return None


def write(bank, args, api, stats, added, final=False):
    order = {'e': 0, 'm': 1, 'h': 2}
    qs = sorted(bank.values(), key=lambda q: (q['c'], order[q['d']], q['id']))
    by_cat, by_diff = {}, {}
    for q in qs:
        by_cat[q['c']] = by_cat.get(q['c'], 0) + 1
        by_diff[q['d']] = by_diff.get(q['d'], 0) + 1
    if final:
        print(f'\n{api.requests} requests · filter results: {stats}')
        print(f'bank: {len(qs)} questions (+{added} new) · by difficulty {by_diff}')
        for c, n in sorted(by_cat.items(), key=lambda kv: -kv[1]):
            print(f'  {c:18s} {n}')
    if args.dry_run:
        return
    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    out = {
        'source': 'Open Trivia Database (opentdb.com)',
        'license': 'CC BY-SA 4.0',
        'attribution': 'Questions from the Open Trivia Database (opentdb.com), CC BY-SA 4.0',
        'fetched': time.strftime('%Y-%m-%d'),
        'count': len(qs),
        'questions': qs,
    }
    tmp = args.out + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
    os.replace(tmp, args.out)
    print(f'wrote {args.out} ({len(qs)} questions, {os.path.getsize(args.out) // 1024} KB)', flush=True)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--dry-run', action='store_true')
    ap.add_argument('--out', default=OUT)
    ap.add_argument('--categories', help='comma-separated OpenTDB ids (default: all party categories)')
    args = ap.parse_args()

    bank = {}
    if os.path.exists(args.out):
        try:
            with open(args.out, encoding='utf-8') as f:
                for q in json.load(f).get('questions', []):
                    bank[q['id']] = q
            print(f'loaded {len(bank)} existing questions from {args.out}')
        except (OSError, ValueError) as e:
            print(f'could not read existing bank ({e}); starting fresh')

    api = Api()
    tok = api.get('api_token.php', {'command': 'request'})
    token = tok.get('token')
    if not token:
        sys.exit(f'no session token: {tok}')
    print('session token ok', flush=True)

    cats = [int(c) for c in args.categories.split(',')] if args.categories else list(CATEGORIES)
    stats = {}
    added = 0
    for cid in cats:
        party_cat, keep_hard = CATEGORIES[cid]
        cnt = api.get('api_count.php', {'category': cid}).get('category_question_count', {})
        total = int(cnt.get('total_question_count', 0))
        print(f'[{cid}] {party_cat}: {total} verified questions (all types)', flush=True)
        got, cap = 0, 50
        while True:
            amount = min(cap, max(1, total - got))
            data = api.get('api.php', {'amount': amount, 'category': cid, 'token': token})
            code = data.get('response_code')
            if code == 3:  # token not found (expired after 6 h of no use) -> new one
                token = api.get('api_token.php', {'command': 'request'})['token']
                continue
            if code == 4:  # token has served everything in this query
                break
            if code == 1:  # fewer left than asked for: ask for fewer
                if amount <= 1:
                    break
                cap = amount // 2
                continue
            if code != 0:
                print(f'  unexpected response {code}; moving on', flush=True)
                break
            results = data.get('results', [])
            got += len(results)
            for r in results:
                if r.get('type') != 'multiple':
                    continue
                q = {
                    'q': clean(r['question']),
                    'a': clean(r['correct_answer']),
                    'w': [clean(x) for x in r['incorrect_answers']],
                    'd': DIFF.get(r.get('difficulty'), 'm'),
                    'c': party_cat,
                }
                if len(q['w']) != 3:
                    continue
                why = reject_reason(q, keep_hard)
                stats[why or 'kept'] = stats.get(why or 'kept', 0) + 1
                if why:
                    continue
                q['id'] = qid(q['q'], q['a'])
                if q['id'] not in bank:
                    added += 1
                bank[q['id']] = {'id': q['id'], 'c': q['c'], 'd': q['d'], 'q': q['q'], 'a': q['a'], 'w': q['w']}
            print(f'  fetched {got}/{total} · bank {len(bank)}', flush=True)
        write(bank, args, api, stats, added)  # checkpoint after every category

    write(bank, args, api, stats, added, final=True)


if __name__ == '__main__':
    main()
