// WINTER WONDERLAND SANDBOX
// An "AR sandbox" made of snow. The table is a little topographic map: elevation colour bands (open
// water -> frozen lake -> snowy meadow -> pine forest -> rock -> snow caps), contour lines with
// thicker index lines, soft hillshading and glowing summits.
//
// The terrain is a virtual snow layer that hands sculpt PLUS the real height of whatever stands on
// the island: with a Kinect, field.height (mm above the table, only things that sat still ~0.5 s,
// hands left out) - a cup becomes a mountain, stacked cups a taller one, a bowl a ridge. Without a
// Kinect the cups placed with the mouse Cup tool / right-click become peaks of a cup's height
// (cups close together build a bigger massif).
// Every object gets a talus skirt (snow banked against it), so cups read as mountains, not mesas.
//
// Hands (two states):
//   HOVER         snow falls from your hand and piles up under it (it slides down to its natural slope)
//   TOUCH + drag  carve a valley / river with a finger: the snow is pushed aside into banks
//   TOUCH, still  press the snow down
//   double tap    snowball POOF: flattens a patch
//   MELT chip     (one on each long side) melts everything back to the starting landscape
// Meltwater trickles downhill and pools in basins (thawing the ice there), pines grow on the
// mid slopes, skiers ski down steep slopes leaving tracks, penguins and skaters glide on the frozen
// lakes, a chairlift with a lit cabin appears on a big enough mountain, and the summits get names.

import { glowSprite, makeNoise, Snowfall, groove, clamp } from '../fx.js';
import { drawCharacter, sprites, hueVariants, seeded } from './winter-common.js';
import { Hands } from './hands.js';
import { chip, banner, font } from '../ui-style.js';

// Elevation bands (mm above the table)
const LAKE = 9;        // below this: lake (ice, or open water where meltwater stands)
const FOREST0 = 30, FOREST1 = 72;
const ROCK1 = 104;     // above this: snow caps
const MAXH = 320;
const TALUS = 9;       // mm per cell (~11 mm) snow can stand: about the angle of repose of snow
const TALUS_D = TALUS * Math.SQRT2;
const SKIRT = 8.5;     // mm per cell of the talus skirt around real objects
const CUP_MM = 120;    // a standard cup when there's no Kinect
const SIM_HZ = 20;
const CONTOUR = 10;    // mm between contour lines (index line every 5th)
const NAMES_CUP = ['Mt. Cup', 'Red Solo Summit', 'Mt. Pong', 'Tumbler Peak', 'Keg Crest', 'Mt. Chug', 'Shot Glass Spire'];
const DASH = [6, 8], NO_DASH = [];
const NAMES_SNOW = ['Frosty Knob', 'Powder Dome', 'Mt. Flurry', 'Yeti Ridge', 'Snowdrift Hill', 'Mt. Sculpt', 'Igloo Butte'];

export default class SnowSandboxScene {
  static id = 'snowsandbox';
  static title = 'Winter Wonderland Sandbox';
  static kind = 'ambient';
  static cupArt = true;        // cups are mountains here: no cup buddies
  static wantsHeight = true;   // ask the Kinect for field.height (input/kinect.js)
  static touchFx = false;      // own hand feedback (snow cloud, finger ring); app rings would also fire on bowl rims
  static backdrop = null;      // the terrain covers the whole table

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    const f = app.field;
    this.GW = f.cols;
    this.GH = f.rows;
    this.cw = this.W / this.GW;
    this.ch = this.H / this.GH;
    this.mmCell = app.config.tableLengthMm / this.GW;
    this.lite = !!app.lite;
    const n = this.GW * this.GH;
    this.n = n;
    this.base = new Float32Array(n);   // the starting landscape (what MELT goes back to)
    this.snow = new Float32Array(n);   // virtual snow (mm)
    this.objRaw = new Float32Array(n); // real/virtual object heights before the skirt
    this.objT = new Float32Array(n);   // with skirt
    this.obj = new Float32Array(n);    // eased
    this.T = new Float32Array(n);      // total terrain = snow + obj
    this.Hs = new Float32Array(n);     // smoothed terrain for drawing
    this.water = new Float32Array(n);  // standing / running meltwater depth (mm)
    this.dw = new Float32Array(n);
    this.flowX = new Float32Array(n);
    this.flowY = new Float32Array(n);
    this.shade = new Float32Array(n);
    this.wS = new Float32Array(n);     // blurred water for drawing
    this.tmp = new Float32Array(n);
    this.freeze = new Uint8Array(n);
    this.body = new Uint8Array(n);
    this.holdT = new Float32Array(n);
    this.stack = new Int32Array(n);
    this.time = 0;
    this.simAcc = 0;
    this.simStep = 0;
    this.melt = 0;

    // terrain image (2 px per cell; 1 in lite) -> cached full-size layer with contours and trees
    this.RS = this.lite ? 1 : 2;
    this.IW = this.GW * this.RS;
    this.IH = this.GH * this.RS;
    this.small = document.createElement('canvas');
    this.small.width = this.IW;
    this.small.height = this.IH;
    this.sg = this.small.getContext('2d');
    this.img = this.sg.createImageData(this.IW, this.IH);
    this.cache = document.createElement('canvas');
    this.cache.width = this.W;
    this.cache.height = this.H;
    this.cg = this.cache.getContext('2d');
    this._buildLut();
    this._buildCracks();
    this.treeSpr = makePine();
    this.tl = { c: document.createElement('canvas') };
    this.tl.c.width = this.W;
    this.tl.c.height = this.H;
    this.tl.g = this.tl.c.getContext('2d');
    this.cabinSpr = makeCabin();
    this._buildTrees();

