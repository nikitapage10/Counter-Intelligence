// MIDNIGHT — the New Year's countdown. party.js switches here at 23:59:00 (or on demand for
// testing) after setting app.midnightTarget (ms timestamp of midnight); without it the countdown
// runs 60 s from when the scene starts. Everything follows the real clock (Date.now()), not dt,
// so it stays exact even when the frame rate drops.
//   count     60 → 11 s: a glowing gold clock in a ring of 60 lights that go out one per second,
//             "GOODBYE 2026" / "HELLO 2027" on the sides, gold motes gather, heartbeat ticks.
//   final     10 → 1: one HUGE number per second (both sides), each with a flash and a boom.
//   celebrate 0: champagne-gold flash, "2026" shatters, 2027 lights up, confetti cannons from the
//             corners, a fireworks finale, horns and cheers; then the party carries on forever
//             (fireworks, confetti, HAPPY NEW YEAR 2027). Taps launch fireworks + confetti there.
// HOVER: you hold a lit sparkler (spitting gold sparks at your fingertips; the gold motes swirl to
// it). Before midnight a touch flares it into a gold burst; after midnight a hovering hand also shows
// a pulsing aim ring where a touch will launch its firework.
// The fireworks themselves are the Fireworks scene's 3D engine (composed, not copied).

import { clamp, rand, glowSprite, Sparkles } from '../fx.js';
import { sfx } from '../sfx.js';
import { Confetti, FONT } from './games-common.js';
import { TouchTracker, canvas, TAU } from './colorado-common.js';
import FireworksScene from './fireworks.js';
import { Hands } from './hands.js';

const GOLDS = ['255,205,90', '255,225,140', '240,240,250', '255,180,60', '255,170,170', '210,215,230'];
const GOLD = '255,200,90';
const SPARKLER = 150; // px from the hand to the burning tip

// ------------------------------------------------------------------ shared helpers (balldrop uses them)

// Draw fn in the layout for the people on the bottom long side, then again rotated 180° about the
// table centre for the people on the top side.
export function bothSides(ctx, W, H, fn) {
  fn(ctx, 0);
  ctx.save();
  ctx.translate(W, H);
  ctx.rotate(Math.PI);
  fn(ctx, 1);
  ctx.restore();
}

// Glowing gold (or any colour) text pre-rendered once to a canvas: shadowBlur on huge type every
// frame is far too slow on an integrated GPU. Cached, with a size bound.
const textCache = new Map();
export function glowText(text, px, { top = '#fff6d8', bottom = '#e7a93a', glow = 'rgba(255,190,80,0.95)', halo = 'rgba(20,10,0,0.75)', weight = 900, family = FONT } = {}) {
  const key = `${text}|${px}|${top}|${bottom}|${glow}|${halo}|${weight}|${family}`;
  let c = textCache.get(key);
  if (c) return c;
  if (textCache.size > 60) textCache.clear();
  const m = canvas(8, 8).getContext('2d');
  const f = `${weight} ${Math.round(px)}px ${family}`;
  m.font = f;
  const pad = Math.ceil(px * 0.45);
  const w = Math.ceil(m.measureText(text).width) + pad * 2, h = Math.ceil(px * 1.25) + pad * 2;
  // OffscreenCanvas → ImageBitmap: stays on the GPU, so drawing it every frame is nearly free
  // (a plain canvas this size is CPU-backed and would be re-uploaded on every draw)
  const oc = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : canvas(w, h);
  const g = oc.getContext('2d');
  g.font = f;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const cx = w / 2, cy = h / 2 + px * 0.04;
  g.lineJoin = 'round';
  if (halo) { g.strokeStyle = halo; g.lineWidth = Math.max(6, px * 0.09); g.strokeText(text, cx, cy); }
  if (glow) {
    g.shadowColor = glow;
    g.shadowBlur = px * 0.35;
    g.fillStyle = glow;
    g.fillText(text, cx, cy);
    g.shadowBlur = px * 0.12;
    g.fillText(text, cx, cy);
    g.shadowBlur = 0;
  }
  const grd = g.createLinearGradient(0, cy - px * 0.45, 0, cy + px * 0.45);
  grd.addColorStop(0, top);
  grd.addColorStop(0.55, bottom);
  grd.addColorStop(1, top);
  g.fillStyle = grd;
  g.fillText(text, cx, cy);
  c = oc.transferToImageBitmap ? oc.transferToImageBitmap() : oc;
  textCache.set(key, c);
  return c;
}

