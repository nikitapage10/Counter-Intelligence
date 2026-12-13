// WINTER VILLAGE
// A cozy snowy village at night, seen from above. Warm light spills from windows onto the snow,
// chimneys puff smoke, string lights twinkle between houses and a big Christmas tree glows in
// the town square while villagers (some with lanterns) stroll the winding paths.
// Touch a house: its lights flare on. Touch a pine: snow shakes off. Touch the big tree: its
// lights switch to a new colour scheme. Villagers gather to look at a hovering hand and scatter
// from touches. Cups get a ring of fairy lights; lifting a cup (or a bounce) sets off fireworks.

import { Snowfall, Sparkles, clamp, rand, lerp, makeNoise, glowSprite, loadImage } from '../fx.js';
import { drawPine } from './pond.js';
import { Path, Presser, Fireworks, seeded, roofRect } from './winter-common.js';

const COATS = ['#d32f2f', '#1976d2', '#388e3c', '#fbc02d', '#7b1fa2', '#f57c00', '#0097a7', '#c2185b', '#5d4037', '#eceff1'];
const ROOFS = ['#8e2b23', '#3e5c3a', '#5a3d2b', '#2f4a6b', '#7a2f4f', '#6b4a2b'];
const WARM = '255,190,110';
const SCHEMES = [
  { name: 'classic', cols: ['255,70,70', '255,210,80', '90,230,120', '90,170,255', '240,120,255'], mode: 'twinkle' },
  { name: 'gold', cols: ['255,200,110', '255,235,170', '255,165,70'], mode: 'pulse' },
  { name: 'candy', cols: ['255,60,60', '255,255,255'], mode: 'chase' },
  { name: 'ice', cols: ['120,200,255', '210,240,255', '170,150,255'], mode: 'twinkle' },
  { name: 'holly', cols: ['255,60,60', '80,230,110', '255,215,120'], mode: 'chase' },
  { name: 'rainbow', cols: ['255,70,70', '255,160,60', '255,240,90', '90,230,120', '90,170,255', '200,120,255'], mode: 'wave' },
];

