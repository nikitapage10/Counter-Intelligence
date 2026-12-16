// SKI MOUNTAIN
// Night skiing in Colorado: a photo-real aerial of floodlit runs cutting through snowy pines
// (bg-mountain.jpg, 'still' effect with a cold blue veil and frosted rim). Stylized skiers and
// sledders carve down the photo's three runs, a little elk herd browses the clearing on the right
// and a Colorado flag flies from the lift tower. Touch a run to set off a mini avalanche (it knocks
// skiers over); touch the forest to shake snow off the trees. Touch a skier and they wipe out, then
// dust themselves off. Hover and skiers carve away from your hand; elk shy away from hands.
// A bounce or lifting a cup sets off a big snow-burst avalanche from that spot.
// Two-state hands: HOVER over a run = the slab starts to crack under your hand (a fracture line
// that spreads the longer you wait, snow trickling, the slide path lit down the fall line);
// TOUCH = it lets go: an avalanche, a big one if the crack had spread all the way. HOVER over the
// forest = snow sifts off the pines under your hand; TOUCH shakes the whole load off.

import { sfx } from '../sfx.js';
import { Sparkles, clamp, rand, glowSprite } from '../fx.js';
import { Path, stillView, drawCharacter, sprites, hueVariants } from './winter-common.js';
import { Hands } from './hands.js';

const JACKETS = ['#e53935', '#1e88e5', '#43a047', '#fdd835', '#8e24aa', '#fb8c00', '#00acc1', '#f06292', '#212121', '#ffffff'];
// Everything below is in photo coordinates (canvas px of the un-zoomed image); see stillView().
const MEADOW = { x: 1655, y: 235, rx: 55, ry: 105 }; // the open snowy clearing on the right
const FLAG = { x: 1288, y: 572 }; // top of the big lift tower
const RUNS = [
  { amp: 34, lane: 24, pts: [[835, -40], [875, 100], [945, 250], [968, 400], [995, 540], [1075, 700], [1170, 860], [1225, 1030]] },
  { amp: 70, lane: 60, pts: [[1262, -40], [1272, 150], [1305, 300], [1365, 450], [1425, 600], [1485, 750], [1545, 900], [1585, 1030]] },
  { amp: 34, lane: 20, pts: [[430, -40], [360, 90], [260, 210], [140, 330], [62, 460], [52, 620], [85, 800], [120, 1030]] },
];

