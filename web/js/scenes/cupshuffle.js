// CUP SHUFFLE
// A shell game with three REAL cups. RED plays from the near (bottom) side, GREEN from the far side.
//   Setup: put 3 cups on the glowing spots across the middle.
//   Hide: a glowing gold ornament appears in front of one cup and slides under it.
//   Shuffle, two modes:
//     TABLE SHUFFLES - the real cups stay put; the table projects the cup spots (numbered rings)
//                      swapping places along light arcs. The ornament travels with its ring.
//                      5 rounds, getting faster (3 speed levels).
//     YOU SHUFFLE    - a "Shuffle Master" slides the real cups around by hand while the cup tracker
//                      follows which one hides the ornament. If tracking loses that cup we say so.
//   Guess: each side taps its guess pad in front of a cup (RED's pads face the near side, GREEN's the far).
//          Hovering a hand over a pad previews the pick: that cup's ring wobbles and an arrow points
//          from the pad to it; touching the pad locks the guess in.
//   Reveal: lift the cups. The ornament bursts out of the right one; wrong cups hide a lump of coal.
// Cups that get moved after the shuffle are followed by their tracker id, so the pads and the ornament
// move with them. Best of 5 rounds; a point per correct guess.
// New Year's Eve mode (config.theme !== 'christmas', read in reset()): the prize is a glowing gold disco
// ball and wrong cups hide a fizzled "DUD!" party popper instead of the ornament and coal.

import { sfx } from '../sfx.js';
import { Sparkles, glowSprite, textBothSides, clamp, lerp } from '../fx.js';
import { font, TouchButton, drawButton, Confetti, roundRect, dim, aimLine } from './games-common.js';

const TEAMS = [
  { name: 'RED', rgb: '255,70,95', hex: '#ff465f' },
  { name: 'GREEN', rgb: '60,235,140', hex: '#3ceb8c' },
];
const RING_COLORS = ['255,205,90', '110,200,255', '255,120,200'];
const SPOT_R = 72;
const SPOT_GAP = 330;
const PAD_OFF = 215;     // guess pads sit this far from the cup toward each side
const ROUNDS = 5;
const LEVELS = [
  { swaps: 5, dur: 0.8, name: 'GENTLE' },
  { swaps: 8, dur: 0.55, name: 'QUICK' },
  { swaps: 12, dur: 0.36, name: 'BLUR' },
];
const GUESS_TIME = 25;
const CUP_NEAR = 110;    // px: a cup this close to a spot counts as on it

