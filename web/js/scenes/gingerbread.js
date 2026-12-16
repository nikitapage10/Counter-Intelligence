// GINGERBREAD BAKERY (build scene)
// A flour-dusted bakery counter with a big gingerbread house in the middle, modelled as a real lit
// 3D height field (xmas-common Relief): a gable roof with piped shingles and a chimney. Guests DECORATE
// it: a hovering hand holds a piping bag of its own icing colour (a bead of icing glistens at the
// star nozzle, right where it will pipe); touching pipes raised 3D royal icing, holding still squeezes out
// a dollop topped with a glossy gumdrop, and moving hands scatter sprinkles. Decorations stay (they
// slowly clean up only after a long quiet spell). Cups become steel cookie cutters; lift one and a
// iced cookie is left behind. Little gingerbread people scurry around and run from hands.
// Music: the gingerbread people hop on beats, the chimney puffs, sprinkles burst on drops.

import { Sparkles, clamp, rand, textBothSides, loadImage, makeNoise } from '../fx.js';
import { sfx } from '../sfx.js';
import { Relief, proj, shadowSprite, beatOf, makeCanvas, sphereSprite } from './xmas-common.js';
import { Hands } from './hands.js';

const CELL = 4;
const HOUSE = { x: 960, y: 491, hw: 330, hh: 175, eave: 34, ridge: 112 };
const CHIMNEY = { x: 1150, y: 410, r: 38, top: 205 };
const DOUGH = [168, 98, 46];
const COOKIE = [196, 128, 62];
const WHITE = [250, 248, 242];
const ICING = [[250, 248, 242], [255, 140, 185], [120, 225, 190], [235, 50, 60], [255, 220, 90], [120, 190, 255]];
const GUMDROPS = [[235, 40, 60], [40, 190, 90], [255, 200, 40], [150, 70, 220], [255, 120, 30], [40, 150, 255]];
const SPRINKLES = ['#ff4d6d', '#ffd23f', '#3bceac', '#7b61ff', '#ffffff', '#ff8c42', '#4cc9f0'];
const SHAPES = ['star', 'heart', 'tree', 'man'];
const IDLE_CLEAN = 120; // seconds without touches before decorations slowly clean up