export default class MountainScene {
  static id = 'mountain';
  static cupArt = true;
  static title = 'Ski Mountain';
  static kind = 'ambient';
  static backdrop = { image: 'bg-mountain.jpg', fx: 'still', snow: 0.35, veil: 0.22, atmos: [0.1, 0.13, 0.25], edgeFrost: 0.35 };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.time = 0;
    this.runs = RUNS.map((r) => ({ ...r, path: new Path(r.pts) }));
    this.halo = makeHalo();
    this.img = sprites('skier-1', 'skier-2', 'elk');
    this.skierImgs = hueVariants(this.img['skier-1'], [0, 200, 140, 300, 250]);
    this.boarderImgs = hueVariants(this.img['skier-2'], [0, 160, 260]);
    this.trails = this._layer();
    this.fx = new Sparkles();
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
    this.avalanches = [];
    this.powder = [];
    this.lastTouches = [];
    this.animals = ['bull', 'elk', 'elk', 'elk', 'elk'].map((type, i) => new Animal(this, type, i));
    this.skiers = [];
    for (let i = 0; i < 18; i++) {
      const s = new Skier(this, i, i % 6 === 5);
      s.lane = rand(-1, 1);
      this.skiers.push(s);
    }
  }

  _nearestRun(x, y) {
    let best = null;
    for (const r of this.runs) {
      const n = r.path.nearest(x, y);
      if (!best || n.d < best.d) best = { d: n.d, run: r, s: n.s };
    }
    return best;
  }

  // ------------------------------------------------------------------------------- update

  update(dt, field) {
    this.time += dt;
    const { W, H } = this;
    const view = (this.view = stillView(this.app));
    const P = (b) => view.toPhoto(b.x * W, b.y * H);
    const touches = field.touches.map(P);
    const avoid = field.hovers.map((t) => ({ ...P(t), r: 240 }))
      .concat(field.objects.map((o) => ({ ...P(o), r: 130 })));

    // hands: hover cracks the slab (or sifts the pines), touch lets it go
    this.hands.update(dt, field, W, H);
    for (const h of this.hands.list) {
      const p = view.toPhoto(h.x, h.y);
      h.px = p.x; h.py = p.y;
      const near = this._nearestRun(p.x, p.y);
      h.near = near;
      h.onRun = near.d < 120;
      h.crack = h.state === 'hover' && h.onRun ? Math.min(1, (h.crack || 0) + dt / 1.8) : h.state === 'hover' ? 0 : h.crack || 0;
      if (h.state === 'hover' && h.hover > 0.5) {
        if (h.onRun && Math.random() < dt * (2 + h.crack * 10)) this._puff(p.x + rand(-40, 40) * (0.5 + h.crack), p.y + rand(-20, 20), 1, 40 + h.crack * 60);
        if (!h.onRun && Math.random() < dt * 8) {
          this.powder.push({ x: p.x + rand(-90, 90), y: p.y + rand(-90, 90), vx: rand(-10, 10), vy: rand(10, 40), size: rand(8, 16), grow: 6, life: rand(0.6, 1.1), max: 1.1, drag: 1 });
        }
      }
      if (h.tapped) { this._press(p.x, p.y, h.crack || 0); h.crack = 0; }
    }
    // a hand held on a skier keeps knocking them down
    for (const t of touches) for (const s of this.skiers) if (s.canFall() && Math.hypot(s.x - t.x, s.y - t.y) < 60) s.wipeout(0, 0);

    for (const s of this.skiers) s.update(dt, avoid);
    const hands = touches.concat(field.hovers.map(P));
    for (const a of this.animals) a.update(dt, hands);
    this._updateAvalanches(dt);

    for (let i = this.powder.length - 1; i >= 0; i--) {
      const p = this.powder[i];
      p.life -= dt;
      if (p.life <= 0) { this.powder.splice(i, 1); continue; }
      p.vx *= 1 - p.drag * dt;
      p.vy *= 1 - p.drag * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.size += p.grow * dt;
    }

    this._fade = (this._fade || 0) + dt;
    if (this._fade > 0.15) {
      this._fade = 0;
      const g = this.trails.g;
      g.globalCompositeOperation = 'destination-out';
      g.fillStyle = 'rgba(0,0,0,0.025)';
      g.fillRect(0, 0, W, H);
      g.globalCompositeOperation = 'source-over';
    }
    this.fx.update(dt);
  }

  _press(x, y, charge = 0) {
    const hit = this.skiers.filter((s) => s.canFall() && Math.hypot(s.x - x, s.y - y) < 85);
    if (hit.length) {
      for (const s of hit) s.wipeout(0, 0);
      return;
    }
    const near = this._nearestRun(x, y);
    if (near.d < 120) this.avalanche(x, y, charge > 0.95);
    else {
      // snow shaken off the pines
      this.fx.burst(x, y, { count: 30, color: '235,242,255', speed: 240, size: 20, life: 1 });
      sfx.play('sparkle', { x: x / this.W, vol: 0.3, pitch: 0.8 });
      this._puff(x, y, 12, 130);
    }
  }

  onEvent(name, e) {
    const s = this.view ? this.view.toPhoto((e.x ?? rand(0.35, 0.65)) * this.W, (e.y ?? rand(0.3, 0.7)) * this.H) : { x: this.W / 2, y: this.H / 2 };
    const { x, y } = s;
    if (name === 'cupAdded') {
      this.fx.ring(x, y, { color: '220,235,255', radius: 150, width: 8 });
      this._puff(x, y, 14, 160);
    } else if (name === 'cupRemoved' || name === 'bounce') {
      this.fx.burst(x, y, { count: 70, color: '240,246,255', speed: 480, size: 26, life: 1.2 });
      this.fx.ring(x, y, { color: '210,230,255', radius: 300, width: 12 });
      this.avalanche(x, y, true);
    }
  }

  _puff(x, y, n, speed) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28, v = rand(0.3, 1) * speed;
      this.powder.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, size: rand(18, 34), grow: rand(20, 40), life: rand(0.8, 1.4), max: 1.4, drag: 3 });
    }
  }

  // ----------------------------------------------------------------------------- avalanche

  // Snow slides downhill: along the nearest run's fall line (towards the bottom edge).
  avalanche(x, y, big) {
    const near = this._nearestRun(x, y);
    const a = near.run.path.at(near.s).a + rand(-0.15, 0.15);
    this.avalanches.push({ x0: x, y0: y, a, dx: Math.cos(a), dy: Math.sin(a), d: 0, v: big ? 200 : 150, w: big ? 160 : 100, t: 0, life: big ? 3.4 : 2.6, big });
    this._puff(x, y, big ? 30 : 18, big ? 260 : 180);
    this.app.backdrop?.splash(x / this.W, y / this.H, big ? 1.5 : 0.8, big ? 2.5 : 1.5);
    sfx.play('whoosh', { x: x / this.W, vol: big ? 0.7 : 0.4, pitch: big ? 0.6 : 0.8 });
    if (big) sfx.play('boom', { x: x / this.W, vol: 0.3, pitch: 0.6 });
  }

  _updateAvalanches(dt) {
    for (let i = this.avalanches.length - 1; i >= 0; i--) {
      const A = this.avalanches[i];
      A.t += dt;
      const k = A.t / A.life;
      A.v = Math.min(A.big ? 420 : 340, A.v + dt * 160) * (k > 0.7 ? 1 - (k - 0.7) * 2 : 1);
      A.d += A.v * dt;
      A.w += dt * (A.big ? 110 : 70);
      const fx = A.x0 + A.dx * A.d, fy = A.y0 + A.dy * A.d;
      const px = -A.dy, py = A.dx;
      // front of tumbling snow
      const n = Math.ceil(dt * (A.big ? 120 : 80) * (1 - k * 0.6));
      for (let j = 0; j < n; j++) {
        const o = rand(-0.5, 0.5) * A.w;
        const sp = A.v * rand(0.7, 1.15);
        this.powder.push({ x: fx + px * o, y: fy + py * o, vx: A.dx * sp + px * o * 0.4, vy: A.dy * sp + py * o * 0.4, size: rand(20, 40), grow: rand(25, 55), life: rand(0.9, 1.6), max: 1.6, drag: 1.6 });
      }
      // leave a trail of churned debris
      const g = this.trails.g;
      for (let j = 0; j < 3; j++) {
        const o = rand(-0.5, 0.5) * A.w * 0.9;
        const x = fx + px * o - A.dx * rand(0, 30), y = fy + py * o - A.dy * rand(0, 30), r = rand(4, 10);
        g.fillStyle = 'rgba(30,40,100,0.3)';
        g.beginPath();
        g.arc(x + 2, y + 3, r, 0, 6.28);
        g.fill();
        g.fillStyle = 'rgba(250,252,255,0.55)';
        g.beginPath();
        g.arc(x, y, r, 0, 6.28);
        g.fill();
      }
      // knock over skiers caught in the front
      for (const s of this.skiers) {
        if (!s.canFall()) continue;
        const rx = s.x - A.x0, ry = s.y - A.y0;
        const along = rx * A.dx + ry * A.dy, across = rx * px + ry * py;
        if (along > A.d - 70 && along < A.d + 30 && Math.abs(across) < A.w / 2 + 10) s.wipeout(A.dx * A.v * 0.8, A.dy * A.v * 0.8);
      }
      if (A.t >= A.life || fx < -100 || fy < -100 || fx > this.W + 100 || fy > this.H + 100) this.avalanches.splice(i, 1);
    }
  }

  // ------------------------------------------------------------------------------- render

  render(ctx) {
    const t = this.time;
    ctx.save();
    ctx.setTransform(...(this.view || stillView(this.app)).matrix);
    ctx.drawImage(this.trails.c, 0, 0);
    for (const a of this.animals) a.render(ctx);
    this._renderFlag(ctx, t);
    const sorted = [...this.skiers].sort((a, b) => a.y - b.y);
    for (const s of sorted) s.render(ctx);

    // powder clouds (shadowed so white shows up on snow)
    const puff = glowSprite('255,255,255', 64), shade = glowSprite('20,30,80', 64);
    for (const p of this.powder) {
      const k = p.life / p.max;
      ctx.globalAlpha = Math.min(1, k * 2) * 0.45;
      ctx.drawImage(shade, p.x - p.size / 2 + 6, p.y - p.size / 2 + 8, p.size, p.size);
    }
    for (const p of this.powder) {
      const k = p.life / p.max;
      ctx.globalAlpha = Math.min(1, k * 2) * 0.9;
      ctx.drawImage(puff, p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.globalAlpha = 1;
    this._renderHands(ctx);
    this.fx.render(ctx);
    ctx.restore();
  }

  // (photo coordinates) the fracture under a hovering hand and the path the slide would take
  _renderHands(ctx) {
    const t = this.time;
    for (const h of [...this.hands.list, ...this.hands.fading]) {
      const a = h.hover;
      if (a < 0.03 || h.px == null) continue;
      if (!h.onRun) {
        // a soft glow over the pines
        ctx.globalAlpha = a * 0.35;
        ctx.drawImage(glowSprite('225,235,255', 64), h.px - 110, h.py - 110, 220, 220);
        ctx.globalAlpha = 1;
        continue;
      }
      const run = h.near.run, s0 = h.near.s, base = run.path.at(s0), k = h.crack || 0;
      const ox = h.px - base.x, oy = h.py - base.y, big = k > 0.95;
      // slide path: chevrons flowing down the fall line
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let i = 1; i <= 9; i++) {
        const f = ((i + t * 2.2) % 9) / 9;
        const q = run.path.at(s0 + 40 + f * (260 + k * 220));
        const x = q.x + ox * (1 - f * 0.3), y = q.y + oy * (1 - f * 0.3), w = 16 + f * 18 + k * 12;
        ctx.globalAlpha = a * Math.sin(f * Math.PI) * (0.45 + k * 0.45);
        ctx.strokeStyle = big ? 'rgba(255,120,90,0.95)' : 'rgba(225,240,255,0.95)';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(q.a + 2.4) * w, y + Math.sin(q.a + 2.4) * w);
        ctx.lineTo(x, y);
        ctx.lineTo(x + Math.cos(q.a - 2.4) * w, y + Math.sin(q.a - 2.4) * w);
        ctx.stroke();
      }
      // the crack: a jagged line across the slope, spreading sideways with the charge
      const pxn = -Math.sin(base.a), pyn = Math.cos(base.a), L = 30 + k * 150;
      const shake = k * 1.6 * Math.sin(t * 40);
      const pts = [];
      for (let i = -6; i <= 6; i++) {
        const u = (i / 6) * L, j = (i % 2 ? 1 : -1) * (0.4 + (((i + 13) * 7919) % 11) / 11) * (0.5 + k * 0.6);
        pts.push([h.px + pxn * u + Math.cos(base.a) * j * 9 + shake, h.py + pyn * u + Math.sin(base.a) * j * 9]);
      }
      ctx.globalAlpha = a;
      for (const [w, c] of [[9, 'rgba(20,30,80,0.55)'], [4, 'rgba(10,20,60,0.95)'], [1.5, 'rgba(255,255,255,0.9)']]) {
        ctx.strokeStyle = c;
        ctx.lineWidth = w;
        ctx.beginPath();
        pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y + (w === 1.5 ? -2 : 0)) : ctx.moveTo(x, y + (w === 1.5 ? -2 : 0))));
        ctx.stroke();
      }
      if (big) {
        ctx.globalAlpha = a * (0.4 + 0.3 * Math.sin(t * 10));
        ctx.drawImage(glowSprite('255,140,110', 64), h.px - 90, h.py - 90, 180, 180);
      }
      ctx.restore();
    }
  }

  // The Colorado flag flying from the lift tower (blue-white-blue with the red C and gold disc).
  _renderFlag(ctx, t) {
    ctx.save();
    ctx.translate(FLAG.x, FLAG.y);
    ctx.drawImage(this.halo, -30, -30, 90, 60);
    ctx.fillStyle = '#222';
    ctx.beginPath();
    ctx.arc(0, 0, 3.5, 0, 6.28);
    ctx.fill();
    const L = 44, Hh = 28, N = 10;
    const wave = (i) => Math.sin(t * 7 - i * 0.7) * 3 * (i / N);
    const band = (y0, y1, col) => {
      ctx.fillStyle = col;
      ctx.beginPath();
      for (let i = 0; i <= N; i++) ctx.lineTo((i / N) * L, y0 + wave(i));
      for (let i = N; i >= 0; i--) ctx.lineTo((i / N) * L, y1 + wave(i));
      ctx.closePath();
      ctx.fill();
    };
    band(-Hh / 2, -Hh / 6, '#0b3fa8');
    band(-Hh / 6, Hh / 6, '#ffffff');
    band(Hh / 6, Hh / 2, '#0b3fa8');
    const cx = L * 0.4, cy = wave(4);
    ctx.strokeStyle = '#d4202a';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(cx, cy, 8, 0.75, Math.PI * 2 - 0.75);
    ctx.stroke();
    ctx.fillStyle = '#ffc627';
    ctx.beginPath();
    ctx.arc(cx, cy, 4.2, 0, 6.28);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let i = 0; i <= N; i++) ctx.lineTo((i / N) * L, -Hh / 2 + wave(i));
    for (let i = N; i >= 0; i--) ctx.lineTo((i / N) * L, Hh / 2 + wave(i));
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }
}

