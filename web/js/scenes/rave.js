// LASER RAVE
// A club laser show on the island. Laser emitters at both short ends and all four corners fan
// beams across the table in sync with the music (mic, or a demo beat), switching patterns every
// 8 beats and colour palettes every 8-16 beats. Bass pulses ripple out from the centre through a
// drifting haze. HOVER: you hold a glowing crystal prism; nearby beams bend into it and it splits
// them into a rainbow fan ahead of your fingertips that grows the longer you hover (charging).
// TOUCH: the prism fires a starburst of lasers from your hand (bigger when charged); drag to paint
// neon trails. Flashes are soft and rate-limited
// (never more than ~2.5 big flashes per second) for photosensitive guests.

import { Sparkles, clamp, rand, makeNoise, glowSprite } from '../fx.js';
import { beat, PALETTES, drawBeam, drawBeatBadge } from './audio-common.js';
import { Hands } from './hands.js';

const PATTERNS = ['fan', 'scissor', 'step', 'converge', 'wave', 'tunnel'];
const TAU = Math.PI * 2;
const RAINBOW = ['255,60,80', '255,170,40', '240,255,80', '60,255,160', '90,140,255'];

export default class RaveScene {
  static id = 'rave';
  static touchFx = { trails: false }; // touch FX layer: no finger trails (the scene draws its own)
  static cupArt = true;
  static title = 'Laser Rave';
  static kind = 'ambient';
  // Hybrid: wet neon warehouse floor under GPU ripples; lasers, haze and pulses drawn on top.
  static backdrop = { image: 'bg-warehouse.jpg', fx: 'ripple', dim: 0.6, snow: 0, refract: 0.8, vignette: 0.5, veil: 0.45, atmos: [0.04, 0.03, 0.08] };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.fx = new Sparkles();
    this._makeHaze();
    this.prism = makePrism();
    const { W, H } = this;
    // Emitters: base angle points into the table; spread = how wide their fan may open.
    this.emitters = [
      { x: -10, y: H / 2, base: 0, spread: 1.2, n: 7 },
      { x: W + 10, y: H / 2, base: Math.PI, spread: 1.2, n: 7 },
      { x: 0, y: 0, base: Math.atan2(H, W) * 0.9, spread: 0.7, n: 4 },
      { x: W, y: 0, base: Math.PI - Math.atan2(H, W) * 0.9, spread: 0.7, n: 4 },
      { x: 0, y: H, base: -Math.atan2(H, W) * 0.9, spread: 0.7, n: 4 },
      { x: W, y: H, base: Math.PI + Math.atan2(H, W) * 0.9, spread: 0.7, n: 4 },
    ];
    this.reset();
  }

  reset() {
    this.time = 0;
    this.pal = 0;
    this.nextPalAt = 16;
    this.pattern = 'fan';
    this.patternAt = 0;
    this.beats = 0;
    this.stepSeed = 1;
    this.pulses = [];
    this.bursts = [];
    this.trails = [];
    this.flash = 0;
    this.lastFlash = -9;
    this.flare = 0;
    this.touchCool = [];
    this.hands = new Hands();
  }

  // Two layers of quarter-res smoke; tinted every frame into a small canvas (cheap).
  _makeHaze() {
    const w = 240, h = 124;
    const mk = (seed, sc) => {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const g = c.getContext('2d');
      const img = g.createImageData(w, h);
      const n = makeNoise(seed);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        // tileable in x by blending two samples
        const k = x / w;
        const v = n(x / sc, y / sc, 4) * (1 - k) + n((x - w) / sc, y / sc, 4) * k;
        const o = (y * w + x) * 4;
        img.data[o] = img.data[o + 1] = img.data[o + 2] = 255;
        img.data[o + 3] = 255 * clamp((v - 0.35) * 2.2, 0, 1);
      }
      g.putImageData(img, 0, 0);
      return c;
    };
    this.haze = [mk(5, 38), mk(17, 22)];
    this.hazeTint = document.createElement('canvas');
    this.hazeTint.width = w; this.hazeTint.height = h;
  }

  get colors() { return PALETTES[this.pal]; }

  _softFlash(amount) {
    // photosensitivity: at most one big flash every 0.4 s, and never full white
    if (this.time - this.lastFlash < 0.4) return;
    this.lastFlash = this.time;
    this.flash = Math.max(this.flash, Math.min(0.32, amount));
  }

  update(dt, field) {
    const { W, H } = this;
    this.time += dt;
    this.hands.update(dt, field, W, H);
    beat.update(dt);

    if (beat.onBeat) {
      this.beats++;
      this.pulses.push({ t: 0, strength: 0.5 + beat.bass * 0.7, c: this.colors[this.beats % 3] });
      if (this.beats % 8 === 0) {
        this.pattern = PATTERNS[(PATTERNS.indexOf(this.pattern) + 1 + ((Math.random() * 2) | 0)) % PATTERNS.length];
        this.patternAt = this.time;
      }
      if (this.beats >= this.nextPalAt) this._nextPalette();
      this.stepSeed = Math.random() * 1000;
      this.flare = 1;
      // the bass shakes the puddles
      if (beat.bass > 0.4) this.app.backdrop?.splash(0.5, 0.5, 0.3 * beat.bass, 2.2);
    }
    if (beat.drop) this._drop(W / 2, H / 2);
    this.flare = Math.max(0, this.flare - dt * 4);
    this.flash = Math.max(0, this.flash - dt * 1.6);

    for (const p of this.pulses) p.t += dt;
    this.pulses = this.pulses.filter((p) => p.t < 1.6);

    // touches: starbursts (debounced per place) and neon trails
    this.touchCool = this.touchCool.filter((c) => (c.t -= dt) > 0);
    for (const h of this.hands.list) {
      const ro = h.edgeRot ?? h.rot;
      h.ax = h.x + Math.sin(ro) * 70; h.ay = h.y - Math.cos(ro) * 70;
      if (h.state === 'hover') h.charge = Math.min(1, (h.charge || 0) + dt / 1.6);
      if (h.tapped) {
        const near = this.touchCool.find((c) => (c.x - h.x) ** 2 + (c.y - h.y) ** 2 < 220 ** 2);
        if (!near) this._burst(h.x, h.y, h.charge || 0);
        h.charge = 0;
      }
    }
    for (const t of field.touches) this._trail(t.x * W, t.y * H);
    for (const b of this.bursts) b.t += dt;
    this.bursts = this.bursts.filter((b) => b.t < 1.1);
    for (const tr of this.trails) tr.pts = tr.pts.filter((p) => this.time - p.t < 1.6);
    this.trails = this.trails.filter((tr) => tr.pts.length > 0);

    this.fx.update(dt);
  }

  _nextPalette() {
    this.pal = (this.pal + 1 + ((Math.random() * (PALETTES.length - 1)) | 0)) % PALETTES.length;
    this.nextPalAt = this.beats + (Math.random() < 0.5 ? 8 : 16);
    // tint the floor photo slightly toward the new palette
    const [r, g, b] = this.colors[0].split(',').map((v) => 0.7 + 0.3 * (v / 255) * 1.3);
    this.app.backdrop?.tweak({ tint: [r, g, b] });
  }

  _burst(x, y, charge = 0) {
    this.touchCool.push({ x, y, t: 0.35 });
    const c = this.colors;
    this.bursts.push({ x, y, t: 0, rot: Math.random() * TAU, c: c[(Math.random() * 3) | 0], c2: c[(Math.random() * 3) | 0], n: 16 + Math.round(charge * 3) * 4, w: 1 + charge * 0.8 });
    this.fx.burst(x, y, { count: 30 + Math.round(charge * 40), color: c[0], speed: 520 + charge * 400, size: 22, life: 0.8 });
    if (charge > 0.6) this.fx.ring(x, y, { color: '255,255,255', radius: 420, life: 0.8, width: 12 });
    this.fx.ring(x, y, { color: c[1], radius: 200, life: 0.6, width: 8 });
    this.app.backdrop?.splash(x / this.W, y / this.H, 0.6, 1);
  }

  _trail(x, y) {
    let tr = this.trails.find((s) => {
      const p = s.pts[s.pts.length - 1];
      return s.live && (p.x - x) ** 2 + (p.y - y) ** 2 < 160 ** 2;
    });
    if (!tr) {
      tr = { pts: [], live: true, c: this.colors[(Math.random() * 3) | 0] };
      this.trails.push(tr);
    }
    const p = tr.pts[tr.pts.length - 1];
    if (!p || (p.x - x) ** 2 + (p.y - y) ** 2 > 36) tr.pts.push({ x, y, t: this.time });
    else p.t = this.time;
    tr.seen = this.time;
    for (const s of this.trails) if (this.time - (s.seen ?? 0) > 0.15) s.live = false;
  }

  _drop(x, y) {
    this._softFlash(0.3);
    this._nextPalette();
    const c = this.colors;
    this.app.backdrop?.splash(x / this.W, y / this.H, 1.6, 2.6);
    this.fx.ring(x, y, { color: '255,255,255', radius: 1100, life: 1.3, width: 26 });
    this.fx.ring(x, y, { color: c[0], radius: 800, life: 1.1, width: 18 });
    this.fx.ring(x, y, { color: c[1], radius: 500, life: 0.9, width: 14 });
    this.fx.burst(x, y, { count: 140, color: c[2], speed: 1100, size: 30, life: 1.4 });
    this.flare = 1;
  }

  onEvent(name, e) {
    const x = (e.x ?? 0.5) * this.W, y = (e.y ?? 0.5) * this.H;
    if (name === 'bounce') this._drop(x, y);
    else if (name === 'cupAdded') this.fx.ring(x, y, { color: this.colors[0], radius: 160, width: 8 });
    else if (name === 'cupRemoved') this.fx.burst(x, y, { count: 40, color: this.colors[1], speed: 400 });
  }

  // Angle of beam i of emitter e for the current pattern.
  _angle(e, i, ei) {
    const t = this.time, ph = beat.phase, n = e.n;
    const u = n > 1 ? i / (n - 1) - 0.5 : 0; // -0.5..0.5 across the fan
    const beatT = beat.count + ph; // beats as a continuous clock
    const side = ei % 2 ? -1 : 1;
    switch (this.pattern) {
      case 'fan': {
        const open = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(beatT * Math.PI / 4));
        return e.base + u * e.spread * 2 * open + Math.sin(beatT * Math.PI / 8) * 0.25 * side;
      }
      case 'scissor':
        return e.base + u * e.spread * 0.9 + Math.sin(beatT * Math.PI / 2) * 0.55 * side;
      case 'step': { // jump to a new pose on each beat, ease in fast
        const r = Math.sin(this.stepSeed + ei * 12.9 + i * 3.1) * 0.5;
        const k = 1 - Math.pow(1 - Math.min(1, ph * 4), 3);
        const r0 = Math.sin(this.stepSeed * 0.7 + ei * 4.1 + i * 7.7) * 0.5;
        return e.base + u * e.spread * 1.4 + (r0 + (r - r0) * k) * e.spread;
      }
      case 'converge': { // every beam aims at a point circling the table
        const tx = this.W / 2 + Math.cos(t * 0.6) * this.W * 0.25;
        const ty = this.H / 2 + Math.sin(t * 0.9) * this.H * 0.25;
        return Math.atan2(ty - e.y, tx - e.x) + u * 0.12;
      }
      case 'wave':
        return e.base + u * e.spread * 1.6 + Math.sin(beatT * Math.PI / 2 + i * 0.7) * 0.18;
      case 'tunnel': // slow rotation, like a cone seen from above
      default:
        return e.base + Math.sin(t * 1.3 + i * TAU / n + ei) * e.spread * 0.9;
    }
  }

  // Hands pull nearby beams toward them.
  _bend(x, y, a) {
    let best = a;
    for (const h of this.hands.list) {
      const ha = Math.atan2(h.y - y, h.x - x);
      let d = ha - a;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      const lim = 0.35;
      if (Math.abs(d) < lim) best += d * (1 - Math.abs(d) / lim) * 0.9 + d * 0.1;
    }
    return best;
  }

  render(ctx) {
    const { W, H } = this;
    const t = this.time;
    const cols = this.colors;
    const lvl = beat.level, bass = beat.bass;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // haze, tinted with the palette, brightened by the bass
    const hg = this.hazeTint.getContext('2d');
    hg.globalCompositeOperation = 'source-over';
    hg.clearRect(0, 0, 240, 124);
    const hw = 240;
    for (let k = 0; k < 2; k++) {
      const off = ((t * (k ? 7 : 4)) % hw);
      hg.globalAlpha = k ? 0.6 : 1;
      hg.drawImage(this.haze[k], -off, 0);
      hg.drawImage(this.haze[k], hw - off, 0);
    }
    hg.globalAlpha = 1;
    hg.globalCompositeOperation = 'source-in';
    hg.fillStyle = `rgb(${cols[0]})`;
    hg.fillRect(0, 0, 240, 124);
    ctx.globalAlpha = 0.08 + 0.12 * lvl + 0.16 * bass;
    ctx.drawImage(this.hazeTint, 0, 0, W, H);

    // centre glow and bass pulses
    ctx.globalAlpha = 0.25 + 0.5 * bass;
    const cg = 700 + bass * 300;
    ctx.drawImage(glowSprite(cols[1], 128), W / 2 - cg / 2, H / 2 - cg / 2, cg, cg);
    ctx.globalAlpha = 1;
    for (const p of this.pulses) {
      const k = p.t / 1.6;
      const r = 60 + (1 - Math.pow(1 - k, 2.2)) * 1050;
      ctx.strokeStyle = `rgba(${p.c},${(1 - k) * 0.32 * p.strength})`;
      ctx.lineWidth = 34 * (1 - k) + 4;
      ctx.beginPath(); ctx.arc(W / 2, H / 2, r, 0, TAU); ctx.stroke();
      ctx.strokeStyle = `rgba(255,255,255,${(1 - k) * 0.45 * p.strength})`;
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    // emitter beams
    const flare = this.flare;
    const intensity = 0.45 + 0.35 * lvl + 0.35 * bass;
    this.emitters.forEach((e, ei) => {
      for (let i = 0; i < e.n; i++) {
        const a = this._bend(e.x, e.y, this._angle(e, i, ei));
        const c = cols[(i + ei) % 3];
        // beams blink in alternating groups on the beat (soft, never a full-table strobe)
        const grp = (i + ei + beat.count) % 2 ? 1 : 0.55 + 0.45 * flare;
        const al = intensity * grp;
        drawBeam(ctx, e.x, e.y, a, 2300, 40 + bass * 30, c, al * 0.55);
        drawBeam(ctx, e.x, e.y, a, 2300, 10, c, al);
      }
      // emitter hotspot
      ctx.globalAlpha = 0.6 + 0.4 * flare;
      const s = 120 + flare * 80;
      ctx.drawImage(glowSprite(cols[ei % 3], 64), e.x - s / 2, e.y - s / 2, s, s);
      ctx.globalAlpha = 1;
    });

    // hands catching beams glow
    for (const h of this.hands.list) {
      const s = (220 + bass * 120) * (0.6 + 0.4 * h.press);
      ctx.globalAlpha = 0.55 * Math.max(h.press, 0.5);
      ctx.drawImage(glowSprite(cols[2], 64), h.x - s / 2, h.y - s / 2, s, s);
    }
    ctx.globalAlpha = 1;

    // cup spotlights
    for (const c of this.app.cups?.cups || []) {
      const s = 260 + bass * 140;
      ctx.globalAlpha = 0.6;
      ctx.drawImage(glowSprite(cols[beat.count % 3], 64), c.x * W - s / 2, c.y * H - s / 2, s, s);
    }
    ctx.globalAlpha = 1;

    // touch starbursts
    for (const b of this.bursts) {
      const k = b.t / 1.1;
      const len = 200 + (1 - Math.pow(1 - k, 3)) * 1400;
      const al = (1 - k) * 1.1;
      for (let i = 0; i < b.n; i++) {
        const a = b.rot + (i / b.n) * TAU + k * 0.6;
        const c = i % 2 ? b.c : b.c2;
        drawBeam(ctx, b.x, b.y, a, len, 34 * b.w, c, al * 0.5);
        drawBeam(ctx, b.x, b.y, a, len, 8 * b.w, c, al);
      }
    }

    // neon trails
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const tr of this.trails) {
      const pts = tr.pts;
      if (pts.length < 2) continue;
      for (const [w, a, col] of [[46, 0.12, tr.c], [20, 0.35, tr.c], [6, 0.9, '255,255,255']]) {
        ctx.lineWidth = w;
        for (let i = 1; i < pts.length; i++) {
          const age = (t - pts[i].t) / 1.6;
          ctx.strokeStyle = `rgba(${col},${a * (1 - age)})`;
          ctx.beginPath();
          ctx.moveTo(pts[i - 1].x, pts[i - 1].y);
          ctx.lineTo(pts[i].x, pts[i].y);
          ctx.stroke();
        }
      }
    }
    // the prism's split rainbow fan, ahead of the fingertips (grows as it charges)
    for (const h of this.hands.list.concat(this.hands.fading)) {
      const a = h.hover;
      if (a < 0.03 || h.ax === undefined) continue;
      const ro = (h.edgeRot ?? h.rot) - Math.PI / 2, ch = h.charge || 0;
      const n = 5, len = 260 + ch * 900;
      for (let i = 0; i < n; i++) {
        const ang = ro + (i / (n - 1) - 0.5) * (0.5 + ch * 0.5) + Math.sin(t * 1.5 + h.id) * 0.12;
        drawBeam(ctx, h.ax, h.ay, ang, len, 22, RAINBOW[i], a * (0.25 + 0.25 * ch));
        drawBeam(ctx, h.ax, h.ay, ang, len, 6, RAINBOW[i], a * (0.6 + 0.4 * ch));
      }
      const gs = 120 + ch * 160 + Math.sin(t * 12) * 10 * ch;
      ctx.globalAlpha = a * (0.5 + 0.4 * ch);
      ctx.drawImage(glowSprite(cols[0], 64), h.ax - gs / 2, h.ay - gs / 2, gs, gs);
    }
    ctx.restore();
    for (const h of this.hands.list.concat(this.hands.fading)) {
      const a = h.hover;
      if (a < 0.03 || h.ax === undefined) continue;
      ctx.save();
      ctx.translate(h.ax, h.ay);
      ctx.rotate((h.edgeRot ?? h.rot) + Math.sin(t * 0.9 + h.id) * 0.25);
      ctx.globalAlpha = a;
      const P = this.prism;
      ctx.drawImage(P, -P.width / 2, -P.height / 2);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = a * (0.3 + 0.5 * (h.charge || 0)) * (0.8 + 0.2 * Math.sin(t * 9));
      ctx.drawImage(P, -P.width / 2, -P.height / 2);
      ctx.restore();
    }

    this.fx.render(ctx);

    // soft drop flash (rate-limited)
    if (this.flash > 0.01) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(255,255,255,${this.flash})`;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }

    // vignette to keep the edges from looking like a flat rectangle
    if (!this._vig) {
      const c = document.createElement('canvas');
      c.width = W; c.height = H;
      const g = c.getContext('2d');
      const grd = g.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, W * 0.62);
      grd.addColorStop(0, 'rgba(0,0,0,0)');
      grd.addColorStop(1, 'rgba(0,0,0,0.35)');
      g.fillStyle = grd;
      g.fillRect(0, 0, W, H);
      this._vig = c;
    }
    ctx.drawImage(this._vig, 0, 0);
    drawBeatBadge(ctx, W, H, t);
  }
}

// A faceted crystal prism seen from above: a long hexagon with bevelled faces, cool glass colours.
function makePrism() {
  const w = 90, h = 120, c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.translate(w / 2, h / 2);
  const P = [[0, -54], [30, -26], [30, 30], [0, 56], [-30, 30], [-30, -26]];
  const path = (k = 1) => { g.beginPath(); P.forEach(([x, y], i) => (i ? g.lineTo(x * k, y * k) : g.moveTo(x * k, y * k))); g.closePath(); };
  const grd = g.createLinearGradient(-30, -50, 30, 50);
  grd.addColorStop(0, 'rgba(200,250,255,0.95)'); grd.addColorStop(0.4, 'rgba(120,170,255,0.75)'); grd.addColorStop(0.7, 'rgba(230,140,255,0.75)'); grd.addColorStop(1, 'rgba(120,255,230,0.9)');
  g.fillStyle = grd; path(); g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineWidth = 3; g.stroke();
  g.lineWidth = 1.5; g.strokeStyle = 'rgba(255,255,255,0.7)';
  path(0.5); g.stroke();
  for (const [x, y] of P) { g.beginPath(); g.moveTo(x, y); g.lineTo(x * 0.5, y * 0.5); g.stroke(); }
  g.fillStyle = 'rgba(255,255,255,0.85)';
  g.beginPath(); g.moveTo(-14, -30); g.lineTo(-4, -40); g.lineTo(-4, -12); g.lineTo(-14, -4); g.closePath(); g.fill();
  return c;
}
