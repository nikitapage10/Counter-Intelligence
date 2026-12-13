// RED ROCKS
// A stylised, top-down Red Rocks Amphitheatre at night (original art). The stage sits at the left
// end, framed by the two giant sandstone monoliths (Creation Rock along the top, Ship Rock along
// the bottom); curved stone rows climb away from it full of a crowd of phone lights and glow
// sticks that bob to the beat. Moving-head beams and lasers sweep the crowd and wash the rocks,
// and Denver's city lights glow beyond the hills at the right end.
// Touch the crowd: a wave of lights rolls through the rows. Touch the stage: pyro + a laser fan.
// Hover: follow-spots track your hands. Bounce / drops: everything at once.

import { Sparkles, clamp, rand, lerp, makeNoise, glowSprite } from '../fx.js';
import { beat, PALETTES, drawBeam, drawBeamTo, drawBeatBadge } from './audio-common.js';

const TAU = Math.PI * 2;
const STICKS = ['80,255,120', '255,60,200', '60,200,255', '255,220,60', '200,90,255', '255,120,40'];

export default class RedRocksScene {
  static id = 'redrocks';
  static title = 'Red Rocks';
  static kind = 'ambient';

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    const { W, H } = this;
    this.cx = 70; // centre of the row arcs (just behind the stage)
    this.cy = H / 2;
    this.stageX = 250; // stage front edge
    this.seatEnd = 1470;
    this.fx = new Sparkles();
    this._buildRocks();
    this._buildCrowd();
    this.bg = this._makeBackground();
    this.rockLight = document.createElement('canvas');
    this.rockLight.width = W / 4;
    this.rockLight.height = Math.ceil(H / 4);
    this.heads = Array.from({ length: 6 }, (_, i) => ({ x: this.stageX - 20, y: this.cy + (i - 2.5) * 62 }));
    this.cars = Array.from({ length: 7 }, (_, i) => ({ u: i / 7, v: rand(0.03, 0.06) * (i % 2 ? 1 : -1) }));
    this.reset();
  }

  reset() {
    this.time = 0;
    this.beats = 0;
    this.pal = 0;
    this.waves = [];
    this.pyro = [];
    this.fans = [];
    this.spots = [];
    this.cool = [];
    this.rockWash = 0;
    this.laserMode = false;
  }

  // Half-width of the seating bowl at x: narrow at the stage, wider up the hill.
  hw(x) { return 160 + clamp(x - this.stageX, 0, 1400) * 0.165; }

  inSeats(x, y) { return x > this.stageX + 40 && x < this.seatEnd && Math.abs(y - this.cy) < this.hw(x) - 6; }

  _buildRocks() {
    const { W, H, cy } = this;
    const jag = makeNoise(42);
    const edge = (sign, x0, x1, tipLen, bow) => {
      const pts = [];
      const outerY = sign < 0 ? -20 : H + 20;
      pts.push([x0 - 40, outerY]);
      for (let x = x0; x <= x1; x += 22) {
        const k = (x - x0) / (x1 - x0);
        let gap = 26 + (jag(x / 90, sign * 3) - 0.5) * 50;
        if (k < 0.08) gap += (1 - k / 0.08) * bow; // rounded nose near the stage
        const taper = k > 1 - tipLen ? Math.pow((k - (1 - tipLen)) / tipLen, 1.6) : 0;
        const inner = cy + sign * (this.hw(x) + gap);
        pts.push([x, lerp(inner, outerY, taper)]);
      }
      pts.push([x1 + 40, outerY]);
      return pts;
    };
    this.rocks = [
      { name: 'Creation Rock', pts: edge(-1, 150, 1290, 0.35, 70), tone: [150, 58, 38] },
      { name: 'Ship Rock', pts: edge(1, 110, 1120, 0.25, 30), tone: [162, 66, 40] },
    ];
  }

  _buildCrowd() {
    const people = [];
    this.rows = [];
    let row = 0;
    for (let r = 300; r < this.seatEnd - this.cx; r += 34, row++) {
      this.rows.push(r);
      const step = 15 / r;
      for (let a = -1.2; a <= 1.2; a += step) {
        const x = this.cx + Math.cos(a) * r + rand(-3, 3);
        const y = this.cy + Math.sin(a) * r + rand(-3, 3);
        if (!this.inSeats(x, y)) continue;
        if (Math.abs(Math.abs(a) - 0.3) < 10 / r) continue; // two aisles
        if (Math.random() < 0.12) continue; // empty seats
        const light = Math.random() < 0.62;
        const phone = Math.random() < 0.5;
        people.push({ x, y, a, row, light, ph: rand(0, TAU),
          c: phone ? '255,246,225' : STICKS[(Math.random() * STICKS.length) | 0],
          s: phone ? rand(15, 21) : rand(18, 26), phone });
      }
    }
    this.people = people;
    this.lights = people.filter((p) => p.light);
  }

  _rockPath(g, rock, s = 1) {
    g.beginPath();
    rock.pts.forEach(([x, y], i) => (i ? g.lineTo(x * s, y * s) : g.moveTo(x * s, y * s)));
    g.closePath();
  }

  _makeBackground() {
    const { W, H, cx, cy } = this;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');

    // terrain at quarter res: dark scrub hills
    const q = 4, w = W / q, h = Math.ceil(H / q);
    const tc = document.createElement('canvas');
    tc.width = w; tc.height = h;
    const tg = tc.getContext('2d');
    const img = tg.createImageData(w, h);
    const n1 = makeNoise(7), n2 = makeNoise(23);
    // rock mask for texturing
    const mc = document.createElement('canvas');
    mc.width = w; mc.height = h;
    const mg = mc.getContext('2d');
    this.rocks.forEach((rk, i) => { mg.fillStyle = i ? '#00f' : '#f00'; this._rockPath(mg, rk, 1 / q); mg.fill(); });
    const mask = mg.getImageData(0, 0, w, h).data;
    // per column: where each rock's inner (seat-side) edge is, so strata can follow the cliff line
    const topEdge = new Float32Array(w), botEdge = new Float32Array(w).fill(h);
    for (let x = 0; x < w; x++) {
      for (let y = 0; y < h; y++) {
        const o = (y * w + x) * 4;
        if (mask[o] > 128) topEdge[x] = y;
        if (mask[o + 2] > 128 && botEdge[x] === h) botEdge[x] = y;
      }
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      const n = n1(x / 30, y / 30, 4);
      let r = 14 + n * 18, gg = 12 + n * 16, b = 16 + n * 14;
      const rk = mask[o] > 128 ? 0 : mask[o + 2] > 128 ? 1 : -1;
      if (rk >= 0) {
        const tone = this.rocks[rk].tone;
        const d = rk ? y - botEdge[x] : topEdge[x] - y; // distance into the rock from its seat-side rim
        const warp = n2(x / 14, y / 14, 3) * 5;
        const strata = 0.5 + 0.5 * Math.sin(d / 2.6 + warp + x * 0.02);
        const grain = n2(x / 4, y / 4, 2);
        const lit = 0.5 + 0.55 * Math.exp(-d / 28) + 0.35 * Math.exp(-d / 3); // lit by the stage at the rim
        const lum = lit * (0.78 + strata * 0.28 + (grain - 0.5) * 0.3) * (0.85 + n * 0.3);
        r = tone[0] * lum; gg = tone[1] * lum; b = tone[2] * lum;
      }
      img.data[o] = r; img.data[o + 1] = gg; img.data[o + 2] = b; img.data[o + 3] = 255;
    }
    tg.putImageData(img, 0, 0);
    g.imageSmoothingEnabled = true;
    g.drawImage(tc, 0, 0, W, H);

    // rock relief: moonlit rim + shadowed inner face + cracks
    for (const rk of this.rocks) {
      g.save();
      this._rockPath(g, rk);
      g.clip();
      g.lineJoin = 'round';
      g.strokeStyle = 'rgba(0,0,0,0.35)';
      g.lineWidth = 14;
      this._rockPath(g, rk);
      g.stroke();
      g.strokeStyle = 'rgba(255,190,150,0.35)';
      g.lineWidth = 6;
      g.stroke();
      g.strokeStyle = 'rgba(40,10,5,0.35)';
      g.lineWidth = 2;
      for (let k = 0; k < 22; k++) {
        const [px, py] = rk.pts[1 + ((Math.random() * (rk.pts.length - 3)) | 0)];
        let x = px, y = py, a = Math.atan2((py < cy ? -1 : 1), 0.4) + rand(-0.5, 0.5);
        g.beginPath(); g.moveTo(x, y);
        for (let s = 0; s < 8; s++) { a += rand(-0.4, 0.4); x += Math.cos(a) * 14; y += Math.sin(a) * 14; g.lineTo(x, y); }
        g.stroke();
      }
      g.restore();
    }

    // seating bowl: clip to the bowl and draw stone rows
    g.save();
    g.beginPath();
    for (let x = this.stageX + 40; x <= this.seatEnd; x += 20) g.lineTo(x, cy - this.hw(x));
    for (let x = this.seatEnd; x >= this.stageX + 40; x -= 20) g.lineTo(x, cy + this.hw(x));
    g.closePath();
    g.fillStyle = '#17131a';
    g.fill();
    g.clip();
    for (const r of this.rows) {
      g.strokeStyle = '#3b3439';
      g.lineWidth = 12;
      g.beginPath(); g.arc(cx, cy, r + 8, -1.3, 1.3); g.stroke();
      g.strokeStyle = 'rgba(150,130,130,0.25)';
      g.lineWidth = 2;
      g.beginPath(); g.arc(cx, cy, r + 3, -1.3, 1.3); g.stroke();
    }
    // aisles
    g.strokeStyle = '#2a2328';
    g.lineWidth = 18;
    for (const a of [-0.3, 0.3]) { g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * 2000, cy + Math.sin(a) * 2000); g.stroke(); }
    g.restore();
    // crowd heads
    g.fillStyle = '#0b090c';
    for (const p of this.people) { g.beginPath(); g.arc(p.x, p.y, 5, 0, TAU); g.fill(); }

    // stage: deck, curved roof shell, speaker stacks
    g.fillStyle = '#121016';
    g.fillRect(40, cy - 175, this.stageX - 40, 350);
    g.fillStyle = '#26222c';
    g.beginPath();
    g.moveTo(30, cy - 190);
    g.quadraticCurveTo(this.stageX + 30, cy, 30, cy + 190);
    g.closePath();
    g.fill();
    g.strokeStyle = '#4a4552';
    g.lineWidth = 3;
    for (let k = 1; k < 6; k++) {
      g.beginPath();
      g.moveTo(30, cy - 190 + k * 63);
      g.lineTo(30 + (this.stageX - 20) * Math.sin((k / 6) * Math.PI) * 0.5, cy - 190 + k * 63);
      g.stroke();
    }
    g.fillStyle = '#060507';
    for (const sy of [-150, 120]) g.fillRect(this.stageX - 30, cy + sy, 40, 30);
    g.strokeStyle = '#6b6575';
    g.lineWidth = 4;
    g.strokeRect(this.stageX - 40, cy - 175, 20, 350); // front truss

    // pines on the hills beyond the bowl
    for (let k = 0; k < 160; k++) {
      const x = rand(this.seatEnd - 120, W - 250), y = rand(0, H);
      if (this.inSeats(x, y) || this.rocks.some((rk) => g.isPointInPath(this._pathOf(rk), x, y))) continue;
      const r = rand(8, 16);
      g.fillStyle = 'rgba(8,22,14,0.9)';
      g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
      g.fillStyle = 'rgba(30,60,40,0.6)';
      g.beginPath(); g.arc(x - r * 0.25, y - r * 0.25, r * 0.5, 0, TAU); g.fill();
    }

    // Denver: a street grid of sodium lights, brighter downtown
    const city = document.createElement('canvas');
    city.width = W; city.height = H;
    const cg = city.getContext('2d');
    const dx = 1820, dy = cy + 60;
    const glow = cg.createRadialGradient(dx, dy, 20, dx, dy, 520);
    glow.addColorStop(0, 'rgba(255,160,70,0.35)');
    glow.addColorStop(1, 'rgba(255,140,60,0)');
    cg.fillStyle = glow;
    cg.fillRect(0, 0, W, H);
    const dens = makeNoise(99);
    cg.save();
    cg.translate(dx, dy);
    cg.rotate(0.08);
    for (let gx = -460; gx < 300; gx += 13) for (let gy = -560; gy < 560; gy += 13) {
      const x = dx + gx, y = dy + gy;
      const fade = clamp((x - 1600) / 160, 0, 1);
      const d = Math.hypot(gx, gy) / 520;
      const p = fade * (0.85 - d * 0.6) * (0.5 + dens(x / 70, y / 70, 3));
      if (Math.random() > p) continue;
      const warm = Math.random() < 0.75;
      cg.fillStyle = warm ? `rgba(255,${170 + rand(0, 50) | 0},90,${0.5 + Math.random() * 0.5})` : 'rgba(220,235,255,0.8)';
      const s = Math.random() < 0.08 ? 3 : 2;
      cg.fillRect(gx, gy, s, s);
    }
    // downtown towers (roofs with blinking-red-light spots drawn later)
    this.towers = [];
    for (let k = 0; k < 16; k++) {
      const tx = rand(-70, 70), ty = rand(-90, 90), tw = rand(14, 30), th = rand(14, 30);
      cg.fillStyle = '#2b2630';
      cg.fillRect(tx - tw / 2, ty - th / 2, tw, th);
      cg.fillStyle = 'rgba(255,230,170,0.9)';
      for (let wy = -th / 2 + 3; wy < th / 2 - 2; wy += 5) for (let wx = -tw / 2 + 3; wx < tw / 2 - 2; wx += 5) if (Math.random() < 0.5) cg.fillRect(wx, wy, 2, 2);
      this.towers.push({ x: dx + tx, y: dy + ty, ph: rand(0, TAU) });
    }
    cg.restore();
    g.globalCompositeOperation = 'lighter';
    g.drawImage(city, 0, 0);
    g.globalCompositeOperation = 'source-over';

    // the road winding down from the venue toward the city
    this.road = [];
    for (let k = 0; k <= 40; k++) {
      const u = k / 40, v = 1 - u;
      // quadratic curve from the top of the bowl, round the hill, down into the city
      const p0 = [this.seatEnd - 60, 40], p1 = [1700, cy - 80], p2 = [1560, H - 30];
      this.road.push([v * v * p0[0] + 2 * u * v * p1[0] + u * u * p2[0], v * v * p0[1] + 2 * u * v * p1[1] + u * u * p2[1]]);
    }
    g.strokeStyle = 'rgba(70,64,70,0.9)';
    g.lineWidth = 8;
    g.beginPath();
    this.road.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.stroke();

    // night falloff vignette
    const v = g.createRadialGradient(W * 0.45, cy, H * 0.3, W * 0.45, cy, W * 0.7);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(0,0,0,0.45)');
    g.fillStyle = v;
    g.fillRect(0, 0, W, H);
    return c;
  }

  _pathOf(rk) {
    if (!rk.path) {
      rk.path = new Path2D();
      rk.pts.forEach(([x, y], i) => (i ? rk.path.lineTo(x, y) : rk.path.moveTo(x, y)));
      rk.path.closePath();
    }
    return rk.path;
  }

  get colors() { return PALETTES[this.pal]; }

  update(dt, field) {
    const { W, H } = this;
    this.time += dt;
    beat.update(dt);
    if (beat.onBeat) {
      this.beats++;
      if (this.beats % 16 === 0) this.pal = (this.pal + 1 + ((Math.random() * 4) | 0)) % PALETTES.length;
      if (this.beats % 8 === 0) this.laserMode = !this.laserMode;
    }
    if (beat.drop) this._drop();
    this.rockWash = Math.max(0, this.rockWash - dt * 0.8);

    // touches (debounced per place)
    this.cool = this.cool.filter((c) => (c.t -= dt) > 0);
    for (const t of field.touches) {
      const x = t.x * W, y = t.y * H;
      const near = this.cool.find((c) => (c.x - x) ** 2 + (c.y - y) ** 2 < 200 ** 2);
      if (near) { near.x = x; near.y = y; near.t = Math.max(near.t, 0.25); continue; }
      this.cool.push({ x, y, t: 0.6 });
      if (x < this.stageX + 60) this._pyroShow(y);
      else if (this.inSeats(x, y)) this._wave(x, y);
      else {
        this.rockWash = 1;
        this.fx.burst(x, y, { count: 30, color: this.colors[0], speed: 380 });
      }
    }

    for (const w of this.waves) w.t += dt;
    this.waves = this.waves.filter((w) => w.t < 3.2);
    for (const p of this.pyro) p.t += dt;
    this.pyro = this.pyro.filter((p) => p.t < p.life);
    for (const f of this.fans) f.t += dt;
    this.fans = this.fans.filter((f) => f.t < 2.2);

    // follow-spots ease toward hovering hands
    const hands = field.hovers.concat(field.touches).map((h) => ({ x: h.x * W, y: h.y * H }));
    for (const h of hands) {
      let s = this.spots.find((sp) => (sp.x - h.x) ** 2 + (sp.y - h.y) ** 2 < 260 ** 2 && !sp.claimed);
      if (!s) { s = { x: h.x, y: h.y, a: 0 }; this.spots.push(s); }
      s.claimed = true;
      s.x += (h.x - s.x) * Math.min(1, dt * 8);
      s.y += (h.y - s.y) * Math.min(1, dt * 8);
      s.a = Math.min(1, s.a + dt * 4);
    }
    for (const s of this.spots) { if (!s.claimed) s.a -= dt * 2; s.claimed = false; }
    this.spots = this.spots.filter((s) => s.a > 0);

    for (const c of this.cars) c.u = (c.u + c.v * dt + 1) % 1;
    this.fx.update(dt);
  }

  _wave(x, y) {
    this.waves.push({ x, y, t: 0, c: this.colors[(Math.random() * 3) | 0] });
  }

  _pyroShow(y) {
    const jets = [-140, -70, 0, 70, 140];
    jets.forEach((o, i) => {
      if (Math.abs(this.cy + o - y) < 200 || Math.random() < 0.4) {
        this.pyro.push({ x: this.stageX + 10, y: this.cy + o, t: -i * 0.06 * Math.random(), life: 1.2 });
      }
    });
    this.fx.burst(this.stageX + 10, y, { count: 50, color: '255,190,90', speed: 600, size: 18, life: 1.2 });
    this.fans.push({ t: 0, c: this.colors[0], dir: Math.random() < 0.5 ? 1 : -1 });
    this.rockWash = Math.max(this.rockWash, 0.7);
  }

  _drop() {
    for (const o of [-150, -90, -30, 30, 90, 150]) this.pyro.push({ x: this.stageX + 10, y: this.cy + o, t: -Math.random() * 0.15, life: 1.4 });
    this.fans.push({ t: 0, c: this.colors[1], dir: 1 });
    this.waves.push({ x: this.stageX, y: this.cy, t: 0, c: this.colors[2] });
    this.rockWash = 1;
    this.fx.ring(this.stageX, this.cy, { color: '255,220,160', radius: 700, width: 18, life: 1.2 });
  }

  onEvent(name, e) {
    if (name === 'bounce') this._drop();
    else if (name === 'cupAdded' && e.x != null) this._wave(e.x * this.W, e.y * this.H);
  }

  render(ctx) {
    const { W, H, cx, cy } = this;
    const t = this.time, bass = beat.bass, lvl = beat.level, ph = beat.phase;
    const cols = this.colors;
    ctx.drawImage(this.bg, 0, 0);

    // rock wash: stage colours painting the monoliths (quarter-res, clipped to the rocks)
    const rl = this.rockLight, rg = rl.getContext('2d');
    rg.globalCompositeOperation = 'source-over';
    rg.clearRect(0, 0, rl.width, rl.height);
    rg.globalCompositeOperation = 'lighter';
    const wash = 0.35 + 0.35 * bass + 0.4 * this.rockWash;
    for (let k = 0; k < 6; k++) {
      const x = (200 + k * 190 + Math.sin(t * 0.7 + k) * 60) / 4;
      for (const sgn of [-1, 1]) {
        const y = (cy + sgn * (this.hw(x * 4) + 90)) / 4;
        rg.globalAlpha = wash * (k % 2 ? 0.8 : 1);
        rg.drawImage(glowSprite(cols[(k + (sgn > 0)) % 3], 64), x - 45, y - 45, 90, 90);
      }
    }
    rg.globalAlpha = 1;
    rg.globalCompositeOperation = 'destination-in';
    rg.fillStyle = '#fff';
    rg.beginPath();
    for (const rk of this.rocks) rk.pts.forEach(([x, y], i) => (i ? rg.lineTo(x / 4, y / 4) : rg.moveTo(x / 4, y / 4)));
    rg.fill();
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.5;
    ctx.drawImage(rl, 0, 0, W, H);
    ctx.globalAlpha = 1;

    // stage glow
    const sg = 520 + bass * 200;
    ctx.globalAlpha = 0.35 + 0.4 * bass;
    ctx.drawImage(glowSprite(cols[0], 128), this.stageX - sg / 2, cy - sg / 2, sg, sg);
    ctx.globalAlpha = 1;

    // crowd lights
    const bounce = Math.exp(-ph * 5); // jump on each beat
    const sway = Math.sin((beat.count + ph) * Math.PI / 2);
    for (const p of this.lights) {
      let boost = 0, wc = null;
      for (const w of this.waves) {
        const d = Math.hypot(p.x - w.x, p.y - w.y);
        const front = w.t * 650;
        const e = Math.exp(-(((d - front) / 70) ** 2)) * (1 - w.t / 3.2);
        if (e > boost) { boost = e; wc = w.c; }
      }
      const jump = bounce * (0.5 + 0.5 * Math.sin(p.ph + p.row * 0.4)); // not everyone jumps alike
      const x = p.x + sway * (p.phone ? 6 : 10) * Math.sin(p.ph);
      const y = p.y + jump * 3 * Math.cos(p.ph);
      const s = p.s * 1.15 * (0.8 + 0.45 * jump * (0.4 + bass) + boost * 1.2);
      ctx.globalAlpha = clamp(0.35 + 0.35 * lvl + 0.25 * jump + boost, 0, 1);
      ctx.drawImage(glowSprite(boost > 0.3 ? wc : p.c, 32), x - s / 2, y - s / 2, s, s);
    }
    ctx.globalAlpha = 1;

    // moving heads sweeping the crowd
    const beams = 0.4 + 0.35 * lvl + 0.3 * bass;
    this.heads.forEach((hd, i) => {
      const u = i / 5 - 0.5;
      const base = u * 0.9 + Math.sin((beat.count + ph) * Math.PI / 4 + i * 0.9) * 0.35;
      const c = cols[i % 3];
      drawBeam(ctx, hd.x, hd.y, base, 1350, 70 + bass * 40, c, beams * 0.45);
      drawBeam(ctx, hd.x, hd.y, base, 1350, 14, c, beams * 0.9);
      ctx.globalAlpha = 0.8;
      ctx.drawImage(glowSprite(c, 32), hd.x - 30, hd.y - 30, 60, 60);
      ctx.globalAlpha = 1;
    });

    // laser show: thin beams fanning from centre stage on alternate 8-beat sections
    if (this.laserMode) {
      for (let i = 0; i < 9; i++) {
        const a = (i / 8 - 0.5) * 1.1 * (0.6 + 0.4 * Math.sin(t * 1.7)) + Math.sin(t * 0.9) * 0.2;
        drawBeam(ctx, this.stageX - 30, cy, a, 1500, 8, cols[1], 0.75 * (0.6 + 0.4 * bounce));
      }
    }
    for (const f of this.fans) {
      const k = f.t / 2.2;
      for (let i = 0; i < 15; i++) {
        const a = (i / 14 - 0.5) * 1.3 * Math.min(1, f.t * 3) + Math.sin(f.t * 3) * 0.25 * f.dir;
        drawBeam(ctx, this.stageX - 30, cy, a, 1600, 26, f.c, (1 - k) * 0.5);
        drawBeam(ctx, this.stageX - 30, cy, a, 1600, 7, f.c, 1 - k);
      }
    }

    // follow-spots from the stage truss
    for (const s of this.spots) {
      drawBeamTo(ctx, this.stageX - 20, s.y < cy ? cy - 150 : cy + 150, s.x, s.y, 90, '255,245,220', 0.22 * s.a);
      const r = 300;
      ctx.globalAlpha = 0.55 * s.a;
      ctx.drawImage(glowSprite('255,248,230', 128), s.x - r / 2, s.y - r / 2, r, r);
    }
    ctx.globalAlpha = 1;

    // pyro fireballs (seen from above: blooming balls of flame)
    for (const p of this.pyro) {
      if (p.t < 0) continue;
      const k = p.t / p.life;
      const r = 70 + 260 * Math.sqrt(k);
      ctx.globalAlpha = (1 - k) * 0.9;
      ctx.drawImage(glowSprite('255,120,30', 128), p.x - r / 2, p.y - r / 2, r, r);
      const r2 = r * 0.5 * (1 - k * 0.5);
      ctx.globalAlpha = (1 - k) * (1 - k);
      ctx.drawImage(glowSprite('255,230,150', 64), p.x - r2 / 2, p.y - r2 / 2, r2, r2);
      if (p.t < 0.05 && !p.sparked) {
        p.sparked = true;
        this.fx.burst(p.x, p.y, { count: 18, color: '255,200,100', speed: 500, size: 14, life: 1 });
      }
    }
    ctx.globalAlpha = 1;

    // Denver: city glow breathing, tower beacons, cars on the road
    for (const tw of this.towers) {
      const b = 0.5 + 0.5 * Math.sin(t * 2 + tw.ph);
      ctx.globalAlpha = b * 0.8;
      ctx.drawImage(glowSprite('255,40,40', 32), tw.x - 6, tw.y - 6, 12, 12);
    }
    for (const c of this.cars) {
      const f = c.u * (this.road.length - 1), i = Math.floor(f), k = f - i;
      const a = this.road[i], b = this.road[Math.min(i + 1, this.road.length - 1)];
      const x = lerp(a[0], b[0], k), y = lerp(a[1], b[1], k);
      ctx.globalAlpha = 0.9;
      ctx.drawImage(glowSprite(c.v > 0 ? '255,240,200' : '255,50,40', 32), x - 8, y - 8, 16, 16);
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    this.fx.render(ctx);
    drawBeatBadge(ctx, W, H, t);
  }
}
