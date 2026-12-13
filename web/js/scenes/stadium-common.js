// Shared helpers for the stadium scenes (coorsfield.js, milehigh.js):
//  - a pin-hole camera over the middle of the island, so things with height (balls, fireworks,
//    flames, jumping fans) are projected in real perspective: higher = bigger and pushed outward,
//    with a shadow left on the ground where they really are
//  - a touch tracker that gives Kinect blobs stable ids, velocities and paths (swipes, drags)
//  - 3D fireworks and flame cannons
//  - extra synthesised stadium sounds (organ "charge", stomp, clap, bat crack, mitt, whistle)
//  - both-sides text with a dark halo, and pop-up callouts

import { glowSprite, clamp, rand } from '../fx.js';
import { sfx } from '../sfx.js';

export const FONT = 'system-ui, "Segoe UI", Arial, sans-serif';
export const font = (px, w = 900) => `${w} ${Math.round(px)}px ${FONT}`;

// ------------------------------------------------------------------------------- camera
export const CAM = { cx: 960, cy: 491, z0: 2000 };
const _p = { x: 0, y: 0, s: 1 };
// Project a point (x, y on the table, z = height in px) to the screen. Returns a shared object.
export function proj(x, y, z, out = _p) {
  const s = CAM.z0 / Math.max(200, CAM.z0 - z);
  out.x = CAM.cx + (x - CAM.cx) * s;
  out.y = CAM.cy + (y - CAM.cy) * s;
  out.s = s;
  return out;
}

// Soft black blob for ground shadows (cached).
let shadowC = null;
export function shadowSprite() {
  if (shadowC) return shadowC;
  shadowC = document.createElement('canvas');
  shadowC.width = shadowC.height = 64;
  const g = shadowC.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(0,0,0,0.9)');
  grd.addColorStop(0.5, 'rgba(0,0,0,0.55)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  return shadowC;
}

// Ground shadow for something at height z: grows, softens and fades as it rises.
export function drawShadow(ctx, x, y, z, r) {
  const k = 1 + z / 520, a = clamp(0.85 / k, 0.3, 0.85);
  const s = r * 2.3 * k;
  ctx.globalAlpha = a;
  ctx.drawImage(shadowSprite(), x + z * 0.08 - s / 2, y + z * 0.05 - s / 2, s, s);
  ctx.globalAlpha = 1;
}

// A character sprite (forward = top of the image) at height z, with shadow and bob.
export function drawPlayer(ctx, img, x, y, size, heading, { z = 0, lean = 0, alpha = 1, glow = null, squash = 1 } = {}) {
  drawShadow(ctx, x, y, z, size * 0.32);
  const p = proj(x, y, z);
  const S = size * p.s;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(p.x, p.y);
  if (glow) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(glowSprite(glow, 64), -S * 0.7, -S * 0.7, S * 1.4, S * 1.4);
    ctx.globalCompositeOperation = 'source-over';
  }
  ctx.rotate(heading + Math.PI / 2 + lean);
  ctx.scale(1, squash);
  if (img && img.ready) ctx.drawImage(img, -S / 2, -S / 2, S, S);
  else {
    ctx.fillStyle = '#ccc';
    ctx.beginPath();
    ctx.arc(0, 0, S * 0.25, 0, 6.283);
    ctx.fill();
  }
  ctx.restore();
}

// ------------------------------------------------------------------------------- touch tracking
// Kinect blobs have no identity; this matches them frame to frame by proximity.
// Each track: { id, x, y, vx, vy, sx, sy, age, path: [{x, y}], speed, maxSpeed }  (canvas px)
export class Tracker {
  constructor(W, H) {
    this.W = W;
    this.H = H;
    this.tracks = [];
    this.started = [];
    this.ended = [];
    this.next = 1;
  }

