// SPIN THE SNOWFLAKE
// A giant glowing snowflake spinner in the middle of the island, ringed by twelve drinking-game
// prompts. Touch and hold the snowflake to wind it up, then let go (or swipe across it) to spin.
// It slows down with sparkle trails and ticks past each peg, lands on a prompt, and the pointer
// keeps going as a beam of light out to the table edge - so it also picks who's next.
// Two states: a hand HOVERING over the snowflake shows a ghost of the flick - a faint copy of the
// flake already turning the way the hand is circling, with a curved arrow round the rim (faster
// hand, longer arrow). TOUCHING winds it up and letting go spins it for real.
// Hybrid look: photo-real frosty slate flagstones with warm string lights, under a cool dark veil.

import { sfx } from '../sfx.js';
import { Sparkles, glowSprite, clamp, rand } from '../fx.js';
import {
  PressTarget, circleHit, fitText, drawLines, bothSides, roundRect, snowflakePath, wrapText,
  shade as halo, Motes, easeOutBack, ICE, GOLD,
} from './party-common.js';
import { Hands } from './hands.js';

const SECTORS = [
  { name: 'Take a sip', label: ['Take a', 'sip'], desc: 'Bottoms up, just a little one.' },
  { name: 'Give 2 sips', label: ['Give', '2 sips'], desc: 'Hand out 2 sips to anyone at the table.' },
  { name: 'Waterfall', label: ['Water-', 'fall'], desc: 'You start drinking, everyone follows. Nobody stops until the person before them stops!' },
  { name: 'Make a rule', label: ['Make a', 'rule'], desc: 'Invent a rule for the game. Anyone who breaks it drinks.' },
  { name: 'Categories', label: ['Cate-', 'gories'], desc: 'Pick a category and go around. First to blank drinks.' },
  { name: 'Everyone drinks', label: ['Everyone', 'drinks'], desc: 'Cheers, all of you!' },
  { name: 'Toast someone', label: ['Toast', 'someone'], desc: 'Raise a glass and give someone here a toast.' },
  { name: 'Truth or drink', label: ['Truth', 'or drink'], desc: 'The table asks you a question. Answer it, or drink.' },
  { name: "Skip! You're safe", label: ['Skip!', "You're safe"], desc: 'No drink for you this round. Enjoy it.' },
  { name: 'Drink buddy', label: ['Drink', 'buddy'], desc: 'Pick a buddy. Whenever you drink, they drink too.' },
  { name: 'Rhyme time', label: ['Rhyme', 'time'], desc: 'Say a word, then go around rhyming. First to fail drinks.' },
  { name: 'Double down: 2 sips', label: ['Double down', '2 sips'], desc: 'Take 2 sips. No arguments.' },
];
const N = SECTORS.length;
const SEG = (Math.PI * 2) / N;
const FILLS = ['#7d1426', '#0f5c3c', '#163777'];
const R_IN = 300, R_OUT = 458, R_FLAKE = 255;
const TAU = Math.PI * 2;
const wrapAng = (a) => ((a % TAU) + TAU) % TAU;
const diffAng = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export default class SpinnerScene {
  static id = 'spinner';
  static touchFx = 'touch'; // touch FX layer: trails + ripples, no cup glow (cups / table are game pieces)
  static title = 'Spin the Snowflake';
  static kind = 'game';
  static backdrop = { image: 'bg-snowfield.jpg', fx: 'still', dim: 0.75, snow: 0.3, vignette: 0.4, veil: 0.35, atmos: [0.06, 0.08, 0.14], edgeFrost: 0.6 };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.cx = this.W / 2;
    this.cy = this.H / 2;
    this.bg = this._makeBg();
    this.ring = this._makeRing();
    this.flake = this._makeFlake();
    this.fx = new Sparkles();
    this.motes = new Motes(this.W, this.H, 40);
    this.sprIce = glowSprite(ICE);
    this.sprGold = glowSprite(GOLD);
    this.target = new PressTarget(circleHit(this.cx, this.cy, R_FLAKE + 30), 0.6);
    this.time = 0;
    this.hands = new Hands();
    this.ghost = { k: 0, dir: 1, v: 0 };
    this.reset();
  }

  reset() {
    this.state = 'idle'; // idle | wind | spin | result
    this.angle = -Math.PI / 2 + SEG * 0.5 + Math.random() * 0.2;
    this.omega = 0;
    this.dir = 1;
    this.angVel = 0;
    this.lastTouchAng = null;
    this.flex = 0;
    this.pegFlash = new Float32Array(N);
    this.lastIdx = this.sectorAt(this.angle);
    this.result = null;
    this.resultT = 0;
  }

  sectorAt(a) { return Math.floor(wrapAng(a) / SEG) % N; }

  // --------------------------------------------------------------------------------- update

  update(dt, field) {
    this.time += dt;
    const { cx, cy } = this;
    this.hands.update(dt, field, this.W, this.H);
    this.updateGhost(dt);
    this.target.enabled = this.state === 'idle' || (this.state === 'result' && this.resultT > 1.2);
    if (this.target.update(dt, field, this.W, this.H)) {
      this.state = 'wind';
      this.windT = 0;
      this.angVel = 0;
      this.lastTouchAng = null;
      this.result = null;
      this.fx.ring(cx, cy, { color: ICE, radius: R_FLAKE + 40, life: 0.5, width: 8 });
      sfx.play('click');
    }

    if (this.state === 'wind') {
      this.windT += dt;
      const w = this.target.where;
      if (w) {
        const a = Math.atan2(w.y - cy, w.x - cx);
        if (this.lastTouchAng !== null && dt > 0) this.angVel += (diffAng(a - this.lastTouchAng) / dt - this.angVel) * 0.35;
        this.lastTouchAng = a;
      }
      if (Math.abs(this.angVel) > 1.5) this.dir = Math.sign(this.angVel);
      const want = this.dir * Math.min(22, 3 + this.windT * 12);
      this.omega += (want - this.omega) * Math.min(1, dt * 4);
      if (!this.target.held || this.windT > 1.6) {
        const mag = Math.max(Math.abs(this.omega), 11, Math.min(30, Math.abs(this.angVel) * 1.6));
        this.omega = this.dir * mag * rand(0.85, 1.2);
        this.state = 'spin';
        this.app.backdrop?.splash(0.5, 0.5, 1, 2);
        sfx.play('whoosh', { vol: 0.7 });
      }
    } else if (this.state === 'spin') {
      const s = Math.sign(this.omega);
      const mag = Math.max(0, Math.abs(this.omega) - (0.3 * Math.abs(this.omega) + 0.9) * dt);
      this.omega = s * mag;
      if (mag < 0.04) { this.omega = 0; this.land(); }
    }

    this.angle += this.omega * dt;

    // Ticks: pointer flexes and the peg flashes each time we pass a divider.
    const idx = this.sectorAt(this.angle);
    if (idx !== this.lastIdx) {
      const peg = this.omega >= 0 ? idx : this.lastIdx;
      this.pegFlash[peg] = 1;
      this.flex = Math.min(1, 0.4 + Math.abs(this.omega) * 0.05);
      sfx.play('tick', { x: 0.5 + Math.cos(peg * SEG) * 0.25, vol: 0.35 + Math.min(0.4, Math.abs(this.omega) * 0.02), pitch: 0.9 + Math.random() * 0.2 });
      const pa = peg * SEG;
      if (Math.abs(this.omega) < 14) this.fx.burst(cx + Math.cos(pa) * R_IN, cy + Math.sin(pa) * R_IN, { count: 4, color: GOLD, speed: 120, size: 14, life: 0.4 });
      this.lastIdx = idx;
    }
    this.flex = Math.max(0, this.flex - dt * 6);
    for (let i = 0; i < N; i++) this.pegFlash[i] = Math.max(0, this.pegFlash[i] - dt * 3);

    // Sparkle trails off the snowflake's arm tips while it turns.
    const sp = Math.abs(this.omega);
    if (sp > 2) {
      for (let k = 0; k < 6; k++) {
        if (Math.random() > sp / 30) continue;
        const a = this.angle + (k / 6) * TAU;
        this.fx.burst(cx + Math.cos(a) * R_FLAKE * 0.95, cy + Math.sin(a) * R_FLAKE * 0.95, { count: 1, color: k % 2 ? ICE : GOLD, speed: 40, size: 16, life: 0.6 });
      }
    }

    if (this.state === 'result') this.resultT += dt;
    this.fx.update(dt);
    this.motes.update(dt);
  }

  // Hover preview: which way (and how hard) a flick from the hovering hand would spin the flake.
  updateGhost(dt) {
    const g = this.ghost, { cx, cy } = this;
    const ready = this.state === 'idle' || (this.state === 'result' && this.resultT > 1.2);
    let h = null;
    for (const q of this.hands.list) if (q.state === 'hover' && Math.hypot(q.x - cx, q.y - cy) < R_FLAKE + 90) { h = q; break; }
    g.k += ((h && ready ? 1 : 0) - g.k) * Math.min(1, dt * 6);
    if (!h) return;
    const dx = h.x - cx, dy = h.y - cy, d = Math.hypot(dx, dy) || 1;
    const vt = (dx * h.vy - dy * h.vx) / d; // tangential speed, + = clockwise on screen
    if (Math.abs(vt) > 80) g.dir = Math.sign(vt);
    g.v += (clamp(Math.abs(vt) / 1400, 0, 1) - g.v) * Math.min(1, dt * 5);
  }

  renderGhost(ctx) {
    const g = this.ghost, { cx, cy } = this;
    if (g.k < 0.02) return;
    const lead = g.dir * (0.18 + 0.5 * g.v + 0.06 * Math.sin(this.time * 4)) * g.k;
    ctx.save();
    ctx.globalAlpha = 0.3 * g.k;
    ctx.translate(cx, cy);
    ctx.rotate(this.angle + lead);
    ctx.scale(1.03, 1.03);
    ctx.drawImage(this.flake, -this.flake.width / 2, -this.flake.height / 2);
    ctx.restore();
    // curved arrow round the rim from the pointer, the way it would go
    const r = R_OUT + 34, a0 = this.angle, sweep = g.dir * (0.5 + 1.6 * g.v) * g.k;
    ctx.save();
    ctx.globalAlpha = g.k;
    ctx.strokeStyle = `rgba(${GOLD},0.9)`;
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.setLineDash([18, 14]);
    ctx.lineDashOffset = -this.time * 70 * g.dir;
    ctx.beginPath();
    ctx.arc(cx, cy, r, a0, a0 + sweep, sweep < 0);
    ctx.stroke();
    ctx.setLineDash([]);
    const ae = a0 + sweep, ex = cx + Math.cos(ae) * r, ey = cy + Math.sin(ae) * r;
    const tx = -Math.sin(ae) * g.dir, ty = Math.cos(ae) * g.dir; // tangent
    const nx = Math.cos(ae), ny = Math.sin(ae);
    ctx.fillStyle = `rgba(${GOLD},1)`;
    ctx.beginPath();
    ctx.moveTo(ex + tx * 26, ey + ty * 26);
    ctx.lineTo(ex - tx * 8 + nx * 20, ey - ty * 8 + ny * 20);
    ctx.lineTo(ex - tx * 8 - nx * 20, ey - ty * 8 - ny * 20);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  land() {
    this.state = 'result';
    this.resultT = 0;
    const i = this.sectorAt(this.angle);
    this.result = SECTORS[i];
    this.resultIdx = i;
    const { cx, cy } = this;
    const mid = (i + 0.5) * SEG, rm = (R_IN + R_OUT) / 2;
    this.fx.burst(cx + Math.cos(mid) * rm, cy + Math.sin(mid) * rm, { count: 70, color: GOLD, speed: 420, size: 26 });
    this.fx.burst(cx, cy, { count: 90, color: ICE, speed: 600, size: 26, life: 1.4 });
    this.fx.ring(cx, cy, { color: GOLD, radius: 560, width: 16, life: 1.1 });
    const e = this.beamEnd();
    this.fx.burst(e.x, e.y, { count: 50, color: '255,250,230', speed: 320, size: 24 });
    this.fx.ring(e.x, e.y, { color: GOLD, radius: 160, width: 8, life: 0.8 });
    const bd = this.app.backdrop;
    bd?.splash(0.5, 0.5, 1.4, 3);
    sfx.play('chime');
    sfx.play('sparkle', { x: e.x / this.W });
    if (this.result.name.startsWith('Everyone') || this.result.name === 'Waterfall') sfx.play('cheer', { vol: 0.6 });
    bd?.splash(e.x / this.W, e.y / this.H, 1.4, 1.5);
  }

  // Where the pointer's ray meets the table edge.
  beamEnd() {
    const dx = Math.cos(this.angle), dy = Math.sin(this.angle), m = 46;
    let t = Infinity;
    if (dx > 1e-6) t = Math.min(t, (this.W - m - this.cx) / dx);
    if (dx < -1e-6) t = Math.min(t, (m - this.cx) / dx);
    if (dy > 1e-6) t = Math.min(t, (this.H - m - this.cy) / dy);
    if (dy < -1e-6) t = Math.min(t, (m - this.cy) / dy);
    return { x: this.cx + dx * t, y: this.cy + dy * t, t };
  }

  onEvent(name) {
    if (name === 'bounce' && this.state === 'idle') this.fx.ring(this.cx, this.cy, { color: ICE, radius: 520, width: 12 });
  }

  // ------------------------------------------------------------------------- pre-rendering

  // Static translucent layer over the photo: a dark pool under the wheel and the side panels.
  _makeBg() {
    const c = document.createElement('canvas');
    c.width = this.W;
    c.height = this.H;
    const g = c.getContext('2d');
    halo(g, this.cx, this.cy, (R_OUT + 150) * 2, (R_OUT + 150) * 2, 0.75);
    for (const px of [265, this.W - 265]) {
      halo(g, px, this.cy, 620, this.H + 120, 0.55);
      roundRect(g, px - 205, 70, 410, this.H - 140, 30);
      g.fillStyle = 'rgba(4,10,28,0.72)';
      g.fill();
    }
    return c;
  }

  _makeRing() {
    const S = (R_OUT + 40) * 2;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    const o = S / 2;
    g.translate(o, o);
    // outer glow
    g.save();
    g.shadowColor = `rgba(${ICE},0.9)`;
    g.shadowBlur = 30;
    g.strokeStyle = `rgba(${ICE},0.9)`;
    g.lineWidth = 6;
    g.beginPath();
    g.arc(0, 0, R_OUT + 4, 0, TAU);
    g.stroke();
    g.restore();
    for (let i = 0; i < N; i++) {
      const a0 = i * SEG, a1 = a0 + SEG, mid = a0 + SEG / 2;
      const grd = g.createRadialGradient(0, 0, R_IN, 0, 0, R_OUT);
      const base = FILLS[i % 3];
      grd.addColorStop(0, base);
      grd.addColorStop(1, shade(base, 0.55));
      g.fillStyle = grd;
      g.beginPath();
      g.arc(0, 0, R_OUT, a0, a1);
      g.arc(0, 0, R_IN, a1, a0, true);
      g.closePath();
      g.fill();
      // little snowflake ornament near the outer rim
      g.save();
      g.translate(Math.cos(mid) * (R_OUT - 22), Math.sin(mid) * (R_OUT - 22));
      g.rotate(mid);
      g.strokeStyle = 'rgba(255,255,255,0.35)';
      g.lineWidth = 2;
      snowflakePath(g, 10, 0);
      g.stroke();
      g.restore();
      // label, tangent to the ring, letter-tops toward the centre
      g.save();
      const rm = (R_IN + R_OUT) / 2 - 8;
      g.translate(Math.cos(mid) * rm, Math.sin(mid) * rm);
      g.rotate(mid - Math.PI / 2);
      const s = SECTORS[i];
      let size = 34;
      g.font = `bold ${size}px system-ui, sans-serif`;
      while (size > 22 && Math.max(...s.label.map((l) => g.measureText(l).width)) > 185) { size -= 1; g.font = `bold ${size}px system-ui, sans-serif`; }
      drawLines(g, s.label, size * 1.1, { color: '#fff', glow: 'rgba(0,0,0,0.9)', blur: 8 });
      g.restore();
    }
    // gold dividers and rims
    g.strokeStyle = `rgb(${GOLD})`;
    g.lineWidth = 4;
    for (let i = 0; i < N; i++) {
      const a = i * SEG;
      g.beginPath();
      g.moveTo(Math.cos(a) * R_IN, Math.sin(a) * R_IN);
      g.lineTo(Math.cos(a) * R_OUT, Math.sin(a) * R_OUT);
      g.stroke();
    }
    g.lineWidth = 5;
    for (const r of [R_IN, R_OUT]) { g.beginPath(); g.arc(0, 0, r, 0, TAU); g.stroke(); }
    // enamel depth: inner shadow at the hub edge, lit bevel along the outer rim
    const inner = g.createRadialGradient(0, 0, R_IN, 0, 0, R_IN + 40);
    inner.addColorStop(0, 'rgba(0,0,0,0.45)');
    inner.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = inner;
    g.beginPath();
    g.arc(0, 0, R_IN + 40, 0, TAU);
    g.arc(0, 0, R_IN, TAU, 0, true);
    g.fill();
    const bev = g.createLinearGradient(-R_OUT, -R_OUT, R_OUT, R_OUT);
    bev.addColorStop(0, 'rgba(255,245,210,0.95)');
    bev.addColorStop(0.5, 'rgba(255,215,140,0.25)');
    bev.addColorStop(1, 'rgba(80,50,10,0.9)');
    g.strokeStyle = bev;
    g.lineWidth = 3;
    g.beginPath();
    g.arc(0, 0, R_OUT - 3, 0, TAU);
    g.stroke();
    const sheen = g.createLinearGradient(-R_OUT, -R_OUT, R_OUT * 0.2, R_OUT * 0.2);
    sheen.addColorStop(0, 'rgba(255,255,255,0.14)');
    sheen.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = sheen;
    g.beginPath();
    g.arc(0, 0, R_OUT, 0, TAU);
    g.arc(0, 0, R_IN, TAU, 0, true);
    g.fill();
    return c;
  }

  _makeFlake() {
    const S = (R_FLAKE + 40) * 2;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    g.translate(S / 2, S / 2);
    // frosted disc behind
    const grd = g.createRadialGradient(0, 0, 0, 0, 0, R_FLAKE + 20);
    grd.addColorStop(0, 'rgba(60,120,200,0.45)');
    grd.addColorStop(0.7, 'rgba(20,50,110,0.35)');
    grd.addColorStop(1, 'rgba(10,25,60,0)');
    g.fillStyle = grd;
    g.beginPath();
    g.arc(0, 0, R_FLAKE + 20, 0, TAU);
    g.fill();
    g.lineCap = 'round';
    g.lineJoin = 'round';
    const passes = [[`rgba(${ICE},0.35)`, 26, 30], [`rgba(${ICE},0.9)`, 13, 16], ['#ffffff', 5, 0]];
    for (const [col, lw, blur] of passes) {
      g.save();
      g.strokeStyle = col;
      g.lineWidth = lw;
      g.shadowColor = `rgba(${ICE},1)`;
      g.shadowBlur = blur;
      snowflakePath(g, R_FLAKE, 1);
      g.stroke();
      // inner hexagon and secondary small flake
      g.beginPath();
      for (let k = 0; k <= 6; k++) {
        const a = (k / 6) * TAU + Math.PI / 6;
        g.lineTo(Math.cos(a) * 70, Math.sin(a) * 70);
      }
      g.stroke();
      g.rotate(Math.PI / 6);
      snowflakePath(g, R_FLAKE * 0.45, 0);
      g.stroke();
      g.restore();
    }
    // jewels at the arm tips
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * TAU;
      g.save();
      g.translate(Math.cos(a) * R_FLAKE, Math.sin(a) * R_FLAKE);
      g.shadowColor = `rgba(${GOLD},1)`;
      g.shadowBlur = 18;
      g.fillStyle = `rgb(${GOLD})`;
      g.beginPath();
      g.arc(0, 0, 10, 0, TAU);
      g.fill();
      g.restore();
    }
    return c;
  }

  // ------------------------------------------------------------------------------ rendering

  render(ctx) {
    const { cx, cy } = this;
    ctx.drawImage(this.bg, 0, 0);
    this.motes.render(ctx, this.sprIce, this.sprGold, 0.5);
    this.renderPanelFrames(ctx);
    ctx.drawImage(this.ring, cx - this.ring.width / 2, cy - this.ring.height / 2);

    // highlighted winning sector
    if (this.state === 'result') {
      const i = this.resultIdx, a0 = i * SEG;
      const p = 0.5 + 0.5 * Math.sin(this.time * 6);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(${GOLD},${0.18 + p * 0.22})`;
      ctx.beginPath();
      ctx.arc(cx, cy, R_OUT, a0, a0 + SEG);
      ctx.arc(cx, cy, R_IN, a0 + SEG, a0, true);
      ctx.closePath();
      ctx.fill();
      ctx.shadowColor = `rgba(${GOLD},1)`;
      ctx.shadowBlur = 30;
      ctx.strokeStyle = `rgba(255,240,200,${0.7 + p * 0.3})`;
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.restore();
      this.renderBeam(ctx);
    }

    // pegs
    ctx.save();
    for (let i = 0; i < N; i++) {
      const a = i * SEG, f = this.pegFlash[i];
      const x = cx + Math.cos(a) * R_IN, y = cy + Math.sin(a) * R_IN;
      if (f > 0.02) { ctx.globalCompositeOperation = 'lighter'; ctx.drawImage(this.sprGold, x - 30 * f - 10, y - 30 * f - 10, 60 * f + 20, 60 * f + 20); ctx.globalCompositeOperation = 'source-over'; }
      ctx.fillStyle = f > 0.3 ? '#fff' : `rgb(${GOLD})`;
      ctx.beginPath();
      ctx.arc(x, y, 9, 0, TAU);
      ctx.fill();
    }
    ctx.restore();

    this.renderGhost(ctx);
    // the snowflake + glow
    const hot = this.target.hot;
    const breathe = 0.5 + 0.5 * Math.sin(this.time * 2);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.25 + breathe * 0.15 + hot * 0.3 + Math.min(0.3, Math.abs(this.omega) * 0.015);
    ctx.drawImage(glowSprite(ICE, 128), cx - 340, cy - 340, 680, 680);
    ctx.restore();
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(this.angle);
    const sc = 1 + hot * 0.03;
    ctx.scale(sc, sc);
    ctx.drawImage(this.flake, -this.flake.width / 2, -this.flake.height / 2);
    ctx.restore();
    this.renderPointer(ctx);
    this.renderPanelText(ctx);
    this.fx.render(ctx);
    if (this.state === 'result') this.renderAnnouncement(ctx);
    else if (this.state === 'idle') this.renderIdleHint(ctx);
  }

  renderPointer(ctx) {
    const { cx, cy } = this;
    const sgn = this.omega >= 0 ? 1 : -1;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(this.angle - sgn * this.flex * 0.12);
    ctx.shadowColor = `rgba(${GOLD},1)`;
    ctx.shadowBlur = 24;
    const grd = ctx.createLinearGradient(0, 0, R_IN + 40, 0);
    grd.addColorStop(0, '#b8862b');
    grd.addColorStop(0.6, '#ffd77a');
    grd.addColorStop(1, '#fff6d8');
    ctx.fillStyle = grd;
    ctx.beginPath();
    ctx.moveTo(-40, -16);
    ctx.lineTo(R_IN - 40, -12);
    ctx.lineTo(R_IN - 40, -28);
    ctx.lineTo(R_IN + 42, 0);
    ctx.lineTo(R_IN - 40, 28);
    ctx.lineTo(R_IN - 40, 12);
    ctx.lineTo(-40, 16);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(90,50,0,0.6)';
    ctx.lineWidth = 2;
    ctx.stroke();
    // hub
    ctx.fillStyle = '#fff6d8';
    ctx.shadowColor = `rgba(${GOLD},1)`;
    ctx.shadowBlur = 20;
    ctx.beginPath();
    ctx.arc(0, 0, 34, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#b8862b';
    ctx.beginPath();
    ctx.arc(0, 0, 18, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  renderBeam(ctx) {
    const { cx, cy } = this;
    const e = this.beamEnd();
    const dx = Math.cos(this.angle), dy = Math.sin(this.angle);
    const grow = clamp(this.resultT / 0.5, 0, 1);
    const sx = cx + dx * (R_OUT + 6), sy = cy + dy * (R_OUT + 6);
    const len = Math.max(0, e.t - R_OUT - 6) * grow;
    if (len < 2) return;
    const ex = sx + dx * len, ey = sy + dy * len;
    const p = 0.5 + 0.5 * Math.sin(this.time * 5);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (const [w, a] of [[46, 0.12], [22, 0.3], [8, 0.9]]) {
      ctx.strokeStyle = `rgba(255,225,150,${a * (0.8 + p * 0.2)})`;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(ex, ey);
      ctx.stroke();
    }
    // light pulses travelling outward
    for (let k = 0; k < 4; k++) {
      const f = (this.time * 0.8 + k / 4) % 1;
      const s = 44;
      ctx.drawImage(this.sprGold, sx + dx * len * f - s / 2, sy + dy * len * f - s / 2, s, s);
    }
    if (grow >= 1) {
      const s = 160 + p * 40;
      ctx.drawImage(glowSprite('255,235,180', 128), e.x - s / 2, e.y - s / 2, s, s);
    }
    ctx.restore();
    if (grow >= 1) {
      // "YOU'RE NEXT" facing the person at that edge
      ctx.save();
      ctx.translate(e.x - dx * 70, e.y - dy * 70);
      const a = this.angle - Math.PI / 2;
      ctx.rotate(a);
      ctx.font = 'bold 32px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#fff';
      ctx.shadowColor = `rgba(${GOLD},1)`;
      ctx.shadowBlur = 16;
      ctx.fillText("YOU'RE UP!", 0, 0);
      ctx.restore();
    }
  }

  renderAnnouncement(ctx) {
    const t = this.resultT;
    const fade = t < 2.6 ? 1 : clamp(1 - (t - 2.6) / 0.5, 0, 1);
    if (fade <= 0) return;
    const { cx, cy } = this;
    const k = easeOutBack(clamp(t / 0.45, 0, 1));
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.fillStyle = 'rgba(3,8,22,0.82)';
    ctx.beginPath();
    ctx.arc(cx, cy, (R_IN - 10) * k, 0, TAU);
    ctx.fill();
    ctx.translate(cx, cy);
    ctx.scale(k, k);
    const name = this.result.name;
    const fit = fitText(ctx, name, 520, 140, { max: 64, min: 34, family: "Georgia, 'Times New Roman', serif" });
    bothSides(ctx, 0, 0, 85, (g) => drawLines(g, fit.lines, fit.lh, { font: fit.font, color: '#fff', glow: `rgba(${GOLD},1)`, blur: 26 }));
    ctx.restore();
  }

  renderIdleHint(ctx) {
    const p = 0.5 + 0.5 * Math.sin(this.time * 2.5);
    ctx.save();
    ctx.globalAlpha = 0.65 + p * 0.35;
    bothSides(ctx, this.cx, this.cy, 92, (g) => {
      g.font = 'bold 30px system-ui, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = '#fff';
      g.shadowColor = 'rgba(0,0,0,0.9)';
      g.shadowBlur = 10;
      g.fillText(this.ghost.k > 0.5 ? 'TOUCH, HOLD & LET GO' : 'HOLD & LET GO', 0, 0);
    });
    ctx.restore();
  }

  // Side panels: what to do now, or the full rule for the result. Each panel has a copy for each side.
  renderPanelFrames(ctx) {
    const res = this.state === 'result' && this.resultT > 0.3;
    for (const px of [265, this.W - 265]) {
      ctx.save();
      roundRect(ctx, px - 205, 70, 410, this.H - 140, 30);
      ctx.strokeStyle = res ? `rgba(${GOLD},0.9)` : `rgba(${ICE},0.45)`;
      ctx.lineWidth = res ? 4 : 2;
      if (res) { ctx.shadowColor = `rgba(${GOLD},1)`; ctx.shadowBlur = 24; }
      ctx.stroke();
      ctx.restore();
    }
  }

  renderPanelText(ctx) {
    const res = this.state === 'result' && this.resultT > 0.3 ? this.result : null;
    for (const px of [265, this.W - 265]) {
      bothSides(ctx, px, this.cy, 205, (g) => {
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        if (res) {
          const fit = fitText(g, res.name, 360, 120, { max: 52, min: 30, family: "Georgia, 'Times New Roman', serif" });
          g.save();
          g.translate(0, -70);
          drawLines(g, fit.lines, fit.lh, { font: fit.font, color: `rgb(${GOLD})`, glow: `rgba(${GOLD},0.8)`, blur: 16 });
          g.restore();
          g.font = '600 26px system-ui, sans-serif';
          const lines = wrapText(g, res.desc, 350);
          g.save();
          g.translate(0, 45);
          drawLines(g, lines, 32, { color: '#e8f4ff' });
          g.restore();
        } else {
          g.font = "bold 40px Georgia, 'Times New Roman', serif";
          g.fillStyle = `rgb(${ICE})`;
          g.shadowColor = `rgba(${ICE},0.9)`;
          g.shadowBlur = 16;
          g.fillText('Spin the', 0, -80);
          g.fillText('Snowflake', 0, -34);
          g.shadowBlur = 0;
          g.font = '600 25px system-ui, sans-serif';
          g.fillStyle = '#e8f4ff';
          const msg = this.state === 'idle' ? 'Touch & hold the snowflake, then let go. Or swipe it!' : 'Round and round it goes...';
          drawLinesAt(g, wrapText(g, msg, 340), 32, 40);
          g.fillStyle = `rgba(${GOLD},0.9)`;
          g.fillText('The beam picks who goes!', 0, 120);
        }
      });
    }
  }
}

function drawLinesAt(g, lines, lh, y) {
  g.save();
  g.translate(0, y);
  drawLines(g, lines, lh, { font: g.font, color: g.fillStyle });
  g.restore();
}

function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) * k, g = ((n >> 8) & 255) * k, b = (n & 255) * k;
  return `rgb(${r | 0},${g | 0},${b | 0})`;
}
