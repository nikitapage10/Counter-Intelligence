// Shared helpers for the Winter Village and Ski Mountain scenes:
// seeded random numbers, smooth polyline paths, debounced touch "presses" and fireworks.

import { glowSprite, rand } from '../fx.js';

// Deterministic random generator (so the layout is the same every time the scene loads).
export function seeded(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

// A smooth path through control points (Catmull-Rom), sampled into a polyline with
// cumulative lengths so you can ask for the point/direction at any distance along it.
export class Path {
  constructor(ctrl, { loop = false, step = 12 } = {}) {
    this.loop = loop;
    const P = loop ? [ctrl[ctrl.length - 1], ...ctrl, ctrl[0], ctrl[1]] : [ctrl[0], ...ctrl, ctrl[ctrl.length - 1]];
    const pts = [];
    for (let i = 1; i < P.length - 2; i++) {
      const [p0, p1, p2, p3] = [P[i - 1], P[i], P[i + 1], P[i + 2]];
      const n = Math.max(2, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step));
      for (let k = 0; k < n; k++) {
        const t = k / n, t2 = t * t, t3 = t2 * t;
        const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
        pts.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
      }
    }
    pts.push(loop ? pts[0].slice() : ctrl[ctrl.length - 1].slice());
    this.pts = pts;
    this.len = [0];
    for (let i = 1; i < pts.length; i++) this.len.push(this.len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    this.total = this.len[this.len.length - 1];
  }

  // {x, y, a} at distance s along the path (a = heading angle).
  at(s) {
    if (this.loop) s = ((s % this.total) + this.total) % this.total;
    else s = Math.max(0, Math.min(this.total, s));
    let lo = 0, hi = this.len.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (this.len[m] <= s) lo = m; else hi = m;
    }
    const a = this.pts[lo], b = this.pts[hi];
    const seg = this.len[hi] - this.len[lo] || 1;
    const t = (s - this.len[lo]) / seg;
    return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, a: Math.atan2(b[1] - a[1], b[0] - a[0]) };
  }

  // Distance from (x, y) to the path, and the arc length of the closest sample.
  nearest(x, y) {
    let best = Infinity, bs = 0;
    for (let i = 0; i < this.pts.length; i++) {
      const d = (this.pts[i][0] - x) ** 2 + (this.pts[i][1] - y) ** 2;
      if (d < best) { best = d; bs = this.len[i]; }
    }
    return { d: Math.sqrt(best), s: bs };
  }

  stroke(g) {
    g.beginPath();
    this.pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    if (this.loop) g.closePath();
    g.stroke();
  }
}

// Debounced press detection for a fixed set of round targets. A press fires when a touch blob
// enters a target that was untouched last frame, and the target is then locked for `cooldown` s.
export class Presser {
  constructor(cooldown = 0.6) {
    this.cooldown = cooldown;
    this.state = new Map(); // target -> { down, lock }
  }

  // targets: [{x, y, r, ...}] in px. touches: [{x, y}] in px. Calls onPress(target, touch).
  update(dt, targets, touches, onPress) {
    for (const t of targets) {
      let st = this.state.get(t);
      if (!st) this.state.set(t, (st = { down: false, lock: 0 }));
      st.lock -= dt;
      let hit = null;
      for (const p of touches) {
        if ((p.x - t.x) ** 2 + (p.y - t.y) ** 2 < t.r * t.r) { hit = p; break; }
      }
      if (hit && !st.down && st.lock <= 0) { st.lock = this.cooldown; onPress(t, hit); }
      st.down = !!hit;
    }
  }
}

// Top-down fireworks: a bright flash, then a sphere of coloured sparks that slow, droop and flicker.
const FW_COLORS = ['255,80,80', '255,210,90', '120,255,140', '110,190,255', '230,120,255', '255,150,60', '255,255,255'];

export class Fireworks {
  constructor() {
    this.sparks = [];
    this.flashes = [];
    this.queue = [];
  }

  // Schedule a shell at (x, y) after `delay` seconds.
  launch(x, y, delay = 0, color = null) {
    this.queue.push({ x, y, t: delay, color });
  }

