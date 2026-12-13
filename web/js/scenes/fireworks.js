// FIREWORKS — New Year's over Denver, seen from above.
// The island is the night sky over downtown (photo backdrop, lantern fx: the city only lights up
// where a burst or a hand is). Fireworks are simulated in real 3D (x, y on the table, z = height
// toward the viewer) and projected through a slowly drifting camera, so shells rise toward you,
// bloom as spheres with depth and parallax, and leave dim mirrored reflections on the dark city.
// BUILD: every tap launches a shell that bursts where you touched AND joins "your show": a looping
// choreography (12 s, or 16 beats with music) that replays every shell in the order and place it
// was placed, so guests compose a show together. Cues retire after 8 plays.
// Shells cycle: peony, willow, crossette, ring, palm. Cups become gold fountains (gerbs).
// Idle: an automatic show. Music: a shell on every beat, cues snap to beats, finale salvo on drops.

import { clamp, rand, glowSprite } from '../fx.js';
import { sfx } from '../sfx.js';
import { TouchTracker, BeatClock, haloTextBoth, haloText, TAU } from './colorado-common.js';

const COLORS = ['255,70,80', '80,170,255', '255,215,90', '120,255,150', '220,110,255', '255,140,40', '255,255,255', '90,240,255'];
const GOLD = '255,190,90';
const TYPES = ['peony', 'willow', 'crossette', 'ring', 'palm'];
const F = 1500;        // camera height above the table (px)
const MAXP = 2000;     // particle cap
const GRAV = 170;