export default class CupShuffleScene {
  static id = 'cupshuffle';
  static touchFx = 'touch'; // touch FX layer: trails + ripples, no cup glow (cups / table are game pieces)
  static title = 'Cup Shuffle';
  static kind = 'game';
  static ownSounds = true;
  static backdrop = { image: 'bg-felt.jpg', fx: 'still', dim: 0.78, snow: 0.12, vignette: 0.4, veil: 0.3, atmos: [0.2, 0.13, 0.07], edgeFrost: 0.35 };
  static rules = {
    goal: 'Follow the gold prize as the cups shuffle, then guess which cup hides it.',
    lines: [
      'Put 3 real cups on the glowing spots, pick a mode and tap START',
      'TABLE SHUFFLES: the cup spots swap around in light, faster every round. Follow the prize!',
      'YOU SHUFFLE: a Shuffle Master slides the cups by hand; the table keeps track of the prize',
      'RED taps a pad on the near side, GREEN on the far side, in front of the cup they pick',
      'Lift the cups to reveal: gold prize = a point, a dud = wrong guessers drink!',
      'Best of 5 rounds',
    ],
  };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    const { W, H } = this;
    this.spots = [0, 1, 2].map((k) => ({ x: W / 2 + (k - 1) * SPOT_GAP, y: H / 2 }));
    this.modeBtns = [new TouchButton(W / 2 - 720, H / 2, 95, { cooldown: 0.5 }), new TouchButton(W / 2 + 720, H / 2, 95, { cooldown: 0.5 })];
    this.startBtns = [new TouchButton(W / 2 + 480, H / 2 + 255, 78), new TouchButton(W / 2 - 480, H / 2 - 255, 78)];
    this.sideBtns = [new TouchButton(W / 2 - 720, H / 2, 85), new TouchButton(W / 2 + 720, H / 2, 85)]; // DONE / NEXT / RETRY
    this.pads = [0, 1].map(() => [0, 1, 2].map(() => new TouchButton(0, 0, 58, { cooldown: 0.5, pad: 15 })));
    this.fx = new Sparkles();
    this.confetti = new Confetti();
    this.time = 0;
    this.mode = app.config.cupShuffleMode === 'master' ? 'master' : 'table';
    this.reset();
  }

  reset() {
    this.nye = (this.app.config.theme || 'newyear') !== 'christmas';
    this.prize = this.nye ? 'disco ball' : 'ornament';
    this.state = 'setup'; // setup | hide | shuffle | guess | lift | reveal | lost | over
    this.stateT = 0;
    this.round = 0;
    this.score = [0, 0];
    this.history = [];
    this.rings = this.spots.map((s, k) => ({ x: s.x, y: s.y, k, trail: [] }));
    this.targets = [];
    this.orn = null;
  }

  get level() { return this.mode === 'master' ? null : LEVELS[Math.min(2, Math.floor(this.round / 2))]; }

  // ------------------------------------------------------------------------------ cups
  // Tracked cups in px (skipping ones the tracker is currently not seeing).
  cupsPx() { return this.app.cups.cups.filter((c) => !(c.missing > 0)).map((c) => ({ id: c.id, x: c.x * this.W, y: c.y * this.H })); }
  cupOnSpot(s) {
    let best = null, bd = CUP_NEAR;
    for (const c of this.cupsPx()) { const d = Math.hypot(c.x - s.x, c.y - s.y); if (d < bd) { bd = d; best = c; } }
    return best;
  }
  spotsFilled() { return this.spots.filter((s) => this.cupOnSpot(s)).length; }

  // ------------------------------------------------------------------------------ flow
  go(state) {
    this.state = state;
    this.stateT = 0;
    if (state === 'guess') {
      this.locks = [-1, -1];
      for (const team of this.pads) for (const p of team) p.since = 0.2;
    }
  }

  canStart() { return this.mode === 'table' || this.cupsPx().length >= 3; }

  startGame() {
    this.reset();
    this.app.stats && this.app.stats.event('game-start', { game: 'cupshuffle' });
    this.startRound();
  }

  startRound() {
    const { W, H } = this;
    this.lifted = [];
    this.revealAt = [];
    this.locks = [-1, -1];
    if (this.mode === 'table') {
      this.rings = this.spots.map((s, k) => ({ x: s.x, y: s.y, k, trail: [] }));
      const k = (Math.random() * 3) | 0;
      this.orn = { ring: k, target: -1, cupId: null };
      this.hideAt = { x: this.spots[k].x, y: this.spots[k].y };
      this.swaps = this.makeSwaps();
      this.swapI = -1;
    } else {
      const cups = this.cupsPx();
      const c = cups[(Math.random() * cups.length) | 0];
      this.orn = { ring: -1, target: -1, cupId: c.id };
      this.hideAt = { x: c.x, y: c.y };
    }
    const dir = this.round % 2 ? -1 : 1;
    this.ornFrom = { x: this.hideAt.x, y: clamp(this.hideAt.y + dir * 225, 150, H - 150) };
    this.slid = false;
    this.go('hide');
    sfx.play('sparkle', { x: this.hideAt.x / W });
    sfx.play('chime', { x: this.hideAt.x / W, pitch: 1.2 });
  }

  makeSwaps() {
    const lv = this.level, out = [];
    let prev = null;
    for (let i = 0; i < lv.swaps; i++) {
      let pair;
      do {
        const a = (Math.random() * 3) | 0;
        let b = (Math.random() * 3) | 0;
        if (b === a) b = (a + 1 + ((Math.random() * 2) | 0)) % 3;
        pair = [Math.min(a, b), Math.max(a, b)];
      } while (prev && pair[0] === prev[0] && pair[1] === prev[1] && Math.random() < 0.7);
      prev = pair;
      out.push({ a: pair[0], b: pair[1], up: Math.random() < 0.5 });
    }
    return out;
  }

  // Which spot each ring sits on (rings travel between the 3 spots).
  ringAtSpot(si) { return this.rings.findIndex((r) => r.spot === si); }

  // Guess targets: { x, y, cupId } for the 3 cups (or spots when there are no cups).
  makeTargets() {
    if (this.mode === 'table') {
      const used = new Set();
      this.targets = this.spots.map((s) => {
        const c = this.cupOnSpot(s);
        const id = c && !used.has(c.id) ? c.id : null;
        if (id != null) used.add(id);
        return { x: s.x, y: s.y, cupId: id };
      });
      const r = this.rings[this.orn.ring];
      this.orn.target = r.spot;
      this.orn.cupId = this.targets[r.spot].cupId;
    } else {
      const cups = this.cupsPx().sort((a, b) => a.x - b.x).slice(0, 3);
      this.targets = cups.map((c) => ({ x: c.x, y: c.y, cupId: c.id }));
      this.orn.target = this.targets.findIndex((t) => t.cupId === this.orn.cupId);
    }
  }

  // Keep targets on their (possibly moved) cups.
  followTargets() {
    const cups = this.cupsPx();
    for (const t of this.targets) {
      if (t.cupId == null) continue;
      const c = cups.find((q) => q.id === t.cupId);
      if (c) { t.x += (c.x - t.x) * 0.5; t.y += (c.y - t.y) * 0.5; }
    }
  }

  placePads() {
    const { H } = this;
    this.targets.forEach((t, i) => {
      const p0 = this.pads[0][i], p1 = this.pads[1][i];
      p0.x = t.x; p0.y = clamp(t.y + PAD_OFF, 150, H - 150);
      p1.x = t.x; p1.y = clamp(t.y - PAD_OFF, 150, H - 150);
    });
  }

  lose() {
    this.go('lost');
    sfx.play('buzz');
    this.app.stats && this.app.stats.event('highlight', { game: 'cupshuffle', text: `The Shuffle Master shuffled so hard the table lost the ${this.prize}` });
  }

  startReveal(first = -1) {
    if (this.state === 'reveal') return;
    this.go('reveal');
    const order = [0, 1, 2].slice(0, this.targets.length);
    if (first >= 0) { order.splice(order.indexOf(first), 1); order.unshift(first); }
    // the ornament's cup comes last unless it was lifted first: suspense
    const o = this.orn.target;
    if (o !== first && order.includes(o)) { order.splice(order.indexOf(o), 1); order.push(o); }
    this.revealAt = order.map((i, n) => ({ i, t: n * 0.7, done: false }));
    // score
    this.result = [0, 1].map((team) => (this.locks[team] < 0 ? 'none' : this.locks[team] === o ? 'right' : 'wrong'));
    this.result.forEach((r, team) => {
      if (r === 'right') {
        this.score[team]++;
        this.app.stats && this.app.stats.event('score', { game: 'cupshuffle', who: TEAMS[team].name, n: 1 });
      }
    });
    const lv = this.level;
    if (lv && lv === LEVELS[2] && this.result.every((r) => r === 'right')) this.app.stats && this.app.stats.event('highlight', { game: 'cupshuffle', text: `Both teams followed the ${this.prize} through the BLUR shuffle` });
    else if (lv && lv === LEVELS[2] && this.result.every((r) => r !== 'right')) this.app.stats && this.app.stats.event('highlight', { game: 'cupshuffle', text: 'The Cup Shuffle fooled everyone at top speed' });
    this.history.push(this.result.slice());
  }

  revealOne(i) {
    const t = this.targets[i], right = i === this.orn.target;
    if (right) {
      this.confetti.burst(t.x, t.y, 160, 1000, ['255,215,80', '255,255,255', '255,170,60', '255,70,95', '60,235,140']);
      this.fx.burst(t.x, t.y, { count: 60, color: '255,215,90', speed: 650, life: 1, size: 26 });
      this.fx.ring(t.x, t.y, { radius: 320, color: '255,215,90', width: 16 });
      this.app.backdrop?.splash(t.x / this.W, t.y / this.H, 1.6, 2.5);
      sfx.play('win', { x: t.x / this.W });
      sfx.play('cheer', { vol: 0.6 });
    } else {
      this.fx.burst(t.x, t.y, { count: 25, color: '255,120,40', speed: 260, life: 0.8, size: 16 });
      sfx.play('boom', { x: t.x / this.W, vol: 0.5, pitch: 0.7 });
    }
  }

  nextRound() {
    this.round++;
    const [a, b] = this.score, left = ROUNDS - this.round;
    if (left <= 0 || Math.abs(a - b) > left) {
      this.winner = a === b ? -1 : a > b ? 0 : 1;
      this.go('over');
      sfx.play('win');
      sfx.play('cheer');
      this.confetti.burst(this.W / 2, this.H / 2, 240, 1500);
      this.app.stats && this.app.stats.event('game-end', {
        game: 'cupshuffle', winner: this.winner < 0 ? 'tie' : TEAMS[this.winner].name,
        detail: `${a}-${b} over ${this.round} rounds (${this.mode === 'master' ? 'Shuffle Master' : 'table shuffles'})`,
      });
      return;
    }
    this.go('wait'); // next round starts once the cups are back
  }

  // ------------------------------------------------------------------------------ update
  update(dt, field) {
    const { W, H } = this;
    this.time += dt;
    this.stateT += dt;
    this.fx.update(dt);
    this.confetti.update(dt);
    for (const r of this.rings) {
      r.trail.push({ x: r.x, y: r.y });
      if (r.trail.length > 16) r.trail.shift();
    }

    switch (this.state) {
      case 'setup': {
        this.modeBtns.forEach((b, i) => {
          const m = i === 0 ? 'table' : 'master';
          if (b.update(dt, field, W, H) && this.mode !== m) {
            this.mode = m;
            this.app.config.cupShuffleMode = m;
            this.app.saveConfig && this.app.saveConfig();
            sfx.play('click');
          }
        });
        for (const b of this.startBtns) {
          b.enabled = this.canStart();
          if (b.update(dt, field, W, H)) { sfx.play('click'); this.startGame(); return; }
        }
        break;
      }
      case 'wait': {
        // between rounds: table mode goes straight on; master mode waits for 3 cups
        for (const b of this.startBtns) {
          b.enabled = this.mode === 'table' || this.cupsPx().length >= 3;
          if (b.update(dt, field, W, H)) { sfx.play('click'); this.startRound(); return; }
        }
        break;
      }
      case 'hide': {
        if (this.stateT > 2.4) {
          if (this.mode === 'table') { this.rings.forEach((r, k) => { r.spot = k; }); this.go('shuffle'); this.swapI = -1; this.swapT = 0; }
          else { this.go('shuffle'); sfx.play('horn', { vol: 0.5 }); }
        }
        if (this.stateT > 1.4 && !this.slid) { this.slid = true; sfx.play('plunk', { x: this.hideAt.x / W }); }
        break;
      }
      case 'shuffle': {
        if (this.mode === 'table') this.updateTableShuffle(dt);
        else {
          if (!this.cupsPx().some((c) => c.id === this.orn.cupId)) { this.lose(); break; }
          for (const b of this.sideBtns) {
            b.enabled = this.stateT > 1.5;
            if (b.update(dt, field, W, H)) {
              if (this.cupsPx().length < 3) { sfx.play('buzz', { vol: 0.4 }); continue; }
              sfx.play('click');
              this.makeTargets();
              if (this.orn.target < 0) { this.lose(); break; }
              this.go('guess');
            }
          }
        }
        break;
      }
      case 'guess':
      case 'lift': {
        this.followTargets();
        this.placePads();
        if (this.state === 'guess') {
          for (let team = 0; team < 2; team++) {
            if (this.locks[team] >= 0) continue;
            this.pads[team].forEach((p, i) => {
              if (i < this.targets.length && p.update(dt, field, W, H) && this.locks[team] < 0) {
                this.locks[team] = i;
                sfx.play('clink', { x: p.x / W });
                this.fx.ring(p.x, p.y, { radius: 120, color: TEAMS[team].rgb, life: 0.6, width: 8 });
              }
            });
          }
          if ((this.locks[0] >= 0 && this.locks[1] >= 0) || this.stateT > GUESS_TIME) { this.go('lift'); sfx.play('horn', { vol: 0.4, pitch: 1.3 }); }
        } else if (this.stateT > (this.targets.some((tg) => tg.cupId != null) ? 7 : 1.5)) this.startReveal();
        break;
      }
      case 'reveal': {
        this.followTargets();
        for (const r of this.revealAt) if (!r.done && this.stateT >= r.t) { r.done = true; this.revealOne(r.i); }
        for (const b of this.sideBtns) {
          b.enabled = this.stateT > 3;
          if (b.update(dt, field, W, H)) { sfx.play('click'); this.nextRound(); return; }
        }
        break;
      }
      case 'lost': {
        for (const b of this.sideBtns) {
          b.enabled = this.stateT > 1.5;
          if (b.update(dt, field, W, H)) {
            if (this.cupsPx().length < 3) { sfx.play('buzz', { vol: 0.4 }); continue; }
            sfx.play('click');
            this.startRound();
            return;
          }
        }
        break;
      }
      case 'over': {
        for (const b of this.startBtns) {
          b.enabled = this.stateT > 3;
          if (b.update(dt, field, W, H)) { sfx.play('click'); this.reset(); return; }
        }
        break;
      }
    }
  }

  updateTableShuffle(dt) {
    const lv = this.level;
    if (this.swapI < 0) { // short pause after hiding
      if (this.stateT > 0.7) { this.swapI = 0; this.swapT = 0; this.beginSwap(); }
      return;
    }
    if (this.swapI >= this.swaps.length) {
      if (this.stateT - this.swapEnd > 0.6) { this.makeTargets(); this.go('guess'); sfx.play('chime', { pitch: 0.9 }); }
      return;
    }
    const s = this.swaps[this.swapI];
    this.swapT += dt;
    const k = clamp(this.swapT / lv.dur, 0, 1), e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
    const A = this.spots[s.a], B = this.spots[s.b], dist = B.x - A.x, bulge = Math.abs(dist) * 0.42;
    const ra = this.rings[s.ra], rb = this.rings[s.rb];
    const ang = Math.PI * e;
    // ring A goes a->b over one side, ring B b->a over the other (half-ellipses)
    const sgn = s.up ? -1 : 1;
    ra.x = (A.x + B.x) / 2 - Math.cos(ang) * dist / 2; ra.y = A.y + sgn * Math.sin(ang) * bulge;
    rb.x = (A.x + B.x) / 2 + Math.cos(ang) * dist / 2; rb.y = A.y - sgn * Math.sin(ang) * bulge;
    if (k >= 1) {
      ra.spot = s.b; rb.spot = s.a;
      ra.x = B.x; ra.y = B.y; rb.x = A.x; rb.y = A.y;
      this.swapI++;
      this.swapT = 0;
      if (this.swapI < this.swaps.length) this.beginSwap();
      else this.swapEnd = this.stateT;
    }
  }

  beginSwap() {
    const s = this.swaps[this.swapI];
    s.ra = this.ringAtSpot(s.a);
    s.rb = this.ringAtSpot(s.b);
    const lv = this.level;
    sfx.play('whoosh', { x: (this.spots[s.a].x + this.spots[s.b].x) / 2 / this.W, vol: 0.55, pitch: 0.9 + (0.8 / lv.dur) * 0.25 });
  }

  // ------------------------------------------------------------------------------ render
  render(ctx) {
    const { W, H } = this, t = this.time;
    // halo behind the play area so it reads on the felt
    ctx.save();
    const g = ctx.createRadialGradient(W / 2, H / 2, 80, W / 2, H / 2, 720);
    g.addColorStop(0, 'rgba(0,0,0,0.45)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();

    this.drawHud(ctx);
    switch (this.state) {
      case 'setup': this.drawSetup(ctx); break;
      case 'wait': this.drawWait(ctx); break;
      case 'hide': this.drawHide(ctx); break;
      case 'shuffle': this.drawShuffle(ctx); break;
      case 'guess': case 'lift': this.drawGuess(ctx); break;
      case 'reveal': this.drawReveal(ctx); break;
      case 'lost': this.drawLost(ctx); break;
      case 'over': this.drawOver(ctx); break;
    }
    this.fx.render(ctx);
    this.confetti.render(ctx);
    void t;
  }

  // Score panel at each side's left end, facing that side.
  drawHud(ctx) {
    if (this.state === 'setup') return;
    const { W, H } = this;
    const lv = this.level;
    const line2 = this.mode === 'master' ? 'Shuffle Master' : `Speed: ${lv ? lv.name : ''}`;
    for (const side of [0, 1]) {
      ctx.save();
      if (side === 1) { ctx.translate(W, H); ctx.rotate(Math.PI); }
      ctx.translate(300, H - 82);
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      roundRect(ctx, -230, -56, 460, 112, 26);
      ctx.fill();
      ctx.strokeStyle = `rgba(${TEAMS[side].rgb},0.7)`;
      ctx.lineWidth = 3;
      ctx.stroke();
      text(ctx, `RED ${this.score[0]}  ·  GREEN ${this.score[1]}`, 0, -18, 32, '#fff');
      text(ctx, `Round ${Math.min(ROUNDS, this.round + 1)}/${ROUNDS}  ·  ${line2}`, 0, 24, 24, 'rgba(255,240,200,0.9)');
      ctx.restore();
    }
  }

  drawSpot(ctx, x, y, { rgb = '255,215,90', label = null, alpha = 1, ok = false, pulse = true } = {}) {
    const t = this.time, p = pulse ? 0.5 + 0.5 * Math.sin(t * 3 + x * 0.01) : 1;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alpha * (0.35 + 0.25 * p);
    const g = SPOT_R * 4;
    ctx.drawImage(glowSprite(rgb, 64), x - g / 2, y - g / 2, g, g);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = alpha;
    ctx.lineWidth = 7;
    ctx.strokeStyle = `rgba(${rgb},${0.75 + 0.25 * p})`;
    ctx.beginPath(); ctx.arc(x, y, SPOT_R + 8, 0, 6.283); ctx.stroke();
    ctx.setLineDash([12, 12]);
    ctx.lineDashOffset = -t * 30;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(x, y, SPOT_R + 24, 0, 6.283); ctx.stroke();
    ctx.setLineDash([]);
    if (ok) { ctx.fillStyle = `rgba(${rgb},0.25)`; ctx.beginPath(); ctx.arc(x, y, SPOT_R, 0, 6.283); ctx.fill(); }
    ctx.restore();
    if (label) textBothSides(ctx, label, x, y, SPOT_R + 48, { font: font(26), color: '#fff', glow: `rgb(${rgb})` });
  }

  drawSetup(ctx) {
    const { W, H } = this, t = this.time;
    this.spots.forEach((s, k) => {
      const ok = !!this.cupOnSpot(s);
      this.drawSpot(ctx, s.x, s.y, { rgb: ok ? '60,235,140' : '255,215,90', ok, label: ok ? `CUP ${k + 1} ✓` : 'PLACE A CUP' });
    });
    const n = this.spotsFilled();
    textBothSides(ctx, 'CUP SHUFFLE', W / 2, H / 2, 365, { font: font(64), color: '#fff', glow: '#ffcf5a' });
    const msg = n >= 3 ? 'All 3 cups in place: pick a mode and tap START'
      : this.mode === 'table' ? `Place 3 cups on the glowing spots (${n}/3) · or play without` : `Place 3 cups on the glowing spots (${n}/3)`;
    textBothSides(ctx, msg, W / 2, H / 2, 300, { font: font(30, 800), color: '#ffe7a3' });
    const sel = this.mode === 'table' ? 0 : 1;
    this.modeBtns.forEach((b, i) => {
      const rgb = i === sel ? '255,215,90' : '150,170,200';
      drawButton(ctx, b, '', { rgb, t, alpha: i === sel ? 1 : 0.55 });
      text(ctx, i === 0 ? '⇄' : '↻', b.x, b.y, 80, '#fff', `rgb(${rgb})`);
      ctx.save();
      ctx.globalAlpha = i === sel ? 1 : 0.6;
      textBothSides(ctx, i === 0 ? 'TABLE SHUFFLES' : 'YOU SHUFFLE', b.x, b.y, b.r + 52, { font: font(28), color: '#fff', glow: `rgb(${rgb})` });
      ctx.restore();
    });
    const ok = this.canStart();
    this.startBtns.forEach((b) => drawButton(ctx, b, 'START', { rgb: '255,215,90', t, size: 0.34, alpha: ok ? 1 : 0.3 }));
  }

  drawWait(ctx) {
    const { W, H } = this, t = this.time;
    const ready = this.mode === 'table' || this.cupsPx().length >= 3;
    this.spots.forEach((s) => this.drawSpot(ctx, s.x, s.y, { rgb: this.cupOnSpot(s) ? '60,235,140' : '255,215,90', ok: !!this.cupOnSpot(s) }));
    textBothSides(ctx, this.mode === 'table' ? 'Cups back on the spots' : 'Cups back on the spots, Shuffle Master!', W / 2, H / 2, 345, { font: font(34, 800), color: '#ffe7a3' });
    this.startBtns.forEach((b) => drawButton(ctx, b, `ROUND ${this.round + 1}`, { rgb: '255,215,90', t, size: 0.26, alpha: ready ? 1 : 0.3 }));
  }

  drawHide(ctx) {
    const { W, H } = this, k = this.stateT;
    if (this.mode === 'table') this.drawRings(ctx, 1);
    else this.drawCupRings(ctx);
    // appear, glint, slide under the cup
    let x = this.ornFrom.x, y = this.ornFrom.y, s = Math.min(1, k / 0.35);
    if (k > 1.4) {
      const e = clamp((k - 1.4) / 0.7, 0, 1), ee = e * e * (3 - 2 * e);
      x = lerp(this.ornFrom.x, this.hideAt.x, ee);
      y = lerp(this.ornFrom.y, this.hideAt.y, ee);
      s = 1 - 0.55 * ee;
    }
    const a = k > 2.0 ? clamp(1 - (k - 2.0) / 0.3, 0, 1) : 1;
    this.drawPrize(ctx, x, y, 46 * s, this.time, a);
    textBothSides(ctx, `Watch the ${this.prize}…`, W / 2, H / 2, 345, { font: font(40), color: '#fff', glow: '#ffcf5a' });
  }

  drawShuffle(ctx) {
    const { W, H } = this, t = this.time;
    if (this.mode === 'table') {
      // numbers fade as the shuffle starts
      const fade = this.swapI < 0 ? 1 : clamp(1 - (this.swapI + this.swapT / this.level.dur), 0, 1);
      this.drawRings(ctx, fade);
      textBothSides(ctx, this.swapI < 0 ? 'Here we go…' : 'Follow it!', W / 2, H / 2, 345, { font: font(40), color: '#fff', glow: '#ffcf5a' });
    } else {
      this.drawCupRings(ctx);
      textBothSides(ctx, 'SHUFFLE MASTER: slide the cups around!', W / 2, H / 2, 345, { font: font(36), color: '#fff', glow: '#ffcf5a' });
      textBothSides(ctx, 'Keep them on the table · tap DONE when finished', W / 2, H / 2, 290, { font: font(26, 800), color: '#ffe7a3' });
      this.sideBtns.forEach((b) => drawButton(ctx, b, 'DONE', { rgb: '255,215,90', t, size: 0.32, alpha: this.stateT > 1.5 ? 1 : 0.4 }));
    }
  }

  // Projected cup rings with light trails; `numbers` 0..1 shows their colours and numbers.
  drawRings(ctx, numbers) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const r of this.rings) {
      const rgb = mix(RING_COLORS[r.k], '255,235,190', 1 - numbers);
      for (let i = 1; i < r.trail.length; i++) {
        const a = r.trail[i - 1], b = r.trail[i];
        ctx.strokeStyle = `rgba(${rgb},${(i / r.trail.length) * 0.5})`;
        ctx.lineWidth = 14 * (i / r.trail.length);
        ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
    }
    ctx.restore();
    for (const r of this.rings) {
      const rgb = mix(RING_COLORS[r.k], '255,235,190', 1 - numbers);
      this.drawSpot(ctx, r.x, r.y, { rgb, pulse: false });
      if (numbers > 0.02) {
        ctx.save();
        ctx.globalAlpha = numbers;
        textBothSides(ctx, String(r.k + 1), r.x, r.y, SPOT_R + 44, { font: font(34), color: '#fff', glow: `rgb(${rgb})` });
        ctx.restore();
      }
    }
  }

  // Shuffle Master mode: identical rings following each tracked cup.
  drawCupRings(ctx) {
    for (const c of this.cupsPx()) this.drawSpot(ctx, c.x, c.y, { rgb: '255,235,190', pulse: false });
  }

  drawGuess(ctx) {
    const { W, H } = this, t = this.time;
    this.targets.forEach((tg, i) => {
      // hover preview: the cup a hovering hand would pick wobbles in that team's colour
      let k = 0, team = 0;
      for (const tm of [0, 1]) {
        const h = this.state === 'guess' && this.locks[tm] < 0 ? this.pads[tm][i].hov : 0;
        if (h > k) { k = h; team = tm; }
      }
      const wob = Math.sin(t * 22) * 9 * k, tilt = Math.cos(t * 22) * 5 * k;
      this.drawSpot(ctx, tg.x + wob, tg.y + tilt, { rgb: k > 0.05 ? mix(TEAMS[team].rgb, '255,235,190', 1 - k) : '255,235,190' });
      if (k > 0.05) {
        const p = this.pads[team][i], dir = Math.sign(tg.y - p.y) || 1;
        aimLine(ctx, p.x, p.y + dir * (p.r + 18), tg.x, tg.y - dir * (SPOT_R + 16), k, { rgb: TEAMS[team].rgb, t, width: 6, head: 26 });
        ctx.save();
        ctx.globalAlpha = k;
        ctx.translate(tg.x + wob, tg.y);
        if (team === 1) ctx.rotate(Math.PI);
        text(ctx, '?', 0, 0, 70 + 8 * Math.sin(t * 8), '#fff', TEAMS[team].hex);
        ctx.restore();
      }
    });
    for (let team = 0; team < 2; team++) {
      const tm = TEAMS[team], locked = this.locks[team];
      this.targets.forEach((tg, i) => {
        const p = this.pads[team][i], mine = locked === i;
        if (locked >= 0 && !mine) return;
        drawButton(ctx, p, '', { rgb: tm.rgb, t, alpha: mine ? 1 : 0.85 });
        ctx.save();
        ctx.translate(p.x, p.y);
        if (team === 1) ctx.rotate(Math.PI);
        text(ctx, mine ? '✓' : p.hov > 0.5 ? 'TAP!' : 'HERE?', 0, 0, mine ? 46 : 24 + p.hov * 6, '#fff', tm.hex);
        ctx.restore();
      });
    }
    // per-side prompt
    for (const team of [0, 1]) {
      ctx.save();
      if (team === 1) { ctx.translate(W, H); ctx.rotate(Math.PI); }
      const msg = this.state === 'lift' ? 'LIFT THE CUPS!' : this.locks[team] >= 0 ? `${TEAMS[team].name} is locked in` : `${TEAMS[team].name}: tap a pad by your cup`;
      text(ctx, msg, W / 2 + 560, H - 82, 34, '#fff', this.state === 'lift' ? '#ffcf5a' : TEAMS[team].hex);
      if (this.state === 'guess') text(ctx, `${Math.ceil(GUESS_TIME - this.stateT)}s`, W / 2 + 560, H - 36, 26, 'rgba(255,255,255,0.75)');
      ctx.restore();
    }
  }

  drawReveal(ctx) {
    const { W, H } = this, t = this.time;
    this.targets.forEach((tg, i) => {
      const r = this.revealAt.find((q) => q.i === i), k = r && r.done ? this.stateT - r.t : -1;
      this.drawSpot(ctx, tg.x, tg.y, { rgb: k >= 0 && i === this.orn.target ? '255,215,90' : '160,160,170', pulse: false, alpha: 0.8 });
      if (k < 0) return;
      const pop = Math.min(1, k / 0.3), s = pop < 1 ? 0.3 + pop * 0.9 : 1.2 - Math.min(0.2, (k - 0.3) * 0.4);
      if (i === this.orn.target) this.drawPrize(ctx, tg.x, tg.y, 52 * s, t, 1);
      else if (this.nye) drawDud(ctx, tg.x, tg.y, 44 * s, t, k);
      else drawCoal(ctx, tg.x, tg.y, 44 * s, t);
      // who guessed this one
      for (let team = 0; team < 2; team++) {
        if (this.locks[team] !== i) continue;
        const p = this.pads[team][i];
        ctx.save();
        ctx.translate(p.x, p.y);
        if (team === 1) ctx.rotate(Math.PI);
        text(ctx, i === this.orn.target ? `${TEAMS[team].name} +1` : `${TEAMS[team].name} ✗`, 0, 0, 36, '#fff', TEAMS[team].hex);
        ctx.restore();
      }
    });
    const all = this.revealAt.every((r) => r.done);
    if (all) {
      const drink = [0, 1].filter((tm) => this.result[tm] !== 'right').map((tm) => TEAMS[tm].name);
      const msg = drink.length === 0 ? 'Both teams found it! Everyone else drinks' : drink.length === 2 ? 'Nobody found it: everyone drinks!' : `Wrong guessers drink: ${drink[0]}!`;
      textBothSides(ctx, msg, W / 2, H / 2, 340, { font: font(38), color: '#fff', glow: '#ff9f43' });
    }
    if (this.stateT > 3) this.sideBtns.forEach((b) => drawButton(ctx, b, this.round + 1 >= ROUNDS ? 'FINISH' : 'NEXT', { rgb: '255,215,90', t, size: 0.3, alpha: clamp((this.stateT - 3) * 2, 0, 1) }));
  }

  drawLost(ctx) {
    const { W, H } = this, t = this.time;
    this.drawCupRings(ctx);
    textBothSides(ctx, 'Lost it! Re-shuffle', W / 2, H / 2, 300, { font: font(60), color: '#fff', glow: '#ff6040' });
    textBothSides(ctx, `The tracker lost the ${this.prize} cup. Keep the cups on the table and slide a bit slower`, W / 2, H / 2, 230, { font: font(24, 800), color: '#ffe7a3' });
    if (this.stateT > 1.5) this.sideBtns.forEach((b) => drawButton(ctx, b, 'RETRY', { rgb: '255,215,90', t, size: 0.3, alpha: this.cupsPx().length >= 3 ? 1 : 0.35 }));
  }

  drawOver(ctx) {
    const { W, H } = this, t = this.time;
    dim(ctx, W, H, Math.min(0.5, this.stateT));
    const head = this.winner < 0 ? `IT'S A TIE!` : `${TEAMS[this.winner].name} WINS!`;
    textBothSides(ctx, head, W / 2, H / 2, 160, { font: font(84), color: '#fff', glow: this.winner < 0 ? '#ffcf5a' : TEAMS[this.winner].hex });
    textBothSides(ctx, `RED ${this.score[0]}  ·  GREEN ${this.score[1]}`, W / 2, H / 2, 72, { font: font(40), color: '#ffe7a3' });
    this.drawPrize(ctx, W / 2 - 520, H / 2, 50, t, 1);
    this.drawPrize(ctx, W / 2 + 520, H / 2, 50, t, 1);
    if (this.stateT > 3) this.startBtns.forEach((b) => drawButton(ctx, b, 'AGAIN', { rgb: '255,215,90', t, size: 0.34 }));
  }

  drawPrize(ctx, x, y, r, t, alpha) {
    if (this.nye) drawDiscoBall(ctx, x, y, r, t, alpha);
    else drawOrnament(ctx, x, y, r, t, alpha);
  }

  onEvent(name, e) {
    if (name !== 'cupRemoved') return;
    if (this.state === 'shuffle' && this.mode === 'master' && e.id === this.orn.cupId) { this.lose(); return; }
    if (this.state === 'guess' || this.state === 'lift' || this.state === 'reveal') {
      const i = this.targets.findIndex((t) => t.cupId === e.id);
      if (i < 0) return;
      this.lifted.push(i);
      if (this.state !== 'reveal') this.startReveal(i);
    }
  }
}