export default class GingerbreadScene {
  static id = 'gingerbread';
  static cupArt = true;
  static title = 'Gingerbread Bakery';
  static kind = 'ambient';
  static backdrop = { image: 'bg-bakery.jpg', fx: 'still', snow: 0, veil: 0.22, atmos: [0.22, 0.13, 0.06], dim: 0.85, vignette: 0.6 };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.ownSounds = true;
    this.relief = new Relief(this.W, this.H, CELL, { maxH: 240, ambient: 0.38, sparkle: 0.25, shadow: 0.7 });
    const n = this.relief.h.length;
    this.base = new Float32Array(n);
    this.baseCol = new Uint8Array(n * 4);
    this.ice = new Float32Array(n);
    this.sprinkles = makeCanvas(this.W, this.H);
    this.sg = this.sprinkles.getContext('2d');
    this.gman = loadImage('gingerbread-man.png');
    this.fx = new Sparkles();
    this.maskC = makeCanvas(260, 260);
    this.maskG = this.maskC.getContext('2d', { willReadFrequently: true });
    this.reset();
  }

  destroy() { this.relief.dispose(); }

  reset() {
    this.time = 0;
    this.hands = new Hands();
    this.idle = 0;
    this.cookies = [];
    this.cutters = new Map();
    this.strokes = [];
    this.colourIdx = 0;
    this.shapeIdx = 0;
    this.smoke = [];
    this.flying = [];
    this.cool = {};
    this.ice.fill(0);
    this.sg.clearRect(0, 0, this.W, this.H);
    this._buildBase();
    this.people = Array.from({ length: 7 }, () => new GingerPerson(this));
  }

  // ------------------------------------------------------------------ the house (height field)
  _buildBase() {
    const r = this.relief, { gw, gh } = r, nz = makeNoise(5);
    this.base.fill(0);
    for (let gy = 0; gy < gh; gy++) {
      for (let gx = 0; gx < gw; gx++) {
        const i = gy * gw + gx, x = (gx + 0.5) * CELL, y = (gy + 0.5) * CELL;
        const dx = x - HOUSE.x, dy = y - HOUSE.y;
        let h = 0, col = DOUGH, gloss = 0.05;
        if (Math.abs(dx) < HOUSE.hw && Math.abs(dy) < HOUSE.hh) {
          const across = Math.abs(dy), along = dx;
          h = HOUSE.eave + HOUSE.ridge * (1 - across / HOUSE.hh);
          // round the very edge so the shadow and rim light read
          const edge = Math.min(HOUSE.hw - Math.abs(dx), HOUSE.hh - across);
          if (edge < 8) h *= 0.7 + 0.3 * (edge / 8);
          const bake = nz(gx / 6, gy / 6, 3);
          h += (bake - 0.5) * 2.5;
          const k = 0.88 + bake * 0.25;
          col = [DOUGH[0] * k, DOUGH[1] * k, DOUGH[2] * k];
          // piped scallop shingles in rows down each slope
          const v = across - 14;
          if (v > 0) {
            const row = Math.floor(v / 36), vv = v - row * 36;
            const off = row % 2 ? 24 : 0;
            const cx = Math.round((along - off) / 48) * 48 + off;
            const d = Math.hypot(along - cx, vv);
            if (Math.abs(d - 22) < 3.2 && vv >= 0) { h += 4.5 * (1 - Math.abs(d - 22) / 3.2); col = WHITE; gloss = 0.5; }
          }
          // ridge line and eave trim
          if (across < 9) { h += 6 * (1 - across / 9); col = WHITE; gloss = 0.5; }
          if (HOUSE.hh - across < 9 || HOUSE.hw - Math.abs(dx) < 9) {
            const e = Math.min(HOUSE.hh - across, HOUSE.hw - Math.abs(dx));
            h += 5 * Math.sin((e / 9) * Math.PI); col = WHITE; gloss = 0.5;
          }
        }
        // chimney: a rounded box sticking out of the roof
        const cdx = Math.abs(x - CHIMNEY.x), cdy = Math.abs(y - CHIMNEY.y);
        if (cdx < CHIMNEY.r && cdy < CHIMNEY.r) {
          const e = Math.min(CHIMNEY.r - cdx, CHIMNEY.r - cdy);
          h = CHIMNEY.top - (e < 6 ? (6 - e) * 1.5 : 0);
          col = e < 10 ? WHITE : [120, 60, 40];
          if (e > 18) { h -= 30; col = [30, 18, 14]; } // the flue
          gloss = e < 10 ? 0.5 : 0.05;
        }
        this.base[i] = h;
        const j = i * 4;
        this.baseCol[j] = col[0]; this.baseCol[j + 1] = col[1]; this.baseCol[j + 2] = col[2]; this.baseCol[j + 3] = gloss * 255;
      }
    }
    // dollops along the ridge
    for (let x = HOUSE.x - HOUSE.hw + 30; x < HOUSE.x + HOUSE.hw - 20; x += 46) this._domeBase(x, HOUSE.y, 11, 10, WHITE, 0.6);
    for (const c of this.cookies) this._stampCookie(c);
    for (let i = 0; i < this.base.length; i++) this.relief.h[i] = this.base[i] + this.ice[i];
    this.relief.col.set(this.baseCol);
    this.relief.touchAll();
  }

  _domeBase(px, py, rad, top, rgb, gloss) {
    const r = this.relief;
    r.each(px, py, rad, (i, d) => {
      const z = top * Math.sqrt(1 - d * d);
      this.base[i] += z;
      const j = i * 4;
      this.baseCol[j] = rgb[0]; this.baseCol[j + 1] = rgb[1]; this.baseCol[j + 2] = rgb[2]; this.baseCol[j + 3] = gloss * 255;
    });
  }

  inHouse(x, y, m = 0) { return Math.abs(x - HOUSE.x) < HOUSE.hw + m && Math.abs(y - HOUSE.y) < HOUSE.hh + m; }

  // ------------------------------------------------------------------ cookies (from cutters)
  _stampCookie(c) {
    const S = 260, g = this.maskG, r = this.relief;
    g.clearRect(0, 0, S, S);
    g.save();
    g.translate(S / 2, S / 2);
    g.rotate(c.rot);
    g.scale(c.size, c.size);
    const p = shapePath(c.shape);
    g.filter = 'blur(3px)';
    g.fillStyle = '#f00';
    g.fill(p);
    g.filter = 'none';
    g.strokeStyle = '#0f0';
    g.lineWidth = 7 / c.size;
    g.lineJoin = 'round';
    g.scale(0.82, 0.82);
    g.stroke(p);
    g.restore();
    const data = g.getImageData(0, 0, S, S).data;
    r.each(c.x, c.y, S / 2, (i, d, gx, gy) => {
      const lx = Math.floor((gx + 0.5) * CELL - c.x + S / 2), ly = Math.floor((gy + 0.5) * CELL - c.y + S / 2);
      if (lx < 0 || ly < 0 || lx >= S || ly >= S) return;
      const o = (ly * S + lx) * 4, fill = data[o] / 255, line = data[o + 1] / 255;
      if (fill < 0.02) return;
      const top = 13 * Math.min(1, fill * 1.6) + line * 5;
      const h = Math.max(this.base[i], (this.inHouse(c.x, c.y) ? this.base[i] : 0) + top);
      this.base[i] = h;
      const j = i * 4, col = line > 0.4 ? c.icing : COOKIE;
      const k = line > 0.4 ? 1 : 0.92 + Math.random() * 0.12;
      this.baseCol[j] = col[0] * k; this.baseCol[j + 1] = col[1] * k; this.baseCol[j + 2] = col[2] * k; this.baseCol[j + 3] = line > 0.4 ? 140 : 15;
    });
  }

  // ------------------------------------------------------------------ update
  update(dt, field) {
    this.time += dt;
    const { W, H } = this, r = this.relief, beat = beatOf(this.app);
    const touches = field.touches.map((t) => ({ x: t.x * W, y: t.y * H }));
    this.idle = touches.length ? 0 : this.idle + dt;
    (this.hands ||= new Hands()).update(dt, field, W, H);
    for (const h of this.hands.list) if (!h.col) h.col = ICING[this.colourIdx++ % ICING.length];

    // --- piping strokes: each touch blob continues the nearest stroke or starts a new one
    for (const s of this.strokes) s.seen = false;
    for (const t of touches) {
      if (this._nearCutter(t.x, t.y)) continue;
      let s = null, bd = 140;
      for (const o of this.strokes) { const d = Math.hypot(o.x - t.x, o.y - t.y); if (!o.seen && d < bd) { bd = d; s = o; } }
      if (!s) {
        const who = this.hands.nearest(t.x, t.y, 170);
        s = { x: t.x, y: t.y, col: who?.col || ICING[this.colourIdx++ % ICING.length], still: 0, run: 0, gum: false };
        this.strokes.push(s);
        this._sound('pop', t.x / W, { vol: 0.3, pitch: 1.3 }, 0.15);
        this.fx.burst(t.x, t.y, { count: 14, color: '255,250,240', speed: 160, size: 16, life: 0.6 });
      }
      s.seen = true;
      s.lost = 0;
      const dist = Math.hypot(t.x - s.x, t.y - s.y);
      const steps = Math.max(1, Math.ceil(dist / 5));
      for (let k = 1; k <= steps; k++) this._pipe(s.x + ((t.x - s.x) * k) / steps, s.y + ((t.y - s.y) * k) / steps, s.col, dist < 3 ? dt * 20 : 0);
      s.run += dist;
      s.still = dist < 4 ? s.still + dt : Math.max(0, s.still - dt * 2);
      if (s.still > 0.9 && !s.gum) {
        s.gum = true;
        this._gumdrop(t.x, t.y);
      }
      if (dist > 8) s.gum = false;
      if (s.run > 110) {
        s.run = 0;
        this._sprinkle(t.x, t.y, 10, 60);
        this._sound('sparkle', t.x / W, { vol: 0.18, pitch: 1.4 }, 0.5);
      }
      s.x = t.x;
      s.y = t.y;
    }
    this.strokes = this.strokes.filter((s) => s.seen || (s.lost = (s.lost || 0) + dt) < 0.25);

    // --- after a long quiet spell the bakers tidy up: icing and sprinkles fade away
    if (this.idle > IDLE_CLEAN) {
      this._cleanT = (this._cleanT || 0) + dt;
      if (this._cleanT > 0.25) {
        this._cleanT = 0;
        let any = false;
        for (let i = 0; i < this.ice.length; i++) {
          if (this.ice[i] <= 0) continue;
          any = true;
          this.ice[i] = this.ice[i] < 0.6 ? 0 : this.ice[i] * 0.93;
          r.h[i] = this.base[i] + this.ice[i];
          if (this.ice[i] === 0) { const j = i * 4; for (let q = 0; q < 4; q++) r.col[j + q] = this.baseCol[j + q]; }
        }
        if (any) r.touchAll();
        this.sg.globalCompositeOperation = 'destination-out';
        this.sg.fillStyle = 'rgba(0,0,0,0.05)';
        this.sg.fillRect(0, 0, W, H);
        this.sg.globalCompositeOperation = 'source-over';
      }
    }

    // --- cutters follow their cups
    for (const c of this.app.cups.cups) {
      const k = this.cutters.get(c.id);
      if (k) { k.x = c.x * W; k.y = c.y * H; }
    }
    for (const k of this.cutters.values()) { k.grow = Math.min(1, k.grow + dt * 4); k.rot += dt * 0.25; }

    // --- music
    if (beat.onBeat) {
      for (const p of this.people) p.hop = 1;
      this._puff(1 + beat.bass);
    }
    if (beat.drop) {
      this._sound('sparkle', 0.5, { vol: 0.6 }, 0.3);
      for (const p of this.people) p.hop = 1.8;
      for (let k = 0; k < 6; k++) this._sprinkleBurst(HOUSE.x + rand(-HOUSE.hw, HOUSE.hw) * 0.8, HOUSE.y + rand(-HOUSE.hh, HOUSE.hh) * 0.6);
      this.app.backdrop.splash(0.5, 0.5, 1.5, 3);
    }

    // --- chimney smoke: a lazy puff every so often
    this._smokeT = (this._smokeT || 0) - dt;
    if (this._smokeT <= 0) { this._smokeT = rand(0.35, 0.7); this._puff(0.6); }
    for (const p of this.smoke) { p.z += p.vz * dt; p.x += p.vx * dt + Math.sin(this.time + p.w) * 6 * dt; p.y += p.vy * dt; p.life -= dt; p.s += dt * 26; }
    this.smoke = this.smoke.filter((p) => p.life > 0);

    // --- sprinkles in flight (3D arcs that land in the sprinkle layer)
    for (const f of this.flying) {
      f.vz -= 900 * dt;
      f.x += f.vx * dt; f.y += f.vy * dt; f.z += f.vz * dt; f.rot += f.spin * dt;
      const ground = r.heightAt(f.x, f.y);
      if (f.z <= ground) { f.dead = true; this._landSprinkle(f); }
    }
    this.flying = this.flying.filter((f) => !f.dead);

    const hands = touches.concat(field.hovers.map((t) => ({ x: t.x * W, y: t.y * H })));
    for (const p of this.people) p.update(dt, hands, touches);
    this.fx.update(dt);
  }

  _sound(name, x, opts, cool) {
    if ((this.cool[name] || 0) > this.time) return;
    this.cool[name] = this.time + cool;
    sfx.play(name, { x, ...opts });
  }

  _nearCutter(x, y) {
    for (const k of this.cutters.values()) if (Math.hypot(k.x - x, k.y - y) < 95) return true;
    return false;
  }

  // Squeeze icing at (x, y): a raised tube that builds up into a dollop if you hold still.
  _pipe(x, y, col, hold) {
    const r = this.relief, cap = 30;
    r.each(x, y, 15, (i, d) => {
      const w = Math.sqrt(Math.max(0, 1 - d * d));
      const v = hold ? this.ice[i] + hold * w : Math.max(this.ice[i] + 0.4 * w, 9 * w);
      if (v <= this.ice[i]) return;
      this.ice[i] = Math.min(cap, v);
      r.h[i] = this.base[i] + this.ice[i];
      if (w > 0.3) r.setColour(i, col, 0.9, 0.65);
    });
  }

  _gumdrop(x, y) {
    const r = this.relief, col = GUMDROPS[Math.floor(Math.random() * GUMDROPS.length)];
    const b0 = r.heightAt(x, y);
    r.each(x, y, 27, (i, d) => {
      const z = b0 + 30 * Math.sqrt(1 - d * d);
      if (z > r.h[i]) { this.ice[i] = z - this.base[i]; r.h[i] = z; r.setColour(i, col, 1, 0.95); }
    });
    this._sound('plunk', x / this.W, { vol: 0.45, pitch: 1.3 }, 0.1);
    this.fx.burst(x, y, { count: 18, color: col.join(','), speed: 200, size: 18, life: 0.7 });
  }

  _sprinkle(x, y, n, spread) {
    for (let k = 0; k < n; k++) {
      const a = rand(0, 6.28), v = rand(20, spread * 2.5);
      this.flying.push({ x, y, z: rand(20, 60), vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rand(100, 260), rot: rand(0, 6.28), spin: rand(-12, 12), c: SPRINKLES[Math.floor(Math.random() * SPRINKLES.length)] });
    }
  }

  _sprinkleBurst(x, y) {
    for (let k = 0; k < 40; k++) {
      const a = rand(0, 6.28), v = rand(100, 520);
      this.flying.push({ x, y, z: 150, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rand(250, 600), rot: rand(0, 6.28), spin: rand(-12, 12), c: SPRINKLES[Math.floor(Math.random() * SPRINKLES.length)] });
    }
  }

  _landSprinkle(f) {
    const g = this.sg;
    g.save();
    g.translate(f.x, f.y);
    g.rotate(f.rot);
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(-5, -1, 12, 6);
    g.fillStyle = f.c;
    g.fillRect(-6, -2.5, 12, 5);
    g.fillStyle = 'rgba(255,255,255,0.45)';
    g.fillRect(-5, -2, 10, 1.5);
    g.restore();
  }

  _puff(k) {
    for (let i = 0; i < 2; i++) this.smoke.push({ x: CHIMNEY.x + rand(-8, 8), y: CHIMNEY.y + rand(-8, 8), z: CHIMNEY.top, vz: rand(60, 110) * k, vx: rand(10, 40), vy: rand(-20, 10), s: rand(26, 40) * Math.sqrt(k), life: rand(2.2, 3.2), max: 3.2, w: rand(0, 6) });
  }

  onEvent(name, e) {
    const { W, H } = this, x = (e.x ?? 0.5) * W, y = (e.y ?? 0.5) * H;
    if (name === 'cupAdded') {
      this.cutters.set(e.id, { x, y, shape: SHAPES[this.shapeIdx++ % SHAPES.length], rot: rand(-0.3, 0.3), grow: 0 });
      sfx.play('clink', { x: e.x, vol: 0.5, pitch: 1.4 });
    } else if (name === 'cupRemoved') {
      const k = this.cutters.get(e.id);
      if (!k) return;
      this.cutters.delete(e.id);
      const c = { x: k.x, y: k.y, shape: k.shape, rot: k.rot, size: 1, icing: ICING[(this.cookies.length * 2 + 1) % ICING.length] };
      this.cookies.push(c);
      if (this.cookies.length > 12) { this.cookies.shift(); this._buildBase(); this._refreshIce(); } else { this._stampCookie(c); this._refreshIce(); }
      sfx.play('pop', { x: e.x, vol: 0.5 });
      this.fx.burst(x, y, { count: 40, color: '255,245,230', speed: 300, size: 22, life: 0.9 });
      this.app.backdrop.splash(e.x, e.y, 0.8, 1.4);
    } else if (name === 'bounce') {
      this._sprinkleBurst(x, y);
      sfx.play('sparkle', { x: e.x ?? 0.5, vol: 0.4 });
    }
  }

  _refreshIce() {
    const r = this.relief;
    for (let i = 0; i < this.base.length; i++) {
      r.h[i] = this.base[i] + this.ice[i];
      if (this.ice[i] <= 0) { const j = i * 4; for (let q = 0; q < 4; q++) r.col[j + q] = this.baseCol[j + q]; }
    }
    r.touchAll();
  }

  // ------------------------------------------------------------------ render
  // piping bags: nozzle at the hand point (where the icing goes), bag reaching back to the holder
  _renderBags(ctx) {
    if (!this.hands) return;
    const t = this.time;
    for (const h of this.hands.list.concat(this.hands.fading)) {
      const a = Math.max(h.hover, h.press * 0.85);
      if (a < 0.03 || !h.col) continue;
      ctx.save();
      ctx.translate(h.x, h.y);
      // ghost bead of icing on the house below the nozzle
      ctx.globalAlpha = h.hover * (0.55 + 0.25 * Math.sin(t * 5 + h.id));
      const r = 15 + 2 * Math.sin(t * 5 + h.id);
      ctx.drawImage(sphereSprite(h.col, 64, 0.8), -r, -r, r * 2, r * 2);
      ctx.rotate((h.edgeRot ?? h.rot) + Math.sin(t * 1.6 + h.id) * 0.08);
      ctx.globalAlpha = a;
      const B = bagSprite(h.col);
      ctx.drawImage(B, -B.width / 2, -6 + h.press * 6);
      ctx.restore();
    }
  }

  render(ctx) {
    const { W, H } = this;
    this.relief.render(ctx, 1 / 60);
    ctx.drawImage(this.sprinkles, 0, 0);
    for (const p of this.people) p.render(ctx, W, H);
    for (const k of this.cutters.values()) this._renderCutter(ctx, k);
    // flying sprinkles
    for (const f of this.flying) {
      const [x, y, s] = proj(W, H, f.x, f.y, f.z);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(f.rot);
      ctx.fillStyle = f.c;
      ctx.fillRect(-6 * s, -2.5 * s, 12 * s, 5 * s);
      ctx.restore();
    }
    // chimney smoke rising toward the viewer
    ctx.save();
    for (const p of this.smoke) {
      const [x, y, k] = proj(W, H, p.x, p.y, p.z);
      const a = clamp(p.life / p.max, 0, 1);
      ctx.globalAlpha = a * 0.5;
      const s = p.s * k;
      ctx.drawImage(sphereSprite([225, 220, 215], 64, 0), x - s / 2, y - s / 2, s, s);
    }
    ctx.restore();
    this._renderBags(ctx);
    this.fx.render(ctx);

    if (this.idle > 6 && this.time > 3) {
      const a = clamp((this.idle - 6) / 1.5, 0, 1) * (0.8 + 0.2 * Math.sin(this.time * 2));
      ctx.save();
      ctx.globalAlpha = a;
      const msg = Math.floor(this.time / 7) % 2 ? 'HOLD STILL FOR A GUMDROP · SET A CUP DOWN TO CUT A COOKIE' : 'TOUCH TO PIPE ICING · DECORATE THE GINGERBREAD HOUSE';
      textBothSides(ctx, msg, W / 2, H / 2, 380, { font: '700 32px system-ui, sans-serif', color: '#fff6e8', glow: 'rgba(40,15,0,0.95)' });
      ctx.restore();
    }
  }

  _renderCutter(ctx, k) {
    const { W, H } = this, p = shapePath(k.shape), g = k.grow;
    const layers = 6, top = 36;
    for (let l = 0; l <= layers; l++) {
      const z = (l / layers) * top * g;
      const [x, y, s] = proj(W, H, k.x, k.y, z);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(k.rot);
      ctx.scale(s * g, s * g);
      ctx.lineJoin = 'round';
      if (l === 0) {
        ctx.strokeStyle = 'rgba(0,0,0,0.45)';
        ctx.lineWidth = 12;
        ctx.translate(6, 8);
        ctx.stroke(p);
      } else {
        const c = l === layers ? 235 : 120 + l * 12;
        ctx.strokeStyle = `rgb(${c},${c + 4},${c + 10})`;
        ctx.lineWidth = l === layers ? 6 : 5;
        ctx.stroke(p);
        if (l === layers) {
          ctx.strokeStyle = 'rgba(255,255,255,0.9)';
          ctx.lineWidth = 2;
          ctx.setLineDash([18, 40]);
          ctx.lineDashOffset = -this.time * 60;
          ctx.stroke(p);
        }
      }
      ctx.restore();
    }
  }
}