export default class FireworksScene {
  static id = 'fireworks';
  static cupArt = true;
  static title = 'Fireworks';
  static kind = 'ambient';
  static backdrop = { image: 'bg-fireworks.jpg', fx: 'lantern', night: 0.42, dim: 1, snow: 0.08, veil: 0.18, atmos: [0.03, 0.03, 0.08], vignette: 0.45, glow: [1.2, 1.0, 0.95] };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.ownSounds = true;
    this.tracker = new TouchTracker(this.W, this.H);
    this.clock = new BeatClock(110);
    this.reset();
  }

  reset() {
    this.time = 0;
    this.parts = [];
    this.rockets = [];
    this.glows = [];
    this.smoke = [];
    this.cues = [];
    this.loop = 0;          // 0..1 position in the show loop
    this.typeIdx = 0;
    this.colorIdx = 0;
    this.idle = 3;
    this.autoIn = 1;
    this.cam = { x: this.W / 2, y: this.H / 2 };
    this.firedThisBeat = false;
    this.finale = [];
  }

  // ------------------------------------------------------------------ 3D projection
  proj(x, y, z) {
    const s = F / (F - z);
    return [this.cam.x + (x - this.cam.x) * s, this.cam.y + (y - this.cam.y) * s, s];
  }

  // world x,y under a screen point at height z
  unproj(sx, sy, z) {
    const s = F / (F - z);
    return [this.cam.x + (sx - this.cam.x) / s, this.cam.y + (sy - this.cam.y) / s];
  }

  // ------------------------------------------------------------------ launching
  launch(sx, sy, { type, color, vol = 0.5, delay = 0 } = {}) {
    type = type || TYPES[this.typeIdx++ % TYPES.length];
    color = color || COLORS[this.colorIdx++ % COLORS.length];
    const z = rand(330, 470);
    const [bx, by] = this.unproj(sx, sy, z);
    // launch from a point on the ground a little offset, so the trail reads as rising
    const gx = bx + rand(-60, 60), gy = by + rand(-40, 40);
    this.rockets.push({ x: gx, y: gy, z: 0, bx, by, bz: z, t: -delay, dur: rand(0.75, 1.0), type, color, vol, sx, sy });
    if (delay <= 0) sfx.play('whoosh', { x: sx / this.W, vol: vol * 0.45, pitch: rand(1.1, 1.5) });
  }

  burst(r) {
    const { x, y, z, type, color } = r;
    const add = (vx, vy, vz, o) => {
      if (this.parts.length >= MAXP) return;
      this.parts.push({ x, y, z, vx, vy, vz, life: o.life, max: o.life, c: o.c || color, size: o.size || 14, drag: o.drag ?? 1.2, streak: o.streak ?? 0.08, kind: o.kind || 0, g: o.g ?? 1, flick: o.flick || 0, fade: o.fade });
    };
    const sph = () => {
      let a = rand(-1, 1), b = rand(-1, 1), c = rand(-1, 1), n = Math.hypot(a, b, c) || 1;
      return [a / n, b / n, c / n];
    };
    let boomPitch = 1;
    if (type === 'peony') {
      const second = COLORS[(COLORS.indexOf(color) + 3) % COLORS.length];
      for (let i = 0; i < 150; i++) {
        const [a, b, c] = sph(), v = rand(250, 290);
        add(a * v, b * v, c * v, { life: rand(1.4, 2.1), c: i % 5 === 0 ? second : color, size: 16, streak: 0.07 });
      }
      for (let i = 0; i < 30; i++) { const [a, b, c] = sph(), v = 90; add(a * v, b * v, c * v, { life: 1.2, c: '255,255,255', size: 12, flick: 1 }); }
    } else if (type === 'willow') {
      boomPitch = 0.8;
      for (let i = 0; i < 110; i++) {
        const [a, b, c] = sph(), v = rand(190, 230);
        add(a * v, b * v, c * v, { life: rand(2.8, 3.6), c: GOLD, size: 13, drag: 1.6, streak: 0.32, g: 1.4, flick: 0.5 });
      }
    } else if (type === 'crossette') {
      boomPitch = 1.15;
      for (let i = 0; i < 18; i++) {
        const [a, b, c] = sph(), v = 300;
        add(a * v, b * v, c * v, { life: rand(0.6, 0.8), size: 20, streak: 0.12, kind: 1, drag: 0.8 });
      }
    } else if (type === 'ring') {
      // a ring in a random tilted plane, plus a pistil of a contrasting colour
      const n1 = sph();
      let u = [n1[1], -n1[0], 0];
      const ul = Math.hypot(...u) || 1;
      u = u.map((k) => k / ul);
      const w = [n1[1] * u[2] - n1[2] * u[1], n1[2] * u[0] - n1[0] * u[2], n1[0] * u[1] - n1[1] * u[0]];
      for (let i = 0; i < 80; i++) {
        const a = (i / 80) * TAU, v = 280;
        const d = [0, 1, 2].map((k) => (u[k] * Math.cos(a) + w[k] * Math.sin(a)) * v);
        add(d[0], d[1], d[2], { life: 1.8, size: 17, streak: 0.06 });
      }
      const pc = COLORS[(COLORS.indexOf(color) + 2) % COLORS.length];
      for (let i = 0; i < 40; i++) { const [a, b, c] = sph(), v = rand(60, 110); add(a * v, b * v, c * v, { life: 1.4, c: pc, size: 14 }); }
    } else if (type === 'palm') {
      boomPitch = 0.7;
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * TAU + rand(-0.1, 0.1), v = 260;
        for (let k = 0; k < 6; k++) add(Math.cos(a) * v * (1 - k * 0.04), Math.sin(a) * v * (1 - k * 0.04), rand(60, 140), { life: 2.4 - k * 0.1, c: k ? GOLD : '255,255,255', size: 22 - k * 2, streak: 0.22, drag: 1.0, g: 1.2 });
      }
    }
    const [sx, sy, s] = this.proj(x, y, z);
    this.glows.push({ x: sx, y: sy, wx: x, wy: y, c: color, t: 0, life: 1.4, s });
    this.smoke.push({ x: sx, y: sy, r: 120 * s, t: 0, life: 6 });
    this.app.backdrop?.splash(clamp(x / this.W, 0, 1), clamp(y / this.H, 0, 1), 1.4, 5);
    sfx.play('boom', { x: sx / this.W, vol: r.vol, pitch: boomPitch * rand(0.9, 1.1) });
    if (type === 'willow' || type === 'crossette') setTimeout(() => sfx.play(type === 'willow' ? 'sparkle' : 'fire', { x: sx / this.W, vol: r.vol * 0.5 }), 650);
  }

  // ------------------------------------------------------------------ update
  update(dt, field) {
    const { W, H } = this;
    this.time += dt;
    const beat = this.clock.update(dt, this.app.music);
    const music = beat.music;

    // drifting camera: gives every burst parallax
    this.cam.x = W / 2 + Math.sin(this.time * 0.11) * 140;
    this.cam.y = H / 2 + Math.cos(this.time * 0.083) * 70;

    // ---- show loop
    const prevLoop = this.loop;
    if (music) this.loop = (((beat.count % 16) + beat.phase) / 16) % 1;
    else this.loop = (this.loop + dt / 12) % 1;
    const wrapped = this.loop < prevLoop;
    for (const c of this.cues) {
      const crossed = wrapped ? (c.phase > prevLoop || c.phase <= this.loop) : (c.phase > prevLoop && c.phase <= this.loop);
      if (crossed && this.time - c.born > 0.5) {
        c.plays++;
        c.flash = 1;
        this.launch(c.x, c.y, { type: c.type, color: c.color, vol: 0.4 });
        this.firedThisBeat = true;
      }
      c.flash = Math.max(0, (c.flash || 0) - dt * 2);
    }
    this.cues = this.cues.filter((c) => c.plays < 8 || (c.fade = (c.fade ?? 1) - dt) > 0);

    // ---- touches: each fresh tap launches a shell and records a cue
    const tracked = this.tracker.update(dt, field.touches);
    for (const t of tracked) {
      if (!t.down) continue;
      const type = TYPES[this.typeIdx % TYPES.length], color = COLORS[this.colorIdx % COLORS.length];
      this.launch(t.x, t.y, { vol: 0.6 });
      let phase = this.loop;
      if (music) phase = (Math.round(phase * 16) % 16) / 16;
      this.cues.push({ x: t.x, y: t.y, phase, type, color, plays: 0, born: this.time, flash: 1 });
      if (this.cues.length > 24) this.cues.shift();
      this.idle = 0;
    }
    if (field.touches.length) this.idle = 0; else this.idle += dt;

    // ---- music: a shell on every beat that has no cue, finale on a drop
    if (music && beat.onBeat) {
      if (!this.firedThisBeat && (this.cues.length < 4 || beat.count % 2 === 0)) this.launch(rand(250, W - 250), rand(170, H - 170), { vol: 0.3 });
      this.firedThisBeat = false;
    }
    if (beat.drop) this.finaleSalvo();

    // ---- idle auto show
    if (!music && this.idle > 6 && this.cues.length === 0) {
      this.autoIn -= dt;
      if (this.autoIn <= 0) {
        const n = Math.random() < 0.2 ? 3 : 1;
        for (let k = 0; k < n; k++) this.launch(rand(260, W - 260), rand(180, H - 180), { vol: 0.32, delay: k * 0.25 });
        this.autoIn = rand(0.9, 2.2);
        if (Math.random() < 0.04) this.finaleSalvo();
      }
    }

    // ---- rockets
    for (const r of this.rockets) {
      r.t += dt;
      if (r.t < 0) continue;
      if (!r.started) { r.started = true; if (r.t > 0) sfx.play('whoosh', { x: r.sx / W, vol: r.vol * 0.4, pitch: rand(1.1, 1.5) }); }
      const k = clamp(r.t / r.dur, 0, 1), e = 1 - (1 - k) * (1 - k);
      const gx = r.x0 ?? (r.x0 = r.x), gy = r.y0 ?? (r.y0 = r.y);
      r.x = gx + (r.bx - gx) * e;
      r.y = gy + (r.by - gy) * e;
      r.z = r.bz * e;
      if (this.parts.length < MAXP && Math.random() < 0.9) this.parts.push({ x: r.x, y: r.y, z: r.z, vx: rand(-20, 20), vy: rand(-20, 20), vz: rand(-60, -20), life: 0.5, max: 0.5, c: GOLD, size: 9, drag: 2, streak: 0, kind: 0, g: 0.5, flick: 1 });
      if (k >= 1) { r.done = true; this.burst(r); }
    }
    this.rockets = this.rockets.filter((r) => !r.done);

    // ---- cup fountains (gerbs)
    for (const c of this.app.cups.cups) {
      const n = 3 + (beat.onBeat ? 26 : 0) + Math.floor(beat.bass * 3);
      const [wx, wy] = [c.x * W, c.y * H];
      for (let k = 0; k < n && this.parts.length < MAXP; k++) {
        const a = rand(0, TAU), sp = rand(10, 60) * (beat.onBeat ? 2.5 : 1);
        this.parts.push({ x: wx, y: wy, z: 4, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vz: rand(360, 520), life: rand(1.0, 1.5), max: 1.4, c: Math.random() < 0.3 ? '255,255,255' : GOLD, size: 11, drag: 0.4, streak: 0.05, kind: 0, g: 2.4, flick: 1 });
      }
    }

    // ---- particles
    const spawn = [];
    for (const p of this.parts) {
      p.life -= dt;
      const d = 1 - p.drag * dt;
      p.vx *= d; p.vy *= d; p.vz *= d;
      p.vz -= GRAV * p.g * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.z < 0) { p.z = 0; p.life = Math.min(p.life, 0.1); }
      if (p.kind === 1 && p.life <= 0) {
        // crossette: split into four
        const a0 = rand(0, TAU);
        for (let k = 0; k < 4; k++) {
          const a = a0 + (k * TAU) / 4, v = 170;
          spawn.push({ x: p.x, y: p.y, z: p.z, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rand(-40, 60), life: 1.0, max: 1.0, c: p.c, size: 15, drag: 1.1, streak: 0.12, kind: 0, g: 1, flick: 0.3 });
        }
      }
    }
    this.parts = this.parts.filter((p) => p.life > 0);
    for (const s of spawn) if (this.parts.length < MAXP) this.parts.push(s);

    for (const g of this.glows) g.t += dt;
    this.glows = this.glows.filter((g) => g.t < g.life);
    for (const s of this.smoke) { s.t += dt; s.r += dt * 18; }
    this.smoke = this.smoke.filter((s) => s.t < s.life);
    if (this.smoke.length > 14) this.smoke.shift();
  }

  finaleSalvo() {
    const { W, H } = this;
    for (let k = 0; k < 12; k++) {
      this.launch(W * (0.1 + 0.8 * (k / 11)) + rand(-40, 40), H * (k % 2 ? 0.32 : 0.68) + rand(-60, 60), { vol: 0.35, delay: k * 0.09, type: k % 3 ? 'peony' : 'willow' });
    }
  }

  onEvent(name, e) {
    if (name === 'cupAdded') sfx.play('fire', { x: e.x, vol: 0.4 });
    if (name === 'bounce') this.launch((e.x ?? 0.5) * this.W, (e.y ?? 0.5) * this.H, { type: 'crossette', vol: 0.5 });
  }

  // ------------------------------------------------------------------ render
  render(ctx) {
    const { W, H } = this;
    ctx.save();
    // lingering smoke, lit faintly
    for (const s of this.smoke) {
      const k = s.t / s.life;
      ctx.globalAlpha = 0.14 * (1 - k) * Math.min(1, s.t * 3);
      const r = s.r;
      ctx.drawImage(glowSprite('120,120,150', 128), s.x - r, s.y - r, r * 2, r * 2);
    }
    ctx.globalCompositeOperation = 'lighter';
    // burst light pools on the city
    for (const g of this.glows) {
      const k = g.t / g.life, a = (1 - k) * (1 - k);
      const r = 520 * g.s;
      ctx.globalAlpha = 0.35 * a;
      ctx.drawImage(glowSprite(g.c, 128), g.x - r, g.y - r, r * 2, r * 2);
    }
    // reflections: the sparks mirrored below the city plane (compressed toward the camera)
    for (let i = 0; i < this.parts.length; i += 2) {
      const p = this.parts[i];
      const s = F / (F + p.z);
      const x = this.cam.x + (p.x - this.cam.x) * s, y = this.cam.y + (p.y - this.cam.y) * s;
      const k = p.life / p.max;
      ctx.globalAlpha = 0.16 * Math.min(1, k * 2);
      const sz = p.size * 1.8;
      ctx.drawImage(glowSprite(p.c, 32), x - sz / 2, y - sz / 2, sz, sz);
    }
    // streaks, batched per colour
    const buckets = new Map();
    for (const p of this.parts) {
      if (p.streak <= 0) continue;
      let b = buckets.get(p.c);
      if (!b) buckets.set(p.c, (b = []));
      b.push(p);
    }
    ctx.lineCap = 'round';
    for (const [c, list] of buckets) {
      ctx.strokeStyle = `rgb(${c})`;
      for (const pass of [0, 1]) {
        ctx.globalAlpha = pass ? 0.75 : 0.35;
        ctx.lineWidth = pass ? 2.2 : 5;
        ctx.beginPath();
        for (const p of list) {
          if (p.life / p.max < 0.15) continue;
          const [x1, y1] = this.proj(p.x, p.y, p.z);
          const st = p.streak;
          const [x0, y0] = this.proj(p.x - p.vx * st, p.y - p.vy * st, p.z - p.vz * st + GRAV * p.g * st * st);
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
        }
        ctx.stroke();
      }
    }
    // spark heads
    for (const p of this.parts) {
      const [x, y, s] = this.proj(p.x, p.y, p.z);
      const k = p.life / p.max;
      let a = Math.min(1, k * 2.2);
      if (p.flick) a *= 1 - p.flick * 0.6 * (Math.random() < 0.5 ? 1 : 0);
      ctx.globalAlpha = a;
      const sz = p.size * s * (0.5 + k * 0.5);
      ctx.drawImage(glowSprite(k < 0.35 && p.c !== GOLD ? GOLD : p.c, 32), x - sz / 2, y - sz / 2, sz, sz);
    }
    // rocket heads
    for (const r of this.rockets) {
      if (r.t < 0) continue;
      const [x, y, s] = this.proj(r.x, r.y, r.z);
      ctx.globalAlpha = 1;
      const sz = 26 * s;
      ctx.drawImage(glowSprite('255,230,180', 32), x - sz / 2, y - sz / 2, sz, sz);
    }
    // cup fountain bases
    for (const c of this.app.cups.cups) {
      ctx.globalAlpha = 0.55 + 0.2 * Math.random();
      ctx.drawImage(glowSprite(GOLD, 64), c.x * W - 90, c.y * H - 90, 180, 180);
    }
    ctx.restore();

    this.renderShow(ctx);
  }

  // Cue markers on the ground, the loop timelines on both short ends, and the hint.
  renderShow(ctx) {
    const { W, H } = this;
    ctx.save();
    for (const c of this.cues) {
      const a = c.fade ?? 1;
      let until = c.phase - this.loop;
      if (until < 0) until += 1;
      ctx.globalAlpha = 0.9 * a;
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.arc(c.x, c.y, 24, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = `rgba(${c.color},0.35)`;
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.strokeStyle = `rgb(${c.color})`;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(c.x, c.y, 24, -Math.PI / 2, -Math.PI / 2 + TAU * (1 - until));
      ctx.stroke();
      ctx.fillStyle = `rgba(${c.color},${0.5 + 0.5 * c.flash})`;
      ctx.beginPath();
      ctx.arc(c.x, c.y, 8 + c.flash * 10, 0, TAU);
      ctx.fill();
    }
    // timelines on both short ends: the playhead and every cue as a tick
    const y0 = 170, y1 = H - 170;
    for (const [x, dir] of [[40, 1], [W - 40, -1]]) {
      ctx.globalAlpha = 0.85;
      ctx.strokeStyle = 'rgba(0,0,0,0.55)';
      ctx.lineWidth = 14;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x, y0); ctx.lineTo(x, y1); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,220,160,0.35)';
      ctx.lineWidth = 4;
      ctx.stroke();
      const yAt = (ph) => (dir > 0 ? y0 + (y1 - y0) * ph : y1 - (y1 - y0) * ph);
      for (const c of this.cues) {
        ctx.fillStyle = `rgb(${c.color})`;
        ctx.globalAlpha = 0.9 * (c.fade ?? 1);
        ctx.fillRect(x - 12, yAt(c.phase) - 3, 24, 6);
      }
      ctx.globalAlpha = 1;
      const py = yAt(this.loop);
      ctx.drawImage(glowSprite('255,230,180', 64), x - 26, py - 26, 52, 52);
    }
    ctx.restore();

    const n = this.cues.length;
    if (n === 0) {
      const a = 0.55 + 0.35 * Math.sin(this.time * 2);
      haloTextBoth(ctx, 'TAP THE SKY TO LAUNCH A FIREWORK', W / 2, H / 2, 370, { font: 'bold 40px system-ui, sans-serif', color: '#ffe7b0', alpha: a });
      haloTextBoth(ctx, 'every shell joins your show and repeats', W / 2, H / 2, 318, { font: '600 28px system-ui, sans-serif', color: '#d8e2ff', alpha: a * 0.9 });
    } else {
      const txt = `YOUR SHOW · ${n} SHELL${n > 1 ? 'S' : ''}`;
      haloText(ctx, txt, 330, H - 46, { font: 'bold 30px system-ui, sans-serif', color: '#ffe7b0', alpha: 0.85 });
      haloText(ctx, txt, W - 330, 46, { font: 'bold 30px system-ui, sans-serif', color: '#ffe7b0', alpha: 0.85, rot: Math.PI });
    }
  }
}
