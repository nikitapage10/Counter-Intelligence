// Shared helpers for the Colorado party scenes (hotsprings, fireworks, stargaze, champagne, disco):
//  - TouchTracker: gives touch blobs stable ids across frames (down / move / up), so scenes can tell
//    a fresh tap from a sliding hand and follow a finger stroke.
//  - beatClock: the app's music analyser when Music mode is on, otherwise a gentle internal clock,
//    so the scenes keep their rhythm (with music = true only when the real analyser is running).
//  - haloText / haloTextBoth: big text with a dark halo so it reads on a busy photo, from both sides.
//  - shadedSprite helpers for cheap "3D" lit spheres.

import { clamp } from '../fx.js';

export const TAU = Math.PI * 2;

export class TouchTracker {
  constructor(W, H) {
    this.W = W;
    this.H = H;
    this.list = [];
    this.nextId = 1;
  }

  // Returns the tracked touches: {id, x, y (px), age, still (s without moving much), down, sx, sy, dist}
  update(dt, blobs, maxJump = 170) {
    const prev = this.list, next = [];
    const used = new Set();
    for (const b of blobs) {
      const x = b.x * this.W, y = b.y * this.H;
      let best = null, bd = maxJump;
      for (const p of prev) {
        if (used.has(p)) continue;
        const d = Math.hypot(p.x - x, p.y - y);
        if (d < bd) { bd = d; best = p; }
      }
      if (best) {
        used.add(best);
        const moved = Math.hypot(best.ax - x, best.ay - y);
        const t = { ...best, px: best.x, py: best.y, x, y, age: best.age + dt, down: false, dist: best.dist + bd };
        if (moved > 34) { t.ax = x; t.ay = y; t.still = 0; } else t.still = best.still + dt;
        next.push(t);
      } else {
        next.push({ id: this.nextId++, x, y, px: x, py: y, sx: x, sy: y, ax: x, ay: y, age: 0, still: 0, down: true, dist: 0 });
      }
    }
    this.ups = prev.filter((p) => !used.has(p));
    this.list = next;
    return next;
  }
}

// Music when on; otherwise an internal metronome (bpm) with the same fields.
export class BeatClock {
  constructor(bpm = 112) {
    this.bpm = bpm;
    this.t = 0;
    this.phase = 0;
    this.count = 0;
    this.onBeat = false;
    this.drop = false;
    this.bass = 0;
    this.level = 0.3;
    this.music = false;
    this.spectrum = new Float32Array(32);
  }

  update(dt, music) {
    if (music) {
      this.music = true;
      this.onBeat = music.onBeat;
      this.drop = music.drop;
      this.bass = music.bass;
      this.level = music.level;
      this.phase = music.phase;
      if (music.onBeat) this.count++;
      this.spectrum = music.spectrum || this.spectrum;
      return this;
    }
    this.music = false;
    this.drop = false;
    this.phase += (dt * this.bpm) / 60;
    this.onBeat = false;
    if (this.phase >= 1) { this.phase -= 1; this.count++; this.onBeat = true; }
    this.bass = Math.max(this.onBeat ? 0.45 : 0, this.bass * Math.exp(-dt * 6));
    const sp = this.spectrum;
    for (let i = 0; i < sp.length; i++) sp[i] = clamp(this.bass * Math.exp(-i / 6) + 0.12 * (0.5 + 0.5 * Math.sin(this.t * 2 + i * 0.7)), 0, 1);
    this.t += dt;
    return this;
  }
}

// Text with a dark soft halo (stroke) so it reads on any background.
export function haloText(ctx, text, x, y, { font = 'bold 40px system-ui, sans-serif', color = '#fff', halo = 'rgba(0,0,0,0.7)', width = 10, align = 'center', alpha = 1, rot = 0 } = {}) {
  ctx.save();
  ctx.translate(x, y);
  if (rot) ctx.rotate(rot);
  ctx.globalAlpha = alpha;
  ctx.font = font;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = halo;
  ctx.lineWidth = width;
  ctx.strokeText(text, 0, 0);
  ctx.fillStyle = color;
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

// Two copies: upright below (cx, cy + gap) and upside-down above (cx, cy - gap).
export function haloTextBoth(ctx, text, cx, cy, gap, opts = {}) {
  haloText(ctx, text, cx, cy + gap, { ...opts, rot: 0 });
  haloText(ctx, text, cx, cy - gap, { ...opts, rot: Math.PI });
}

// Lit sphere sprite (cached): light from the upper left, soft rim. rgb = "r,g,b".
const sphereCache = new Map();
export function sphereSprite(rgb, size = 128, { spec = 0.8, rim = 0.35 } = {}) {
  const key = rgb + size + spec + rim;
  if (sphereCache.has(key)) return sphereCache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const r = size / 2;
  const [R, G, B] = rgb.split(',').map(Number);
  const grd = g.createRadialGradient(r * 0.65, r * 0.6, r * 0.05, r, r, r);
  grd.addColorStop(0, `rgb(${Math.min(255, R + 90)},${Math.min(255, G + 90)},${Math.min(255, B + 90)})`);
  grd.addColorStop(0.45, `rgb(${R},${G},${B})`);
  grd.addColorStop(1, `rgb(${R * 0.18 | 0},${G * 0.18 | 0},${B * 0.18 | 0})`);
  g.fillStyle = grd;
  g.beginPath();
  g.arc(r, r, r - 1, 0, TAU);
  g.fill();
  if (spec) {
    const s = g.createRadialGradient(r * 0.62, r * 0.55, 0, r * 0.62, r * 0.55, r * 0.35);
    s.addColorStop(0, `rgba(255,255,255,${spec})`);
    s.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = s;
    g.fillRect(0, 0, size, size);
  }
  if (rim) {
    g.strokeStyle = `rgba(${R},${G},${B},${rim})`;
    g.lineWidth = size * 0.03;
    g.beginPath();
    g.arc(r, r, r - size * 0.02, 0, TAU);
    g.stroke();
  }
  sphereCache.set(key, c);
  return c;
}

export function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

// Whether a point is in the app's "HOLD FOR MENU" zones (middle of top/bottom edges).
export const inMenuZone = (x, y, H) => x > 830 && x < 1090 && (y < 95 || y > H - 95);