// ---------------------------------------------------------------------------------- drawing helpers
function text(ctx, s, x, y, px, color, glow = null) {
  ctx.save();
  ctx.font = font(px);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (glow) { ctx.shadowColor = glow; ctx.shadowBlur = 20; }
  ctx.fillStyle = color;
  ctx.fillText(s, x, y);
  ctx.restore();
}

function mix(a, b, k) {
  const A = a.split(',').map(Number), B = b.split(',').map(Number);
  return A.map((v, i) => Math.round(v + (B[i] - v) * k)).join(',');
}

// A glowing gold Christmas bauble seen from above-ish: sphere, cap and hook.
function drawOrnament(ctx, x, y, r, t, alpha = 1) {
  if (alpha <= 0 || r <= 0) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.globalCompositeOperation = 'lighter';
  const g = r * (5 + Math.sin(t * 4) * 0.4);
  ctx.globalAlpha = alpha * 0.8;
  ctx.drawImage(glowSprite('255,200,80', 128), x - g / 2, y - g / 2, g, g);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = alpha;
  const grd = ctx.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r);
  grd.addColorStop(0, '#fff6c8');
  grd.addColorStop(0.35, '#ffd25a');
  grd.addColorStop(0.8, '#c88a1c');
  grd.addColorStop(1, '#7a4c08');
  ctx.fillStyle = grd;
  ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fill();
  // decorative band
  ctx.strokeStyle = 'rgba(180,30,40,0.85)';
  ctx.lineWidth = r * 0.16;
  ctx.beginPath(); ctx.ellipse(x, y + r * 0.1, r * 0.95, r * 0.3, 0, 0, Math.PI); ctx.stroke();
  // cap + hook
  ctx.fillStyle = '#d8d8e0';
  ctx.fillRect(x - r * 0.25, y - r * 1.15, r * 0.5, r * 0.28);
  ctx.strokeStyle = '#e8e8f0';
  ctx.lineWidth = Math.max(2, r * 0.07);
  ctx.beginPath(); ctx.arc(x, y - r * 1.28, r * 0.14, 0, 6.283); ctx.stroke();
  // sparkle
  const sp = 0.5 + 0.5 * Math.sin(t * 7);
  ctx.fillStyle = `rgba(255,255,255,${0.6 + 0.4 * sp})`;
  ctx.beginPath(); ctx.arc(x - r * 0.38, y - r * 0.4, r * 0.13, 0, 6.283); ctx.fill();
  ctx.restore();
}

