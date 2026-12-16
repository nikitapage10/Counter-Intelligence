// HOT SPRINGS — Glenwood-style natural hot-spring pools among snowy rocks, seen from above.
// Photo backdrop with live water physics: every touch sends real ripples across the pools, and a hand
// dragged through a pool pushes a wake. Drifting steam (a quarter-res density field textured with
// scrolling noise) covers the springs and parts where hands move, then slowly rolls back in.
// STONES: hover a hand and it holds a river stone high above the rocks: a pebble, a palm stone or
// (rarely) a big boulder, each with its own shape and colour; its shadow shows where it will land
// (snapping onto the top of a nearby stone / cairn while the hand is steady). Touch to let go: the
// stone falls with gravity (shrinking toward the table, its shadow converging under it).
//  - Into a pool: a ring wave in the water (scaled by the stone's mass), a crown of droplets that arc
//    out and fall back with little ripples of their own, the steam blown aside, a plunk / splash /
//    boom by size. The stone sinks (tinted and soft under the water, bubbles trailing up) and rests
//    on the pool bed, nudged along by later waves and by hands stirring the water.
//  - On rock: it clacks, bounces and rolls a little. Loose stones are 2D rigid circles (mass ~ size²,
//    restitution, friction): stones that land on or next to others knock them about.
//  - On a stone: a gentle, centred drop stacks it into a cairn (keep the hand down to keep stacking);
//    an off-centre or fast drop glances off and sets the cairn wobbling, and a heavy hit (or a 9th
//    stone) topples it: the stones fly off, bounce, roll, and may splash into a pool.
//  - A flat pebble flicked fast sideways over a pool skips across it, rippling at every touch.
// Cairns are drawn in projected 3D (each stone higher up is closer to the camera). At most 40 stones:
// the oldest fade away. Cups become bubbling jets.
// Music: steam breathes with the bass, bubbles rise on every beat, stones hop; a drop sets off a geyser.

import { Sparkles, clamp, rand, makeNoise, glowSprite } from '../fx.js';
import { sfx } from '../sfx.js';
import { TouchTracker, BeatClock, haloTextBoth, canvas, TAU } from './colorado-common.js';
import { Hands } from './hands.js';

// pools as ellipses [cx, cy, rx, ry] in 0..1 table coordinates (traced from bg-hotsprings.jpg)
const POOLS = [[0.655, 0.49, 0.19, 0.27], [0.285, 0.105, 0.105, 0.11], [0.235, 0.8, 0.155, 0.19]];
const GW = 96, GH = 49;          // steam density grid
const SW = 240, SH = 123;        // steam render buffer
const CAM = 1100;                // camera height for the cairn projection
const G = 2600;                  // gravity, px/s² (heights are in px above the table)
const HOLD_H = 380;              // a held stone floats this high
const MAX_STONES = 40;
const GENTLE = 260;              // hand speed (px/s) below which a drop is "careful" (stacks, snaps)
// stone kinds: how often, radius range (px), drawn aspect, thickness (x radius)
const KINDS = [
  { name: 'pebble', p: 0.46, r: [19, 28], aspect: [0.5, 0.72], thick: [0.42, 0.55], flat: true },
  { name: 'palm', p: 0.42, r: [34, 48], aspect: [0.62, 0.82], thick: [0.5, 0.66] },
  { name: 'boulder', p: 0.12, r: [64, 84], aspect: [0.74, 0.9], thick: [0.6, 0.74] },
];

let SPR = null; // stone sprites, built once per page: { img[], uw[] (under water), byKind[][] }

