// SNOW FIELD
// The island is covered in fresh snow. Hands and fingers plow trails through it (revealing the
// photo of a frosty flagstone patio and a hidden holiday message underneath), snow drifts pile up around drinks, penguins waddle
// about leaving footprints, and new snow slowly falls and fills everything back in.
// Hands: HOVER = falling flakes swirl into a snowball that grows in your hand, and the penguins
// get curious and waddle over to look up at you. TOUCH = the snowball is thrown (it arcs out
// ahead of you and splats into a pile, penguins hop), and the hand plows through the snow.

import { sfx } from '../sfx.js';
import { drawCharacter, sprites } from './winter-common.js';
import { Snowfall, Sparkles, clamp, rand, smoothstep, makeNoise, glowSprite } from '../fx.js';
import { Hands } from './hands.js';
import { sphereSprite, shadowSprite } from './xmas-common.js';

const rotOf = (h) => h.edgeRot ?? h.rot;
const BALL_AHEAD = 80; // the snowball sits just ahead of the fingertips

const CELL = 4; // snow simulation cell size in canvas px
const CORNER_LIGHTS = [[119, 37, 0], [1862, 44, 2], [37, 875, 4], [1862, 956, 1]]; // bulbs in bg-snowfield.jpg

export default class SnowScene {
  static id = 'snow';
  static cupArt = true;
  static title = 'Snow Field';
  // Hybrid: frosty slate flagstones with warm string lights lie under the code-simulated snow.
  // (The falling flakes stay code-drawn: they land and refill the trails, so the GPU snow is off.)
  static cornerLights = CORNER_LIGHTS;
  static backdrop = { image: 'bg-snowfield.jpg', fx: 'still', snow: 0, vignette: 0.25, veil: 0.2, atmos: [0.08, 0.06, 0.05] };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.gw = Math.ceil(this.W / CELL);
    this.gh = Math.ceil(this.H / CELL);
    const n = this.gw * this.gh;
    this.snow = new Float32Array(n);
    this.delta = new Float32Array(n);
    this.touchS = new Float32Array(n);
    this.objS = new Float32Array(n);
    this.target = new Float32Array(n);
    this.drift = new Float32Array(n);
    this._tmp = new Float32Array(n);
    this.grain = new Float32Array(n);
    const noise = makeNoise(7);
    for (let y = 0; y < this.gh; y++)
      for (let x = 0; x < this.gw; x++) this.grain[y * this.gw + x] = noise(x / 22, y / 22, 3) - 0.5;

    this.snowCanvas = document.createElement('canvas');
    this.snowCanvas.width = this.gw;
    this.snowCanvas.height = this.gh;
    this.snowCtx = this.snowCanvas.getContext('2d');
    this.img = this.snowCtx.createImageData(this.gw, this.gh);