  update(dt, touches) {
    this.started = [];
    this.ended = [];
    const pts = touches.map((t) => ({ x: t.x * this.W, y: t.y * this.H, used: false }));
    for (const tr of this.tracks) {
      let best = null, bd = 170 * 170;
      for (const p of pts) {
        if (p.used) continue;
        const d = (p.x - tr.x) ** 2 + (p.y - tr.y) ** 2;
        if (d < bd) { bd = d; best = p; }
      }
      if (best) {
        best.used = true;
        const ivx = (best.x - tr.x) / Math.max(dt, 0.001), ivy = (best.y - tr.y) / Math.max(dt, 0.001);
        const k = Math.min(1, dt * 14);
        tr.vx += (ivx - tr.vx) * k;
        tr.vy += (ivy - tr.vy) * k;
        tr.x = best.x;
        tr.y = best.y;
        tr.age += dt;
        tr.missing = 0;
        tr.speed = Math.hypot(tr.vx, tr.vy);
        tr.maxSpeed = Math.max(tr.maxSpeed, tr.speed);
        const last = tr.path[tr.path.length - 1];
        if (Math.hypot(last.x - tr.x, last.y - tr.y) > 10) tr.path.push({ x: tr.x, y: tr.y });
      } else tr.missing += dt;
    }
    for (let i = this.tracks.length - 1; i >= 0; i--) {
      if (this.tracks[i].missing > 0.12) this.ended.push(this.tracks.splice(i, 1)[0]);
    }
    for (const p of pts) {
      if (p.used) continue;
      const tr = { id: this.next++, x: p.x, y: p.y, sx: p.x, sy: p.y, vx: 0, vy: 0, age: 0, missing: 0, speed: 0, maxSpeed: 0, path: [{ x: p.x, y: p.y }] };
      this.tracks.push(tr);
      this.started.push(tr);
    }
  }
}

// ------------------------------------------------------------------------------- 3D fireworks
export class Fireworks3D {
  constructor() {
    this.shells = [];
    this.sparks = [];
    this.flashes = [];
  }

  // Launch a shell from ground (x0, y0) to burst above (x1, y1) at height z1 after `delay` s.
  launch(x0, y0, x1, y1, z1, color, delay = 0, kind = 'peony') {
    const T = rand(0.9, 1.2);
    this.shells.push({ x: x0, y: y0, z: 0, x0, y0, x1, y1, z1, T, t: -delay, color, kind, trail: [] });
  }

  _burst(s) {
    const n = s.kind === 'ring' ? 70 : 110, v0 = rand(300, 380);
    const c2 = s.color2 || '255,245,220';
    for (let i = 0; i < n; i++) {
      // random direction on a sphere (rings: a tilted circle)
      let dx, dy, dz;
      if (s.kind === 'ring') {
        const a = (i / n) * 6.283;
        dx = Math.cos(a);
        dy = Math.sin(a) * 0.6;
        dz = Math.sin(a) * 0.8;
      } else {
        const u = Math.random() * 2 - 1, a = Math.random() * 6.283, r = Math.sqrt(1 - u * u);
        dx = r * Math.cos(a);
        dy = r * Math.sin(a);
        dz = u;
      }
      const v = v0 * rand(0.85, 1.05);
      this.sparks.push({ x: s.x, y: s.y, z: s.z, vx: dx * v, vy: dy * v, vz: dz * v, life: rand(1.3, 2), max: 2, c: i % 4 ? s.color : c2, size: rand(16, 24), px: null, py: null });
    }
    this.flashes.push({ x: s.x, y: s.y, z: s.z, t: 0, c: s.color });
  }

  update(dt) {
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const s = this.shells[i];
      s.t += dt;
      if (s.t < 0) continue;
      const k = Math.min(1, s.t / s.T), e = 1 - (1 - k) * (1 - k);
      s.x = s.x0 + (s.x1 - s.x0) * k;
      s.y = s.y0 + (s.y1 - s.y0) * k;
      s.z = s.z1 * e;
      s.trail.push(proj(s.x, s.y, s.z, {}));
      if (s.trail.length > 10) s.trail.shift();
      if (k >= 1) { this._burst(s); this.shells.splice(i, 1); }
    }
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const p = this.sparks[i];
      p.life -= dt;
      if (p.life <= 0 || p.z < 0) { this.sparks.splice(i, 1); continue; }
      const drag = 1 - 1.6 * dt;
      p.vx *= drag;
      p.vy *= drag;
      p.vz = p.vz * drag - 120 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
    }
    for (let i = this.flashes.length - 1; i >= 0; i--) if ((this.flashes[i].t += dt) > 0.7) this.flashes.splice(i, 1);
  }

  get busy() { return this.shells.length + this.sparks.length > 0; }

  render(ctx) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // light thrown on the ground under each burst, then the burst flash itself
    for (const f of this.flashes) {
      const k = f.t / 0.7;
      ctx.globalAlpha = (1 - k) * 0.55;
      const g = 700 + k * 300;
      ctx.drawImage(glowSprite(f.c, 128), f.x - g / 2, f.y - g / 2, g, g);
      const p = proj(f.x, f.y, f.z);
      ctx.globalAlpha = (1 - k) * 0.9;
      const s = (160 + k * 420) * p.s;
      ctx.drawImage(glowSprite(f.c, 128), p.x - s / 2, p.y - s / 2, s, s);
    }
    ctx.globalAlpha = 1;
    for (const s of this.shells) {
      if (s.t < 0 || !s.trail.length) continue;
      ctx.strokeStyle = 'rgba(255,220,170,0.7)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      s.trail.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
      ctx.stroke();
      const h = s.trail[s.trail.length - 1];
      ctx.drawImage(glowSprite('255,230,190', 64), h.x - 16, h.y - 16, 32, 32);
    }
    ctx.lineCap = 'round';
    const streaks = this.sparks.length < 600; // keep big salvos cheap
    for (const p of this.sparks) {
      const q = proj(p.x, p.y, p.z);
      const k = p.life / p.max;
      const tw = p.life < 0.5 ? (Math.random() < 0.5 ? 0.3 : 1) : 1; // crackle as they die
      ctx.globalAlpha = Math.min(1, k * 1.6) * tw;
      const s = p.size * q.s * (0.5 + 0.5 * k);
      if (streaks && p.px !== null) {
        ctx.strokeStyle = `rgba(${p.c},${0.5 * k})`;
        ctx.lineWidth = 3 * q.s;
        ctx.beginPath();
        ctx.moveTo(p.px, p.py);
        ctx.lineTo(q.x, q.y);
        ctx.stroke();
      }
      ctx.drawImage(glowSprite(p.c), q.x - s / 2, q.y - s / 2, s, s);
      p.px = q.x;
      p.py = q.y;
    }
    ctx.restore();
  }
}