export default class HotSpringsScene {
  static id = 'hotsprings';
  static cupArt = true;
  static title = 'Hot Springs';
  static kind = 'ambient';
  static backdrop = { image: 'bg-hotsprings.jpg', fx: 'ripple', drift: false, pools: POOLS, refract: 0.95, snow: 0.25, veil: 0.1, atmos: [0.7, 0.78, 0.82], dim: 0.92 };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.ownSounds = true;
    this.tracker = new TouchTracker(this.W, this.H);
    this.clock = new BeatClock(76);
    this.fx = new Sparkles();
    if (!SPR) SPR = makeSprites();
    this._makeSteam();
    this._sorted = [];
    this.reset();
  }

  reset() {
    this.time = 0;
    this.base = new Float32Array(GW * GH);
    const n = makeNoise(7);
    for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
      const x = i / GW, y = j / GH;
      let pool = 0;
      for (const [px, py, rx, ry] of POOLS) pool = Math.max(pool, 1 - Math.hypot((x - px) / (rx * 1.4), (y - py) / (ry * 1.4)));
      this.base[j * GW + i] = clamp(0.35 + pool * 0.6 + (n(i / 14, j / 14, 3) - 0.5) * 0.5, 0, 1);
    }
    this.dens = Float32Array.from(this.base);
    this.bubbles = [];
    this.bodies = [];     // every stone on the table or in the air (a cairn is a base body + stack)
    this.drops = [];      // splash droplets
    this.rings = [];      // ring waves (mirror of the GPU ripples: nudge stones, drawn highlights)
    this.crowns = [];     // splash crowns at the water surface
    this.splq = [];       // queued backdrop splashes [x, y, amount, size, delay]
    this.bubbleIn = 0;
    this.splashCool = 0;
    this.clackCool = 0;
    this.geyser = 0;
    this.hop = 0;
    this.nextId = 1;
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

  // the pool at a point (or null); `poolDepth` gives 0 at the rim .. 1 in the middle
  inPool(x, y) {
    for (const p of POOLS) {
      const dx = (x / this.W - p[0]) / p[2], dy = (y / this.H - p[1]) / p[3];
      if (dx * dx + dy * dy < 1) return p;
    }
    return null;
  }

  randomPoolPoint() {
    const p = POOLS[Math.random() < 0.6 ? 0 : 1 + ((Math.random() * 2) | 0)];
    const a = rand(0, TAU), r = Math.sqrt(Math.random()) * 0.8;
    return [(p[0] + Math.cos(a) * p[2] * r) * this.W, (p[1] + Math.sin(a) * p[3] * r) * this.H];
  }

  addBubbles(x, y, n, spread = 30, big = 1) {
    for (let k = 0; k < n && this.bubbles.length < 220; k++) {
      this.bubbles.push({ x: x + rand(-spread, spread), y: y + rand(-spread, spread), r: rand(4, 11) * big, t: -rand(0, 0.5), life: rand(0.8, 1.6) });
    }
  }

  // ------------------------------------------------------------------ stones
  pickStone(maxR = Infinity) {
    const u = Math.random();
    let ki = u < KINDS[0].p ? 0 : u < KINDS[0].p + KINDS[1].p ? 1 : 2;
    while (ki > 0 && KINDS[ki].r[0] > maxR) ki--;
    const K = KINDS[ki], list = SPR.byKind[ki];
    const r = rand(K.r[0], Math.max(K.r[0], Math.min(K.r[1], maxR)));
    return { kind: ki, spr: list[(Math.random() * list.length) | 0], r, aspect: rand(K.aspect[0], K.aspect[1]), thick: r * rand(K.thick[0], K.thick[1]), m: (r / 40) ** 2 * (K.flat ? 0.75 : 1), flat: !!K.flat, rot: rand(0, TAU) };
  }

  newBody(st, x, y, z) {
    const b = { id: this.nextId++, st, x, y, z, vx: 0, vy: 0, vz: 0, rot: st.rot, vr: 0, state: 'air', sink: 0, stack: [], wob: 0, wt: 0, age: 0, fade: 1, dying: false, bounces: 0, skips: 0, skip: false, gentle: false, bub: 0, ignore: null, ignoreT: 0, h: st.thick, M: st.m };
    this.bodies.push(b);
    this.cap();
    return b;
  }

  // the stone count is capped: the oldest settled stones (or cairns) fade away
  cap() {
    let n = 0;
    for (const b of this.bodies) if (!b.dying) n += 1 + b.stack.length;
    while (n > MAX_STONES) {
      const old = this.bodies.find((b) => !b.dying && b.state !== 'air');
      if (!old) break;
      old.dying = true;
      n -= 1 + old.stack.length;
    }
  }

  restack(c) {
    let h = c.st.thick, M = c.st.m;
    for (const s of c.stack) { h += s.st.thick; M += s.st.m; }
    c.h = h; c.M = M;
  }

  // the top surface of a settled stone / cairn
  topOf(c) {
    const n = c.stack.length;
    if (!n) return { x: c.x, y: c.y, r: c.st.r, h: c.h };
    const s = c.stack[n - 1];
    return { x: c.x + s.ox, y: c.y + s.oy, r: s.st.r, h: c.h };
  }

  stability(c) { return c.M * 760 / (1 + c.stack.length * 0.22); }

  // a stone / cairn on dry rock near a point that a careful drop would land on
  snapTarget(x, y) {
    let best = null, bd = Infinity;
    for (const c of this.bodies) {
      if (c.state !== 'rock' || c.dying) continue;
      const T = this.topOf(c), d = Math.hypot(T.x - x, T.y - y);
      if (d < T.r * 0.9 + 34 && d < bd) { bd = d; best = c; }
    }
    return best;
  }

  // a hand lets go of its stone
  release(h) {
    const st = h.st;
    h.st = this.pickStone();
    const sp = Math.hypot(h.vx, h.vy), gentle = sp < GENTLE;
    let x = h.ax, y = h.ay, z = HOLD_H;
    // a moving hand throws the stone a little (only the part of its speed above "careful")
    const k = Math.min(380, Math.max(0, sp - 180) * 0.4) / Math.max(1, sp);
    let vx = h.vx * k, vy = h.vy * k;
    const c = gentle ? this.snapTarget(x, y) : null;
    if (c) { const T = this.topOf(c); x = T.x + rand(-4, 4); y = T.y + rand(-4, 4); z = T.h + HOLD_H; vx = vy = 0; }
    const b = this.newBody(st, x, y, z);
    b.vx = vx; b.vy = vy; b.gentle = gentle; b.vr = gentle ? rand(-0.6, 0.6) : rand(-5, 5);
    const pk = h.pk || 0;
    if (st.flat && pk > 450 && (this.inPool(x, y) || this.inPool(x + h.pvx * 0.25, y + h.pvy * 0.25))) {
      // a skimming throw: low and fast, along the flick
      const s = Math.min(1000, pk * 0.8) / pk;
      b.x = h.ax; b.y = h.ay; b.z = 150; b.vz = -80; b.vx = h.pvx * s; b.vy = h.pvy * s; b.vr = 22; b.skip = true; b.gentle = false;
      sfx.play('whoosh', { x: x / this.W, vol: 0.25, pitch: 1.6 });
    }
  }

  // hold a touch still: another stone, sized to sit on whatever is there
  dropAt(x, y) {
    const c = this.snapTarget(x, y);
    const T = c && this.topOf(c);
    const st = this.pickStone(T ? T.r * 1.15 : Infinity);
    const b = this.newBody(st, T ? T.x + rand(-5, 5) : x, T ? T.y + rand(-5, 5) : y, (T ? T.h : 0) + HOLD_H * 0.8);
    b.gentle = true;
  }

  topple(c, nx, ny, power) {
    let h = c.st.thick;
    const a0 = Math.atan2(ny, nx), stack = c.stack;
    c.stack = [];
    for (const s of stack) {
      const b = this.newBody(s.st, c.x + s.ox, c.y + s.oy, h + s.st.thick * 0.5);
      const a = a0 + rand(-1, 1), v = rand(110, 300) + Math.min(380, power * 0.12) + h * 0.5;
      b.vx = Math.cos(a) * v; b.vy = Math.sin(a) * v; b.vz = rand(40, 260); b.vr = rand(-7, 7);
      b.ignore = c; b.ignoreT = 0.35; b.rot = s.rot;
      h += s.st.thick;
    }
    this.restack(c);
    c.wob = 0.25; c.wt = 0;
    sfx.play('dice', { x: c.x / this.W, vol: 0.75, pitch: 0.55 });
    this.fx.burst(c.x, c.y, { count: 18, color: '235,240,245', speed: 260, size: 16, life: 0.6 });
  }

  // a falling stone meets the top of a stone / cairn
  hitTop(b, c, vi) {
    const T = this.topOf(c);
    const dx = b.x - T.x, dy = b.y - T.y, d = Math.hypot(dx, dy);
    if (b.gentle && d < T.r * 0.55 && b.st.r < T.r * 1.35 && !b.skip) {
      if (c.stack.length >= 8) { // a 9th stone: the cairn topples
        this.topple(c, rand(-1, 1), rand(-1, 1), 300);
        b.vx = rand(-120, 120); b.vy = rand(-120, 120); b.z = c.h + 1; b.ignore = c; b.ignoreT = 0.3;
        return;
      }
      const last = c.stack[c.stack.length - 1];
      const ox = clamp((last ? last.ox : 0) + dx * 0.5, -16, 16), oy = clamp((last ? last.oy : 0) + dy * 0.5, -16, 16);
      c.stack.push({ st: b.st, ox, oy, rot: b.rot });
      this.restack(c);
      c.wob = 0.06 + c.stack.length * 0.012; c.wt = 0;
      c.vx *= 0.3; c.vy *= 0.3;
      b.dead = true;
      sfx.play('click', { x: c.x / this.W, vol: 0.55, pitch: 0.45 + Math.random() * 0.1 });
      sfx.play('plunk', { x: c.x / this.W, vol: 0.3, pitch: 0.6 + c.stack.length * 0.06 });
      const [px, py] = this.project(T.x, T.y, c.h);
      this.fx.burst(px, py, { count: 10, color: '220,240,255', speed: 180, size: 10, life: 0.45 });
      return;
    }
    // glance off: the falling stone skids away, the cairn takes the knock
    const I = b.st.m * vi * (1.3 - Math.min(1, d / (T.r + b.st.r)) * 0.6);
    let nx, ny;
    if (d > 1) { nx = dx / d; ny = dy / d; } else { const a = rand(0, TAU); nx = Math.cos(a); ny = Math.sin(a); }
    c.vx -= nx * I * 0.1 / c.M; c.vy -= ny * I * 0.1 / c.M;
    c.wob = Math.min(0.4, c.wob + I / (c.M * 3500)); c.wt = 0;
    if (c.stack.length && I > this.stability(c)) this.topple(c, -nx, -ny, I / c.M);
    b.z = c.h + 0.5; b.vz = vi * 0.22;
    const kick = 100 + vi * 0.15;
    b.vx += nx * kick; b.vy += ny * kick;
    b.vr = rand(-9, 9); b.bounces++; b.gentle = false;
    b.ignore = c; b.ignoreT = 0.25;
    this.clack(b.x, Math.min(1, I / 2500), b.st);
  }

  hitGround(b) {
    const vi = -b.vz, P = b.st.m * vi / 1400;
    const pool = this.inPool(b.x, b.y);
    if (pool) {
      const hs = Math.hypot(b.vx, b.vy);
      if (b.skip && b.skips < 4 && hs > 380) {
        // skip: a quick touch of the water, a small ripple, off again
        b.skips++;
        b.z = 0.5; b.vz = 140 + hs * 0.1; b.vx *= 0.72; b.vy *= 0.72;
        this.queueSplash(b.x, b.y, 0.9, 0.7, 0);
        this.addRing(b.x, b.y, 0.45, pool);
        this.crowns.push({ x: b.x, y: b.y, t: 0, r: b.st.r * 0.6, P: 0.25 });
        this.spray(b.x, b.y, 6, 0.6, b.vx * 0.3, b.vy * 0.3);
        sfx.play('plunk', { x: b.x / this.W, vol: 0.35, pitch: 1.5 + b.skips * 0.15 });
        return;
      }
      this.enterWater(b, vi, pool);
      return;
    }
    if (vi > 260 && b.bounces < 3) {
      // clack and bounce: the rock is uneven, so it kicks sideways a little
      b.z = 0.5; b.vz = vi * 0.28; b.bounces++;
      const a = rand(0, TAU), kick = rand(30, 120) / Math.sqrt(b.st.m + 0.2) * (b.gentle ? 0.35 : 1);
      b.vx = b.vx * 0.7 + Math.cos(a) * kick; b.vy = b.vy * 0.7 + Math.sin(a) * kick;
      b.vr = rand(-6, 6);
      this.clack(b.x, Math.min(1, P), b.st);
      if (b.bounces === 1) {
        this.fx.burst(b.x, b.y, { count: 6 + (P * 8 | 0), color: '230,236,242', speed: 140 + P * 120, size: 10 + b.st.r * 0.2, life: 0.5 });
        this.queueSplash(b.x, b.y, 0.25 + Math.min(0.6, P * 0.3), 0.8, 0);
      }
    } else {
      b.z = 0; b.vz = 0; b.state = 'rock';
      if (vi > 80) this.clack(b.x, Math.min(0.5, P * 0.5), b.st);
    }
    this.knockNearby(b, vi);
  }

  enterWater(b, vi, pool) {
    b.state = 'water'; b.z = 0; b.vz = 0; b.sink = 0; b.bub = 1.6;
    b.vx *= 0.25; b.vy *= 0.25;
    this.splash(b.x, b.y, b.st, vi, pool);
    this.knockNearby(b, vi * 0.5);
  }

  // the big one: a stone hits the water
  splash(x, y, st, vi, pool) {
    const P = st.m * Math.max(0.15, vi / 1400), sp = Math.sqrt(P), W = this.W;
    const A = clamp(1.1 + 1.7 * sp, 0.6, 5.5), S = 0.7 + st.r / 32;
    this.queueSplash(x, y, A, S, 0);
    this.queueSplash(x, y, -A * 0.45, S * 0.7, 0.12);   // the rebound jet
    if (P > 0.8) this.queueSplash(x, y, A * 0.35, S * 1.5, 0.3);
    this.addRing(x, y, clamp(0.45 + sp * 0.55, 0.3, 1.8), pool);
    this.addRing(x, y, clamp(0.25 + sp * 0.3, 0.2, 1), pool, -0.18);
    this.crowns.push({ x, y, t: 0, r: st.r, P });
    this.spray(x, y, Math.round((this.app.lite ? 5 : 9) + (this.app.lite ? 7 : 14) * sp), sp, 0, 0);
    this.pushSteam(x, y, 70 + st.r * 1.6, P);
    this.fx.burst(x, y, { count: 6 + Math.min(14, P * 6 | 0), color: '235,248,255', speed: 220 + sp * 120, size: 30 + st.r * 0.4, life: 0.7 });
    this.addBubbles(x, y, 6 + Math.min(20, P * 6 | 0), st.r * 0.7, 1 + sp * 0.2);
    const sz = st.r / 80;
    if (st.kind === 0) sfx.play('plunk', { x: x / W, vol: 0.4, pitch: 0.75 + Math.random() * 0.15 });
    sfx.play('splash', { x: x / W, vol: clamp(0.3 + sp * 0.3, 0.3, 1), pitch: clamp(1.45 - sz * 1.1, 0.5, 1.5) });
    if (st.kind === 2) { sfx.play('boom', { x: x / W, vol: 0.32, pitch: 0.55 }); setTimeout(() => sfx.play('splash', { x: x / W, vol: 0.45, pitch: 0.8 }), 160); }
  }

  // crown droplets: arc out, fall back, and ripple where they land
  spray(x, y, n, sp, bvx, bvy) {
    const cap = this.app.lite ? 70 : 150;
    for (let k = 0; k < n && this.drops.length < cap; k++) {
      const a = rand(0, TAU), v = rand(90, 280) * (0.7 + 0.45 * sp);
      this.drops.push({ x, y, z: 4, vx: Math.cos(a) * v + bvx, vy: Math.sin(a) * v + bvy, vz: rand(420, 820) * (0.6 + 0.3 * Math.min(2, sp)), r: rand(2.5, 5.5) * (0.8 + 0.25 * Math.min(2, sp)) });
    }
  }

  addRing(x, y, amp, pool, t = 0) {
    if (this.rings.length >= 36) this.rings.shift();
    this.rings.push({ x, y, amp, pool, t });
  }

  queueSplash(x, y, amount, size, delay) {
    if (this.splq.length < 40) this.splq.push([x / this.W, y / this.H, amount, size, delay]);
  }

  pushSteam(x, y, Rpx, P) {
    const gx = (x / this.W) * GW, gy = (y / this.H) * GH, R = Rpx / (this.W / GW), d = this.dens;
    const add = Math.min(0.5, 0.2 + P * 0.08);
    for (let j = Math.max(0, gy - R * 2 | 0); j < Math.min(GH, gy + R * 2 + 1); j++)
      for (let i = Math.max(0, gx - R * 2 | 0); i < Math.min(GW, gx + R * 2 + 1); i++) {
        const q = Math.hypot(i - gx, j - gy) / R;
        if (q < 1) d[j * GW + i] *= q * q * 0.8;
        else if (q < 2) d[j * GW + i] = Math.min(1.3, d[j * GW + i] + add * (1 - Math.abs(q - 1.5) * 2));
      }
  }

  // a stone landing next to others shoves them
  knockNearby(b, vi) {
    for (const c of this.bodies) {
      if (c === b || c.state === 'air' || c.dying) continue;
      const dx = c.x - b.x, dy = c.y - b.y, d = Math.hypot(dx, dy), reach = (b.st.r + c.st.r) * 1.2;
      if (d > reach || d < 0.01) continue;
      const I = b.st.m * vi * (1 - d / reach);
      const k = (c.state === 'water' ? 0.06 : 0.18) * I / c.M;
      c.vx += (dx / d) * Math.min(500, k); c.vy += (dy / d) * Math.min(500, k);
      c.wob = Math.min(0.4, c.wob + I / (c.M * 5000)); c.wt = 0;
      if (c.state === 'rock' && c.stack.length && I > this.stability(c) * 1.3) this.topple(c, dx / d, dy / d, I / c.M);
    }
  }

  clack(x, k, st) {
    if (this.clackCool > 0 && k < 0.5) return;
    this.clackCool = 0.05;
    const p = clamp(1.15 - st.r / 90, 0.3, 1.1);
    sfx.play('click', { x: x / this.W, vol: 0.25 + 0.45 * k, pitch: p * 0.5 });
    sfx.play('tick', { x: x / this.W, vol: 0.12 + 0.35 * k, pitch: p * 0.6 });
    if (st.kind === 2 && k > 0.3) sfx.play('boom', { x: x / this.W, vol: 0.25 * k, pitch: 0.7 });
  }

  // ------------------------------------------------------------------ update
  update(dt, field) {
    const { W, H } = this;
    dt = Math.min(dt, 0.05);
    this.time += dt;
    this.hands.update(dt, field, W, H);
    const beat = this.clock.update(dt, this.app.music);

    // ---- steam: regrow toward the base, cleared by hands, boosted by cups/geyser
    const d = this.dens, regrow = Math.min(1, dt * 0.22);
    for (let k = 0; k < d.length; k++) d[k] += (this.base[k] - d[k]) * regrow;
    for (const list of [field.touches, field.hovers]) for (const b of list) {
      const hx = b.x * GW, hy = b.y * GH, R = 8;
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

    // ---- touches: ripples come from the backdrop; hands dragged through a pool push a wake and
    // stir the stones; holding still drops another stone (to stack a cairn)
    this.splashCool -= dt;
    this.clackCool -= dt;
    const tracked = this.tracker.update(dt, field.touches);
    for (const t of tracked) {
      const pool = this.inPool(t.x, t.y);
      if (t.down && this.splashCool <= 0 && pool) {
        this.splashCool = 0.35;
        sfx.play('splash', { x: t.x / W, vol: 0.18, pitch: rand(1.1, 1.4) });
      }
      const sp = t.down ? 0 : Math.hypot(t.x - t.px, t.y - t.py) / Math.max(dt, 1e-3);
      t.wake = (t.wake || 0) - dt;
      if (pool && sp > 140 && t.wake <= 0) {
        t.wake = 0.06;
        this.queueSplash(t.x, t.y, clamp(sp / 1400, 0.15, 0.6), 0.85, 0);
        if (Math.random() < 0.5) this.addRing(t.x, t.y, clamp(sp / 2500, 0.1, 0.35), pool);
      }
      if (sp > 60) {
        // a moving hand sweeps the stones along (in the water more easily than on the rocks)
        const hvx = (t.x - t.px) / Math.max(dt, 1e-3), hvy = (t.y - t.py) / Math.max(dt, 1e-3);
        for (const c of this.bodies) {
          if (c.state === 'air' || c.dying) continue;
          const dx = c.x - t.x, dy = c.y - t.y, dd = Math.hypot(dx, dy), R = c.st.r + 45;
          if (dd < R) {
            const k = (1 - dd / R) * Math.min(1, dt * (c.state === 'water' ? 9 : 5) / Math.max(0.5, c.M));
            const f = c.state === 'water' ? 0.8 : 0.6;
            c.vx += (hvx * f - c.vx) * k; c.vy += (hvy * f - c.vy) * k;
          }
        }
      }
      if (t.still > 0.75) {
        this.dropAt(t.ax, t.ay);
        // mutate the tracker's copy so the next stone needs another short hold
        const live = this.tracker.list.find((q) => q.id === t.id);
        if (live) live.still = -0.25;
      }
    }

    // ---- hands: hover holds a stone above its landing spot; touching lets it go
    for (const h of this.hands.list) {
      if (!h.st) {
        // a hand that just reappeared (the sensor lost it for a moment) keeps the stone it held
        const f = this.hands.fading.find((q) => q.st && Math.hypot(q.x - h.x, q.y - h.y) < 220);
        if (f) { h.st = f.st; f.st = null; h.vx = f.vx; h.vy = f.vy; } else h.st = this.pickStone();
      }
      // recent peak hand speed (a flick is over before the hand touches down)
      const hs = Math.hypot(h.vx, h.vy);
      h.pk = (h.pk || 0) * Math.exp(-dt * 5);
      if (hs >= h.pk) { h.pk = hs; h.pvx = h.vx; h.pvy = h.vy; }
      const r = h.edgeRot ?? h.rot;
      h.ax = h.x + Math.sin(r) * 46; h.ay = h.y - Math.cos(r) * 46;
      h.snap = h.state === 'hover' && Math.hypot(h.vx, h.vy) < GENTLE ? this.snapTarget(h.ax, h.ay) : null;
      if (h.tapped) {
        this.release(h);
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
    if (this.bubbles.length && this.bubbles[0].t >= 0) this.bubbles = this.bubbles.filter((b) => b.t < b.life + 0.3);

    this.updateStones(dt);
    this.updateWater(dt);
    this.fx.update(dt);
  }

  updateStones(dt) {
    const { W, H } = this, B = this.bodies;
    for (const b of B) {
      b.age += dt;
      b.wob *= Math.exp(-dt * 3.5);
      b.wt += dt;
      if (b.ignoreT > 0 && (b.ignoreT -= dt) <= 0) b.ignore = null;
      if (b.dying) { b.fade -= dt / 1.2; if (b.fade <= 0) b.dead = true; }
      if (b.state === 'air') {
        const z0 = b.z;
        b.vz -= G * dt;
        b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
        b.rot += b.vr * dt;
        if (b.x < 20 || b.x > W - 20) b.vx = -b.vx * 0.5, b.x = clamp(b.x, 20, W - 20);
        if (b.y < 20 || b.y > H - 20) b.vy = -b.vy * 0.5, b.y = clamp(b.y, 20, H - 20);
        // the top of a stone / cairn on dry rock?
        let hit = null;
        for (const c of B) {
          if (c === b || c.state !== 'rock' || c.dying || c === b.ignore) continue;
          const T = this.topOf(c);
          if (z0 >= T.h - 2 && b.z <= T.h && Math.hypot(b.x - T.x, b.y - T.y) < T.r * 0.8 + b.st.r * 0.5 && (!hit || T.h > hit.h)) hit = c;
        }
        if (hit) this.hitTop(b, hit, -b.vz);
        else if (b.z <= 0) this.hitGround(b);
        continue;
      }
      // settled: slide / roll with friction
      const sp = Math.hypot(b.vx, b.vy);
      if (sp > 0.5) {
        const wet = b.state === 'water';
        const f = wet ? 4.5 : b.stack.length ? 6 : 3;
        const k = Math.exp(-f * dt), dec = Math.max(0, 1 - (wet ? 10 : 70) * dt / sp);
        b.vx *= k * dec; b.vy *= k * dec;
        b.x += b.vx * dt; b.y += b.vy * dt;
        if (!b.stack.length) b.rot += (b.vx >= 0 ? 1 : -1) * sp / b.st.r * dt * (wet ? 0.3 : 0.8);
      } else { b.vx = b.vy = 0; }
      if (b.x < b.st.r || b.x > W - b.st.r) { b.vx = -b.vx * 0.4; b.x = clamp(b.x, b.st.r, W - b.st.r); }
      if (b.y < b.st.r || b.y > H - b.st.r) { b.vy = -b.vy * 0.4; b.y = clamp(b.y, b.st.r, H - b.st.r); }
      const pool = this.inPool(b.x, b.y);
      if (b.state === 'rock' && pool && !b.stack.length) {
        // rolled off the rocks into a pool
        this.enterWater(b, Math.max(300, sp * 1.4), pool);
      } else if (b.state === 'rock' && pool && b.stack.length) {
        b.vx -= b.vx * Math.min(1, dt * 10); b.vy -= b.vy * Math.min(1, dt * 10);
      } else if (b.state === 'water') {
        b.sink = Math.min(1, b.sink + dt / 0.9);
        if (b.bub > 0) { b.bub -= dt; if (Math.random() < dt * 14 * b.bub) this.addBubbles(b.x, b.y, 1, b.st.r * 0.4, 0.7); }
        if (!pool) { // the pool bed slopes back toward the middle
          let best = POOLS[0], bd = Infinity;
          for (const p of POOLS) { const q = Math.hypot(b.x / W - p[0], b.y / H - p[1]); if (q < bd) { bd = q; best = p; } }
          b.vx += (best[0] * W - b.x) * dt * 3; b.vy += (best[1] * H - b.y) * dt * 3;
        }
      }
    }
    // stone-stone collisions (rigid circles; settled stones only)
    const n = B.length;
    for (let i = 0; i < n; i++) {
      const a = B[i];
      if (a.state === 'air' || a.dead) continue;
      for (let j = i + 1; j < n; j++) {
        const c = B[j];
        if (c.state === 'air' || c.dead) continue;
        const dx = c.x - a.x, dy = c.y - a.y, rr = (a.st.r + c.st.r) * 0.92;
        const d2 = dx * dx + dy * dy;
        if (d2 >= rr * rr || d2 < 1e-4) continue;
        const d = Math.sqrt(d2), nx = dx / d, ny = dy / d;
        const ia = 1 / a.M, ic = 1 / c.M, over = rr - d;
        a.x -= nx * over * ia / (ia + ic); a.y -= ny * over * ia / (ia + ic);
        c.x += nx * over * ic / (ia + ic); c.y += ny * over * ic / (ia + ic);
        const vn = (c.vx - a.vx) * nx + (c.vy - a.vy) * ny;
        if (vn >= 0) continue;
        const wet = a.state === 'water' || c.state === 'water';
        const J = -(1 + (wet ? 0.15 : 0.45)) * vn / (ia + ic);
        a.vx -= J * nx * ia; a.vy -= J * ny * ia;
        c.vx += J * nx * ic; c.vy += J * ny * ic;
        a.vr += rand(-1, 1) * J * ia * 0.01; c.vr += rand(-1, 1) * J * ic * 0.01;
        for (const s of [a, c]) if (s.stack.length) {
          s.wob = Math.min(0.4, s.wob + J / (s.M * 900)); s.wt = 0;
          if (J > this.stability(s) * 0.6) this.topple(s, s === a ? -nx : nx, s === a ? -ny : ny, J / s.M);
        }
        if (!wet && J > 40) this.clack((a.x + c.x) / 2, Math.min(1, J / 600), a.st.r > c.st.r ? a.st : c.st);
      }
    }
    if (B.some((b) => b.dead)) this.bodies = B.filter((b) => !b.dead);
    this.cap();
  }

  updateWater(dt) {
    // flush queued splashes into the GPU ripple sim (a few per frame, leaving room for others)
    const bd = this.app.backdrop;
    let sent = 0;
    for (let i = 0; i < this.splq.length; i++) {
      const s = this.splq[i];
      s[4] -= dt;
      if (s[4] <= 0 && sent < 4) { bd?.splash(s[0], s[1], s[2], s[3]); sent++; s[4] = -99; }
    }
    if (sent) this.splq = this.splq.filter((s) => s[4] !== -99);

    // ring waves move at the GPU sim's speed (2 steps per frame, ~0.7 cells per step, 4 px cells)
    const speed = 5.6 * clamp(this.app.fps || 60, 20, 60);
    this.ringSpeed = speed;
    for (const r of this.rings) r.t += dt;
    if (this.rings.length && this.rings[0].t > 1.9) this.rings = this.rings.filter((r) => r.t <= 1.9);
    // waves nudge the stones on the pool bed
    for (const b of this.bodies) {
      if (b.state !== 'water') continue;
      b.wx = 0; b.wy = 0;
      for (const r of this.rings) {
        if (r.t <= 0) continue;
        const dx = b.x - r.x, dy = b.y - r.y, dd = Math.hypot(dx, dy), R = r.t * speed;
        const off = dd - R;
        if (dd > b.st.r && off > -40 && off < 40) { // (not its own splash)
          const k = r.amp * (1 - r.t / 1.9) * Math.exp(-off * off / 300);
          b.vx += (dx / dd) * k * 700 * dt / (b.M + 0.5); b.vy += (dy / dd) * k * 700 * dt / (b.M + 0.5);
          b.wx += (dx / dd) * k * 7; b.wy += (dy / dd) * k * 7;
        }
      }
    }
    // droplets
    for (const p of this.drops) {
      p.vz -= G * dt * 0.9;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.z <= 0) {
        p.dead = true;
        const pool = this.inPool(p.x, p.y);
        if (pool) {
          if (Math.random() < 0.45) this.queueSplash(p.x, p.y, 0.3, 0.4, 0);
          if (Math.random() < 0.35) this.addRing(p.x, p.y, 0.12, pool);
        }
      }
    }
    if (this.drops.some((p) => p.dead)) this.drops = this.drops.filter((p) => !p.dead);
    for (const c of this.crowns) c.t += dt;
    if (this.crowns.length && this.crowns[0].t > 0.6) this.crowns = this.crowns.filter((c) => c.t <= 0.6);
  }

  erupt() {
    this.geyser = 3;
    const [x, y] = [POOLS[0][0] * this.W, POOLS[0][1] * this.H];
    this.addBubbles(x, y, 60, 140, 1.8);
    for (let k = 0; k < 5; k++) this.app.backdrop?.splash(POOLS[0][0] + rand(-0.04, 0.04), POOLS[0][1] + rand(-0.06, 0.06), 2, 2.5);
    this.addRing(x, y, 1.6, POOLS[0]);
    this.addRing(x, y, 1, POOLS[0], -0.25);
    this.spray(x, y, this.app.lite ? 20 : 40, 2.2, 0, 0);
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
    const beat = this.clock, t = this.time;
    const B = this.bodies;

    // stones on the pool beds, under the water
    for (const b of B) if (b.state === 'water') this.renderSunk(ctx, b);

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

    this.renderRings(ctx);
    this.renderCrowns(ctx, false);

    // stones and cairns on the rocks, back to front
    const S = this._sorted;
    S.length = 0;
    for (const b of B) if (b.state === 'rock') S.push(b);
    S.sort((a, b) => a.y - b.y);
    for (const c of S) this.renderCairn(ctx, c);
    // shadows of falling stones (they converge on the landing spot)
    for (const b of B) {
      if (b.state !== 'air') continue;
      const gh = this.groundUnder(b), up = Math.max(0, b.z - gh), wet = this.inPool(b.x, b.y);
      const [gx, gy] = this.project(b.x, b.y, gh);
      const k = 1 + up / 420, rw = b.st.r * 1.1 * k, rh = rw * b.st.aspect;
      ctx.globalAlpha = clamp(0.55 - up / 1100, 0.12, 0.55) * (wet ? 0.5 : 1) * b.fade;
      ctx.drawImage(glowSprite('0,0,0', 64), gx - rw + 10 + up * 0.05, gy - rh + 13 + up * 0.07, rw * 2, rh * 2);
    }
    ctx.globalAlpha = 1;

    // steam
    const m = this.maskImg.data, d = this.dens;
    for (let k = 0; k < d.length; k++) { m[k * 4] = m[k * 4 + 1] = m[k * 4 + 2] = 255; m[k * 4 + 3] = clamp(d[k], 0, 1) * 255; }
    this.maskG.putImageData(this.maskImg, 0, 0);
    const g = this.workG;
    g.globalCompositeOperation = 'copy';
    g.imageSmoothingEnabled = true;
    g.drawImage(this.mask, 0, 0, SW, SH);
    g.globalCompositeOperation = 'source-in';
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

    // splash crowns and droplets, then stones in the air (above the steam)
    this.renderCrowns(ctx, true);
    this.renderDrops(ctx);
    S.length = 0;
    for (const b of B) if (b.state === 'air') S.push(b);
    S.sort((a, b) => a.z - b.z);
    for (const b of S) {
      const [x, y, sc] = this.project(b.x, b.y, b.z);
      this.drawStone(ctx, b.st, x, y, sc, b.rot, b.fade, false);
    }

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

    if (!B.length) {
      const a = (0.55 + 0.3 * Math.sin(t * 1.5)) * (1 - Math.min(1, this.hands.list.length));
      haloTextBoth(ctx, 'HOVER TO PICK UP A STONE', W / 2, H / 2, 370, { font: 'bold 40px system-ui, sans-serif', color: '#fff4e0', alpha: a });
      haloTextBoth(ctx, 'touch to drop it: splash the pools, stack a cairn, knock it over', W / 2, H / 2, 320, { font: '600 28px system-ui, sans-serif', color: '#d8f2ff', alpha: a * 0.9 });
    }
  }

  // height of whatever a falling stone would land on
  groundUnder(b) {
    let h = 0;
    for (const c of this.bodies) {
      if (c === b || c.state !== 'rock' || c.dying || c === b.ignore || c.h > b.z + 1) continue;
      const T = this.topOf(c);
      if (T.h > h && Math.hypot(b.x - T.x, b.y - T.y) < T.r * 0.8 + b.st.r * 0.5) h = T.h;
    }
    return h;
  }

  drawStone(ctx, st, x, y, sc, rot, alpha, uw) {
    const w = st.r * 2 * sc, h = w * st.aspect;
    ctx.globalAlpha = alpha;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.drawImage(uw ? SPR.uw[st.spr] : SPR.img[st.spr], -w / 2, -h / 2, w, h);
    ctx.restore();
  }

  // a stone on the pool bed: soft, blue-green, a little smaller (deeper), swayed by passing waves
  renderSunk(ctx, b) {
    const k = b.sink, t = this.time;
    const wx = (b.wx || 0) + Math.sin(t * 2.3 + b.id) * 1.5 * k, wy = (b.wy || 0) + Math.cos(t * 1.9 + b.id) * 1.2 * k;
    const [x, y, sc] = this.project(b.x + wx, b.y + wy, -70 * k);
    if (k < 1) this.drawStone(ctx, b.st, x, y, sc, b.rot, (1 - k) * b.fade, false);
    this.drawStone(ctx, b.st, x, y, sc, b.rot, (0.25 + 0.45 * k) * b.fade, true);
    ctx.globalAlpha = 1;
  }

  // ring waves on the water: a bright crest and a dark trough, clipped to the pool
  renderRings(ctx) {
    if (!this.rings.length) return;
    const { W, H } = this, speed = this.ringSpeed || 336;
    const boost = this.app.backdrop?.ok === false ? 2.2 : 0.8;
    for (const p of POOLS) {
      let any = false;
      for (const r of this.rings) if (r.pool === p && r.t > 0) { any = true; break; }
      if (!any) continue;
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(p[0] * W, p[1] * H, p[2] * W * 1.08, p[3] * H * 1.08, 0, 0, TAU);
      ctx.clip();
      for (const r of this.rings) {
        if (r.pool !== p || r.t <= 0) continue;
        const k = r.t / 1.9, R = r.t * speed, a = Math.min(0.55, r.amp * 0.32) * (1 - k) * (1 - k) * boost;
        if (a < 0.01) continue;
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = a * 0.7;
        ctx.strokeStyle = 'rgb(0,28,36)';
        ctx.lineWidth = 4 + r.amp * 6;
        ctx.beginPath(); ctx.arc(r.x, r.y, Math.max(1, R - 9 - r.amp * 4), 0, TAU); ctx.stroke();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = a;
        ctx.strokeStyle = 'rgb(200,245,255)';
        ctx.lineWidth = 2 + r.amp * 4;
        ctx.beginPath(); ctx.arc(r.x, r.y, R, 0, TAU); ctx.stroke();
      }
      ctx.restore();
    }
  }

  // splash crowns: a dark cavity, a white ring of spray, and for big stones a column that leaps up
  renderCrowns(ctx, above) {
    if (!this.crowns.length) return;
    ctx.save();
    for (const c of this.crowns) {
      const k = c.t / 0.6, sp = Math.sqrt(c.P);
      if (!above) {
        if (k < 0.45) {
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = (0.45 - k) * 1.3;
          ctx.drawImage(glowSprite('0,18,26', 64), c.x - c.r * 1.6, c.y - c.r * 1.6, c.r * 3.2, c.r * 3.2);
        }
        continue;
      }
      ctx.globalCompositeOperation = 'lighter';
      const R = c.r * (0.7 + k * 1.5) + sp * 26 * k;
      ctx.globalAlpha = (1 - k) * 0.85;
      ctx.strokeStyle = 'rgb(225,248,255)';
      ctx.lineWidth = (1 - k) * (5 + sp * 5);
      ctx.beginPath(); ctx.ellipse(c.x, c.y, R, R * 0.92, 0, 0, TAU); ctx.stroke();
      if (c.P > 0.6 && c.t > 0.12 && c.t < 0.6) {
        const q = (c.t - 0.12) / 0.48, jh = Math.sin(q * Math.PI) * Math.min(220, 70 * sp);
        const [x, y, sc] = this.project(c.x, c.y, jh);
        const s = (14 + sp * 10) * sc * (1.2 - q * 0.5);
        ctx.globalAlpha = 0.8 * (1 - q * 0.6);
        ctx.drawImage(glowSprite('235,250,255', 64), x - s, y - s, s * 2, s * 2);
      }
    }
    ctx.restore();
  }

  renderDrops(ctx) {
    if (!this.drops.length) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const spr = glowSprite('225,248,255', 32);
    for (const p of this.drops) {
      const [x, y, sc] = this.project(p.x, p.y, p.z);
      const s = p.r * sc * 2.2;
      ctx.globalAlpha = 0.95;
      ctx.drawImage(spr, x - s, y - s, s * 2, s * 2);
    }
    ctx.restore();
  }

  // The stone a hovering hand holds: high above its landing spot (big, with parallax), swaying a
  // little, its soft shadow (and a target ring) on the spot it will land.
  renderHeld(ctx) {
    const t = this.time;
    for (const h of this.hands.list.concat(this.hands.fading)) {
      const a = h.hover;
      if (a < 0.03 || !h.st) continue;
      const st = h.st;
      const T = h.snap ? this.topOf(h.snap) : null;
      const base = T ? T.h : 0;
      const tx = T ? T.x : h.ax, ty = T ? T.y : h.ay;
      const [gx, gy] = this.project(tx, ty, base);
      const rx = st.r * 1.15, ry = rx * 0.85;
      // landing mark
      ctx.save();
      ctx.globalAlpha = a * 0.45;
      ctx.drawImage(glowSprite('0,0,0', 64), gx - rx * 1.3 + 14, gy - ry * 1.3 + 18, rx * 2.6, ry * 2.6);
      ctx.globalAlpha = a * (0.45 + 0.25 * Math.sin(t * 5));
      ctx.strokeStyle = T ? 'rgba(255,236,190,0.95)' : 'rgba(255,244,225,0.95)';
      ctx.lineWidth = 3;
      ctx.setLineDash([10, 9]);
      ctx.lineDashOffset = -t * 30;
      ctx.beginPath(); ctx.ellipse(gx, gy, rx, ry, 0, 0, TAU); ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
      // the held stone, gently swinging
      const hh = base + HOLD_H + Math.sin(t * 2.1 + h.id) * 12;
      const [x, y, sc] = this.project(tx + Math.sin(t * 1.7 + h.id) * 6, ty, hh);
      this.drawStone(ctx, st, x, y, sc, (h.edgeRot ?? h.rot) + Math.sin(t * 1.3 + h.id) * 0.1, a, false);
    }
    ctx.globalAlpha = 1;
  }

  renderCairn(ctx, c) {
    const fade = c.fade;
    ctx.save();
    // ground shadow
    const [bx, by] = this.project(c.x, c.y, 0);
    const r = c.st.r;
    ctx.globalAlpha = 0.55 * fade;
    ctx.drawImage(glowSprite('0,0,0', 64), bx - r * 1.25 + 12, by - r * 1.0 + 15, r * 2.5, r * 2.0);
    const lift = this.hop * (c.stack.length ? 6 : 3);
    let [x, y, sc] = this.project(c.x, c.y, c.st.thick * 0.5 + lift * 0.3);
    this.drawStone(ctx, c.st, x, y, sc, c.rot, fade, false);
    let h = c.st.thick;
    c.stack.forEach((s, k) => {
      const sway = Math.sin(c.wt * 14) * c.wob * (k + 1) * 40;
      [x, y, sc] = this.project(c.x + s.ox + sway, c.y + s.oy, h + s.st.thick * 0.5 + lift * (k + 1) * 0.6);
      const w = s.st.r * 2 * sc, hh = w * s.st.aspect;
      // this stone's shadow falls on the one below
      ctx.globalAlpha = 0.45 * fade;
      ctx.drawImage(glowSprite('0,0,0', 64), x - w * 0.55 + 10, y - hh * 0.55 + 13, w * 1.1, hh * 1.1);
      this.drawStone(ctx, s.st, x, y, sc, s.rot + sway * 0.004, fade, false);
      if (k >= 3 && k === c.stack.length - 1) {
        // a little snow cap on tall cairns
        ctx.globalAlpha = fade;
        ctx.fillStyle = 'rgba(250,252,255,0.92)';
        ctx.beginPath(); ctx.ellipse(x - w * 0.08, y - hh * 0.1, w * 0.24, hh * 0.2, 0.3, 0, TAU); ctx.fill();
      }
      h += s.st.thick;
    });
    ctx.restore();
  }
}

// ---------------------------------------------------------------------------- stone sprites
// pebbles: smooth, colourful; palm stones: river stones; boulders: rough granite with lichen
const LOOKS = [
  // [kind, sprite px, rgb, roughness, vein, lichen]
  [0, 112, [176, 156, 128], 0.02, 0, 0], [0, 112, [168, 164, 156], 0.02, 1, 0], [0, 112, [132, 78, 62], 0.025, 0, 0],
  [0, 112, [84, 92, 106], 0.02, 1, 0], [0, 112, [158, 142, 104], 0.03, 0, 0], [0, 112, [58, 60, 64], 0.02, 1, 0],
  [1, 160, [120, 118, 112], 0.03, 0, 0], [1, 160, [96, 100, 108], 0.03, 1, 0], [1, 160, [138, 122, 104], 0.035, 0, 0],
  [1, 160, [80, 82, 86], 0.03, 0, 0], [1, 160, [150, 140, 128], 0.03, 1, 0], [1, 160, [110, 96, 84], 0.035, 0, 0],
  [2, 192, [96, 94, 90], 0.09, 0, 1], [2, 192, [118, 106, 96], 0.08, 1, 1], [2, 192, [72, 74, 80], 0.1, 0, 0], [2, 192, [132, 124, 112], 0.08, 0, 1],
];

function makeSprites() {
  const img = [], uw = [], byKind = [[], [], []];
  LOOKS.forEach((L, i) => {
    const c = makeStone(i, L);
    img.push(c);
    byKind[L[0]].push(i);
    // the same stone seen through hot-spring water: soft and blue-green
    const u = canvas(c.width, c.height), g = u.getContext('2d');
    g.filter = 'blur(2.5px)';
    g.drawImage(c, 0, 0);
    g.filter = 'none';
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = 'rgba(14,66,76,0.68)';
    g.fillRect(0, 0, u.width, u.height);
    uw.push(u);
  });
  return { img, uw, byKind };
}

// A stone lit from the upper left, with grain, mottling, maybe a quartz vein / lichen, and a sheen.
function makeStone(i, [kind, w, [R, G, B], rough, vein, lichen]) {
  const h = w, c = canvas(w, h), g = c.getContext('2d');
  g.save();
  g.beginPath();
  const pts = kind === 2 ? 40 : 28, rr = [];
  const lob = rand(0, TAU), lob2 = rand(0, TAU), lob3 = rand(0, TAU);
  for (let k = 0; k < pts; k++) {
    const a = (k / pts) * TAU;
    rr.push(0.86 + 0.07 * Math.cos(2 * a + lob) + 0.04 * Math.cos(3 * a + lob2) + (kind === 2 ? 0.05 * Math.cos(5 * a + lob3) : 0) + Math.random() * rough);
  }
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
  // grain and mottling (coarser on boulders, finer on pebbles)
  const n = makeNoise(i * 13 + 5), sc = w / (kind === 0 ? 12 : kind === 1 ? 9 : 7), grain = kind === 2 ? 26 : kind === 0 ? 16 : 34;
  const im = g.getImageData(0, 0, w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 4, v = (n(x / sc, y / sc, 4) - 0.5) * 60 + (Math.random() - 0.5) * grain;
    im.data[o] = clamp(im.data[o] + v, 0, 255); im.data[o + 1] = clamp(im.data[o + 1] + v, 0, 255); im.data[o + 2] = clamp(im.data[o + 2] + v, 0, 255);
  }
  g.putImageData(im, 0, 0);
  if (vein) { // a quartz vein
    g.strokeStyle = 'rgba(240,235,225,0.55)';
    g.lineWidth = w / 40;
    g.beginPath(); g.moveTo(0, h * rand(0.45, 0.7)); g.bezierCurveTo(w * 0.3, h * rand(0.35, 0.55), w * 0.6, h * rand(0.55, 0.8), w, h * rand(0.3, 0.5)); g.stroke();
  }
  if (kind === 2) { // a crack
    g.strokeStyle = 'rgba(20,18,16,0.5)';
    g.lineWidth = 2;
    g.beginPath(); g.moveTo(w * 0.2, h * 0.25); g.lineTo(w * 0.42, h * 0.48); g.lineTo(w * 0.5, h * 0.78); g.stroke();
  }
  if (lichen) { // a few soft patches of pale lichen
    const lx = rand(w * 0.3, w * 0.6), ly = rand(h * 0.3, h * 0.6);
    for (let k = 0; k < 26; k++) {
      g.fillStyle = `rgba(${rand(140, 175) | 0},${rand(150, 175) | 0},${rand(100, 125) | 0},${rand(0.12, 0.28)})`;
      g.beginPath(); g.ellipse(lx + rand(-w * 0.2, w * 0.2), ly + rand(-h * 0.2, h * 0.2), rand(3, 9), rand(2, 7), rand(0, TAU), 0, TAU); g.fill();
    }
  }
  const sh = g.createRadialGradient(w * 0.34, h * 0.3, 0, w * 0.34, h * 0.3, w * 0.25);
  sh.addColorStop(0, `rgba(255,255,255,${kind === 0 ? 0.26 : 0.16})`);
  sh.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = sh;
  g.fillRect(0, 0, w, h);
  g.restore();
  return c;
}
