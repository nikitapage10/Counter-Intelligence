// PICTIONARY
// Two teams, one per long side: RED stands along the near (bottom) edge, BLUE along the far (top) edge.
// Turns alternate. The drawing team's edge gets the drawer's kit, facing them:
//   secret word card (tap to peek / tap to hide - cover it with a hand), PASS, colour chips (left end),
//   timer, UNDO, CLEAR and GO / GOT IT. The whole middle of the table is the chalkboard.
// Only real touches (field.touches) draw; hovering hands never do. Kinect jitter is smoothed:
// new blobs must persist a moment, input is low-pass filtered, points closer than MIN_STEP are dropped
// and strokes are rendered as quadratic curves through the midpoints.
// 60 s per turn; the drawer taps GOT IT when a teammate shouts the word. First to 5 points or 8 rounds.
// Each finished drawing goes into a gallery; the end screen shows them all with their words.

import { sfx } from '../sfx.js';
import { Sparkles, glowSprite, textBothSides, clamp } from '../fx.js';
import { font, TouchButton, drawButton, Confetti, roundRect, popText, dim } from './games-common.js';
import { wordsFor } from './pictionary-words.js';

const TEAMS = [
  { name: 'RED', rgb: '255,95,110', hex: '#ff5f6e' },
  { name: 'BLUE', rgb: '90,180,255', hex: '#5ab4ff' },
];
const CHALK = [
  { name: 'white', rgb: '246,244,236' },
  { name: 'yellow', rgb: '255,224,90' },
  { name: 'pink', rgb: '255,120,190' },
  { name: 'blue', rgb: '110,205,255' },
  { name: 'green', rgb: '120,240,140' },
];
const TURN_TIME = 60;
const WIN_SCORE = 5;
const MAX_ROUNDS = 8;     // a round = one turn for each team
const MAX_PASSES = 3;     // per turn
const MIN_STEP = 5;       // px between stored stroke points
const SMOOTH = 0.5;       // low-pass factor per frame for the pen position
const JOIN_R = 130;       // a touch this close to a live stroke's pen continues it
const BIRTH = 0.06;       // a new blob must persist this long before it starts a stroke
const LIFT = 0.16;        // a stroke ends after this long without a touch
const USED_KEY = 'counter-intelligence-pictionary-used';

