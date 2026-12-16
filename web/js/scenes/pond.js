// FROZEN POND
// A moonlit skating pond. Little skaters glide around in loops, carving trails into the ice.
// Touch the ice and frost crystals bloom out from your hand; skaters swerve around hands
// and drinks, and if you tap one directly it spins out (and gets back up).
// Two-state hands: HOVER = an ice crystal slowly grows under your hand and nearby skaters swing
// over to skate a ring around you. TOUCH = the crystal shatters into a frost bloom across the ice
// (bigger the longer it grew) and the skaters in your ring spin a jump.

import { Snowfall, Sparkles, clamp, rand, makeNoise, glowSprite, loadImage, groove } from '../fx.js';
import { sfx } from '../sfx.js';
import { Hands } from './hands.js';
const SKATERS = ['skater-1.png', 'skater-2.png', 'skater-3.png'];

const JACKETS = ['#e53935', '#1e88e5', '#43a047', '#fdd835', '#8e24aa', '#fb8c00', '#00acc1', '#f06292', '#ffffff', '#6d4c41'];

export default class PondScene {
  static id = 'pond';
  static title = 'Frozen Pond';
  // Hybrid: a generated photo of lake ice with live ripple physics; skaters and frost drawn on top.
  static backdrop = { image: 'bg-pond.jpg', fx: 'ripple', snow: 0.35, veil: 0.5, edgeFrost: 1, refract: 0.8 };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.time = 0;
    this.trails = this._layer();
    this.frost = this._layer();
    this.fall = new Snowfall(this.W, this.H, 90);
    this.fx = new Sparkles();
    this.seeds = [];
    this._seedTimer = 0;
    this.hands = new Hands();
    this.reset();
  }

  _layer() {
    const c = document.createElement('canvas');
    c.width = this.W;
    c.height = this.H;
    return { c, g: c.getContext('2d') };
  }

  reset() {
    this.trails.g.clearRect(0, 0, this.W, this.H);
    this.frost.g.clearRect(0, 0, this.W, this.H);
    this.seeds = [];
    this.skaters = Array.from({ length: 9 }, (_, i) => new Skater(this, i));
  }

  // The pond: a rounded rectangle filling the island with a snowbank around the rim.
  inPond(x, y, margin = 0) {
    const { W, H } = this;
    const rx = W / 2 - 70 - margin, ry = H / 2 - 60 - margin;
    const dx = Math.abs(x - W / 2) / rx, dy = Math.abs(y - H / 2) / ry;
    return Math.pow(dx, 4) + Math.pow(dy, 4) < 1;
  }

  _makeIce() {
    const { W, H } = this;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');
    // snowbank background
    g.fillStyle = '#dfe9f7';
    g.fillRect(0, 0, W, H);
    // ice body (pixel-level procedural texture at quarter resolution, then scaled up)
    const s = 4, w = Math.ceil(W / s), h = Math.ceil(H / s);
    const t = document.createElement('canvas');
    t.width = w;
    t.height = h;
    const tg = t.getContext('2d');
    const img = tg.createImageData(w, h);
    const noise = makeNoise(3), noise2 = makeNoise(11);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4;
        const px = x * s, py = y * s;
        const n = noise(x / 60, y / 60, 4);
        const streak = noise2(x / 140, y / 14, 3);
        const deep = clamp(n * 1.3 - 0.25 + streak * 0.25, 0, 1);
        img.data[o] = 90 + 100 * (1 - deep);
        img.data[o + 1] = 140 + 90 * (1 - deep);
        img.data[o + 2] = 190 + 60 * (1 - deep);
        // fade out at the rim into the snowbank
        const rim = this._rimFactor(px, py);
        img.data[o + 3] = 255 * rim;
      }
    }
    tg.putImageData(img, 0, 0);
    g.imageSmoothingEnabled = true;
    g.drawImage(t, 0, 0, W, H);
    // a few long cracks
    g.strokeStyle = 'rgba(255,255,255,0.35)';
    g.lineWidth = 1.5;
    for (let k = 0; k < 14; k++) {
      let x = rand(0.2, 0.8) * W, y = rand(0.2, 0.8) * H, a = Math.random() * 6.28;
      g.beginPath();
      g.moveTo(x, y);
      for (let st = 0; st < 25; st++) {
        a += rand(-0.5, 0.5);
        x += Math.cos(a) * 18;
        y += Math.sin(a) * 18;
        if (!this.inPond(x, y, 20)) break;
        g.lineTo(x, y);
      }
      g.stroke();
    }
    // moonlight sheen
    const grd = g.createRadialGradient(W * 0.32, H * 0.3, 10, W * 0.32, H * 0.3, W * 0.45);
    grd.addColorStop(0, 'rgba(255,255,255,0.35)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.globalCompositeOperation = 'soft-light';
    g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = 'source-over';
    // pine trees peeking in at the corners (top-down)
    const trees = [[60, 60], [150, 40], [40, 170], [W - 70, 60], [W - 170, 45], [W - 45, 180], [60, H - 60], [170, H - 40], [W - 60, H - 70], [W - 160, H - 40], [W / 2, 30], [W / 2 + 120, H - 30]];
    for (const [x, y] of trees) drawPine(g, x, y, rand(42, 62));
    return c;
  }

  _rimFactor(x, y) {
    const { W, H } = this;
    const rx = W / 2 - 70, ry = H / 2 - 60;
    const dx = Math.abs(x - W / 2) / rx, dy = Math.abs(y - H / 2) / ry;
    const v = Math.pow(dx, 4) + Math.pow(dy, 4);
    return clamp((1 - v) * 6, 0, 1);
  }

  update(dt, field) {
    this.time += dt;
    const { W, H } = this;

    // Frost blooms from touches
    this._seedTimer -= dt;
    if (this._seedTimer <= 0) {
      this._seedTimer = 0.05;
      for (const t of field.touches) {
        const x = t.x * W + rand(-25, 25), y = t.y * H + rand(-25, 25);
        if (this.seeds.length < 400) this.seeds.push(new FrostBranch(x, y, Math.random() * 6.28, rand(4, 7), 0));
      }
    }
    const g = this.frost.g;
    g.save();
    g.strokeStyle = 'rgba(235,248,255,0.85)';
    g.shadowColor = 'rgba(160,220,255,0.9)';
    g.shadowBlur = 6;
    g.lineCap = 'round';
    for (let i = this.seeds.length - 1; i >= 0; i--) {
      const b = this.seeds[i];
      const done = b.grow(dt, g, this.seeds);
      if (done) this.seeds.splice(i, 1);
    }
    g.restore();

    // Slowly melt the frost and let trails fade
    this._fadeTimer = (this._fadeTimer || 0) + dt;
    if (this._fadeTimer > 0.1) {
      this._fadeTimer = 0;
      for (const [layer, a] of [[this.frost, 0.02], [this.trails, 0.012]]) {
        layer.g.globalCompositeOperation = 'destination-out';
        layer.g.fillStyle = `rgba(0,0,0,${a})`;
        layer.g.fillRect(0, 0, W, H);
        layer.g.globalCompositeOperation = 'source-over';
      }
    }

    // hover grows a crystal and draws skaters into a ring; touch shatters it into frost
    this.hands.update(dt, field, W, H);
    for (const h of this.hands.list) {
      h.crystal = h.state === 'hover' ? Math.min(1, (h.crystal || 0) + dt / 2.5) : h.crystal || 0;
      if (h.tapped) {
        const k = h.crystal || 0, n = Math.round(6 + k * 10);
        for (let i = 0; i < n && this.seeds.length < 460; i++) this.seeds.push(new FrostBranch(h.x, h.y, (i / n) * 6.283 + rand(-0.1, 0.1), 4 + k * 7, 0));
        this.fx.burst(h.x, h.y, { count: Math.round(14 + k * 30), color: '210,240,255', speed: 220 + k * 260, size: 14, life: 0.8 });
        sfx.play('ice', { x: h.x / W, vol: 0.35 + k * 0.3, pitch: 1.3 - k * 0.4 });
        if (k > 0.5) sfx.play('chime', { x: h.x / W, vol: 0.3, pitch: 1.4 });
        this.app.backdrop?.splash(h.x / W, h.y / H, 0.6 + k, 1.5);
        for (const sk of this.skaters) if (sk.state === 'skate' && sk.ringOf === h) { sk.state = 'spin'; sk.timer = 1.1; this.fx.burst(sk.x, sk.y, { count: 8, size: 10, speed: 120, life: 0.5 }); }
        h.crystal = 0;
      }
    }
    const hands = field.touches.map((b) => ({ x: b.x * W, y: b.y * H })); // skaters swerve around hands on the ice
    const rings = this.hands.list.filter((h) => h.state === 'hover' && h.hover > 0.4);
    for (const s of this.skaters) s.update(dt, field, hands, this.skaters, rings);
    this.fall.update(dt, this.time, this.hands.list.map((h) => ({ x: h.x, y: h.y, r: 150 })));
    this.fx.update(dt);
  }

  onEvent(name, e) {
    const x = (e.x ?? 0.5) * this.W, y = (e.y ?? 0.5) * this.H;
    if (name === 'cupRemoved') {
      this.fx.burst(x, y, { count: 80, color: '190,235,255', speed: 450, size: 26 });
      this.fx.ring(x, y, { radius: 340 });
      for (let k = 0; k < 14; k++) this.seeds.push(new FrostBranch(x, y, (k / 14) * 6.28, 9, 0));
    } else if (name === 'bounce') {
      this.fx.ring(x, y, { radius: 520, width: 12 });
      for (let k = 0; k < 8; k++) this.seeds.push(new FrostBranch(x, y, Math.random() * 6.28, 8, 0));
    }
  }

  render(ctx) {
    ctx.drawImage(this.trails.c, 0, 0);
    ctx.drawImage(this.frost.c, 0, 0);
    // lamps on the rim casting warm pools of light
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const lamp = glowSprite('255,190,110', 128);
    const lamps = [[0.25, 0.04], [0.5, 0.04], [0.75, 0.04], [0.25, 0.96], [0.5, 0.96], [0.75, 0.96], [0.02, 0.5], [0.98, 0.5]];
    for (const [lx, ly] of lamps) {
      const f = 0.85 + Math.sin(this.time * 3 + lx * 9) * 0.05;
      ctx.globalAlpha = 0.45 * f;
      ctx.drawImage(lamp, lx * this.W - 200, ly * this.H - 200, 400, 400);
      ctx.globalAlpha = 1;
      ctx.drawImage(lamp, lx * this.W - 18, ly * this.H - 18, 36, 36);
    }
    ctx.restore();
    // sort by y so skaters overlap naturally
    const sorted = [...this.skaters].sort((a, b) => a.y - b.y);
    for (const s of sorted) s.render(ctx);
    this._renderCrystals(ctx);
    this.fx.render(ctx);
  }

  // a six-armed ice crystal growing under each hovering hand
  _renderCrystals(ctx) {
    ctx.save();
    ctx.lineCap = 'round';
    for (const h of [...this.hands.list, ...this.hands.fading]) {
      const a = h.hover, k = h.crystal || 0;
      if (a < 0.03) continue;
      const R = 50 + k * 120, rot = this.time * 0.25 + h.id;
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = a * (0.25 + k * 0.25);
      ctx.drawImage(glowSprite('160,220,255', 64), h.x - R * 1.3, h.y - R * 1.3, R * 2.6, R * 2.6);
      ctx.globalCompositeOperation = 'source-over';
      for (const [w, col] of [[6, 'rgba(40,90,140,0.35)'], [2.2, 'rgba(235,250,255,0.95)']]) {
        ctx.globalAlpha = a;
        ctx.strokeStyle = col;
        ctx.lineWidth = w;
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const an = rot + (i * Math.PI) / 3, c = Math.cos(an), s = Math.sin(an);
          ctx.moveTo(h.x + c * 24, h.y + s * 24);
          ctx.lineTo(h.x + c * R, h.y + s * R);
          for (let j = 1; j <= 3; j++) {
            const u = 24 + (R - 24) * (j / 4), b = (R - u) * 0.35 * Math.min(1, k * 2 + 0.3);
            const bx = h.x + c * u, by = h.y + s * u;
            for (const sd of [-1, 1]) {
              const ba = an + sd * 0.8;
              ctx.moveTo(bx, by);
              ctx.lineTo(bx + Math.cos(ba) * b, by + Math.sin(ba) * b);
            }
          }
        }
        ctx.stroke();
      }
    }
    ctx.restore();
  }
}

