// PRESENT HUNT
// Fresh snow covers the island and 6 wrapped presents are buried somewhere underneath (look
// for the faint square lumps). Dig with your hands: once most of a present is uncovered its lid
// pops off in a burst of confetti and it reveals a party prize or dare for whoever found it.
// Find all 6 for a celebration - then the snow blows back in and new presents get hidden.
// Snow refills only very slowly during a hunt. Bounce: a sparkle hint over a hidden present.
// Two states: a hand HOVERING low over the snow is a treasure sense - a hidden present within
// reach glints up through the snow, warmer (brighter, more sparkles) the closer the hand is;
// TOUCHING digs.

import SnowScene from './snow.js';
import { sfx } from '../sfx.js';
import { clamp, rand, smoothstep, textBothSides, loadImage, glowSprite } from '../fx.js';
import { Hands } from './hands.js';

const CELL = 4; // must match snow.js
const COUNT = 6;
const HUNT_REFILL = 180; // s - gentle refill during the hunt
const FAST_REFILL = 0.7; // s - snow blowing back in between rounds
const OPEN_AT = 0.55; // fraction of a present that must be dug clear
const CELEBRATE = 7;
const REFILL_TIME = 3;
const BANNER_TIME = 4.5;

const PRIZES = [
  'Give out 3 sips', 'Everyone toasts you!', 'Make a rule', 'Pick a drinking buddy',
  'Safe! Skip your next drink', 'Waterfall - you start!', 'Tell an embarrassing story or drink',
  'Swap seats with someone', 'Choose the next song', 'Take 2 sips', 'Give out 5 sips',
  'Everyone drinks!', 'Pick someone to sing a carol', 'Do your best reindeer impression',
  'Cheers with the person opposite', 'Make a toast!',
];
const WRAPS = [
  { paper: '#d7263d', dark: '#7d1020', ribbon: '#ffd34d', pattern: 'dots' },
  { paper: '#1f8a4c', dark: '#0d4526', ribbon: '#ff3b4e', pattern: 'stripes' },
  { paper: '#2b6fd6', dark: '#123a7a', ribbon: '#e8f1ff', pattern: 'stars' },
  { paper: '#8e3fd0', dark: '#47166e', ribbon: '#ffcf40', pattern: 'dots' },
  { paper: '#f2b51d', dark: '#9a6406', ribbon: '#d7263d', pattern: 'stripes' },
  { paper: '#f4f4f8', dark: '#a7b0c4', ribbon: '#e0203a', pattern: 'candy' },
];
const CONFETTI = ['#ff4d5e', '#ffd54f', '#4cd964', '#35c4ff', '#ff5fb0', '#ffffff', '#b86bff'];

export default class PresentsScene extends SnowScene {
  static id = 'presents';
  static touchFx = 'touch'; // touch FX layer: trails + ripples, no cup glow (cups / table are game pieces)
  static title = 'Present Hunt';
  static kind = 'game';
  // Hybrid: a walnut floor with gold ribbon, twine and the tree skirt lies under the snow.
  static backdrop = { image: 'bg-gifts.jpg', fx: 'still', snow: 0, vignette: 0.25, veil: 0.2, atmos: [0.1, 0.06, 0.03] };
  static cornerLights = [[150, 110, 0], [1535, 25, 2], [1750, 105, 4]]; // tree lights and candles in bg-gifts.jpg

  constructor(app) {
    super(app);
    // snow.js reads app.config.snowRefillSec; give this scene its own (slower) refill rate.
    const scene = this;
    const config = Object.create(app.config, { snowRefillSec: { get: () => scene.refillSec } });
    this.app = Object.create(app, { config: { value: config } });
  }

  // Called from the SnowScene constructor too, so it must not rely on our constructor body.
  reset() {
    this.snow.fill(1);
    this.penguins = [];
    this.images ||= [1, 2, 3, 4].map((i) => loadImage(`present-${i}.png`));
    this.refillSec = HUNT_REFILL;
    this.phase = 'hunt';
    this.phaseT = 0;
    this.found = 0;
    this.foundWraps = [];
    this.banner = null;
    this.lids = [];
    this.confetti = [];
    this.bag = [];
    this._checkT = 0;
    this._fwT = 0;
    this._hide();
  }