export default class PictionaryScene {
  static id = 'pictionary';
  static touchFx = false; // touch FX layer (touchfx.js) off: precise UI / own touch feedback
  static title = 'Pictionary';
  static kind = 'game';
  static ownSounds = true;
  static backdrop = { image: 'bg-chalkboard.jpg', fx: 'still', dim: 0.85, snow: 0.04, vignette: 0.4, veil: 0.12, atmos: [0.03, 0.04, 0.05], edgeFrost: 0.2 };
  static rules = {
    goal: 'Draw the secret word so your own team guesses it before the 60 s run out.',
    lines: [
      'RED plays from the near side, BLUE from the far side; turns alternate',
      'Drawer: tap the card at your edge to peek at the word (cover it with your hand!), then tap GO',
      'Draw with a finger on the table. Pick colours on the left, UNDO a stroke or CLEAR it all',
      'Teammates shout guesses. Drawer taps GOT IT for a point; PASS skips a word (3 per turn)',
      'No letters or numbers in the drawing! First to 5 points, or the most after 8 rounds',
    ],
  };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    const { W, H } = this;
    this.fx = new Sparkles();
    this.confetti = new Confetti();
    this.time = 0;
    // Drawer kit in "local" coordinates: as seen by a player on the bottom edge. For the BLUE team the
    // whole kit is rotated 180 degrees about the table centre.
    this.kit = {
      pass: new TouchButton(115, H - 100, 58, { cooldown: 0.8 }),
      card: new TouchButton(395, H - 100, 95, { cooldown: 0.6, pad: 10 }),
      undo: new TouchButton(1545, H - 100, 58, { cooldown: 0.45 }),
      clear: new TouchButton(1690, H - 100, 58, { cooldown: 0.9 }),
      go: new TouchButton(1832, H - 100, 64, { cooldown: 0.9 }),
      chips: CHALK.map((c, i) => new TouchButton(72, H - 255 - i * 125, 55, { cooldown: 0.3, pad: 12 })),
    };
    this.cardRect = { x: 395 - 150, y: H - 185, w: 300, h: 170 };
    this.timerPos = { x: 1400, y: H - 100, r: 62 };
    this.drawRect = { x0: 150, y0: 150, x1: W - 30, y1: H - 200 };
    this.startBtns = [new TouchButton(W / 2 - 420, H / 2 + 150, 85), new TouchButton(W / 2 + 420, H / 2 - 150, 85)];
    this.againBtns = [new TouchButton(W - 140, H / 2 + 160, 80), new TouchButton(140, H / 2 - 160, 80)];
    this.nextBtns = [new TouchButton(W / 2 + 600, H / 2 + 175, 70), new TouchButton(W / 2 - 600, H / 2 - 175, 70)];
    this.layer = document.createElement('canvas');
    this.layer.width = W;
    this.layer.height = H;
    this.lctx = this.layer.getContext('2d');
    this.reset();
  }

  reset() {
    this.state = 'title'; // title | ready | draw | result | over
    this.stateT = 0;
    this.score = [0, 0];
    this.turn = 0;        // turn number; team = turn % 2
    this.gallery = [];    // { img, word, cat, team, got, secs }
    this.lastCat = null;
    this.words = wordsFor(this.app.config.theme); // theme read per game: NYE uses 'New Year' instead of 'Holiday'
    this.clearDrawing();
  }

  get team() { return this.turn % 2; }
  get round() { return Math.floor(this.turn / 2) + 1; }

  // ------------------------------------------------------------------------------ words
  loadUsed() {
    try {
      const o = JSON.parse(localStorage.getItem(USED_KEY) || 'null');
      if (o && Date.now() - o.t < 16 * 3600e3) return new Set(o.used);
    } catch (e) { /* ignore */ }
    return new Set();
  }

  pickWord() {
    const used = this.loadUsed();
    const words = this.words || wordsFor(this.app.config.theme);
    let pool = words.filter((w) => !used.has(w.word));
    if (pool.length < 10) { used.clear(); pool = words.slice(); }
    const cats = [...new Set(pool.map((w) => w.cat))].filter((c) => c !== this.lastCat);
    const cat = cats.length ? cats[(Math.random() * cats.length) | 0] : pool[0].cat;
    const diff = Math.random() < 0.6 ? 'easy' : 'medium';
    let opts = pool.filter((w) => w.cat === cat && w.diff === diff);
    if (!opts.length) opts = pool.filter((w) => w.cat === cat);
    const w = opts[(Math.random() * opts.length) | 0];
    used.add(w.word);
    try { localStorage.setItem(USED_KEY, JSON.stringify({ t: Date.now(), used: [...used] })); } catch (e) { /* ignore */ }
    this.lastCat = w.cat;
    return w;
  }

  // ------------------------------------------------------------------------------ coordinates
  // Field in the drawing team's local frame (team 1 is rotated 180 degrees).
  localField(field) {
    if (this.team === 0) return field;
    const flip = (b) => ({ x: 1 - b.x, y: 1 - b.y });
    return { touches: field.touches.map(flip), hovers: field.hovers.map(flip) };
  }
  toScreen(p) { return this.team === 0 ? p : { x: this.W - p.x, y: this.H - p.y }; }

  // ------------------------------------------------------------------------------ flow
  go(state) {
    this.state = state;
    this.stateT = 0;
    this.lastSec = -1;
  }

  startGame() {
    this.reset();
    this.app.stats && this.app.stats.event('game-start', { game: 'pictionary' });
    sfx.play('chime');
    this.newTurn();
  }

  newTurn() {
    this.clearDrawing();
    this.word = this.pickWord();
    this.peek = false;
    this.peekT = 0;
    this.passes = 0;
    this.left = TURN_TIME;
    this.chip = 0;
    this.got = false;
    this.go('ready');
    const k = this.kit;
    for (const b of [k.pass, k.card, k.undo, k.clear, k.go, ...k.chips]) b.since = 0;
    const c = this.toScreen({ x: this.W / 2, y: this.H - 140 });
    this.fx.ring(c.x, c.y, { radius: 700, color: TEAMS[this.team].rgb, life: 1, width: 16 });
    sfx.play('whoosh', { x: c.x / this.W });
  }

  passWord() {
    if (this.passes >= MAX_PASSES) { sfx.play('buzz', { vol: 0.4 }); return; }
    this.passes++;
    this.word = this.pickWord();
    this.peek = true;
    this.peekT = 0;
    if (this.state === 'draw') this.clearDrawing();
    sfx.play('card');
  }

  endTurn(got) {
    this.endStrokes();
    this.got = got;
    const t = this.team, secs = Math.round(TURN_TIME - this.left);
    this.gallery.push({ img: this.snapshot(), word: this.word.word, cat: this.word.cat, team: t, got, secs });
    if (got) {
      this.score[t]++;
      const c = this.toScreen({ x: this.W / 2, y: this.H * 0.62 });
      this.confetti.burst(c.x, c.y, 180, 1200, [TEAMS[t].rgb, '255,255,255', '255,224,90']);
      this.fx.ring(this.W / 2, this.H / 2, { radius: 900, color: TEAMS[t].rgb, life: 1.2, width: 22 });
      this.app.backdrop?.splash(0.5, 0.5, 1.5, 3);
      sfx.play('win');
      sfx.play('cheer', { vol: 0.7 });
      this.app.stats && this.app.stats.event('score', { game: 'pictionary', who: TEAMS[t].name, n: 1 });

    } else {
      sfx.play('buzz');
    }
    this.go('result');
  }

  afterResult() {
    const [a, b] = this.score;
    const done = a >= WIN_SCORE || b >= WIN_SCORE || (this.turn + 1 >= MAX_ROUNDS * 2);
    if (done) {
      this.winner = a === b ? -1 : a > b ? 0 : 1;
      this.go('over');
      sfx.play('win');
      sfx.play('cheer');
      this.confetti.burst(this.W / 2, this.H / 2, 260, 1500);
      const fast = this.gallery.filter((g) => g.got).sort((x, y) => x.secs - y.secs)[0];
      if (fast && fast.secs <= 20) this.app.stats && this.app.stats.event('highlight', { game: 'pictionary', text: `${TEAMS[fast.team].name} guessed "${fast.word}" from a drawing in ${Math.max(1, fast.secs)} seconds` });
      this.app.stats && this.app.stats.event('game-end', {
        game: 'pictionary', winner: this.winner < 0 ? 'tie' : TEAMS[this.winner].name, detail: `${a}-${b} after ${this.gallery.length} drawings`,
      });
      return;
    }
    this.turn++;
    this.newTurn();
  }

  // ------------------------------------------------------------------------------ drawing
  clearDrawing() {
    this.strokes = [];
    this.live = [];       // strokes being drawn: { s (stroke), rx, ry (raw last), sx, sy (smoothed), idle }
    this.cands = [];      // new blobs waiting to persist
    if (this.lctx) this.lctx.clearRect(0, 0, this.W, this.H);
  }

  endStrokes() {
    for (const l of this.live) this.finishStroke(l);
    this.live = [];
    this.cands = [];
  }

  // The smoothed pen lags the finger: end the stroke on the last raw point so shapes close.
  finishStroke(l) {
    const last = l.s.pts[l.s.pts.length - 1];
    if (Math.hypot(l.rx - last.x, l.ry - last.y) > 2 && this.inDrawRectPad(this.localOf(l.rx, l.ry))) l.s.pts.push({ x: l.rx, y: l.ry });
    this.commit(l.s);
  }

  commit(s) {
    paintStroke(this.lctx, s);
  }

  repaint() {
    this.lctx.clearRect(0, 0, this.W, this.H);
    for (const s of this.strokes) paintStroke(this.lctx, s);
  }

  inDrawRect(lx, ly) {
    const r = this.drawRect;
    return lx > r.x0 && lx < r.x1 && ly > r.y0 && ly < r.y1;
  }

  updateDrawing(dt, field) {
    const { W, H } = this;
    const pts = field.touches.map((t) => ({ x: t.x * W, y: t.y * H }));
    const used = new Set();
    // 1. continue live strokes with the nearest touch
    for (let i = this.live.length - 1; i >= 0; i--) {
      const l = this.live[i];
      let best = -1, bd = JOIN_R;
      pts.forEach((p, k) => {
        if (used.has(k)) return;
        const d = Math.hypot(p.x - l.rx, p.y - l.ry);
        if (d < bd) { bd = d; best = k; }
      });
      if (best >= 0) {
        used.add(best);
        const p = pts[best];
        l.rx = p.x; l.ry = p.y; l.idle = 0;
        const a = 1 - Math.pow(1 - SMOOTH, dt * 30);
        l.sx += (p.x - l.sx) * a;
        l.sy += (p.y - l.sy) * a;
        const last = l.s.pts[l.s.pts.length - 1];
        const lp = this.localOf(l.sx, l.sy);
        if (Math.hypot(l.sx - last.x, l.sy - last.y) >= MIN_STEP && this.inDrawRectPad(lp)) l.s.pts.push({ x: l.sx, y: l.sy });
      } else {
        l.idle += dt;
        if (l.idle > LIFT) { this.live.splice(i, 1); this.finishStroke(l); }
      }
    }
    // 2. new blobs become candidates, candidates that persist start strokes
    for (let i = this.cands.length - 1; i >= 0; i--) {
      const c = this.cands[i];
      let best = -1, bd = 90;
      pts.forEach((p, k) => {
        if (used.has(k)) return;
        const d = Math.hypot(p.x - c.x, p.y - c.y);
        if (d < bd) { bd = d; best = k; }
      });
      if (best < 0) { this.cands.splice(i, 1); continue; }
      used.add(best);
      c.x = pts[best].x; c.y = pts[best].y; c.age += dt;
      if (c.age >= BIRTH) {
        this.cands.splice(i, 1);
        const s = { rgb: CHALK[this.chip].rgb, pts: [{ x: c.x, y: c.y }] };
        this.strokes.push(s);
        this.live.push({ s, rx: c.x, ry: c.y, sx: c.x, sy: c.y, idle: 0 });
        if (Math.random() < 0.5) sfx.play('tick', { x: c.x / W, vol: 0.25, pitch: 1.6 });
      }
    }
    pts.forEach((p, k) => {
      if (used.has(k)) return;
      const lp = this.localOf(p.x, p.y);
      if (this.inDrawRect(lp.x, lp.y)) this.cands.push({ x: p.x, y: p.y, age: 0 });
    });
  }

  localOf(x, y) { return this.team === 0 ? { x, y } : { x: this.W - x, y: this.H - y }; }
  inDrawRectPad(lp) {
    const r = this.drawRect;
    return lp.x > r.x0 - 30 && lp.x < r.x1 + 20 && lp.y > r.y0 - 30 && lp.y < r.y1 + 30;
  }

  undo() {
    if (this.live.length) {
      const l = this.live.pop();
      this.strokes.splice(this.strokes.indexOf(l.s), 1);
    } else if (this.strokes.length) this.strokes.pop();
    else return;
    this.repaint();
    sfx.play('whoosh', { vol: 0.4, pitch: 1.6 });
  }

  // Drawing thumbnail, upright for the team that drew it.
  snapshot() {
    const { W, H } = this, tw = 480, th = Math.round(tw * H / W);
    const c = document.createElement('canvas');
    c.width = tw; c.height = th;
    const g = c.getContext('2d');
    g.fillStyle = '#1c2422';
    g.fillRect(0, 0, tw, th);
    g.save();
    // frame the drawing itself (screen coords), padded, at least a third of the table wide
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const st of this.strokes) for (const p of st.pts) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
    if (!isFinite(x0)) { x0 = W / 2; x1 = W / 2; y0 = H / 2; y1 = H / 2; }
    const bw = Math.max(W / 3, x1 - x0 + 80), bh = Math.max(H / 3, y1 - y0 + 80);
    const s = Math.min(tw / bw, th / bh), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    g.translate(tw / 2, th / 2);
    if (this.team === 1) g.rotate(Math.PI);
    g.scale(s, s);
    g.translate(-cx, -cy);
    g.drawImage(this.layer, 0, 0);
    for (const l of this.live) paintStroke(g, l.s);
    g.restore();
    return c;
  }

  // ------------------------------------------------------------------------------ update
  update(dt, field) {
    const { W, H } = this;
    this.time += dt;
    this.stateT += dt;
    this.fx.update(dt);
    this.confetti.update(dt);

    if (this.state === 'title' || this.state === 'over') {
      const ok = this.state === 'title' || this.stateT > 3;
      for (const b of this.state === 'title' ? this.startBtns : this.againBtns) {
        b.enabled = ok;
        if (b.update(dt, field, W, H)) { sfx.play('click'); this.startGame(); return; }
      }
      return;
    }
    if (this.state === 'result') {
      for (const b of this.nextBtns) {
        b.enabled = this.stateT > 1.5;
        if (b.update(dt, field, W, H)) { sfx.play('click'); this.afterResult(); return; }
      }
      if (this.stateT > 9) this.afterResult();
      return;
    }

    const lf = this.localField(field), k = this.kit;
    if (k.card.update(dt, lf, W, H)) { this.peek = !this.peek; this.peekT = 0; sfx.play('card', { vol: 0.6 }); }
    if (this.peek) { this.peekT += dt; if (this.peekT > 6) this.peek = false; }
    if (k.pass.update(dt, lf, W, H)) this.passWord();
    k.chips.forEach((b, i) => { if (b.update(dt, lf, W, H) && this.chip !== i) { this.chip = i; sfx.play('pop', { pitch: 1 + i * 0.1, vol: 0.6 }); } });

    if (this.state === 'ready') {
      if (k.go.update(dt, lf, W, H)) {
        this.peek = false;
        this.go('draw');
        sfx.play('horn', { vol: 0.5 });
        k.go.since = 0;
      }
    } else if (this.state === 'draw') {
      this.left -= dt;
      const sec = Math.ceil(this.left);
      if (sec !== this.lastSec && sec <= 10 && sec > 0) sfx.play('tick', { pitch: sec <= 5 ? 1.4 : 1, vol: 0.7 });
      this.lastSec = sec;
      if (k.undo.update(dt, lf, W, H)) this.undo();
      if (k.clear.update(dt, lf, W, H) && (this.strokes.length)) { this.clearDrawing(); sfx.play('whoosh', { vol: 0.6 }); }
      if (k.go.update(dt, lf, W, H) && this.stateT > 0.6) { this.endTurn(true); return; }
      this.updateDrawing(dt, field);
      if (this.left <= 0) { this.left = 0; this.endTurn(false); }
    }
  }

  // ------------------------------------------------------------------------------ render
  render(ctx) {
    const { W, H } = this, t = this.time;
    if (this.state === 'title') { this.drawTitle(ctx); this.confetti.render(ctx); return; }
    if (this.state === 'over') { this.drawOver(ctx); return; }

    // the drawing
    ctx.drawImage(this.layer, 0, 0);
    for (const l of this.live) paintStroke(ctx, l.s);
    // pen glows under the fingers
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const l of this.live) {
      ctx.globalAlpha = 0.7;
      ctx.drawImage(glowSprite(l.s.rgb, 64), l.sx - 40, l.sy - 40, 80, 80);
    }
    ctx.restore();

    if (this.state === 'result') { this.drawResult(ctx); this.fx.render(ctx); this.confetti.render(ctx); return; }

    // drawer kit in the drawing team's frame
    ctx.save();
    if (this.team === 1) { ctx.translate(W, H); ctx.rotate(Math.PI); }
    this.drawKit(ctx);
    this.drawWatchers(ctx);
    if (this.state === 'ready') this.drawReadyPrompt(ctx);
    ctx.restore();
    this.fx.render(ctx);
    this.confetti.render(ctx);
    if (this.state === 'draw' && this.stateT < 1) popText(ctx, 'DRAW!', W / 2, H / 2, 80, this.stateT, 110, { glow: TEAMS[this.team].hex });
    void t;
  }

  // Everything the drawer uses, along the (local) bottom edge.
  drawKit(ctx) {
    const { H } = this, t = this.time, k = this.kit, team = TEAMS[this.team];
    // edge strip
    ctx.save();
    const g = ctx.createLinearGradient(0, H - 200, 0, H);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = g;
    ctx.fillRect(0, H - 200, this.W, 200);
    ctx.strokeStyle = `rgba(${team.rgb},0.35)`;
    ctx.setLineDash([12, 12]);
    ctx.lineWidth = 3;
    const r = this.drawRect;
    roundRect(ctx, r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0, 30);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // colour chips
    k.chips.forEach((b, i) => {
      const c = CHALK[i], sel = i === this.chip;
      ctx.save();
      if (sel) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.8;
        ctx.drawImage(glowSprite(c.rgb, 64), b.x - 110, b.y - 110, 220, 220);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
      }
      ctx.fillStyle = `rgb(${c.rgb})`;
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r * (sel ? 0.9 : 0.7) * (1 + b.flash * 0.1), 0, 6.283); ctx.fill();
      ctx.lineWidth = sel ? 7 : 3;
      ctx.strokeStyle = sel ? '#fff' : 'rgba(255,255,255,0.4)';
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, 6.283); ctx.stroke();
      ctx.restore();
    });
    label(ctx, 'COLOUR', 72, H - 255 - CHALK.length * 125 + 50, 20, 'rgba(255,255,255,0.7)');

    // PASS + card
    const passLeft = MAX_PASSES - this.passes;
    drawButton(ctx, k.pass, '', { rgb: '200,200,220', t, alpha: passLeft ? 1 : 0.35 });
    label(ctx, 'PASS', k.pass.x, k.pass.y - 8, 28, '#fff');
    label(ctx, `${passLeft} left`, k.pass.x, k.pass.y + 20, 18, 'rgba(255,255,255,0.8)');
    this.drawCard(ctx);

    // timer
    const tp = this.timerPos, frac = this.state === 'draw' ? this.left / TURN_TIME : 1;
    const warn = this.state === 'draw' && this.left < 10;
    drawRing(ctx, tp.x, tp.y, tp.r, frac, warn ? `255,${Math.round(90 + 60 * Math.sin(t * 12))},90` : team.rgb);
    label(ctx, String(Math.ceil(this.state === 'draw' ? this.left : TURN_TIME)), tp.x, tp.y + 2, 46, '#fff');

    // undo / clear / go-got it
    const drawing = this.state === 'draw';
    drawButton(ctx, k.undo, '', { rgb: '150,210,255', t, alpha: drawing && this.strokes.length ? 1 : 0.35 });
    label(ctx, '↶', k.undo.x, k.undo.y - 10, 40, '#fff');
    label(ctx, 'UNDO', k.undo.x, k.undo.y + 24, 18, '#fff');
    drawButton(ctx, k.clear, '', { rgb: '255,150,120', t, alpha: drawing && this.strokes.length ? 1 : 0.35 });
    label(ctx, '✕', k.clear.x, k.clear.y - 10, 36, '#fff');
    label(ctx, 'CLEAR', k.clear.x, k.clear.y + 24, 18, '#fff');
    if (this.state === 'ready') {
      drawButton(ctx, k.go, '', { rgb: '255,215,90', t });
      label(ctx, 'GO!', k.go.x, k.go.y + 2, 36, '#fff', '#ffcf5a');
    } else {
      drawButton(ctx, k.go, '', { rgb: '60,235,140', t });
      label(ctx, 'GOT', k.go.x, k.go.y - 14, 26, '#fff', '#3ceb8c');
      label(ctx, 'IT!', k.go.x, k.go.y + 16, 26, '#fff', '#3ceb8c');
    }
  }

  drawCard(ctx) {
    const c = this.cardRect, t = this.time, team = TEAMS[this.team], k = this.kit.card;
    const s = 1 + k.flash * 0.04;
    ctx.save();
    ctx.translate(c.x + c.w / 2, c.y + c.h / 2);
    ctx.scale(s, s);
    ctx.translate(-c.w / 2, -c.h / 2);
    ctx.shadowColor = `rgba(${team.rgb},0.8)`;
    ctx.shadowBlur = 24;
    roundRect(ctx, 0, 0, c.w, c.h, 18);
    if (this.peek) {
      ctx.fillStyle = '#f7f1e3';
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = team.hex;
      ctx.fillRect(0, 0, c.w, 6);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#6a5d48';
      ctx.font = font(18, 800);
      ctx.fillText(`${this.word.cat.toUpperCase()} · ${this.word.diff}`, c.w / 2, 26);
      let px = 54;
      ctx.font = font(px);
      while (ctx.measureText(this.word.word).width > c.w - 26 && px > 22) { px -= 2; ctx.font = font(px); }
      ctx.fillStyle = '#1b1a20';
      ctx.fillText(this.word.word, c.w / 2, c.h / 2 + 4);
      ctx.fillStyle = '#8a7d66';
      ctx.font = font(16, 700);
      ctx.fillText('tap to hide', c.w / 2, c.h - 20);
    } else {
      const g = ctx.createLinearGradient(0, 0, c.w, c.h);
      g.addColorStop(0, `rgba(${team.rgb},0.95)`);
      g.addColorStop(1, 'rgba(40,20,60,0.95)');
      ctx.fillStyle = g;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
      roundRect(ctx, 8, 8, c.w - 16, c.h - 16, 12);
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#fff';
      ctx.font = font(32 + Math.sin(t * 4) * 1.5);
      ctx.fillText('TAP TO PEEK', c.w / 2, c.h / 2 - 22);
      ctx.font = font(18, 700);
      ctx.fillText('drawer only · cover it', c.w / 2, c.h / 2 + 18);
      ctx.fillText('with your hand ✋', c.w / 2, c.h / 2 + 42);
    }
    ctx.restore();
  }

  // The other team's view: who's drawing, the clock and the score, facing the (local) top edge.
  drawWatchers(ctx) {
    const { W } = this, team = TEAMS[this.team];
    ctx.save();
    ctx.translate(W - 1560, 78); // mirrored: local top edge, right of the centre pills from their side
    ctx.rotate(Math.PI);
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    roundRect(ctx, -260, -58, 520, 116, 26);
    ctx.fill();
    ctx.strokeStyle = `rgba(${team.rgb},0.7)`;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const secs = Math.ceil(this.state === 'draw' ? this.left : TURN_TIME);
    ctx.font = font(30);
    ctx.fillStyle = team.hex;
    ctx.fillText(this.state === 'draw' ? `${team.name} IS DRAWING · ${secs}s` : `${team.name} IS UP NEXT`, 0, -20);
    ctx.font = font(26, 800);
    ctx.fillStyle = '#fff';
    ctx.fillText(`RED ${this.score[0]}  ·  BLUE ${this.score[1]}   ·   round ${this.round}/${MAX_ROUNDS}`, 0, 22);
    ctx.restore();
  }

  drawReadyPrompt(ctx) {
    const { W, H } = this, team = TEAMS[this.team];
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    roundRect(ctx, W / 2 - 520, H / 2 - 40, 1040, 250, 40);
    ctx.fill();
    ctx.restore();
    label(ctx, `${team.name} TEAM: PICK A DRAWER`, W / 2, H / 2 + 20, 52, '#fff', team.hex);
    label(ctx, 'Drawer: peek at the card at your edge ↙, then tap GO!', W / 2, H / 2 + 90, 32, '#ffe7a3');
    label(ctx, `Round ${this.round} of ${MAX_ROUNDS}  ·  RED ${this.score[0]} – ${this.score[1]} BLUE  ·  first to ${WIN_SCORE}`, W / 2, H / 2 + 150, 28, 'rgba(255,255,255,0.85)');
  }

  drawTitle(ctx) {
    const { W, H } = this, t = this.time;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    roundRect(ctx, W / 2 - 760, H / 2 - 290, 1520, 580, 50);
    ctx.fill();
    ctx.restore();
    textBothSides(ctx, 'PICTIONARY', W / 2, H / 2, 205, { font: font(84), color: '#fff', glow: '#9fe6ff' });
    textBothSides(ctx, `Draw it, your team guesses it · first to ${WIN_SCORE}`, W / 2, H / 2, 128, { font: font(32, 800), color: '#ffe7a3' });
    // team banners facing each side
    label(ctx, 'RED draws from this side', W / 2 + 120, H / 2 + 60, 30, TEAMS[0].hex);
    ctx.save();
    ctx.translate(W, H);
    ctx.rotate(Math.PI);
    label(ctx, 'BLUE draws from this side', W / 2 + 120, H / 2 + 60, 30, TEAMS[1].hex);
    ctx.restore();
    this.startBtns.forEach((b) => drawButton(ctx, b, 'START', { rgb: '255,215,90', t, size: 0.34 }));
  }

  drawResult(ctx) {
    const { W, H } = this, t = this.team, team = TEAMS[t], k = this.stateT;
    dim(ctx, W, H, Math.min(0.72, k * 1.5));
    const word = this.gallery[this.gallery.length - 1].word;
    const head = this.got ? `${team.name} GOT IT! +1` : `TIME'S UP!`;
    textBothSides(ctx, head, W / 2, H / 2, 300, { font: font(56), color: '#fff', glow: this.got ? team.hex : '#ff6040' });
    textBothSides(ctx, `The word was: ${word}`, W / 2, H / 2, 232, { font: font(42), color: '#ffe7a3', glow: '#ff9f43' });
    textBothSides(ctx, `RED ${this.score[0]}  ·  BLUE ${this.score[1]}`, W / 2, H / 2, 172, { font: font(32, 800), color: '#fff' });
    this.drawStrip(ctx, H / 2, k);
    this.nextBtns.forEach((b) => drawButton(ctx, b, 'NEXT', { rgb: '255,215,90', t: this.time, size: 0.34, alpha: clamp((k - 1.5) * 2, 0, 1) }));
  }

  // Gallery strip of this game's drawings across the middle; the newest flies in from full size.
  drawStrip(ctx, y, k) {
    const { W, H } = this, n = this.gallery.length;
    const tw = 200, th = Math.round(tw * H / W), gap = 18, max = 7;
    const items = this.gallery.slice(-max), total = items.length * (tw + gap) - gap;
    let x = W / 2 - total / 2;
    items.forEach((g, i) => {
      const newest = i === items.length - 1;
      let cx = x + tw / 2, cy = y, w = tw;
      if (newest) {
        const e = clamp(k / 0.9, 0, 1), ease = 1 - Math.pow(1 - e, 3);
        cx = W / 2 + (cx - W / 2) * ease;
        cy = H / 2 + (y - H / 2) * ease;
        w = W * 0.5 + (tw - W * 0.5) * ease;
      }
      const h = w * H / W;
      ctx.save();
      ctx.translate(cx, cy);
      if (g.team === 1) ctx.rotate(Math.PI);
      ctx.shadowColor = `rgba(${TEAMS[g.team].rgb},0.9)`;
      ctx.shadowBlur = newest ? 30 : 12;
      ctx.drawImage(g.img, -w / 2, -h / 2, w, h);
      ctx.shadowBlur = 0;
      ctx.lineWidth = 4;
      ctx.strokeStyle = TEAMS[g.team].hex;
      ctx.strokeRect(-w / 2, -h / 2, w, h);
      ctx.restore();
      x += tw + gap;
    });
    void n;
  }

  drawOver(ctx) {
    const { W, H } = this, t = this.time;
    const head = this.winner < 0 ? `IT'S A TIE  ${this.score[0]}–${this.score[1]}` : `${TEAMS[this.winner].name} WINS  ${Math.max(...this.score)}–${Math.min(...this.score)}`;
    const glow = this.winner < 0 ? '#ffcf5a' : TEAMS[this.winner].hex;
    // one gallery per side, upright for its viewers
    for (const side of [0, 1]) {
      ctx.save();
      if (side === 1) { ctx.translate(W, H); ctx.rotate(Math.PI); }
      this.drawGalleryHalf(ctx, head, glow);
      ctx.restore();
    }
    this.confetti.render(ctx);
    for (const b of this.againBtns) drawButton(ctx, b, 'AGAIN', { rgb: '255,215,90', t, size: 0.34, alpha: clamp(this.stateT - 3, 0, 1) });
  }

  // Bottom half of the table, as seen from the bottom edge: title + the drawings with their words.
  drawGalleryHalf(ctx, head, glow) {
    const { W, H } = this, items = this.gallery, n = items.length;
    label(ctx, head, W / 2, H / 2 + 44, 50, '#fff', glow);
    const cols = Math.min(8, Math.max(1, Math.ceil(n / 2))), rows = n > cols ? 2 : 1;
    const tw = Math.min(190, (W - 520) / cols - 16), th = tw * H / W, cap = 30;
    const total = cols * (tw + 16) - 16;
    items.forEach((g, i) => {
      const c = i % cols, r = Math.floor(i / cols);
      const x = W / 2 - total / 2 + c * (tw + 16), y = H / 2 + 92 + r * (th + cap + 10);
      ctx.save();
      ctx.translate(x + tw / 2, y + th / 2);
      ctx.drawImage(g.img, -tw / 2, -th / 2, tw, th);
      ctx.lineWidth = 3;
      ctx.strokeStyle = TEAMS[g.team].hex;
      ctx.strokeRect(-tw / 2, -th / 2, tw, th);
      ctx.restore();
      let px = 20;
      ctx.font = font(px, 800);
      while (ctx.measureText(g.word).width > tw && px > 12) { px--; ctx.font = font(px, 800); }
      label(ctx, (g.got ? '✓ ' : '✗ ') + g.word, x + tw / 2, y + th + 15, px, g.got ? '#c8ffd8' : '#ffb0a8');
    });
    void rows;
  }

  onEvent() {}
}

