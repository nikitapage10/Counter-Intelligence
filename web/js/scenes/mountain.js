// SKI MOUNTAIN
// A snowy massif at sunset seen from above: the peak sits in the middle of the island with
// alpenglow on its ridges, groomed runs wind down both sides through pine forest to a warm,
// glowing ski lodge at each end, and chairlifts carry little skiers and sledders back up.
// Touch high on the slope to set off a mini avalanche (it knocks skiers over). Touch a skier
// and they wipe out, then dust themselves off. Hover and skiers carve away from your hand.
// A bounce or lifting a cup sets off a snow-burst avalanche from that spot.

import { Snowfall, Sparkles, clamp, rand, lerp, smoothstep, makeNoise, glowSprite } from '../fx.js';
import { drawPine } from './pond.js';
import { Path, seeded, roofRect } from './winter-common.js';

const JACKETS = ['#e53935', '#1e88e5', '#43a047', '#fdd835', '#8e24aa', '#fb8c00', '#00acc1', '#f06292', '#212121', '#ffffff'];
const RUN_COLS = { green: '#2ecc71', blue: '#2f80ed', black: '#111111' };
const CAR_COLS = ['#e53935', '#fafafa', '#212121', '#1e88e5', '#9e9e9e', '#43a047', '#fdd835', '#6d4c41', '#c0c6cf', '#0d47a1'];
const MEADOW = { x: 1520, y: 92, rx: 215, ry: 62 };
const CELL = 4;
const HW = 36; // half width of a ski run