// ------------------------------------------------------------------------------- 3D flames
// Flame cannons: columns of fire shooting up from points on the ground.
const FLAME_COLS = ['255,250,210', '255,220,120', '255,160,50', '255,90,20', '200,40,10'];
export class Flames {
  constructor() { this.parts = []; this.jets = []; }

  // A jet at (x, y) firing for `dur` seconds, reaching about `height` px.
  fire(x, y, { dur = 0.9, height = 420, delay = 0 } = {}) { this.jets.push({ x, y, t: -delay, dur, height }); }

  update(dt) {
    for (let i = this.jets.length - 1; i >= 0; i--) {
      const j = this.jets[i];
      j.t += dt;
      if (j.t < 0) continue;
      if (j.t > j.dur) { this.jets.splice(i, 1); continue; }
      const n = Math.ceil(dt * 200);
      for (let k = 0; k < n; k++) {
        const vz = j.height * rand(1.6, 2.1);
        this.parts.push({ x: j.x + rand(-10, 10), y: j.y + rand(-10, 10), z: 0, vx: rand(-40, 40), vy: rand(-40, 40), vz, life: rand(0.5, 0.8), max: 0.8, size: rand(38, 64) });
      }
    }
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i];
      p.life -= dt;
      if (p.life <= 0) { this.parts.splice(i, 1); continue; }
      p.vz *= 1 - 2.4 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
    }
  }

  get heat() { return this.jets.length; }

  render(ctx) {
    if (!this.parts.length) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // hot glow on the ground at each live jet
    for (const j of this.jets) {
      if (j.t < 0) continue;
      ctx.globalAlpha = 0.5;
      ctx.drawImage(glowSprite('255,140,40', 128), j.x - 220, j.y - 220, 440, 440);
    }
    for (const p of this.parts) {
      const k = 1 - p.life / p.max; // 0 hot -> 1 cool
      const q = proj(p.x, p.y, p.z);
      const c = FLAME_COLS[Math.min(4, Math.floor(k * 5))];
      ctx.globalAlpha = (1 - k) * 0.55;
      const s = p.size * (0.5 + k) * q.s;
      ctx.drawImage(glowSprite(c, 64), q.x - s / 2, q.y - s / 2, s, s);
    }
    ctx.restore();
  }
}

// ------------------------------------------------------------------------------- sounds
const lastPlay = {};
function bus(name, x = 0.5, vol = 1) {
  if (!sfx.enabled || !sfx.ensure()) return null;
  const ac = sfx.ac;
  if (ac.state === 'suspended') ac.resume();
  if (lastPlay[name] && ac.currentTime - lastPlay[name] < 0.05) return null;
  lastPlay[name] = ac.currentTime;
  const g = ac.createGain();
  g.gain.value = vol;
  if (ac.createStereoPanner) {
    const p = ac.createStereoPanner();
    p.pan.value = clamp((x - 0.5) * 1.6, -1, 1);
    g.connect(p).connect(sfx.master);
  } else g.connect(sfx.master);
  return { g, t: ac.currentTime };
}