// ---------------------------------------------------------------------------------- frost

class FrostBranch {
  constructor(x, y, angle, length, depth) {
    this.x = x;
    this.y = y;
    this.a = angle;
    this.left = length * 10;
    this.depth = depth;
    this.w = Math.max(0.6, 2.4 - depth * 0.6);
    this.splitIn = rand(12, 30);
  }

  grow(dt, g, list) {
    const step = 260 * dt;
    const nx = this.x + Math.cos(this.a) * step, ny = this.y + Math.sin(this.a) * step;
    g.lineWidth = this.w;
    g.beginPath();
    g.moveTo(this.x, this.y);
    g.lineTo(nx, ny);
    g.stroke();
    this.x = nx;
    this.y = ny;
    this.a += rand(-0.15, 0.15);
    this.left -= step;
    this.splitIn -= step;
    if (this.splitIn <= 0 && this.depth < 3 && list.length < 500) {
      this.splitIn = rand(14, 30);
      const side = Math.random() < 0.5 ? -1 : 1;
      list.push(new FrostBranch(this.x, this.y, this.a + side * rand(0.6, 1.1), this.left / 10 * 0.55, this.depth + 1));
    }
    return this.left <= 0;
  }
}

// -------------------------------------------------------------------------------- skaters

class Skater {
  constructor(scene, i) {
    this.s = scene;
    const a = Math.random() * 6.28;
    this.x = scene.W / 2 + Math.cos(a) * scene.W * 0.3;
    this.y = scene.H / 2 + Math.sin(a) * scene.H * 0.28;
    this.dir = i % 4 === 0 ? -1 : 1; // most skate counter-clockwise, a few go the other way
    this.speed = rand(90, 150);
    this.heading = Math.atan2(this.y - scene.H / 2, this.x - scene.W / 2) + (Math.PI / 2) * this.dir;
    this.jacket = JACKETS[i % JACKETS.length];
    this.hat = JACKETS[(i * 3 + 2) % JACKETS.length];
    this.phase = Math.random() * 6.28;
    this.img = loadImage(SKATERS[i % SKATERS.length]);
    this.size = i % 3 === 2 ? rand(95, 105) : rand(118, 132); // the kid is smaller
    this.state = 'skate';
    this.timer = rand(4, 10);
    this.spin = 0;
    this.lx = this.x;
    this.ly = this.y;
  }

