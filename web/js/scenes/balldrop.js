// BALL DROP — a glittering crystal ball on a tall pole above a snowy city plaza at night, seen from
// above (the camera sits off to one side, so the pole leans along the island and the ball looks
// bigger the higher it is). Its height follows the real clock on Dec 31: at the top until 23:00,
// sliding down to the bottom at midnight, then glowing "2027" at the bottom with confetti.
// "MM:SS TO 2027" readout for both long sides; time marks along the pole.
// HOVER: you hold a party popper aimed at the ball (a glitter aim line leads to it and the ball
// spins up a little in anticipation). TOUCH: pop! A stream of gold confetti shoots toward the ball,
// glitter bursts at your hand and the ball spins faster. Cups: sparklers.
// Testing: set app.balldropTestMin (minutes to midnight, e.g. 45, 10, 0.5, -5); it then runs on
// from that value in real time.

import { clamp, rand, glowSprite, Sparkles } from '../fx.js';
import { sfx } from '../sfx.js';
import { Confetti } from './games-common.js';
import { TouchTracker, TAU } from './colorado-common.js';
import { Hands } from './hands.js';
import { glowText, drawSprite, nextYear } from './midnight.js';

const F = 1500;                  // camera height (px)
const Z_TOP = 620, Z_BOT = 70;   // ball centre height at 23:00 and at midnight
const POLE = 720;                // pole height
const BALL_R = 84;               // ball radius in world px
const FACET_COLS = ['235,245,255', '190,215,255', '235,245,255', '255,225,160', '205,212,235', '190,215,255', '255,185,215', '120,180,255'];
const BEAM_COLS = ['255,215,140', '190,215,255', '255,185,215', '120,180,255'];
const AX = [0.55, 0, 0.835];   // the spin axis (the pole) as seen by the oblique camera
const GOLDS = ['255,205,90', '255,225,140', '240,240,250', '255,180,60', '255,170,170', '120,190,255'];
const LAT = 12, LON = 20;