// A lump of coal with faint embers.
function drawCoal(ctx, x, y, r, t) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = 0.35 + 0.15 * Math.sin(t * 5);
  ctx.drawImage(glowSprite('255,90,30', 64), x - r * 2.2, y - r * 2.2, r * 4.4, r * 4.4);
  ctx.restore();
  ctx.save();
  ctx.translate(x, y);
  const pts = [[-1, -0.3], [-0.6, -0.9], [0.1, -1], [0.8, -0.6], [1, 0.1], [0.6, 0.8], [-0.2, 1], [-0.9, 0.5]];
  ctx.beginPath();
  pts.forEach(([px, py], i) => (i ? ctx.lineTo(px * r, py * r) : ctx.moveTo(px * r, py * r)));
  ctx.closePath();
  const g = ctx.createRadialGradient(-r * 0.3, -r * 0.3, 2, 0, 0, r);
  g.addColorStop(0, '#5a5a62');
  g.addColorStop(1, '#141418');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  ctx.lineWidth = 2;
  ctx.stroke();
  for (let i = 0; i < 6; i++) {
    const a = i * 1.7, d = r * 0.5 * ((i % 3) / 3 + 0.3);
    ctx.fillStyle = `rgba(255,${120 + 60 * Math.sin(t * 6 + i)},40,${0.5 + 0.4 * Math.sin(t * 4 + i * 2)})`;
    ctx.beginPath(); ctx.arc(Math.cos(a) * d, Math.sin(a) * d, r * 0.07, 0, 6.283); ctx.fill();
  }
  ctx.restore();
  textBothSides(ctx, 'COAL!', x, y, r + 40, { font: font(28), color: '#ffb080', glow: '#ff5020' });
}


