// REACTION SLAM
// Whack-a-mole reflex duel for up to 4 players: two along each long side, each owning a quadrant
// of the island with one big pad. Hold your pad to join, then slap START in the middle.
// Every round: a variation card, a tense random wait... then the pads light up. First to slap
// their own pad scores; slapping before it lights (a false start) costs a point; the slowest
// player drinks. Variations: classic, colour match (slap only if your pad shows the colour in
// the middle), double tap (two slaps), fake-out (decoy flashes - only slap on GREEN).
// First to 5 wins. All text faces its owner. With music on, the pads breathe on the beat and the
// GO lands exactly on a beat.

import { Sparkles, glowSprite, clamp, rand } from '../fx.js';
import { sfx } from '../sfx.js';
import { Confetti, shade } from './games-common.js';
import { ROT, face, label, panel, Btn, drawBtn, Shake, beatBump, hoverHalo } from './arcade-common.js';

const PLAYERS = [
  { name: 'RED', rgb: '255,72,98', hex: '#ff4862' },
  { name: 'GREEN', rgb: '60,235,140', hex: '#3ceb8c' },
  { name: 'GOLD', rgb: '255,200,60', hex: '#ffc83c' },
  { name: 'BLUE', rgb: '80,170,255', hex: '#50aaff' },
];
const GO_RGB = '60,255,120';
const FAKE_RGB = '255,140,40';
const WIN = 5;
const PAD_R = 118;
const ROUND_MAX = 2.6; // seconds after GO before the round closes

const VARIANTS = [
  { id: 'classic', title: 'CLASSIC', rule: 'slap your pad the moment it lights' },
  { id: 'colour', title: 'COLOUR MATCH', rule: 'slap ONLY if your pad matches the middle' },
  { id: 'double', title: 'DOUBLE TAP', rule: 'slap your pad TWICE' },
  { id: 'fake', title: 'FAKE-OUT', rule: 'orange is a trap · slap only on GREEN' },
];