  // ------------------------------------------------------------------ ground & presents

  // The floor is the photo backdrop now; presents are drawn onto a transparent layer.
  _makeGround() {
    const c = document.createElement('canvas');
    c.width = this.W;
    c.height = this.H;
    return c;
  }

  _hide() {
    const { W, H, gw } = this;
    const order = shuffle([0, 1, 2, 3, 4, 5]);
    const imgs = shuffle([0, 1, 2, 3, 0, 1, 2, 3]);
    this.presents = [];
    for (let tries = 0; this.presents.length < COUNT && tries < 3000; tries++) {
      const s = rand(150, 185);
      const x = rand(150, W - 150), y = rand(165, H - 165);
      const cramped = tries < 2500 ? 1.45 : 1.15;
      if (this.presents.some((p) => Math.hypot(p.x - x, p.y - y) < ((p.s + s) / 2) * cramped + 20)) continue;
      if (this.objS[Math.floor(y / CELL) * gw + Math.floor(x / CELL)] > 0.3) continue;
      const i = this.presents.length;
      this.presents.push({ x, y, s, rot: rand(-0.45, 0.45), wrap: WRAPS[order[i]], img: imgs[i], opened: false, frac: 0, prize: '' });
    }
    for (const p of this.presents) {
      this._cells(p);
      // a faint lump in the snow over each present - a hint for sharp eyes
      for (let j = 0; j < p.cells.length; j++) this.snow[p.cells[j]] = Math.min(3, this.snow[p.cells[j]] + p.w[j] * 0.15);
      this._makeSprite(p);
    }
    this._drawGround();
  }

  // Snow cells covering a present, with a soft weight towards its middle.
  _cells(p) {
    const { gw, gh } = this;
    const half = p.s / 2, c = Math.cos(-p.rot), sn = Math.sin(-p.rot);
    const r = Math.ceil((p.s * 0.75) / CELL);
    const cx = Math.floor(p.x / CELL), cy = Math.floor(p.y / CELL);
    const cells = [], w = [];
    for (let y = cy - r; y <= cy + r; y++) {
      for (let x = cx - r; x <= cx + r; x++) {
        if (x < 0 || y < 0 || x >= gw || y >= gh) continue;
        const dx = (x + 0.5) * CELL - p.x, dy = (y + 0.5) * CELL - p.y;
        const lx = dx * c - dy * sn, ly = dx * sn + dy * c;
        if (Math.abs(lx) < half * 0.9 && Math.abs(ly) < half * 0.9) {
          cells.push(y * gw + x);
          w.push(smoothstep(0, 0.6, 1 - Math.max(Math.abs(lx), Math.abs(ly)) / (half * 0.9)));
        }
      }
    }
    p.cells = Int32Array.from(cells);
    p.w = Float32Array.from(w);
  }

  // Pre-render the closed present (image if loaded, else code-drawn) into a sprite.
  _makeSprite(p) {
    const S = Math.ceil(p.s * 1.5);
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    g.translate(S / 2, S / 2);
    const img = this.images[p.img];
    p.usedImg = !!(img && img.ready && img.naturalWidth);
    if (p.usedImg) {
      const k = p.s / Math.max(img.naturalWidth, img.naturalHeight);
      const w = img.naturalWidth * k, h = img.naturalHeight * k;
      g.shadowColor = 'rgba(0,0,0,0.55)';
      g.shadowBlur = 18;
      g.shadowOffsetX = 6;
      g.shadowOffsetY = 8;
      g.drawImage(img, -w / 2, -h / 2, w, h);
    } else {
      drawPresent(g, p.s, p.wrap);
    }
    p.sprite = c;
  }

  _drawGround() {
    if (!this._gc) {
      this._gc = document.createElement('canvas');
      this._gc.width = this.W;
      this._gc.height = this.H;
    }
    const g = this._gc.getContext('2d');
    g.clearRect(0, 0, this.W, this.H);
    for (const p of this.presents) {
      const S = p.sprite.width;
      g.save();
      g.translate(p.x, p.y);
      g.rotate(p.rot);
      g.drawImage(p.sprite, -S / 2, -S / 2);
      if (p.opened) drawOpenInside(g, p.s, p.wrap);
      g.restore();
    }
    this.ground = this._gc;
  }