// A soft dark disc drawn under small figures so they read on any part of the photo.
function makeHalo() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(5,8,25,0.7)');
  grd.addColorStop(0.55, 'rgba(5,8,25,0.4)');
  grd.addColorStop(1, 'rgba(5,8,25,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  return c;
}

// ------------------------------------------------------------------------------------ skiers

class Skier {
  constructor(scene, i, sled) {
    this.s = scene;
    this.sled = sled;
    this.idx = i;
    this.jacket = JACKETS[i % JACKETS.length];
    this.pants = ['#263238', '#37474f', '#1a237e', '#4e342e'][i % 4];
    this.helmet = JACKETS[(i * 3 + 5) % JACKETS.length];
    this.skis = ['#ffeb3b', '#e53935', '#00e5ff', '#ffffff', '#76ff03'][i % 5];
    this.sledCol = ['#d32f2f', '#1565c0', '#8d6e63'][i % 3];
    this.heading = 0;
    this.bias = 0;
    this.spin = 0;
    this.vx = 0;
    this.vy = 0;
    const runs = this._runs();
    this.run = runs[i % runs.length];
    this.sAt = rand(0, this.run.path.total * 0.9);
    this.phase = Math.random() * 6.28;
    this.speed = sled ? rand(70, 95) : rand(105, 160);
    this.amp = sled ? 6 : rand(0.5, 1);
    this.freq = rand(0.022, 0.034);
    this.state = 'ski';
    const p = this._pos();
    this.x = p.x;
    this.y = p.y;
    this.lx = this.x;
    this.ly = this.y;
  }