export default class SlamScene {
  static id = 'slam';
  static touchFx = false; // touch FX layer (touchfx.js) off: precise UI / own touch feedback
  static title = 'Reaction Slam';
  static kind = 'game';
  static backdrop = { image: 'bg-slam.jpg', fx: 'still', dim: 0.9, snow: 0.08, vignette: 0.4, veil: 0.3, atmos: [0.06, 0.04, 0.09], edgeFrost: 0.3 };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.fx = new Sparkles();
    this.confetti = new Confetti();
    this.shake = new Shake();
    this.time = 0;
    const { W, H } = this;
    // quadrants: 0 bottom-left, 1 bottom-right (face the bottom side), 2 top-right, 3 top-left (face the top)
    const Q = [[W / 4, H * 0.75, ROT.bottom], [W * 0.75, H * 0.75, ROT.bottom], [W * 0.75, H * 0.25, ROT.top], [W / 4, H * 0.25, ROT.top]];
    this.p = PLAYERS.map((c, i) => {
      const [cx, cy, rot] = Q[i];
      const flip = rot ? -1 : 1;
      return { ...c, i, cx, cy, rot, px: cx, py: cy + 12 * flip, joined: false, score: 0, hold: 0, touching: false, hot: 0, flash: 0 };
    });
    this.startBtn = new Btn(W / 2, H / 2, 100, { cooldown: 1 });
    this.againBtn = new Btn(W / 2, H / 2, 112, { hold: 1 });
    this.lastVariant = null;
    this.reset();
  }

  reset() {
    this.state = 'join'; // join | intro | wait | go | result | over
    this.stateT = 0;
    this.round = 0;
    for (const p of this.p) Object.assign(p, { joined: false, score: 0, hold: 0, r: null, flash: 0 });
    this.app.backdrop.tweak({ tint: [1, 1, 1] });
  }

  get joined() { return this.p.filter((p) => p.joined); }

  go(state) { this.state = state; this.stateT = 0; }

  // ------------------------------------------------------------------ rounds
  newRound() {
    this.round++;
    // classic first, then a shuffled mix (never the same twice in a row)
    let v = VARIANTS[0];
    if (this.round > 1) {
      const pool = VARIANTS.filter((x) => x !== this.lastVariant && (x.id !== 'colour' || this.joined.length >= 2));
      v = pool[Math.floor(Math.random() * pool.length)];
    }
    this.variant = v;
    this.lastVariant = v;
    for (const p of this.p) p.r = p.joined ? { t: null, out: false, slaps: 0, wrong: false, colour: p.rgb, must: true, msg: '' } : null;
    this.delay = rand(1.6, 4.6);
    this.fakes = v.id === 'fake' ? [rand(0.5, this.delay - 0.4)].concat(Math.random() < 0.5 ? [rand(0.4, this.delay - 0.3)] : []).sort((a, b) => a - b) : [];
    this.fakeOn = 0;
    this.goBeatSkip = Math.floor(rand(0, 3));
    this.go('intro');
    sfx.play('card', { vol: 0.7 });
    sfx.play('whoosh', { vol: 0.4 });
  }

  fire() {
    this.go('go');
    const js = this.joined;
    if (this.variant.id === 'colour') {
      // each pad gets a random player colour; the middle shows one target - at least one match, and one decoy if possible
      const target = js[Math.floor(Math.random() * js.length)];
      this.target = target.rgb;
      const others = PLAYERS.filter((c) => c.rgb !== this.target);
      const matchI = Math.floor(Math.random() * js.length);
      const decoyI = js.length > 1 ? (matchI + 1 + Math.floor(Math.random() * (js.length - 1))) % js.length : -1;
      js.forEach((p, k) => {
        const match = k === matchI || (k !== decoyI && Math.random() < 0.4);
        p.r.colour = match ? this.target : others[Math.floor(Math.random() * others.length)].rgb;
        p.r.must = match;
      });
    } else this.target = null;
    sfx.play('horn', { vol: 0.55 });
    this.app.backdrop.splash(0.5, 0.5, 1.6, 3);
    this.fx.ring(this.W / 2, this.H / 2, { color: this.target || GO_RGB, radius: 700, life: 0.7, width: 18 });
  }

  slap(p) {
    const r = p.r, nx = p.px / this.W, ny = p.py / this.H;
    if (!r || r.out) return;
    if (this.state === 'intro' || this.state === 'wait') {
      // false start (also on a fake-out flash)
      r.out = true;
      p.score = Math.max(0, p.score - 1);
      r.msg = this.fakeOn > 0 ? 'FAKED OUT! −1' : 'TOO SOON! −1';
      sfx.play('buzz', { x: nx });
      p.flash = 1;
      this.shake.kick(6);
      this.fx.burst(p.px, p.py, { count: 30, color: '255,60,60', speed: 360, life: 0.7, size: 22 });
      return;
    }
    if (this.state !== 'go' || r.t !== null) return;
    if (!r.must) {
      r.out = true;
      r.wrong = true;
      p.score = Math.max(0, p.score - 1);
      r.msg = 'WRONG COLOUR! −1';
      sfx.play('buzz', { x: nx });
      p.flash = 1;
      return;
    }
    r.slaps++;
    const need = this.variant.id === 'double' ? 2 : 1;
    sfx.play('pop', { x: nx, pitch: 1 + r.slaps * 0.2 });
    this.fx.ring(p.px, p.py, { color: r.colour, radius: 220, life: 0.5, width: 12 });
    if (r.slaps < need) return;
    r.t = this.stateT;
    p.flash = 1;
    const first = !this.p.some((q) => q !== p && q.r && q.r.t !== null && q.r.t <= r.t && q.r.must);
    this.fx.burst(p.px, p.py, { count: first ? 80 : 40, color: r.colour, speed: first ? 700 : 450, life: 1, size: 28 });
    this.app.backdrop.splash(nx, ny, first ? 2 : 1, 1.6);
    if (first) {
      p.score++;
      r.first = true;
      r.msg = '+1 FASTEST!';
      sfx.play('chime', { x: nx, pitch: 1.4 });
      this.shake.kick(5);
    }
  }

  closeRound() {
    const elig = this.joined.filter((p) => p.r.must && !p.r.out);
    const slow = elig.filter((p) => p.r.t === null);
    let drinkers = slow;
    if (!slow.length && elig.length >= 2) {
      const worst = Math.max(...elig.map((p) => p.r.t));
      drinkers = elig.filter((p) => p.r.t === worst);
    }
    if (elig.length === 1 && elig[0].r.t !== null) drinkers = [];
    for (const p of drinkers) p.r.drink = true;
    this.go('result');
    if (drinkers.length) sfx.play('splash', { vol: 0.6 });
    const champ = this.p.find((p) => p.joined && p.score >= WIN);
    if (champ && this.winner !== champ) this.app.stats && this.app.stats.event('game-end', { game: 'slam', winner: (PLAYERS[this.p.indexOf(champ)] || {}).name || 'Winner', detail: `first to ${WIN}` });
    if (champ) this.winner = champ;
  }

  // ------------------------------------------------------------------ update
  update(dt, field) {
    const { W, H } = this, m = this.app.music;
    this.time += dt;
    this.stateT += dt;
    this.fx.update(dt);
    this.confetti.update(dt);
    this.shake.update(dt);

    // pad contact (rising edge = a slap)
    for (const p of this.p) {
      p.flash = Math.max(0, p.flash - dt * 2.2);
      const rr = (PAD_R + 24) ** 2;
      const inside = (b) => (b.x * W - p.px) ** 2 + (b.y * H - p.py) ** 2 < rr;
      const touch = field.touches.some(inside);
      p.hot += ((touch ? 1 : field.hovers.some(inside) ? 0.4 : 0) - p.hot) * Math.min(1, dt * 12);
      p.hov = (p.hov || 0) + ((!touch && field.hovers.some(inside) ? 1 : 0) - (p.hov || 0)) * Math.min(1, dt * 10);
      p.rise = touch && !p.touching;
      p.touching = touch;
    }

    if (this.state === 'join') {
      for (const p of this.p) {
        if (p.joined) continue;
        p.hold = p.touching ? p.hold + dt : Math.max(0, p.hold - dt * 2);
        if (p.hold >= 0.8) {
          p.joined = true;
          p.hold = 0;
          sfx.play('chime', { x: p.px / W, pitch: 0.9 + p.i * 0.12 });
          this.fx.burst(p.px, p.py, { count: 60, color: p.rgb, speed: 500, life: 1, size: 26 });
          this.fx.ring(p.px, p.py, { color: p.rgb, radius: 260, life: 0.8, width: 14 });
          this.app.backdrop.splash(p.px / W, p.py / H, 1.4, 1.6);
        }
      }
      this.startBtn.enabled = this.joined.length >= 2;
      if (this.startBtn.update(dt, field, W, H)) { sfx.play('click'); this.newRound(); }
      if (m && m.drop) this.dropFx();
    } else if (this.state === 'intro') {
      for (const p of this.p) if (p.rise) this.slap(p);
      if (this.stateT > 2.4) this.go('wait');
    } else if (this.state === 'wait') {
      // fake-out flashes
      this.fakeOn = Math.max(0, this.fakeOn - dt);
      if (this.fakes.length && this.stateT > this.fakes[0]) {
        this.fakes.shift();
        this.fakeOn = 0.45;
        sfx.play('pop', { pitch: 0.7 });
        this.app.backdrop.splash(0.5, 0.5, 0.8, 2);
      }
      for (const p of this.p) if (p.rise) this.slap(p);
      if (this.stateT > this.delay && this.fakeOn <= 0) {
        if (!m) this.fire();
        else if (m.onBeat && this.goBeatSkip-- <= 0) this.fire();
        else if (this.stateT > this.delay + 4) this.fire();
      }
      if (this.state === 'wait' && Math.floor(this.stateT * 2) !== Math.floor((this.stateT - dt) * 2) && !m) sfx.play('tick', { vol: 0.25, pitch: 0.8 });
    } else if (this.state === 'go') {
      for (const p of this.p) if (p.rise) this.slap(p);
      const pending = this.joined.some((p) => p.r.must && !p.r.out && p.r.t === null);
      if (!pending || this.stateT > ROUND_MAX) this.closeRound();
    } else if (this.state === 'result') {
      if (m && m.drop) this.dropFx();
      if (this.stateT > 3.4) {
        if (this.winner) this.gameOver();
        else this.newRound();
      }
    } else if (this.state === 'over') {
      if (this.stateT < 6 && Math.random() < dt * 4) this.confetti.burst(rand(0.1, 0.9) * W, rand(0.15, 0.85) * H, 40, 700, [this.winner.rgb, '255,255,255']);
      if (m && m.drop) this.dropFx();
      this.againBtn.enabled = this.stateT > 2;
      if (this.againBtn.update(dt, field, W, H)) {
        sfx.play('click');
        for (const p of this.p) p.score = 0;
        this.winner = null;
        this.round = 0;
        this.app.backdrop.tweak({ tint: [1, 1, 1] });
        this.newRound();
      }
    }
  }

  gameOver() {
    this.go('over');
    const w = this.winner;
    sfx.play('win');
    sfx.play('cheer', { x: w.px / this.W });
    this.confetti.burst(w.px, w.py, 220, 1300, [w.rgb, '255,255,255']);
    const [r, g, b] = w.rgb.split(',').map((v) => 0.6 + (v / 255) * 0.5);
    this.app.backdrop.tweak({ tint: [r, g, b] });
    for (let k = 0; k < 4; k++) this.app.backdrop.splash(rand(0.2, 0.8), rand(0.2, 0.8), 2, 3);
  }

  dropFx() {
    for (const p of this.p) {
      this.fx.ring(p.px, p.py, { color: p.rgb, radius: 320, life: 0.7, width: 14 });
      p.flash = Math.max(p.flash, 0.6);
    }
    this.confetti.burst(this.W / 2, this.H / 2, 80, 900);
  }

  onEvent(name, e) {
    if (name === 'bounce') this.fx.ring((e.x ?? 0.5) * this.W, (e.y ?? 0.5) * this.H, { color: '255,255,255', radius: 200, life: 0.6, width: 8 });
  }

  // ------------------------------------------------------------------ drawing
  render(ctx) {
    ctx.save();
    this.shake.apply(ctx);
    this.drawDividers(ctx);
    for (const p of this.p) this.drawPad(ctx, p);
    // hover = poised over your pad: white brackets only (never the pad's own "lit" colour, so a
    // hovering hand can't be mistaken for the GO cue); only a touch slaps
    for (const p of this.p) if ((p.hov || 0) > 0.02) hoverHalo(ctx, p.px, p.py, PAD_R, p.hov * (this.state === 'wait' || this.state === 'go' ? 0.6 : 1), { rgb: '235,240,255', t: this.time });
    this.drawCentre(ctx);
    this.fx.render(ctx);
    this.confetti.render(ctx);
    for (const p of this.p) this.drawHud(ctx, p);
    ctx.restore();
  }

  drawDividers(ctx) {
    const { W, H } = this, bump = beatBump(this.app.music);
    ctx.save();
    ctx.strokeStyle = `rgba(255,255,255,${0.14 + bump * 0.2})`;
    ctx.lineWidth = 4;
    ctx.setLineDash([26, 22]);
    ctx.lineDashOffset = -this.time * 30;
    ctx.beginPath();
    ctx.moveTo(W / 2, 110); ctx.lineTo(W / 2, H / 2 - 150);
    ctx.moveTo(W / 2, H / 2 + 150); ctx.lineTo(W / 2, H - 110);
    ctx.moveTo(40, H / 2); ctx.lineTo(W / 2 - 150, H / 2);
    ctx.moveTo(W / 2 + 150, H / 2); ctx.lineTo(W - 40, H / 2);
    ctx.stroke();
    ctx.restore();
  }

  // Pad colour/state for this frame.
  padLook(p) {
    const s = this.state, r = p.r;
    if (s === 'join') return p.joined ? { rgb: p.rgb, lit: 0.55, text: 'READY' } : { rgb: p.rgb, lit: 0.12 + p.hold, text: 'HOLD TO JOIN' };
    if (!p.joined) return { rgb: '120,120,140', lit: 0.05, text: '', off: true };
    if (r && r.out) return { rgb: '255,60,60', lit: 0.25, text: 'OUT' };
    if (s === 'intro') return { rgb: p.rgb, lit: 0.15, text: p.touching ? 'HANDS OFF!' : 'GET READY' };
    if (s === 'wait') return this.fakeOn > 0 ? { rgb: FAKE_RGB, lit: 1, text: 'SLAP?' } : { rgb: p.rgb, lit: 0.12, text: 'WAIT…' };
    if (s === 'go') {
      if (r.t !== null) return { rgb: r.colour, lit: 0.6, text: r.first ? 'FIRST!' : 'DONE' };
      const col = this.variant.id === 'fake' ? GO_RGB : r.colour;
      const need = this.variant.id === 'double' && r.slaps === 1 ? 'AGAIN!' : 'SLAP!';
      return { rgb: col, lit: 1, text: this.variant.id === 'colour' ? (r.must ? 'MATCH?' : 'MATCH?') : need };
    }
    if (s === 'result' || s === 'over') {
      if (r && r.drink) return { rgb: '255,90,60', lit: 0.8, text: 'DRINK!' };
      if (!r || r.t === null) return { rgb: p.rgb, lit: 0.3, text: r && !r.must ? 'SAFE' : '' };
      const rank = this.p.filter((q) => q.r && q.r.t !== null && q.r.t < r.t).length;
      return { rgb: p.rgb, lit: 0.45, text: ['1ST', '2ND', '3RD', '4TH'][rank] };
    }
    return { rgb: p.rgb, lit: 0.2, text: '' };
  }

  drawPad(ctx, p) {
    const L = this.padLook(p), t = this.time, bump = beatBump(this.app.music);
    const lit = clamp(L.lit + p.flash * 0.5, 0, 1);
    const R = PAD_R * (1 + p.hot * 0.04 + p.flash * 0.08 + (this.state === 'wait' || this.state === 'go' ? 0 : bump * 0.06));
    ctx.save();
    shade(ctx, p.px, p.py, R * 3.4, R * 3.4, 0.75);
    if (!L.off) {
      ctx.globalCompositeOperation = 'lighter';
      const g = R * (2.4 + lit * 2.2);
      ctx.globalAlpha = 0.2 + lit * 0.7;
      ctx.drawImage(glowSprite(L.rgb, 128), p.px - g / 2, p.py - g / 2, g, g);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    }
    const grd = ctx.createRadialGradient(p.px, p.py, R * 0.1, p.px, p.py, R);
    grd.addColorStop(0, lit > 0.9 ? 'rgba(255,255,255,0.95)' : `rgba(${L.rgb},${0.15 + lit * 0.6})`);
    grd.addColorStop(0.6, `rgba(${L.rgb},${0.12 + lit * 0.55})`);
    grd.addColorStop(1, `rgba(${L.rgb},${0.08 + lit * 0.3})`);
    ctx.fillStyle = 'rgba(4,6,14,0.85)';
    ctx.beginPath(); ctx.arc(p.px, p.py, R, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = grd;
    ctx.fill();
    ctx.lineWidth = 10;
    ctx.strokeStyle = `rgba(${L.rgb},${L.off ? 0.25 : 0.7 + 0.3 * lit})`;
    ctx.stroke();
    // join hold progress / rotating dashes
    if (this.state === 'join' && !p.joined && p.hold > 0) {
      ctx.lineWidth = 14;
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#fff';
      ctx.beginPath();
      ctx.arc(p.px, p.py, R + 20, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp(p.hold / 0.8, 0, 1));
      ctx.stroke();
    } else if (!L.off) {
      ctx.setLineDash([20, 18]);
      ctx.lineDashOffset = -t * (this.state === 'wait' ? 90 : 35);
      ctx.lineWidth = 4;
      ctx.strokeStyle = `rgba(${L.rgb},0.55)`;
      ctx.beginPath(); ctx.arc(p.px, p.py, R + 20, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
    if (L.text) face(ctx, p.px, p.py, p.rot, (c) => label(c, L.text, 0, 0, { size: L.text.length > 8 ? 30 : 44, color: lit > 0.9 ? '#111' : '#fff', outline: lit > 0.9 ? 0 : 0.16, glow: lit > 0.9 ? null : `rgb(${L.rgb})` }));
  }

  // Name, score pips and the round message in each player's own orientation.
  drawHud(ctx, p) {
    if (!p.joined && this.state !== 'join') return;
    face(ctx, p.cx, p.cy, p.rot, (c) => {
      const pipsX = p.i === 0 || p.i === 2 ? -340 : 340;
      label(c, p.name, pipsX, -35, { size: 46, color: p.hex, glow: p.hex, alpha: p.joined ? 1 : 0.55 });
      if (p.joined) {
        for (let k = 0; k < WIN; k++) {
          const x = pipsX - 64 + k * 32, on = k < p.score;
          c.fillStyle = on ? p.hex : 'rgba(255,255,255,0.12)';
          c.strokeStyle = p.hex;
          c.lineWidth = 3;
          c.beginPath(); c.arc(x, 25, 12, 0, Math.PI * 2); c.fill(); c.stroke();
        }
      }
      const r = p.r;
      if (!r) return;
      if (r.msg && this.state !== 'over') {
        const bad = r.msg.includes('−');
        label(c, r.msg, 0, -180, { size: 40, color: bad ? '#ff6b6b' : '#fff', glow: bad ? '#ff2d2d' : p.hex });
      }
      let line = '', col = '#fff', glow = null;
      if (this.state === 'over') { line = p === this.winner ? 'WINNER!' : 'DRINK!'; col = p === this.winner ? '#fff' : '#ffb36b'; glow = p === this.winner ? p.hex : '#ff7a1a'; }
      else if ((this.state === 'go' || this.state === 'result') && r.t !== null) line = `${r.t.toFixed(3)} s`;
      else if (this.state === 'result' && r.drink) { line = 'TOO SLOW'; col = '#ffb36b'; }
      if (line) label(c, line, pipsX, 85, { size: 38, color: col, glow });
    });
  }

  drawCentre(ctx) {
    const { W, H } = this, cx = W / 2, cy = H / 2, t = this.time, bump = beatBump(this.app.music);
    const words = (title, sub, col = '#fff', glow = '#9fd0ff') => {
      for (const rot of [0, Math.PI]) face(ctx, cx, cy, rot, (c) => {
        label(c, title, 0, 150, { size: 46, color: col, glow });
        if (sub) label(c, sub, 0, 200, { size: 28, weight: 800, color: '#e6eeff' });
      });
    };
    shade(ctx, cx, cy, 520, 520, 0.7);
    if (this.state === 'join') {
      const n = this.joined.length;
      words('REACTION SLAM', n < 2 ? 'hold your pad to join · 2–4 players' : `${n} players · slap START`, '#fff', '#ff6bd0');
      if (n >= 2) drawBtn(ctx, this.startBtn, 'START', { rgb: '255,215,90', rot: 0, t, size: 0.3 });
      else this.orb(ctx, '150,170,220', 0.3 + bump * 0.3, 70);
      if (n >= 2) face(ctx, cx, cy, Math.PI, (c) => label(c, 'START', 0, 0, { size: 30, color: '#fff', glow: '#ffd75a' }));
      return;
    }
    if (this.state === 'over') {
      const w = this.winner;
      words(`${w.name} WINS!`, 'everyone else drinks', w.hex, w.hex);
      drawBtn(ctx, this.againBtn, ['HOLD TO', 'REPLAY'], { rgb: w.rgb, rot: 0, t, size: 0.25 });
      face(ctx, cx, cy, Math.PI, (c) => { label(c, 'HOLD TO', 0, -15, { size: 28, color: '#fff' }); label(c, 'REPLAY', 0, 15, { size: 28, color: '#fff' }); });
      return;
    }
    const v = this.variant;
    if (this.state === 'intro') {
      const k = clamp(this.stateT * 3, 0, 1);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(0.6 + 0.4 * k, 0.6 + 0.4 * k);
      ctx.translate(-cx, -cy);
      words(`ROUND ${this.round}: ${v.title}`, v.rule, '#fff', '#ff6bd0');
      ctx.restore();
      this.orb(ctx, '255,255,255', 0.35, 80);
      for (const rot of [0, Math.PI]) face(ctx, cx, cy, rot, (c) => label(c, String(Math.max(1, 3 - Math.floor(this.stateT / 0.8))), 0, 0, { size: 60, color: '#fff' }));
    } else if (this.state === 'wait') {
      words('WAIT FOR IT…', v.rule, '#fff', '#ff6bd0');
      this.orb(ctx, this.fakeOn > 0 ? FAKE_RGB : '120,140,200', this.fakeOn > 0 ? 1 : 0.25 + 0.15 * Math.sin(t * 9), 80);
    } else if (this.state === 'go') {
      const col = this.target || GO_RGB;
      words(this.target ? 'MATCH THIS COLOUR!' : 'SLAP!', v.title, '#fff', `rgb(${col})`);
      this.orb(ctx, col, 1, 95);
    } else if (this.state === 'result') {
      const drinkers = this.joined.filter((p) => p.r.drink).map((p) => p.name);
      words(drinkers.length ? `${drinkers.join(' + ')} DRINK${drinkers.length > 1 ? '' : 'S'}!` : 'NO DRINKS!', this.winner ? `${this.winner.name} reaches ${WIN}!` : `first to ${WIN} wins`, '#ffd28a', '#ff8a3c');
      this.orb(ctx, '255,140,60', 0.4 + bump * 0.4, 70);
    }
  }

  orb(ctx, rgb, lit, r) {
    const { W, H } = this, cx = W / 2, cy = H / 2;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const g = r * (3 + lit * 3);
    ctx.globalAlpha = 0.25 + lit * 0.6;
    ctx.drawImage(glowSprite(rgb, 128), cx - g / 2, cy - g / 2, g, g);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = `rgba(${rgb},${0.25 + lit * 0.7})`;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = `rgb(${rgb})`;
    ctx.stroke();
    ctx.restore();
  }
}
