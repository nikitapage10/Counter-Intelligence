// HOT SPRINGS — Glenwood-style natural hot-spring pools among snowy rocks, seen from above.
// Photo backdrop with live water physics: every touch sends real ripples across the pools.
// Drifting steam (a quarter-res density field textured with scrolling noise) covers the springs and
// parts where hands move, then slowly rolls back in. Bubbles rise and pop in the pools.
// BUILD: hover a hand and it holds a river stone high above the rocks (its shadow shows where it will
// land, snapping onto a nearby cairn; over a pool the water warms and bubbles under it). Touch to let
// go: the stone drops onto that spot; keep the hand down (or come back) to stack a cairn. Cairns are drawn in projected 3D (each stone higher up is
// closer to the camera: bigger, with parallax and shadows on the stones below) and wobble as stones
// land; a cairn taller than 8 stones topples with a clatter. Cups become bubbling jets.
// Music: steam breathes with the bass, bubbles rise on every beat, stones hop; a drop sets off a geyser.

import { Sparkles, clamp, rand, makeNoise, glowSprite } from '../fx.js';
import { sfx } from '../sfx.js';
import { TouchTracker, BeatClock, haloTextBoth, canvas, TAU } from './colorado-common.js';
import { Hands } from './hands.js';

const POOLS = [[0.66, 0.47, 0.15, 0.25], [0.3, 0.13, 0.09, 0.09], [0.22, 0.73, 0.12, 0.16]];
const GW = 96, GH = 49;          // steam density grid
const SW = 240, SH = 123;        // steam render buffer
const CAM = 1100;                // camera height for the cairn projection
const STONE_COLORS = [[120, 118, 112], [96, 100, 108], [138, 122, 104], [80, 82, 86], [150, 140, 128], [110, 96, 84]];