  _runs() {
    return this.s.runs;
  }

  canFall() {
    return this.state === 'ski' || this.state === 'glide';
  }

  _pos() {
    const p = this.run.path.at(this.sAt);
    // taper the carve near the ends so they glide in/out of the stations
    const off = Math.sin(this.phase) * (this.sled ? this.amp : this.amp * this.run.amp) + this.run.lane * this.lane + this.bias;
    return { x: p.x - Math.sin(p.a) * off, y: p.y + Math.cos(p.a) * off, a: p.a };
  }

  wipeout(vx, vy) {
    if (!this.canFall()) return;
    this.resume = this.state === 'ski' ? 'ski' : 'glide';
    this.state = 'tumble';
    this.timer = vx || vy ? 1.9 : 1.4;
    this.vx = vx;
    this.vy = vy;
    this.spinV = rand(9, 14) * (Math.random() < 0.5 ? -1 : 1);
    this.skiA = [rand(0, 6.28), rand(0, 6.28)];
    this.skiO = [[rand(-28, 28), rand(-28, 28)], [rand(-28, 28), rand(-28, 28)]];
    this.s.fx.burst(this.x, this.y, { count: 18, color: '240,246,255', speed: 200, size: 18, life: 0.8 });
    sfx.play('pop', { x: this.x / this.s.W, vol: 0.35, pitch: 0.8 + Math.random() * 0.4 });
    this.s._puff(this.x, this.y, 6, 90);
  }