  // Small prize reminder next to an opened present, facing the nearer long side.
  _drawLabel(g, p) {
    const up = p.y > this.H / 2;
    g.save();
    g.translate(clamp(p.x, 170, this.W - 170), p.y);
    if (!up) g.rotate(Math.PI);
    g.font = 'bold 22px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const w = g.measureText(p.prize).width + 30;
    const y = p.s * 0.5 + 30;
    g.fillStyle = 'rgba(10,8,25,0.75)';
    roundRect(g, -w / 2, y - 18, w, 36, 18);
    g.fill();
    g.fillStyle = '#ffe08a';
    g.fillText(p.prize, 0, y + 1);
    g.restore();
  }

  // ------------------------------------------------------------------ simulation

  _updateDrift() {
    super._updateDrift();
    if (this.phase !== 'hunt' || !this.presents) return;
    for (const p of this.presents) {
      if (p.opened) continue;
      for (let j = 0; j < p.cells.length; j++) this.target[p.cells[j]] += p.w[j] * 0.15;
    }
  }

  update(dt, field) {
    super.update(dt, field);
    this.phaseT += dt;
    this.updateSense(dt, field);

    // late-loading present images: swap them in
    for (const p of this.presents) {
      const img = this.images[p.img];
      if (!p.usedImg && img.ready && img.naturalWidth) { this._makeSprite(p); this._dirty = true; }
    }

    if (this.phase === 'hunt') {
      this._checkT -= dt;
      if (this._checkT <= 0) { this._checkT = 0.1; this._checkDig(); }
      // opened presents stay clear of snow
      for (const p of this.presents) {
        if (!p.opened) continue;
        const k = Math.min(1, dt * 8);
        for (const i of p.cells) this.snow[i] -= this.snow[i] * k;
      }
    } else if (this.phase === 'celebrate') {
      this._fwT -= dt;
      if (this._fwT <= 0) {
        this._fwT = rand(0.25, 0.45);
        this._firework(rand(200, this.W - 200), rand(150, this.H - 150));
      }
      if (this.phaseT > CELEBRATE) {
        this.phase = 'refill';
        this.phaseT = 0;
        sfx.play('whoosh', { vol: 0.7, pitch: 0.7 });
        this.refillSec = FAST_REFILL;
      }
    } else if (this.phase === 'refill') {
      if (this.phaseT > REFILL_TIME) {
        for (let i = 0; i < this.snow.length; i++) {
          if (this.objS[i] < 0.4) this.snow[i] = Math.max(this.snow[i], Math.min(1, this.target[i]));
        }
        this.phase = 'hunt';
        this.phaseT = 0;
        this.found = 0;
        this.foundWraps = [];
        this.refillSec = HUNT_REFILL;
        this._hide();
        this._dirty = false;
      }
    }
    if (this._dirty) { this._dirty = false; this._drawGround(); }

    if (this.banner) {
      this.banner.t += dt;
      if (this.banner.t > BANNER_TIME) this.banner = null;
    }
    for (let i = this.lids.length - 1; i >= 0; i--) {
      this.lids[i].t += dt;
      if (this.lids[i].t > 1.5) this.lids.splice(i, 1);
    }
    for (let i = this.confetti.length - 1; i >= 0; i--) {
      const c = this.confetti[i];
      c.t += dt;
      if (c.t > c.life) { this.confetti.splice(i, 1); continue; }
      c.vx *= 1 - 2.4 * dt;
      c.vy *= 1 - 2.4 * dt;
      c.x += (c.vx + Math.sin(c.t * 3 + c.ph) * 30) * dt;
      c.y += c.vy * dt;
      c.rot += c.vr * dt;
    }
  }