// ---------------------------------------------------------------------------------- helpers
function label(ctx, text, x, y, px, color, glow = null) {
  ctx.save();
  ctx.font = font(px);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (glow) { ctx.shadowColor = glow; ctx.shadowBlur = 20; }
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  ctx.restore();
}

function drawRing(ctx, x, y, r, frac, rgb) {
  ctx.save();
  ctx.fillStyle = 'rgba(0,8,20,0.75)';
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  ctx.lineWidth = 12;
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.stroke();
  ctx.strokeStyle = `rgb(${rgb})`;
  ctx.shadowColor = `rgb(${rgb})`;
  ctx.shadowBlur = 20;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp(frac, 0, 1));
  ctx.stroke();
  ctx.restore();
}

// A glowing chalk stroke: a smooth quadratic curve through the midpoints of the points,
// drawn as a soft wide halo, the colour and a bright core.
function tracePath(ctx, pts) {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  if (pts.length === 1) { ctx.lineTo(pts[0].x + 0.1, pts[0].y); return; }
  if (pts.length === 2) { ctx.lineTo(pts[1].x, pts[1].y); return; }
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i].x + pts[i + 1].x) / 2, my = (pts[i].y + pts[i + 1].y) / 2;
    ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
  }
  const l = pts[pts.length - 1];
  ctx.lineTo(l.x, l.y);
}

function paintStroke(ctx, s) {
  if (!s.pts.length) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  tracePath(ctx, s.pts);
  ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = `rgba(${s.rgb},0.16)`;
  ctx.lineWidth = 30;
  ctx.stroke();
  ctx.strokeStyle = `rgba(${s.rgb},0.3)`;
  ctx.lineWidth = 18;
  ctx.stroke();
  ctx.globalCompositeOperation = 'source-over';
  ctx.strokeStyle = `rgb(${s.rgb})`;
  ctx.lineWidth = 9;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.restore();
}