// New Year's Eve prize: a glowing gold mirror ball, tiles in latitude rows that glint as it turns.
function drawDiscoBall(ctx, x, y, r, t, alpha = 1) {
  if (alpha <= 0 || r <= 0) return;
  ctx.save();
  ctx.globalAlpha = alpha * 0.85;
  ctx.globalCompositeOperation = 'lighter';
  const g = r * (5.2 + Math.sin(t * 4) * 0.4);
  ctx.drawImage(glowSprite('255,205,90', 128), x - g / 2, y - g / 2, g, g);
  // light beams spinning off it
  for (let i = 0; i < 6; i++) {
    const a = t * 0.9 + (i * Math.PI) / 3, len = r * (2.6 + 0.5 * Math.sin(t * 3 + i));
    const bx = x + Math.cos(a) * len, by = y + Math.sin(a) * len, s = r * 0.9;
    ctx.globalAlpha = alpha * (0.35 + 0.25 * Math.sin(t * 5 + i * 1.3));
    ctx.drawImage(glowSprite(i % 2 ? '255,240,200' : '255,190,90', 64), bx - s / 2, by - s / 2, s, s);
  }
  ctx.restore();
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283);
  const base = ctx.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r);
  base.addColorStop(0, '#fff1c0');
  base.addColorStop(0.45, '#d9a640');
  base.addColorStop(1, '#5a3806');
  ctx.fillStyle = base;
  ctx.fill();
  ctx.clip();
  // mirror tiles: rows of latitude, each row's tiles squeezed by the sphere's width there
  const rows = 9, spin = t * 0.6;
  for (let j = 0; j < rows; j++) {
    const v0 = -1 + (2 * j) / rows, v1 = -1 + (2 * (j + 1)) / rows;
    const vm = (v0 + v1) / 2, w = Math.sqrt(Math.max(0, 1 - vm * vm));
    const n = Math.max(3, Math.round(12 * w));
    for (let i = 0; i < n; i++) {
      const u0 = ((i + spin) % n) / n * Math.PI, u1 = u0 + Math.PI / n;
      if (u1 > Math.PI + 0.001) continue;
      const xa = -Math.cos(u0) * w, xb = -Math.cos(Math.min(Math.PI, u1)) * w;
      const lum = 0.5 + 0.5 * Math.sin(i * 2.3 + j * 1.7 + t * 5);
      const shade = 0.55 + 0.45 * (1 - Math.hypot((xa + xb) / 2 + 0.35, vm + 0.35) / 1.6);
      const c = Math.round(120 + 135 * lum * shade);
      ctx.fillStyle = `rgba(${Math.min(255, c + 40)},${Math.round(c * 0.82)},${Math.round(c * 0.38)},0.9)`;
      ctx.fillRect(x + xa * r + 1, y + v0 * r + 1, Math.max(1, (xb - xa) * r - 2), (v1 - v0) * r - 2);
    }
  }
  ctx.restore();
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = 'rgba(255,235,170,0.9)';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.stroke();
  // hanging cap
  ctx.fillStyle = '#e8d9a8';
  ctx.fillRect(x - r * 0.18, y - r * 1.14, r * 0.36, r * 0.2);
  // twinkles
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 3; i++) {
    const k = 0.5 + 0.5 * Math.sin(t * 6 + i * 2.1);
    const sx = x + Math.cos(i * 2.4 + 0.6) * r * 0.55, sy = y + Math.sin(i * 2.4 + 0.6) * r * 0.55, s = r * (0.5 + 0.5 * k);
    ctx.globalAlpha = alpha * k;
    ctx.strokeStyle = '#fffbe8';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(sx - s, sy); ctx.lineTo(sx + s, sy); ctx.moveTo(sx, sy - s); ctx.lineTo(sx, sy + s); ctx.stroke();
  }
  ctx.restore();
}