  _checkDig() {
    for (const p of this.presents) {
      if (p.opened) continue;
      let clear = 0, valid = 0;
      for (const i of p.cells) {
        if (this.objS[i] > 0.4) continue; // a cup standing on it doesn't count as digging
        valid++;
        if (this.snow[i] < 0.3) clear++;
      }
      p.frac = valid > p.cells.length * 0.5 ? clear / valid : 0;
      if (p.frac >= OPEN_AT) this._open(p);
      else if (p.frac > 0.12 && Math.random() < 0.25) {
        // a peek of wrapping paper glints to encourage the digger
        const i = p.cells[(Math.random() * p.cells.length) | 0];
        if (this.snow[i] < 0.3) {
          const x = (i % this.gw) * CELL, y = Math.floor(i / this.gw) * CELL;
          this.fx.burst(x, y, { count: 4, color: '255,225,140', speed: 90, size: 14, life: 0.6 });
        }
      }
    }
  }

  _open(p) {
    p.opened = true;
    if (!this.bag.length) this.bag = shuffle(PRIZES.slice());
    p.prize = this.bag.pop();
    this.found++;
    this.foundWraps.push(p.wrap);
    this._drawGround();
    this.lids.push({ p, t: 0, spin: rand(-3, 3), dx: rand(-1, 1), dy: rand(-1, 1) });
    this._confetti(p.x, p.y, 140, 650);
    this.fx.burst(p.x, p.y, { count: 60, color: '255,225,130', speed: 520, size: 26, life: 1.3 });
    this.fx.burst(p.x, p.y, { count: 24, color: '255,255,255', speed: 200, size: 34, life: 0.8 });
    this.fx.ring(p.x, p.y, { radius: 340, life: 1, width: 12, color: '255,215,120' });
    this.banner = { prize: p.prize, n: this.found, t: 0 };
    this.app.backdrop?.splash(p.x / this.W, p.y / this.H, 1.5, 2.5);
    sfx.play('pop', { x: p.x / this.W });
    sfx.play('chime', { x: p.x / this.W, pitch: 0.9 + this.found * 0.08 });
    sfx.play('sparkle', { x: p.x / this.W, vol: 0.7 });
    if (this.found >= COUNT) { sfx.play('win'); sfx.play('cheer'); }
    if (this.found >= COUNT) {
      this.phase = 'celebrate';
      this.phaseT = 0;
      this._fwT = 1.2;
    }
  }

