// PARTY TRIVIA
// General-knowledge drinking trivia with NEW questions every night. Two teams (one per long side)
// or four teams (one per quadrant). Every team has 4 big answer pads (A-D) along its edge, facing
// it; the question is printed twice in the middle (once per long side) with a countdown.
// Scoring: the first correct team gets 3 points, the next 2, everyone else who is right 1.
// Wrong (or too slow) = DRINK. Every 3rd question the trailing team picks the category; every
// 5th question is a STEAL round: the first correct team steals 2 points from each team that got
// it wrong. After each reveal a scoreboard; most points after the last question wins.
//
// Questions: the bundled bank web/data/trivia.json (Open Trivia DB, CC BY-SA 4.0, built by
// tools/fetch-trivia.py) plus, when online, fresh questions fetched in the background from
// opentdb.com (kept in localStorage for later offline nights). Asked question ids are stored in
// localStorage so nothing repeats across nights until the whole bank has been used.

import { Sparkles, glowSprite, clamp, rand } from '../fx.js';
import { sfx } from '../sfx.js';
import { Confetti, shade, drawTimerRing } from './games-common.js';
import { face, label, panel, Btn, drawBtn, beatBump, Shake, roundRect } from './arcade-common.js';
import { PressTarget, rectHit, fitText, drawLines, hoverFrame } from './party-common.js';

const FONT = 'system-ui, "Segoe UI", Arial, sans-serif';
const TEAMS = [
  { name: 'RED', rgb: '255,70,95', hex: '#ff465f' },
  { name: 'GREEN', rgb: '60,235,140', hex: '#3ceb8c' },
  { name: 'BLUE', rgb: '80,170,255', hex: '#50aaff' },
  { name: 'GOLD', rgb: '255,200,60', hex: '#ffc83c' },
];
const LETTERS = ['A', 'B', 'C', 'D'];
const ASK_TIME = 20;
const PTS = [3, 2, 1];
const STEAL = 2;
const ASKED_KEY = 'counter-intelligence-partytrivia-asked-v1';
const EXTRA_KEY = 'counter-intelligence-partytrivia-extra-v1';
const ATTRIB = 'Questions: Open Trivia Database (opentdb.com) · CC BY-SA 4.0';
const VIOLET = '170,120,255';
// geometry (canvas px)
const ROW_Y = [700, 97]; // pad row top: bottom side, top side
const PAD_H = 185;
const BAND = { x: 420, w: 1080 }; // question area in the middle band

const OFFENSIVE = /\b(sex|sexual|porn|rape|nude|naked|nazi|hitler|holocaust|genocide|slave|slavery|terroris\w*|suicide|cocaine|heroin|murder\w*|racis\w*|fuck|shit|bitch|whore)\b/i;

// Tiny fallback so the game still runs if the bank file is missing.
const FALLBACK = [
  { id: 'fb1', c: 'General Knowledge', d: 'e', q: 'How many legs does a spider have?', a: '8', w: ['6', '10', '12'] },
  { id: 'fb2', c: 'Geography', d: 'e', q: 'What is the capital of Australia?', a: 'Canberra', w: ['Sydney', 'Melbourne', 'Perth'] },
  { id: 'fb3', c: 'Science', d: 'e', q: 'What gas do plants absorb from the air?', a: 'Carbon dioxide', w: ['Oxygen', 'Nitrogen', 'Helium'] },
  { id: 'fb4', c: 'Music', d: 'e', q: 'How many strings does a standard guitar have?', a: '6', w: ['4', '5', '7'] },
  { id: 'fb5', c: 'History', d: 'e', q: 'Who was the first President of the United States?', a: 'George Washington', w: ['Thomas Jefferson', 'Abraham Lincoln', 'John Adams'] },
  { id: 'fb6', c: 'Animals', d: 'e', q: 'What is the largest mammal on Earth?', a: 'Blue whale', w: ['African elephant', 'Giraffe', 'Orca'] },
  { id: 'fb7', c: 'Movies', d: 'e', q: 'Which movie features the line "I\'ll be back"?', a: 'The Terminator', w: ['Rambo', 'Die Hard', 'Predator'] },
  { id: 'fb8', c: 'Sports', d: 'e', q: 'How many players does a soccer team have on the field?', a: '11', w: ['9', '10', '12'] },
];

const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const loadJSON = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
const saveJSON = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* full / private */ } };
function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); }

// ------------------------------------------------------------------------------ question bank
class Bank {
  constructor() {
    this.qs = [];
    this.texts = new Set();
    this.asked = new Set(loadJSON(ASKED_KEY, []));
    this.loaded = false;
    this.fresh = 0; // questions fetched online this session
    this.status = 'loading questions…';
    this.add(loadJSON(EXTRA_KEY, []));
    this.load();
  }

  add(list) {
    let n = 0;
    for (const q of list) {
      if (!q || !q.q || !q.a || !Array.isArray(q.w) || q.w.length !== 3) continue;
      const k = norm(q.q);
      if (this.texts.has(k)) continue;
      this.texts.add(k);
      this.qs.push(q);
      n++;
    }
    return n;
  }