const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);
function organNote(o, t, n, dur, gain = 0.16) {
  const f = midi(n);
  // drawbar-ish organ: fundamental + octave + fifth, slight percussive click
  sfx.tone(o, t, { f, dur, type: 'sine', gain, attack: 0.01, curve: 'lin' });
  sfx.tone(o, t, { f: f * 2, dur, type: 'sine', gain: gain * 0.6, attack: 0.01, curve: 'lin' });
  sfx.tone(o, t, { f: f * 3, dur, type: 'sine', gain: gain * 0.35, attack: 0.01, curve: 'lin' });
  sfx.tone(o, t, { f: f * 4, dur: 0.05, type: 'square', gain: gain * 0.12 });
}

export const stadiumSfx = {
  // The ballpark organ "Charge!" fanfare: G C E G . E G
  charge(x = 0.5, vol = 0.7) {
    const b = bus('charge', x, vol);
    if (!b) return;
    const seq = [[67, 0, 0.14], [72, 0.15, 0.14], [76, 0.3, 0.14], [79, 0.45, 0.32], [76, 0.8, 0.13], [79, 0.95, 0.7]];
    for (const [n, s, d] of seq) organNote(b.g, b.t + s, n, d);
    setTimeout(() => sfx.play('cheer', { x, vol: vol * 0.7 }), 1450);
  },
  // short organ riff for runs and catches
  organ(notes, x = 0.5, vol = 0.6, step = 0.16) {
    const b = bus('organ', x, vol);
    if (!b) return;
    notes.forEach((n, i) => organNote(b.g, b.t + i * step, n, step * 0.9));
  },
  stomp(x = 0.5, vol = 0.5) {
    const b = bus('stomp' + Math.round(x * 4), x, vol);
    if (!b) return;
    sfx.tone(b.g, b.t, { f: 95, f2: 38, dur: 0.22, type: 'sine', gain: 0.9 });
    sfx.noise(b.g, b.t, { dur: 0.12, type: 'lowpass', f: 400, q: 0.7, gain: 0.6 });
  },
  clap(x = 0.5, vol = 0.5) {
    const b = bus('clap', x, vol);
    if (!b) return;
    for (let i = 0; i < 4; i++) sfx.noise(b.g, b.t + i * 0.011 + Math.random() * 0.006, { dur: 0.06, type: 'bandpass', f: 1300 + i * 250, q: 0.9, gain: 0.5 });
    sfx.noise(b.g, b.t + 0.03, { dur: 0.18, type: 'bandpass', f: 1800, q: 0.6, gain: 0.25 });
  },
  crack(x = 0.5, vol = 0.9) { // wooden bat on the ball
    const b = bus('crack', x, vol);
    if (!b) return;
    sfx.noise(b.g, b.t, { dur: 0.05, type: 'highpass', f: 2500, q: 0.7, gain: 0.9 });
    sfx.tone(b.g, b.t, { f: 1500, f2: 700, dur: 0.06, type: 'triangle', gain: 0.5 });
    sfx.tone(b.g, b.t, { f: 240, f2: 140, dur: 0.1, type: 'sine', gain: 0.5 });
  },
  mitt(x = 0.5, vol = 0.6) { // ball into a leather glove
    const b = bus('mitt', x, vol);
    if (!b) return;
    sfx.noise(b.g, b.t, { dur: 0.07, type: 'bandpass', f: 900, q: 1.6, gain: 0.8 });
    sfx.tone(b.g, b.t, { f: 320, f2: 110, dur: 0.08, type: 'sine', gain: 0.5 });
  },
  whistle(x = 0.5, vol = 0.5) { // referee whistle (pea trill)
    const b = bus('whistle', x, vol);
    if (!b) return;
    for (let i = 0; i < 7; i++) {
      sfx.tone(b.g, b.t + i * 0.055, { f: 2900, dur: 0.05, type: 'sine', gain: 0.22, attack: 0.004, curve: 'lin' });
      sfx.tone(b.g, b.t + i * 0.055 + 0.027, { f: 3150, dur: 0.03, type: 'sine', gain: 0.14, attack: 0.004, curve: 'lin' });
    }
  },
  thump(x = 0.5, vol = 0.6) { // football caught / hits the turf
    const b = bus('thump', x, vol);
    if (!b) return;
    sfx.tone(b.g, b.t, { f: 170, f2: 70, dur: 0.12, type: 'sine', gain: 0.7 });
    sfx.noise(b.g, b.t, { dur: 0.06, type: 'bandpass', f: 600, q: 1, gain: 0.4 });
  },
};