// ------------------------------------------------------------------ cutter / cookie shapes (radius ~85 px)
const pathCache = {};
function shapePath(name) {
  if (pathCache[name]) return pathCache[name];
  const p = new Path2D();
  if (name === 'star') {
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i / 10) * 6.283, r = i % 2 ? 40 : 88;
      i ? p.lineTo(Math.cos(a) * r, Math.sin(a) * r) : p.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    p.closePath();
  } else if (name === 'heart') {
    p.moveTo(0, 78);
    p.bezierCurveTo(-30, 50, -88, 20, -84, -26);
    p.bezierCurveTo(-80, -70, -20, -80, 0, -38);
    p.bezierCurveTo(20, -80, 80, -70, 84, -26);
    p.bezierCurveTo(88, 20, 30, 50, 0, 78);
    p.closePath();
  } else if (name === 'tree') {
    p.moveTo(0, -88);
    p.lineTo(40, -38); p.lineTo(22, -38); p.lineTo(62, 14); p.lineTo(36, 14); p.lineTo(78, 62);
    p.lineTo(14, 62); p.lineTo(14, 88); p.lineTo(-14, 88); p.lineTo(-14, 62);
    p.lineTo(-78, 62); p.lineTo(-36, 14); p.lineTo(-62, 14); p.lineTo(-22, -38); p.lineTo(-40, -38);
    p.closePath();
  } else {
    // gingerbread person
    p.moveTo(-14, -48);
    p.arc(0, -60, 24, Math.PI * 0.62, Math.PI * 0.38);
    p.lineTo(14, -38); p.lineTo(66, -34);
    p.arc(68, -20, 14, -Math.PI / 2, Math.PI / 2);
    p.lineTo(26, -6); p.lineTo(40, 66);
    p.arc(28, 74, 14, -0.3, Math.PI * 0.9);
    p.lineTo(0, 34); p.lineTo(-14, 80);
    p.arc(-28, 74, 14, Math.PI * 0.1, Math.PI * 1.3);
    p.lineTo(-26, -6); p.lineTo(-66, -6);
    p.arc(-68, -20, 14, Math.PI / 2, Math.PI * 1.5);
    p.lineTo(-14, -38);
    p.closePath();
  }
  return (pathCache[name] = p);
}