export default class BallDropScene {
  static id = 'balldrop';
  static title = 'Ball Drop';
  static kind = 'ambient';
  static cupArt = true;
  static backdrop = { image: 'bg-balldrop.jpg', fx: 'lantern', night: 0.3, dim: 0.92, snow: 0.12, veil: 0.12, atmos: [0.02, 0.03, 0.08], vignette: 0.5, glow: [1.15, 0.95, 0.75] };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.ownSounds = true;
    this.tracker = new TouchTracker(this.W, this.H);
    this.sparkles = new Sparkles();
    this.confetti = new Confetti();
    // facets: fixed colours and twinkle phases
    this.facets = [];
    for (let i = 0; i < LAT; i++) for (let j = 0; j < LON; j++) {
      for (const tri of [0, 1]) this.facets.push({ i, j, tri, c: FACET_COLS[(i * 5 + j * 3 + tri * 7) % FACET_COLS.length], ph: rand(0, TAU), rate: rand(1.5, 4) });
    }
    this.base = { x: this.W * 0.467, y: this.H * 0.5 };   // the plaza centre in the backdrop
    this.popper = makePopper();
    this.reset();
  }

  reset() {
    this.time = 0;
    this.spin = 0;
    this.boost = 0;
    this.sparks = [];
    this.flash = 0;
    this.testBase = null;
    this.lastMark = null;
    this.prevMin = null;
    this.cannonIn = 3;
    this.year = nextYear();
    this.cam = { x: this.base.x - 900, y: this.H / 2 };
    this.mins = this.minutesToMidnight();
    this.hands = new Hands();
  }

  // minutes until midnight (negative after it)
  minutesToMidnight() {
    const tm = this.app.balldropTestMin;
    if (tm !== undefined && tm !== null && tm !== '') {
      if (!this.testBase || this.testBase.v !== tm) this.testBase = { v: tm, t: Date.now() };
      return Number(tm) - (Date.now() - this.testBase.t) / 60000;
    }
    this.testBase = null;
    const target = new Date(nextYear(), 0, 1, 0, 0, 0, 0).getTime();
    return (target - Date.now()) / 60000;
  }

  proj(x, y, z) {
    const s = F / (F - z);
    return [this.cam.x + (x - this.cam.x) * s, this.cam.y + (y - this.cam.y) * s, s];
  }

  ballZ(m = this.mins) { return Z_BOT + (Z_TOP - Z_BOT) * clamp(m / 60, 0, 1); }

  // ------------------------------------------------------------------ update
  update(dt, field) {
    const { W, H } = this;
    this.time += dt;
    const m = this.mins = this.minutesToMidnight();
    this.hands.update(dt, field, W, H);
    {
      const [bx, by] = this.ballScreen();
      for (const h of this.hands.list) {
        // aim at the ball, but never back toward the holder
        const ro = h.edgeRot ?? h.rot, fwd = ro - Math.PI / 2;
        let aim = Math.atan2(by - h.y, bx - h.x), d = Math.atan2(Math.sin(aim - fwd), Math.cos(aim - fwd));
        d = clamp(d, -1.2, 1.2);
        const target = fwd + d;
        h.aim = h.aim === undefined ? target : h.aim + Math.atan2(Math.sin(target - h.aim), Math.cos(target - h.aim)) * Math.min(1, dt * 10);
        h.mx = h.x + Math.cos(h.aim) * 175; h.my = h.y + Math.sin(h.aim) * 175;
        if (h.state === 'hover') this.boost = Math.max(this.boost, 0.5 * h.hover);
        if (h.tapped) this.pop(h);
      }
    }
    this.cam.y = H / 2 + Math.sin(this.time * 0.13) * 22;

    // marks: chime on each quarter hour, a tick each minute of the last ten, the big moment at 0
    const mark = Math.ceil(m * 4);      // quarter-hour index
    if (this.lastMark !== null && mark !== this.lastMark && m > 0 && m <= 60) {
      sfx.play('chime', { vol: 0.5 });
      this.sparkles.ring(...this.ballScreen().slice(0, 2), { color: '255,220,150', radius: 420, life: 1.2, width: 12 });
    }
    this.lastMark = mark;
    const minute = Math.ceil(m);
    if (this.prevMin !== null && minute !== this.prevMin && m > 0 && m <= 10) sfx.play('tick', { vol: 0.5 });
    if (this.prevMin !== null && this.prevMin > 0 && m <= 0) this.newYear();
    this.prevMin = m;

    // ball spin
    this.boost = Math.max(0, this.boost - dt * 1.2);
    this.spin += dt * (0.35 + this.boost + (m <= 0 ? 0.4 : 0));
    this.flash = Math.max(0, this.flash - dt * 0.9);

    // touches: glitter, spin the ball
    const tracked = this.tracker.update(dt, field.touches);
    for (const t of tracked) {
      if (t.down) {
        for (let k = 0; k < 3; k++) this.sparkles.burst(t.x, t.y, { count: 14, color: GOLDS[(Math.random() * GOLDS.length) | 0], speed: 380, life: 1.2, size: 24 });
        this.sparkles.ring(t.x, t.y, { color: '255,230,170', radius: 130, life: 0.6, width: 6 });
        this.boost = Math.min(7, this.boost + 2.5);
        sfx.play('sparkle', { x: t.x / W, vol: 0.4, pitch: rand(0.9, 1.3) });
      } else if (Math.random() < dt * 10 && this.sparkles.parts.length < 400) {
        this.sparkles.burst(t.x, t.y, { count: 3, color: GOLDS[(Math.random() * GOLDS.length) | 0], speed: 160, life: 0.8, size: 18 });
      }
    }
    this.sparkles.update(dt);

    // cup sparklers
    for (const c of this.app.cups.cups) {
      const x = c.x * W, y = c.y * H;
      for (let k = 0; k < 9 && this.sparks.length < (this.app.lite ? 350 : 700); k++) {
        const a = rand(0, TAU), v = rand(200, 520);
        this.sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rand(0.2, 0.5), max: 0.5, c: Math.random() < 0.35 ? '255,255,255' : '255,200,110' });
      }
    }
    for (const s of this.sparks) {
      s.life -= dt;
      s.vx *= 1 - 2 * dt; s.vy *= 1 - 2 * dt;
      s.x += s.vx * dt; s.y += s.vy * dt;
    }
    this.sparks = this.sparks.filter((s) => s.life > 0);

    // after midnight: the party
    if (m <= 0) {
      this.cannonIn -= dt;
      if (this.cannonIn <= 0) {
        const [bx, by] = this.ballScreen();
        this.confetti.burst(bx, by, 90, 900, GOLDS);
        sfx.play('pop', { x: bx / W, vol: 0.5, pitch: 0.8 });
        this.cannonIn = rand(4, 7);
      }
      if (this.confetti.p.length > 900) this.confetti.p.splice(0, this.confetti.p.length - 900);
    }
    this.confetti.update(dt);
  }

  // a party popper goes off: a cone of confetti toward the ball
  pop(h) {
    const v0 = 1500;
    for (let k = 0; k < 70; k++) {
      const a = h.aim + rand(-0.28, 0.28), v = v0 * rand(0.35, 1);
      this.confetti.p.push({ x: h.mx, y: h.my, vx: Math.cos(a) * v, vy: Math.sin(a) * v, rot: rand(0, TAU), vr: rand(-14, 14), z: rand(0.6, 1.4),
        w: rand(10, 20), h: rand(5, 10), c: GOLDS[(Math.random() * GOLDS.length) | 0], life: rand(2, 3.5), ph: rand(0, TAU) });
    }
    if (this.confetti.p.length > 1200) this.confetti.p.splice(0, this.confetti.p.length - 1200);
    this.sparkles.burst(h.mx, h.my, { count: 18, color: '255,235,180', speed: 300, life: 0.5, size: 22 });
    h.kick = 1;
    sfx.play('pop', { x: h.x / this.W, vol: 0.55, pitch: rand(1, 1.3) });
  }

  newYear() {
    const { W, H } = this;
    this.flash = 1;
    for (const [x, y] of [[40, 40], [W - 40, 40], [40, H - 40], [W - 40, H - 40]]) this.confetti.burst(x, y, 120, 1300, GOLDS);
    const [bx, by] = this.ballScreen();
    this.confetti.burst(bx, by, 150, 1000, GOLDS);
    this.sparkles.ring(bx, by, { color: '255,230,170', radius: 700, life: 1.4, width: 22 });
    sfx.play('boom', { vol: 0.9, pitch: 0.6 });
    sfx.play('horn', { vol: 0.8 });
    sfx.play('cheer', { vol: 0.8 });
    this.app.backdrop?.splash(bx / W, by / H, 2, 8);
  }

  ballScreen() { return this.proj(this.base.x, this.base.y, this.ballZ()); }

  onEvent(name, e) {
    if (name === 'cupAdded') sfx.play('fire', { x: e.x, vol: 0.4 });
  }

  // ------------------------------------------------------------------ render
  render(ctx) {
    const { W, H } = this;
    const m = this.mins;
    const [bx, by, bs] = this.ballScreen();
    const R = BALL_R * bs * (m <= 0 ? 1.45 : 1);   // after midnight the ball swells and glows 2027
    ctx.save();

    this.renderBeams(ctx, bx, by, R);
    this.renderPole(ctx, bx, by, R);
    this.renderMarks(ctx);
    this.renderBall(ctx, bx, by, R);

    // cup sparklers
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (const [w, col] of [[7, 'rgba(255,180,80,0.35)'], [3, 'rgba(255,240,200,0.95)']]) {
      ctx.lineWidth = w;
      ctx.strokeStyle = col;
      ctx.beginPath();
      for (const s of this.sparks) { ctx.moveTo(s.x, s.y); ctx.lineTo(s.x - s.vx * 0.07, s.y - s.vy * 0.07); }
      ctx.stroke();
    }
    for (const c of this.app.cups.cups) {
      const s = 110 + Math.random() * 30;
      ctx.globalAlpha = 0.9;
      ctx.drawImage(glowSprite('255,235,190', 64), c.x * W - s / 2, c.y * H - s / 2, s, s);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    this.confetti.render(ctx);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.sparkles.render(ctx);
    this.renderReadout(ctx, m);
    this.renderHands(ctx);

    if (this.flash > 0) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(255,222,160,${this.flash * 0.7})`;
      ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.restore();
  }

  // the popper in each hovering hand, with a dancing glitter aim line toward the ball
  renderHands(ctx) {
    const t = this.time;
    for (const h of this.hands.list.concat(this.hands.fading)) {
      const a = Math.max(h.hover, (h.kick || 0) * h.press);
      h.kick = Math.max(0, (h.kick || 0) - 1 / 30);
      if (a < 0.03 || h.aim === undefined) continue;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let k = 0; k < 9; k++) {
        const u = ((t * 0.9 + k / 9) % 1), d = 40 + u * 380;
        const wob = Math.sin(t * 5 + k * 1.7) * 14 * u;
        const x = h.mx + Math.cos(h.aim) * d - Math.sin(h.aim) * wob, y = h.my + Math.sin(h.aim) * d + Math.cos(h.aim) * wob;
        const s = 40 * (1 - u * 0.5);
        ctx.globalAlpha = h.hover * Math.min(1, (1 - u) * 1.4);
        ctx.drawImage(glowSprite(GOLDS[k % GOLDS.length], 32), x - s / 2, y - s / 2, s, s);
      }
      ctx.restore();
      ctx.save();
      ctx.translate(h.x, h.y);
      ctx.rotate(h.aim + Math.PI / 2);
      const kick = h.kick || 0;
      ctx.translate(0, kick * 18);
      ctx.globalAlpha = a;
      const P = this.popper;
      ctx.scale(1.45, 1.45);
      ctx.drawImage(P, -P.width / 2, -P.height + 30);
      ctx.restore();
    }
  }

  renderBeams(ctx, bx, by, R) {
    const after = this.mins <= 0;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const n = 8, L = 1250;
    for (let k = 0; k < n; k++) {
      const a = this.spin * 0.6 + (k / n) * TAU;
      const w = 0.07;
      const c = BEAM_COLS[k % BEAM_COLS.length];
      const g = ctx.createRadialGradient(bx, by, R * 0.5, bx, by, L);
      g.addColorStop(0, `rgba(${c},${after ? 0.32 : 0.2})`);
      g.addColorStop(1, `rgba(${c},0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx + Math.cos(a - w) * L, by + Math.sin(a - w) * L);
      ctx.lineTo(bx + Math.cos(a + w) * L, by + Math.sin(a + w) * L);
      ctx.closePath();
      ctx.fill();
    }
    // light pool on the plaza under the ball
    const [px, py] = this.proj(this.base.x, this.base.y, 0);
    ctx.globalAlpha = 0.45 + (after ? 0.3 : 0);
    const s = 420;
    ctx.drawImage(glowSprite('255,215,150', 128), px - s / 2, py - s / 2, s, s);
    ctx.restore();
  }

  renderPole(ctx, bx, by, R) {
    const { base } = this;
    const [x0, y0, s0] = this.proj(base.x, base.y, 0);
    const [x1, y1, s1] = this.proj(base.x, base.y, POLE);
    ctx.save();
    // shadow of the pole on the plaza
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 18;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0 - 260, y0 + 160); ctx.stroke();
    // base platform
    const pr = 80 * s0;
    ctx.fillStyle = 'rgba(14,16,28,0.9)';
    ctx.beginPath(); ctx.arc(x0, y0, pr, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(255,210,130,0.8)';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * TAU + this.time * 0.5;
      ctx.globalAlpha = 0.5 + 0.5 * Math.sin(this.time * 4 + k);
      ctx.drawImage(glowSprite('255,210,130', 32), x0 + Math.cos(a) * pr - 9, y0 + Math.sin(a) * pr - 9, 18, 18);
    }
    ctx.restore();
    // pole as a tapered quad (wider near the camera)
    const w0 = 9 * s0, w1 = 9 * s1;
    const ang = Math.atan2(y1 - y0, x1 - x0), nx = -Math.sin(ang), ny = Math.cos(ang);
    const g = ctx.createLinearGradient(x0 + nx * w1, y0 + ny * w1, x0 - nx * w1, y0 - ny * w1);
    g.addColorStop(0, '#5b6478'); g.addColorStop(0.45, '#e9eef8'); g.addColorStop(1, '#3a4152');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x0 + nx * w0, y0 + ny * w0);
    ctx.lineTo(x1 + nx * w1, y1 + ny * w1);
    ctx.lineTo(x1 - nx * w1, y1 - ny * w1);
    ctx.lineTo(x0 - nx * w0, y0 - ny * w0);
    ctx.closePath();
    ctx.fill();
    // chase lights up the pole
    ctx.globalCompositeOperation = 'lighter';
    for (let k = 0; k < 22; k++) {
      const z = (k / 22) * POLE;
      const [x, y, s] = this.proj(base.x, base.y, z);
      const on = (Math.floor(this.time * 8) - k) % 6 === 0;
      ctx.globalAlpha = on ? 0.9 : 0.25;
      const sz = 22 * s;
      ctx.drawImage(glowSprite('255,210,130', 32), x - sz / 2, y - sz / 2, sz, sz);
    }
    // the cap star
    ctx.globalAlpha = 0.9;
    const cs = 80 * s1 * (0.9 + 0.1 * Math.sin(this.time * 4));
    ctx.drawImage(glowSprite('255,240,200', 64), x1 - cs / 2, y1 - cs / 2, cs, cs);
    ctx.restore();
  }

  // quarter-hour marks along the pole, labelled for both long sides
  renderMarks(ctx) {
    const { base } = this;
    const marks = [[60, '11:00'], [45, '11:15'], [30, '11:30'], [15, '11:45'], [0, '12:00']];
    for (const [mm, label] of marks) {
      const [x, y] = this.proj(base.x, base.y, this.ballZ(mm));
      const passed = this.mins < mm;
      const sp = glowText(label, 30, passed
        ? { top: '#ffffff', bottom: '#ffd890', glow: 'rgba(255,200,120,0.7)' }
        : { top: '#dfe6f5', bottom: '#aab4cc', glow: 'rgba(120,150,220,0.45)' });
      ctx.save();
      ctx.strokeStyle = passed ? 'rgba(255,210,130,0.9)' : 'rgba(200,210,235,0.55)';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(x, y - 26); ctx.lineTo(x, y + 26); ctx.stroke();
      drawSprite(ctx, sp, x, y + 64, 1, 0.9);
      ctx.translate(x, y - 64);
      ctx.rotate(Math.PI);
      drawSprite(ctx, sp, 0, 0, 1, 0.9);
      ctx.restore();
    }
  }

  renderBall(ctx, bx, by, R) {
    const after = this.mins <= 0;
    const t = this.time;
    ctx.save();
    // halo
    ctx.globalCompositeOperation = 'lighter';
    const hs = R * (after ? 6.5 : 4.5) * (1 + 0.04 * Math.sin(t * 3));
    ctx.globalAlpha = after ? 0.75 : 0.5;
    ctx.drawImage(glowSprite(after ? '255,205,110' : '200,215,255', 128), bx - hs / 2, by - hs / 2, hs, hs);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    // body
    const body = ctx.createRadialGradient(bx - R * 0.35, by - R * 0.35, R * 0.1, bx, by, R);
    body.addColorStop(0, '#dfe8ff'); body.addColorStop(0.5, '#4a5a85'); body.addColorStop(1, '#0b1024');
    ctx.fillStyle = body;
    ctx.beginPath(); ctx.arc(bx, by, R, 0, TAU); ctx.fill();
    // crystal facets (two triangles per lat/long cell) spinning about the pole axis
    const L = [-0.45, -0.55, 0.7];
    const W_ = [-AX[2], 0, AX[0]];
    const pt = (phi, th) => {
      const cp = Math.cos(phi), sp = Math.sin(phi), ct = Math.cos(th), st = Math.sin(th);
      return [AX[0] * cp + W_[0] * st * sp, ct * sp, AX[2] * cp + W_[2] * st * sp];
    };
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(20,26,48,0.55)';
    for (const f of this.facets) {
      const p0 = (f.i / LAT) * Math.PI, p1 = ((f.i + 1) / LAT) * Math.PI;
      const t0 = (f.j / LON) * TAU + this.spin + (f.i % 2) * (Math.PI / LON), t1 = t0 + TAU / LON;
      const q = f.tri ? [pt(p0, t0), pt(p1, t0), pt(p1, t1)] : [pt(p0, t0), pt(p1, t1), pt(p0, t1)];
      const n = [(q[0][0] + q[1][0] + q[2][0]) / 3, (q[0][1] + q[1][1] + q[2][1]) / 3, (q[0][2] + q[1][2] + q[2][2]) / 3];
      if (n[2] <= 0.03) continue;
      const lit = Math.max(0, (n[0] * L[0] + n[1] * L[1] + n[2] * L[2]) / Math.hypot(...n));
      let tw = Math.sin(t * f.rate + f.ph + this.spin * 2);
      tw = tw > 0.9 ? (tw - 0.9) / 0.1 : 0;
      const a = clamp(0.12 + Math.pow(lit, 1.5) * 0.85 + (after ? 0.2 : 0), 0, 1);
      ctx.fillStyle = tw > 0 ? `rgba(255,255,255,${0.6 + tw * 0.4})` : `rgba(${after && f.c === '235,245,255' ? '255,225,160' : f.c},${a})`;
      ctx.beginPath();
      ctx.moveTo(bx + q[0][0] * R * 0.98, by + q[0][1] * R * 0.98);
      ctx.lineTo(bx + q[1][0] * R * 0.98, by + q[1][1] * R * 0.98);
      ctx.lineTo(bx + q[2][0] * R * 0.98, by + q[2][1] * R * 0.98);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    // glints
    ctx.globalCompositeOperation = 'lighter';
    for (let k = 0; k < 6; k++) {
      const ph = t * (1.3 + k * 0.37) + k * 2.1;
      const r = R * (0.25 + 0.6 * ((k * 0.37) % 1));
      const a = ph + this.spin;
      const gx = bx + Math.cos(a) * r, gy = by + Math.sin(a) * r;
      const s = R * 0.5 * Math.max(0, Math.sin(ph * 1.7));
      if (s < 2) continue;
      ctx.globalAlpha = 0.9;
      ctx.drawImage(glowSprite('255,255,255', 32), gx - s / 2, gy - s / 2, s, s);
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.fillRect(gx - s * 0.8, gy - 1, s * 1.6, 2);
      ctx.fillRect(gx - 1, gy - s * 0.8, 2, s * 1.6);
    }
    ctx.globalCompositeOperation = 'source-over';
    // specular highlight + rim
    ctx.globalAlpha = 0.55;
    ctx.drawImage(glowSprite('255,255,255', 64), bx - R * 0.75, by - R * 0.75, R * 0.7, R * 0.7);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = 'rgba(230,240,255,0.7)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(bx, by, R, 0, TAU); ctx.stroke();
    // the new year glows on the ball
    if (after) {
      const sp = glowText(String(this.year), Math.round(R * 0.62), { top: '#ffffff', bottom: '#ffd27a', glow: 'rgba(255,190,80,1)', halo: 'rgba(30,15,0,0.8)' });
      drawSprite(ctx, sp, bx, by + R * 0.38, 1, 1);
      ctx.translate(bx, by - R * 0.38);
      ctx.rotate(Math.PI);
      drawSprite(ctx, sp, 0, 0, 1, 1);
    }
    ctx.restore();
  }

  renderReadout(ctx, m) {
    const { W, H } = this;
    let main, sub;
    if (m <= 0) { main = `HAPPY ${this.year}`; sub = 'THE BALL HAS DROPPED!'; }
    else if (m <= 60) {
      const s = Math.ceil(m * 60);
      main = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')} TO ${this.year}`;
      sub = m <= 1 ? 'GET READY TO COUNT DOWN!' : 'THE BALL IS DROPPING';
    } else if (m <= 24 * 60) {
      const h = Math.floor(m / 60), mm = Math.floor(m % 60);
      main = `${h}H ${String(mm).padStart(2, '0')}M TO ${this.year}`;
      sub = 'THE BALL DROPS FROM 11 PM TO MIDNIGHT';
    } else {
      const d = Math.ceil(m / (24 * 60));
      main = `${d} DAY${d > 1 ? 'S' : ''} TO ${this.year}`;
      sub = 'THE BALL DROPS FROM 11 PM TO MIDNIGHT';
    }
    const last = m > 0 && m <= 1;
    const sp = glowText(main, 84, last ? { top: '#ffffff', bottom: '#ffb0c0', glow: 'rgba(255,120,160,0.9)' } : {});
    const sb = glowText(sub, 30, { top: '#ffffff', bottom: '#dfe6ff', glow: 'rgba(140,170,255,0.6)' });
    const sc = (m <= 0 ? 1 + 0.04 * Math.sin(this.time * 3) : 1) * (last ? 1 + 0.05 * Math.max(0, Math.sin(this.time * TAU)) : 1);
    for (const flip of [0, 1]) {
      ctx.save();
      if (flip) { ctx.translate(W, H); ctx.rotate(Math.PI); }
      drawSprite(ctx, sp, W / 2, H / 2 + 285, sc, 1);
      drawSprite(ctx, sb, W / 2, H / 2 + 352, 1, 0.9);
      ctx.restore();
    }
  }
}