    this.ground = this._makeGround();
    this.fall = new Snowfall(this.W, this.H, 200);
    this.fx = new Sparkles();
    this.sprites = sprites('penguin', 'penguin-chick');
    this.glints = Array.from({ length: 160 }, () => ({ x: Math.random() * this.W, y: Math.random() * this.H, ph: Math.random() * 6.28, sp: rand(1.5, 4) }));
    this.time = 0;
    this._objTimer = 0;
    this.hands = new Hands();
    this.throws = [];
    this.reset();
  }

  reset() {
    this.snow.fill(1);
    this.penguins = Array.from({ length: 7 }, (_, i) => new Penguin(this, i));
    // three chicks, each toddling after a parent
    for (const i of [0, 2, 4]) {
      const c = new Penguin(this, 7 + i, this.penguins[i]);
      this.penguins.push(c);
    }
  }

  // ------------------------------------------------------------------ ground (under the snow)

  // Transparent layer with the hidden message; the photo backdrop shows through around it.
  _makeGround() {
    const c = document.createElement('canvas');
    c.width = this.W;
    c.height = this.H;
    const g = c.getContext('2d');
    const { W, H } = this;
    g.save();
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    // a dark halo first so the lettering reads on the busy photo
    g.font = `bold ${Math.round(H * 0.2)}px Georgia, 'Times New Roman', serif`;
    g.shadowColor = 'rgba(0,0,0,0.95)';
    g.shadowBlur = 40;
    g.fillStyle = 'rgba(0,0,0,0.6)';
    g.fillText('Happy Holidays', W / 2, H * 0.45);
    g.shadowColor = 'rgba(255,190,90,0.95)';
    g.shadowBlur = 34;
    g.fillStyle = '#fff1c9';
    g.fillText('Happy Holidays', W / 2, H * 0.45);
    g.shadowBlur = 8;
    g.fillText('Happy Holidays', W / 2, H * 0.45);
    g.font = `${Math.round(H * 0.06)}px Georgia, serif`;
    g.shadowColor = 'rgba(0,0,0,0.95)';
    g.shadowBlur = 20;
    g.fillStyle = 'rgba(0,0,0,0.6)';
    g.fillText('❄  draw in the snow  ❄', W / 2, H * 0.66);
    g.shadowColor = 'rgba(255,170,60,0.9)';
    g.shadowBlur = 16;
    g.fillStyle = '#ffd98a';
    g.fillText('❄  draw in the snow  ❄', W / 2, H * 0.66);
    g.restore();
    return c;
  }

  // ---------------------------------------------------------------------------- simulation

  _sampleField(field) {
    const { gw, gh } = this;
    for (let y = 0; y < gh; y++) {
      const ny = (y + 0.5) / gh;
      for (let x = 0; x < gw; x++) {
        const nx = (x + 0.5) / gw;
        const i = y * gw + x;
        this.touchS[i] = field.sample(field.touch, nx, ny);
        this.objS[i] = field.sample(field.object, nx, ny);
      }
    }
  }

  // Snow drifts: blur the object mask so snow piles up in a soft ring around each object.
  _updateDrift() {
    const { gw, gh } = this;
    this.drift.set(this.objS);
    boxBlur(this.drift, this._tmp, gw, gh, 9);
    boxBlur(this.drift, this._tmp, gw, gh, 9);
    for (let i = 0; i < this.drift.length; i++) {
      const o = this.objS[i];
      this.target[i] = o > 0.4 ? 0 : 1 + Math.min(1.3, this.drift[i] * 3.2);
    }
  }

  update(dt, field) {
    this.time += dt;
    const { gw, gh, snow, delta, touchS } = this;
    this._sampleField(field);
    // a soft whoosh when a hand lands in the snow (rate-limited)
    this._sndT = (this._sndT || 0) - dt;
    if (field.touches.length > (this._nTouch || 0) && this._sndT <= 0) {
      this._sndT = 0.5;
      sfx.play('whoosh', { x: field.touches[field.touches.length - 1].x, vol: 0.3, pitch: 1.3 });
    }
    this._nTouch = field.touches.length;
    this._objTimer -= dt;
    if (this._objTimer <= 0) {
      this._objTimer = 0.25;
      this._updateDrift();
    }

    // Plow: snow under a touch flows "downhill" in touch strength - outward from the hand -
    // which builds little ridges along the edges of every trail.
    delta.fill(0);
    const rate = Math.min(1, 32 * dt);
    for (let y = 1; y < gh - 1; y++) {
      for (let x = 1; x < gw - 1; x++) {
        const i = y * gw + x;
        const t = touchS[i];
        if (t < 0.05 || snow[i] < 0.001) continue;
        const amt = snow[i] * rate * t;
        delta[i] -= amt;
        let sum = 0;
        const nb = [i - 1, i + 1, i - gw, i + gw, i - gw - 1, i - gw + 1, i + gw - 1, i + gw + 1];
        for (const j of nb) sum += Math.max(0, t - touchS[j]);
        if (sum > 0.0001) {
          const keep = 0.92; // a little snow "compacts" away
          for (const j of nb) {
            const w = Math.max(0, t - touchS[j]);
            if (w > 0) delta[j] += (amt * keep * w) / sum;
          }
        }
      }
    }

    // Relax towards the target depth (refill), and soften sharp ridges a little.
    const refill = dt / Math.max(1, this.app.config.snowRefillSec);
    for (let y = 1; y < gh - 1; y++) {
      for (let x = 1; x < gw - 1; x++) {
        const i = y * gw + x;
        const avg = (snow[i - 1] + snow[i + 1] + snow[i - gw] + snow[i + gw]) * 0.25;
        delta[i] += (avg - snow[i]) * 0.04;
        const tg = this.target[i];
        const r = tg > snow[i] ? refill : refill * 0.6;
        delta[i] += (tg - snow[i]) * r * (this.objS[i] > 0.4 ? 8 : 1);
      }
    }
    for (let i = 0; i < snow.length; i++) snow[i] = clamp(snow[i] + delta[i], 0, 3);

    // Hands hovering blow the falling flakes aside.
    const repel = field.hovers.concat(field.touches).map((b) => ({ x: b.x * this.W, y: b.y * this.H, r: 170 }));
    this.fall.update(dt, this.time, repel, (x, y) => this.addSnow(x, y, 0.03, 1));

    // hands: hover packs a snowball, touch throws it
    this.hands.update(dt, field, this.W, this.H);
    for (const h of this.hands.list) {
      if (h.state === 'hover') h.ball = Math.min(1, (h.ball || 0) + dt / 2.2);
      if (h.tapped && (h.ball || 0) > 0.15) this.throwBall(h);
      if (h.state === 'touch') h.ball = 0;
    }
    for (const b of this.throws) {
      b.t += dt;
      const k = Math.min(1, b.t / b.dur);
      b.x = b.x0 + (b.x1 - b.x0) * k; b.y = b.y0 + (b.y1 - b.y0) * k;
      b.z = 60 * (1 - k) + Math.sin(k * Math.PI) * 140;
      b.spin += dt * 8;
      if (k >= 1 && !b.done) {
        b.done = true;
        this.addSnow(b.x1, b.y1, 0.5 + b.size * 0.9, Math.round(5 + b.size * 6));
        this.fx.burst(b.x1, b.y1, { count: Math.round(20 + b.size * 30), color: '240,248,255', speed: 260 + b.size * 200, size: 16, life: 0.7 });
        this.fx.ring(b.x1, b.y1, { color: '225,240,255', radius: 120 + b.size * 120, life: 0.5, width: 5 });
        sfx.play('pop', { x: b.x1 / this.W, vol: 0.35 + b.size * 0.2, pitch: 0.55 });
        sfx.play('whoosh', { x: b.x1 / this.W, vol: 0.2, pitch: 1.6 });
        for (const p of this.penguins) if (Math.hypot(p.x - b.x1, p.y - b.y1) < 260) p.startle(b.x1, b.y1);
      }
    }
    this.throws = this.throws.filter((b) => !b.done);

    for (const p of this.penguins) p.update(dt, field);
    this.fx.update(dt);
  }

  ballPos(h) {
    const r = rotOf(h);
    return [h.x + Math.sin(r) * BALL_AHEAD, h.y - Math.cos(r) * BALL_AHEAD];
  }

  throwBall(h) {
    const r = rotOf(h), [x0, y0] = this.ballPos(h), d = 240 + h.ball * 160;
    this.throws.push({ x0, y0, x1: x0 + Math.sin(r) * d, y1: y0 - Math.cos(r) * d, x: x0, y: y0, z: 60, t: 0, dur: 0.45 + h.ball * 0.15, size: h.ball, spin: 0 });
    sfx.play('whoosh', { x: x0 / this.W, vol: 0.3, pitch: 1.2 });
    h.ball = 0;
  }

  renderHands(ctx) {
    const spr = sphereSprite([238, 246, 255], 96, 0.75);
    // snowballs in flight
    for (const b of this.throws) {
      const R = 12 + b.size * 22, sh = R * 2.4;
      ctx.globalAlpha = 0.45;
      ctx.drawImage(shadowSprite(), b.x - sh / 2 + b.z * 0.2, b.y - sh / 4 + b.z * 0.25, sh, sh / 2);
      ctx.globalAlpha = 1;
      const s = R * 2 * (1 + b.z / 900);
      ctx.drawImage(spr, b.x - s / 2, b.y - s / 2, s, s);
    }
    // snowballs being packed in hovering hands: flakes spiral in, the ball grows
    for (const h of [...this.hands.list, ...this.hands.fading]) {
      const a = h.hover, k = h.ball || 0;
      if (a < 0.03 || k <= 0) continue;
      const [x, y] = this.ballPos(h), R = 8 + k * 22;
      ctx.save();
      ctx.globalAlpha = a * 0.35;
      ctx.drawImage(shadowSprite(), x - R * 1.4 + 10, y - R * 0.6 + 14, R * 2.8, R * 1.4);
      ctx.globalAlpha = a * 0.9;
      for (let i = 0; i < 9; i++) {
        const ph = (this.time * 0.9 + i / 9) % 1, ang = i * 2.1 + this.time * 3;
        const rr = R + (1 - ph) * 90;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(x + Math.cos(ang + ph * 4) * rr, y + Math.sin(ang + ph * 4) * rr, 2 + ph * 2, 0, 6.283); ctx.fill();
      }
      ctx.globalAlpha = a;
      ctx.drawImage(spr, x - R, y - R, R * 2, R * 2);
      if (k >= 1) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = a * (0.3 + 0.2 * Math.sin(this.time * 6));
        ctx.drawImage(glowSprite('200,230,255', 64), x - R * 2, y - R * 2, R * 4, R * 4);
      }
      ctx.restore();
    }
  }

  addSnow(px, py, amount, radius) {
    const cx = Math.floor(px / CELL), cy = Math.floor(py / CELL);
    for (let y = cy - radius; y <= cy + radius; y++)
      for (let x = cx - radius; x <= cx + radius; x++) {
        if (x < 0 || y < 0 || x >= this.gw || y >= this.gh) continue;
        const i = y * this.gw + x;
        if (this.objS[i] < 0.4) this.snow[i] = Math.min(3, this.snow[i] + amount);
      }
  }

  snowAt(px, py) {
    const x = clamp(Math.floor(px / CELL), 0, this.gw - 1), y = clamp(Math.floor(py / CELL), 0, this.gh - 1);
    return this.snow[y * this.gw + x];
  }

  onEvent(name, e) {
    if (name === 'cupRemoved') {
      const x = e.x * this.W, y = e.y * this.H;
      this.fx.burst(x, y, { count: 70, color: '255,230,160', speed: 420, size: 26 });
      sfx.play('sparkle', { x: e.x, vol: 0.5 });
      this.fx.ring(x, y, { radius: 320 });
      this.addSnow(x, y, 0.8, 14);
    } else if (name === 'cupAdded') {
      this.fx.ring(e.x * this.W, e.y * this.H, { radius: 90, life: 0.6, width: 6 });
    } else if (name === 'bounce') {
      const x = (e.x ?? 0.5) * this.W, y = (e.y ?? 0.5) * this.H;
      this.fx.ring(x, y, { radius: 500, life: 1.1, width: 14 });
      for (const p of this.penguins) p.startle(x, y);
    }
  }

  // -------------------------------------------------------------------------------- render

  render(ctx) {
    const { gw, gh, snow } = this;
    ctx.drawImage(this.ground, 0, 0);

    // Snow surface, lit from the top-left so trails and drifts read as 3D.
    const d = this.img.data;
    for (let y = 0; y < gh; y++) {
      for (let x = 0; x < gw; x++) {
        const i = y * gw + x;
        const s = snow[i];
        const o = i * 4;
        if (s < 0.02) { d[o + 3] = 0; continue; }
        const l = x > 0 ? snow[i - 1] : s, r = x < gw - 1 ? snow[i + 1] : s;
        const u = y > 0 ? snow[i - gw] : s, dn = y < gh - 1 ? snow[i + gw] : s;
        const slope = (l - r) + (u - dn);
        let light = 0.86 + clamp(slope * 1.6, -0.42, 0.22) + this.grain[i] * 0.07 + Math.min(0.08, (s - 1) * 0.06);
        light = clamp(light, 0.35, 1.08);
        const shadowTint = clamp(0.92 - light, 0, 0.5);
        d[o] = clamp(238 * light - shadowTint * 60, 0, 255);
        d[o + 1] = clamp(244 * light - shadowTint * 25, 0, 255);
        d[o + 2] = clamp(255 * Math.min(1.05, light + 0.1), 0, 255);
        d[o + 3] = 255 * smoothstep(0.1, 0.75, s);
      }
    }
    this.snowCtx.putImageData(this.img, 0, 0);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(this.snowCanvas, 0, 0, this.W, this.H);
    ctx.restore();

    // Glints of light twinkling on deep snow.
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // the photo's warm string lights glowing up through the snow at the corners (tint, then core)
    ctx.globalCompositeOperation = 'multiply';
    for (const [x, y, ph] of this.constructor.cornerLights) {
      ctx.globalAlpha = 0.45 + 0.08 * Math.sin(this.time * 1.7 + ph);
      ctx.drawImage(glowSprite('255,150,60', 128), x - 220, y - 220, 440, 440);
    }
    ctx.globalCompositeOperation = 'lighter';
    for (const [x, y, ph] of this.constructor.cornerLights) {
      ctx.globalAlpha = 0.5 + 0.1 * Math.sin(this.time * 1.7 + ph);
      ctx.drawImage(glowSprite('255,150,50', 128), x - 60, y - 60, 120, 120);
    }
    ctx.globalAlpha = 1;
    for (const g of this.glints) {
      const tw = Math.sin(this.time * g.sp + g.ph);
      if (tw < 0.75 || this.snowAt(g.x, g.y) < 0.6) continue;
      const a = (tw - 0.75) * 4;
      ctx.globalAlpha = a;
      ctx.fillStyle = '#fff';
      ctx.fillRect(g.x - 1, g.y - 7 * a, 2, 14 * a);
      ctx.fillRect(g.x - 7 * a, g.y - 1, 14 * a, 2);
    }
    ctx.restore();

    for (const p of this.penguins) p.render(ctx);
    this.fall.render(ctx);
    this.renderHands(ctx);
    this.fx.render(ctx);
  }
}