export default class VillageScene {
  static id = 'village';
  static title = 'Winter Village';
  static kind = 'ambient';

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.time = 0;
    this.rng = seeded(20261218);
    this.cx = this.W / 2;
    this.cy = this.H / 2;
    this._buildPaths();
    this._placeHouses();
    this._placeTrees();
    this._placeLamps();
    this._buildStrands();
    this.bg = this._makeBackground();
    this.trails = this._layer();
    this.fall = new Snowfall(this.W, this.H, 150);
    this.fx = new Sparkles();
    this.fw = new Fireworks();
    this.presser = new Presser(0.6);
    this.smokeSprite = glowSprite('215,222,240', 64);
    this.presents = [1, 2, 3, 4].map((i) => loadImage(`present-${i}.png`));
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
    this.scheme = 0;
    this.treeFlash = 0;
    this.smoke = [];
    this.cupRings = new Map();
    this._ambientFw = rand(25, 45);
    this._dimTimer = 12;
    for (const h of this.houses) {
      h.base = this.rng() < 0.75 ? rand(0.6, 1) : 0.08;
      h.flare = 0;
      h.eave = this.rng() < 0.45;
      h.smokeT = rand(0, 1);
    }
    for (const t of this.trees) t.shake = 0;
    this.bigTree.shake = 0;
    this.villagers = Array.from({ length: 16 }, (_, i) => new Villager(this, i));
  }

  // ------------------------------------------------------------------------------- layout

  _buildPaths() {
    const { cx, cy } = this;
    const ring = [];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ring.push([cx + Math.cos(a) * 250, cy + Math.sin(a) * 178]);
    }
    const P = (pts, loop) => new Path(pts, { loop });
    this.paths = [
      P(ring, true),
      P([[-40, 610], [200, 520], [420, 640], [600, 560], [cx - 250, cy]]),
      P([[cx + 250, cy], [1330, 420], [1520, 360], [1720, 450], [1960, 390]]),
      P([[cx, cy - 178], [900, 210], [1010, 110], [940, -40]]),
      P([[cx, cy + 178], [1040, 780], [930, 880], [1000, 1030]]),
      P([[200, 520], [300, 360], [220, 210], [350, 70], [320, -40]]),
      P([[1520, 360], [1610, 560], [1490, 760], [1630, 1030]]),
    ];
    // Junctions: points shared by several paths.
    const J = [[cx - 250, cy], [cx + 250, cy], [cx, cy - 178], [cx, cy + 178], [200, 520], [1520, 360]];
    this.junctions = this.paths.map(() => []);
    for (const [jx, jy] of J) {
      const on = [];
      this.paths.forEach((p, i) => {
        const n = p.nearest(jx, jy);
        if (n.d < 14) on.push({ path: i, s: n.s });
      });
      for (const a of on) this.junctions[a.path].push({ s: a.s, links: on.filter((b) => b !== a) });
    }
  }

  _distToPaths(x, y) {
    let best = Infinity;
    for (const p of this.paths) {
      for (const [px, py] of p.pts) {
        const d = (px - x) ** 2 + (py - y) ** 2;
        if (d < best) best = d;
      }
    }
    return Math.sqrt(best);
  }

  _inPlaza(x, y, pad = 0) {
    return ((x - this.cx) / (300 + pad)) ** 2 + ((y - this.cy) / (225 + pad)) ** 2 < 1;
  }

  _placeHouses() {
    const R = this.rng;
    this.houses = [];
    for (let tries = 0; tries < 6000 && this.houses.length < 13; tries++) {
      const w = lerp(130, 175, R()), h = lerp(88, 112, R());
      const rad = Math.hypot(w, h) / 2;
      const x = lerp(rad + 20, this.W - rad - 20, R()), y = lerp(rad + 16, this.H - rad - 16, R());
      const dp = this._distToPaths(x, y);
      if (dp < rad + 26 || dp > rad + 110) continue;
      if (this._inPlaza(x, y, rad)) continue;
      if (this.houses.some((o) => Math.hypot(o.x - x, o.y - y) < o.rad + rad + 28)) continue;
      // face the nearest path
      let best = null;
      for (const p of this.paths) {
        const n = p.nearest(x, y);
        if (!best || n.d < best.d) best = { d: n.d, pt: p.at(n.s) };
      }
      const a = best.pt.a;
      const lx = (best.pt.x - x) * Math.cos(a) + (best.pt.y - y) * Math.sin(a);
      const ly = -(best.pt.x - x) * Math.sin(a) + (best.pt.y - y) * Math.cos(a);
      const side = ly > 0 ? 1 : -1;
      const house = {
        x, y, w, h, rad, a, side,
        r: Math.max(75, rad + 6),
        roof: ROOFS[(R() * ROOFS.length) | 0],
        wing: R() < 0.35,
        doorX: clamp(lx, -w * 0.3, w * 0.3),
        eaveCols: SCHEMES[(R() * SCHEMES.length) | 0].cols,
      };
      const toWorld = (u, v) => [x + u * Math.cos(a) - v * Math.sin(a), y + u * Math.sin(a) + v * Math.cos(a)];
      house.toWorld = toWorld;
      house.chimney = toWorld(-w * 0.26, -side * h * 0.2);
      house.door = toWorld(house.doorX, side * (h / 2 + 30));
      house.windows = [toWorld(-w * 0.3, h / 2 + 16), toWorld(w * 0.3, h / 2 + 16), toWorld(-w * 0.3, -h / 2 - 16), toWorld(w * 0.3, -h / 2 - 16)]
        .concat(house.wing ? [toWorld(w * 0.3 + 26 + 14, side * (h * 0.85))] : []);
      house.corners = [toWorld(-w / 2, -h / 2), toWorld(w / 2, -h / 2), toWorld(w / 2, h / 2), toWorld(-w / 2, h / 2)];
      // eave light bulb positions around the roof edge
      house.bulbs = [];
      const per = 2 * (w + h), n = Math.floor(per / 21);
      for (let i = 0; i < n; i++) {
        let d = (i / n) * per, u, v;
        if (d < w) { u = -w / 2 + d; v = -h / 2; } else if ((d -= w) < h) { u = w / 2; v = -h / 2 + d; } else if ((d -= h) < w) { u = w / 2 - d; v = h / 2; } else { d -= w; u = -w / 2; v = h / 2 - d; }
        house.bulbs.push(toWorld(u * 1.03, v * 1.06));
      }
      this.houses.push(house);
    }
  }

  _placeTrees() {
    const R = this.rng;
    this.trees = [];
    const ok = (x, y, r) =>
      this._distToPaths(x, y) > r + 30 &&
      !this._inPlaza(x, y, r + 10) &&
      !this.houses.some((h) => Math.hypot(h.x - x, h.y - y) < h.rad + r + 8) &&
      !this.trees.some((t) => Math.hypot(t.x - x, t.y - y) < (t.rad + r) * 0.85);
    for (let tries = 0; tries < 8000 && this.trees.length < 56; tries++) {
      const r = lerp(26, 50, R());
      // favour the edges of the table so the village feels nestled in a forest
      let x = R() * this.W, y = R() * this.H;
      if (R() < 0.55) { if (R() < 0.5) y = R() < 0.5 ? R() * 120 : this.H - R() * 120; else x = R() < 0.5 ? R() * 140 : this.W - R() * 140; }
      if (ok(x, y, r)) this.trees.push({ x, y, rad: r });
    }
    for (const t of this.trees) {
      t.sprite = pineSprite(t.rad);
      t.r = Math.max(70, t.rad + 25);
    }
    const bt = { x: this.cx, y: this.cy, rad: 138, r: 160 };
    bt.sprite = pineSprite(bt.rad, true);
    const n = 90;
    bt.lights = Array.from({ length: n }, (_, i) => {
      const k = (i + 3) / (n + 3), a = i * 2.39996;
      return { x: Math.cos(a) * Math.sqrt(k) * bt.rad * 0.95, y: Math.sin(a) * Math.sqrt(k) * bt.rad * 0.95, i, ph: Math.random() * 6.28, ang: a, k };
    });
    this.bigTree = bt;
  }

  _placeLamps() {
    this.lamps = [];
    this.paths.forEach((p, pi) => {
      const step = pi === 0 ? p.total / 6 : 300;
      for (let s = pi === 0 ? 40 : 120, k = 0; s < p.total - 60; s += step, k++) {
        const pt = p.at(s);
        const side = pi === 0 ? 1 : k % 2 ? 1 : -1;
        const off = pi === 0 ? 40 : 34;
        const x = pt.x - Math.sin(pt.a) * off * side, y = pt.y + Math.cos(pt.a) * off * side;
        if (x < 20 || y < 20 || x > this.W - 20 || y > this.H - 20) continue;
        if (this.houses.some((h) => Math.hypot(h.x - x, h.y - y) < h.rad + 6)) continue;
        if (this.trees.some((t) => Math.hypot(t.x - x, t.y - y) < t.rad)) continue;
        if (this.lamps.some((l) => Math.hypot(l.x - x, l.y - y) < 150)) continue;
        this.lamps.push({ x, y, ph: Math.random() * 6 });
      }
    });
  }

  _buildStrands() {
    // zig-zag strands of lights between neighbouring houses
    this.strands = [];
    const used = new Set();
    for (const a of this.houses) {
      const near = this.houses.filter((b) => b !== a && Math.hypot(a.x - b.x, a.y - b.y) < 430).sort((p, q) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(a.x - q.x, a.y - q.y));
      for (const b of near.slice(0, 2)) {
        const key = [this.houses.indexOf(a), this.houses.indexOf(b)].sort().join('-');
        if (used.has(key)) continue;
        used.add(key);
        // nearest pair of corners
        let best = null;
        for (const c1 of a.corners) for (const c2 of b.corners) {
          const d = Math.hypot(c1[0] - c2[0], c1[1] - c2[1]);
          if (!best || d < best.d) best = { d, c1, c2 };
        }
        this._addStrand(best.c1, best.c2, 18);
      }
    }
    // a canopy of lights from the big tree out to the plaza lamps
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.2;
      this._addStrand([this.cx + Math.cos(a) * 30, this.cy + Math.sin(a) * 22], [this.cx + Math.cos(a) * 300, this.cy + Math.sin(a) * 222], 28);
    }
  }

  _addStrand([x1, y1], [x2, y2], sag) {
    const len = Math.hypot(x2 - x1, y2 - y1);
    const nx = -(y2 - y1) / len, ny = (x2 - x1) / len;
    const mx = (x1 + x2) / 2 + nx * sag, my = (y1 + y2) / 2 + ny * sag;
    const n = Math.max(4, Math.floor(len / 24));
    const bulbs = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      bulbs.push({ x: (1 - t) ** 2 * x1 + 2 * (1 - t) * t * mx + t * t * x2, y: (1 - t) ** 2 * y1 + 2 * (1 - t) * t * my + t * t * y2, ph: Math.random() * 6.28, c: i % 5 });
    }
    this.strands.push({ x1, y1, mx, my, x2, y2, bulbs });
  }

  // ------------------------------------------------------------------------------ background

  _makeBackground() {
    const { W, H } = this;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');
    // moonlit snow (quarter-res procedural texture)
    const s = 4, w = Math.ceil(W / s), h = Math.ceil(H / s);
    const t = document.createElement('canvas');
    t.width = w;
    t.height = h;
    const tg = t.getContext('2d');
    const img = tg.createImageData(w, h);
    const noise = makeNoise(5), fine = makeNoise(9);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4;
        const n = noise(x / 70, y / 70, 4) * 0.7 + fine(x / 6, y / 6, 2) * 0.3;
        const dx = (x / w - 0.5) * 1.6, dy = y / h - 0.5;
        const vig = 1 - clamp(dx * dx + dy * dy, 0, 1) * 0.55;
        img.data[o] = (42 + n * 62) * vig;
        img.data[o + 1] = (56 + n * 70) * vig;
        img.data[o + 2] = (104 + n * 84) * vig;
        img.data[o + 3] = 255;
      }
    }
    tg.putImageData(img, 0, 0);
    g.imageSmoothingEnabled = true;
    g.drawImage(t, 0, 0, W, H);

    // snowdrift ripples
    g.strokeStyle = 'rgba(220,232,255,0.07)';
    g.lineWidth = 3;
    for (let k = 0; k < 60; k++) {
      const x = Math.random() * W, y = Math.random() * H, r = rand(60, 160);
      g.beginPath();
      g.arc(x, y, r, rand(0, 6), rand(0, 6) + 1.2);
      g.stroke();
    }

    // plaza
    g.save();
    g.fillStyle = 'rgba(60,72,110,0.45)';
    g.beginPath();
    g.ellipse(this.cx, this.cy, 285, 210, 0, 0, 6.28);
    g.fill();
    g.fillStyle = 'rgba(160,180,220,0.35)';
    g.beginPath();
    g.ellipse(this.cx, this.cy, 215, 145, 0, 0, 6.28);
    g.fill();
    g.restore();

    // paths: banks, trodden snow, footprint texture
    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (const p of this.paths) { g.strokeStyle = 'rgba(225,235,255,0.22)'; g.lineWidth = 66; p.stroke(g); }
    for (const p of this.paths) { g.strokeStyle = 'rgba(48,60,98,0.75)'; g.lineWidth = 50; p.stroke(g); }
    for (const p of this.paths) { g.strokeStyle = 'rgba(110,125,165,0.55)'; g.lineWidth = 34; p.stroke(g); }
    g.fillStyle = 'rgba(40,52,88,0.4)';
    for (const p of this.paths) {
      for (let d = 0; d < p.total; d += 7) {
        const pt = p.at(d), o = rand(-18, 18);
        g.beginPath();
        g.ellipse(pt.x - Math.sin(pt.a) * o, pt.y + Math.cos(pt.a) * o, 3, 2, pt.a, 0, 6.28);
        g.fill();
      }
    }

    // lamp posts
    for (const l of this.lamps) {
      g.fillStyle = 'rgba(5,10,30,0.5)';
      g.beginPath();
      g.arc(l.x + 5, l.y + 6, 9, 0, 6.28);
      g.fill();
      g.fillStyle = '#1d2433';
      g.beginPath();
      g.arc(l.x, l.y, 8, 0, 6.28);
      g.fill();
    }

    for (const h of this.houses) drawHouse(g, h);
    return c;
  }

  // ------------------------------------------------------------------------------- update

  update(dt, field) {
    this.time += dt;
    const { W, H } = this;
    const touches = field.touches.map((t) => ({ x: t.x * W, y: t.y * H }));
    const hovers = field.hovers.map((t) => ({ x: t.x * W, y: t.y * H }));

    // presses
    this.presser.update(dt, [this.bigTree], touches, () => this._pressBigTree());
    this.presser.update(dt, this.houses, touches, (h) => this._pressHouse(h));
    this.presser.update(dt, this.trees, touches, (t) => this._pressTree(t));

    // houses: lights flicker, sometimes go dark so there's something to switch back on
    this._dimTimer -= dt;
    if (this._dimTimer <= 0) {
      this._dimTimer = rand(14, 24);
      const lit = this.houses.filter((h) => h.base > 0.3 && h.flare <= 0);
      if (lit.length > 8) lit[(Math.random() * lit.length) | 0].base = 0.08;
      const plain = this.houses.filter((h) => h.eave);
      if (plain.length > 7) plain[(Math.random() * plain.length) | 0].eave = false;
    }
    for (const h of this.houses) {
      h.flare = Math.max(0, h.flare - dt * 0.5);
      h.smokeT -= dt;
      if (h.smokeT <= 0 && h.base > 0.3) {
        h.smokeT = rand(0.35, 0.6);
        this.smoke.push({ x: h.chimney[0], y: h.chimney[1], vx: rand(10, 22), vy: rand(-8, 2), age: 0, life: rand(3.5, 5), spin: rand(0, 6) });
      }
    }
    for (let i = this.smoke.length - 1; i >= 0; i--) {
      const p = this.smoke[i];
      p.age += dt;
      if (p.age > p.life) { this.smoke.splice(i, 1); continue; }
      p.x += (p.vx + Math.sin(this.time * 0.7 + p.spin) * 6) * dt;
      p.y += p.vy * dt;
    }
    for (const t of this.trees) t.shake = Math.max(0, t.shake - dt * 1.4);
    this.bigTree.shake = Math.max(0, this.bigTree.shake - dt * 1.4);
    this.treeFlash = Math.max(0, this.treeFlash - dt * 1.2);

    for (const v of this.villagers) v.update(dt, touches, hovers, this.villagers);

    // fade footprints
    this._fade = (this._fade || 0) + dt;
    if (this._fade > 0.15) {
      this._fade = 0;
      const g = this.trails.g;
      g.globalCompositeOperation = 'destination-out';
      g.fillStyle = 'rgba(0,0,0,0.035)';
      g.fillRect(0, 0, W, H);
      g.globalCompositeOperation = 'source-over';
    }

    // the occasional firework over the village
    this._ambientFw -= dt;
    if (this._ambientFw <= 0) {
      this._ambientFw = rand(30, 55);
      const x = rand(300, W - 300), y = rand(200, H - 200);
      this.fw.launch(x, y, 0);
      this.fw.launch(x + rand(-200, 200), y + rand(-120, 120), 0.5);
    }

    // cups: track a twinkling ring of lights around each
    const cups = this.app.cups ? this.app.cups.cups : [];
    const seen = new Set();
    for (const cup of cups) {
      seen.add(cup.id);
      let r = this.cupRings.get(cup.id);
      if (!r) this.cupRings.set(cup.id, (r = { grow: 0, rot: Math.random() * 6 }));
      r.x = cup.x * W;
      r.y = cup.y * H;
      r.grow = Math.min(1, r.grow + dt * 1.5);
      r.rot += dt * 0.4;
    }
    for (const id of this.cupRings.keys()) if (!seen.has(id)) this.cupRings.delete(id);

    this.fall.update(dt, this.time, touches.concat(hovers).map((h) => ({ ...h, r: 150 })));
    this.fx.update(dt);
    this.fw.update(dt);
  }

  _pressHouse(h) {
    h.base = 1;
    h.flare = 1;
    h.eave = true;
    const [dx, dy] = h.door;
    this.fx.burst(h.x, h.y, { count: 36, color: '255,215,140', speed: 300, size: 20, life: 1.1 });
    this.fx.burst(h.x, h.y, { count: 14, color: h.eaveCols[0], speed: 200, size: 16, life: 0.9 });
    this.fx.ring(dx, dy, { color: WARM, radius: 120, width: 6, life: 0.7 });
    for (let k = 0; k < 6; k++) this.smoke.push({ x: h.chimney[0], y: h.chimney[1], vx: rand(-30, 40), vy: rand(-30, 30), age: 0, life: rand(2.5, 4), spin: rand(0, 6) });
  }

  _pressTree(t) {
    t.shake = 1;
    this.fx.burst(t.x, t.y, { count: 34, color: '235,245,255', speed: t.rad * 6, size: 22, life: 1.2 });
    this.fx.burst(t.x, t.y, { count: 12, color: '200,225,255', speed: t.rad * 3, size: 30, life: 0.9 });
  }

  _pressBigTree() {
    this.scheme = (this.scheme + 1) % SCHEMES.length;
    this.treeFlash = 1;
    this.bigTree.shake = 0.6;
    const { cx, cy } = this;
    for (const c of SCHEMES[this.scheme].cols) this.fx.burst(cx, cy, { count: 22, color: c, speed: 420, size: 22, life: 1.3 });
    this.fx.ring(cx, cy, { color: '255,230,150', radius: 330, width: 12, life: 1 });
    this.fx.ring(cx, cy, { color: SCHEMES[this.scheme].cols[0], radius: 220, width: 8, life: 0.8 });
  }

  onEvent(name, e) {
    const { W, H } = this;
    const x = (e.x ?? rand(0.25, 0.75)) * W, y = (e.y ?? rand(0.25, 0.75)) * H;
    if (name === 'cupAdded') {
      this.fx.ring(x, y, { color: WARM, radius: 140, width: 8 });
      this.fx.burst(x, y, { count: 40, color: '235,245,255', speed: 260, size: 20 });
    } else if (name === 'cupRemoved') {
      this.fw.launch(x, y, 0);
      this.fw.launch(x + rand(-160, 160), y + rand(-110, 110), 0.35);
      this.fw.launch(x + rand(-220, 220), y + rand(-140, 140), 0.75);
    } else if (name === 'bounce') {
      for (let i = 0; i < 6; i++) this.fw.launch(i === 0 ? x : rand(200, W - 200), i === 0 ? y : rand(150, H - 150), i * 0.28);
    }
  }

  // ------------------------------------------------------------------------------- render

  render(ctx) {
    const { time } = this;
    ctx.drawImage(this.bg, 0, 0);
    ctx.drawImage(this.trails.c, 0, 0);

    // warm light pools on the snow (additive)
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const warm = glowSprite(WARM, 128);
    const pool = (x, y, size, a) => {
      if (a <= 0.01) return;
      ctx.globalAlpha = Math.min(1, a);
      ctx.drawImage(warm, x - size / 2, y - size / 2, size, size);
    };
    for (const l of this.lamps) {
      const f = 0.9 + Math.sin(time * 2.3 + l.ph) * 0.05;
      pool(l.x, l.y, 300, 0.36 * f);
      pool(l.x, l.y, 40, 1);
    }
    for (const h of this.houses) {
      const lit = h.base * (0.85 + 0.15 * Math.sin(time * 1.3 + h.x)) + h.flare;
      for (const [wx, wy] of h.windows) { pool(wx, wy, 120 + h.flare * 90, 0.55 * lit); pool(wx, wy, 34, 0.9 * lit); }
      pool(h.door[0], h.door[1], 190 + h.flare * 120, 0.6 * lit);
      pool(h.door[0], h.door[1], 30, Math.max(0.6, lit));
      if (h.flare > 0) pool(h.x, h.y, h.rad * 4, h.flare * 0.5);
    }
    // the big tree's glow on the snow
    const sc = SCHEMES[this.scheme];
    ctx.globalAlpha = 0.3 + this.treeFlash * 0.6;
    const tg = glowSprite(sc.cols[0], 128);
    ctx.drawImage(tg, this.cx - 300, this.cy - 300, 600, 600);
    ctx.restore();

    // villagers (with lanterns)
    const sorted = [...this.villagers].sort((a, b) => a.y - b.y);
    for (const v of sorted) v.render(ctx);

    // pines
    for (const t of this.trees) drawSprite(ctx, t, time);

    // presents around the big tree, then the tree, its lights and the star
    this._renderPresents(ctx);
    drawSprite(ctx, this.bigTree, time);
    this._renderTreeLights(ctx);

    // string lights
    this._renderStrands(ctx);

    // chimney smoke
    ctx.save();
    for (const p of this.smoke) {
      const k = p.age / p.life;
      const s = 22 + k * 110;
      ctx.globalAlpha = Math.min(1, k * 6) * (1 - k) * 0.6;
      ctx.drawImage(this.smokeSprite, p.x - s / 2, p.y - s / 2, s, s);
    }
    ctx.restore();

    this._renderCupRings(ctx);
    this.fall.render(ctx, 0.85);
    this.fx.render(ctx);
    this.fw.render(ctx);
  }

  _lightColor(i, ph) {
    const sc = SCHEMES[this.scheme], t = this.time, n = sc.cols.length;
    switch (sc.mode) {
      case 'chase': return [sc.cols[(i + Math.floor(t * 4)) % n], 0.75 + 0.25 * Math.sin(t * 8 + i)];
      case 'pulse': return [sc.cols[i % n], 0.55 + 0.45 * Math.sin(t * 2.2 + ph * 0.3)];
      case 'wave': return [sc.cols[Math.floor(i / 4 + t * 3) % n], 0.8 + 0.2 * Math.sin(t * 5 + ph)];
      default: return [sc.cols[i % n], 0.5 + 0.5 * Math.max(0, Math.sin(t * 3 + ph * 5))];
    }
  }

  _renderTreeLights(ctx) {
    const bt = this.bigTree, t = this.time;
    const ox = bt.x + Math.sin(t * 40) * bt.shake * 5, oy = bt.y;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const L of bt.lights) {
      const [c, a] = this._lightColor(L.i, L.ph);
      const s = 34 + this.treeFlash * 22;
      ctx.globalAlpha = clamp(a * 0.55 + this.treeFlash * 0.4, 0, 1);
      ctx.drawImage(glowSprite(c), ox + L.x - s / 2, oy + L.y - s / 2, s, s);
    }
    ctx.globalCompositeOperation = 'source-over';
    for (const L of bt.lights) {
      const [c, a] = this._lightColor(L.i, L.ph);
      ctx.globalAlpha = clamp(0.35 + a * 0.65 + this.treeFlash, 0, 1);
      ctx.fillStyle = `rgb(${c})`;
      ctx.beginPath();
      ctx.arc(ox + L.x, oy + L.y, 4.5, 0, 6.28);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'lighter';
    // star on top (centre, since we look straight down)
    const pulse = 1 + Math.sin(t * 3) * 0.08 + this.treeFlash * 0.4;
    ctx.globalAlpha = 0.7;
    const g = glowSprite('255,225,140', 128);
    ctx.drawImage(g, ox - 110 * pulse, oy - 110 * pulse, 220 * pulse, 220 * pulse);
    // rays
    ctx.globalAlpha = 0.35;
    ctx.strokeStyle = 'rgba(255,235,170,1)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = t * 0.3 + (i / 8) * Math.PI * 2, len = (i % 2 ? 70 : 120) * pulse;
      ctx.moveTo(ox + Math.cos(a) * 26, oy + Math.sin(a) * 26);
      ctx.lineTo(ox + Math.cos(a) * len, oy + Math.sin(a) * len);
    }
    ctx.stroke();
    ctx.restore();
    ctx.save();
    ctx.translate(ox, oy);
    ctx.rotate(t * 0.3);
    ctx.fillStyle = '#ffd54f';
    ctx.strokeStyle = '#fff3c4';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 - Math.PI / 2, r = (i % 2 ? 11 : 27) * pulse;
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  _renderPresents(ctx) {
    const cols = ['#e53935', '#1e88e5', '#43a047', '#fdd835', '#8e24aa', '#f57c00', '#00acc1'];
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + 0.35, rr = 150 + (i % 2) * 12;
      const x = this.cx + Math.cos(a) * rr * 1.15, y = this.cy + Math.sin(a) * rr * 0.95;
      const s = 46 + (i % 3) * 8;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(a * 1.7 + i);
      ctx.fillStyle = 'rgba(5,10,30,0.4)';
      ctx.fillRect(-s / 2 + 4, -s / 2 + 5, s, s);
      const img = this.presents[i % 4];
      if (img.ready) ctx.drawImage(img, -s / 2, -s / 2, s, s);
      else {
        ctx.fillStyle = cols[i % cols.length];
        ctx.fillRect(-s / 2, -s / 2, s, s);
        ctx.fillStyle = '#fff6d0';
        ctx.fillRect(-4, -s / 2, 8, s);
        ctx.fillRect(-s / 2, -4, s, 8);
        ctx.beginPath();
        ctx.arc(-6, 0, 6, 0, 6.28);
        ctx.arc(6, 0, 6, 0, 6.28);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  _renderStrands(ctx) {
    const t = this.time;
    const cols = SCHEMES[0].cols;
    ctx.save();
    ctx.strokeStyle = 'rgba(15,20,30,0.75)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (const s of this.strands) {
      ctx.moveTo(s.x1, s.y1);
      ctx.quadraticCurveTo(s.mx, s.my, s.x2, s.y2);
    }
    ctx.stroke();
    ctx.globalCompositeOperation = 'lighter';
    for (const s of this.strands) {
      for (const b of s.bulbs) {
        const a = 0.45 + 0.55 * Math.max(0, Math.sin(t * 2.5 + b.ph * 3));
        ctx.globalAlpha = a;
        ctx.drawImage(glowSprite(cols[b.c]), b.x - 12, b.y - 12, 24, 24);
      }
    }
    // eave lights on houses that have them on
    for (const h of this.houses) {
      if (!h.eave) continue;
      const cs = h.eaveCols;
      h.bulbs.forEach(([x, y], i) => {
        ctx.globalAlpha = 0.55 + 0.45 * Math.sin(t * 3 + i * 1.3) + h.flare * 0.5;
        const s = 20 + h.flare * 12;
        ctx.drawImage(glowSprite(cs[i % cs.length]), x - s / 2, y - s / 2, s, s);
      });
    }
    ctx.restore();
  }

  _renderCupRings(ctx) {
    const t = this.time;
    ctx.save();
    for (const r of this.cupRings.values()) {
      const R = 95 * r.grow;
      // snow drift around the cup
      ctx.globalCompositeOperation = 'source-over';
      const drift = glowSprite('230,240,255', 64);
      ctx.globalAlpha = 0.45 * r.grow;
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2, d = R * (0.7 + 0.12 * Math.sin(i * 2.7)), ds = 70 + 20 * Math.sin(i * 1.9);
        ctx.drawImage(drift, r.x + Math.cos(a) * d - ds / 2, r.y + Math.sin(a) * d - ds / 2, ds, ds);
      }
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.35 * r.grow;
      ctx.drawImage(glowSprite(WARM, 128), r.x - R * 2, r.y - R * 2, R * 4, R * 4);
      const n = 16;
      for (let i = 0; i < n; i++) {
        const a = r.rot + (i / n) * Math.PI * 2;
        ctx.globalAlpha = r.grow * (0.6 + 0.4 * Math.sin(t * 4 + i * 1.7));
        const c = SCHEMES[0].cols[i % 5];
        ctx.drawImage(glowSprite(c), r.x + Math.cos(a) * R - 13, r.y + Math.sin(a) * R - 13, 26, 26);
      }
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }
}