  async load() {
    try {
      const res = await fetch(new URL('../../data/trivia.json', import.meta.url), { cache: 'no-cache' });
      const data = await res.json();
      this.add(data.questions || []);
    } catch (e) { /* offline preview without the file */ }
    if (this.qs.length < 20) this.add(FALLBACK);
    this.loaded = true;
    this.status = '';
    if (typeof navigator !== 'undefined' && navigator.onLine !== false) this.topUp();
  }

  // Background top-up from opentdb.com (1 request per 5 s, easy + medium only).
  async topUp() {
    const get = async (url) => {
      const ctl = new AbortController();
      const to = setTimeout(() => ctl.abort(), 9000);
      try { const r = await fetch(url, { signal: ctl.signal, cache: 'no-store' }); return await r.json(); } finally { clearTimeout(to); }
    };
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const dec = document.createElement('textarea');
    const clean = (s) => { dec.innerHTML = s; const v = dec.value; dec.innerHTML = v; return dec.value.replace(/[\u00ad\u200b]/g, '').replace(/\s+/g, ' ').trim(); };
    try {
      await sleep(3000);
      const tok = await get('https://opentdb.com/api_token.php?command=request');
      const token = tok && tok.token;
      const extra = loadJSON(EXTRA_KEY, []);
      for (const diff of ['easy', 'medium', 'easy', 'medium']) {
        await sleep(5500);
        const data = await get(`https://opentdb.com/api.php?amount=50&type=multiple&difficulty=${diff}${token ? '&token=' + token : ''}`);
        if (!data || data.response_code !== 0) continue;
        const list = [];
        for (const r of data.results) {
          const q = { c: catName(clean(r.category)), d: diff[0], q: clean(r.question), a: clean(r.correct_answer), w: r.incorrect_answers.map(clean) };
          const all = [q.q, q.a, ...q.w].join(' ');
          if (OFFENSIVE.test(all) || q.q.length > 170 || [q.a, ...q.w].some((x) => x.length > 48) || /Anime|Politics/.test(r.category)) continue;
          q.id = 'o' + hash(norm(q.q) + '|' + q.a.toLowerCase());
          list.push(q);
        }
        const n = this.add(list);
        this.fresh += n;
        extra.push(...list.filter((q) => this.qs.includes(q)));
      }
      saveJSON(EXTRA_KEY, extra.slice(-1500));
    } catch (e) { /* offline: the bundled bank is enough */ }
  }

  unasked(cat = null) { return this.qs.filter((q) => !this.asked.has(q.id) && (!cat || q.c === cat)); }

  // Categories with plenty of unasked questions.
  categories() {
    const n = new Map();
    for (const q of this.qs) if (!this.asked.has(q.id)) n.set(q.c, (n.get(q.c) || 0) + 1);
    return [...n.entries()].filter(([, k]) => k >= 3).map(([c]) => c);
  }

  draw(cat = null) {
    // no category asked for: pick one first (weighted by sqrt of its size), so the huge
    // categories (video games, general knowledge) don't swamp the small fun ones
    if (!cat) {
      const n = new Map();
      for (const q of this.qs) if (!this.asked.has(q.id)) n.set(q.c, (n.get(q.c) || 0) + 1);
      let r = Math.random() * [...n.values()].reduce((a, k) => a + Math.sqrt(k), 0);
      for (const [c, k] of n) { r -= Math.sqrt(k); if (r <= 0) { cat = c; break; } }
    }
    let pool = this.unasked(cat);
    if (!pool.length && cat) pool = this.unasked();
    if (!pool.length) { this.asked.clear(); saveJSON(ASKED_KEY, []); pool = this.unasked(cat); if (!pool.length) pool = this.qs; }
    // prefer easy / medium: hard questions only now and then
    const soft = pool.filter((q) => q.d !== 'h');
    if (soft.length && Math.random() > 0.12) pool = soft;
    const q = pool[(Math.random() * pool.length) | 0];
    this.asked.add(q.id);
    saveJSON(ASKED_KEY, [...this.asked]);
    return q;
  }
}

// Map OpenTDB's category names to the bank's party categories.
function catName(c) {
  const m = [[/Film|Musicals/, 'Movies'], [/Music/, 'Music'], [/Television/, 'TV'], [/Video Games/, 'Video Games'], [/Board Games/, 'Games'],
    [/Books/, 'Books'], [/Comics/, 'Comics'], [/Cartoon/, 'Cartoons'], [/Computers|Gadgets/, 'Tech'], [/Science|Mathematics/, 'Science'],
    [/Mythology/, 'Mythology'], [/Sports/, 'Sports'], [/Geography/, 'Geography'], [/History/, 'History'], [/Art/, 'Art'],
    [/Celebrities/, 'Celebrities'], [/Animals/, 'Animals'], [/Vehicles/, 'Vehicles']];
  for (const [re, n] of m) if (re.test(c)) return n;
  return 'General Knowledge';
}