// ------------------------------------------------------------------------------- penguins

class Penguin {
  constructor(scene, i, parent = null) {
    this.s = scene;
    this.parent = parent;
    this.x = rand(0.15, 0.85) * scene.W;
    this.y = rand(0.2, 0.8) * scene.H;
    this.heading = Math.random() * Math.PI * 2;
    this.turn = 0;
    this.speed = 0;
    this.mode = 'walk';
    this.timer = rand(2, 6);
    this.phase = Math.random() * 6.28;
    this.lastStep = 0;
    this.spin = 0;
    this.scale = parent ? rand(1.15, 1.3) : rand(1.45, 1.75);
    if (parent) { this.x = parent.x - 40; this.y = parent.y + 20; }
    this.scarf = ['#e53935', '#43a047', '#1e88e5', '#fdd835', '#8e24aa', '#fb8c00', '#00acc1'][i % 7];
  }

  startle(x, y) {
    if (Math.hypot(this.x - x, this.y - y) < 600) {
      this.mode = 'hop';
      this.timer = 0.5;
    }
  }

  update(dt, field) {
    const s = this.s;
    const W = s.W, H = s.H;
    this.timer -= dt;

    // React to hands: run from a hand on the snow, waddle over to look at one held above it
    let fleeX = 0, fleeY = 0, near = Infinity, curious = null, cd = 680;
    for (const h of s.hands.list) {
      const dx = this.x - h.x, dy = this.y - h.y;
      const d = Math.hypot(dx, dy);
      if (h.state === 'touch') {
        if (d < near) near = d;
        if (d < 260) { fleeX += dx / (d + 1); fleeY += dy / (d + 1); }
      } else if (d < cd && h.hover > 0.5) { cd = d; curious = h; }
    }
    this.looking = false;
    const touchedNow = field.touches.some((t) => Math.hypot(this.x - t.x * W, this.y - t.y * H) < 45 * this.scale);
    if (touchedNow && this.mode !== 'spin') {
      this.mode = 'spin';
      this.timer = 1.1;
      s.fx.burst(this.x, this.y, { count: 14, color: '255,240,180', speed: 200, size: 14, life: 0.7 });
      sfx.play('pop', { x: this.x / W, vol: 0.45, pitch: 1.4 });
    }

    let targetSpeed = 38;
    if (this.mode === 'spin') {
      this.spin += dt * 16;
      targetSpeed = 0;
      if (this.timer <= 0) { this.mode = 'slide'; this.timer = 1.2; this.heading += Math.PI; }
    } else if (fleeX || fleeY) {
      const want = Math.atan2(fleeY, fleeX);
      this.heading = turnToward(this.heading, want, dt * 5);
      if (near < 140 && this.mode !== 'slide') { this.mode = 'slide'; this.timer = rand(1, 1.6); }
      targetSpeed = this.mode === 'slide' ? 210 : 95;
    } else if (curious && this.mode !== 'hop') {
      // come closer, stop a little way off and look up at the hand
      const stop = (this.parent ? 120 : 150) + (this.i7 ?? (this.i7 = rand(0, 60)));
      this.heading = turnToward(this.heading, Math.atan2(curious.y - this.y, curious.x - this.x), dt * 4);
      targetSpeed = cd > stop ? Math.min(85, (cd - stop) * 1.5) : 0;
      this.looking = cd <= stop + 20;
      if (this.mode === 'idle' || this.mode === 'slide') this.mode = 'walk';
    } else if (this.mode === 'idle') {
      targetSpeed = 0;
      if (this.timer <= 0) { this.mode = 'walk'; this.timer = rand(3, 7); }
    } else if (this.mode === 'slide') {
      targetSpeed = 180;
      if (this.timer <= 0) { this.mode = 'walk'; this.timer = rand(3, 7); }
    } else if (this.mode === 'hop') {
      targetSpeed = 0;
      if (this.timer <= 0) { this.mode = 'walk'; this.timer = rand(2, 5); }
    } else if (this.parent && this.mode !== 'idle') {
      // follow the parent, a little behind
      const p = this.parent;
      const tx = p.x - Math.cos(p.heading) * 55, ty = p.y - Math.sin(p.heading) * 55;
      const d = Math.hypot(tx - this.x, ty - this.y);
      this.heading = turnToward(this.heading, Math.atan2(ty - this.y, tx - this.x), dt * 4);
      targetSpeed = d < 15 ? 0 : Math.min(120, d * 1.2);
    } else {
      this.turn += rand(-1, 1) * dt * 3;
      this.turn *= 0.97;
      this.heading += this.turn * dt;
      if (this.timer <= 0) { this.mode = 'idle'; this.timer = rand(1, 3); }
    }

    // Stay on the island and steer around objects.
    const m = 90;
    if (this.x < m) this.heading = turnToward(this.heading, 0, dt * 3);
    if (this.x > W - m) this.heading = turnToward(this.heading, Math.PI, dt * 3);
    if (this.y < m) this.heading = turnToward(this.heading, Math.PI / 2, dt * 3);
    if (this.y > H - m) this.heading = turnToward(this.heading, -Math.PI / 2, dt * 3);
    const ax = (this.x + Math.cos(this.heading) * 70) / W, ay = (this.y + Math.sin(this.heading) * 70) / H;
    if (field.sample(field.object, clamp(ax, 0, 1), clamp(ay, 0, 1)) > 0.3) this.heading += dt * 4;

    this.speed += (targetSpeed - this.speed) * Math.min(1, dt * (this.mode === 'slide' ? 2 : 5));
    this.x = clamp(this.x + Math.cos(this.heading) * this.speed * dt, 10, W - 10);
    this.y = clamp(this.y + Math.sin(this.heading) * this.speed * dt, 10, H - 10);

    if (this.mode === 'slide' && this.speed > 40) {
      s.addSnow(this.x, this.y, -0.06, 2); // belly-slide groove
    } else if (this.speed > 5) {
      this.phase += dt * this.speed * 0.13;
      const step = Math.floor(this.phase / Math.PI);
      if (step !== this.lastStep) {
        this.lastStep = step;
        const side = step % 2 ? 1 : -1;
        const px = this.x + Math.cos(this.heading + Math.PI / 2) * 7 * side;
        const py = this.y + Math.sin(this.heading + Math.PI / 2) * 7 * side;
        s.addSnow(px, py, -0.35, 0);
      }
    }
  }