export default class HotSpringsScene {
  static id = 'hotsprings';
  static cupArt = true;
  static title = 'Hot Springs';
  static kind = 'ambient';
  static backdrop = { image: 'bg-hotsprings.jpg', fx: 'ripple', drift: false, refract: 0.75, snow: 0.25, veil: 0.1, atmos: [0.7, 0.78, 0.82], dim: 0.92 };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.ownSounds = true;
    this.tracker = new TouchTracker(this.W, this.H);
    this.clock = new BeatClock(76);
    this.fx = new Sparkles();
    this.stones = Array.from({ length: 8 }, (_, i) => makeStone(i));
    this._makeSteam();
    this.reset();
  }

  reset() {
    this.time = 0;
    this.base = new Float32Array(GW * GH);
    const n = makeNoise(7);
    for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
      const x = i / GW, y = j / GH;
      let pool = 0;
      for (const [px, py, rx, ry] of POOLS) pool = Math.max(pool, 1 - Math.hypot((x - px) / (rx * 1.6), (y - py) / (ry * 1.6)));
      this.base[j * GW + i] = clamp(0.35 + pool * 0.6 + (n(i / 14, j / 14, 3) - 0.5) * 0.5, 0, 1);
    }
    this.dens = Float32Array.from(this.base);
    this.bubbles = [];
    this.cairns = [];
    this.falling = [];
    this.scatter = [];
    this.bubbleIn = 0;
    this.splashCool = 0;
    this.geyser = 0;
    this.hop = 0;
    this.hands = new Hands();
  }

  _makeSteam() {
    const mk = (seed, sc) => {
      const c = canvas(SW, SH), g = c.getContext('2d');
      const img = g.createImageData(SW, SH), n = makeNoise(seed);
      for (let y = 0; y < SH; y++) for (let x = 0; x < SW; x++) {
        const k = x / SW;
        const v = n(x / sc, y / sc, 4) * (1 - k) + n((x - SW) / sc, y / sc, 4) * k;
        const o = (y * SW + x) * 4;
        img.data[o] = 238; img.data[o + 1] = 244; img.data[o + 2] = 248;
        img.data[o + 3] = 255 * clamp((v - 0.26) * 2.6, 0, 1);
      }
      g.putImageData(img, 0, 0);
      return c;
    };
    this.haze = [mk(3, 30), mk(19, 18)];
    this.mask = canvas(GW, GH);
    this.maskG = this.mask.getContext('2d');
    this.maskImg = this.maskG.createImageData(GW, GH);
    this.work = canvas(SW, SH);
    this.workG = this.work.getContext('2d');
  }

  inPool(x, y) {
    for (const p of POOLS) if (Math.hypot(x / this.W - p[0], (y / this.H - p[1]) * 0.9) < Math.min(p[2], p[3] * 0.55)) return p;
    return null;
  }

  randomPoolPoint() {
    const p = POOLS[Math.random() < 0.6 ? 0 : 1 + ((Math.random() * 2) | 0)];
    const a = rand(0, TAU), r = Math.sqrt(Math.random()) * 0.85;
    return [(p[0] + Math.cos(a) * p[2] * r) * this.W, (p[1] + Math.sin(a) * p[3] * r) * this.H];
  }

  addBubbles(x, y, n, spread = 30, big = 1) {
    for (let k = 0; k < n && this.bubbles.length < 220; k++) {
      this.bubbles.push({ x: x + rand(-spread, spread), y: y + rand(-spread, spread), r: rand(4, 11) * big, t: -rand(0, 0.5), life: rand(0.8, 1.6) });
    }
  }

  // ------------------------------------------------------------------ update
  update(dt, field) {
    const { W, H } = this;
    this.time += dt;
    this.hands.update(dt, field, W, H);
    const beat = this.clock.update(dt, this.app.music);

    // ---- steam: regrow toward the base, cleared by hands, boosted by cups/geyser
    const hands = field.touches.concat(field.hovers).map((b) => [b.x * GW, b.y * GH, b.area]);
    const d = this.dens, regrow = Math.min(1, dt * 0.22);
    for (let k = 0; k < d.length; k++) d[k] += (this.base[k] - d[k]) * regrow;
    for (const [hx, hy] of hands) {
      const R = 8;
      for (let j = Math.max(0, hy - R | 0); j < Math.min(GH, hy + R + 1); j++)
        for (let i = Math.max(0, hx - R * 1.1 | 0); i < Math.min(GW, hx + R * 1.1 + 1); i++) {
          const q = 1 - Math.hypot(i - hx, (j - hy) * 1.1) / R;
          if (q > 0) d[j * GW + i] *= 1 - Math.min(1, q * dt * 7);
        }
    }
    for (const c of this.app.cups.cups) {
      const ci = (c.x * GW) | 0, cj = (c.y * GH) | 0;
      for (let j = cj - 3; j <= cj + 3; j++) for (let i = ci - 3; i <= ci + 3; i++)
        if (i >= 0 && j >= 0 && i < GW && j < GH) d[j * GW + i] = Math.min(1.2, d[j * GW + i] + dt * 0.8);
    }
    if (this.geyser > 0) {
      this.geyser -= dt;
      const gx = POOLS[0][0] * GW, gy = POOLS[0][1] * GH, R = 30 * (1.4 - this.geyser / 3);
      for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
        const q = 1 - Math.hypot(i - gx, j - gy) / R;
        if (q > 0) d[j * GW + i] = Math.min(1.3, d[j * GW + i] + q * dt * 3);
      }
    }

    // ---- touches: ripples come from the backdrop; add a soft splash sound and the hold-to-stack
    this.splashCool -= dt;
    const tracked = this.tracker.update(dt, field.touches);
    for (const t of tracked) {
      if (t.down && this.splashCool <= 0) {
        this.splashCool = 0.35;
        if (this.inPool(t.x, t.y)) sfx.play('splash', { x: t.x / W, vol: 0.28, pitch: rand(0.9, 1.2) });
        else sfx.play('click', { x: t.x / W, vol: 0.2, pitch: 0.5 });
      }
      if (t.still > 0.75) {
        this.dropStone(t.ax, t.ay);
        // mutate the tracker's copy so the next stone needs another short hold
        const live = this.tracker.list.find((q) => q.id === t.id);
        if (live) live.still = -0.25;
      }
    }

    // ---- hands: hover holds a stone above its landing spot; touching lets it go
    for (const h of this.hands.list) {
      if (h.spr === undefined) h.spr = (Math.random() * this.stones.length) | 0;
      const r = h.edgeRot ?? h.rot;
      h.ax = h.x + Math.sin(r) * 46; h.ay = h.y - Math.cos(r) * 46;
      const c = this.cairns.find((q) => !q.fading && Math.hypot(q.x - h.ax, q.y - h.ay) < 110);
      h.snap = c || null;
      if (h.tapped) {
        this.dropStone(h.ax, h.ay, h.spr);
        h.spr = (Math.random() * this.stones.length) | 0;
        const live = this.tracker.list.find((q) => Math.hypot(q.x - h.x, q.y - h.y) < 120);
        if (live) live.still = -0.6;
      }
      if (h.state === 'hover' && this.inPool(h.ax, h.ay) && Math.random() < dt * 9 * h.hover) this.addBubbles(h.ax, h.ay, 2, 40, 0.8);
    }

    // ---- bubbles: ambient, on beats, and cup jets
    this.bubbleIn -= dt;
    if (this.bubbleIn <= 0) {
      this.bubbleIn = rand(0.15, 0.4);
      const [x, y] = this.randomPoolPoint();
      this.addBubbles(x, y, ((Math.random() * 4) | 0) + 1, 18);
    }
    if (beat.onBeat) {
      for (let k = 0; k < (beat.music ? 3 : 1); k++) { const [x, y] = this.randomPoolPoint(); this.addBubbles(x, y, 6 + (beat.bass * 10 | 0), 34); }
      this.hop = 1;
    }
    this.hop = Math.max(0, this.hop - dt * 5);
    for (const c of this.app.cups.cups) {
      if (Math.random() < dt * (beat.onBeat ? 60 : 14)) this.addBubbles(c.x * W, c.y * H, beat.onBeat ? 6 : 2, 50, 1.2);
      if (Math.random() < dt * 2.5) this.app.backdrop?.splash(c.x, c.y, 0.25, 0.8);
    }
    if (beat.drop) this.erupt();
    for (const b of this.bubbles) b.t += dt;
    this.bubbles = this.bubbles.filter((b) => b.t < b.life + 0.3);

    // ---- stones falling onto cairns
    for (const s of this.falling) {
      s.v += 2400 * dt;
      s.h -= s.v * dt;
      const target = s.cairn.stones.length ? this.topHeight(s.cairn) : 0;
      if (s.h <= target) this.landStone(s, target);
    }
    this.falling = this.falling.filter((s) => !s.landed);
    for (const c of this.cairns) {
      c.wob *= Math.exp(-dt * 3.5);
      c.wt += dt;
      if (c.fading) c.fade -= dt;
    }
    this.cairns = this.cairns.filter((c) => !c.fading || c.fade > 0);
    for (const s of this.scatter) { s.t += dt; s.x += s.vx * dt; s.y += s.vy * dt; s.vx *= 1 - dt * 2.5; s.vy *= 1 - dt * 2.5; s.rot += s.vr * dt; }
    this.scatter = this.scatter.filter((s) => s.t < 2.2);
    this.fx.update(dt);
  }

  topHeight(c) {
    return c.stones.reduce((h, s) => h + s.thick, 0);
  }

  dropStone(x, y, spr) {
    let cairn = this.cairns.find((c) => !c.fading && Math.hypot(c.x - x, c.y - y) < 110);
    if (!cairn) {
      cairn = { x, y, stones: [], wob: 0, wt: 0, fading: false, fade: 1 };
      this.cairns.push(cairn);
      const live = this.cairns.filter((c) => !c.fading);
      if (live.length > 9) live[0].fading = true;
    }
    if (this.falling.some((f) => f.cairn === cairn)) return;
    const n = cairn.stones.length + this.falling.filter((f) => f.cairn === cairn).length;
    const size = Math.max(46, 136 - n * 13 + rand(-6, 6));
    this.falling.push({ cairn, h: this.topHeight(cairn) + 520, v: 0, size, aspect: rand(0.62, 0.8), rot: rand(0, TAU), spr: spr ?? (Math.random() * this.stones.length) | 0, thick: size * rand(0.26, 0.34), ox: rand(-14, 14), oy: rand(-14, 14) });
  }

  landStone(s, target) {
    s.landed = true;
    const c = s.cairn;
    if (c.stones.length >= 8) {
      // topple: the stones scatter across the rocks
      const all = c.stones.concat([s]);
      all.forEach((st, k) => {
        const [sx, sy, sc] = this.project(c.x + st.ox, c.y + st.oy, k * 30);
        const a = rand(0, TAU), v = rand(120, 380);
        this.scatter.push({ x: sx, y: sy, vx: Math.cos(a) * v, vy: Math.sin(a) * v, rot: st.rot, vr: rand(-6, 6), st, sc, t: 0 });
      });
      c.stones = [];
      c.fading = true;
      c.fade = 0;
      sfx.play('dice', { x: c.x / this.W, vol: 0.7, pitch: 0.55 });
      setTimeout(() => sfx.play('splash', { x: c.x / this.W, vol: 0.45, pitch: 0.8 }), 200);
      this.app.backdrop?.splash(c.x / this.W, c.y / this.H, 1.4, 3);
      return;
    }
    c.stones.push({ size: s.size, aspect: s.aspect, rot: s.rot, spr: s.spr, thick: s.thick, ox: s.ox, oy: s.oy });
    c.wob = 0.06 + c.stones.length * 0.012;
    c.wt = 0;
    sfx.play('click', { x: c.x / this.W, vol: 0.55, pitch: 0.45 + Math.random() * 0.1 });
    sfx.play('plunk', { x: c.x / this.W, vol: 0.3, pitch: 0.6 + c.stones.length * 0.06 });
    this.app.backdrop?.splash(c.x / this.W, c.y / this.H, 0.6, 1.6);
    const [px, py] = this.project(c.x, c.y, target);
    this.fx.burst(px, py, { count: 14, color: '220,240,255', speed: 200, size: 12, life: 0.5 });
  }

  erupt() {
    this.geyser = 3;
    const [x, y] = [POOLS[0][0] * this.W, POOLS[0][1] * this.H];
    this.addBubbles(x, y, 60, 140, 1.8);
    for (let k = 0; k < 5; k++) this.app.backdrop?.splash(POOLS[0][0] + rand(-0.04, 0.04), POOLS[0][1] + rand(-0.06, 0.06), 2, 2.5);
    this.fx.burst(x, y, { count: 90, color: '235,250,255', speed: 600, size: 26, life: 1.4 });
    this.fx.ring(x, y, { radius: 420, width: 14, color: '220,245,255' });
    sfx.play('splash', { x: x / this.W, vol: 0.8, pitch: 0.6 });
    sfx.play('whoosh', { x: x / this.W, vol: 0.5, pitch: 0.5 });
  }

  onEvent(name, e) {
    if (name === 'cupAdded') { this.addBubbles(e.x * this.W, e.y * this.H, 20, 50); sfx.play('splash', { x: e.x, vol: 0.4, pitch: 1.3 }); }
    if (name === 'bounce') this.erupt();
  }

  // size follows a close camera (strong depth), position a far one (gentle parallax), so stacks stay stacked
  project(x, y, h) {
    const s = CAM / (CAM - h), p = 3200 / (3200 - h), cx = this.W / 2, cy = this.H / 2;
    return [cx + (x - cx) * p, cy + (y - cy) * p, s];
  }

  // ------------------------------------------------------------------ render
  render(ctx) {
    const { W, H } = this;
    const beat = this.clock;
    // bubbles (under the steam)
    ctx.save();
    for (const b of this.bubbles) {
      if (b.t < 0) continue;
      if (b.t < b.life) {
        const k = b.t / b.life, r = b.r * (0.4 + k * 0.8);
        ctx.globalAlpha = 0.75 * Math.min(1, k * 4);
        ctx.strokeStyle = 'rgba(230,255,255,0.9)';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(b.x, b.y, r, 0, TAU); ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.beginPath(); ctx.arc(b.x - r * 0.35, b.y - r * 0.35, r * 0.28, 0, TAU); ctx.fill();
      } else {
        const k = (b.t - b.life) / 0.3;
        ctx.globalAlpha = 0.6 * (1 - k);
        ctx.strokeStyle = 'rgba(220,250,255,1)';
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(b.x, b.y, b.r * (1.2 + k * 2.2), 0, TAU); ctx.stroke();
      }
    }
    ctx.restore();

    // cairns, sorted so lower ones draw first
    for (const s of this.scatter) {
      const a = clamp(2.2 - s.t, 0, 1);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(s.x, s.y);
      ctx.rotate(s.rot);
      const w = s.st.size * s.sc, h = w * s.st.aspect;
      ctx.drawImage(this.stones[s.st.spr], -w / 2, -h / 2, w, h);
      ctx.restore();
    }
    for (const c of [...this.cairns].sort((a, b) => a.y - b.y)) this.renderCairn(ctx, c);
    for (const s of this.falling) {
      const [x, y, sc] = this.project(s.cairn.x + s.ox, s.cairn.y + s.oy, s.h);
      const w = s.size * sc, h = w * s.aspect;
      // shadow grows sharper as it lands
      const [gx, gy] = this.project(s.cairn.x, s.cairn.y, this.topHeight(s.cairn));
      ctx.save();
      ctx.globalAlpha = clamp(0.5 - (s.h - this.topHeight(s.cairn)) / 1400, 0.1, 0.5);
      ctx.drawImage(glowSprite('0,0,0', 64), gx - s.size * 0.6 + 14, gy - s.size * 0.45 + 18, s.size * 1.2, s.size * 0.9);
      ctx.restore();
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(s.rot);
      ctx.drawImage(this.stones[s.spr], -w / 2, -h / 2, w, h);
      ctx.restore();
    }

    // steam
    const m = this.maskImg.data, d = this.dens;
    for (let k = 0; k < d.length; k++) { m[k * 4] = m[k * 4 + 1] = m[k * 4 + 2] = 255; m[k * 4 + 3] = clamp(d[k], 0, 1) * 255; }
    this.maskG.putImageData(this.maskImg, 0, 0);
    const g = this.workG;
    g.globalCompositeOperation = 'copy';
    g.imageSmoothingEnabled = true;
    g.drawImage(this.mask, 0, 0, SW, SH);
    g.globalCompositeOperation = 'source-in';
    const t = this.time;
    const o1 = (t * 9) % SW, o2 = (t * 15) % SW;
    g.globalAlpha = 1;
    g.drawImage(this.haze[0], -o1, Math.sin(t * 0.2) * 3); g.drawImage(this.haze[0], SW - o1, Math.sin(t * 0.2) * 3);
    g.globalAlpha = 0.7;
    g.drawImage(this.haze[1], o2 - SW, 0); g.drawImage(this.haze[1], o2, 0);
    g.globalAlpha = 1;
    ctx.save();
    ctx.globalAlpha = clamp(0.85 + beat.bass * 0.3 + Math.sin(t * 0.7) * 0.06, 0, 1);
    ctx.drawImage(this.work, 0, 0, W, H);
    ctx.restore();

    // cup jets: warm glow + plume
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const c of this.app.cups.cups) {
      const r = 110 + Math.sin(t * 9 + c.x * 20) * 10 + beat.bass * 40;
      ctx.globalAlpha = 0.35;
      ctx.drawImage(glowSprite('170,240,255', 64), c.x * W - r, c.y * H - r, r * 2, r * 2);
    }
    ctx.restore();

    this.renderHeld(ctx);

    // hold progress rings
    for (const tr of this.tracker.list) {
      if (tr.still < 0.12) continue;
      const k = clamp(tr.still / 0.75, 0, 1);
      ctx.save();
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.lineWidth = 12;
      ctx.beginPath(); ctx.arc(tr.ax, tr.ay, 78, 0, TAU); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,240,215,0.95)';
      ctx.lineWidth = 6;
      ctx.beginPath(); ctx.arc(tr.ax, tr.ay, 78, -Math.PI / 2, -Math.PI / 2 + TAU * k); ctx.stroke();
      ctx.restore();
    }
    this.fx.render(ctx);

    if (!this.cairns.length && !this.falling.length) {
      const a = (0.55 + 0.3 * Math.sin(t * 1.5)) * (1 - Math.min(1, this.hands.list.length));
      haloTextBoth(ctx, 'HOVER TO PICK UP A STONE', W / 2, H / 2, 370, { font: 'bold 40px system-ui, sans-serif', color: '#fff4e0', alpha: a });
      haloTextBoth(ctx, 'touch to drop it and stack a river-stone cairn', W / 2, H / 2, 320, { font: '600 28px system-ui, sans-serif', color: '#d8f2ff', alpha: a * 0.9 });
    }
  }

  // The stone a hovering hand holds: high above its landing spot (big, with parallax), swaying a
  // little, its soft shadow (and a target ring) on the spot it will land.
  renderHeld(ctx) {
    const t = this.time;
    for (const h of this.hands.list.concat(this.hands.fading)) {
      const a = h.hover;
      if (a < 0.03 || h.spr === undefined) continue;
      const base = h.snap ? this.topHeight(h.snap) : 0;
      const tx = h.snap ? h.snap.x : h.ax, ty = h.snap ? h.snap.y : h.ay;
      const n = h.snap ? h.snap.stones.length : 0;
      const size = Math.max(46, 136 - n * 13);
      const [gx, gy] = this.project(tx, ty, base);
      // landing mark
      ctx.save();
      ctx.globalAlpha = a * 0.5;
      ctx.drawImage(glowSprite('0,0,0', 64), gx - size * 0.55 + 10, gy - size * 0.4 + 12, size * 1.1, size * 0.8);
      ctx.globalAlpha = a * (0.45 + 0.25 * Math.sin(t * 5));
      ctx.strokeStyle = 'rgba(255,244,225,0.95)';
      ctx.lineWidth = 3;
      ctx.setLineDash([10, 9]);
      ctx.lineDashOffset = -t * 30;
      ctx.beginPath(); ctx.ellipse(gx, gy, size * 0.62, size * 0.5, 0, 0, TAU); ctx.stroke();
      ctx.setLineDash([]);
      // the held stone, ~380 px up, gently swinging
      const hh = base + 380 + Math.sin(t * 2.1 + h.id) * 12;
      const [x, y, sc] = this.project(tx + Math.sin(t * 1.7 + h.id) * 6, ty, hh);
      const w = size * sc * 0.85, ht = w * 0.72;
      ctx.globalAlpha = a;
      ctx.translate(x, y);
      ctx.rotate((h.edgeRot ?? h.rot) + Math.sin(t * 1.3 + h.id) * 0.1);
      ctx.drawImage(this.stones[h.spr], -w / 2, -ht / 2, w, ht);
      ctx.restore();
    }
  }

  renderCairn(ctx, c) {
    const fade = c.fading ? clamp(c.fade, 0, 1) : 1;
    if (!c.stones.length) return;
    ctx.save();
    ctx.globalAlpha = fade;
    // ground shadow / wet ring
    const [bx, by] = this.project(c.x, c.y, 0);
    const base = c.stones[0].size;
    ctx.globalAlpha = 0.55 * fade;
    ctx.drawImage(glowSprite('0,0,0', 64), bx - base * 0.85 + 16, by - base * 0.65 + 20, base * 1.7, base * 1.3);
    let h = 0;
    const hop = this.hop * 6;
    c.stones.forEach((s, k) => {
      const sway = Math.sin(c.wt * 14) * c.wob * k * 40;
      const lift = hop * k * 0.6;
      const [x, y, sc] = this.project(c.x + s.ox + sway, c.y + s.oy, h + s.thick * 0.5 + lift);
      const w = s.size * sc, hh = w * s.aspect;
      if (k > 0) {
        // this stone's shadow falls on the one below
        ctx.globalAlpha = 0.45 * fade;
        ctx.drawImage(glowSprite('0,0,0', 64), x - w * 0.55 + 10, y - hh * 0.55 + 13, w * 1.1, hh * 1.1);
      }
      ctx.globalAlpha = fade;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(s.rot + sway * 0.004);
      ctx.drawImage(this.stones[s.spr], -w / 2, -hh / 2, w, hh);
      if (k >= 4 && k === c.stones.length - 1) {
        // a little snow cap on tall cairns
        ctx.fillStyle = 'rgba(250,252,255,0.92)';
        ctx.beginPath(); ctx.ellipse(-w * 0.08, -hh * 0.1, w * 0.24, hh * 0.2, 0.3, 0, TAU); ctx.fill();
      }
      ctx.restore();
      h += s.thick;
    });
    ctx.restore();
  }
}