export default class MountainScene {
  static id = 'mountain';
  static title = 'Ski Mountain';
  static kind = 'ambient';

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.time = 0;
    this.rng = seeded(4242);
    this._buildHeight();
    this._buildLayout();
    this.bg = this._makeBackground();
    this.trails = this._layer();
    this.fall = new Snowfall(this.W, this.H, 70);
    this.fx = new Sparkles();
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
    this.spindrift = [];
    this.smoke = [];
    this.lastTouches = [];
    this._smokeT = 0;
    this.clearT = 0;
    this.lanes = [{ dir: 1, off: 10, ph: 0 }, { dir: -1, off: -10, ph: 2 }].map((L) => ({
      ...L,
      cars: Array.from({ length: 44 }, (_, i) => ({ q: i * (this.highway.total / 44) + rand(-6, 6), v: 0, col: CAR_COLS[(Math.random() * CAR_COLS.length) | 0] })),
    }));
    this.animals = [];
    ['bull', 'bull', 'elk', 'elk', 'elk', 'bison', 'bison', 'bison', 'bison', 'bison'].forEach((type, i) => this.animals.push(new Animal(this, type, i)));
    for (const L of this.lifts) {
      L.queue = [];
      L.chairs = Array.from({ length: Math.floor((2 * L.len) / 64) }, (_, i) => ({ u: i * 64, rider: null }));
    }
    this.skiers = [];
    for (let i = 0; i < 20; i++) this.skiers.push(new Skier(this, i, i % 5 === 4));
    this.flagPhase = 0;
  }

  // ------------------------------------------------------------------------------ terrain

  _buildHeight() {
    const { W, H } = this;
    const gw = (this.gw = Math.ceil(W / CELL)), gh = (this.gh = Math.ceil(H / CELL));
    const hf = (this.hf = new Float32Array(gw * gh));
    const warp = makeNoise(21), ridge = makeNoise(33), warp2 = makeNoise(45);
    const cones = [
      [960, 491, 1.0, 720, 520],
      [700, 330, 0.66, 420, 300],
      [1220, 652, 0.66, 420, 300],
      [560, 650, 0.42, 340, 250],
      [1360, 332, 0.42, 340, 250],
    ];
    for (let j = 0; j < gh; j++) {
      for (let i = 0; i < gw; i++) {
        let x = i * CELL, y = j * CELL;
        x += (warp(x / 260, y / 260, 3) - 0.5) * 140;
        y += (warp2(x / 260, y / 260, 3) - 0.5) * 140;
        let sum = 0;
        for (const [cx, cy, amp, rx, ry] of cones) {
          const d = Math.sqrt(((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 + 0.0025);
          const v = amp * Math.pow(Math.max(0, 1 - d), 1.5);
          sum += Math.exp(v * 14);
        }
        let h = Math.log(sum) / 14 - Math.log(cones.length) / 14;
        h = Math.max(0, h);
        const r = 1 - Math.abs(ridge(x / 170, y / 170, 4) * 2 - 1);
        const r2 = 1 - Math.abs(ridge(x / 55 + 9, y / 55, 3) * 2 - 1);
        const th = Math.atan2((y - 491) / 520, (x - 960) / 720);
        const spoke = Math.abs(Math.sin(th * 3.5 + (warp(x / 300 + 5, y / 300, 2) - 0.5) * 5));
        const dc = Math.hypot((x - 960) / 720, (y - 491) / 520);
        h *= 1 - (1 - spoke) * 0.18 * smoothstep(0.02, 0.2, dc);
        h += (r - 0.5) * 0.26 * Math.pow(h, 0.7) + (r2 - 0.5) * 0.07 * Math.pow(h, 0.5);
        hf[j * gw + i] = clamp(h, 0, 1.2);
      }
    }
    // normalise so the summit is 1
    let mx = 0;
    for (const v of hf) mx = Math.max(mx, v);
    for (let k = 0; k < hf.length; k++) hf[k] /= mx;
  }

  heightAt(x, y) {
    const i = clamp(Math.round(x / CELL), 0, this.gw - 1), j = clamp(Math.round(y / CELL), 0, this.gh - 1);
    return this.hf[j * this.gw + i];
  }

  _buildLayout() {
    const { W, H } = this;
    const mirror = (pts) => pts.map(([x, y]) => [W - x, H - y]);
    const left = [
      { col: 'green', pts: [[800, 412], [700, 300], [560, 205], [420, 255], [330, 380], [262, 482]] },
      { col: 'blue', pts: [[790, 492], [690, 610], [570, 780], [420, 720], [330, 620], [270, 560]] },
      { col: 'black', pts: [[890, 395], [850, 280], [760, 175], [600, 125], [420, 145], [260, 190], [185, 310], [205, 430]] },
    ];
    this.runs = [];
    for (const r of left) {
      this.runs.push({ col: r.col, side: 0, path: new Path(r.pts) });
      this.runs.push({ col: r.col, side: 1, path: new Path(mirror(r.pts)) });
    }
    const lift = (b, t, side) => {
      const len = Math.hypot(t[0] - b[0], t[1] - b[1]);
      const ux = (t[0] - b[0]) / len, uy = (t[1] - b[1]) / len;
      return { b, t, len, ux, uy, px: -uy, py: ux, side, a: Math.atan2(uy, ux) };
    };
    // I-70 winding along the foot of the range (Denver -> ski country and back, bumper to bumper)
    this.highway = new Path([[-40, 948], [260, 926], [560, 950], [860, 914], [1160, 948], [1460, 928], [1760, 952], [1960, 936]], { step: 8 });
    this.shields = [[470, 880], [1450, 878]];
    this.lifts = [lift([300, 520], [800, 452], 0), lift([W - 300, H - 520], [W - 800, H - 452], 1)];
    this.lodges = [
      { x: 120, y: 491, a: Math.PI / 2, roof: '#7b3a26', side: 0 },
      { x: W - 120, y: H - 491, a: -Math.PI / 2, roof: '#3d4f6b', side: 1 },
    ];
    for (const lo of this.lodges) {
      const c = Math.cos(lo.a), s = Math.sin(lo.a);
      lo.toWorld = (u, v) => [lo.x + u * c - v * s, lo.y + u * s + v * c];
      lo.chimney = lo.toWorld(-50, -22);
      // window light pools around the building and the terrace (terrace faces the slope = local -y)
      lo.pools = [[-80, 84], [-25, 84], [30, 84], [80, 84], [-138, -40], [138, -40], [-138, 30], [138, 30]].map(([u, v]) => lo.toWorld(u, v));
      lo.deck = lo.toWorld(0, -95);
      lo.tables = [[-60, -92], [-10, -102], [42, -90], [85, -104]].map(([u, v]) => lo.toWorld(u, v));
      lo.bulbs = [];
      for (let k = 0; k <= 14; k++) lo.bulbs.push(lo.toWorld(-115 + k * 16.4, -132 + Math.sin(k * 0.45) * 6));
    }
  }

  _inMeadow(x, y, pad = 0) {
    return ((x - MEADOW.x) / (MEADOW.rx + pad)) ** 2 + ((y - MEADOW.y) / (MEADOW.ry + pad)) ** 2 < 1;
  }

  _offsetStroke(g, path, off) {
    g.beginPath();
    path.pts.forEach(([x, y], i) => {
      const a = path.at(path.len[i]).a;
      const px = x - Math.sin(a) * off, py = y + Math.cos(a) * off;
      i ? g.lineTo(px, py) : g.moveTo(px, py);
    });
    g.stroke();
  }

  _drawHighway(g) {
    const hw = this.highway;
    g.save();
    g.lineCap = 'butt';
    g.lineJoin = 'round';
    g.strokeStyle = 'rgba(20,25,60,0.35)';
    g.lineWidth = 62;
    this._offsetStroke(g, hw, 5);
    g.strokeStyle = 'rgba(240,245,255,0.85)';
    g.lineWidth = 58;
    hw.stroke(g);
    g.strokeStyle = '#2c2f37';
    g.lineWidth = 44;
    hw.stroke(g);
    g.strokeStyle = 'rgba(255,255,255,0.75)';
    g.lineWidth = 2;
    this._offsetStroke(g, hw, 19);
    this._offsetStroke(g, hw, -19);
    g.strokeStyle = '#f2c230';
    g.lineWidth = 1.8;
    this._offsetStroke(g, hw, 2);
    this._offsetStroke(g, hw, -2);
    g.restore();
    this.shields.forEach(([x, y], i) => drawShield(g, x, y, 0.62, i ? Math.PI : 0));
  }

  _drawMeadow(g) {
    const R = seeded(99);
    g.save();
    const grd = g.createRadialGradient(MEADOW.x, MEADOW.y, 10, MEADOW.x, MEADOW.y, MEADOW.rx);
    grd.addColorStop(0, 'rgba(200,170,110,0.35)');
    grd.addColorStop(1, 'rgba(200,170,110,0)');
    g.fillStyle = grd;
    g.beginPath();
    g.ellipse(MEADOW.x, MEADOW.y, MEADOW.rx * 1.1, MEADOW.ry * 1.3, 0, 0, 6.28);
    g.fill();
    g.lineCap = 'round';
    for (let k = 0; k < 420; k++) {
      const a = R() * 6.28, d = Math.sqrt(R());
      const x = MEADOW.x + Math.cos(a) * d * MEADOW.rx, y = MEADOW.y + Math.sin(a) * d * MEADOW.ry;
      g.strokeStyle = ['#c9a86a', '#a8884e', '#dcc28a', '#8f7444'][k % 4];
      g.lineWidth = 1.5;
      g.beginPath();
      for (let b = 0; b < 3; b++) {
        const ba = -1.2 + b * 0.6 + (R() - 0.5) * 0.4;
        g.moveTo(x, y);
        g.lineTo(x + Math.cos(ba) * 6, y + Math.sin(ba) * 6);
      }
      g.stroke();
    }
    g.restore();
  }

  _updateTraffic(dt) {
    this.clearT = Math.max(0, this.clearT - dt);
    const total = this.highway.total, len = 22, t = this.time;
    for (const L of this.lanes) {
      const cars = L.cars;
      cars.sort((a, b) => a.q - b.q);
      for (let i = 0; i < cars.length; i++) {
        const c = cars[i], lead = cars[(i + 1) % cars.length];
        let gap = lead.q - c.q - len;
        if (gap < -len) gap += total;
        // stop-and-go waves crawling backwards through the jam
        const wave = Math.max(0, Math.sin(c.q / 95 - t * 0.9 + L.ph));
        const want = this.clearT > 0 ? 260 : 5 + 38 * wave * wave;
        const safe = Math.max(0, (gap - 5) * 2.4);
        const target = Math.min(want, safe);
        c.v = target < c.v ? target : Math.min(target, c.v + dt * (this.clearT > 0 ? 260 : 60));
      }
      for (const c of cars) {
        c.q += c.v * dt;
        if (c.q >= total) c.q -= total;
      }
    }
  }

  _renderTraffic(ctx) {
    const hw = this.highway, total = hw.total;
    const items = [];
    for (const L of this.lanes) {
      for (const c of L.cars) {
        const p = hw.at(L.dir > 0 ? c.q : total - c.q);
        const a = p.a + (L.dir > 0 ? 0 : Math.PI);
        items.push({ x: p.x - Math.sin(p.a) * L.off, y: p.y + Math.cos(p.a) * L.off, a, c, up: L.dir > 0 });
      }
    }
    for (const it of items) {
      ctx.save();
      ctx.translate(it.x, it.y);
      ctx.rotate(it.a);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(-9, -4, 20, 10);
      ctx.fillStyle = it.c.col;
      ctx.beginPath();
      ctx.roundRect(-10, -5, 20, 10, 3);
      ctx.fill();
      ctx.fillStyle = 'rgba(20,30,50,0.8)';
      ctx.fillRect(2, -4, 4, 8);
      ctx.fillRect(-7, -4, 3, 8);
      ctx.restore();
    }
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const white = glowSprite('255,250,225'), red = glowSprite('255,40,30');
    for (const it of items) {
      const ca = Math.cos(it.a), sa = Math.sin(it.a);
      if (it.up) {
        ctx.globalAlpha = 0.25;
        ctx.drawImage(white, it.x + ca * 24 - 16, it.y + sa * 24 - 16, 32, 32);
        ctx.globalAlpha = 1;
        for (const o of [-3.5, 3.5]) ctx.drawImage(white, it.x + ca * 11 - sa * o - 6, it.y + sa * 11 + ca * o - 6, 12, 12);
      } else {
        const brake = it.c.v < 20 ? 1 : 0.55;
        ctx.globalAlpha = brake;
        for (const o of [-3.5, 3.5]) ctx.drawImage(red, it.x - ca * 11 - sa * o - 7, it.y - sa * 11 + ca * o - 7, 14, 14);
      }
    }
    ctx.restore();
  }

  _distToRuns(x, y) {
    let best = Infinity;
    for (const r of this.runs) {
      for (const [px, py] of r.path.pts) {
        const d = (px - x) ** 2 + (py - y) ** 2;
        if (d < best) best = d;
      }
    }
    return Math.sqrt(best);
  }

  _distToLift(x, y) {
    let best = Infinity;
    for (const L of this.lifts) {
      const dx = x - L.b[0], dy = y - L.b[1];
      const t = clamp(dx * L.ux + dy * L.uy, 0, L.len);
      best = Math.min(best, Math.hypot(dx - L.ux * t, dy - L.uy * t));
    }
    return best;
  }

  _makeBackground() {
    const { W, H, gw, gh, hf } = this;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');
    // hillshaded relief at quarter resolution
    const t = document.createElement('canvas');
    t.width = gw;
    t.height = gh;
    const tg = t.getContext('2d');
    const img = tg.createImageData(gw, gh);
    const grain = makeNoise(77);
    const L = [-0.3, -0.62, 0.72];
    const ln = Math.hypot(...L);
    const lx = L[0] / ln, ly = L[1] / ln, lz = L[2] / ln;
    const K = 900;
    for (let j = 0; j < gh; j++) {
      for (let i = 0; i < gw; i++) {
        const k = j * gw + i;
        const h = hf[k];
        const gx = (hf[j * gw + Math.min(gw - 1, i + 1)] - hf[j * gw + Math.max(0, i - 1)]) / (2 * CELL);
        const gy = (hf[Math.min(gh - 1, j + 1) * gw + i] - hf[Math.max(0, j - 1) * gw + i]) / (2 * CELL);
        const nx = -gx * K, ny = -gy * K;
        const nl = Math.hypot(nx, ny, 1);
        const dot = (nx * lx + ny * ly + lz) / nl;
        const lit = clamp((dot - 0.35) / 0.6, 0, 1);
        const steep = Math.hypot(gx, gy) * 700;
        const n = grain(i / 9, j / 9, 3);
        const rock = smoothstep(1.35, 2.1, steep + (n - 0.5) * 1.2) * smoothstep(0.22, 0.45, h);
        // alpenglow: lit faces warm up with altitude, valleys sink into blue dusk
        const glow = smoothstep(0.2, 0.95, h);
        let r = lerp(78, lerp(226, 255, glow), lit);
        let gg = lerp(92, lerp(234, 214, glow), lit);
        let b = lerp(168, lerp(250, 205, glow), lit);
        if (rock > 0) {
          r = lerp(r, lerp(52, 160, lit), rock);
          gg = lerp(gg, lerp(46, 108, lit), rock);
          b = lerp(b, lerp(72, 104, lit), rock);
        }
        const dusk = 0.78 + 0.22 * smoothstep(0, 0.5, h);
        const tex = 0.96 + n * 0.08;
        // faint contour lines
        const f = (h * 18) % 1;
        const cl = f < 0.06 && steep < 0.9 && h > 0.04 ? 0.93 : 1;
        img.data[k * 4] = r * dusk * tex * cl;
        img.data[k * 4 + 1] = gg * dusk * tex * cl;
        img.data[k * 4 + 2] = b * dusk * tex * cl;
        img.data[k * 4 + 3] = 255;
      }
    }
    tg.putImageData(img, 0, 0);
    g.imageSmoothingEnabled = true;
    g.drawImage(t, 0, 0, W, H);

    // ski runs: groomed corduroy bands with coloured edge markers
    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (const r of this.runs) { g.strokeStyle = 'rgba(30,40,90,0.14)'; g.lineWidth = HW * 2 + 10; r.path.stroke(g); }
    for (const r of this.runs) { g.strokeStyle = 'rgba(245,246,255,0.26)'; g.lineWidth = HW * 2; r.path.stroke(g); }
    for (const r of this.runs) {
      g.strokeStyle = 'rgba(150,165,215,0.16)';
      g.lineWidth = 1.5;
      for (let o = -HW + 8; o <= HW - 8; o += 7) {
        g.beginPath();
        for (let s = 0; s <= r.path.total; s += 10) {
          const p = r.path.at(s);
          const x = p.x - Math.sin(p.a) * o, y = p.y + Math.cos(p.a) * o;
          s ? g.lineTo(x, y) : g.moveTo(x, y);
        }
        g.stroke();
      }
      // edge marker poles
      g.fillStyle = RUN_COLS[r.col];
      for (let s = 60; s < r.path.total - 30; s += 70) {
        const p = r.path.at(s);
        for (const side of [-1, 1]) {
          const x = p.x - Math.sin(p.a) * (HW + 4) * side, y = p.y + Math.cos(p.a) * (HW + 4) * side;
          g.beginPath();
          g.arc(x, y, 3.2, 0, 6.28);
          g.fill();
        }
      }
    }

    // pine forests on the lower slopes
    const R = this.rng;
    const trees = [];
    for (let tries = 0; tries < 26000 && trees.length < 230; tries++) {
      const x = R() * W, y = R() * H;
      const h = this.heightAt(x, y);
      const r = lerp(13, 25, R()) * (1 - h * 0.5);
      if (h > 0.42 || R() < h * 1.6) continue;
      if (this._distToRuns(x, y) < HW + r + 4) continue;
      if (this._distToLift(x, y) < 26 + r) continue;
      if (this.lodges.some((lo) => Math.hypot(lo.x - x, lo.y - y) < 190)) continue;
      if (this.highway.nearest(x, y).d < 36 + r) continue;
      if (this._inMeadow(x, y, r + 20)) continue;
      if (this.shields.some(([sx, sy]) => Math.hypot(sx - x, sy - y) < 40 + r)) continue;
      if (trees.some((o) => Math.hypot(o.x - x, o.y - y) < (o.r + r) * 0.8)) continue;
      trees.push({ x, y, r });
    }
    trees.sort((a, b) => a.y - b.y);
    for (const tr of trees) drawPine(g, tr.x, tr.y, tr.r);

    // lift towers, stations and lodges
    for (const Lf of this.lifts) {
      for (let s = 40; s < Lf.len - 20; s += 105) {
        const x = Lf.b[0] + Lf.ux * s, y = Lf.b[1] + Lf.uy * s;
        g.fillStyle = 'rgba(20,25,60,0.35)';
        g.fillRect(x - 3, y + 3, 22, 8);
        g.save();
        g.translate(x, y);
        g.rotate(Lf.a);
        g.fillStyle = '#3b3f4a';
        g.fillRect(-3, -17, 6, 34);
        g.restore();
      }
      for (const [sx, sy, big] of [[...Lf.b, 1], [...Lf.t, 0]]) {
        g.save();
        g.translate(sx, sy);
        g.rotate(Lf.a);
        g.fillStyle = 'rgba(20,25,60,0.4)';
        g.fillRect(-22 + 6, -26 + 7, 44, 52);
        g.fillStyle = big ? '#6d4c41' : '#5d4037';
        g.fillRect(-22, -26, 44, 52);
        g.fillStyle = '#e9effa';
        g.fillRect(-18, -22, 36, 44);
        g.fillStyle = '#c62828';
        g.fillRect(-18, -3, 36, 6);
        g.restore();
      }
    }
    for (const lo of this.lodges) drawLodge(g, lo, R);

    this._drawHighway(g);
    this._drawMeadow(g);

    // summit cairn
    g.fillStyle = 'rgba(20,20,50,0.4)';
    g.beginPath();
    g.arc(966, 497, 13, 0, 6.28);
    g.fill();
    g.fillStyle = '#6b6470';
    g.beginPath();
    g.arc(960, 491, 11, 0, 6.28);
    g.fill();
    return c;
  }

  // ------------------------------------------------------------------------------- update

  update(dt, field) {
    this.time += dt;
    const { W, H } = this;
    const touches = field.touches.map((t) => ({ x: t.x * W, y: t.y * H }));
    const avoid = field.hovers.map((t) => ({ x: t.x * W, y: t.y * H, r: 240 }))
      .concat(field.objects.map((o) => ({ x: o.x * W, y: o.y * H, r: 130 })));

    // new touches (blobs that weren't there last frame)
    for (const t of touches) {
      if (this.lastTouches.some((o) => Math.hypot(o.x - t.x, o.y - t.y) < 90)) continue;
      this._press(t.x, t.y);
    }
    this.lastTouches = touches;
    // a hand held on a skier keeps knocking them down
    for (const t of touches) for (const s of this.skiers) if (s.canFall() && Math.hypot(s.x - t.x, s.y - t.y) < 60) s.wipeout(0, 0);

    for (const L of this.lifts) this._updateLift(L, dt);
    for (const s of this.skiers) s.update(dt, avoid);
    this._updateTraffic(dt);
    const hands = touches.concat(field.hovers.map((t) => ({ x: t.x * W, y: t.y * H })));
    for (const a of this.animals) a.update(dt, hands);
    this._updateAvalanches(dt);

    // powder particles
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

    // spindrift blowing off the summit ridges, and lodge chimney smoke
    if (Math.random() < dt * 9) {
      const a = Math.random() * 6.28, d = rand(0, 90);
      this.spindrift.push({ x: 960 + Math.cos(a) * d * 1.4, y: 491 + Math.sin(a) * d, vx: rand(40, 80), vy: rand(-12, 12), age: 0, life: rand(2.5, 4) });
    }
    this._smokeT -= dt;
    if (this._smokeT <= 0) {
      this._smokeT = 0.4;
      for (const lo of this.lodges) this.smoke.push({ x: lo.chimney[0], y: lo.chimney[1], vx: rand(12, 24) * (lo.side ? -1 : 1), vy: rand(-6, 6), age: 0, life: rand(3.5, 5) });
    }
    for (const list of [this.spindrift, this.smoke]) {
      for (let i = list.length - 1; i >= 0; i--) {
        const p = list[i];
        p.age += dt;
        if (p.age > p.life) { list.splice(i, 1); continue; }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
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
    this.fall.update(dt, this.time, touches.map((h) => ({ ...h, r: 140 })));
    this.fx.update(dt);
  }

  _press(x, y) {
    const hit = this.skiers.filter((s) => s.canFall() && Math.hypot(s.x - x, s.y - y) < 85);
    if (hit.length) {
      for (const s of hit) s.wipeout(0, 0);
      return;
    }
    if (this.highway.nearest(x, y).d < 55) {
      // the jam magically clears... for a few seconds
      this.clearT = 4.5;
      this.fx.burst(x, y, { count: 30, color: '255,240,190', speed: 320, size: 18, life: 0.9 });
      this.fx.ring(x, y, { color: '255,230,160', radius: 160, width: 6, life: 0.7 });
      return;
    }
    if (this.heightAt(x, y) > 0.4) this.avalanche(x, y, false);
    else {
      this.fx.burst(x, y, { count: 24, color: '235,242,255', speed: 220, size: 20, life: 0.9 });
      this._puff(x, y, 10, 120);
    }
  }

  onEvent(name, e) {
    const x = (e.x ?? rand(0.35, 0.65)) * this.W, y = (e.y ?? rand(0.3, 0.7)) * this.H;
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

  avalanche(x, y, big) {
    let a = Math.atan2(y - 491, x - 960);
    if (Math.hypot(x - 960, y - 491) < 30) a = Math.random() * 6.28;
    this.avalanches.push({ x0: x, y0: y, a, dx: Math.cos(a), dy: Math.sin(a), d: 0, v: big ? 200 : 150, w: big ? 160 : 100, t: 0, life: big ? 3.4 : 2.6, big });
    this._puff(x, y, big ? 30 : 18, big ? 260 : 180);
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
        g.fillStyle = 'rgba(70,85,150,0.25)';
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

  // ---------------------------------------------------------------------------------- lifts

  liftPos(L, u) {
    const off = 13;
    if (u < L.len) return { x: L.b[0] + L.ux * u + L.px * off, y: L.b[1] + L.uy * u + L.py * off, up: true };
    const v = u - L.len;
    return { x: L.t[0] - L.ux * v - L.px * off, y: L.t[1] - L.uy * v - L.py * off, up: false };
  }

  _updateLift(L, dt) {
    const speed = 48;
    for (const c of L.chairs) {
      const prev = c.u;
      c.u += speed * dt;
      if (prev < L.len && c.u >= L.len && c.rider) {
        c.rider.dismount(L);
        c.rider = null;
      }
      if (c.u >= 2 * L.len) {
        c.u -= 2 * L.len;
        const s = L.queue[0];
        if (s && s.state === 'queue' && Math.hypot(s.x - L.b[0], s.y - L.b[1]) < 70) {
          L.queue.shift();
          c.rider = s;
          s.board(c);
        }
      }
      if (c.rider) {
        const p = this.liftPos(L, c.u);
        c.rider.x = p.x;
        c.rider.y = p.y;
      }
    }
    // shuffle the queue forward
    L.queue.forEach((s, i) => {
      s.qx = L.b[0] - L.ux * (34 + i * 26) + L.px * 13;
      s.qy = L.b[1] - L.uy * (34 + i * 26) + L.py * 13;
    });
  }

  // ------------------------------------------------------------------------------- render

  render(ctx) {
    const t = this.time;
    ctx.drawImage(this.bg, 0, 0);
    ctx.drawImage(this.trails.c, 0, 0);

    // warm lodge lights (additive)
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const warm = glowSprite('255,180,100', 128);
    for (const lo of this.lodges) {
      for (const [x, y] of lo.pools) {
        const f = 0.9 + 0.1 * Math.sin(t * 2 + x);
        ctx.globalAlpha = 0.5 * f;
        ctx.drawImage(warm, x - 75, y - 75, 150, 150);
        ctx.globalAlpha = 0.9;
        ctx.drawImage(warm, x - 14, y - 14, 28, 28);
      }
      ctx.globalAlpha = 0.45;
      ctx.drawImage(warm, lo.deck[0] - 170, lo.deck[1] - 170, 340, 340);
      for (const [i, [x, y]] of lo.bulbs.entries()) {
        ctx.globalAlpha = 0.6 + 0.4 * Math.sin(t * 3 + i * 1.4);
        ctx.drawImage(glowSprite(['255,90,90', '255,220,120', '120,230,140', '120,180,255'][i % 4]), x - 11, y - 11, 22, 22);
      }
    }
    // station lamps
    for (const L of this.lifts) {
      for (const [x, y] of [L.b, L.t]) {
        ctx.globalAlpha = 0.4;
        ctx.drawImage(warm, x - 70, y - 70, 140, 140);
      }
    }
    ctx.restore();

    // tables & umbrellas on the terraces
    for (const lo of this.lodges) {
      lo.tables.forEach(([x, y], i) => {
        ctx.fillStyle = 'rgba(20,20,50,0.35)';
        ctx.beginPath();
        ctx.arc(x + 4, y + 5, 17, 0, 6.28);
        ctx.fill();
        ctx.fillStyle = i % 2 ? '#e53935' : '#fafafa';
        ctx.beginPath();
        ctx.arc(x, y, 17, 0, 6.28);
        ctx.fill();
        ctx.strokeStyle = i % 2 ? '#fafafa' : '#e53935';
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let k = 0; k < 4; k++) {
          const a = (k / 4) * Math.PI + t * 0.1;
          ctx.moveTo(x + Math.cos(a) * 17, y + Math.sin(a) * 17);
          ctx.lineTo(x - Math.cos(a) * 17, y - Math.sin(a) * 17);
        }
        ctx.stroke();
      });
    }

    // chairlift cables and chairs
    for (const L of this.lifts) {
      ctx.strokeStyle = 'rgba(25,25,35,0.85)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (const side of [-1, 1]) {
        ctx.moveTo(L.b[0] + L.px * 13 * side, L.b[1] + L.py * 13 * side);
        ctx.lineTo(L.t[0] + L.px * 13 * side, L.t[1] + L.py * 13 * side);
      }
      ctx.stroke();
      for (const c of L.chairs) {
        const p = this.liftPos(L, c.u);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(L.a);
        ctx.fillStyle = 'rgba(20,25,60,0.3)';
        ctx.fillRect(-4 + 6, -10 + 8, 8, 20);
        ctx.fillStyle = '#263238';
        ctx.fillRect(-4, -10, 8, 20);
        ctx.fillStyle = '#ff7043';
        ctx.fillRect(-4, -9, 3, 18);
        ctx.restore();
      }
    }

    this._renderTraffic(ctx);
    for (const a of this.animals) a.render(ctx);

    // skiers on the snow, then riders on chairs
    const sorted = [...this.skiers].sort((a, b) => (a.state === 'ride') - (b.state === 'ride') || a.y - b.y);
    for (const s of sorted) s.render(ctx);

    // powder, spindrift, smoke (shadowed so white shows up on snow)
    const puff = glowSprite('255,255,255', 64), shade = glowSprite('40,55,120', 64);
    ctx.save();
    for (const p of this.powder) {
      const k = p.life / p.max;
      ctx.globalAlpha = Math.min(1, k * 2) * 0.35;
      ctx.drawImage(shade, p.x - p.size / 2 + 6, p.y - p.size / 2 + 8, p.size, p.size);
    }
    for (const p of this.powder) {
      const k = p.life / p.max;
      ctx.globalAlpha = Math.min(1, k * 2) * 0.9;
      ctx.drawImage(puff, p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    for (const p of this.spindrift) {
      const k = p.age / p.life, s = 20 + k * 70;
      ctx.globalAlpha = Math.sin(k * Math.PI) * 0.4;
      ctx.drawImage(puff, p.x - s / 2, p.y - s / 2, s, s);
    }
    const smk = glowSprite('200,205,220', 64);
    for (const p of this.smoke) {
      const k = p.age / p.life, s = 20 + k * 100;
      ctx.globalAlpha = Math.min(1, k * 6) * (1 - k) * 0.55;
      ctx.drawImage(smk, p.x - s / 2, p.y - s / 2, s, s);
    }
    ctx.restore();

    // summit flag fluttering in the wind
    ctx.save();
    ctx.translate(960, 491);
    ctx.strokeStyle = '#2b2b2b';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -4);
    ctx.stroke();
    ctx.fillStyle = '#e53935';
    ctx.beginPath();
    ctx.moveTo(0, -4);
    for (let i = 0; i <= 8; i++) ctx.lineTo(i * 5, -4 + Math.sin(t * 9 - i * 0.8) * 3 * (i / 8));
    for (let i = 8; i >= 0; i--) ctx.lineTo(i * 5, 10 + Math.sin(t * 9 - i * 0.8) * 3 * (i / 8));
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    this.fall.render(ctx, 0.6);
    this.fx.render(ctx);
  }
}

// ------------------------------------------------------------------------------------ lodge

function drawLodge(g, lo, rng) {
  g.save();
  g.translate(lo.x, lo.y);
  g.rotate(lo.a);
  // shadow
  g.fillStyle = 'rgba(15,20,55,0.45)';
  g.fillRect(-118 + 10, -62 + 12, 236, 124);
  // wooden terrace facing the slope
  g.fillStyle = '#6d4a32';
  g.fillRect(-120, -140, 240, 82);
  g.strokeStyle = 'rgba(0,0,0,0.25)';
  g.lineWidth = 1;
  for (let x = -120; x <= 120; x += 12) {
    g.beginPath();
    g.moveTo(x, -140);
    g.lineTo(x, -58);
    g.stroke();
  }
  g.fillStyle = '#4a3020';
  g.fillRect(-120, -142, 240, 4);
  // main roof plus a cross wing
  g.save();
  g.translate(0, 20);
  g.rotate(Math.PI / 2);
  roofRect(g, 120, 80, lo.roof, rng);
  g.restore();
  roofRect(g, 236, 124, lo.roof, rng);
  // two chimneys
  for (const [cx, cy] of [[-50, -22], [62, 22]]) {
    g.fillStyle = '#7d4031';
    g.fillRect(cx - 11, cy - 11, 22, 22);
    g.fillStyle = '#eef3ff';
    g.fillRect(cx - 11, cy - 11, 22, 5);
    g.fillStyle = '#16120f';
    g.fillRect(cx - 6, cy - 5, 12, 11);
  }
  g.restore();
}

// ------------------------------------------------------------------------------------ skiers

class Skier {
  constructor(scene, i, sled) {
    this.s = scene;
    this.sled = sled;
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
    // spread everyone out: most skiing, a few in the lift queue or riding up
    const runs = this._runs();
    this.run = runs[i % runs.length];
    this.sAt = rand(0, this.run.path.total * 0.9);
    this.phase = Math.random() * 6.28;
    this.speed = sled ? rand(70, 95) : rand(105, 160);
    this.amp = sled ? 6 : rand(18, 34);
    this.freq = rand(0.022, 0.034);
    this.state = 'ski';
    const p = this._pos();
    this.x = p.x;
    this.y = p.y;
    this.lx = this.x;
    this.ly = this.y;
  }

  _runs() {
    return this.s.runs.filter((r) => !this.sled || r.col !== 'black');
  }

  canFall() {
    return this.state === 'ski' || this.state === 'glide' || this.state === 'queue';
  }

  _pos() {
    const p = this.run.path.at(this.sAt);
    // taper the carve near the ends so they glide in/out of the stations
    const off = Math.sin(this.phase) * this.amp * Math.min(1, this.sAt / 80, (this.run.path.total - this.sAt) / 80) + this.bias;
    return { x: p.x - Math.sin(p.a) * off, y: p.y + Math.cos(p.a) * off, a: p.a };
  }

  wipeout(vx, vy) {
    if (!this.canFall()) return;
    if (this.state === 'queue') {
      const L = this.s.lifts[this.run.side];
      L.queue = L.queue.filter((q) => q !== this);
    }
    this.resume = this.state === 'ski' ? 'ski' : 'glide';
    this.state = 'tumble';
    this.timer = vx || vy ? 1.9 : 1.4;
    this.vx = vx;
    this.vy = vy;
    this.spinV = rand(9, 14) * (Math.random() < 0.5 ? -1 : 1);
    this.skiA = [rand(0, 6.28), rand(0, 6.28)];
    this.skiO = [[rand(-28, 28), rand(-28, 28)], [rand(-28, 28), rand(-28, 28)]];
    this.s.fx.burst(this.x, this.y, { count: 18, color: '240,246,255', speed: 200, size: 18, life: 0.8 });
    this.s._puff(this.x, this.y, 6, 90);
  }

  board(chair) {
    this.state = 'ride';
    this.chair = chair;
  }

  dismount(L) {
    // pick a run starting from this side's top station
    const runs = this._runs().filter((r) => r.side === L.side);
    this.run = runs[(Math.random() * runs.length) | 0];
    this.sAt = 0;
    this.state = 'glide';
    this.phase = 0;
    this.bias = 0;
  }

  update(dt, avoid) {
    const s = this.s;
    if (this.state === 'ride') {
      this.heading = s.lifts[this.run.side].a;
      return;
    }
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
    if (this.state === 'getup' || this.state === 'glide' || this.state === 'queue') {
      // ski back onto the run / over to the lift queue
      let tx, ty, sp;
      if (this.state === 'queue') { tx = this.qx; ty = this.qy; sp = 60; } else {
        if (this.state === 'getup') this.sAt = this.run.path.nearest(this.x, this.y).s;
        const p = this._pos();
        tx = p.x; ty = p.y; sp = 90;
      }
      const dx = tx - this.x, dy = ty - this.y, d = Math.hypot(dx, dy);
      if (d > 2) {
        const st = Math.min(d, sp * dt);
        this.x += (dx / d) * st;
        this.y += (dy / d) * st;
        this._turn(Math.atan2(dy, dx), dt * 6);
      } else if (this.state !== 'queue') this.state = 'ski';
      this.lx = this.x;
      this.ly = this.y;
      return;
    }

    // skiing down the run
    const total = this.run.path.total;
    const steep = 0.75 + 0.5 * clamp(s.heightAt(this.x, this.y) * 1.2, 0, 1);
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
    g.strokeStyle = this.sled ? 'rgba(80,95,160,0.28)' : 'rgba(70,85,150,0.32)';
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

    if (this.sAt >= total) {
      // reached the bottom: join the lift queue (or, now and then, just pop back up top)
      const L = s.lifts[this.run.side];
      if (L.queue.length < 5 && Math.random() < 0.85) {
        this.state = 'queue';
        L.queue.push(this);
        s._updateLift(L, 0);
      } else {
        this.dismount(L);
        const q = this._pos();
        this.x = q.x;
        this.y = q.y;
        this.state = 'ski';
        s.fx.burst(this.x, this.y, { count: 10, color: '255,255,255', speed: 100, size: 12, life: 0.6 });
      }
    }
  }

  _turn(target, rate) {
    let d = target - this.heading;
    while (d > Math.PI) d -= 6.283;
    while (d < -Math.PI) d += 6.283;
    this.heading += clamp(d, -rate, rate);
  }

  render(ctx) {
    const tumbling = this.state === 'tumble';
    ctx.save();
    ctx.translate(this.x, this.y);
    const riding = this.state === 'ride';
    const lift = riding ? 1.15 : 1;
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
    // shadow (riders' shadows fall further away - they're up in the air)
    ctx.fillStyle = 'rgba(20,30,80,0.3)';
    ctx.beginPath();
    ctx.ellipse(riding ? 14 : 5, riding ? 18 : 6, 13, 9, this.heading, 0, 6.28);
    ctx.fill();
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
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 0.8;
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

// ------------------------------------------------------------------------- I-70 shield

function drawShield(g, x, y, k, rot) {
  const shape = (sc) => {
    g.beginPath();
    g.moveTo(-46 * sc, -40 * sc);
    g.quadraticCurveTo(-23 * sc, -52 * sc, 0, -42 * sc);
    g.quadraticCurveTo(23 * sc, -52 * sc, 46 * sc, -40 * sc);
    g.lineTo(48 * sc, -8 * sc);
    g.bezierCurveTo(48 * sc, 26 * sc, 20 * sc, 42 * sc, 0, 54 * sc);
    g.bezierCurveTo(-20 * sc, 42 * sc, -48 * sc, 26 * sc, -48 * sc, -8 * sc);
    g.closePath();
  };
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  g.scale(k, k);
  g.fillStyle = 'rgba(10,15,40,0.45)';
  g.save();
  g.translate(6, 8);
  shape(1.04);
  g.fill();
  g.restore();
  g.fillStyle = '#ffffff';
  shape(1.04);
  g.fill();
  shape(0.92);
  g.fillStyle = '#1f4fa0';
  g.fill();
  g.save();
  g.clip();
  g.fillStyle = '#c8102e';
  g.fillRect(-60, -60, 120, 36);
  g.restore();
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = 'bold 11px system-ui, sans-serif';
  g.fillText('INTERSTATE', 0, -32);
  g.font = 'bold 50px system-ui, sans-serif';
  g.fillText('70', 0, 12);
  g.restore();
}

// ------------------------------------------------------------------------- elk & bison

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
    this.k = type === 'bison' ? rand(1.5, 1.75) : type === 'bull' ? 1.7 : 1.5;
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
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.fillStyle = 'rgba(20,25,60,0.3)';
    ctx.beginPath();
    ctx.ellipse(5, 7, 22 * this.k * 0.75, 11 * this.k * 0.7, this.heading, 0, 6.28);
    ctx.fill();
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