// ------------------------------------------------------------------ gingerbread people

class GingerPerson {
  constructor(scene) {
    this.s = scene;
    const { W, H } = scene;
    do { this.x = rand(140, W - 140); this.y = rand(130, H - 130); } while (scene.inHouse(this.x, this.y, 80));
    this.heading = rand(0, 6.28);
    this.speed = rand(50, 80);
    this.phase = rand(0, 6);
    this.hop = 0;
    this.scare = 0;
    this.spin = 0;
    this.size = rand(96, 118);
    this.pause = 0;
  }

  update(dt, hands, touches) {
    const s = this.s, { W, H } = s;
    this.hop = Math.max(0, this.hop - dt * 3.2);
    this.scare = Math.max(0, this.scare - dt * 0.7);
    this.spin = Math.max(0, this.spin - dt);
    let sx = Math.cos(this.heading), sy = Math.sin(this.heading);
    // wander
    this.heading += Math.sin(s.time * 0.7 + this.phase * 3) * dt * 0.8;
    // run from hands
    for (const h of hands) {
      const dx = this.x - h.x, dy = this.y - h.y, d = Math.hypot(dx, dy) || 1;
      if (d < 260) {
        sx += (dx / d) * (260 - d) / 40;
        sy += (dy / d) * (260 - d) / 40;
        if (this.scare < 0.6) s._sound('pop', this.x / W, { vol: 0.25, pitch: 2.2 }, 0.4);
        this.scare = 1;
      }
    }
    if (touches.some((t) => Math.hypot(t.x - this.x, t.y - this.y) < 60) && this.spin <= 0) {
      this.spin = 1;
      s.fx.burst(this.x, this.y, { count: 16, color: '255,220,170', speed: 200, size: 14, life: 0.6 });
    }
    // avoid the house, cutters, each other and the edges
    const hx = this.x - HOUSE.x, hy = this.y - HOUSE.y;
    if (s.inHouse(this.x, this.y, 70)) { sx += Math.sign(hx) * (Math.abs(hx) / HOUSE.hw) * 3; sy += Math.sign(hy) * 3; }
    for (const k of s.cutters.values()) { const dx = this.x - k.x, dy = this.y - k.y, d = Math.hypot(dx, dy) || 1; if (d < 150) { sx += (dx / d) * 2; sy += (dy / d) * 2; } }
    for (const o of s.people) { if (o === this) continue; const dx = this.x - o.x, dy = this.y - o.y, d = Math.hypot(dx, dy) || 1; if (d < 100) { sx += dx / d; sy += dy / d; } }
    const m = 110;
    if (this.x < m) sx += 2; if (this.x > W - m) sx -= 2; if (this.y < m) sy += 2; if (this.y > H - m) sy -= 2;
    // keep out of the menu buttons at the middle of the long edges
    if (Math.abs(this.x - W / 2) < 170 && (this.y < 150 || this.y > H - 150)) sy += this.y < H / 2 ? 2 : -2;
    const want = Math.atan2(sy, sx);
    let d = want - this.heading;
    while (d > Math.PI) d -= 6.283;
    while (d < -Math.PI) d += 6.283;
    this.heading += clamp(d, -4 * dt, 4 * dt);
    this.pause -= dt;
    if (this.pause < -rand(6, 12) && this.scare <= 0) this.pause = rand(1, 2.2);
    const v = this.pause > 0 && this.scare <= 0 ? 0 : this.speed * (1 + this.scare * 4.5);
    this.phase += dt * (v / 14 + (this.pause > 0 ? 2 : 0));
    this.x = clamp(this.x + Math.cos(this.heading) * v * dt, 40, W - 40);
    this.y = clamp(this.y + Math.sin(this.heading) * v * dt, 40, H - 40);
  }

