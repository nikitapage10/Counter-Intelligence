// NORTHERN LIGHTS
// A photo-real frozen forest lake reflecting the aurora (bg-aurora.jpg, 'ripple' effect: hands
// send ripples through the reflection), with live code-drawn aurora curtains (green, teal,
// violet) rippling slowly over it and stars twinkling in the reflection.
// Touch to place a bright star - stars placed in quick succession link up into a glowing
// constellation that lingers, then fades. Hovering hands make the aurora ripple and brighten.
// Shooting stars streak past now and then (more often when people play).
// Bounce: aurora flare + a burst of shooting stars. Cup lifted: a firework of stars.
// Two-state hands: HOVER = light gathers into a little star cupped under your hand, and a dashed
// thread reaches to the constellation star it will join (any recent constellation within reach,
// however long you wait). TOUCH = the star is placed and the thread lights up.

import { sfx } from '../sfx.js';
import { Sparkles, clamp, rand, lerp, glowSprite, groove } from '../fx.js';
import { Hands } from './hands.js';

const AS = 6; // aurora buffer downscale factor
const LINK_TIME = 3; // s: stars placed within this time join the same constellation
const LINGER = 10; // s a constellation stays after its last star
const FADE = 4; // s fade out
const STAR_TINTS = ['255,255,255', '200,235,255', '255,240,200', '210,255,235'];
const FIREWORK = ['255,90,90', '120,255,170', '255,220,110', '140,190,255', '230,140,255', '255,255,255'];

export default class AuroraScene {
  static id = 'aurora';
  static cupArt = true;
  static title = 'Northern Lights';
  static kind = 'ambient';
  static backdrop = { image: 'bg-aurora.jpg', fx: 'ripple', refract: 0.7, snow: 0.2, veil: 0.12, atmos: [0.02, 0.04, 0.07], edgeFrost: 0.3 };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.time = 0;
    this.fx = new Sparkles();

    // Aurora buffer at reduced resolution, upscaled with smoothing.
    this.aw = Math.ceil(this.W / AS);
    this.ah = Math.ceil(this.H / AS);
    this.aCanvas = document.createElement('canvas');
    this.aCanvas.width = this.aw;
    this.aCanvas.height = this.ah;
    this.aCtx = this.aCanvas.getContext('2d');
    this.aImg = this.aCtx.createImageData(this.aw, this.ah);
    // 2x intermediate, lightly blurred, so the big upscale has no bilinear stair-steps
    this.mCanvas = document.createElement('canvas');
    this.mCanvas.width = this.aw * 2;
    this.mCanvas.height = this.ah * 2;
    this.mCtx = this.mCanvas.getContext('2d');
    this.ribbons = [
      { y: 0.3, amp: 0.09, f1: 1.3, f2: 3.1, s1: 0.11, s2: -0.07, w: 0.05, dir: 1, ph: rand(0, 6), hue: 0 },
      { y: 0.52, amp: 0.12, f1: 0.9, f2: 2.3, s1: -0.08, s2: 0.12, w: 0.065, dir: -1, ph: rand(0, 6), hue: 1 },
      { y: 0.72, amp: 0.08, f1: 1.6, f2: 3.7, s1: 0.06, s2: 0.09, w: 0.045, dir: 1, ph: rand(0, 6), hue: 2 },
    ];
    this.cols = this.ribbons.map(() => ({ c: new Float32Array(this.aw), b: new Float32Array(this.aw) }));
    this.rays = new Float32Array(this.aw);