  _confetti(x, y, n, speed) {
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2), v = speed * rand(0.25, 1);
      this.confetti.push({
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, rot: rand(0, 6.28), vr: rand(-12, 12),
        w: rand(10, 18), h: rand(6, 10), color: CONFETTI[(Math.random() * CONFETTI.length) | 0],
        t: 0, life: rand(1.6, 2.8), ph: rand(0, 6.28),
      });
    }
  }

  _firework(x, y) {
    const cols = ['255,90,100', '255,220,110', '120,255,170', '130,200,255', '240,140,255'];
    const c = cols[(Math.random() * cols.length) | 0];
    this.fx.burst(x, y, { count: 70, color: c, speed: 560, size: 22, life: 1.4 });
    this.fx.burst(x, y, { count: 14, color: '255,255,255', speed: 120, size: 30, life: 0.5 });
    this.fx.ring(x, y, { radius: 280, life: 0.9, width: 8, color: c });
    this._confetti(x, y, 30, 420);
    this.app.backdrop?.splash(x / this.W, y / this.H, 0.8, 1.6);
    sfx.play('boom', { x: x / this.W, vol: 0.35, pitch: 0.8 + Math.random() * 0.5 });
  }

  onEvent(name, e) {
    super.onEvent(name, e);
    if (name === 'bounce' && this.phase === 'hunt') {
      const hidden = this.presents.filter((p) => !p.opened);
      const p = hidden[(Math.random() * hidden.length) | 0];
      if (p) {
        this.fx.burst(p.x, p.y, { count: 30, color: '255,225,130', speed: 160, size: 22, life: 1.4 });
        sfx.play('sparkle', { x: p.x / this.W, vol: 0.5 });
        this.fx.ring(p.x, p.y, { radius: 150, life: 1.2, width: 6, color: '255,215,120' });
      }
    } else if (name === 'cupRemoved') {
      this._confetti(e.x * this.W, e.y * this.H, 40, 420);
    }
  }

  // ------------------------------------------------------------------ render

  // Treasure sense: per hidden present, how warm the nearest hovering hand is (0..1).
  updateSense(dt, field) {
    (this.hands ||= new Hands()).update(dt, field, this.W, this.H);
    for (const p of this.presents) {
      let warm = 0;
      if (this.phase === 'hunt' && !p.opened) {
        for (const h of this.hands.list) {
          if (h.state !== 'hover') continue;
          warm = Math.max(warm, clamp(1 - (Math.hypot(h.x - p.x, h.y - p.y) - p.s * 0.4) / 300, 0, 1));
        }
      }
      p.warm = (p.warm || 0) + (warm - (p.warm || 0)) * Math.min(1, dt * 5);
      if (p.warm > 0.15 && Math.random() < dt * 14 * p.warm) {
        const a = rand(0, 6.28), r = rand(0, p.s * 0.45);
        this.fx.burst(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r, { count: 1, color: '255,160,40', speed: 40, size: 14 + 10 * p.warm, life: 0.6 });
      }
    }
  }

  render(ctx) {
    super.render(ctx);
    const { W, H, time } = this;

    // treasure sense glints through the snow under a hovering hand (warm amber reads on white snow)
    ctx.save();
    for (const p of this.presents) {
      if (!(p.warm > 0.02) || p.opened) continue;
      const r = p.s * (0.8 + 0.25 * Math.sin(time * 7 + p.x));
      ctx.globalAlpha = 0.6 * p.warm * p.warm;
      ctx.drawImage(glowSprite('255,150,30', 128), p.x - r, p.y - r, r * 2, r * 2);
    }
    ctx.restore();

    // warm light rising out of the opened presents
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const p of this.presents) {
      if (!p.opened) continue;
      const r = p.s * (1.1 + 0.12 * Math.sin(time * 3 + p.x));
      ctx.globalAlpha = 0.35 * (this.phase === 'refill' ? 1 - smoothstep(0, 1, this.phaseT) : 1);
      ctx.drawImage(glowSprite('255,200,90', 128), p.x - r, p.y - r, r * 2, r * 2);
    }
    ctx.restore();

    if (this.phase === 'hunt') for (const p of this.presents) if (p.opened) this._drawLabel(ctx, p);

    // lids popping off: they lift towards the viewer (grow), spin and fade
    for (const l of this.lids) {
      const k = l.t / 1.5, p = l.p;
      const S = p.sprite.width * (1 + k * 0.9 + Math.sin(Math.min(1, k * 3) * Math.PI) * 0.2);
      ctx.save();
      ctx.globalAlpha = 1 - smoothstep(0.45, 1, k);
      ctx.translate(p.x + l.dx * k * 180, p.y + l.dy * k * 120);
      ctx.rotate(p.rot + l.spin * k);
      ctx.drawImage(p.sprite, -S / 2, -S / 2, S, S);
      ctx.restore();
    }

    // confetti
    ctx.save();
    for (const c of this.confetti) {
      const fade = 1 - smoothstep(c.life * 0.7, c.life, c.t);
      ctx.globalAlpha = fade;
      ctx.fillStyle = c.color;
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(c.rot);
      ctx.fillRect(-c.w / 2, (-c.h / 2) * Math.abs(Math.cos(c.rot * 1.3)), c.w, c.h * Math.abs(Math.cos(c.rot * 1.3)) + 1);
      ctx.restore();
    }
    ctx.restore();

    this._renderHud(ctx);
  }

  // Draw fn once for the bottom side and once rotated for the top side.
  _bothSides(ctx, fn) {
    ctx.save();
    fn(ctx);
    ctx.translate(this.W, this.H);
    ctx.rotate(Math.PI);
    fn(ctx);
    ctx.restore();
  }

  _renderHud(ctx) {
    const { W, H, time } = this;
    const cx = W / 2, cy = H / 2;

    // counter along both long edges
    const label = `Presents found: ${this.found}/${COUNT}`;
    this._bothSides(ctx, (g) => {
      g.fillStyle = 'rgba(12,10,30,0.72)';
      roundRect(g, cx - 330, H - 74, 660, 60, 30);
      g.fill();
      g.strokeStyle = 'rgba(255,215,120,0.6)';
      g.lineWidth = 2;
      g.stroke();
      for (let i = 0; i < COUNT; i++) {
        const x = cx + 120 + i * 34, y = H - 44;
        const on = i < this.found;
        const wr = this.foundWraps[i];
        g.fillStyle = on ? wr.paper : 'rgba(255,255,255,0.15)';
        g.fillRect(x - 12, y - 12, 24, 24);
        g.fillStyle = on ? wr.ribbon : 'rgba(255,255,255,0.25)';
        g.fillRect(x - 2.5, y - 12, 5, 24);
        g.fillRect(x - 12, y - 2.5, 24, 5);
      }
      g.font = 'bold 34px system-ui, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = '#fff3d0';
      g.fillText(label, cx - 85, H - 43);
    });

    // intro hint at the start of each hunt
    if (this.phase === 'hunt' && this.found === 0 && !this.banner) {
      const a = 1 - smoothstep(7, 9, this.phaseT);
      if (a > 0) {
        ctx.save();
        ctx.globalAlpha = a;
        this._bothSides(ctx, (g) => {
          g.fillStyle = 'rgba(25,14,50,0.8)';
          roundRect(g, cx - 640, cy + 85, 1280, 90, 45);
          g.fill();
          g.strokeStyle = 'rgba(255,215,120,0.7)';
          g.lineWidth = 3;
          g.stroke();
        });
        ctx.globalAlpha = a * (0.85 + 0.15 * Math.sin(time * 3));
        textBothSides(ctx, 'Dig in the snow to find 6 hidden presents!', cx, cy, 130,
          { font: 'bold 58px system-ui, sans-serif', color: '#ffffff', glow: 'rgba(255,190,80,0.9)' });
        ctx.restore();
      }
    }

    const celebrating = this.phase === 'celebrate' && this.phaseT > 3.5;
    if (this.banner && !celebrating) this._renderBanner(ctx, this.banner);

    if (celebrating) {
      const k = smoothstep(3.5, 4.2, this.phaseT);
      const pulse = 1 + 0.04 * Math.sin(time * 6);
      ctx.save();
      ctx.globalAlpha = k;
      this._bothSides(ctx, (g) => {
        g.fillStyle = 'rgba(15,8,30,0.6)';
        roundRect(g, cx - 640, cy + 40, 1280, 210, 40);
        g.fill();
      });
      textBothSides(ctx, 'ALL PRESENTS FOUND!', cx, cy, 105,
        { font: `bold ${Math.round(88 * pulse)}px system-ui, sans-serif`, color: '#ffd54f', glow: 'rgba(255,120,60,0.9)' });
      textBothSides(ctx, 'Merry Christmas - everyone cheers!', cx, cy, 195,
        { font: 'bold 46px system-ui, sans-serif', color: '#ffffff', glow: 'rgba(120,200,255,0.8)' });
      ctx.restore();
    }
    if (this.phase === 'refill') {
      ctx.save();
      ctx.globalAlpha = smoothstep(0, 0.5, this.phaseT) * (1 - smoothstep(REFILL_TIME - 0.4, REFILL_TIME, this.phaseT));
      this._bothSides(ctx, (g) => {
        g.fillStyle = 'rgba(20,30,70,0.8)';
        roundRect(g, cx - 400, cy + 87, 800, 86, 43);
        g.fill();
      });
      textBothSides(ctx, 'Hiding new presents...', cx, cy, 130,
        { font: 'bold 60px system-ui, sans-serif', color: '#ffffff', glow: 'rgba(140,200,255,0.9)' });
      ctx.restore();
    }
  }

  _renderBanner(ctx, b) {
    const { W, H } = this;
    const cx = W / 2, cy = H / 2;
    const tin = smoothstep(0, 0.35, b.t), tout = 1 - smoothstep(BANNER_TIME - 0.6, BANNER_TIME, b.t);
    const a = Math.min(tin, tout);
    const pop = 0.7 + 0.3 * tin + (b.t < 0.5 ? Math.sin((b.t / 0.5) * Math.PI) * 0.08 : 0);
    ctx.save();
    ctx.font = 'bold 76px system-ui, sans-serif';
    const tw = ctx.measureText(b.prize).width;
    const size = Math.round(76 * Math.min(1, 1400 / tw) * pop);
    ctx.font = `bold ${size}px system-ui, sans-serif`;
    const pw = Math.max(640, ctx.measureText(b.prize).width + 120);
    ctx.globalAlpha = a;
    this._bothSides(ctx, (g) => {
      g.fillStyle = 'rgba(70,8,20,0.8)';
      roundRect(g, cx - pw / 2, cy + 30, pw, 196 * pop, 40);
      g.fill();
      g.strokeStyle = '#ffd54f';
      g.lineWidth = 5;
      g.stroke();
      g.setLineDash([18, 14]);
      g.strokeStyle = 'rgba(255,255,255,0.5)';
      g.lineWidth = 2;
      roundRect(g, cx - pw / 2 + 12, cy + 42, pw - 24, 196 * pop - 24, 30);
      g.stroke();
      g.setLineDash([]);
    });
    textBothSides(ctx, `You found present ${b.n} of ${COUNT}!`, cx, cy, 30 + 52 * pop,
      { font: `bold ${Math.round(34 * pop)}px system-ui, sans-serif`, color: '#ffd54f' });
    textBothSides(ctx, b.prize, cx, cy, 30 + 128 * pop,
      { font: `bold ${size}px system-ui, sans-serif`, color: '#ffffff', glow: 'rgba(255,170,60,0.95)' });
    ctx.restore();
  }
}