  // Start again at the top of a random run (the runs run off the top and bottom edges).
  restart() {
    const runs = this._runs();
    this.run = runs[(Math.random() * runs.length) | 0];
    this.sAt = 0;
    this.phase = rand(0, 6.28);
    this.bias = 0;
    this.lane = rand(-1, 1);
    const p = this._pos();
    this.x = this.lx = p.x;
    this.y = this.ly = p.y;
    this.state = 'ski';
  }

  update(dt, avoid) {
    const s = this.s;
    if (this.state === 'tumble') {
      this.timer -= dt;
      this.spin += this.spinV * dt;
      this.spinV *= 1 - 1.5 * dt;
      this.vx *= 1 - 2 * dt;
      this.vy *= 1 - 2 * dt;
      this.x += this.vx * dt;
      this.y += this.vy * dt;
      if (this.timer <= 0) this.state = this.resume === 'ski' ? 'getup' : 'glide';
      this.timer = this.state === 'getup' ? 0.4 : this.timer;
      this.lx = this.x;
      this.ly = this.y;
      return;
    }
    if (this.state === 'getup' || this.state === 'glide') {
      // ski back onto the run
      if (this.state === 'getup') this.sAt = this.run.path.nearest(this.x, this.y).s;
      const p = this._pos();
      const tx = p.x, ty = p.y, sp = 90;
      const dx = tx - this.x, dy = ty - this.y, d = Math.hypot(dx, dy);
      if (d > 2) {
        const st = Math.min(d, sp * dt);
        this.x += (dx / d) * st;
        this.y += (dy / d) * st;
        this._turn(Math.atan2(dy, dx), dt * 6);
      } else this.state = 'ski';
      this.lx = this.x;
      this.ly = this.y;
      return;
    }

    // skiing down the run
    const total = this.run.path.total;
    const steep = 1;
    this.sAt += this.speed * steep * dt;
    this.phase += this.speed * steep * dt * this.freq;
    // carve away from hovering hands and cups
    let want = 0;
    const p0 = this.run.path.at(this.sAt);
    for (const h of avoid) {
      const dx = h.x - p0.x, dy = h.y - p0.y, d = Math.hypot(dx, dy);
      if (d < h.r) {
        const side = -Math.sin(p0.a) * dx + Math.cos(p0.a) * dy; // + means hand is on the + side
        want += (side > 0 ? -1 : 1) * (1 - d / h.r) * 110;
      }
    }
    want = clamp(want, -95, 95);
    this.bias += (want - this.bias) * Math.min(1, dt * 4);
    const p = this._pos();
    const mvx = p.x - this.x, mvy = p.y - this.y;
    this.x = p.x;
    this.y = p.y;
    if (Math.abs(mvx) + Math.abs(mvy) > 0.01) this._turn(Math.atan2(mvy, mvx), dt * 12);
    // carve trail
    const g = s.trails.g;
    g.strokeStyle = this.sled ? 'rgba(40,50,110,0.3)' : 'rgba(30,40,100,0.35)';
    g.lineWidth = this.sled ? 2 : 1.6;
    const nx = -Math.sin(this.heading), ny = Math.cos(this.heading);
    g.beginPath();
    for (const o of this.sled ? [-6, 6] : [-2.5, 2.5]) {
      g.moveTo(this.lx + nx * o, this.ly + ny * o);
      g.lineTo(this.x + nx * o, this.y + ny * o);
    }
    g.stroke();
    this.lx = this.x;
    this.ly = this.y;

    if (this.sAt >= total) this.restart();
  }