// ----------------------------------------------------------------------------- drawing helpers

function pineSprite(r, garland = false) {
  const size = Math.ceil(r * 2.8);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  if (garland) drawBigPine(g, size / 2, size / 2, r);
  else drawPine(g, size / 2, size / 2, r);
  if (garland) {
    // a gold tinsel spiral
    g.save();
    g.translate(size / 2, size / 2);
    g.strokeStyle = 'rgba(255,215,120,0.75)';
    g.lineWidth = 3;
    g.beginPath();
    for (let a = 0; a < Math.PI * 7; a += 0.1) {
      const rr = (a / (Math.PI * 7)) * r * 0.95;
      g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    g.stroke();
    g.restore();
  }
  return c;
}

// The town tree: denser, many-layered branches with light snow and glossy baubles.
function drawBigPine(g, x, y, r) {
  g.save();
  g.translate(x, y);
  g.fillStyle = 'rgba(5,10,30,0.45)';
  g.beginPath();
  g.arc(r * 0.12, r * 0.16, r * 1.02, 0, 6.28);
  g.fill();
  const layers = [[1, '#174426'], [0.84, '#1d5530'], [0.68, '#246b3c'], [0.52, '#2c7d45'], [0.36, '#35904f'], [0.2, '#41a35b']];
  for (const [k, col] of layers) {
    const pts = 16, rot = k * 2.1;
    g.fillStyle = col;
    g.beginPath();
    for (let i = 0; i < pts * 2; i++) {
      const a = rot + (i / (pts * 2)) * 6.28;
      const rr = (i % 2 ? 0.8 : 1) * r * k;
      g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    g.closePath();
    g.fill();
    g.fillStyle = 'rgba(240,248,255,0.75)';
    for (let i = 0; i < pts; i++) {
      const a = rot + (i / pts) * 6.28;
      g.beginPath();
      g.arc(Math.cos(a) * r * k * 0.93, Math.sin(a) * r * k * 0.93, 3.2, 0, 6.28);
      g.fill();
    }
  }
  const bauble = ['#d32f2f', '#ffca28', '#1e88e5', '#c0c0d8', '#8e24aa'];
  for (let i = 0; i < 26; i++) {
    const a = i * 2.39996 + 1, d = Math.sqrt((i + 2) / 28) * r * 0.88;
    const bx = Math.cos(a) * d, by = Math.sin(a) * d;
    g.fillStyle = bauble[i % bauble.length];
    g.beginPath();
    g.arc(bx, by, 6.5, 0, 6.28);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.8)';
    g.beginPath();
    g.arc(bx - 2, by - 2, 2, 0, 6.28);
    g.fill();
  }
  g.restore();
}

function drawSprite(ctx, t, time) {
  const s = t.sprite.width;
  const ox = t.shake > 0 ? Math.sin(time * 45 + t.x) * t.shake * 6 : 0;
  const oy = t.shake > 0 ? Math.cos(time * 38 + t.y) * t.shake * 4 : 0;
  ctx.drawImage(t.sprite, t.x - s / 2 + ox, t.y - s / 2 + oy);
}

function drawHouse(g, h) {
  const rng = seeded(Math.floor(h.x * 7 + h.y));
  g.save();
  g.translate(h.x, h.y);
  g.rotate(h.a);
  const { w, h: hh, side } = h;
  // shadow (moon at the top-left)
  g.save();
  g.rotate(-h.a);
  g.translate(10, 12);
  g.rotate(h.a);
  g.fillStyle = 'rgba(5,10,30,0.5)';
  g.fillRect(-w / 2, -hh / 2, w, hh);
  if (h.wing) g.fillRect(w * 0.3 - 26, 0, 52 + 8, side * (hh * 0.95));
  g.restore();
  // porch and door step
  g.fillStyle = '#4e3426';
  g.fillRect(h.doorX - 16, side > 0 ? hh / 2 - 2 : -hh / 2 - 12, 32, 14);
  // cross-gable wing toward the road
  if (h.wing) {
    g.save();
    g.translate(w * 0.3 + 2, side * hh * 0.5);
    g.rotate(Math.PI / 2);
    roofRect(g, hh * 0.95, 56, h.roof, rng);
    g.restore();
  }
  roofRect(g, w, hh, h.roof, rng);
  // chimney
  g.save();
  g.translate(-w * 0.26, -side * hh * 0.2);
  g.rotate(-h.a);
  g.fillStyle = 'rgba(5,10,30,0.4)';
  g.fillRect(-8, -8, 24, 24);
  g.fillStyle = '#8a4434';
  g.fillRect(-11, -11, 22, 22);
  g.fillStyle = '#eef3ff';
  g.fillRect(-11, -11, 22, 5);
  g.fillStyle = '#16120f';
  g.fillRect(-6, -5, 12, 11);
  g.restore();
  g.restore();
}

// ----------------------------------------------------------------------------------- villagers

class Villager {
  constructor(scene, i) {
    this.s = scene;
    this.pi = i % scene.paths.length;
    this.path = scene.paths[this.pi];
    this.sAt = Math.random() * this.path.total;
    this.dir = Math.random() < 0.5 ? 1 : -1;
    const p = this.path.at(this.sAt);
    this.x = p.x;
    this.y = p.y;
    this.heading = p.a;
    this.lane = rand(-11, 11);
    this.speed = rand(38, 58);
    this.coat = COATS[i % COATS.length];
    this.hat = COATS[(i * 3 + 4) % COATS.length];
    this.tophat = i % 7 === 3;
    this.lantern = i % 5 === 0 || i % 5 === 3;
    this.kid = i % 6 === 5;
    this.phase = Math.random() * 6.28;
    this.state = 'walk';
    this.timer = 0;
    this.gatherR = rand(85, 135);
    this.stepAcc = 0;
    this.foot = 1;
  }

  _goto(tx, ty, speed, dt) {
    const dx = tx - this.x, dy = ty - this.y, d = Math.hypot(dx, dy);
    if (d < 1) return d;
    const step = Math.min(d, speed * dt);
    this.x += (dx / d) * step;
    this.y += (dy / d) * step;
    this._turn(Math.atan2(dy, dx), dt * 6);
    this._walked(step);
    return d;
  }

  _turn(target, rate) {
    let d = target - this.heading;
    while (d > Math.PI) d -= 6.283;
    while (d < -Math.PI) d += 6.283;
    this.heading += clamp(d, -rate, rate);
  }

  _walked(step) {
    this.phase += step * 0.16;
    this.stepAcc += step;
    if (this.stepAcc > 13) {
      this.stepAcc = 0;
      this.foot = -this.foot;
      const g = this.s.trails.g;
      const o = this.foot * 4;
      g.fillStyle = 'rgba(30,40,75,0.45)';
      g.beginPath();
      g.ellipse(this.x - Math.sin(this.heading) * o, this.y + Math.cos(this.heading) * o, 3.2, 2, this.heading, 0, 6.28);
      g.fill();
    }
  }

  _switch(links) {
    const L = links[(Math.random() * links.length) | 0];
    this.pi = L.path;
    this.path = this.s.paths[L.path];
    this.sAt = L.s;
    if (this.path.loop) this.dir = Math.random() < 0.5 ? 1 : -1;
    else this.dir = L.s < this.path.total / 2 ? 1 : -1;
  }

  update(dt, touches, hovers, all) {
    const s = this.s;
    this.timer -= dt;

    // scatter from touches
    let flee = null;
    for (const t of touches) {
      const d = Math.hypot(this.x - t.x, this.y - t.y);
      if (d < 230 && (!flee || d < flee.d)) flee = { d, t };
    }
    if (flee) {
      if (this.state !== 'scatter' && flee.d < 70) s.fx.burst(this.x, this.y, { count: 8, color: '255,255,255', speed: 120, size: 12, life: 0.5 });
      this.state = 'scatter';
      this.timer = 0.9;
      this.fleeA = Math.atan2(this.y - flee.t.y, this.x - flee.t.x) + rand(-0.3, 0.3);
    }
    if (this.state === 'scatter') {
      const sp = 190;
      const nx = clamp(this.x + Math.cos(this.fleeA) * sp * dt, 15, s.W - 15), ny = clamp(this.y + Math.sin(this.fleeA) * sp * dt, 15, s.H - 15);
      this._goto(nx, ny, sp, dt);
      this.heading = this.fleeA;
      if (this.timer <= 0) this.state = 'walk';
      return;
    }

    // gather around a hovering hand
    let hv = null;
    for (const h of hovers) {
      const d = Math.hypot(this.x - h.x, this.y - h.y);
      if (d < 330 && (!hv || d < hv.d)) hv = { d, h };
    }
    if (hv) {
      const a = Math.atan2(this.y - hv.h.y, this.x - hv.h.x);
      let tx = hv.h.x + Math.cos(a) * this.gatherR, ty = hv.h.y + Math.sin(a) * this.gatherR;
      for (const o of all) {
        if (o === this) continue;
        const dx = this.x - o.x, dy = this.y - o.y, d = Math.hypot(dx, dy);
        if (d < 36 && d > 0) { tx += (dx / d) * 30; ty += (dy / d) * 30; }
      }
      const d = this._goto(tx, ty, this.speed * 1.6, dt);
      if (d < 6) this._turn(Math.atan2(hv.h.y - this.y, hv.h.x - this.x), dt * 5);
      this.state = 'gather';
      return;
    }
    this.state = 'walk';

    // walk along the path (first walk back to it if we wandered off)
    const p = this.path.at(this.sAt);
    const px = p.x - Math.sin(p.a) * this.lane, py = p.y + Math.cos(p.a) * this.lane;
    if (Math.hypot(px - this.x, py - this.y) > 6) { this._goto(px, py, this.speed * 1.3, dt); return; }
    const s0 = this.sAt;
    this.sAt += this.dir * this.speed * dt;
    const s1 = this.sAt;
    const path = this.path;
    const junctions = s.junctions[this.pi];
    if (!path.loop && (s1 <= 0 || s1 >= path.total)) {
      const end = s1 <= 0 ? 0 : path.total;
      const j = junctions.find((jj) => Math.abs(jj.s - end) < 20);
      if (j) this._switch(j.links);
      else { this.sAt = clamp(s1, 0, path.total); this.dir = -this.dir; }
    } else {
      for (const j of junctions) {
        const lo = Math.min(s0, s1), hi = Math.max(s0, s1);
        const js = j.s;
        const crossed = (js > lo && js <= hi) || (path.loop && (js + path.total > lo && js + path.total <= hi || js - path.total > lo && js - path.total <= hi));
        if (crossed && Math.random() < 0.4) { this._switch(j.links); break; }
      }
    }
    const q = this.path.at(this.sAt);
    const qa = q.a + (this.dir < 0 ? Math.PI : 0);
    this.x = q.x - Math.sin(q.a) * this.lane;
    this.y = q.y + Math.cos(q.a) * this.lane;
    this._turn(qa, dt * 5);
    this._walked(this.speed * dt);
  }

  render(ctx) {
    const moving = this.state !== 'gather';
    ctx.save();
    ctx.translate(this.x, this.y);
    if (this.lantern) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const lx = -Math.sin(this.heading) * 16 + Math.cos(this.heading) * 6, ly = Math.cos(this.heading) * 16 + Math.sin(this.heading) * 6;
      const fl = 0.85 + Math.sin(this.s.time * 9 + this.x) * 0.08;
      ctx.globalAlpha = 0.6 * fl;
      ctx.drawImage(glowSprite('255,185,95', 128), lx - 110, ly - 110, 220, 220);
      ctx.globalAlpha = 1;
      ctx.drawImage(glowSprite('255,230,170'), lx - 14, ly - 14, 28, 28);
      ctx.restore();
    }
    ctx.fillStyle = 'rgba(5,10,30,0.4)';
    ctx.beginPath();
    ctx.ellipse(5, 6, 15, 10, this.heading, 0, 6.28);
    ctx.fill();
    ctx.rotate(this.heading + Math.PI / 2);
    const k = this.kid ? 1.35 : 1.8;
    ctx.scale(k, k);
    const swing = moving ? Math.sin(this.phase) * 0.6 : 0;
    // arms
    ctx.strokeStyle = this.coat;
    ctx.lineWidth = 3.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-7, 0);
    ctx.lineTo(-10, 5 * swing - (moving ? 0 : 3));
    ctx.moveTo(7, 0);
    ctx.lineTo(10, this.lantern ? 2 : -5 * swing - (moving ? 0 : 3));
    ctx.stroke();
    // body
    ctx.fillStyle = this.coat;
    ctx.strokeStyle = 'rgba(0,0,0,0.4)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(0, 0, 9, 6, 0, 0, 6.28);
    ctx.fill();
    ctx.stroke();
    // scarf
    ctx.strokeStyle = this.hat;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-3, 1);
    ctx.quadraticCurveTo(-4 - swing * 2, 7, -2 + swing * 3, 11);
    ctx.stroke();
    // head + hat
    if (this.tophat) {
      ctx.fillStyle = '#111';
      ctx.beginPath();
      ctx.arc(0, -1, 6.5, 0, 6.28);
      ctx.fill();
      ctx.fillStyle = '#2a2a2a';
      ctx.beginPath();
      ctx.arc(0, -1, 4, 0, 6.28);
      ctx.fill();
    } else {
      ctx.fillStyle = this.hat;
      ctx.beginPath();
      ctx.arc(0, -1, 5, 0, 6.28);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(0, -1, 2, 0, 6.28);
      ctx.fill();
    }
    ctx.restore();
  }
}