// ------------------------------------------------------------------ drawing helpers

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

// A top-down wrapped gift box centred on the origin, side s.
function drawPresent(g, s, wrap) {
  const h = s / 2;
  g.save();
  g.shadowColor = 'rgba(0,0,0,0.55)';
  g.shadowBlur = 18;
  g.shadowOffsetX = 6;
  g.shadowOffsetY = 8;
  g.fillStyle = wrap.paper;
  roundRect(g, -h, -h, s, s, s * 0.06);
  g.fill();
  g.restore();

  g.save();
  roundRect(g, -h, -h, s, s, s * 0.06);
  g.clip();
  const sh = g.createLinearGradient(-h, -h, h, h);
  sh.addColorStop(0, 'rgba(255,255,255,0.25)');
  sh.addColorStop(0.5, 'rgba(255,255,255,0)');
  sh.addColorStop(1, 'rgba(0,0,0,0.3)');
  // pattern
  g.fillStyle = wrap.dark;
  g.globalAlpha = 0.55;
  if (wrap.pattern === 'dots') {
    for (let y = -h; y < h; y += s / 7)
      for (let x = -h + ((y / (s / 7)) & 1 ? s / 14 : 0); x < h; x += s / 7) {
        g.beginPath();
        g.arc(x, y, s * 0.025, 0, 6.28);
        g.fill();
      }
  } else if (wrap.pattern === 'stripes' || wrap.pattern === 'candy') {
    if (wrap.pattern === 'candy') { g.fillStyle = '#e0203a'; g.globalAlpha = 0.85; }
    g.rotate(Math.PI / 4);
    for (let x = -s; x < s; x += s / 6) g.fillRect(x, -s, s / 14, s * 2);
    g.rotate(-Math.PI / 4);
  } else {
    g.fillStyle = '#ffffff';
    g.globalAlpha = 0.5;
    for (let y = -h + s / 10; y < h; y += s / 5)
      for (let x = -h + s / 10; x < h; x += s / 5) star(g, x, y, s * 0.04);
  }
  g.globalAlpha = 1;
  g.fillStyle = sh;
  g.fillRect(-h, -h, s, s);
  // ribbon cross
  const rw = s * 0.15;
  g.fillStyle = wrap.ribbon;
  g.fillRect(-rw / 2, -h, rw, s);
  g.fillRect(-h, -rw / 2, s, rw);
  g.fillStyle = 'rgba(0,0,0,0.18)';
  g.fillRect(-rw / 2, -h, rw * 0.18, s);
  g.fillRect(-h, -rw / 2, s, rw * 0.18);
  g.fillStyle = 'rgba(255,255,255,0.3)';
  g.fillRect(rw * 0.2, -h, rw * 0.12, s);
  g.fillRect(-h, rw * 0.2, s, rw * 0.12);
  g.restore();

  // bow: two tails, two loops, a knot
  g.save();
  g.fillStyle = wrap.ribbon;
  g.strokeStyle = 'rgba(0,0,0,0.25)';
  g.lineWidth = 2;
  for (const a of [2.2, 0.9]) {
    g.save();
    g.rotate(a);
    g.beginPath();
    g.moveTo(0, -rw * 0.3);
    g.lineTo(s * 0.32, -rw * 0.35);
    g.lineTo(s * 0.28, 0);
    g.lineTo(s * 0.32, rw * 0.35);
    g.lineTo(0, rw * 0.3);
    g.fill();
    g.stroke();
    g.restore();
  }
  for (const a of [-0.7, -0.7 + Math.PI]) {
    g.save();
    g.rotate(a);
    g.beginPath();
    g.ellipse(s * 0.16, 0, s * 0.17, s * 0.1, 0, 0, 6.28);
    g.fill();
    g.stroke();
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.beginPath();
    g.ellipse(s * 0.17, 0, s * 0.09, s * 0.045, 0, 0, 6.28);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.35)';
    g.beginPath();
    g.ellipse(s * 0.15, -s * 0.05, s * 0.08, s * 0.025, 0, 0, 6.28);
    g.fill();
    g.restore();
    g.fillStyle = wrap.ribbon;
  }
  g.beginPath();
  g.arc(0, 0, s * 0.065, 0, 6.28);
  g.fill();
  g.stroke();
  g.fillStyle = 'rgba(255,255,255,0.4)';
  g.beginPath();
  g.arc(-s * 0.015, -s * 0.02, s * 0.025, 0, 6.28);
  g.fill();
  g.restore();
}