export function drawSprite(ctx, s, x, y, scale = 1, alpha = 1) {
  if (alpha <= 0) return;
  ctx.globalAlpha = alpha;
  const w = s.width * scale, h = s.height * scale;
  ctx.drawImage(s, x - w / 2, y - h / 2, w, h);
  ctx.globalAlpha = 1;
}

export const nextYear = () => { const d = new Date(); return d.getMonth() === 11 ? d.getFullYear() + 1 : d.getFullYear(); };

// The Fireworks scene as an engine: no show UI, and cups only become fountains when we say so.
class FireworksEngine extends FireworksScene {
  renderShow() {}
}

export default class MidnightScene {
  static id = 'midnight';
  static title = 'Midnight Countdown';
  static kind = 'ambient';
  static cupArt = true;
  static noAutoLeave = true;   // party.js decides when to go back to the rotation
  static backdrop = { image: 'bg-fireworks.jpg', fx: 'lantern', night: 0.5, dim: 0.9, snow: 0.06, veil: 0.25, atmos: [0.03, 0.02, 0.06], vignette: 0.55, glow: [1.2, 0.95, 0.7] };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.ownSounds = true;
    this.tracker = new TouchTracker(this.W, this.H);
    this.sparkles = new Sparkles();
    this.confetti = new Confetti();
    const self = this;
    this.fw = new FireworksEngine({
      W: app.W, H: app.H,
      get backdrop() { return app.backdrop; },
      get music() { return app.music; },
      cups: { get cups() { return self.rem <= 0 ? app.cups.cups : []; } },
    });
    this.reset();
  }

  reset() {
    this.fallback = Date.now() + 60000;
    this.year = nextYear();
    this.rem = 60;
    this.lastSec = null;
    this.moment = null;      // time (s) since the midnight moment, null before it
    this.flash = 0;
    this.pulse = 0;
    this.shards = [];
    this.motes = Array.from({ length: 90 }, () => this.newMote(true));
    this.showIn = 0;
    this.cannonIn = 6;
    this.salvoIn = 28;
    this.highlighted = false;
    this.time = 0;
    this.hands = new Hands();
    this.fw.reset();
    this.confetti.p.length = 0;
  }

  get target() { return this.app.midnightTarget || this.fallback; }

  get phase() {
    if (this.rem > 10) return 'count';
    if (this.rem > 0) return 'final';
    return 'celebrate';
  }

  newMote(any = false) {
    const a = rand(0, TAU), d = any ? rand(320, 1100) : rand(800, 1150);
    return { a, d, sp: rand(30, 80), spin: rand(0.08, 0.25) * (Math.random() < 0.5 ? -1 : 1), s: rand(8, 20), tw: rand(0, TAU), c: GOLDS[(Math.random() * 4) | 0] };
  }

  // ------------------------------------------------------------------ update
  update(dt, field) {
    const { W, H } = this;
    this.time += dt;
    this.hands.update(dt, field, W, H);
    for (const h of this.hands.list) {
      const ro = (h.edgeRot ?? h.rot) + Math.sin(this.time * 1.7 + h.id) * 0.12;
      h.sx = h.x + Math.sin(ro) * SPARKLER; h.sy = h.y - Math.cos(ro) * SPARKLER; h.sr = ro;
    }
    this.rem = (this.target - Date.now()) / 1000;
    const rem = this.rem, phase = this.phase;
    if (rem > 0 && this.moment !== null) {   // re-armed (a new test countdown)
      this.moment = null; this.shards = []; this.confetti.p.length = 0; this.fw.reset();
    }

    // a new whole second
    const sec = Math.ceil(rem);
    if (sec !== this.lastSec && rem > 0) {
      if (this.lastSec !== null) this.onSecond(sec);
      this.lastSec = sec;
    }
    if (rem <= 0 && this.moment === null) this.midnight();

    this.flash = Math.max(0, this.flash - dt * (this.moment !== null ? 0.8 : 3));
    this.pulse = Math.max(0, this.pulse - dt * 2.5);

    // touches
    const tracked = this.tracker.update(dt, field.touches);
    for (const t of tracked) {
      if (phase === 'celebrate') {
        if (t.down) {
          this.fw.launch(t.x, t.y, { vol: 0.6 });
          this.confetti.burst(t.x, t.y, 70, 650, GOLDS);
          sfx.play('pop', { x: t.x / W, vol: 0.5, pitch: rand(0.9, 1.2) });
        }
      } else if (t.down) {
        this.sparkles.burst(t.x, t.y, { count: 26, color: GOLD, speed: 320, life: 1.1, size: 26 });
        this.sparkles.ring(t.x, t.y, { color: '255,220,150', radius: 120, life: 0.6, width: 6 });
        sfx.play('sparkle', { x: t.x / W, vol: 0.35, pitch: rand(0.9, 1.3) });
      } else if (Math.random() < dt * 12 && this.sparkles.parts.length < 400) {
        this.sparkles.burst(t.x, t.y, { count: 3, color: GOLDS[(Math.random() * 3) | 0], speed: 140, life: 0.8, size: 20 });
      }
    }
    this.sparkles.update(dt);

    // gold motes spiral in toward the clock, faster as midnight nears
    if (phase !== 'celebrate') {
      const urgency = 1 + clamp((60 - rem) / 60, 0, 1) * 2.5;
      const cx = W / 2, cy = H / 2;
      for (const m of this.motes) {
        // motes near a sparkler are drawn to it and circle it for a moment
        const mx = cx + Math.cos(m.a) * m.d, my = cy + Math.sin(m.a) * m.d * 0.62;
        for (const h of this.hands.list) {
          if (h.state !== 'hover' || (h.sx - mx) ** 2 + (h.sy - my) ** 2 > 240 * 240) continue;
          m.tw += dt * 10;
          m.d += Math.sign(Math.hypot(h.sx - cx, h.sy - cy) - m.d) * 40 * dt * h.hover;
        }
        m.d -= m.sp * urgency * dt;
        m.a += m.spin * urgency * dt;
        m.tw += dt * 5;
        if (m.d < 310) Object.assign(m, this.newMote());
      }
    }

    // shards of 2026
    for (const s of this.shards) {
      s.t += dt;
      s.vx *= 1 - 0.6 * dt; s.vy *= 1 - 0.6 * dt;
      s.x += s.vx * dt; s.y += s.vy * dt; s.r += s.vr * dt;
    }
    this.shards = this.shards.filter((s) => s.t < s.life);

    // the celebration keeps going
    if (this.moment !== null) {
      this.moment += dt;
      this.fw.idle = 0;   // we run the show, not the engine's idle timer
      this.fw.update(dt, { touches: [], hovers: [] });
      this.showIn -= dt;
      if (this.showIn <= 0) {
        const n = Math.random() < 0.25 ? 2 : 1;
        for (let k = 0; k < n; k++) this.fw.launch(rand(240, W - 240), rand(170, H - 170), { vol: 0.35, delay: k * 0.3 });
        this.showIn = (this.moment < 25 ? rand(0.35, 0.9) : rand(0.9, 2.2)) * (this.app.lite ? 1.7 : 1);
      }
      this.cannonIn -= dt;
      if (this.cannonIn <= 0) { this.cannon(Math.random() < 0.5 ? 0 : 1, Math.random() < 0.5 ? 0 : 1, 110); this.cannonIn = rand(6, 11); }
      this.salvoIn -= dt;
      if (this.salvoIn <= 0) { this.fw.finaleSalvo(); this.salvoIn = rand(35, 55); }
      const cap = this.app.lite ? 600 : 1100;   // particle budget for the Iris Xe
      if (this.confetti.p.length > cap) this.confetti.p.splice(0, this.confetti.p.length - cap);
    }
    this.confetti.update(dt);
  }

  onSecond(sec) {
    const W = this.W;
    if (sec <= 10) {
      // 10 .. 1: one punchy pop per second
      this.flash = 0.55 + (10 - sec) * 0.03;
      this.pulse = 1;
      sfx.play('boom', { vol: 0.5 + (10 - sec) * 0.04, pitch: 0.55 + (10 - sec) * 0.05 });
      sfx.play('tick', { vol: 0.9, pitch: 0.8 });
      this.sparkles.ring(W / 2, this.H / 2, { color: '255,215,140', radius: 520, life: 0.8, width: 18 });
      this.app.backdrop?.splash(0.5, 0.5, 1.2, 6);
    } else {
      this.pulse = 0.6;
      const k = clamp((60 - sec) / 50, 0, 1);
      sfx.play('tick', { vol: 0.25 + k * 0.45, pitch: 1.4 - k * 0.4 });
      if (sec % 10 === 0) { sfx.play('chime', { vol: 0.5 }); this.sparkles.ring(W / 2, this.H / 2, { color: '255,215,140', radius: 400, life: 1, width: 10 }); }
    }
  }

  // ------------------------------------------------------------------ the moment
  midnight() {
    const { W, H } = this;
    this.moment = 0;
    this.flash = 1;
    this.showIn = 0.6;
    this.cannonIn = 7;
    this.salvoIn = 30;
    // the old year breaks into pieces (both copies, in bottom-side coordinates, drawn mirrored too)
    const spr = glowText(String(this.year - 1), 130);
    const cols = 7, rows = 3, tw = spr.width / cols, th = spr.height / rows;
    const [ox, oy] = this.oldYearPos();
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      const x = ox - spr.width / 2 + (i + 0.5) * tw, y = oy - spr.height / 2 + (j + 0.5) * th;
      for (const tri of [0, 1]) {   // each cell breaks into two triangles
        const a = Math.atan2(y - oy, x - ox) + rand(-0.6, 0.6), v = rand(250, 800);
        this.shards.push({ sx: i * tw, sy: j * th, w: tw, h: th, tri, x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: 0, vr: rand(-7, 7), t: 0, life: rand(1.4, 2.6), spr });
      }
    }
    for (const [cx, cy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) this.cannon(cx, cy, 170);
    this.confetti.burst(W / 2, H / 2, 160, 1100, GOLDS);
    this.fw.finaleSalvo();
    sfx.play('boom', { vol: 1, pitch: 0.6 });
    sfx.play('horn', { vol: 0.9 });
    sfx.play('cheer', { vol: 0.9 });
    setTimeout(() => sfx.play('win', { vol: 0.8 }), 350);
    setTimeout(() => sfx.play('horn', { vol: 0.7, pitch: 1.25 }), 900);
    this.app.backdrop?.splash(0.5, 0.5, 2.5, 12);
    if (!this.highlighted) {
      this.highlighted = true;
      this.app.stats && this.app.stats.event('highlight', { game: 'midnight', text: `Rang in ${this.year} together at the island` });
    }
  }

  // a confetti cannon from a corner (cx, cy in 0/1)
  cannon(cx, cy, n) {
    const { W, H } = this;
    const x = cx ? W - 30 : 30, y = cy ? H - 30 : 30;
    const a0 = Math.atan2(H / 2 - y, W / 2 - x);
    for (let k = 0; k < n; k++) {
      const a = a0 + rand(-0.5, 0.5), v = rand(500, 1600);
      this.confetti.p.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, rot: rand(0, TAU), vr: rand(-12, 12), z: rand(0.6, 1.4),
        w: rand(12, 22), h: rand(6, 11), c: GOLDS[(Math.random() * GOLDS.length) | 0], life: rand(3, 5.5), ph: rand(0, TAU) });
    }
    sfx.play('pop', { x: x / W, vol: 0.8, pitch: 0.7 });
    sfx.play('whoosh', { x: x / W, vol: 0.4 });
  }

  oldYearPos() { return [this.W / 2 + 610, this.H / 2 + 150]; }
  newYearPos() { return [this.W / 2 - 610, this.H / 2 + 150]; }

  onEvent(name, e) {
    if (name === 'cupAdded') {
      const x = (e.x ?? 0.5) * this.W, y = (e.y ?? 0.5) * this.H;
      if (this.rem <= 0) { this.confetti.burst(x, y, 90, 700, GOLDS); sfx.play('clink', { x: e.x, vol: 0.7 }); sfx.play('pop', { x: e.x, vol: 0.5 }); }
      else { this.sparkles.burst(x, y, { count: 30, color: GOLD, speed: 260 }); sfx.play('clink', { x: e.x, vol: 0.5 }); }
    }
  }

  // ------------------------------------------------------------------ render
  render(ctx) {
    const { W, H } = this;
    const phase = this.phase, rem = this.rem;
    ctx.save();

    if (phase !== 'celebrate') {
      // darken gently as midnight approaches, more during the last ten
      const dark = phase === 'final' ? 0.45 : 0.1 + clamp((60 - rem) / 50, 0, 1) * 0.2;
      ctx.fillStyle = `rgba(2,2,10,${dark})`;
      ctx.fillRect(0, 0, W, H);
      this.renderMotes(ctx);
      this.renderCupGlow(ctx);
      if (phase === 'count') { this.renderRing(ctx); this.renderCount(ctx); } else this.renderFinal(ctx);
    } else {
      this.fw.render(ctx);
      this.confetti.render(ctx);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.renderCelebrate(ctx);
    }
    if (phase !== 'celebrate') { this.confetti.render(ctx); ctx.setTransform(1, 0, 0, 1, 0, 0); }
    this.renderHands(ctx);
    this.sparkles.render(ctx);

    if (this.flash > 0) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(255,222,160,${this.flash * (this.moment !== null ? 0.7 : 0.35)})`;
      ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.restore();
  }

  // a sparkler in each hovering hand (+ an aim ring after midnight)
  renderHands(ctx) {
    const t = this.time, after = this.phase === 'celebrate';
    for (const h of this.hands.list.concat(this.hands.fading)) {
      const a = h.hover;
      if (a < 0.03 || h.sx === undefined) continue;
      ctx.save();
      if (after) {
        const r = 70 + 12 * Math.sin(t * 6);
        ctx.globalAlpha = a * 0.8;
        ctx.strokeStyle = `rgba(${GOLD},0.9)`;
        ctx.lineWidth = 3;
        ctx.setLineDash([6, 12]);
        ctx.lineDashOffset = -t * 40;
        ctx.beginPath(); ctx.arc(h.x, h.y, r, 0, TAU); ctx.stroke();
        ctx.setLineDash([]);
      }
      // the wire
      ctx.globalAlpha = a;
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(h.x + 8, h.y + 10); ctx.lineTo(h.sx + 8, h.sy + 10); ctx.stroke();
      ctx.strokeStyle = '#9a9aa4';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(h.x, h.y); ctx.lineTo(h.sx, h.sy); ctx.stroke();
      ctx.strokeStyle = '#3a3230';
      ctx.lineWidth = 7;
      const bx = h.x + (h.sx - h.x) * 0.55, by = h.y + (h.sy - h.y) * 0.55;
      ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(h.sx, h.sy); ctx.stroke();
      // the burning tip spitting sparks
      ctx.globalCompositeOperation = 'lighter';
      const f = 1 + 0.2 * Math.sin(t * 37 + h.id);
      ctx.globalAlpha = a * 0.55;
      ctx.drawImage(glowSprite(GOLD, 64), h.sx - 110 * f, h.sy - 110 * f, 220 * f, 220 * f);
      ctx.globalAlpha = a;
      ctx.drawImage(glowSprite('255,250,230', 32), h.sx - 22, h.sy - 22, 44, 44);
      ctx.strokeStyle = 'rgba(255,230,170,0.95)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let k = 0; k < 16; k++) {
        const ang = Math.random() * TAU, r0 = 8 + Math.random() * 10, r1 = r0 + 20 + Math.random() * 55;
        ctx.moveTo(h.sx + Math.cos(ang) * r0, h.sy + Math.sin(ang) * r0);
        const x1 = h.sx + Math.cos(ang) * r1, y1 = h.sy + Math.sin(ang) * r1;
        ctx.lineTo(x1, y1);
        if (k % 3 === 0) { ctx.moveTo(x1, y1); ctx.lineTo(x1 + Math.cos(ang + 0.8) * 10, y1 + Math.sin(ang + 0.8) * 10); }
      }
      ctx.stroke();
      ctx.restore();
    }
  }

  renderMotes(ctx) {
    const cx = this.W / 2, cy = this.H / 2;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const m of this.motes) {
      const x = cx + Math.cos(m.a) * m.d, y = cy + Math.sin(m.a) * m.d * 0.62;
      const fadeIn = clamp((1150 - m.d) / 200, 0, 1), fadeOut = clamp((m.d - 310) / 120, 0, 1);
      const a = fadeIn * fadeOut * (0.45 + 0.35 * Math.sin(m.tw));
      if (a <= 0.01) continue;
      ctx.globalAlpha = a;
      ctx.drawImage(glowSprite(m.c, 32), x - m.s / 2, y - m.s / 2, m.s, m.s);
    }
    ctx.restore();
  }

  renderCupGlow(ctx) {
    const { W, H } = this;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const c of this.app.cups.cups) {
      const s = 170 + this.pulse * 60;
      ctx.globalAlpha = 0.5 + 0.2 * this.pulse;
      ctx.drawImage(glowSprite(GOLD, 64), c.x * W - s / 2, c.y * H - s / 2, s, s);
    }
    ctx.restore();
  }

  // 60 lights around the clock; one goes out every second
  renderRing(ctx) {
    const { W, H } = this;
    const cx = W / 2, cy = H / 2, R = 300;
    const rem = Math.max(0, this.rem), final = this.phase === 'final';
    const hot = clamp((20 - rem) / 20, 0, 1);              // gold → rose-gold in the last 20 s
    const col = `255,${Math.round(205 - 80 * hot)},${Math.round(90 + 40 * hot)}`;
    ctx.save();
    // dark disc so the digits read on the city
    const grd = ctx.createRadialGradient(cx, cy, R * 0.2, cx, cy, R * 1.15);
    grd.addColorStop(0, 'rgba(6,4,14,0.82)');
    grd.addColorStop(0.85, 'rgba(6,4,14,0.6)');
    grd.addColorStop(1, 'rgba(6,4,14,0)');
    ctx.fillStyle = grd;
    ctx.beginPath(); ctx.arc(cx, cy, R * 1.15, 0, TAU); ctx.fill();
    // halo pulse
    ctx.globalCompositeOperation = 'lighter';
    const hs = R * 2.6 * (1 + this.pulse * 0.08);
    ctx.globalAlpha = 0.25 + this.pulse * 0.35 + (final ? 0.15 : 0);
    ctx.drawImage(glowSprite(col, 128), cx - hs / 2, cy - hs / 2, hs, hs);
    // track
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.lineWidth = 16;
    ctx.strokeStyle = 'rgba(255,230,180,0.12)';
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.stroke();
    // draining arc (smooth, from the real clock); runs both ways from the top and bottom so it is
    // symmetric for both long sides
    const frac = clamp(rem / 60, 0, 1);
    ctx.lineCap = 'round';
    ctx.strokeStyle = `rgb(${col})`;
    ctx.lineWidth = 12;
    for (const base of [Math.PI / 2, -Math.PI / 2]) {
      ctx.beginPath();
      ctx.arc(cx, cy, R, base - frac * Math.PI, base + frac * Math.PI);
      ctx.stroke();
    }
    // the 60 second lights
    ctx.globalCompositeOperation = 'lighter';
    const lit = Math.ceil(rem);
    for (let i = 0; i < 60; i++) {
      // lights go out alternately from both ends so both sides see the ring drain equally
      const order = i < 30 ? i * 2 : (i - 30) * 2 + 1;
      const a = Math.PI / 2 + (i < 30 ? 1 : -1) * ((i % 30) + 0.5) / 30 * Math.PI;
      const on = order < lit;
      const x = cx + Math.cos(a) * (R + 34), y = cy + Math.sin(a) * (R + 34);
      const blink = order === lit - 1 ? 0.5 + 0.5 * Math.sin(this.time * 18) : 1;
      const s = on ? 34 : 14;
      ctx.globalAlpha = on ? 0.95 * blink : 0.18;
      ctx.drawImage(glowSprite(on ? col : '180,180,200', 32), x - s / 2, y - s / 2, s, s);
    }
    ctx.restore();
  }

  renderCount(ctx) {
    const { W, H } = this;
    const rem = Math.max(0, this.rem);
    const sec = Math.ceil(rem);
    const label = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    const clock = glowText(label, 190);
    const sub = glowText('TO MIDNIGHT', 40, { top: '#ffffff', bottom: '#ffe2a8', glow: 'rgba(255,200,120,0.6)' });
    const oldY = glowText(String(this.year - 1), 130);
    const newY = glowText(String(this.year), 130, { top: '#f4f6ff', bottom: '#9aa6c8', glow: 'rgba(160,190,255,0.5)' });
    const bye = glowText('GOODBYE', 44, { top: '#ffffff', bottom: '#ffd890', glow: 'rgba(255,200,120,0.6)' });
    const hello = glowText('HELLO', 44, { top: '#ffffff', bottom: '#c8d4ff', glow: 'rgba(160,190,255,0.6)' });
    const beat = 1 + this.pulse * 0.05;
    const [ox, oy] = this.oldYearPos(), [nx, ny] = this.newYearPos();
    const ghost = 0.35 + 0.4 * clamp((60 - rem) / 50, 0, 1);
    bothSides(ctx, W, H, () => {
      drawSprite(ctx, clock, W / 2, H / 2 + 95, beat);
      drawSprite(ctx, sub, W / 2, H / 2 + 222, 1, 0.9);
      drawSprite(ctx, bye, ox, oy - 105, 1, 0.9);
      drawSprite(ctx, oldY, ox, oy, beat);
      drawSprite(ctx, hello, nx, ny - 105, 1, 0.8 * ghost + 0.2);
      drawSprite(ctx, newY, nx, ny, 1, ghost);
    });
  }

  renderFinal(ctx) {
    const { W, H } = this;
    const rem = Math.max(0, this.rem);
    const sec = Math.ceil(rem);
    const k = clamp(sec - rem, 0, 1);         // 0 → 1 through this second
    const num = glowText(String(sec), 310, { glow: 'rgba(255,190,80,0.85)', weight: 800 });
    const s = k < 0.12 ? 1.3 - (k / 0.12) * 0.3 : 1 - (k - 0.12) * 0.1;
    const a = k > 0.85 ? (1 - k) / 0.15 : 1;
    const shout = glowText(`${sec}!`, 70, { top: '#ffffff', bottom: '#ffd0d8', glow: 'rgba(255,120,160,0.8)' });
    const cue = glowText('SHOUT IT!', 40, { top: '#ffffff', bottom: '#ffd0d8', glow: 'rgba(255,120,160,0.6)' });
    const oldY = glowText(String(this.year - 1), 130);
    const [ox, oy] = this.oldYearPos();
    const shake = (1 - k) * 6 * (11 - sec) / 10;
    bothSides(ctx, W, H, () => {
      drawSprite(ctx, num, W / 2 + rand(-shake, shake), H / 2 + 215, s, a);
      drawSprite(ctx, shout, W / 2 - 620, H / 2 + 150, 1 + (1 - k) * 0.3, 0.6 + 0.4 * (1 - k));
      drawSprite(ctx, cue, W / 2 - 620, H / 2 + 60, 1, 0.8);
      drawSprite(ctx, oldY, ox + rand(-1, 1) * (11 - sec), oy, 1, 0.9);
    });
  }

  renderCelebrate(ctx) {
    const { W, H } = this;
    const t = this.moment ?? 0;
    // shards of the old year
    if (this.shards.length) {
      bothSides(ctx, W, H, () => {
        for (const s of this.shards) {
          ctx.save();
          ctx.globalAlpha = clamp(1 - s.t / s.life, 0, 1);
          ctx.translate(s.x, s.y);
          ctx.rotate(s.r);
          ctx.beginPath();
          if (s.tri) { ctx.moveTo(-s.w / 2, -s.h / 2); ctx.lineTo(s.w / 2, -s.h / 2); ctx.lineTo(-s.w / 2, s.h / 2); }
          else { ctx.moveTo(s.w / 2, -s.h / 2); ctx.lineTo(s.w / 2, s.h / 2); ctx.lineTo(-s.w / 2, s.h / 2); }
          ctx.clip();
          ctx.drawImage(s.spr, s.sx, s.sy, s.w, s.h, -s.w / 2, -s.h / 2, s.w, s.h);
          ctx.restore();
        }
      });
    }
    const year = glowText(String(this.year), 200);
    const happy = glowText('HAPPY NEW YEAR', 100, { top: '#ffffff', bottom: '#ffd27a' });
    const kY = clamp((t - 0.25) / 0.5, 0, 1), kH = clamp((t - 0.1) / 0.5, 0, 1);
    // overshoot pop-in, then a slow breathing
    const pop = (k) => (k < 1 ? 0.4 + 0.75 * Math.sin(k * Math.PI * 0.62) / Math.sin(Math.PI * 0.62) - 0.15 * k : 1 + 0.03 * Math.sin(t * 3));
    const ys = pop(kY);
    bothSides(ctx, W, H, () => {
      // a soft dark bed so the words read over the fireworks
      ctx.globalAlpha = 0.55 * kH;
      ctx.drawImage(glowSprite('0,0,8', 64), W / 2 - 560, H / 2 - 20, 1120, 380);
      ctx.globalAlpha = 1;
      drawSprite(ctx, year, W / 2, H / 2 + 105, ys, kY);
      drawSprite(ctx, happy, W / 2, H / 2 + 265, pop(kH), kH);
    });
  }
}
