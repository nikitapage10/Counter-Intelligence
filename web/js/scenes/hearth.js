// FIRESIDE
// Looking straight down into a stone fire pit in a log cabin at night (lantern backdrop: hands glow
// warm). Flames and sparks are 3D particles in perspective: sparks rise toward you, swelling and
// streaking past as they climb on the fire's updraft. Touch the fire to stoke it (a roaring spark
// fountain); touch the hearth stones to stir up swirling embers and write glowing ember trails that
// slowly cool to ash. Cups become steaming mugs of cocoa. Music: the fire breathes with the bass,
// sparks fly on every beat, and a drop sets off a huge flare.

import { clamp, rand, glowSprite, textBothSides, loadImage } from '../fx.js';
import { sfx } from '../sfx.js';
import { proj, beatOf, makeCanvas, shadowSprite } from './xmas-common.js';

const FIRE = { x: 980, y: 478, r: 220 };
const MAX_SPARKS = 800;

export default class HearthScene {
  static id = 'hearth';
  static touchFx = { trails: false }; // touch FX layer: no finger trails (the scene draws its own)
  static cupArt = true;
  static title = 'Fireside';
  static kind = 'ambient';
  // lantern's night shade is moonlight-blue; the tint turns it into warm firelight
  static backdrop = { image: 'bg-hearth.jpg', fx: 'lantern', night: 0.36, tint: [1.9, 1.2, 0.75], glow: [0.62, 0.6, 0.72], snow: 0, veil: 0.08, atmos: [0.18, 0.08, 0.03], dim: 1 };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.ownSounds = true;
    this.mugImg = loadImage('cocoa-mug.png');
    this.trail = makeCanvas(this.W / 2, this.H / 2);
    this.tg = this.trail.getContext('2d');
    this.spr = {
      white: glowSprite('255,245,220', 64),
      yellow: glowSprite('255,200,90', 64),
      orange: glowSprite('255,120,30', 64),
      red: glowSprite('220,50,10', 64),
      core: glowSprite('255,140,40', 256),
      steam: glowSprite('235,235,240', 64),
    };
    this.reset();
  }

  reset() {
    this.time = 0;
    this.sparks = [];
    this.flames = [];
    this.steam = [];
    this.mugs = new Map();
    this.heat = 0.5;
    this.flare = 0;
    this.idle = 0;
    this.prev = [];
    this.cool = {};
    this.crackle = 2;
    this.tg.clearRect(0, 0, this.trail.width, this.trail.height);
  }

  _sound(name, x, opts, cool) {
    if ((this.cool[name] || 0) > this.time) return;
    this.cool[name] = this.time + cool;
    sfx.play(name, { x, ...opts });
  }

  _spark(x, y, z, vx, vy, vz, heat = 1, size = 1) {
    if (this.sparks.length >= MAX_SPARKS) return;
    this.sparks.push({ x, y, z, vx, vy, vz, life: rand(1.4, 3) * heat, max: 3, heat, size: size * rand(0.6, 1.3), px: null, py: null, w: rand(0, 6) });
  }

  // a fountain of sparks from the fire
  _fountain(n, power = 1) {
    for (let i = 0; i < n; i++) {
      const a = rand(0, 6.28), r = Math.sqrt(Math.random()) * FIRE.r * 0.7;
      const x = FIRE.x + Math.cos(a) * r, y = FIRE.y + Math.sin(a) * r * 0.9;
      this._spark(x, y, rand(20, 80), Math.cos(a) * rand(20, 140) * power, Math.sin(a) * rand(20, 140) * power, rand(220, 520) * power, rand(0.8, 1.2));
    }
  }

  update(dt, field) {
    this.time += dt;
    const { W, H } = this, beat = beatOf(this.app);
    const touches = field.touches.map((t) => ({ x: t.x * W, y: t.y * H }));
    this.idle = touches.length ? 0 : this.idle + dt;

    // --- touches: stoke the fire or stir up embers + draw cooling ember trails
    const g = this.tg;
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.lineCap = 'round';
    for (const t of touches) {
      let prev = null, bd = 120;
      for (const p of this.prev) { const d = Math.hypot(p.x - t.x, p.y - t.y); if (d < bd) { bd = d; prev = p; } }
      const vx = prev ? (t.x - prev.x) / Math.max(dt, 1e-3) : 0, vy = prev ? (t.y - prev.y) / Math.max(dt, 1e-3) : 0;
      const dFire = Math.hypot(t.x - FIRE.x, (t.y - FIRE.y) * 1.1);
      if (dFire < FIRE.r * 1.1) {
        this.heat = Math.min(2.2, this.heat + dt * 1.2);
        if (Math.random() < dt * 40) this._fountain(3, 1.2);
        this._sound('fire', t.x / W, { vol: 0.45 }, 0.9);
      } else {
        // embers swirl up around the hand
        const n = Math.random() < dt * 30 ? 2 : 0;
        for (let k = 0; k < n; k++) {
          const a = rand(0, 6.28);
          this._spark(t.x + Math.cos(a) * 30, t.y + Math.sin(a) * 30, 5, -Math.sin(a) * 120 + vx * 0.3, Math.cos(a) * 120 + vy * 0.3, rand(80, 220), rand(0.6, 1), 1.1);
        }
        if (!prev) this._sound('fire', t.x / W, { vol: 0.25, pitch: 1.4 }, 0.6);
      }
      if (prev && bd > 1) {
        // glowing ember line (half-res layer)
        g.strokeStyle = 'rgba(255,120,30,0.55)';
        g.lineWidth = 9;
        g.beginPath();
        g.moveTo(prev.x / 2, prev.y / 2);
        g.lineTo(t.x / 2, t.y / 2);
        g.stroke();
        g.strokeStyle = 'rgba(255,230,160,0.7)';
        g.lineWidth = 3;
        g.stroke();
      }
    }
    g.restore();
    this.prev = touches;
    // the trails cool: fade every few frames
    this._fadeT = (this._fadeT || 0) + dt;
    if (this._fadeT > 0.08) {
      this._fadeT = 0;
      g.globalCompositeOperation = 'destination-out';
      g.fillStyle = 'rgba(0,0,0,0.035)';
      g.fillRect(0, 0, this.trail.width, this.trail.height);
      g.globalCompositeOperation = 'source-over';
    }

    // --- music: the fire breathes with the bass
    if (this.app.music) {
      this.heat = Math.max(this.heat, 0.5 + beat.bass * 0.9);
      if (beat.onBeat) this._fountain(Math.round(10 + beat.bass * 30), 0.9 + beat.bass * 0.5);
    }
    if (beat.drop) this._bigFlare();
    this.heat += (0.5 - this.heat) * dt * 0.35;
    this.flare = Math.max(0, this.flare - dt * 0.8);

    // --- ambient crackle: a pop of sparks now and then
    this.crackle -= dt;
    if (this.crackle <= 0) {
      this.crackle = rand(2.5, 6);
      this._fountain(Math.round(rand(10, 25)), 1);
      sfx.play('fire', { x: FIRE.x / W, vol: 0.22 });
    }
    // steady trickle of sparks
    if (Math.random() < dt * 12 * this.heat) this._fountain(1, 0.9);

    // --- flames: soft tongues rising from the bed of embers
    const fl = this.flames;
    const fw = 22 * (0.6 + this.heat * 0.6 + this.flare);
    for (let k = 0; k < fw * dt * 3; k++) {
      const a = rand(0, 6.28), r = Math.sqrt(Math.random()) * FIRE.r * 0.6;
      fl.push({ x: FIRE.x + Math.cos(a) * r, y: FIRE.y + Math.sin(a) * r * 0.9, z: 0, vz: rand(80, 200) * (0.7 + this.heat * 0.4), life: rand(0.5, 1), max: 1, s: rand(70, 140) * (0.8 + this.heat * 0.3) });
    }
    for (const f of fl) { f.z += f.vz * dt; f.life -= dt; f.x += (FIRE.x - f.x) * dt * 0.6; f.y += (FIRE.y - f.y) * dt * 0.6; }
    this.flames = fl.filter((f) => f.life > 0);

    // --- sparks: updraft + swirling turbulence; they cool from white to red and wink out
    const t = this.time;
    for (const s of this.sparks) {
      const dx = s.x - FIRE.x, dy = s.y - FIRE.y, d = Math.hypot(dx, dy) + 1;
      const swirl = 90 / (1 + d / 300);
      s.vx += (-dy / d * swirl + Math.sin(s.y * 0.012 + t * 1.3 + s.w) * 70) * dt;
      s.vy += (dx / d * swirl + Math.cos(s.x * 0.011 + t * 1.1) * 70) * dt;
      s.vz += (60 - s.vz * 0.4) * dt;
      s.vx *= 1 - dt * 0.4;
      s.vy *= 1 - dt * 0.4;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      s.life -= dt;
    }
    this.sparks = this.sparks.filter((s) => s.life > 0 && s.z < 1500);

    // --- mugs follow their cups and steam
    for (const c of this.app.cups.cups) { const m = this.mugs.get(c.id); if (m) { m.x = c.x * W; m.y = c.y * H; } }
    for (const m of this.mugs.values()) {
      m.grow = Math.min(1, m.grow + dt * 3);
      m.bob = Math.max(0, m.bob - dt * 3);
      if (beat.onBeat) m.bob = 1;
      if (Math.random() < dt * 9) this.steam.push({ x: m.x + rand(-25, 25), y: m.y + rand(-25, 25), z: 30, vz: rand(40, 70), vx: rand(-10, 10), vy: rand(-10, 10), life: rand(2.5, 4), max: 4, s: rand(40, 64), w: rand(0, 6) });
    }
    for (const p of this.steam) {
      p.z += p.vz * dt;
      p.x += (p.vx + Math.sin(t * 1.4 + p.w + p.z * 0.02) * 22) * dt;
      p.y += (p.vy + Math.cos(t * 1.1 + p.w) * 12) * dt;
      for (const h of touches) { const dx = p.x - h.x, dy = p.y - h.y, d = Math.hypot(dx, dy) || 1; if (d < 180) { p.vx += (dx / d) * 300 * dt; p.vy += (dy / d) * 300 * dt; } }
      p.s += dt * 18;
      p.life -= dt;
    }
    this.steam = this.steam.filter((p) => p.life > 0);
  }

  _bigFlare() {
    this.flare = 1.2;
    this.heat = 2.2;
    this._fountain(260, 1.8);
    for (let i = 0; i < 80; i++) {
      const a = (i / 80) * 6.283;
      this._spark(FIRE.x + Math.cos(a) * 60, FIRE.y + Math.sin(a) * 60, 60, Math.cos(a) * 700, Math.sin(a) * 700, rand(200, 420), 1.2, 1.3);
    }
    this.app.backdrop.splash(FIRE.x / this.W, FIRE.y / this.H, 2.5, 4);
    sfx.play('boom', { x: 0.5, vol: 0.5 });
    sfx.play('fire', { x: 0.5, vol: 0.7 });
  }

  onEvent(name, e) {
    const { W, H } = this, x = (e.x ?? 0.5) * W, y = (e.y ?? 0.5) * H;
    if (name === 'cupAdded') {
      this.mugs.set(e.id, { x, y, rot: rand(-0.6, 0.6) + (x < W / 2 ? Math.PI : 0), grow: 0, bob: 0 });
      sfx.play('clink', { x: e.x, vol: 0.5, pitch: 0.8 });
    } else if (name === 'cupRemoved') {
      this.mugs.delete(e.id);
      for (let i = 0; i < 20; i++) this.steam.push({ x: x + rand(-40, 40), y: y + rand(-40, 40), z: rand(20, 60), vz: rand(60, 120), vx: rand(-40, 40), vy: rand(-40, 40), life: rand(1.5, 2.5), max: 2.5, s: rand(40, 60), w: rand(0, 6) });
      sfx.play('whoosh', { x: e.x, vol: 0.3, pitch: 1.4 });
    } else if (name === 'bounce') {
      this._fountain(60, 1.3);
      sfx.play('fire', { x: e.x ?? 0.5, vol: 0.5 });
    }
  }

  render(ctx) {
    const { W, H } = this, t = this.time;
    // ember trails on the stones
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(this.trail, 0, 0, W, H);

    // breathing glow over the bed of embers
    const breathe = 0.75 + 0.12 * Math.sin(t * 2.3) + 0.08 * Math.sin(t * 5.1) + (this.heat - 0.5) * 0.35 + this.flare * 0.5;
    const R = FIRE.r * (1.6 + this.heat * 0.35 + this.flare * 0.6);
    ctx.globalAlpha = clamp(breathe * 0.55, 0, 1);
    ctx.drawImage(this.spr.core, FIRE.x - R, FIRE.y - R, R * 2, R * 2);
    ctx.globalAlpha = 1;

    // flames
    for (const f of this.flames) {
      const [x, y, k] = proj(W, H, f.x, f.y, f.z);
      const a = f.life / f.max;
      const s = f.s * k * (0.5 + (1 - a) * 0.8);
      ctx.globalAlpha = a * 0.35;
      ctx.drawImage(a > 0.6 ? this.spr.yellow : this.spr.orange, x - s / 2, y - s / 2, s, s);
    }
    ctx.restore();

    // mugs (normal blending) with a warm rim glow
    for (const m of this.mugs.values()) {
      const S = 250 * m.grow * (1 + Math.sin(m.bob * Math.PI) * 0.05);
      ctx.drawImage(shadowSprite(), m.x - S * 0.5 + 14, m.y - S * 0.5 + 18, S * 1.05, S * 1.05);
      ctx.save();
      ctx.translate(m.x, m.y);
      ctx.rotate(m.rot);
      if (this.mugImg.ready) ctx.drawImage(this.mugImg, -S / 2, -S / 2, S, S);
      else {
        ctx.fillStyle = '#c62828';
        ctx.beginPath(); ctx.arc(0, 0, S * 0.36, 0, 6.283); ctx.fill();
        ctx.fillStyle = '#5d3a22';
        ctx.beginPath(); ctx.arc(0, 0, S * 0.3, 0, 6.283); ctx.fill();
      }
      ctx.restore();
    }
    // steam rising toward the viewer
    ctx.save();
    for (const p of this.steam) {
      const [x, y, k] = proj(W, H, p.x, p.y, p.z);
      const a = p.life / p.max;
      const s = p.s * k;
      ctx.globalAlpha = Math.min(1, a * 1.2) * Math.min(1, (p.z - 30) / 40) * 0.65;
      ctx.drawImage(this.spr.steam, x - s / 2, y - s / 2, s, s);
    }
    ctx.restore();

    // sparks: hot streaks that swell as they rise toward the camera
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (const s of this.sparks) {
      const [x, y, k] = proj(W, H, s.x, s.y, s.z);
      const a = clamp(s.life / 1.2, 0, 1);
      const temp = clamp(s.life / s.max * s.heat, 0, 1);
      const spr = temp > 0.7 ? this.spr.white : temp > 0.45 ? this.spr.yellow : temp > 0.2 ? this.spr.orange : this.spr.red;
      const size = (14 + s.z * 0.01) * s.size * k * (0.8 + 0.2 * Math.sin(t * 20 + s.w));
      if (s.px != null) {
        ctx.strokeStyle = temp > 0.45 ? `rgba(255,200,110,${a * 0.6})` : `rgba(255,110,30,${a * 0.5})`;
        ctx.lineWidth = Math.max(1.5, size * 0.18);
        ctx.beginPath();
        ctx.moveTo(s.px, s.py);
        ctx.lineTo(x, y);
        ctx.stroke();
      }
      ctx.globalAlpha = a;
      ctx.drawImage(spr, x - size / 2, y - size / 2, size, size);
      s.px = x;
      s.py = y;
    }
    ctx.restore();

    if (this.idle > 6 && this.time > 3) {
      const a = clamp((this.idle - 6) / 1.5, 0, 1) * (0.8 + 0.2 * Math.sin(t * 2));
      ctx.save();
      ctx.globalAlpha = a;
      const msg = Math.floor(t / 7) % 2 ? 'DRAW ON THE HEARTH WITH GLOWING EMBERS' : 'TOUCH THE FIRE TO STOKE IT';
      textBothSides(ctx, msg, W / 2, H / 2, 368, { font: '700 32px system-ui, sans-serif', color: '#ffe9cc', glow: 'rgba(30,8,0,0.95)' });
      ctx.restore();
    }
  }
}