  _explode(x, y, color) {
    const c1 = color || FW_COLORS[(Math.random() * FW_COLORS.length) | 0];
    const c2 = FW_COLORS[(Math.random() * FW_COLORS.length) | 0];
    const n = 70, speed = rand(260, 360);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rand(-0.05, 0.05);
      const v = speed * rand(0.75, 1.05);
      this.sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rand(1.2, 1.8), max: 1.8, c: i % 3 ? c1 : c2, size: rand(14, 22), ph: Math.random() * 6 });
    }
    for (let i = 0; i < 24; i++) {
      const a = Math.random() * Math.PI * 2, v = rand(40, 140);
      this.sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rand(0.8, 1.3), max: 1.3, c: '255,240,200', size: rand(10, 16), ph: Math.random() * 6 });
    }
    this.flashes.push({ x, y, t: 0, c: c1 });
  }

  update(dt) {
    for (let i = this.queue.length - 1; i >= 0; i--) {
      const q = this.queue[i];
      q.t -= dt;
      if (q.t <= 0) { this._explode(q.x, q.y, q.color); this.queue.splice(i, 1); }
    }
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const p = this.sparks[i];
      p.life -= dt;
      if (p.life <= 0) { this.sparks.splice(i, 1); continue; }
      p.vx *= 1 - 1.9 * dt;
      p.vy *= 1 - 1.9 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.ph += dt * 25;
    }
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      this.flashes[i].t += dt;
      if (this.flashes[i].t > 0.6) this.flashes.splice(i, 1);
    }
  }

  render(ctx) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const f of this.flashes) {
      const k = f.t / 0.6;
      ctx.globalAlpha = (1 - k) * 0.8;
      const s = 200 + k * 500;
      ctx.drawImage(glowSprite(f.c, 128), f.x - s / 2, f.y - s / 2, s, s);
    }
    for (const p of this.sparks) {
      const k = p.life / p.max;
      const tw = k < 0.4 ? 0.5 + 0.5 * Math.sin(p.ph) : 1;
      ctx.globalAlpha = Math.min(1, k * 1.6) * tw;
      const s = p.size * (0.5 + k * 0.5);
      ctx.drawImage(glowSprite(p.c), p.x - s / 2, p.y - s / 2, s, s);
    }
    ctx.restore();
  }
}

// A snow-covered gabled roof seen from above, centred on the origin, ridge along the x axis.
// (The eaves show the roof colour; the half facing +y is in shade.)
export function roofRect(g, w, h, color, rng) {
  // eaves (roof colour peeking out under the snow)
  g.fillStyle = color;
  g.beginPath();
  g.roundRect(-w / 2, -h / 2, w, h, 4);
  g.fill();
  // darker shaded half
  g.fillStyle = 'rgba(0,0,0,0.25)';
  g.fillRect(-w / 2, 0, w, h / 2);
  // snow blanket with a wavy edge
  const inset = 6;
  g.beginPath();
  const per = [];
  const hw = w / 2 - inset, hh = h / 2 - inset;
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    let x, y;
    if (t < 0.25) { x = -hw + (t / 0.25) * 2 * hw; y = -hh; } else if (t < 0.5) { x = hw; y = -hh + ((t - 0.25) / 0.25) * 2 * hh; } else if (t < 0.75) { x = hw - ((t - 0.5) / 0.25) * 2 * hw; y = hh; } else { x = -hw; y = hh - ((t - 0.75) / 0.25) * 2 * hh; }
    const j = (rng() - 0.5) * 6;
    per.push([x + (Math.abs(x) >= hw - 0.1 ? j : 0), y + (Math.abs(y) >= hh - 0.1 ? j : 0)]);
  }
  per.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
  const grd = g.createLinearGradient(0, -h / 2, 0, h / 2);
  grd.addColorStop(0, '#f4f8ff');
  grd.addColorStop(0.49, '#dde8fb');
  grd.addColorStop(0.51, '#b4c4e2');
  grd.addColorStop(1, '#9fb1d4');
  g.fillStyle = grd;
  g.fill();
  // ridge
  g.strokeStyle = 'rgba(255,255,255,0.9)';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(-w / 2 + 8, -1);
  g.lineTo(w / 2 - 8, -1);
  g.stroke();
  g.strokeStyle = 'rgba(70,90,140,0.45)';
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(-w / 2 + 8, 2);
  g.lineTo(w / 2 - 8, 2);
  g.stroke();
}