// New Year's Eve dud: a party popper that fizzled: drooping streamer, a puff of grey smoke.
function drawDud(ctx, x, y, r, t, k = 1) {
  ctx.save();
  // smoke puffs drifting up and fading
  for (let i = 0; i < 4; i++) {
    const p = ((k * 0.6 + i * 0.25) % 1);
    ctx.globalAlpha = 0.35 * (1 - p);
    ctx.fillStyle = '#9aa0aa';
    ctx.beginPath(); ctx.arc(x + r * 0.55 + Math.sin(i * 2 + t) * r * 0.2, y - r * 0.7 - p * r * 1.1, r * (0.22 + p * 0.35), 0, 6.283); ctx.fill();
  }
  ctx.restore();
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-0.6);
  // cone
  const cone = ctx.createLinearGradient(-r * 0.5, 0, r * 0.5, 0);
  cone.addColorStop(0, '#6a2a5a');
  cone.addColorStop(0.5, '#c25a9a');
  cone.addColorStop(1, '#5a2050');
  ctx.fillStyle = cone;
  ctx.beginPath(); ctx.moveTo(0, r * 1.05); ctx.lineTo(-r * 0.5, -r * 0.55); ctx.lineTo(r * 0.5, -r * 0.55); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(255,215,90,0.75)';
  ctx.lineWidth = 3;
  for (const f of [0.25, 0.6]) {
    const yy = -r * 0.55 + f * r * 1.6, hw = r * 0.5 * (1 - f);
    ctx.beginPath(); ctx.moveTo(-hw, yy); ctx.lineTo(hw, yy); ctx.stroke();
  }
  // rim and a sad, limp grey streamer
  ctx.fillStyle = '#3a3a44';
  ctx.beginPath(); ctx.ellipse(0, -r * 0.55, r * 0.5, r * 0.14, 0, 0, 6.283); ctx.fill();
  ctx.strokeStyle = '#8c8c96';
  ctx.lineWidth = Math.max(3, r * 0.09);
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(r * 0.1, -r * 0.6);
  ctx.bezierCurveTo(r * 0.3, -r * 1.1, r * 0.9, -r * 0.9, r * 0.8, -r * 0.3);
  ctx.bezierCurveTo(r * 0.75, r * 0.1, r * 1.1, r * 0.2, r * 1.05, r * 0.5);
  ctx.stroke();
  ctx.restore();
  textBothSides(ctx, 'DUD!', x, y, r + 46, { font: font(32), color: '#d8d8e0', glow: '#8c6cff' });
}