  update(dt, field, hands, all, rings = []) {
    const s = this.s;
    const { W, H } = s;
    this.timer -= dt;
    this.phase += dt * (this.speed / 30);

    if (this.state === 'fallen') {
      this.timer -= 0;
      if (this.timer <= 0) { this.state = 'skate'; this.timer = rand(5, 10); }
      return;
    }

    // Circulate around the pond centre
    const cx = this.x - W / 2, cy = (this.y - H / 2) * (W / H) * 0.6;
    let want = Math.atan2(cy, cx) + (Math.PI / 2) * this.dir;
    const r = Math.hypot(cx / (W * 0.5), cy / (W * 0.5));
    want += (r - 0.55) * 1.2 * this.dir; // drift towards a comfortable lane

    // a hovering hand pulls nearby skaters into a ring around it
    this.ringOf = null;
    let rd = 620;
    for (const h of rings) { const d = Math.hypot(this.x - h.x, this.y - h.y); if (d < rd) { rd = d; this.ringOf = h; } }
    if (this.ringOf) {
      const h = this.ringOf, ra = Math.atan2(this.y - h.y, this.x - h.x);
      want = ra + (Math.PI / 2) * this.dir - clamp((rd - 200) / 160, -0.9, 0.9) * this.dir;
    }

    let steerX = Math.cos(want), steerY = Math.sin(want);
    // avoid hands
    for (const h of hands) {
      const dx = this.x - h.x, dy = this.y - h.y, d = Math.hypot(dx, dy);
      if (d < 220) { steerX += (dx / d) * (220 - d) / 50; steerY += (dy / d) * (220 - d) / 50; }
    }
    // avoid other skaters
    for (const o of all) {
      if (o === this) continue;
      const dx = this.x - o.x, dy = this.y - o.y, d = Math.hypot(dx, dy);
      if (d < 95 && d > 0) { steerX += (dx / d) * 0.8; steerY += (dy / d) * 0.8; }
    }
    // avoid objects (cups) - look ahead
    const ax = clamp((this.x + Math.cos(this.heading) * 90) / W, 0, 1), ay = clamp((this.y + Math.sin(this.heading) * 90) / H, 0, 1);
    if (field.sample(field.object, ax, ay) > 0.3) { steerX += -Math.sin(this.heading) * 2; steerY += Math.cos(this.heading) * 2; }
    // stay inside
    if (!s.inPond(this.x, this.y, 40)) { steerX += (W / 2 - this.x) / 200; steerY += (H / 2 - this.y) / 120; }

    if (this.state === 'spin') {
      this.spin += dt * 18;
      if (this.timer <= 0) { this.state = 'skate'; this.timer = rand(5, 12); }
    } else {
      const target = Math.atan2(steerY, steerX);
      let d = target - this.heading;
      while (d > Math.PI) d -= 6.283;
      while (d < -Math.PI) d += 6.283;
      this.heading += clamp(d, -2.5 * dt, 2.5 * dt);
      if (this.timer <= 0) { this.state = 'spin'; this.timer = rand(1, 1.8); s.fx.burst(this.x, this.y, { count: 10, size: 12, speed: 120, life: 0.6 }); }
    }

    // tapped directly -> spin out and fall
    if (field.touches.some((t) => Math.hypot(this.x - t.x * W, this.y - t.y * H) < 50)) {
      this.state = 'fallen';
      this.timer = 1.6;
      sfx.play('ice', { x: this.x / W, vol: 0.5 });
      s.fx.burst(this.x, this.y, { count: 22, color: '255,255,255', speed: 220, size: 16, life: 0.8 });
      return;
    }

    const v = this.state === 'spin' ? this.speed * 0.25 : this.speed;
    this.x += Math.cos(this.heading) * v * dt;
    this.y += Math.sin(this.heading) * v * dt;

    // carve a trail (two blades -> slight side-to-side stride)
    const stride = Math.sin(this.phase) * 6;
    const tx = this.x - Math.sin(this.heading) * stride, ty = this.y + Math.cos(this.heading) * stride;
    const g = s.trails.g;
    g.strokeStyle = 'rgba(255,255,255,0.5)';
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(this.lx, this.ly);
    g.lineTo(tx, ty);
    g.stroke();
    this.lx = tx;
    this.ly = ty;
  }