  render(ctx) {
    const k = this.scale;
    const sliding = this.mode === 'slide' && this.speed > 40;
    const hop = this.mode === 'hop' ? Math.abs(Math.sin(this.timer * 18)) * 8 : this.looking ? Math.abs(Math.sin(this.s.time * 7 + this.phase)) * 4 : 0;
    const img = this.s.sprites[this.parent ? 'penguin-chick' : 'penguin'];
    const moving = this.speed > 5 && !sliding;
    const heading = this.heading + (this.mode === 'spin' ? this.spin : 0);
    if (drawCharacter(ctx, img, this.x, this.y, (this.parent ? 40 : 46) * k, heading, {
      bob: moving ? Math.abs(Math.sin(this.phase)) : hop * 0.15,
      lean: moving ? Math.sin(this.phase) * 0.14 : 0,
      lift: hop * 0.08,
      shadow: 0.55,
    })) return;
    ctx.save();
    ctx.translate(this.x, this.y);
    // shadow
    ctx.fillStyle = 'rgba(10,25,60,0.35)';
    ctx.beginPath();
    ctx.ellipse(5 * k + hop, 6 * k + hop, 11 * k, 15 * k, this.heading + Math.PI / 2, 0, 6.28);
    ctx.fill();
    ctx.rotate(this.heading + (this.mode === 'spin' ? this.spin : 0));
    ctx.scale(k * (1 + hop * 0.01), k * (1 + hop * 0.01));
    const flap = sliding ? 0.9 : Math.sin(this.phase) * 0.35;
    const rim = 'rgba(190,220,255,0.85)';
    // flippers
    ctx.fillStyle = '#1b2230';
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(-1, side * 9);
      ctx.rotate(side * (0.5 + flap));
      ctx.beginPath();
      ctx.ellipse(-5, side * 2, 8, 3, 0, 0, 6.28);
      ctx.fill();
      ctx.restore();
    }
    // feet peeking out behind
    if (!sliding) {
      ctx.fillStyle = '#ff9f1c';
      ctx.beginPath();
      ctx.ellipse(-13, -4, 3, 2.4, 0, 0, 6.28);
      ctx.ellipse(-13, 4, 3, 2.4, 0, 0, 6.28);
      ctx.fill();
    }
    // body
    ctx.fillStyle = '#141a24';
    ctx.strokeStyle = rim;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(-2, 0, sliding ? 15 : 12, 10, 0, 0, 6.28);
    ctx.fill();
    ctx.stroke();
    // scarf
    ctx.strokeStyle = this.scarf;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(7, 0, 7, -1.5, 1.5);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(6, 5);
    ctx.lineTo(-4 - Math.sin(this.phase) * 2, 9);
    ctx.stroke();
    // head
    ctx.fillStyle = '#141a24';
    ctx.strokeStyle = rim;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(10, 0, 7, 0, 6.28);
    ctx.fill();
    ctx.stroke();
    // eyes
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(13, -3.2, 2, 0, 6.28);
    ctx.arc(13, 3.2, 2, 0, 6.28);
    ctx.fill();
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.arc(13.8, -3.2, 1, 0, 6.28);
    ctx.arc(13.8, 3.2, 1, 0, 6.28);
    ctx.fill();
    // beak
    ctx.fillStyle = '#ffa726';
    ctx.beginPath();
    ctx.moveTo(16, -2);
    ctx.lineTo(21, 0);
    ctx.lineTo(16, 2);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}

function turnToward(a, target, amount) {
  let d = target - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + clamp(d, -amount, amount);
}

// Separable box blur, in place (tmp is scratch space of the same size).
function boxBlur(a, tmp, w, h, r) {
  const inv = 1 / (2 * r + 1);
  for (let y = 0; y < h; y++) {
    let acc = 0;
    const row = y * w;
    for (let x = -r; x <= r; x++) acc += a[row + clamp(x, 0, w - 1)];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = acc * inv;
      acc += a[row + Math.min(w - 1, x + r + 1)] - a[row + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[clamp(y, 0, h - 1) * w + x];
    for (let y = 0; y < h; y++) {
      a[y * w + x] = acc * inv;
      acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
}