  _turn(target, rate) {
    let d = target - this.heading;
    while (d > Math.PI) d -= 6.283;
    while (d < -Math.PI) d += 6.283;
    this.heading += clamp(d, -rate, rate);
  }

  render(ctx) {
    const tumbling = this.state === 'tumble';
    // high-detail sprite: skier, or a snowboarder riding sideways (board along the direction of travel)
    const set = this.sled ? this.s.boarderImgs : this.s.skierImgs;
    const img = set.length ? set[this.idx % set.length] : this.s.img[this.sled ? 'skier-2' : 'skier-1'];
    const carve = Math.cos(this.phase) * 0.35;
    if (drawCharacter(ctx, img, this.x, this.y, this.sled ? 66 : 62, this.heading + (tumbling ? this.spin : 0), {
      lean: (this.sled ? -Math.PI / 2 : 0) + (tumbling ? 0 : carve * (this.sled ? 0.5 : 1)),
      bob: tumbling ? 1 : 0, lift: tumbling ? 0.6 : 0, shadow: 0.6,
    })) return;
    ctx.save();
    ctx.translate(this.x, this.y);
    const riding = false;
    const lift = 1;
    if (tumbling) {
      // skis/sled scattered around
      ctx.strokeStyle = this.skis;
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      if (!this.sled) {
        for (let k = 0; k < 2; k++) {
          const [ox, oy] = this.skiO[k], a = this.skiA[k] + this.spin * 0.2;
          ctx.beginPath();
          ctx.moveTo(ox - Math.cos(a) * 16, oy - Math.sin(a) * 16);
          ctx.lineTo(ox + Math.cos(a) * 16, oy + Math.sin(a) * 16);
          ctx.stroke();
        }
      }
    }
    // dark halo so the skier reads on bright groomed snow and on the dark forest alike
    ctx.drawImage(this.s.halo, -28, -28, 56, 56);
    ctx.rotate(this.heading + (tumbling ? this.spin : 0));
    const k = 1.55 * lift;
    ctx.scale(k, k);
    if (this.sled) {
      ctx.fillStyle = this.sledCol;
      ctx.beginPath();
      ctx.roundRect(-11, -7, 22, 14, 5);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillRect(-9, -5, 18, 2);
    } else if (!tumbling) {
      // skis point along the heading (local +x)
      const spread = riding ? 4 : 3;
      ctx.strokeStyle = this.skis;
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-11, -spread);
      ctx.lineTo(13, -spread);
      ctx.moveTo(-11, spread);
      ctx.lineTo(13, spread);
      ctx.stroke();
      if (!riding) {
        // poles
        ctx.strokeStyle = '#cfd8dc';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, -7);
        ctx.lineTo(-9, -10);
        ctx.moveTo(0, 7);
        ctx.lineTo(-9, 10);
        ctx.stroke();
      }
    }
    // body (shoulders across the direction of travel)
    ctx.fillStyle = this.jacket;
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.ellipse(-1, 0, 5.5, 8, 0, 0, 6.28);
    ctx.fill();
    ctx.stroke();
    // head / helmet with goggles facing forward
    ctx.fillStyle = this.helmet;
    ctx.beginPath();
    ctx.arc(0.5, 0, 4.2, 0, 6.28);
    ctx.fill();
    ctx.fillStyle = '#ffb300';
    ctx.fillRect(3.2, -2.6, 1.6, 5.2);
    ctx.restore();
  }
}