// ------------------------------------------------------------------------------- text
// Text facing the bottom side at (cx, cy+gap) and the top side (upside down) at (cx, cy-gap),
// with a dark outline halo so it reads on the busy photo.
export function bothSides(ctx, text, cx, cy, gap, { px = 48, weight = 900, color = '#fff', glow = null, halo = 0.75, scale = 1, alpha = 1 } = {}) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = font(px, weight);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  for (const flip of [0, 1]) {
    ctx.save();
    ctx.translate(cx, flip ? cy - gap : cy + gap);
    if (flip) ctx.rotate(Math.PI);
    if (scale !== 1) ctx.scale(scale, scale);
    if (glow) {
      ctx.globalCompositeOperation = 'lighter';
      const w = ctx.measureText(text).width;
      ctx.globalAlpha = alpha * 0.55;
      ctx.drawImage(glowSprite(glow, 64), -w * 0.65, -px * 1.3, w * 1.3, px * 2.6);
      ctx.globalAlpha = alpha;
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.strokeStyle = `rgba(0,0,0,${halo})`;
    ctx.lineWidth = Math.max(5, px * 0.16);
    ctx.strokeText(text, 0, 0);
    ctx.fillStyle = color;
    ctx.fillText(text, 0, 0);
    ctx.restore();
  }
  ctx.restore();
}

// Text at an arbitrary rotation (for panels that face one side).
export function textAt(ctx, text, x, y, rot, { px = 32, weight = 800, color = '#fff', align = 'center', halo = 0.7 } = {}) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.font = font(px, weight);
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  if (halo) {
    ctx.strokeStyle = `rgba(0,0,0,${halo})`;
    ctx.lineWidth = Math.max(4, px * 0.15);
    ctx.strokeText(text, 0, 0);
  }
  ctx.fillStyle = color;
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

// Pop-up callouts: big words that spring in, hold, and fade (drawn for both sides).
export class Callouts {
  constructor() { this.list = []; }
  add(text, x, y, { px = 80, color = '#fff', glow = null, gap = 110, life = 2.2, sub = null } = {}) {
    this.list = this.list.filter((c) => Math.hypot(c.x - x, c.y - y) > 200); // never stack text
    this.list.push({ text, x, y, px, color, glow, gap, life, t: 0, sub });
  }
  update(dt) { this.list = this.list.filter((c) => (c.t += dt) < c.life); }
  render(ctx) {
    for (const c of this.list) {
      const k = c.t / c.life;
      const pop = c.t < 0.25 ? 0.4 + 0.75 * Math.sin((c.t / 0.25) * Math.PI * 0.5) * 1.1 : 1;
      const a = k > 0.8 ? (1 - k) / 0.2 : 1;
      bothSides(ctx, c.text, c.x, c.y, c.gap, { px: c.px, color: c.color, glow: c.glow, scale: Math.min(1.08, pop), alpha: a });
      if (c.sub) bothSides(ctx, c.sub, c.x, c.y, c.gap - c.px * 0.85, { px: Math.max(28, c.px * 0.4), weight: 800, color: '#fff', alpha: a });
    }
  }
}

// ------------------------------------------------------------------------------- geometry
export function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1;
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1);
  return Math.hypot(px - ax - dx * t, py - ay - dy * t);
}

// Do segments p1-p2 and p3-p4 cross?
export function segCross(x1, y1, x2, y2, x3, y3, x4, y4) {
  const d = (x2 - x1) * (y4 - y3) - (y2 - y1) * (x4 - x3);
  if (!d) return false;
  const u = ((x3 - x1) * (y4 - y3) - (y3 - y1) * (x4 - x3)) / d;
  const v = ((x3 - x1) * (y2 - y1) - (y3 - y1) * (x2 - x1)) / d;
  return u >= 0 && u <= 1 && v >= 0 && v <= 1;
}

export function crossesPoly(poly, x1, y1, x2, y2) {
  for (let i = 1; i < poly.length; i++) if (segCross(x1, y1, x2, y2, poly[i - 1][0], poly[i - 1][1], poly[i][0], poly[i][1])) return true;
  return false;
}

export function pointInPoly(poly, x, y) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// The app's own "HOLD FOR MENU" buttons: middle of the top and bottom edges.
export const inMenuZone = (x, y, H) => x > 820 && x < 1100 && (y < 100 || y > H - 100);