  render(ctx) {
    if (this.img.ready) return this.renderSprite(ctx);
    const fallen = this.state === 'fallen';
    ctx.save();
    ctx.translate(this.x, this.y);
    // shadow
    ctx.fillStyle = 'rgba(20,40,80,0.3)';
    ctx.beginPath();
    ctx.ellipse(6, 7, 16, 11, this.heading, 0, 6.28);
    ctx.fill();
    ctx.rotate(this.heading + Math.PI / 2 + (this.state === 'spin' ? this.spin : 0) + (fallen ? 1.2 : 0));
    const swing = fallen ? 0.9 : Math.sin(this.phase) * 0.5;
    const k = 1.5;
    ctx.scale(k, k);
    // arms
    ctx.strokeStyle = this.jacket;
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-8, 0);
    ctx.lineTo(-14, 6 * swing);
    ctx.moveTo(8, 0);
    ctx.lineTo(14, -6 * swing);
    ctx.stroke();
    // body (shoulders from above)
    ctx.fillStyle = this.jacket;
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(0, 0, 10, 6.5, 0, 0, 6.28);
    ctx.fill();
    ctx.stroke();
    // scarf tail flowing behind
    ctx.strokeStyle = this.hat;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(2, 2);
    ctx.quadraticCurveTo(4 + swing * 3, 9, 1 - swing * 4, 15);
    ctx.stroke();
    // head + beanie
    ctx.fillStyle = this.hat;
    ctx.beginPath();
    ctx.arc(0, -1, 5, 0, 6.28);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(0, -1, 1.8, 0, 6.28);
    ctx.fill();
    ctx.restore();
  }
}