// ------------------------------------------------------------------------------------- elk

class Animal {
  constructor(scene, type, i) {
    this.s = scene;
    this.type = type;
    const a = Math.random() * 6.28, d = Math.sqrt(Math.random()) * 0.8;
    this.x = MEADOW.x + Math.cos(a) * d * MEADOW.rx;
    this.y = MEADOW.y + Math.sin(a) * d * MEADOW.ry;
    this.heading = Math.random() * 6.28;
    this.state = 'graze';
    this.timer = rand(1, 5);
    this.phase = Math.random() * 6.28;
    this.k = type === 'bull' ? 1.9 : 1.65;
  }

  _pickTarget() {
    const a = Math.random() * 6.28, d = Math.sqrt(Math.random()) * 0.85;
    this.tx = MEADOW.x + Math.cos(a) * d * MEADOW.rx;
    this.ty = MEADOW.y + Math.sin(a) * d * MEADOW.ry;
  }

  _turn(target, rate) {
    let d = target - this.heading;
    while (d > Math.PI) d -= 6.283;
    while (d < -Math.PI) d += 6.283;
    this.heading += clamp(d, -rate, rate);
  }

  update(dt, hands) {
    const s = this.s;
    this.timer -= dt;
    let near = null;
    for (const h of hands) {
      const d = Math.hypot(this.x - h.x, this.y - h.y);
      if (d < 210 && (!near || d < near.d)) near = { d, h };
    }
    if (near) {
      this.state = 'flee';
      this.timer = 1.2;
      this.fleeA = Math.atan2(this.y - near.h.y, this.x - near.h.x);
    }
    let speed = 0;
    if (this.state === 'flee') {
      speed = this.type === 'bison' ? 80 : 105;
      this._turn(this.fleeA, dt * 7);
      if (this.timer <= 0) { this.state = 'walk'; this._pickTarget(); }
    } else if (this.state === 'walk') {
      speed = this.type === 'bison' ? 14 : 20;
      const dx = this.tx - this.x, dy = this.ty - this.y;
      this._turn(Math.atan2(dy, dx), dt * 1.5);
      if (Math.hypot(dx, dy) < 12) { this.state = 'graze'; this.timer = rand(3, 8); }
    } else if (this.timer <= 0) {
      this.state = 'walk';
      this._pickTarget();
    }
    this.phase += dt * (speed > 50 ? 14 : speed > 0 ? 5 : 2);
    this.x = clamp(this.x + Math.cos(this.heading) * speed * dt, 20, s.W - 20);
    this.y = clamp(this.y + Math.sin(this.heading) * speed * dt, 20, s.H - 20);
  }