// A smooth river stone, lit from the upper left, with speckles and a wet sheen.
function makeStone(i) {
  const w = 160, h = 160, c = canvas(w, h), g = c.getContext('2d');
  const [R, G, B] = STONE_COLORS[i % STONE_COLORS.length];
  g.save();
  g.beginPath();
  const pts = 28, rr = [];
  const lob = rand(0, TAU), lob2 = rand(0, TAU);
  for (let k = 0; k < pts; k++) { const a = (k / pts) * TAU; rr.push(0.86 + 0.07 * Math.cos(2 * a + lob) + 0.04 * Math.cos(3 * a + lob2) + Math.random() * 0.03); }
  for (let k = 0; k <= pts; k++) {
    const a = (k / pts) * TAU, r = rr[k % pts] * (w / 2 - 4);
    k ? g.lineTo(w / 2 + Math.cos(a) * r, h / 2 + Math.sin(a) * r) : g.moveTo(w / 2 + Math.cos(a) * r, h / 2 + Math.sin(a) * r);
  }
  g.closePath();
  g.clip();
  const grd = g.createRadialGradient(w * 0.38, h * 0.34, 4, w / 2, h / 2, w * 0.56);
  grd.addColorStop(0, `rgb(${R + 30},${G + 30},${B + 30})`);
  grd.addColorStop(0.55, `rgb(${R * 0.8 | 0},${G * 0.8 | 0},${B * 0.8 | 0})`);
  grd.addColorStop(0.85, `rgb(${R * 0.45 | 0},${G * 0.45 | 0},${B * 0.45 | 0})`);
  grd.addColorStop(1, `rgb(${R * 0.18 | 0},${G * 0.18 | 0},${B * 0.18 | 0})`);
  g.fillStyle = grd;
  g.fillRect(0, 0, w, h);
  // granite grain and mottling
  const n = makeNoise(i * 13 + 5);
  const img = g.getImageData(0, 0, w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 4, v = (n(x / 18, y / 18, 4) - 0.5) * 60 + (Math.random() - 0.5) * 34;
    img.data[o] = clamp(img.data[o] + v, 0, 255); img.data[o + 1] = clamp(img.data[o + 1] + v, 0, 255); img.data[o + 2] = clamp(img.data[o + 2] + v, 0, 255);
  }
  g.putImageData(img, 0, 0);
  if (i % 3 === 1) { // a quartz vein
    g.strokeStyle = 'rgba(240,235,225,0.55)';
    g.lineWidth = 4;
    g.beginPath(); g.moveTo(0, h * 0.6); g.bezierCurveTo(w * 0.3, h * 0.45, w * 0.6, h * 0.7, w, h * 0.4); g.stroke();
  }
  const sh = g.createRadialGradient(w * 0.34, h * 0.3, 0, w * 0.34, h * 0.3, w * 0.25);
  sh.addColorStop(0, 'rgba(255,255,255,0.16)');
  sh.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = sh;
  g.fillRect(0, 0, w, h);
  g.restore();
  return c;
}