// ------------------------------------------------------------------------------ scene
export default class PartyTriviaScene {
  static id = 'partytrivia';
  static touchFx = false; // touch FX layer (touchfx.js) off: precise UI / own touch feedback
  static title = 'Party Trivia';
  static kind = 'game';
  static backdrop = { image: 'bg-gameshow.jpg', fx: 'still', dim: 0.62, snow: 0.06, veil: 0.34, atmos: [0.05, 0.03, 0.12], vignette: 0.45, edgeFrost: 0.25 };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.bank = new Bank();
    this.fx = new Sparkles();
    this.confetti = new Confetti();
    this.shake = new Shake();
    this.textCache = new Map();
    this.time = 0;
    this.nTeams = 2;
    this.nQuestions = 10;
    // title / board buttons, one set facing each long side (index 0 bottom, 1 top)
    const B = (r, o) => [new Btn(0, 0, r, o), new Btn(0, 0, r, o)];
    this.btn = {
      two: B(78, { cooldown: 0.5 }), four: B(78, { cooldown: 0.5 }),
      minus: B(56, { cooldown: 0.3 }), plus: B(56, { cooldown: 0.3 }),
      start: B(92, { cooldown: 1 }), next: B(74, { cooldown: 0.8 }), quit: B(52, { hold: 1.2 }),
    };
    this.layoutButtons();
    this.reset();
  }

  reset() {
    this.go('title');
    this.score = [0, 0, 0, 0];
    this.qNum = 0;
    this.q = null;
    this.buildPads();
    this.app.backdrop?.tweak?.({ tint: [1, 1, 1] });
  }

  go(s) { this.state = s; this.stateT = 0; }

  // ------------------------------------------------------------------ layout
  // Team t: side (0 bottom, 1 top) and x-range of its pads.
  teamGeom(t) {
    const W = this.W;
    if (this.nTeams === 2) return { side: t, x0: 50, x1: W - 50 };
    const side = t < 2 ? 0 : 1, left = t % 2 === 0;
    // bottom: t0 left, t1 right · top (readers face the other way): t2 on their left = canvas right
    const onLeft = side === 0 ? left : !left;
    return { side, x0: onLeft ? 50 : W / 2 + 25, x1: onLeft ? W / 2 - 25 : W - 50 };
  }

  buildPads() {
    this.pads = [];
    for (let t = 0; t < this.nTeams; t++) {
      const g = this.teamGeom(t), gap = 18, w = (g.x1 - g.x0 - gap * 3) / 4, y = ROW_Y[g.side];
      for (let k = 0; k < 4; k++) {
        // letters run left-to-right as seen by the team
        const slot = g.side === 0 ? k : 3 - k;
        const x = g.x0 + slot * (w + gap);
        this.pads.push({ team: t, k, x, y, w, h: PAD_H, rot: g.side ? Math.PI : 0, target: new PressTarget(rectHit(x - 8, y - 8, w + 16, PAD_H + 16), 0.6), flash: 0 });
      }
    }
    this.textCache.clear();
  }

  layoutButtons() {
    const { W, H } = this, b = this.btn;
    for (const s of [0, 1]) {
      // positions as seen from side s (x mirrored for the top side)
      const at = (btn, x, y) => btn[s].at(s ? W - x : x, s ? H - y : y);
      at(b.two, 260, 795); at(b.four, 470, 795);
      at(b.minus, 1240, 800); at(b.plus, 1480, 800);
      at(b.start, 1730, 790);
      at(b.next, 1760, 795);
      at(b.quit, 340, 590);
    }
  }

  teamsOnSide(s) { const r = []; for (let t = 0; t < this.nTeams; t++) if (this.teamGeom(t).side === s) r.push(t); return r; }

  // ------------------------------------------------------------------ flow
  newGame() {
    this.score = [0, 0, 0, 0];
    this.qNum = 0;
    this.buildPads();
    this.app.backdrop?.tweak?.({ tint: [1, 1, 1] });
    sfx.play('horn', { vol: 0.6 });
    this.fx.ring(this.W / 2, this.H / 2, { color: VIOLET, radius: 600, life: 1, width: 18 });
    this.nextQuestion();
  }

  nextQuestion() {
    this.qNum++;
    this.steal = this.qNum % 5 === 0;
    if (this.qNum % 3 === 1) this.startPick();
    else this.ask(null);
  }

  // The trailing team (ties: rotate) picks from 3 categories, or RANDOM.
  startPick() {
    const cats = shuffle(this.bank.categories()).slice(0, 3);
    if (cats.length < 3) return this.ask(null);
    const low = Math.min(...this.score.slice(0, this.nTeams));
    const cands = [...Array(this.nTeams).keys()].filter((t) => this.score[t] === low);
    this.picker = cands[Math.floor(this.qNum / 3) % cands.length];
    this.pickCats = [...cats, 'RANDOM'];
    this.go('pick');
    sfx.play('whoosh', { vol: 0.6 });
  }

  ask(cat) {
    const q = this.bank.draw(cat === 'RANDOM' ? null : cat);
    const order = shuffle([0, 1, 2, 3]);
    const opts = [q.a, ...q.w];
    this.q = q;
    this.opts = order.map((i) => opts[i]);
    this.correct = order.indexOf(0);
    this.lock = Array(this.nTeams).fill(-1);
    this.lockT = Array(this.nTeams).fill(0);
    this.result = null;
    this.textCache.clear();
    this.lastTick = 99;
    this.go('intro');
    sfx.play('card', { vol: 0.8 });
    if (this.steal) setTimeout(() => sfx.play('horn', { vol: 0.5, pitch: 1.3 }), 200);
  }

  reveal() {
    const n = this.nTeams, right = [], res = [];
    for (let t = 0; t < n; t++) if (this.lock[t] === this.correct) right.push(t);
    right.sort((a, b) => this.lockT[a] - this.lockT[b]);
    for (let t = 0; t < n; t++) res[t] = { ok: false, pts: 0, drink: true, tag: this.lock[t] < 0 ? 'TOO SLOW' : 'WRONG' };
    right.forEach((t, i) => { res[t] = { ok: true, pts: PTS[Math.min(i, 2)], drink: false, tag: i === 0 ? 'FIRST!' : 'CORRECT' }; });
    if (this.steal && right.length) {
      const thief = right[0];
      let stolen = 0;
      for (let t = 0; t < n; t++) if (!res[t].ok) { const k = Math.min(STEAL, this.score[t]); this.score[t] -= k; res[t].pts = -k; stolen += k; }
      res[thief].pts += stolen;
      res[thief].tag = stolen ? `STOLE ${stolen}!` : 'FIRST!';
    }
    for (let t = 0; t < n; t++) if (res[t].ok) this.score[t] += res[t].pts; // the thief's pts include what it stole
    this.result = res;
    this.go('reveal');
    sfx.play('chime', { vol: 0.8 });
    for (const pd of this.pads) if (pd.k === this.correct) {
      const ok = res[pd.team].ok, cx = pd.x + pd.w / 2, cy = pd.y + pd.h / 2;
      if (ok) {
        this.fx.burst(cx, cy, { count: 50, color: TEAMS[pd.team].rgb, speed: 480, size: 24 });
        this.fx.ring(cx, cy, { color: '255,255,255', radius: 260, width: 12 });
        this.app.backdrop?.splash(cx / this.W, cy / this.H, 1.2, 1.8);
      }
    }
    setTimeout(() => {
      if (this.state !== 'reveal') return;
      if (right.length) { sfx.play('sparkle', { vol: 0.8 }); sfx.play('cheer', { vol: 0.5 }); }
      if (res.some((r) => r.drink)) setTimeout(() => sfx.play('buzz', { vol: 0.5 }), 250);
    }, 700);
    if (right.length) this.confetti.burst(this.W / 2, this.H / 2, 80, 800, [TEAMS[right[0]].rgb, '255,255,255', VIOLET]);
  }

  finish() {
    const n = this.nTeams, best = Math.max(...this.score.slice(0, n));
    this.winners = [...Array(n).keys()].filter((t) => this.score[t] === best);
    this.go('final');
    this.app.stats && this.app.stats.event('game-end', { game: 'partytrivia', winner: this.winners.map((t) => TEAMS[t].name).join(' & '), detail: this.score.slice(0, n).join('-') });
    sfx.play('win', { vol: 0.9 });
    setTimeout(() => sfx.play('cheer', { vol: 0.8 }), 300);
    const w = TEAMS[this.winners[0]].rgb.split(',').map((v) => 0.65 + (v / 255) * 0.45);
    this.app.backdrop?.tweak?.({ tint: w });
    for (let k = 0; k < 4; k++) this.app.backdrop?.splash(rand(0.2, 0.8), rand(0.2, 0.8), 2, 3);
  }

  // ------------------------------------------------------------------ update
  onEvent(name, e) { if (name === 'bounce') sfx.play('plunk', { x: e.x ?? 0.5 }); }

  update(dt, field) {
    const { W, H } = this;
    this.time += dt;
    this.stateT += dt;
    this._dt = dt;
    this.fx.update(dt);
    this.confetti.update(dt);
    this.shake.update(dt);
    const m = this.app.music;
    if (m && m.drop) {
      this.confetti.burst(W / 2, H / 2, 90, 900, [VIOLET, '80,170,255', '255,255,255']);
      this.fx.ring(W / 2, H / 2, { color: VIOLET, radius: 700, life: 0.9, width: 16 });
      this.shake.kick(6);
    }
    const b = this.btn;
    const up = (x) => x.update(dt, field, W, H) && this.stateT > 0.45;
    const click = (x, pitch = 1) => sfx.play('click', { x: x.x / W, pitch });
    const st = this.state;

    // pads
    for (const p of this.pads) {
      p.flash = Math.max(0, p.flash - dt * 2);
      const canAsk = st === 'ask' && this.lock[p.team] < 0;
      const canPick = st === 'pick' && p.team === this.picker && this.stateT > 0.8;
      p.target.enabled = canAsk || canPick;
      if (!p.target.update(dt, field, W, H)) continue;
      const cx = p.x + p.w / 2, cy = p.y + p.h / 2;
      p.flash = 1;
      this.fx.burst(cx, cy, { count: 24, color: TEAMS[p.team].rgb, speed: 300, size: 20 });
      if (canPick) { sfx.play('click', { x: cx / W, pitch: 1.2 }); this.pickCat = this.pickCats[p.k]; this.ask(this.pickCat); return; }
      this.lock[p.team] = p.k;
      this.lockT[p.team] = this.stateT;
      sfx.play('pop', { x: cx / W, vol: 0.7, pitch: 1 + p.k * 0.1 });
      this.app.backdrop?.splash(cx / W, cy / H, 0.5, 1);
    }

    if (st === 'title') {
      for (const s of [0, 1]) {
        if (up(b.two[s])) { click(b.two[s]); this.nTeams = 2; this.buildPads(); }
        if (up(b.four[s])) { click(b.four[s]); this.nTeams = 4; this.buildPads(); }
        if (up(b.minus[s])) { click(b.minus[s], 0.9); this.nQuestions = clamp(this.nQuestions - 5, 5, 40); }
        if (up(b.plus[s])) { click(b.plus[s], 1.1); this.nQuestions = clamp(this.nQuestions + 5, 5, 40); }
        if (up(b.start[s]) && this.bank.loaded) { click(b.start[s]); this.newGame(); return; }
      }
    } else if (st === 'pick') {
      if (this.stateT > 12) this.ask(null); // nobody picked
    } else if (st === 'intro') {
      if (this.stateT > (this.steal ? 2.4 : 1.4)) this.go('ask');
    } else if (st === 'ask') {
      const left = Math.ceil(ASK_TIME - this.stateT);
      if (left <= 5 && left >= 1 && left < this.lastTick) { this.lastTick = left; sfx.play('tick', { vol: 0.6, pitch: left === 1 ? 1.3 : 1 }); }
      this.allT = this.lock.every((l) => l >= 0) ? (this.allT || 0) + dt : 0;
      if (this.stateT >= ASK_TIME || this.allT > 0.7) this.reveal();
    } else if (st === 'reveal') {
      if (this.stateT > 5) this.go('board');
    } else if (st === 'board') {
      let next = this.stateT > 7;
      for (const s of [0, 1]) if (up(b.next[s])) { click(b.next[s]); next = true; }
      if (next) { if (this.qNum >= this.nQuestions) this.finish(); else this.nextQuestion(); }
    } else if (st === 'final') {
      if (this.stateT < 6 && Math.random() < dt * 3) this.confetti.burst(rand(0.1, 0.9) * W, rand(0.15, 0.85) * H, 50, 700, [TEAMS[this.winners[0]].rgb, '255,255,255']);
      for (const s of [0, 1]) {
        b.start[s].enabled = this.stateT > 3;
        if (up(b.start[s])) { click(b.start[s]); this.go('title'); this.app.backdrop?.tweak?.({ tint: [1, 1, 1] }); }
      }
    }
    if (st !== 'title' && st !== 'final') for (const s of [0, 1]) if (up(b.quit[s])) { sfx.play('whoosh'); this.reset(); return; }
  }

  // ------------------------------------------------------------------ drawing helpers
  fit(ctx, key, text, w, h, max, min = 24, weight = 800) {
    let f = this.textCache.get(key);
    if (!f || f.text !== text) {
      ctx.save();
      f = fitText(ctx, text, w, h, { max, min, weight, family: FONT });
      f.text = text;
      ctx.restore();
      this.textCache.set(key, f);
    }
    return f;
  }

  // Draw fn in a frame centred on (x, y) for side s (0 bottom readers, 1 top readers).
  side(ctx, s, x, y, fn) { face(ctx, x, y, s ? Math.PI : 0, fn); }

  drawPad(ctx, p) {
    const st = this.state, t = this.time, team = TEAMS[p.team], bump = beatBump(this.app.music);
    const picking = st === 'pick', reveal = st === 'reveal';
    const mine = this.lock && this.lock[p.team] === p.k;
    const isCorrect = p.k === this.correct;
    let alpha = 1, text = '', rgb = team.rgb;
    if (picking) {
      if (p.team === this.picker) { text = this.pickCats[p.k]; rgb = p.k === 3 ? VIOLET : team.rgb; } else { alpha = 0.35; }
    } else if (st === 'ask' || st === 'intro' || reveal) {
      text = this.opts[p.k];
      if (st === 'intro') alpha = clamp(this.stateT / 0.6, 0.25, 1);
      if (st === 'ask' && this.lock[p.team] >= 0 && !mine) alpha = 0.35;
      if (reveal && !isCorrect && !mine) alpha = 0.25;
      if (reveal && isCorrect) rgb = '120,255,160';
      else if (reveal && mine) rgb = '255,70,70';
    } else alpha = 0.3;
    const { x, y, w, h } = p, cx = x + w / 2, cy = y + h / 2;
    const hv = (st === 'ask' && this.lock && this.lock[p.team] < 0) || (picking && p.team === this.picker) ? p.target.hov : 0;
    if (hv > 0.02) hoverFrame(ctx, cx, cy, w, h, hv, { rgb, t, rot: p.rot || 0, r: 18 });
    const s = 1 + p.flash * 0.04 + p.target.hot * 0.02 + bump * 0.02 + hv * 0.04;
    const strong = mine || (reveal && isCorrect) || (picking && p.team === this.picker);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(cx, cy);
    ctx.scale(s, s);
    // glow (sprite, cheap)
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alpha * Math.min(1, (strong ? 0.5 : 0.18) + p.target.hot * 0.25 + p.flash * 0.5 + bump * 0.25 + (reveal && isCorrect ? 0.3 * (1 + Math.sin(t * 10)) : 0));
    ctx.drawImage(glowSprite(rgb, 128), -w * 0.75, -h * 1.1, w * 1.5, h * 2.2);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = alpha;
    roundRect(ctx, -w / 2, -h / 2, w, h, 30);
    ctx.fillStyle = 'rgba(6,6,20,0.88)';
    ctx.fill();
    ctx.fillStyle = `rgba(${rgb},${strong ? 0.42 : 0.14})`;
    ctx.fill();
    ctx.lineWidth = mine && !reveal ? 10 : 6;
    ctx.strokeStyle = mine && !reveal ? '#fff' : `rgb(${rgb})`;
    ctx.stroke();
    ctx.restore();
    // letter + text, facing the team
    const narrow = w < 300;
    this.side(ctx, p.rot ? 1 : 0, cx, cy, (c) => {
      c.globalAlpha = alpha;
      const bx = narrow ? -w / 2 + 40 : -w / 2 + 58, by = narrow ? -h / 2 + 40 : 0, br = narrow ? 28 : 40;
      c.fillStyle = `rgb(${rgb})`;
      c.beginPath();
      c.arc(bx, by, br, 0, Math.PI * 2);
      c.fill();
      c.font = `900 ${narrow ? 34 : 46}px ${FONT}`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillStyle = '#0a0a18';
      c.fillText(picking ? (p.k === 3 ? '?' : '★') : LETTERS[p.k], bx, by + 2);
      if (text) {
        const tw = narrow ? w - 28 : w - 140, th = narrow ? h - 92 : h - 30;
        const tx = narrow ? 0 : 50, ty = narrow ? 30 : 0;
        const f = this.fit(c, `pad${p.team}-${p.k}`, text, tw, th, narrow ? 34 : 46, 26);
        c.translate(tx, ty);
        drawLines(c, f.lines, f.lh, { font: f.font, color: '#fff', glow: 'rgba(0,0,0,0.9)', blur: 10 });
      }
      if (mine && st === 'ask') label(c, 'LOCKED', narrow ? w / 2 - 70 : w / 2 - 80, -h / 2 + 24, { size: 26, color: '#fff', glow: team.hex, outline: 0.1 });
    });
  }

  // Team tab + score above (toward the middle of) its pad row.
  drawTeamTabs(ctx) {
    for (let t = 0; t < this.nTeams; t++) {
      const g = this.teamGeom(t), team = TEAMS[t], s = g.side;
      const y = s ? ROW_Y[1] + PAD_H + 6 : ROW_Y[0] - 6;
      const x = (g.x0 + g.x1) / 2;
      this.side(ctx, s, x, y, (c) => {
        const r = this.result && this.result[t];
        const txt = `${team.name}  ${this.score[t]}`;
        c.font = `900 30px ${FONT}`;
        const w = c.measureText(txt).width + 50;
        panel(c, -w / 2, -24, w, 48, { rgb: team.rgb, alpha: 0.82, rim: 0.95, r: 24 });
        label(c, txt, 0, 1, { size: 30, color: team.hex, outline: 0 });
        if (this.state === 'ask' && this.lock[t] >= 0) label(c, '✓ LOCKED IN', w / 2 + 100, 1, { size: 26, color: '#fff', glow: team.hex });
        if (r && this.state === 'reveal') label(c, r.pts ? `${r.pts > 0 ? '+' : ''}${r.pts}` : '', -w / 2 - 50, 1, { size: 34, color: r.pts > 0 ? '#9cffc4' : '#ff8a8a' });
      });
    }
  }

  // Result banner over a team's pads during the reveal.
  drawVerdicts(ctx) {
    const k = clamp((this.stateT - 1.4) / 0.3, 0, 1);
    if (!k) return;
    for (let t = 0; t < this.nTeams; t++) {
      const g = this.teamGeom(t), r = this.result[t], s = g.side;
      const x = (g.x0 + g.x1) / 2, y = ROW_Y[s] + PAD_H / 2;
      this.side(ctx, s, x, y, (c) => {
        c.globalAlpha = k;
        c.scale(0.7 + 0.3 * k, 0.7 + 0.3 * k);
        const w = Math.min(520, g.x1 - g.x0 - 40);
        panel(c, -w / 2, -62, w, 124, { rgb: r.ok ? '120,255,160' : '255,90,90', alpha: 0.9, rim: 1, r: 34 });
        if (r.ok) {
          label(c, r.tag, 0, -16, { size: 52, color: '#9cffc4', glow: '#3ceb8c' });
          label(c, `+${r.pts} point${r.pts === 1 ? '' : 's'}`, 0, 34, { size: 30, color: '#fff' });
        } else if (w < 400) {
          label(c, 'DRINK!', 0, -14, { size: 60, color: '#ffe7a3', glow: '#ff9f43' });
          label(c, r.pts < 0 ? `${r.pts} stolen` : r.tag, 0, 36, { size: 26, color: '#ffb3a8' });
        } else {
          label(c, 'DRINK!', 0, -14, { size: 60, color: '#ffe7a3', glow: '#ff9f43' });
          label(c, `${r.pts < 0 ? `${r.pts} stolen` : r.tag} · it was ${LETTERS[this.correct]}`, 0, 36, { size: 26, color: '#ffb3a8' });
        }
      });
    }
  }

  // The question, twice: one copy per long side, in the middle band.
  drawQuestion(ctx) {
    const { W, H } = this, t = this.time, bump = beatBump(this.app.music);
    const k = this.state === 'intro' ? clamp(this.stateT / 0.35, 0, 1) : 1;
    const cat = this.q.c, head = `${this.steal ? 'STEAL ROUND · ' : ''}${cat.toUpperCase()} · Q ${this.qNum}/${this.nQuestions}`;
    for (const s of [0, 1]) {
      const cy = s ? H / 2 - 93 : H / 2 + 93;
      this.side(ctx, s, W / 2, cy, (c) => {
        c.globalAlpha = k;
        c.scale(0.85 + 0.15 * k, 0.85 + 0.15 * k);
        const rim = this.steal ? '255,200,60' : VIOLET;
        panel(c, -BAND.w / 2, -86, BAND.w, 172, { rgb: rim, alpha: 0.86, rim: 0.7 + bump * 0.3, r: 30 });
        label(c, head, 0, -62, { size: 26, weight: 900, color: this.steal ? '#ffd75a' : '#c9b3ff', outline: 0 });
        const f = this.fit(c, 'q', this.q.q, BAND.w - 60, 118, 44, 26);
        c.translate(0, 18);
        drawLines(c, f.lines, f.lh, { font: f.font, color: '#fff', glow: 'rgba(0,0,0,0.8)', blur: 8 });
      });
    }
    // timer rings at both ends of the band
    if (this.state === 'ask' || this.state === 'intro') {
      const left = this.state === 'ask' ? Math.max(0, ASK_TIME - this.stateT) : ASK_TIME;
      for (const x of [190, W - 190]) drawTimerRing(ctx, x, H / 2, 86 + bump * 6, left / ASK_TIME, String(Math.ceil(left)), { rgb: '190,150,255', warn: left < 5.5, t });
    }
    if (this.state === 'intro' && this.steal) {
      const a = clamp(2.4 - this.stateT, 0, 1);
      for (const s of [0, 1]) this.side(ctx, s, s ? 190 : W - 190, H / 2, (c) => { c.globalAlpha = a; label(c, 'STEAL!', 0, 0, { size: 56, color: '#ffd75a', glow: '#ff9f43' }); });
    }
  }

  drawPick(ctx) {
    const { W, H } = this, team = TEAMS[this.picker];
    for (const s of [0, 1]) {
      this.side(ctx, s, W / 2, s ? H / 2 - 93 : H / 2 + 93, (c) => {
        panel(c, -BAND.w / 2, -86, BAND.w, 172, { rgb: team.rgb, alpha: 0.86, rim: 0.9, r: 30 });
        label(c, `${team.name} PICKS THE CATEGORY`, 0, -24, { size: 50, color: team.hex, glow: team.hex });
        label(c, `you're behind, so you choose · question ${this.qNum} of ${this.nQuestions}`, 0, 38, { size: 28, weight: 800, color: '#e8e0ff', outline: 0 });
      });
    }
    const left = Math.max(0, 12 - this.stateT);
    for (const x of [190, W - 190]) drawTimerRing(ctx, x, H / 2, 86, left / 12, String(Math.ceil(left)), { rgb: team.rgb, t: this.time });
  }

  // Scoreboard: one copy per side, over the pad rows.
  drawBoard(ctx, final = false) {
    const { W, H } = this, n = this.nTeams, t = this.time;
    const order = [...Array(n).keys()].sort((a, b) => this.score[b] - this.score[a]);
    const max = Math.max(1, ...this.score.slice(0, n));
    for (const s of [0, 1]) {
      const rowH = n > 2 ? (final ? 52 : 58) : 66, extra = final ? 50 : 0;
      this.side(ctx, s, W / 2, s ? (final ? 265 : 245) : H - (final ? 265 : 245), (c) => {
        const hh = 90 + extra + n * rowH;
        panel(c, -560, -hh / 2, 1120, hh, { rgb: final ? TEAMS[this.winners[0]].rgb : VIOLET, alpha: 0.88, rim: 0.9, r: 34 });
        if (final) {
          const w = this.winners, names = w.map((i) => TEAMS[i].name).join(' & ');
          const losers = [...Array(n).keys()].filter((i) => !w.includes(i)).map((i) => TEAMS[i].name).join(' & ');
          const pop = clamp(this.stateT * 3, 0, 1);
          c.save();
          c.translate(0, -hh / 2 + 44);
          c.scale(0.6 + 0.4 * pop, 0.6 + 0.4 * pop);
          label(c, w.length > 1 ? `${names}: A TIE!` : `${names} WINS!`, 0, 0, { size: 58, color: TEAMS[w[0]].hex, glow: TEAMS[w[0]].hex });
          c.restore();
          label(c, losers ? `${losers}: DRINK UP!` : 'everybody drinks!', 0, -hh / 2 + 98, { size: 30, color: '#ffe7a3', glow: '#ff9f43' });
        } else label(c, `SCOREBOARD · after ${this.qNum} of ${this.nQuestions}`, 0, -hh / 2 + 40, { size: 34, color: '#c9b3ff', outline: 0 });
        order.forEach((tm, i) => {
          const y = -hh / 2 + 100 + extra + i * rowH, team = TEAMS[tm];
          const bw = 640 * (this.score[tm] / max) * clamp(this.stateT * 2, 0, 1);
          label(c, `${i + 1}`, -510, y, { size: 36, color: i === 0 ? '#ffd75a' : '#cfd6ff', outline: 0 });
          label(c, team.name, -470, y, { size: 36, color: team.hex, align: 'left', outline: 0 });
          c.fillStyle = 'rgba(255,255,255,0.08)';
          roundRect(c, -280, y - 20, 640, 40, 20); c.fill();
          if (bw > 4) { c.fillStyle = `rgb(${team.rgb})`; roundRect(c, -280, y - 20, Math.max(40, bw), 40, 20); c.fill(); }
          label(c, String(this.score[tm]), 470, y, { size: 40, color: '#fff', align: 'right', outline: 0 });
        });
      });
    }
    void t;
  }

  drawTitle(ctx) {
    const { W, H } = this, t = this.time, b = this.btn, m = this.app.music, bump = beatBump(m);
    const bank = this.bank;
    for (const s of [0, 1]) {
      this.side(ctx, s, W / 2, s ? H / 2 - 135 : H / 2 + 135, (c) => {
        shade(c, 0, -10, 1300, 300, 0.75);
        c.save();
        c.translate(0, -85);
        c.scale(1 + bump * 0.06, 1 + bump * 0.06);
        label(c, 'PARTY TRIVIA', 0, 0, { size: 88, color: '#fff', glow: '#a879ff' });
        c.restore();
        const fresh = bank.fresh ? ` · +${bank.fresh} fresh online` : '';
        label(c, bank.loaded ? `${bank.qs.length.toLocaleString()} questions · ${bank.unasked().length.toLocaleString()} never asked${fresh}` : bank.status, 0, -20, { size: 30, weight: 800, color: '#e8e0ff' });
        label(c, 'first right answer scores most · wrong answers drink', 0, 22, { size: 28, weight: 800, color: '#ffe7a3' });
        label(c, ATTRIB, 0, 60, { size: 22, weight: 700, color: 'rgba(220,210,255,0.75)', outline: 0.1 });
      });
      const rot = s ? Math.PI : 0;
      drawBtn(ctx, b.two[s], ['2', 'TEAMS'], { rgb: this.nTeams === 2 ? '120,255,160' : '150,150,190', rot, t, size: 0.3, alpha: this.nTeams === 2 ? 1 : 0.6 });
      drawBtn(ctx, b.four[s], ['4', 'TEAMS'], { rgb: this.nTeams === 4 ? '120,255,160' : '150,150,190', rot, t, size: 0.3, alpha: this.nTeams === 4 ? 1 : 0.6 });
      drawBtn(ctx, b.minus[s], '−', { rgb: '150,210,255', rot, t, size: 0.9 });
      drawBtn(ctx, b.plus[s], '+', { rgb: '150,210,255', rot, t, size: 0.9 });
      const mx = (b.minus[s].x + b.plus[s].x) / 2;
      this.side(ctx, s, mx, b.minus[s].y, (c) => { label(c, String(this.nQuestions), 0, -12, { size: 48, color: '#fff' }); label(c, 'QUESTIONS', 0, 28, { size: 22, color: '#cfd6ff' }); });
      drawBtn(ctx, b.start[s], 'START', { rgb: VIOLET, rot, t, size: 0.3, alpha: bank.loaded ? 1 : 0.4 });
      // who stands where
      const lbl = this.nTeams === 2 ? (s ? 'GREEN: this side' : 'RED: this side') : (s ? 'BLUE left · GOLD right' : 'RED left · GREEN right');
      this.side(ctx, s, s ? W - 365 : 365, s ? H - 900 : 900, (c) => label(c, lbl, 0, 0, { size: 26, weight: 800, color: '#cfd6ff' }));
    }
  }

  // ------------------------------------------------------------------ render
  render(ctx) {
    const st = this.state, t = this.time;
    ctx.save();
    this.shake.apply(ctx);
    if (st === 'title') this.drawTitle(ctx);
    else if (st === 'board' || st === 'final') {
      this.drawBoard(ctx, st === 'final');
      if (st === 'final') this.drawFinal(ctx);
    } else {
      for (const p of this.pads) this.drawPad(ctx, p);
      this.drawTeamTabs(ctx);
      if (st === 'pick') this.drawPick(ctx);
      else this.drawQuestion(ctx);
      if (st === 'reveal') this.drawVerdicts(ctx);
    }
    if (st === 'board') for (const s of [0, 1]) drawBtn(ctx, this.btn.next[s], 'NEXT', { rgb: VIOLET, rot: s ? Math.PI : 0, t, size: 0.3 });
    if (st !== 'title' && st !== 'final') for (const s of [0, 1]) drawBtn(ctx, this.btn.quit[s], ['HOLD:', 'QUIT'], { rgb: '170,170,200', rot: s ? Math.PI : 0, t, size: 0.27, alpha: 0.6 });
    this.fx.render(ctx);
    this.confetti.render(ctx);
    ctx.restore();
  }

  drawFinal(ctx) {
    const t = this.time;
    for (const s of [0, 1]) if (this.btn.start[s].enabled) drawBtn(ctx, this.btn.start[s], ['PLAY', 'AGAIN'], { rgb: VIOLET, rot: s ? Math.PI : 0, t, size: 0.27 });
  }
}