    // twinkling stars reflected in the lake (kept inside the shoreline of the photo)
    this.starsBg = [];
    while (this.starsBg.length < 140) {
      const x = rand(0.12, 0.9) * this.W, y = rand(0.08, 0.95) * this.H;
      if (((x - 0.5 * this.W) / (0.38 * this.W)) ** 2 + ((y - 0.52 * this.H) / (0.42 * this.H)) ** 2 > 1) continue;
      this.starsBg.push({
      x, y,
      s: Math.pow(Math.random(), 3) * 9 + 3, ph: rand(0, 6.28), sp: rand(0.8, 3.2),
      tint: STAR_TINTS[(Math.random() * STAR_TINTS.length) | 0],
      });
    }
    this.reset();
  }

  reset() {
    this.hh = new Hands();
    this.constellations = [];
    this.shooters = [];
    this.tracks = [];
    this.timers = [];
    this.flare = 0;
    this.activity = 0;
    this.lastStarT = -99;
    this.nextShooter = rand(2, 5);
    this.ripples = [];
  }

  // ------------------------------------------------------------------ update

  update(dt, field) {
    this.time += dt;
    this.flare = Math.max(0, this.flare - dt * 0.5);
    this.activity = Math.max(0, this.activity - dt * 0.25);
    this.fx.update(dt);

    for (let i = this.timers.length - 1; i >= 0; i--) {
      const t = this.timers[i];
      t.at -= dt;
      if (t.at <= 0) { t.fn(); this.timers.splice(i, 1); }
    }
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      this.ripples[i].t += dt;
      if (this.ripples[i].t > 3) this.ripples.splice(i, 1);
    }

    // hover: aim a new star at the constellation star it will link to
    this.hh.update(dt, field, this.W, this.H);
    for (const h of this.hh.list) {
      if (h.state !== 'hover') continue;
      h.link = null;
      let bd = 750;
      for (const c of this.constellations) {
        if (this.time - c.last > LINGER || c.stars.length >= 14) continue;
        for (const st of c.stars) { const d = Math.hypot(st.x - h.x, st.y - h.y); if (d < bd && d > 60) { bd = d; h.link = { star: st, con: c }; } }
      }
    }
    this._handleTouches(field);

    for (let i = this.constellations.length - 1; i >= 0; i--) {
      const c = this.constellations[i];
      if (this.time - c.last > LINGER + FADE) this.constellations.splice(i, 1);
    }

    // shooting stars
    this.nextShooter -= dt * (1 + this.activity * 1.5);
    if (this.nextShooter <= 0) {
      this.nextShooter = rand(3, 8);
      this._spawnShooter();
    }
    for (let i = this.shooters.length - 1; i >= 0; i--) {
      const s = this.shooters[i];
      s.t += dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      if (s.t > s.life) this.shooters.splice(i, 1);
    }

    this.hands = field.hovers.concat(field.touches).map((h) => ({ x: h.x * this.W, y: h.y * this.H }));
    this._updateAurora();
  }

  _handleTouches(field) {
    const { W, H } = this;
    const next = [];
    for (const t of field.touches) {
      const x = t.x * W, y = t.y * H;
      let best = null, bd = 140;
      for (const tr of this.tracks) {
        const d = Math.hypot(tr.x - x, tr.y - y);
        if (d < bd && !next.includes(tr)) { bd = d; best = tr; }
      }
      if (!best) {
        best = { x, y, sx: x, sy: y, st: this.time };
        const h = this.hh.nearest(x, y, 170);
        this._placeStar(x, y, h && h.link);
      } else if (Math.hypot(best.sx - x, best.sy - y) > 170 && this.time - best.st > 0.25) {
        best.sx = x; best.sy = y; best.st = this.time;
        this._placeStar(x, y);
      }
      best.x = x; best.y = y;
      next.push(best);
    }
    this.tracks = next;
  }

  _placeStar(x, y, aimed = null) {
    let con = aimed && this.constellations.includes(aimed.con) ? aimed.con : this.constellations[this.constellations.length - 1];
    const fresh = con && (aimed || this.time - this.lastStarT < LINK_TIME) && con.stars.length < 14 &&
      con.stars.some((s) => Math.hypot(s.x - x, s.y - y) < 750);
    if (!fresh) {
      con = { stars: [], links: [], last: this.time };
      this.constellations.push(con);
    }
    const star = { x, y, t: this.time, size: rand(0.9, 1.25), tint: STAR_TINTS[(Math.random() * 4) | 0], rot: rand(0, 1) };
    // link to the nearest star already in the constellation
    let near = null, nd = Infinity;
    for (const s of con.stars) {
      const d = Math.hypot(s.x - x, s.y - y);
      if (d < nd) { nd = d; near = s; }
    }
    if (fresh && aimed && con.stars.includes(aimed.star)) { near = aimed.star; nd = Math.hypot(near.x - x, near.y - y); }
    if (near && nd > 30) con.links.push({ a: near, b: star, t: this.time });
    con.stars.push(star);
    con.last = this.time;
    this.lastStarT = this.time;
    this.activity = Math.min(4, this.activity + 0.6);
    this.fx.burst(x, y, { count: 16, color: star.tint, speed: 240, size: 16, life: 0.7 });
    this.fx.ring(x, y, { radius: 110, life: 0.6, width: 5, color: '190,240,255' });
    this.ripples.push({ x, y, t: 0, k: 0.6 });
    this.app.backdrop?.splash(x / this.W, y / this.H, 0.7, 1.2);
    // each new star of a constellation rings a step higher (a pentatonic run)
    const step = [1, 1.125, 1.25, 1.5, 1.667, 2][(con.stars.length - 1) % 6];
    sfx.play('chime', { x: x / this.W, vol: 0.45, pitch: step });
    if (Math.random() < 0.18) this._spawnShooter();
  }

  _spawnShooter(x, y, angle, fast = false) {
    const { W, H } = this;
    if (x === undefined) {
      x = rand(0.1, 0.9) * W;
      y = rand(0.15, 0.85) * H;
      angle = rand(0, Math.PI * 2);
    }
    const sp = fast ? rand(1200, 1700) : rand(800, 1300);
    this.shooters.push({
      x, y, vx: Math.cos(angle) * sp, vy: Math.sin(angle) * sp, t: 0, life: rand(0.7, 1.2),
      len: rand(180, 300), tint: Math.random() < 0.3 ? '255,235,190' : '220,240,255',
    });
  }

  _updateAurora() {
    const { aw, ah, time, H } = this;
    const t = time;
    for (let x = 0; x < aw; x++) {
      const u = x / aw;
      // vertical "rays" that slide slowly along the curtains
      this.rays[x] = 0.55 + 0.25 * Math.sin(u * 61 + t * 0.9) * Math.sin(u * 23 - t * 0.6) + 0.2 * Math.sin(u * 137 + t * 1.7);
    }
    const hands = this.hands.map((h) => ({ x: h.x / AS, y: h.y / AS }));
    this.ribbons.forEach((r, ri) => {
      const col = this.cols[ri];
      for (let x = 0; x < aw; x++) {
        const u = x / aw;
        let c = r.y + r.amp * Math.sin(u * r.f1 * 6.28 + t * r.s1 * 6.28 + r.ph) +
          r.amp * 0.4 * Math.sin(u * r.f2 * 6.28 + t * r.s2 * 6.28 + r.ph * 2);
        let b = 0.65 + 0.35 * Math.sin(u * 4.1 + t * 0.35 + ri * 2);
        if (groove.on) { c += groove.bass * 0.04 * Math.sin(u * 9 + t * 3 + ri); b += groove.bass * 0.5; }
        // hands: ripple the curtain and brighten it nearby
        for (const h of hands) {
          const dx = (x - h.x) / 28;
          const g = Math.exp(-dx * dx);
          const near = Math.exp(-Math.pow((c * ah - h.y) / 40, 2));
          c += g * near * 0.03 * Math.sin(x * 0.35 - t * 9);
          b += g * near * 0.6;
        }
        for (const rp of this.ripples) {
          const d = Math.abs(x - rp.x / AS) - rp.t * 70;
          const g = Math.exp(-d * d / 60) * (1 - rp.t / 3) * rp.k;
          c += g * 0.025 * Math.sin(x * 0.5);
          b += g;
        }
        col.c[x] = c * ah;
        col.b[x] = b * (1 + this.flare * 1.4);
      }
    });

    const d = this.aImg.data;
    const rs = this.ribbons, cs = this.cols, rays = this.rays;
    const pal = [
      [[70, 255, 150], [150, 70, 255], [40, 210, 230]], // green core, violet trail, teal edge
      [[40, 235, 200], [210, 80, 230], [90, 255, 140]],
      [[110, 255, 120], [90, 110, 255], [40, 220, 230]],
    ];
    for (let y = 0; y < ah; y++) {
      for (let x = 0; x < aw; x++) {
        let R = 0, G = 0, B = 0;
        for (let k = 0; k < 3; k++) {
          const w = rs[k].w * H / AS;
          const dy = ((y - cs[k].c[x]) / w) * rs[k].dir;
          if (dy < -2.2 || dy > 6) continue;
          // sharp bright lower edge, long soft curtain trailing away
          const g0 = Math.exp(-dy * dy * 1.8);
          const core = dy < 0 ? g0 : g0 + (1 - g0) * 0.6 * Math.exp(-dy * 0.8);
          const trail = dy > 0 ? Math.exp(-Math.pow((dy - 2.4) / 1.6, 2)) : 0;
          const edge = Math.exp(-Math.pow(dy + 0.5, 2) * 3);
          const ray = rays[(x + k * 37) % aw];
          const br = cs[k].b[x] * (0.35 + 0.9 * ray * (dy > 0 ? 1 : 0.6));
          const p = pal[k];
          const a = core * br, v = trail * br * 0.55, e = edge * br * 0.5;
          R += p[0][0] * a + p[1][0] * v + p[2][0] * e;
          G += p[0][1] * a + p[1][1] * v + p[2][1] * e;
          B += p[0][2] * a + p[1][2] * v + p[2][2] * e;
        }
        const o = (y * aw + x) * 4;
        // soft tone curve: no hard clipping plateaus (they show as steps when upscaled)
        const r = (400 * R) / (R + 320), g = (400 * G) / (G + 320), b = (400 * B) / (B + 320);
        // transparent where there is no aurora, so the photo shows through (unpremultiplied colour)
        const a = Math.max(r, g, b, 1);
        d[o] = (r / a) * 255;
        d[o + 1] = (g / a) * 255;
        d[o + 2] = (b / a) * 255;
        d[o + 3] = Math.min(255, a * 0.5);
      }
    }
    this.aCtx.putImageData(this.aImg, 0, 0);
    const m = this.mCtx;
    m.clearRect(0, 0, this.aw * 2, this.ah * 2);
    m.filter = 'blur(1px)';
    m.drawImage(this.aCanvas, 0, 0, this.aw * 2, this.ah * 2);
    m.filter = 'none';
  }

  // ------------------------------------------------------------------ events

  onEvent(name, e) {
    const { W, H } = this;
    if (name === 'bounce') {
      const x = (e.x ?? 0.5) * W, y = (e.y ?? 0.5) * H;
      this.flare = 1.3;
      sfx.play('sparkle', { x: e.x ?? 0.5, vol: 0.6 });
      this.ripples.push({ x, y, t: 0, k: 1.5 });
      const n = 10, off = rand(0, 6.28);
      for (let i = 0; i < n; i++) this._spawnShooter(x, y, off + (i / n) * 6.28 + rand(-0.15, 0.15), true);
      this.fx.burst(x, y, { count: 50, color: '160,255,210', speed: 500, size: 22 });
      this.fx.ring(x, y, { radius: 520, life: 1.2, width: 14, color: '140,255,200' });
    } else if (name === 'cupRemoved') {
      this._firework(e.x * W, e.y * H, 1);
      for (let i = 0; i < 4; i++) {
        this.timers.push({
          at: 0.35 + i * 0.28,
          fn: () => this._firework(e.x * W + rand(-260, 260), e.y * H + rand(-200, 200), 0.6),
        });
      }
    } else if (name === 'cupAdded') {
      this.fx.ring(e.x * W, e.y * H, { radius: 100, life: 0.7, width: 6, color: '200,240,255' });
    }
  }

  _firework(x, y, scale) {
    const c1 = FIREWORK[(Math.random() * FIREWORK.length) | 0];
    const c2 = FIREWORK[(Math.random() * FIREWORK.length) | 0];
    this.fx.burst(x, y, { count: 90 * scale, color: c1, speed: 620 * scale, size: 22, life: 1.6 });
    this.fx.burst(x, y, { count: 40 * scale, color: c2, speed: 330 * scale, size: 18, life: 1.3 });
    this.fx.burst(x, y, { count: 20, color: '255,255,255', speed: 120, size: 30, life: 0.6 });
    this.fx.ring(x, y, { radius: 340 * scale, life: 1, width: 10, color: c1 });
    this.app.backdrop?.splash(x / this.W, y / this.H, 1.2 * scale, 2);
    sfx.play('boom', { x: x / this.W, vol: 0.4 * scale, pitch: 0.8 + Math.random() * 0.4 });
    this.flare = Math.max(this.flare, 0.6 * scale);
  }

  // ------------------------------------------------------------------ render

  render(ctx) {
    const { W, H, time } = this;
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // twinkling stars
    for (const s of this.starsBg) {
      const tw = 0.55 + 0.45 * Math.sin(time * s.sp + s.ph);
      const sz = s.s * (0.7 + tw * 0.5);
      ctx.globalAlpha = 0.35 + tw * 0.65;
      ctx.drawImage(glowSprite(s.tint), s.x - sz / 2, s.y - sz / 2, sz, sz);
      if (s.s > 8 && tw > 0.8) {
        const k = (tw - 0.8) * 5;
        ctx.fillStyle = '#fff';
        ctx.fillRect(s.x - 0.75, s.y - 9 * k, 1.5, 18 * k);
        ctx.fillRect(s.x - 9 * k, s.y - 0.75, 18 * k, 1.5);
      }
    }
    // aurora
    ctx.globalAlpha = 1;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(this.mCanvas, 0, 0, W, H);
    // glow near hands (aurora light pooling around them)
    for (const h of this.hands) {
      ctx.globalAlpha = 0.25;
      ctx.drawImage(glowSprite('90,255,190', 128), h.x - 160, h.y - 160, 320, 320);
    }
    // halos around drinks
    for (const c of this.app.cups?.cups || []) {
      const x = c.x * W, y = c.y * H;
      ctx.globalAlpha = 0.35 + 0.1 * Math.sin(time * 2 + x);
      ctx.strokeStyle = 'rgba(160,255,220,0.7)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x, y, 95 + Math.sin(time * 1.5) * 5, 0, 6.28);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    this._renderShooters(ctx);
    this._renderConstellations(ctx);
    this._renderAim(ctx);
    ctx.restore();

    this.fx.render(ctx);
  }

  // (inside the 'lighter' pass) the star gathering under a hovering hand, and its thread
  _renderAim(ctx) {
    const t = this.time;
    for (const h of [...this.hh.list, ...this.hh.fading]) {
      const a = h.hover;
      if (a < 0.03) continue;
      const k = Math.min(1, h.hoverTime / 1.2 + 0.2);
      // motes of light spiralling in
      for (let i = 0; i < 10; i++) {
        const ph = (t * 0.7 + i / 10) % 1, ang = i * 2.4 + t * 2 + ph * 3;
        const r = 30 + (1 - ph) * 140;
        ctx.globalAlpha = a * ph * 0.9;
        const sz = 8 + ph * 8;
        ctx.drawImage(glowSprite(STAR_TINTS[i % 4]), h.x + Math.cos(ang) * r - sz / 2, h.y + Math.sin(ang) * r - sz / 2, sz, sz);
      }
      const r = 18 + k * 22 + Math.sin(t * 6) * 3;
      ctx.globalAlpha = a * 0.8;
      ctx.drawImage(glowSprite('200,240,255'), h.x - r * 2, h.y - r * 2, r * 4, r * 4);
      // the thread it will make
      const L = h.link;
      if (L && h.state === 'hover') {
        ctx.save();
        ctx.globalAlpha = a * (0.45 + 0.25 * Math.sin(t * 5));
        ctx.strokeStyle = 'rgba(190,240,255,0.9)';
        ctx.lineWidth = 3;
        ctx.setLineDash([10, 14]);
        ctx.lineDashOffset = -t * 40;
        ctx.beginPath(); ctx.moveTo(h.x, h.y); ctx.lineTo(L.star.x, L.star.y); ctx.stroke();
        ctx.restore();
        ctx.globalAlpha = a * (0.5 + 0.3 * Math.sin(t * 5));
        ctx.drawImage(glowSprite('190,240,255'), L.star.x - 70, L.star.y - 70, 140, 140);
      }
    }
    ctx.globalAlpha = 1;
  }

  _renderShooters(ctx) {
    for (const s of this.shooters) {
      const k = s.t / s.life;
      const a = Math.sin(Math.PI * Math.min(1, k)) ;
      const sp = Math.hypot(s.vx, s.vy);
      const tx = s.x - (s.vx / sp) * s.len, ty = s.y - (s.vy / sp) * s.len;
      const grd = ctx.createLinearGradient(tx, ty, s.x, s.y);
      grd.addColorStop(0, `rgba(${s.tint},0)`);
      grd.addColorStop(1, `rgba(${s.tint},${a})`);
      ctx.strokeStyle = grd;
      ctx.lineCap = 'round';
      ctx.lineWidth = 7;
      ctx.globalAlpha = 0.35;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(s.x, s.y);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.globalAlpha = a;
      ctx.drawImage(glowSprite(s.tint), s.x - 22, s.y - 22, 44, 44);
    }
    ctx.globalAlpha = 1;
  }

  _renderConstellations(ctx) {
    const time = this.time;
    for (const c of this.constellations) {
      const age = time - c.last;
      const fade = age < LINGER ? 1 : 1 - (age - LINGER) / FADE;
      if (fade <= 0) continue;
      // links draw in from star a to star b
      ctx.lineCap = 'round';
      for (const l of c.links) {
        const p = clamp((time - l.t) / 0.45, 0, 1);
        const ex = lerp(l.a.x, l.b.x, p), ey = lerp(l.a.y, l.b.y, p);
        const shimmer = 0.85 + 0.15 * Math.sin(time * 3 + l.a.x * 0.01);
        ctx.beginPath();
        ctx.moveTo(l.a.x, l.a.y);
        ctx.lineTo(ex, ey);
        ctx.strokeStyle = `rgba(120,220,255,${0.22 * fade * shimmer})`;
        ctx.lineWidth = 16;
        ctx.stroke();
        ctx.strokeStyle = `rgba(190,240,255,${0.5 * fade * shimmer})`;
        ctx.lineWidth = 6;
        ctx.stroke();
        ctx.strokeStyle = `rgba(255,255,255,${0.9 * fade * shimmer})`;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      for (const s of c.stars) {
        const born = time - s.t;
        const pop = born < 0.35 ? 1 + (1 - born / 0.35) * 1.5 : 1;
        const tw = 0.85 + 0.15 * Math.sin(time * 4 + s.x);
        const r = 26 * s.size * pop * tw;
        ctx.globalAlpha = fade;
        ctx.drawImage(glowSprite(s.tint), s.x - r * 2.5, s.y - r * 2.5, r * 5, r * 5);
        ctx.drawImage(glowSprite('255,255,255'), s.x - r * 0.7, s.y - r * 0.7, r * 1.4, r * 1.4);
        // four-point sparkle spikes
        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.rotate(s.rot + time * 0.2);
        ctx.fillStyle = `rgba(255,255,255,${0.9 * fade})`;
        for (let i = 0; i < 4; i++) {
          ctx.rotate(Math.PI / 2);
          const L = r * (i % 2 ? 1.6 : 2.3);
          ctx.beginPath();
          ctx.moveTo(0, -3);
          ctx.lineTo(L, 0);
          ctx.lineTo(0, 3);
          ctx.fill();
        }
        ctx.restore();
      }
      ctx.globalAlpha = 1;
    }
  }
}