  render(ctx, W, H) {
    const img = this.s.gman, S = this.size;
    const z = Math.sin(Math.min(1, this.hop) * Math.PI) * 40 * Math.max(1, this.hop) + Math.abs(Math.sin(this.phase)) * 6;
    const [x, y, k] = proj(W, H, this.x, this.y, z);
    // shadow stays on the counter
    const sh = S * (0.95 - z / 300);
    ctx.drawImage(shadowSprite(), this.x - sh / 2 + 10 + z * 0.3, this.y - sh / 2 + 12 + z * 0.35, sh, sh);
    ctx.save();
    ctx.translate(x, y);
    const waddle = Math.sin(this.phase) * (0.18 + this.scare * 0.2);
    ctx.rotate(this.heading + Math.PI / 2 + waddle + this.spin * 6.283);
    ctx.scale(k, k);
    if (img.ready) ctx.drawImage(img, -S / 2, -S / 2, S, S);
    else {
      ctx.fillStyle = '#b8732f';
      ctx.beginPath();
      ctx.arc(0, -S * 0.28, S * 0.17, 0, 6.283);
      ctx.fill();
      ctx.fillRect(-S * 0.18, -S * 0.15, S * 0.36, S * 0.5);
    }
    // a scared little "!" pops over runners
    if (this.scare > 0.6) {
      ctx.rotate(-(this.heading + Math.PI / 2 + waddle));
      ctx.fillStyle = '#fff';
      ctx.font = '900 30px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('!', 0, -S * 0.55);
    }
    ctx.restore();
  }
}