  render(ctx) {
    const grazing = this.state === 'graze';
    const trot = this.state === 'flee';
    const moving = this.state !== 'graze';
    if (drawCharacter(ctx, this.s.img.elk, this.x, this.y, 30 * this.k, this.heading, {
      bob: moving ? Math.abs(Math.sin(this.phase)) : 0, lean: trot ? Math.sin(this.phase) * 0.06 : grazing ? Math.sin(this.phase * 0.5) * 0.05 : 0, shadow: 0.6,
    })) return;
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.drawImage(this.s.halo, -30 * this.k, -30 * this.k, 60 * this.k, 60 * this.k);
    ctx.rotate(this.heading + (trot ? Math.sin(this.phase) * 0.06 : 0));
    ctx.scale(this.k, this.k);
    const headX = grazing ? 15 + Math.sin(this.phase) * 1 : 17;
    if (this.type === 'bison') {
      ctx.fillStyle = '#3b271b';
      ctx.beginPath();
      ctx.ellipse(-3, 0, 12, 7.5, 0, 0, 6.28);
      ctx.fill();
      ctx.fillStyle = '#5c3d27';
      ctx.beginPath();
      ctx.ellipse(5, 0, 8, 9, 0, 0, 6.28);
      ctx.fill();
      ctx.fillStyle = '#6e4a30';
      ctx.beginPath();
      ctx.ellipse(6, 0, 4.5, 6, 0, 0, 6.28);
      ctx.fill();
      ctx.fillStyle = '#24170f';
      ctx.beginPath();
      ctx.ellipse(headX - 3, 0, 4.5, 4, 0, 0, 6.28);
      ctx.fill();
      ctx.strokeStyle = '#e8dcc0';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(headX - 4, -3.5);
      ctx.quadraticCurveTo(headX - 4, -6.5, headX - 1, -6);
      ctx.moveTo(headX - 4, 3.5);
      ctx.quadraticCurveTo(headX - 4, 6.5, headX - 1, 6);
      ctx.stroke();
      // tail
      ctx.strokeStyle = '#24170f';
      ctx.beginPath();
      ctx.moveTo(-15, 0);
      ctx.lineTo(-18, Math.sin(this.phase) * 2);
      ctx.stroke();
    } else {
      ctx.fillStyle = '#9a6a45';
      ctx.beginPath();
      ctx.ellipse(-1, 0, 12, 5.5, 0, 0, 6.28);
      ctx.fill();
      ctx.fillStyle = '#e8d2a6';
      ctx.beginPath();
      ctx.ellipse(-11, 0, 3.5, 4, 0, 0, 6.28);
      ctx.fill();
      ctx.fillStyle = '#4e3426';
      ctx.beginPath();
      ctx.ellipse(10, 0, 5.5, 3.6, 0, 0, 6.28);
      ctx.fill();
      ctx.fillStyle = '#6d4c3a';
      ctx.beginPath();
      ctx.ellipse(headX, 0, 3.8, 2.6, 0, 0, 6.28);
      ctx.fill();
      // ears
      ctx.fillStyle = '#4e3426';
      ctx.beginPath();
      ctx.ellipse(headX - 2, -3, 1.6, 1, -0.6, 0, 6.28);
      ctx.ellipse(headX - 2, 3, 1.6, 1, 0.6, 0, 6.28);
      ctx.fill();
      if (this.type === 'bull') {
        ctx.strokeStyle = '#efe3c8';
        ctx.lineWidth = 1.1;
        ctx.lineCap = 'round';
        ctx.beginPath();
        for (const sd of [-1, 1]) {
          ctx.moveTo(headX - 1.5, sd * 1.5);
          ctx.quadraticCurveTo(headX - 6, sd * 9, headX - 14, sd * 8);
          for (const [bx, by] of [[headX - 5, 6.5], [headX - 8.5, 8.4], [headX - 12, 8.4]]) {
            ctx.moveTo(bx, sd * by);
            ctx.lineTo(bx + 2.5, sd * (by + 2.6));
          }
        }
        ctx.stroke();
      }
    }
    ctx.restore();
  }
}