    this.spr = sprites('skier-1', 'skier-2', 'penguin', 'skater-1', 'skater-2');
    this.skierImgs = hueVariants(this.spr['skier-1'], [0, 140, 220, 300]);
    this.hands = new Hands();
    this.snowfall = new Snowfall(this.W, this.H, this.lite ? 45 : 90);
    this.snowfall.wind = { x: 10, y: 4 };
    // pour flakes / poof spray: fixed pool, no per-frame allocation
    this.flakes = [];
    for (let i = 0; i < (this.lite ? 160 : 380); i++) this.flakes.push({ on: false, x: 0, y: 0, vx: 0, vy: 0, z: 0, vz: 0, s: 1 });
    this.drops = [];
    for (let i = 0; i < (this.lite ? 110 : 240); i++) this.drops.push({ on: false, x: 0, y: 0, px: 0, py: 0, life: 0 });
    this.skiers = [];
    this.skaters = [];
    this.peaks = [];
    this._lbl = [];
    this.peakNames = 0;
    this.lift = null;
    this.poofs = [];
    this.taps = [];
    this.last = new Map(); // hand id -> last position (carving)
    this.chips = [
      { x: this.W - 250, y: this.H - 78, w: 200, h: 58, rot: 0, hov: 0, press: -1 },
      { x: 50, y: 20, w: 200, h: 58, rot: Math.PI, hov: 0, press: -1 },
    ];
    this.hint = 9;
    this.idle = 0;
    this.newLandscape();
    this._sim(1 / SIM_HZ);
    this._rebuild();
  }

  // ---------------------------------------------------------------- setup

  newLandscape() {
    const { GW, GH, base } = this;
    const noise = makeNoise(7 + Math.floor(Math.random() * 1000));
    const ox = Math.random() * 50, oy = Math.random() * 50;
    for (let r = 0; r < GH; r++) {
      for (let c = 0; c < GW; c++) base[r * GW + c] = noise(ox + (c / GW) * 3.4, oy + (r / GH) * 1.75, 4);
    }
    // normalise by percentiles so every world has about 20% lake, 55% meadow, 25% forest
    const sorted = Float32Array.from(base).sort();
    const p20 = sorted[Math.floor(sorted.length * 0.2)], p75 = sorted[Math.floor(sorted.length * 0.75)];
    for (let i = 0; i < base.length; i++) base[i] = clamp(LAKE + ((base[i] - p20) / (p75 - p20 || 1)) * (FOREST0 + 2 - LAKE), 0, 58);
    // a few snow hills to start with
    const rng = seeded(1 + Math.floor(Math.random() * 1e6));
    for (let k = 0; k < 3; k++) this._mound(base, 0.15 + rng() * 0.7, 0.2 + rng() * 0.6, 7 + rng() * 6, 45 + rng() * 30);
    this.snow.set(base);
    this.water.fill(0);
    this._relax(6);
  }

  _mound(arr, x, y, rc, hMm) {
    const { GW, GH } = this;
    const cx = x * GW, cy = y * GH;
    for (let r = Math.max(0, Math.floor(cy - rc)); r < Math.min(GH, cy + rc); r++) {
      for (let c = Math.max(0, Math.floor(cx - rc)); c < Math.min(GW, cx + rc); c++) {
        const d = Math.hypot(c + 0.5 - cx, r + 0.5 - cy) / rc;
        if (d < 1) arr[r * GW + c] += hMm * (1 - d * d) * (1 - d * d);
      }
    }
  }

  // MELT / remote "reset": everything slowly melts back to the starting landscape.
  reset() {
    this.melt = 6;
  }

  _buildLut() {
    // colour per mm of elevation (0..MAXH), smooth blends between the bands
    const stops = [
      [0, 62, 118, 176], [2, 92, 152, 202], [6, 178, 219, 238], [8, 205, 233, 246], [LAKE + 1, 236, 243, 250],
      [FOREST0 - 4, 226, 236, 246], [FOREST0 + 2, 168, 196, 186], [FOREST1 - 6, 132, 168, 156],
      [FOREST1 + 2, 146, 150, 160], [ROCK1 - 6, 172, 172, 182], [ROCK1 + 2, 246, 249, 255], [MAXH, 255, 255, 255],
    ];
    const lut = new Uint8ClampedArray((MAXH + 1) * 3);
    for (let h = 0; h <= MAXH; h++) {
      let k = 0;
      while (k < stops.length - 2 && h > stops[k + 1][0]) k++;
      const a = stops[k], b = stops[k + 1];
      const t = clamp((h - a[0]) / Math.max(0.001, b[0] - a[0]), 0, 1);
      lut[h * 3] = a[1] + (b[1] - a[1]) * t;
      lut[h * 3 + 1] = a[2] + (b[2] - a[2]) * t;
      lut[h * 3 + 2] = a[3] + (b[3] - a[3]) * t;
    }
    this.lut = lut;
  }

  _buildCracks() {
    // thin ridged-noise lines for the lake ice (per terrain-image pixel)
    const { IW, IH } = this;
    const nz = makeNoise(31);
    const cr = new Float32Array(IW * IH);
    for (let y = 0; y < IH; y++) {
      for (let x = 0; x < IW; x++) {
        const u = x / IW * 14, v = y / IH * 7;
        const a = Math.abs(nz(u, v, 3) - 0.5), b = Math.abs(nz(u * 1.9 + 9, v * 1.9 + 4, 2) - 0.5);
        cr[y * IW + x] = Math.max(1 - clamp(a / 0.018, 0, 1), 0.6 * (1 - clamp(b / 0.014, 0, 1)));
      }
    }
    this.cracks = cr;
  }

  _buildTrees() {
    const sp = this.lite ? 34 : 25;
    const rng = seeded(99);
    this.trees = [];
    for (let y = sp * 0.5; y < this.H; y += sp) {
      for (let x = sp * 0.5; x < this.W; x += sp) {
        const tx = x + (rng() - 0.5) * sp * 0.9, ty = y + (rng() - 0.5) * sp * 0.9;
        this.trees.push({ x: tx, y: ty, g: 0, k: rng(), s: 0.75 + rng() * 0.5, delay: rng() * 3, rot: rng() * 6.28, i: this._cellAt(tx, ty) });
      }
    }
  }

  _cellAt(x, y) {
    const c = clamp(Math.floor(x / this.cw), 0, this.GW - 1), r = clamp(Math.floor(y / this.ch), 0, this.GH - 1);
    return r * this.GW + c;
  }

  // ---------------------------------------------------------------- update

  update(dt, field) {
    this.time += dt;
    const { W, H } = this;
    this.hands.update(dt, field, W, H);
    const hands = this.hands.list;
    this.idle = hands.length ? 0 : this.idle + dt;
    if (this.hint > 0) this.hint -= dt;
    if (this.idle > 45) { this.hint = 9; this.idle = 0; }

    // MELT chips
    for (const c of this.chips) {
      let hov = false;
      c.press = c.press >= 0 ? c.press + dt : -1;
      for (const h of hands) {
        if (h.static || !this._inChip(c, h.x, h.y)) continue;
        h.onChip = true;
        hov = true;
        if (h.tapped) { c.press = 0; this.reset(); }
      }
      c.hov += ((hov ? 1 : 0) - c.hov) * Math.min(1, dt * 9);
    }

    // hands sculpt
    for (const h of hands) {
      // Kinect: a real hand always belongs to an arm reaching in over the edge (or a body above).
      // A blob standing on its own is a cup that was just set down (it reads as "hover" until the
      // Kinect calls it an object) or the low rim of a bowl / napkin: it doesn't sculpt.
      h.static = this.live && !this.body[this._cellAt(h.x, h.y)];
      if (h.onChip || h.static) { h.onChip = false; this.last.delete(h.id); continue; }
      if (h.state === 'hover') {
        this.last.delete(h.id);
        // ramps up as the hand settles; a hand parked for ages tapers off (no endless pile)
        const k = clamp(h.hover, 0, 1) * Math.min(1, 0.35 + h.hoverTime * 0.8) * clamp(1 - (h.hoverTime - 8) / 6, 0.2, 1);
        this._deposit(h.x, h.y, 5.5, 20 * k * dt);
        this._pourFlakes(h, dt, k);
      } else {
        const prev = this.last.get(h.id);
        const sp = Math.hypot(h.vx, h.vy);
        if (prev && sp > 90) this._carveSeg(prev.x, prev.y, h.x, h.y);
        else this._press(h.x, h.y, 3.2, dt);
        if (prev) { prev.x = h.x; prev.y = h.y; } else this.last.set(h.id, { x: h.x, y: h.y });
        if (h.tapped) this._tap(h.x, h.y);
      }
    }
    for (const id of this.last.keys()) if (!hands.some((h) => h.id === id)) this.last.delete(id);

    // simulation + terrain at SIM_HZ (terrain image every step; every 2nd in lite)
    this.simAcc += dt;
    if (this.simAcc >= 1 / SIM_HZ) {
      const sdt = Math.min(0.15, this.simAcc);
      this.simAcc = 0;
      this._sim(sdt);
      this.simStep++;
      if (!this.lite || this.simStep % 2 === 0) this._rebuild();
    }

    this._updateFlakes(dt);
    this._updateDrops(dt);
    this._updateSkiers(dt);
    this._updateSkaters(dt);
    for (let i = this.poofs.length - 1; i >= 0; i--) { this.poofs[i].t += dt; if (this.poofs[i].t > 0.8) this.poofs.splice(i, 1); }
    for (let i = this.taps.length - 1; i >= 0; i--) if (this.time - this.taps[i].t > 0.5) this.taps.splice(i, 1);
    this.snowfall.update(dt, this.time);
    if (this.lift) this.lift.t += dt;
    for (const p of this.peaks) p.age += dt;
  }

  _inChip(c, x, y) {
    const pad = 30;
    return x > c.x - pad && x < c.x + c.w + pad && y > c.y - pad && y < c.y + c.h + pad;
  }

  // gaussian snow deposit, amount mm at the centre
  _deposit(x, y, rc, amount) {
    const { GW, GH, snow } = this;
    const cx = x / this.cw, cy = y / this.ch, s2 = (rc * 0.5) ** 2 * 2;
    const c0 = Math.max(0, Math.floor(cx - rc)), c1 = Math.min(GW - 1, Math.ceil(cx + rc));
    const r0 = Math.max(0, Math.floor(cy - rc)), r1 = Math.min(GH - 1, Math.ceil(cy + rc));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const d2 = (c + 0.5 - cx) ** 2 + (r + 0.5 - cy) ** 2;
        if (d2 > rc * rc) continue;
        const i = r * GW + c;
        snow[i] = Math.min(MAXH - 20, snow[i] + amount * Math.exp(-d2 / s2));
      }
    }
  }

  // a still finger presses the snow down
  _press(x, y, rc, dt) {
    const { GW, GH, snow } = this;
    const cx = x / this.cw, cy = y / this.ch;
    for (let r = Math.max(0, Math.floor(cy - rc)); r <= Math.min(GH - 1, Math.ceil(cy + rc)); r++) {
      for (let c = Math.max(0, Math.floor(cx - rc)); c <= Math.min(GW - 1, Math.ceil(cx + rc)); c++) {
        const d = Math.hypot(c + 0.5 - cx, r + 0.5 - cy) / rc;
        if (d >= 1) continue;
        const i = r * GW + c;
        snow[i] -= snow[i] * Math.min(1, dt * 1.6 * (1 - d * d));
      }
    }
  }

  // drag: dig a channel along the segment and push the snow out to both sides as banks
  _carveSeg(x0, y0, x1, y1) {
    const len = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.ceil(len / (this.cw * 0.8)));
    const nx = -(y1 - y0) / (len || 1), ny = (x1 - x0) / (len || 1);
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      this._carve(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, nx, ny);
    }
  }

  _carve(x, y, nx, ny) {
    const { GW, GH, snow, tmp } = this;
    const rc = 2.8, rb = rc * 2.3;
    const cx = x / this.cw, cy = y / this.ch;
    const c0 = Math.max(0, Math.floor(cx - rb)), c1 = Math.min(GW - 1, Math.ceil(cx + rb));
    const r0 = Math.max(0, Math.floor(cy - rb)), r1 = Math.min(GH - 1, Math.ceil(cy + rb));
    let removed = 0, wsum = 0;
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const dx = c + 0.5 - cx, dy = r + 0.5 - cy, d = Math.hypot(dx, dy);
        const i = r * GW + c;
        tmp[i] = 0;
        if (d < rc) {
          const k = 1 - (d / rc) ** 2;
          const take = Math.min(snow[i], 9 * k + snow[i] * 0.25 * k);
          snow[i] -= take;
          removed += take;
        } else if (d < rb) {
          const side = Math.abs(dx * nx + dy * ny) / d; // banks beside the channel, not ahead of it
          const w = side * side * Math.sin(Math.PI * (d - rc) / (rb - rc));
          tmp[i] = w;
          wsum += w;
        }
      }
    }
    if (wsum <= 0 || removed <= 0) return;
    const k = removed / wsum;
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) { const i = r * GW + c; if (tmp[i] > 0) { snow[i] = Math.min(MAXH - 20, snow[i] + tmp[i] * k); tmp[i] = 0; } }
  }

  _tap(x, y) {
    for (const t of this.taps) {
      if (Math.hypot(t.x - x, t.y - y) < 110) { this._poof(x, y); this.taps.length = 0; return; }
    }
    this.taps.push({ x, y, t: this.time });
  }

  // double tap: a snowball hits and flattens a patch, spray flies out
  _poof(x, y) {
    const { GW, GH, snow } = this;
    const rc = 9, cx = x / this.cw, cy = y / this.ch;
    let sum = 0, cnt = 0;
    for (let r = Math.max(0, Math.floor(cy - rc)); r <= Math.min(GH - 1, Math.ceil(cy + rc)); r++) {
      for (let c = Math.max(0, Math.floor(cx - rc)); c <= Math.min(GW - 1, Math.ceil(cx + rc)); c++) {
        if (Math.hypot(c + 0.5 - cx, r + 0.5 - cy) < rc) { sum += snow[r * GW + c]; cnt++; }
      }
    }
    const flat = cnt ? Math.min(sum / cnt, 14) : 0;
    for (let r = Math.max(0, Math.floor(cy - rc)); r <= Math.min(GH - 1, Math.ceil(cy + rc)); r++) {
      for (let c = Math.max(0, Math.floor(cx - rc)); c <= Math.min(GW - 1, Math.ceil(cx + rc)); c++) {
        const d = Math.hypot(c + 0.5 - cx, r + 0.5 - cy) / rc;
        if (d >= 1) continue;
        const i = r * GW + c, k = d < 0.7 ? 1 : 1 - (d - 0.7) / 0.3;
        snow[i] += (flat - snow[i]) * k;
      }
    }
    this.poofs.push({ x, y, t: 0 });
    let n = this.lite ? 40 : 90;
    for (const f of this.flakes) {
      if (f.on) continue;
      const a = Math.random() * 6.283, v = 120 + Math.random() * 380;
      f.on = true; f.x = x; f.y = y; f.vx = Math.cos(a) * v; f.vy = Math.sin(a) * v; f.z = 0.05; f.vz = 1.4 + Math.random(); f.s = 2 + Math.random() * 3;
      if (--n <= 0) break;
    }
  }

  // ---------------------------------------------------------------- simulation

  _sim(dt) {
    const { n, snow, obj, T, base } = this;
    this._updateObjects(dt);
    // MELT: back to the starting landscape, the melt running off as water
    if (this.melt > 0) {
      this.melt -= dt;
      const k = Math.min(1, dt * 0.9);
      for (let i = 0; i < n; i++) {
        const d = snow[i] - base[i];
        snow[i] -= d * k;
        if (d > 0) this.water[i] += d * k * 0.35;
      }
      if (this.melt <= 0) snow.set(base);
    }
    for (let i = 0; i < n; i++) T[i] = snow[i] + obj[i];
    this._relax(2);
    for (let i = 0; i < n; i++) T[i] = snow[i] + obj[i];
    // springs: a little meltwater keeps starting high up so streams run downhill
    const springs = this.melt > 0 ? 0 : (this.lite ? 3 : 6);
    for (let k = 0; k < springs; k++) {
      const i = (Math.random() * n) | 0;
      if (T[i] > 45 && snow[i] > 8) this.water[i] += 2.2;
    }
    this._water(dt);
    if (this.simStep % 10 === 0) this._findPeaks();
  }

  // object heights: the Kinect's settled height field, or the virtual cups
  _updateObjects(dt) {
    const app = this.app, f = app.field, { n, GW, GH, objRaw, freeze } = this;
    const k = app.kinect;
    const live = k && k.active && k.calibrated && !k.stale && f.heightAt && performance.now() - f.heightAt < 1000;
    this.live = !!live;
    if (live) {
      // A hand is never a mountain: anything joined to a body (an arm reaching in over the table edge,
      // or a head / shoulder above) and the area around tracked hands keep their old height, and for
      // a moment after they leave. Cups stand alone, so they come through.
      this._bodyMask(f);
      const hold = this.holdT, body = this.body;
      for (let i = 0; i < n; i++) {
        if (body[i]) hold[i] = 0.7;
        else if (hold[i] > 0) hold[i] -= dt;
      }
      const rc = 7;
      for (const h of this.hands.list) {
        if (h.static) continue;
        const cx = h.x / this.cw, cy = h.y / this.ch;
        for (let r = Math.max(0, Math.floor(cy - rc)); r <= Math.min(GH - 1, Math.ceil(cy + rc)); r++)
          for (let c = Math.max(0, Math.floor(cx - rc)); c <= Math.min(GW - 1, Math.ceil(cx + rc)); c++) hold[r * GW + c] = 0.7;
      }
      for (let i = 0; i < n; i++) freeze[i] = hold[i] > 0 ? 1 : 0;
      const src = f.height;
      for (let r = 0; r < GH; r++) {
        for (let c = 0; c < GW; c++) {
          const i = r * GW + c;
          if (freeze[i]) continue;
          // 3x3 mean against sensor speckle
          let s = 0, m = 0;
          for (let dy = -1; dy <= 1; dy++) {
            const rr = r + dy;
            if (rr < 0 || rr >= GH) continue;
            for (let dx = -1; dx <= 1; dx++) { const cc = c + dx, j = rr * GW + cc; if (cc >= 0 && cc < GW && !freeze[j]) { s += src[j]; m++; } }
          }
          objRaw[i] = Math.min(MAXH - 30, s / m);
        }
      }
    } else {
      objRaw.fill(0);
      const cups = (app.cups && app.cups.cups) || [];
      const mmX = app.config.tableLengthMm, mmY = app.config.tableWidthMm;
      for (const c of cups) {
        // cups set close together build a bigger mountain ("stacking" with the mouse)
        let near = 0;
        for (const o of cups) if (o !== c && Math.hypot((o.x - c.x) * mmX, (o.y - c.y) * mmY) < 150) near++;
        this._disc(objRaw, c.x * GW, c.y * GH, 46 / this.mmCell, CUP_MM + near * 40);
      }
    }
    // talus skirt: snow banked against every object, so a cup reads as a mountain
    const ot = this.objT;
    ot.set(objRaw);
    chamfer(ot, GW, GH, SKIRT);
    blur(ot, this.tmp, GW, GH);
    const up = Math.min(1, dt * 3), down = Math.min(1, dt * 6); // mountains rise, and vanish a bit faster
    const obj = this.obj;
    for (let i = 0; i < n; i++) obj[i] += (ot[i] - obj[i]) * (ot[i] > obj[i] ? up : down);
  }

  // body[i] = 1 for every cell of a blob (touch / hover / object / occluded) that reaches the table
  // edge or something high above it: arms, sleeves, heads. Flood fill, no allocation.
  _bodyMask(f) {
    const { n, GW, GH, body, stack } = this;
    body.fill(0);
    let sp = 0;
    const busy = (i) => f.touch[i] > 0 || f.hover[i] > 0 || f.object[i] > 0 || f.occluded[i] > 0;
    for (let i = 0; i < n; i++) {
      const c = i % GW, r = (i - c) / GW;
      const seed = f.occluded[i] > 0 || ((c < 2 || r < 2 || c >= GW - 2 || r >= GH - 2) && busy(i));
      if (seed) { body[i] = 1; stack[sp++] = i; }
    }
    while (sp > 0) {
      const i = stack[--sp];
      const c = i % GW;
      if (c > 0 && !body[i - 1] && busy(i - 1)) { body[i - 1] = 1; stack[sp++] = i - 1; }
      if (c < GW - 1 && !body[i + 1] && busy(i + 1)) { body[i + 1] = 1; stack[sp++] = i + 1; }
      if (i >= GW && !body[i - GW] && busy(i - GW)) { body[i - GW] = 1; stack[sp++] = i - GW; }
      if (i < n - GW && !body[i + GW] && busy(i + GW)) { body[i + GW] = 1; stack[sp++] = i + GW; }
    }
    // grow it by a cell: the blob's soft edge (a sleeve's shadow, mixed pixels) goes with it
    for (let i = 0; i < n; i++) {
      if (body[i] !== 1) continue;
      const c = i % GW;
      if (c > 0 && !body[i - 1]) body[i - 1] = 2;
      if (c < GW - 1 && !body[i + 1]) body[i + 1] = 2;
      if (i >= GW && !body[i - GW]) body[i - GW] = 2;
      if (i < n - GW && !body[i + GW]) body[i + GW] = 2;
    }
  }

  _disc(arr, cx, cy, rc, h) {
    const { GW, GH } = this;
    for (let r = Math.max(0, Math.floor(cy - rc - 1)); r <= Math.min(GH - 1, Math.ceil(cy + rc + 1)); r++) {
      for (let c = Math.max(0, Math.floor(cx - rc - 1)); c <= Math.min(GW - 1, Math.ceil(cx + rc + 1)); c++) {
        const d = Math.hypot(c + 0.5 - cx, r + 0.5 - cy) / rc;
        if (d < 1) { const i = r * GW + c; arr[i] = Math.max(arr[i], h * (1 - d * d * 0.3)); }
      }
    }
  }

  // snow slides until no slope is steeper than TALUS (it can slide off objects, never into them)
  _relax(iters) {
    const { GW, GH, snow, obj } = this;
    for (let it = 0; it < iters; it++) {
      const rev = it & 1;
      for (let rr = 0; rr < GH; rr++) {
        const r = rev ? GH - 1 - rr : rr;
        for (let cc = 0; cc < GW; cc++) {
          const c = rev ? GW - 1 - cc : cc;
          const i = r * GW + c;
          if (c < GW - 1) relaxPair(snow, obj, i, i + 1, TALUS);
          if (r < GH - 1) {
            relaxPair(snow, obj, i, i + GW, TALUS);
            // diagonals too, so piles come out round instead of diamond-shaped
            if (c < GW - 1) relaxPair(snow, obj, i, i + GW + 1, TALUS_D);
            if (c > 0) relaxPair(snow, obj, i, i + GW - 1, TALUS_D);
          }
        }
      }
    }
  }

  _water(dt) {
    const { n, GW, GH, T, water: w, dw, flowX, flowY } = this;
    dw.fill(0);
    for (let i = 0; i < n; i++) {
      const wi = w[i];
      flowX[i] *= 0.6; flowY[i] *= 0.6;
      if (wi < 0.02) continue;
      const c = i % GW, r = (i - c) / GW;
      const s = T[i] + wi;
      const dl = c > 0 ? s - T[i - 1] - w[i - 1] : 0;
      const dr = c < GW - 1 ? s - T[i + 1] - w[i + 1] : 0;
      const du = r > 0 ? s - T[i - GW] - w[i - GW] : 0;
      const dd = r < GH - 1 ? s - T[i + GW] - w[i + GW] : 0;
      const sum = (dl > 0 ? dl : 0) + (dr > 0 ? dr : 0) + (du > 0 ? du : 0) + (dd > 0 ? dd : 0);
      if (sum <= 0) continue;
      const out = Math.min(wi, sum * 0.25) * 0.9;
      const k = out / sum;
      if (dl > 0) { dw[i - 1] += dl * k; flowX[i] -= dl * k; }
      if (dr > 0) { dw[i + 1] += dr * k; flowX[i] += dr * k; }
      if (du > 0) { dw[i - GW] += du * k; flowY[i] -= du * k; }
      if (dd > 0) { dw[i + GW] += dd * k; flowY[i] += dd * k; }
      dw[i] -= out;
    }
    const evap = dt * (this.melt > 0 ? 0.15 : 0.55);
    const freeze = this.melt > 0 ? 0 : dt * 1.6; // standing water in the lakes freezes over again
    for (let i = 0; i < n; i++) {
      let v = w[i] + dw[i] - evap - (T[i] < LAKE ? freeze : 0);
      const c = i % GW, r = (i - c) / GW;
      if (c === 0 || r === 0 || c === GW - 1 || r === GH - 1) v *= 0.7; // runs off the table edge
      w[i] = v > 0.02 ? Math.min(v, 40) : 0;
    }
  }

  _findPeaks() {
    const { GW, GH, Hs, obj, snow } = this;
    const found = [];
    const R = 6;
    for (let r = R; r < GH - R; r += 2) {
      for (let c = R; c < GW - R; c += 2) {
        const i = r * GW + c, h = Hs[i];
        if (h < 58) continue;
        let top = true;
        for (let dy = -R; dy <= R && top; dy += 2) for (let dx = -R; dx <= R; dx += 2) if (Hs[i + dy * GW + dx] > h) { top = false; break; }
        if (top) found.push({ c, r, h, cup: obj[i] > 50 && obj[i] > snow[i] * 0.5 });
      }
    }
    found.sort((a, b) => b.h - a.h);
    const keep = [];
    for (const p of found) {
      if (keep.length >= 5) break;
      if (keep.some((q) => Math.hypot(q.c - p.c, q.r - p.r) < 15)) continue;
      keep.push(p);
    }
    // match to the previous peaks so names stay put
    const next = [];
    for (const p of keep) {
      const x = (p.c + 0.5) * this.cw, y = (p.r + 0.5) * this.ch;
      let old = null;
      for (const q of this.peaks) if (!next.includes(q) && Math.hypot(q.x - x, q.y - y) < 120) { old = q; break; }
      if (old) {
        old.x += (x - old.x) * 0.5; old.y += (y - old.y) * 0.5; old.h = p.h; next.push(old);
        if (p.cup && old.age < 4 && !NAMES_CUP.includes(old.name)) old.name = NAMES_CUP[this.peakNames++ % NAMES_CUP.length]; // it was a cup rising
      }
      else {
        const list = p.cup ? NAMES_CUP : NAMES_SNOW;
        let name = list[this.peakNames++ % list.length];
        for (let k = 0; k < list.length && (next.some((q) => q.name === name) || this.peaks.some((q) => q.name === name)); k++) name = list[this.peakNames++ % list.length];
        next.push({ x, y, h: p.h, age: 0, name });
      }
    }
    this.peaks = next;
    this._updateLift();
  }

  // a chairlift + lit cabin on the biggest mountain (straight line down its steepest side)
  _updateLift() {
    const p = this.peaks[0];
    if (!p || p.h < 105) { if (this.lift) this.lift.fade = true; return; } // needs about a cup-high mountain
    const { GW, GH, Hs } = this;
    let c = Math.floor(p.x / this.cw), r = Math.floor(p.y / this.ch), steps = 0;
    while (steps < 60 && Hs[r * GW + c] > 20) {
      let bc = c, br = r, bh = Hs[r * GW + c];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const cc = c + dx, rr = r + dy;
        if (cc < 2 || rr < 2 || cc > GW - 3 || rr > GH - 3) continue;
        const h = Hs[rr * GW + cc];
        if (h < bh) { bh = h; bc = cc; br = rr; }
      }
      if (bc === c && br === r) break;
      c = bc; r = br; steps++;
    }
    const bx = (c + 0.5) * this.cw, by = (r + 0.5) * this.ch;
    const len = Math.hypot(bx - p.x, by - p.y);
    if (len < 110) { if (this.lift) this.lift.fade = true; return; }
    const top = { x: p.x + (bx - p.x) * 0.12, y: p.y + (by - p.y) * 0.12 };
    if (this.lift && !this.lift.fade && Math.hypot(this.lift.bx - bx, this.lift.by - by) < 60) {
      this.lift.tx = top.x; this.lift.ty = top.y; return;
    }
    this.lift = { bx, by, tx: top.x, ty: top.y, t: 0, a: 0, fade: false };
  }

  // ---------------------------------------------------------------- terrain image

  _rebuild() {
    const { GW, GH, T, Hs, shade } = this;
    // smoothed terrain + per-cell hillshade
    Hs.set(T);
    blur(Hs, this.tmp, GW, GH);
    const water = this.wS;
    water.set(this.water);
    blur(water, this.tmp, GW, GH);
    blur(water, this.tmp, GW, GH);
    const mm = this.mmCell, L = 0.62, Lz = 0.48;
    for (let r = 0; r < GH; r++) {
      for (let c = 0; c < GW; c++) {
        const i = r * GW + c;
        const hx = (Hs[c < GW - 1 ? i + 1 : i] - Hs[c > 0 ? i - 1 : i]) * 0.5;
        const hy = (Hs[r < GH - 1 ? i + GW : i] - Hs[r > 0 ? i - GW : i]) * 0.5;
        const nl = Math.sqrt(hx * hx + hy * hy + mm * mm);
        const dot = (L * hx + L * hy + Lz * mm) / nl; // light from the top-left
        shade[i] = clamp(0.5 + 0.5 * dot / Lz, 0.42, 1.18);
      }
    }
    // pixels (bilinear between cells)
    const { IW, IH, RS, lut, cracks } = this;
    const d = this.img.data;
    const shim = groove.on ? groove.bass * 0.25 : 0;
    let p = 0;
    for (let y = 0; y < IH; y++) {
      const fy = (y + 0.5) / RS - 0.5;
      const r0 = fy < 0 ? 0 : Math.min(GH - 1, fy | 0), r1 = Math.min(GH - 1, r0 + 1), ty = clamp(fy - r0, 0, 1);
      for (let x = 0; x < IW; x++, p++) {
        const fx = (x + 0.5) / RS - 0.5;
        const c0 = fx < 0 ? 0 : Math.min(GW - 1, fx | 0), c1 = Math.min(GW - 1, c0 + 1), tx = clamp(fx - c0, 0, 1);
        const a = r0 * GW + c0, b = r0 * GW + c1, cc = r1 * GW + c0, dd = r1 * GW + c1;
        const h = (Hs[a] * (1 - tx) + Hs[b] * tx) * (1 - ty) + (Hs[cc] * (1 - tx) + Hs[dd] * tx) * ty;
        const s = (shade[a] * (1 - tx) + shade[b] * tx) * (1 - ty) + (shade[cc] * (1 - tx) + shade[dd] * tx) * ty;
        const w = (water[a] * (1 - tx) + water[b] * tx) * (1 - ty) + (water[cc] * (1 - tx) + water[dd] * tx) * ty;
        const hi = h <= 0 ? 0 : h >= MAXH ? MAXH : h | 0;
        let R = lut[hi * 3], G = lut[hi * 3 + 1], B = lut[hi * 3 + 2];
        if (h < LAKE) { // frozen lake: cracks in the ice
          const k = cracks[p] * 0.55;
          R -= 90 * k; G -= 60 * k; B -= 30 * k;
        }
        if (w > 0.4) { // meltwater: open water on top
          const k = Math.min(0.85, (w - 0.4) / 3);
          R += (48 - R) * k; G += (128 + shim * 80 - G) * k; B += (205 - B) * k;
        }
        const ss = h < LAKE ? 0.75 + s * 0.25 : s; // lakes are flat
        d[p * 4] = R * ss; d[p * 4 + 1] = G * ss; d[p * 4 + 2] = B * Math.min(1.1, ss * 1.04 + 0.04);
        d[p * 4 + 3] = 255;
      }
    }
    this.sg.putImageData(this.img, 0, 0);
    const g = this.cg;
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(this.small, 0, 0, this.W, this.H);
    this._contours(g);
    this._growTrees(g, 1 / SIM_HZ * (this.lite ? 2 : 1));
  }

  _contours(g) {
    const { GW, GH, Hs, cw, ch } = this;
    const minor = new Path2D(), major = new Path2D(), shore = new Path2D();
    const step = this.lite ? CONTOUR * 1.5 : CONTOUR;
    for (let r = 0; r < GH - 1; r++) {
      for (let c = 0; c < GW - 1; c++) {
        const i = r * GW + c;
        const a = Hs[i], b = Hs[i + 1], d = Hs[i + GW + 1], e = Hs[i + GW];
        const lo = Math.min(a, b, d, e), hi = Math.max(a, b, d, e);
        if (hi - lo < 0.01) continue;
        const x0 = (c + 0.5) * cw, y0 = (r + 0.5) * ch;
        if (lo < LAKE && hi >= LAKE) march(shore, LAKE, a, b, d, e, x0, y0, cw, ch);
        for (let lv = Math.ceil(Math.max(lo, 12) / step) * step; lv <= hi; lv += step) {
          march(lv % (step * 5) === 0 ? major : minor, lv, a, b, d, e, x0, y0, cw, ch);
        }
      }
    }
    g.lineCap = 'round';
    g.strokeStyle = 'rgba(225,245,255,0.75)';
    g.lineWidth = 2.2;
    g.stroke(shore);
    g.strokeStyle = 'rgba(22,40,66,0.34)';
    g.lineWidth = 1.3;
    g.stroke(minor);
    g.strokeStyle = 'rgba(16,30,52,0.6)';
    g.lineWidth = 2.6;
    g.stroke(major);
  }

  // trees live on their own layer, redrawn only while some are growing / dying (a few times a second)
  _growTrees(g, dt) {
    const { Hs, water, treeSpr, GW } = this;
    let dirty = false;
    for (const t of this.trees) {
      const i = t.i, h = Hs[i];
      const sl = Math.abs(Hs[Math.min(i + 1, this.n - 1)] - Hs[Math.max(0, i - 1)]) + Math.abs(Hs[Math.min(i + GW, this.n - 1)] - Hs[Math.max(0, i - GW)]);
      const ok = t.k < 0.72 && h > FOREST0 + 3 && h < FOREST1 - 2 && sl < 26 && water[i] < 0.4; // clearings too
      const g0 = t.g;
      if (ok) { if (t.delay > 0) t.delay -= dt; else t.g = Math.min(1, t.g + dt * 0.45); }
      else { t.g = Math.max(0, t.g - dt * 2.5); if (t.g === 0) t.delay = Math.random() * 3; }
      if (t.g !== g0 && (t.g >= 0.05 || g0 >= 0.05)) dirty = true;
    }
    this._treeWait = (this._treeWait || 0) - dt;
    if (dirty && this._treeWait <= 0) {
      this._treeWait = this.lite ? 0.5 : 0.25;
      const tg = this.tl.g;
      tg.clearRect(0, 0, this.W, this.H);
      for (const t of this.trees) {
        if (t.g < 0.05) continue;
        const s = 22 * t.s * (0.3 + 0.7 * t.g);
        tg.globalAlpha = Math.min(1, t.g * 2);
        tg.drawImage(treeSpr, t.x - s / 2, t.y - s / 2, s, s);
      }
      tg.globalAlpha = 1;
    }
    g.drawImage(this.tl.c, 0, 0);
  }

  // terrain helpers for the little people (px in, mm / mm per px out)
  hAt(x, y) { return this.Hs[this._cellAt(x, y)]; }
  gradAt(x, y, out) {
    const { GW, Hs } = this;
    const i = this._cellAt(x, y), c = i % GW, r = (i - c) / GW;
    out.x = (Hs[c < GW - 1 ? i + 1 : i] - Hs[c > 0 ? i - 1 : i]) / (2 * this.cw);
    out.y = (Hs[r < this.GH - 1 ? i + GW : i] - Hs[r > 0 ? i - GW : i]) / (2 * this.ch);
    return out;
  }

  // ---------------------------------------------------------------- particles & characters

  _pourFlakes(h, dt, k) {
    let want = (this.lite ? 60 : 140) * dt * k;
    if (want < 1 && Math.random() < want) want = 1;
    for (const f of this.flakes) {
      if (want < 1) break;
      if (f.on) continue;
      want--;
      const a = Math.random() * 6.283, rr = Math.random() * 26;
      f.on = true;
      f.x = h.x + Math.cos(a) * rr; f.y = h.y + Math.sin(a) * rr;
      const v = 10 + Math.random() * 40;
      f.vx = Math.cos(a) * v; f.vy = Math.sin(a) * v;
      f.z = 1; f.vz = -(1.4 + Math.random() * 1.2); f.s = 2 + Math.random() * 2.5;
    }
  }

  _updateFlakes(dt) {
    for (const f of this.flakes) {
      if (!f.on) continue;
      f.x += f.vx * dt; f.y += f.vy * dt;
      f.vx *= 1 - dt * 2; f.vy *= 1 - dt * 2;
      if (f.vz > 0) { f.z += f.vz * dt; f.vz -= dt * 6; } // spray: up then down
      else f.z += f.vz * dt;
      if (f.z <= 0) f.on = false;
    }
  }

  _updateDrops(dt) {
    const { GW, water, flowX, flowY } = this;
    // spawn on cells with running water
    let spawn = this.lite ? 4 : 9;
    for (let tries = 0; tries < 40 && spawn > 0; tries++) {
      const i = (Math.random() * this.n) | 0;
      if (water[i] < 0.3 || Math.abs(flowX[i]) + Math.abs(flowY[i]) < 0.02) continue;
      for (const d of this.drops) {
        if (d.on) continue;
        const c = i % GW, r = (i - c) / GW;
        d.on = true; d.x = d.px = (c + Math.random()) * this.cw; d.y = d.py = (r + Math.random()) * this.ch; d.life = 1.2 + Math.random();
        spawn--;
        break;
      }
    }
    for (const d of this.drops) {
      if (!d.on) continue;
      d.life -= dt;
      const i = this._cellAt(d.x, d.y);
      const fx = flowX[i], fy = flowY[i], m = Math.hypot(fx, fy);
      if (d.life <= 0 || water[i] < 0.05 || m < 0.004) { d.on = false; continue; }
      const sp = clamp(30 + m * 900, 30, 170);
      d.px = d.x; d.py = d.y;
      d.x += (fx / m) * sp * dt; d.y += (fy / m) * sp * dt;
    }
  }

  _updateSkiers(dt) {
    const max = this.lite ? 3 : 6;
    this._skiT = (this._skiT || 0) - dt;
    const g = this._g || (this._g = { x: 0, y: 0 });
    if (this._skiT <= 0 && this.skiers.length < max) {
      this._skiT = 1.5 + Math.random() * 2;
      const tall = this.peaks.filter((p) => p.h > 52 && p.age > 1);
      if (tall.length) {
        const p = tall[(Math.random() * tall.length) | 0];
        const a = Math.random() * 6.283;
        this.skiers.push({ x: p.x + Math.cos(a) * 14, y: p.y + Math.sin(a) * 14, hd: a, t: Math.random() * 6, a: 0, out: false, trail: [], img: (Math.random() * 4) | 0, board: Math.random() < 0.25, sp: 0 });
      }
    }
    for (let k = this.skiers.length - 1; k >= 0; k--) {
      const s = this.skiers[k];
      s.t += dt;
      this.gradAt(s.x, s.y, g);
      const slope = Math.hypot(g.x, g.y); // mm per px
      const h = this.hAt(s.x, s.y);
      if (slope < 0.05 || h < LAKE + 6 || s.t > 40 || s.x < 0 || s.y < 0 || s.x > this.W || s.y > this.H) s.out = true;
      s.a = s.out ? s.a - dt * 1.5 : Math.min(1, s.a + dt * 3);
      if (s.out && s.a <= 0) { this.skiers.splice(k, 1); continue; }
      if (!s.out) {
        const down = Math.atan2(-g.y, -g.x) + Math.sin(s.t * 2.6) * 0.75; // carve turns down the fall line
        let dh = down - s.hd;
        while (dh > Math.PI) dh -= 2 * Math.PI;
        while (dh < -Math.PI) dh += 2 * Math.PI;
        s.hd += dh * Math.min(1, dt * 5);
        s.sp += (clamp(30 + slope * 110, 30, 150) - s.sp) * Math.min(1, dt * 2);
      } else s.sp *= 1 - dt * 2;
      s.x += Math.cos(s.hd) * s.sp * dt;
      s.y += Math.sin(s.hd) * s.sp * dt;
      const last = s.trail[s.trail.length - 1];
      if (!last || Math.hypot(last.x - s.x, last.y - s.y) > 6) {
        if (s.trail.length >= 70) { const o = s.trail.shift(); o.x = s.x; o.y = s.y; s.trail.push(o); }
        else s.trail.push({ x: s.x, y: s.y });
      }
    }
  }

  _updateSkaters(dt) {
    const max = this.lite ? 2 : 4;
    this._skateT = (this._skateT || 0) - dt;
    if (this._skateT <= 0 && this.skaters.length < max) {
      this._skateT = 2 + Math.random() * 2;
      for (let tries = 0; tries < 30; tries++) {
        const x = 60 + Math.random() * (this.W - 120), y = 60 + Math.random() * (this.H - 120);
        if (this._iceAt(x, y) && this._iceAt(x + 40, y) && this._iceAt(x - 40, y) && this._iceAt(x, y + 40) && this._iceAt(x, y - 40)) {
          const pen = Math.random() < 0.5;
          this.skaters.push({ x, y, hd: Math.random() * 6.283, sp: pen ? 26 : 55, pen, t: Math.random() * 9, a: 0, out: false, img: pen ? 'penguin' : Math.random() < 0.5 ? 'skater-1' : 'skater-2', life: 25 + Math.random() * 30 });
          break;
        }
      }
    }
    for (let k = this.skaters.length - 1; k >= 0; k--) {
      const s = this.skaters[k];
      s.t += dt;
      s.life -= dt;
      if (!this._iceAt(s.x, s.y) || s.life < 0) s.out = true;
      s.a = s.out ? s.a - dt * 1.5 : Math.min(1, s.a + dt * 2);
      if (s.out && s.a <= 0) { this.skaters.splice(k, 1); continue; }
      s.hd += Math.sin(s.t * (s.pen ? 0.9 : 0.6)) * dt * (s.pen ? 1.2 : 0.9);
      const nx = s.x + Math.cos(s.hd) * 30, ny = s.y + Math.sin(s.hd) * 30;
      if (!this._iceAt(nx, ny)) s.hd += dt * 4; // turn away from the shore
      s.x += Math.cos(s.hd) * s.sp * dt;
      s.y += Math.sin(s.hd) * s.sp * dt;
    }
  }

  _iceAt(x, y) {
    if (x < 0 || y < 0 || x >= this.W || y >= this.H) return false;
    const i = this._cellAt(x, y);
    return this.Hs[i] < LAKE - 1 && this.water[i] < 0.3;
  }

  // ---------------------------------------------------------------- render

  render(ctx) {
    const { W, H } = this;
    const t = this.time;
    ctx.drawImage(this.cache, 0, 0);

    // summit glow (soft, additive, pulses with music)
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const glow = glowSprite('150,200,255', 128);
    for (const p of this.peaks) {
      const k = clamp((p.h - 60) / 80, 0, 1) * Math.min(1, p.age);
      if (k <= 0) continue;
      const s = 90 + k * 90 + (groove.on ? groove.bass * 50 : 0);
      ctx.globalAlpha = 0.18 + 0.12 * k + 0.05 * Math.sin(t * 2 + p.x);
      ctx.drawImage(glow, p.x - s / 2, p.y - s / 2, s, s);
    }
    ctx.restore();

    // meltwater sparkles
    ctx.save();
    ctx.fillStyle = groove.on ? `rgba(220,245,255,${0.6 + groove.bass * 0.4})` : 'rgba(205,238,255,0.75)';
    ctx.beginPath();
    for (const d of this.drops) {
      if (!d.on) continue;
      ctx.rect(d.x - 1.5, d.y - 1.5, 3, 3);
    }
    ctx.fill();
    ctx.restore();

    this._renderLift(ctx);

    // ski tracks + skiers
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const s of this.skiers) {
      if (s.trail.length < 2) continue;
      ctx.globalAlpha = 0.5 * s.a;
      ctx.strokeStyle = 'rgba(80,100,135,0.9)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(s.trail[0].x, s.trail[0].y);
      for (let i = 1; i < s.trail.length; i++) ctx.lineTo(s.trail[i].x, s.trail[i].y);
      ctx.lineTo(s.x, s.y);
      ctx.stroke();
    }
    ctx.restore();
    for (const s of this.skiers) {
      const img = s.board ? this.spr['skier-2'] : this.skierImgs[s.img] || this.spr['skier-1'];
      if (!drawCharacter(ctx, img, s.x, s.y, 30, s.hd, { alpha: s.a, shadow: 0.35, lean: Math.sin(s.t * 2.6) * 0.25 })) {
        ctx.fillStyle = '#d33'; ctx.fillRect(s.x - 3, s.y - 3, 6, 6);
      }
    }
    for (const s of this.skaters) {
      drawCharacter(ctx, this.spr[s.img], s.x, s.y, s.pen ? 26 : 30, s.hd, { alpha: s.a, shadow: 0.3, bob: Math.sin(s.t * 6), lean: s.pen ? Math.sin(s.t * 7) * 0.2 : 0 });
    }

    // gentle snowfall
    this.snowfall.render(ctx, groove.on ? 0.45 + groove.bass * 0.4 : 0.55);

    // snow pouring from hovering hands / poof spray
    // (each flake gets a faint blue shadow on the ground so it reads on white snow)
    ctx.save();
    ctx.fillStyle = 'rgba(40,70,120,0.28)';
    ctx.beginPath();
    for (const f of this.flakes) {
      if (!f.on) continue;
      const s = f.s * 1.2;
      ctx.rect(f.x - s / 2 + 2, f.y - s / 2 + 3, s, s);
    }
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.97)';
    ctx.beginPath();
    for (const f of this.flakes) {
      if (!f.on) continue;
      const s = f.s * (1 + f.z * 1.6);
      ctx.rect(f.x - s / 2 + f.z * 6, f.y - s / 2 - f.z * 10, s, s);
    }
    ctx.fill();
    ctx.restore();
    for (const p of this.poofs) {
      const k = p.t / 0.8;
      ctx.strokeStyle = `rgba(70,110,170,${(1 - k) * 0.6})`;
      ctx.lineWidth = 6 * (1 - k) + 1;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 30 + k * 110, 0, 6.283);
      ctx.stroke();
    }

    // hands: a little snow cloud over hovering hands, a ring under touching fingers
    const cloud = glowSprite('255,255,255', 96);
    for (let q = 0; q < this.hands.list.length + this.hands.fading.length; q++) {
      const h = q < this.hands.list.length ? this.hands.list[q] : this.hands.fading[q - this.hands.list.length];
      if (h.static) continue;
      if (h.hover > 0.02) {
        ctx.globalAlpha = h.hover * 0.55;
        const s = 110 + Math.sin(t * 3 + h.id) * 8;
        ctx.drawImage(cloud, h.x - s / 2, h.y - s / 2, s, s);
        ctx.globalAlpha = 1;
        // where the snow will land
        ctx.strokeStyle = `rgba(50,95,160,${h.hover * 0.45})`;
        ctx.lineWidth = 2;
        ctx.setLineDash(DASH);
        ctx.lineDashOffset = -t * 20;
        ctx.beginPath();
        ctx.arc(h.x, h.y, 58, 0, 6.283);
        ctx.stroke();
        ctx.setLineDash(NO_DASH);
      }
      if (h.press > 0.02) {
        ctx.strokeStyle = `rgba(40,80,140,${h.press * 0.7})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(h.x, h.y, 26, 0, 6.283);
        ctx.stroke();
      }
    }

    this._renderLabels(ctx);
    this._renderChips(ctx);
    if (this.hint > 0) {
      const a = Math.min(1, this.hint, Math.max(0, (7 - this.hint) * 2)); // after the app's own title toast
      ctx.save();
      ctx.globalAlpha = a;
      const msg = 'Hover to let it snow · drag a finger to carve a river · set cups down for mountains';
      banner(ctx, W / 2, H / 2 + 210, msg, { tone: 'info', size: 24, maxW: W - 600 });
      ctx.translate(W / 2, H / 2 - 210);
      ctx.rotate(Math.PI);
      banner(ctx, 0, 0, msg, { tone: 'info', size: 24, maxW: W - 600 });
      ctx.restore();
    }
  }

  _renderLift(ctx) {
    const L = this.lift;
    if (!L) return;
    L.a = L.fade ? Math.max(0, L.a - 0.03) : Math.min(1, L.a + 0.02);
    if (L.fade && L.a <= 0) { this.lift = null; return; }
    const dx = L.tx - L.bx, dy = L.ty - L.by, len = Math.hypot(dx, dy), ux = dx / len, uy = dy / len;
    const nx = -uy * 7, ny = ux * 7;
    ctx.save();
    ctx.globalAlpha = L.a;
    ctx.strokeStyle = 'rgba(30,34,44,0.85)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(L.bx + nx, L.by + ny); ctx.lineTo(L.tx + nx, L.ty + ny);
    ctx.moveTo(L.bx - nx, L.by - ny); ctx.lineTo(L.tx - nx, L.ty - ny);
    ctx.stroke();
    ctx.fillStyle = '#2a2f3a';
    for (let d = 0; d <= len; d += 55) ctx.fillRect(L.bx + ux * d - 4, L.by + uy * d - 4, 8, 8);
    // chairs: up one side, down the other
    const gap = 34, off = (L.t * 22) % gap;
    ctx.fillStyle = '#c0392b';
    for (let d = off; d < len; d += gap) {
      ctx.fillRect(L.bx + ux * d + nx - 3, L.by + uy * d + ny - 3, 6, 6);
      const e = len - d;
      ctx.fillRect(L.bx + ux * e - nx - 3, L.by + uy * e - ny - 3, 6, 6);
    }
    // cabin with warm windows at the bottom
    const cs = 46;
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(this.cabinSpr, L.bx - cs / 2 - ux * 22, L.by - cs / 2 - uy * 22, cs, cs);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = L.a * (0.55 + 0.15 * Math.sin(this.time * 3));
    const gs = 90;
    ctx.drawImage(glowSprite('255,190,110', 96), L.bx - ux * 22 - gs / 2, L.by - uy * 22 - gs / 2, gs, gs);
    ctx.restore();
  }

  _renderLabels(ctx) {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    let shown = 0;
    for (const p of this.peaks) {
      const a = clamp((p.age - 1.2) * 1.5, 0, 1);
      if (a <= 0) continue;
      // the highest peaks come first; skip a label that would sit on top of one already drawn
      let clash = false;
      for (let k = 0; k < shown; k++) { const q = this._lbl[k]; if (Math.abs(q.x - p.x) < 260 && Math.abs(q.y - p.y) < 90) clash = true; }
      if (clash) continue;
      this._lbl[shown++] = p;
      const ft = Math.round((p.h * 95) / 10) * 10; // a lone cup on the meadow ~ a Colorado fourteener
      const txt = `${p.name} — ${ft.toLocaleString('en-US')} ft`;
      ctx.globalAlpha = a;
      // summit marker
      ctx.fillStyle = 'rgba(20,30,50,0.9)';
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - 7); ctx.lineTo(p.x + 7, p.y + 5); ctx.lineTo(p.x - 7, p.y + 5); ctx.closePath();
      ctx.fill();
      // one copy for each long side
      for (let side = 0; side < 2; side++) {
        ctx.save();
        ctx.translate(p.x, p.y);
        if (side) ctx.rotate(Math.PI);
        ctx.font = font(19, 800);
        ctx.lineWidth = 5;
        ctx.strokeStyle = 'rgba(12,22,40,0.8)';
        ctx.strokeText(txt, 0, 30);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(txt, 0, 30);
        ctx.restore();
      }
    }
    ctx.restore();
  }

  _renderChips(ctx) {
    const melting = this.melt > 0;
    for (const c of this.chips) {
      ctx.save();
      ctx.translate(c.x + c.w / 2, c.y + c.h / 2);
      ctx.rotate(c.rot);
      chip(ctx, -c.w / 2, -c.h / 2, c.w, c.h, { label: melting ? 'Melting…' : 'Melt', sub: melting ? '' : 'start over', icon: '☀', state: melting ? 'on' : 'idle', press: c.press, hover: c.hov, solid: true });
      ctx.restore();
    }
  }

  destroy() {
    this.last.clear();
  }
}

// ---------------------------------------------------------------- helpers

function relaxPair(snow, obj, i, j, talus) {
  const d = snow[i] + obj[i] - snow[j] - obj[j];
  if (d > talus) {
    const m = Math.min((d - talus) * 0.3, snow[i]);
    snow[i] -= m; snow[j] += m;
  } else if (d < -talus) {
    const m = Math.min((-d - talus) * 0.3, snow[j]);
    snow[j] -= m; snow[i] += m;
  }
}

// two-pass chamfer "dilation": every cell at least (neighbour - slope * distance)
function chamfer(a, GW, GH, s) {
  const sd = s * 1.4142;
  for (let r = 0; r < GH; r++) {
    for (let c = 0; c < GW; c++) {
      const i = r * GW + c;
      let v = a[i];
      if (c > 0 && a[i - 1] - s > v) v = a[i - 1] - s;
      if (r > 0) {
        if (a[i - GW] - s > v) v = a[i - GW] - s;
        if (c > 0 && a[i - GW - 1] - sd > v) v = a[i - GW - 1] - sd;
        if (c < GW - 1 && a[i - GW + 1] - sd > v) v = a[i - GW + 1] - sd;
      }
      a[i] = v;
    }
  }
  for (let r = GH - 1; r >= 0; r--) {
    for (let c = GW - 1; c >= 0; c--) {
      const i = r * GW + c;
      let v = a[i];
      if (c < GW - 1 && a[i + 1] - s > v) v = a[i + 1] - s;
      if (r < GH - 1) {
        if (a[i + GW] - s > v) v = a[i + GW] - s;
        if (c < GW - 1 && a[i + GW + 1] - sd > v) v = a[i + GW + 1] - sd;
        if (c > 0 && a[i + GW - 1] - sd > v) v = a[i + GW - 1] - sd;
      }
      a[i] = v;
    }
  }
}

// separable 1-2-1 blur in place (tmp: scratch of the same size)
function blur(a, tmp, GW, GH) {
  for (let r = 0; r < GH; r++) {
    const o = r * GW;
    for (let c = 0; c < GW; c++) {
      const l = a[o + (c > 0 ? c - 1 : c)], m = a[o + c], rr = a[o + (c < GW - 1 ? c + 1 : c)];
      tmp[o + c] = (l + 2 * m + rr) * 0.25;
    }
  }
  for (let r = 0; r < GH; r++) {
    for (let c = 0; c < GW; c++) {
      const u = tmp[(r > 0 ? r - 1 : r) * GW + c], m = tmp[r * GW + c], d = tmp[(r < GH - 1 ? r + 1 : r) * GW + c];
      a[r * GW + c] = (u + 2 * m + d) * 0.25;
    }
  }
}

// marching squares for one cell / level: corners a (top-left), b (top-right), d (bottom-right), e (bottom-left)
// edges: 0 top, 1 right, 2 bottom, 3 left. No allocation (runs for thousands of cells per rebuild).
const SEGS = [null, [3, 2], [2, 1], [3, 1], [0, 1], null, [0, 2], [3, 0], [3, 0], [0, 2], null, [0, 1], [3, 1], [2, 1], [3, 2]];
const SADDLE5 = [3, 0, 2, 1], SADDLE10 = [0, 1, 3, 2];
let ex = 0, ey = 0;
function edgePt(k, lv, a, b, d, e, x0, y0, cw, ch) {
  if (k === 0) { ex = x0 + cw * (lv - a) / (b - a); ey = y0; }
  else if (k === 1) { ex = x0 + cw; ey = y0 + ch * (lv - b) / (d - b); }
  else if (k === 2) { ex = x0 + cw * (lv - e) / (d - e); ey = y0 + ch; }
  else { ex = x0; ey = y0 + ch * (lv - a) / (e - a); }
}
function march(path, lv, a, b, d, e, x0, y0, cw, ch) {
  const idx = (a >= lv ? 8 : 0) | (b >= lv ? 4 : 0) | (d >= lv ? 2 : 0) | (e >= lv ? 1 : 0);
  if (idx === 0 || idx === 15) return;
  if (idx === 5 || idx === 10) { // saddle: two segments
    const pairs = idx === 5 ? SADDLE5 : SADDLE10;
    for (let k = 0; k < 4; k += 2) {
      edgePt(pairs[k], lv, a, b, d, e, x0, y0, cw, ch); path.moveTo(ex, ey);
      edgePt(pairs[k + 1], lv, a, b, d, e, x0, y0, cw, ch); path.lineTo(ex, ey);
    }
    return;
  }
  const sg = SEGS[idx];
  edgePt(sg[0], lv, a, b, d, e, x0, y0, cw, ch); path.moveTo(ex, ey);
  edgePt(sg[1], lv, a, b, d, e, x0, y0, cw, ch); path.lineTo(ex, ey);
}

// top-down snowy pine (cached sprite)
function makePine() {
  const S = 64, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const sh = g.createRadialGradient(S * 0.56, S * 0.6, 0, S * 0.56, S * 0.6, S * 0.48);
  sh.addColorStop(0, 'rgba(10,25,40,0.45)');
  sh.addColorStop(1, 'rgba(10,25,40,0)');
  g.fillStyle = sh;
  g.fillRect(0, 0, S, S);
  const layers = [[0.42, '#1f4a35'], [0.32, '#2a5e43'], [0.21, '#357553'], [0.1, '#4a8c66']];
  for (const [r, col] of layers) {
    g.fillStyle = col;
    g.beginPath();
    const n = 9;
    for (let k = 0; k <= n * 2; k++) {
      const a = (k / (n * 2)) * Math.PI * 2, rr = (k % 2 ? 0.7 : 1) * r * S;
      const x = S / 2 + Math.cos(a) * rr, y = S / 2 + Math.sin(a) * rr;
      if (k) g.lineTo(x, y); else g.moveTo(x, y);
    }
    g.fill();
  }
  // snow on the branches (lit from the top-left)
  g.fillStyle = 'rgba(255,255,255,0.85)';
  const rng = seeded(5);
  for (let k = 0; k < 16; k++) {
    const a = Math.PI * 1.25 + (rng() - 0.5) * 2.2, rr = (0.08 + rng() * 0.3) * S;
    g.beginPath();
    g.arc(S / 2 + Math.cos(a) * rr, S / 2 + Math.sin(a) * rr, 1.5 + rng() * 2.2, 0, 6.283);
    g.fill();
  }
  return c;
}

// top-down log cabin: snowy roof, warm windows, smoke-free
function makeCabin() {
  const S = 64, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(10,20,35,0.4)';
  g.fillRect(S * 0.2, S * 0.26, S * 0.66, S * 0.56);
  g.fillStyle = '#6b4a2e';
  g.fillRect(S * 0.16, S * 0.2, S * 0.64, S * 0.56);
  g.fillStyle = '#f4f8ff';
  g.fillRect(S * 0.12, S * 0.16, S * 0.72, S * 0.28);
  g.fillStyle = '#dfe8f5';
  g.fillRect(S * 0.12, S * 0.44, S * 0.72, S * 0.28);
  g.strokeStyle = 'rgba(80,100,130,0.6)';
  g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(S * 0.12, S * 0.44); g.lineTo(S * 0.84, S * 0.44); g.stroke();
  g.fillStyle = '#ffcf7a';
  for (const [x, y] of [[0.14, 0.78], [0.36, 0.78], [0.58, 0.78]]) g.fillRect(S * x + 2, S * y, 9, 6);
  g.fillStyle = '#7a3b2a';
  g.fillRect(S * 0.66, S * 0.22, 7, 7); // chimney
  return c;
}