// A party popper seen from above: a striped gold-and-navy cone opening toward -y with confetti
// peeking from the mouth and the pull string trailing toward the hand (+y). Base at y = h - 30.
function makePopper() {
  const w = 96, h = 150, c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.translate(w / 2, 0);
  const tip = h - 34, mouth = 26;
  g.fillStyle = 'rgba(0,0,0,0.4)';
  g.beginPath(); g.moveTo(6, tip + 6); g.lineTo(40, mouth + 6); g.lineTo(-28, mouth + 6); g.closePath(); g.fill();
  g.save();
  g.beginPath(); g.moveTo(0, tip); g.lineTo(34, mouth); g.ellipse(0, mouth, 34, 14, 0, 0, Math.PI, true); g.closePath(); g.clip();
  for (let k = -6; k < 12; k++) {
    g.fillStyle = k % 2 ? '#1b2a5c' : '#e6b84a';
    g.beginPath(); g.moveTo(-60, mouth + k * 16 - 20); g.lineTo(60, mouth + k * 16 + 10); g.lineTo(60, mouth + k * 16 + 26); g.lineTo(-60, mouth + k * 16 - 4); g.closePath(); g.fill();
  }
  const sh = g.createLinearGradient(-34, 0, 34, 0);
  sh.addColorStop(0, 'rgba(0,0,0,0.45)'); sh.addColorStop(0.45, 'rgba(255,255,255,0.25)'); sh.addColorStop(1, 'rgba(0,0,0,0.5)');
  g.fillStyle = sh; g.fillRect(-40, 0, 80, h);
  g.restore();
  g.fillStyle = '#20180c';
  g.beginPath(); g.ellipse(0, mouth, 32, 12, 0, 0, Math.PI * 2); g.fill();
  const cols = ['#ffd45e', '#fff4d0', '#ff9fb0', '#8fc4ff', '#ffb347'];
  for (let k = 0; k < 22; k++) {
    g.fillStyle = cols[k % cols.length];
    g.save(); g.translate((Math.random() - 0.5) * 52, mouth + (Math.random() - 0.5) * 16); g.rotate(Math.random() * 6); g.fillRect(-4, -2, 8, 4); g.restore();
  }
  g.strokeStyle = '#f2f2f2'; g.lineWidth = 3; g.lineCap = 'round';
  g.beginPath(); g.moveTo(0, tip); g.bezierCurveTo(10, tip + 12, -8, tip + 22, 4, h - 4); g.stroke();
  return c;
}