// The open box seen from above: glowing golden inside, tissue paper around the rim.
function drawOpenInside(g, s, wrap) {
  const h = s / 2, i = s * 0.15;
  g.save();
  const grd = g.createRadialGradient(0, 0, 4, 0, 0, h);
  grd.addColorStop(0, '#fffbe0');
  grd.addColorStop(0.35, '#ffd65a');
  grd.addColorStop(1, '#b8650f');
  g.fillStyle = grd;
  roundRect(g, -h + i, -h + i, s - i * 2, s - i * 2, s * 0.04);
  g.fill();
  // inner wall shading for depth
  g.strokeStyle = 'rgba(60,20,0,0.55)';
  g.lineWidth = s * 0.035;
  g.stroke();
  g.strokeStyle = wrap.dark;
  g.lineWidth = 3;
  roundRect(g, -h + i - 2, -h + i - 2, s - i * 2 + 4, s - i * 2 + 4, s * 0.05);
  g.stroke();
  // tissue paper points
  const tissue = ['#ffffff', '#ff8fb8', '#9fe7ff'];
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2 + 0.3;
    const rx = Math.cos(a) * (h - i), ry = Math.sin(a) * (h - i);
    g.fillStyle = tissue[k % 3];
    g.globalAlpha = 0.85;
    g.beginPath();
    g.moveTo(rx * 1.02, ry * 1.02);
    g.lineTo(rx * 0.6 + Math.cos(a + 1.4) * s * 0.06, ry * 0.6 + Math.sin(a + 1.4) * s * 0.06);
    g.lineTo(rx * 0.7 + Math.cos(a - 1.4) * s * 0.07, ry * 0.7 + Math.sin(a - 1.4) * s * 0.07);
    g.fill();
  }
  g.globalAlpha = 1;
  g.fillStyle = '#ffffff';
  star(g, 0, 0, s * 0.12);
  g.restore();
}

function star(g, x, y, r) {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  g.closePath();
  g.fill();
}

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