// A piping bag seen from above: a translucent cone filled with icing of the given colour, the wide
// twisted end toward the holder (+y) and a silver star nozzle at the top (y = 0).
const bagCache = new Map();
function bagSprite(rgb) {
  const key = rgb.join(',');
  if (bagCache.has(key)) return bagCache.get(key);
  const w = 110, h = 190, c = makeCanvas(w, h), g = c.getContext('2d');
  g.translate(w / 2, 0);
  g.fillStyle = 'rgba(0,0,0,0.3)';
  g.beginPath(); g.moveTo(8, 20); g.lineTo(52, 150); g.quadraticCurveTo(8, 176, -36, 150); g.closePath(); g.fill();
  const body = g.createLinearGradient(-46, 0, 46, 0);
  const col = (k) => `rgb(${rgb.map((v) => Math.round(Math.min(255, v * k))).join(',')})`;
  body.addColorStop(0, col(0.6)); body.addColorStop(0.4, col(1.08)); body.addColorStop(1, col(0.55));
  g.fillStyle = body;
  g.beginPath(); g.moveTo(0, 18); g.lineTo(44, 140); g.quadraticCurveTo(0, 162, -44, 140); g.closePath(); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.35)';
  g.beginPath(); g.moveTo(-4, 26); g.lineTo(-30, 130); g.lineTo(-20, 134); g.lineTo(2, 30); g.closePath(); g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.6)'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(0, 18); g.lineTo(44, 140); g.quadraticCurveTo(0, 162, -44, 140); g.closePath(); g.stroke();
  // twisted end
  g.fillStyle = 'rgba(235,240,245,0.9)';
  g.beginPath(); g.moveTo(-26, 150); g.quadraticCurveTo(0, 190, 26, 150); g.quadraticCurveTo(0, 166, -26, 150); g.fill();
  // star nozzle
  const nz = g.createLinearGradient(-12, 0, 12, 0);
  nz.addColorStop(0, '#7d848e'); nz.addColorStop(0.5, '#f4f6f9'); nz.addColorStop(1, '#6a717b');
  g.fillStyle = nz;
  g.beginPath(); g.moveTo(-11, 26); g.lineTo(-6, 4); g.lineTo(6, 4); g.lineTo(11, 26); g.closePath(); g.fill();
  g.fillStyle = col(1);
  g.beginPath(); g.arc(0, 5, 5, 0, Math.PI * 2); g.fill();
  bagCache.set(key, c);
  return c;
}