// High-detail sprite version: lean into the stride, spin, or sprawl when knocked over.
Skater.prototype.renderSprite = function (ctx) {
  const fallen = this.state === 'fallen', S = this.size;
  const sway = fallen ? 0 : Math.sin(this.phase) * 0.14;
  ctx.save();
  ctx.translate(this.x, this.y);
  // soft contact shadow, offset away from the lamps
  ctx.save();
  ctx.rotate(this.heading);
  ctx.fillStyle = 'rgba(5,15,35,0.45)';
  ctx.beginPath();
  ctx.ellipse(8, 10, S * 0.42, S * 0.24, 0, 0, 6.283);
  ctx.fill();
  ctx.restore();
  ctx.rotate(this.heading + Math.PI / 2 + sway + (this.state === 'spin' ? this.spin : 0) + (fallen ? 1.4 : 0));
  const hop = groove.on && !fallen ? 1 + groove.bass * 0.16 : 1;
  const sx = (fallen ? 1.1 : 1 - Math.abs(Math.sin(this.phase)) * 0.05) * hop;
  ctx.scale(sx, (fallen ? 0.85 : 1) * hop);
  ctx.drawImage(this.img, -S / 2, -S / 2, S, S);
  ctx.restore();
};

// Top-down pine tree: stacked star layers, dark green with snow on the tips.
export function drawPine(g, x, y, r) {
  g.save();
  g.translate(x, y);
  g.fillStyle = 'rgba(20,40,70,0.35)';
  g.beginPath();
  g.arc(r * 0.18, r * 0.22, r, 0, 6.28);
  g.fill();
  const layers = [[1, '#1d4d2f'], [0.72, '#246b3c'], [0.45, '#2f8448'], [0.2, '#3a9a55']];
  const rot = Math.random() * 6.28;
  for (const [s, col] of layers) {
    const pts = 9;
    g.fillStyle = col;
    g.beginPath();
    for (let i = 0; i < pts * 2; i++) {
      const a = rot + (i / (pts * 2)) * 6.28 + s;
      const rr = (i % 2 ? 0.62 : 1) * r * s;
      g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    g.closePath();
    g.fill();
    // snow on the tips
    g.fillStyle = 'rgba(245,250,255,0.85)';
    for (let i = 0; i < pts; i++) {
      const a = rot + (i / pts) * 6.28 + s;
      g.beginPath();
      g.arc(Math.cos(a) * r * s * 0.85, Math.sin(a) * r * s * 0.85, r * 0.07 * (0.6 + s), 0, 6.28);
      g.fill();
    }
  }
  g.restore();
}
