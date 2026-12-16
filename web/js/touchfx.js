// Touch FX: a light layer over every scene so the table always answers a touch.
//   - finger trails: a short luminous comet ribbon behind each moving finger (gone in ~0.35 s)
//   - light ripples: a soft expanding ring where a finger lands, plus a gentle backdrop splash
//   - cup glow: a warm halo pooling around each resting cup, breathing slowly, and a ring pulse
//     when a cup is set down
// Nothing extra happens when nobody touches the table.
//
// Drawn by the app after the scene and before the party border / overlays / menus.
// Turn it off for the whole table with config.touchFx = false.
//
// Scenes choose what they get with a static field (default: everything):
//   static touchFx = false;      // nothing (precise game UI, own touch effects)
//   static touchFx = 'touch';    // trails + rings, no cup glow (cups are game pieces)
//   static touchFx = 'cups';     // cup glow only
//   static touchFx = { trails: false };  // any mix of trails / rings / cups / splash
// and may pick the colour: static touchColor = '255,220,160' (or an instance touchColor).
// Rings and splashes are skipped automatically when the scene already made its own ring
// (a Sparkles ring) or backdrop splash at the same spot.

import { glowSprite, Sparkles } from './fx.js';
import { isNye } from './party.js';

const TRAIL_LIFE = 0.35; // seconds a trail point lives
const MAX_PTS = 24; // per finger (12 in lite mode)
const MATCH_PX = 170; // a blob this close to last frame's finger is the same finger
const LOST_SEC = 0.1; // a finger missing this long has lifted
const DOWN_DELAY = 0.06; // wait this long before a touch-down ring, to see if the scene made one
const NEAR_PX = 150; // a scene ring / splash this close counts as "already done"

const FLAG_PRESETS = {
  true: { trails: true, rings: true, cups: true, splash: true },
  false: { trails: false, rings: false, cups: false, splash: false },
  touch: { trails: true, rings: true, cups: false, splash: true },
  cups: { trails: false, rings: false, cups: true, splash: false },
};

// Halo sprite: clear in the middle (the cup stands there), brightest just outside the rim.
const haloCache = new Map();
function haloSprite(color, size = 128) {
  const key = color + size;
  if (haloCache.has(key)) return haloCache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const h = size / 2;
  const grd = g.createRadialGradient(h, h, 0, h, h, h);
  grd.addColorStop(0, `rgba(${color},0)`);
  grd.addColorStop(0.3, `rgba(${color},0)`);
  grd.addColorStop(0.4, `rgba(${color},0.85)`);
  grd.addColorStop(0.55, `rgba(${color},0.4)`);
  grd.addColorStop(0.78, `rgba(${color},0.1)`);
  grd.addColorStop(1, `rgba(${color},0)`);
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  haloCache.set(key, c);
  return c;
}

export class TouchFX {
  constructor(app) {
    this.app = app;
    this.tracks = []; // fingers: { x, y, pts: [{x, y, t}], seen, missing, alive, born, down }
    this.rings = []; // { x, y, t, life, r0, r1, w, a, warm }
    this.halos = new Map(); // cup id -> { x, y, k, gone, t }
    this.pending = []; // touch-downs waiting DOWN_DELAY: { x, y, t }
    this.recent = []; // the scene's own splashes / rings lately: { x, y, t }
    this.time = 0;
    this._scene = null;
    this._sparkles = [];
  }

  get enabled() { return this.app.config.touchFx !== false; }

  flags() {
    const S = this.app.scene && this.app.scene.constructor;
    const f = S ? S.touchFx : undefined;
    if (f === undefined || f === null) return FLAG_PRESETS.true;
    if (typeof f === 'object') return { ...FLAG_PRESETS.true, ...f };
    return FLAG_PRESETS[String(f)] || FLAG_PRESETS.true;
  }

  // Theme colours: [outer glow, bright core, cup warmth].
  colors() {
    const sc = this.app.scene;
    const own = sc && (sc.touchColor || sc.constructor.touchColor);
    const nye = isNye(this.app.config);
    const outer = own || (nye ? '255,214,140' : '160,210,255');
    const core = nye ? '255,247,226' : '236,246,255';
    const warm = nye ? '255,200,128' : '255,196,140';
    return [outer, core, warm];
  }

  // Sparkles instances the scene owns (to spot its own touch rings).
  _sceneSparkles() {
    const sc = this.app.scene;
    if (sc !== this._scene) {
      this._scene = sc;
      this._sparkles = sc ? Object.values(sc).filter((v) => v instanceof Sparkles) : [];
      this.pending.length = 0;
    }
    return this._sparkles;
  }

  // Call after the scene's update (so this frame's scene splashes are visible).
  update(dt, field) {
    this.time += dt;
    const t = this.time, app = this.app, W = app.W, H = app.H;
    const on = this.enabled && app.mode !== 'fit';
    const fl = this.flags();

    // --- what the scene did itself this frame
    const bd = app.backdrop;
    if (bd && bd.splashes) for (const s of bd.splashes) if (!s._tfx) this.recent.push({ x: s[0] * W, y: (1 - s[1]) * H, t });
    for (const sp of this._sceneSparkles()) for (const r of sp.rings) if (r.t <= dt * 1.5 && !r._tfx) { r._tfx = 1; this.recent.push({ x: r.x, y: r.y, t }); }
    while (this.recent.length && t - this.recent[0].t > 0.35) this.recent.shift();
    if (this.recent.length > 40) this.recent.splice(0, this.recent.length - 40);

    // --- fingers: match this frame's touch blobs to last frame's fingers
    const blobs = on ? field.touches : [];
    const used = new Uint8Array(blobs.length);
    for (const tr of this.tracks) {
      if (!tr.alive) continue;
      let best = -1, bd2 = MATCH_PX * MATCH_PX;
      for (let i = 0; i < blobs.length; i++) {
        if (used[i]) continue;
        const dx = blobs[i].x * W - tr.x, dy = blobs[i].y * H - tr.y, d = dx * dx + dy * dy;
        if (d < bd2) { bd2 = d; best = i; }
      }
      if (best >= 0) {
        used[best] = 1;
        tr.x = blobs[best].x * W; tr.y = blobs[best].y * H;
        tr.missing = 0; tr.seen++;
        this._addPoint(tr, t);
        // seen on two frames: a real touch, not sensor speckle
        if (tr.seen === 2 && !tr.down) { tr.down = true; this.pending.push({ x: tr.x, y: tr.y, t: tr.born }); }
      } else if ((tr.missing += dt) > LOST_SEC) tr.alive = false;
    }
    for (let i = 0; i < blobs.length; i++) {
      if (used[i] || this.tracks.length > 16) continue;
      const tr = { x: blobs[i].x * W, y: blobs[i].y * H, pts: [], seen: 1, missing: 0, alive: true, born: t, down: false };
      this._addPoint(tr, t);
      this.tracks.push(tr);
    }
    for (const tr of this.tracks) while (tr.pts.length && t - tr.pts[0].t > TRAIL_LIFE) tr.pts.shift();
    this.tracks = this.tracks.filter((tr) => tr.alive || tr.pts.length);

    // --- touch-downs: a ring (and a gentle splash) unless the scene already made one here
    const calm = !!(app.party && app.party.calm);
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i];
      if (t - p.t < DOWN_DELAY) continue;
      this.pending.splice(i, 1);
      if (!on) continue;
      const done = this.recent.some((r) => Math.abs(r.x - p.x) < NEAR_PX && Math.abs(r.y - p.y) < NEAR_PX);
      if (done) continue;
      if (fl.rings) this.rings.push({ x: p.x, y: p.y, t: 0, life: calm ? 0.7 : 0.85, r0: 14, r1: calm ? 90 : 130, w: 5, a: calm ? 0.35 : 0.55, warm: false });
      if (fl.splash && !calm && bd && bd.active && bd.splash) {
        bd.splash(p.x / W, p.y / H, 0.35, 1);
        bd.splashes[bd.splashes.length - 1]._tfx = 1;
      }
    }

    // --- cups: halos follow resting cups; a pulse when one is set down
    const cups = app.cups.cups, r = this.cupRadius();
    for (const c of cups) {
      let h = this.halos.get(c.id);
      if (!h) {
        h = { x: c.x * W, y: c.y * H, k: 0, gone: false, t: 0, seed: c.id * 1.7 };
        this.halos.set(c.id, h);
        if (on && fl.cups && this.time > 0.5) this.rings.push({ x: h.x, y: h.y, t: 0, life: 1.1, r0: r * 1.1, r1: r * (calm ? 2.6 : 3.4), w: 6, a: calm ? 0.35 : 0.5, warm: true });
      }
      h.x = c.x * W; h.y = c.y * H; h.gone = false; h.seen = t;
    }
    for (const [id, h] of this.halos) {
      if (h.seen !== t) h.gone = true;
      h.t += dt;
      h.k = h.gone ? h.k - dt / 0.5 : Math.min(1, h.k + dt / 0.6);
      if (h.gone && h.k <= 0) this.halos.delete(id);
    }

    for (let i = this.rings.length - 1; i >= 0; i--) if ((this.rings[i].t += dt) >= this.rings[i].life) this.rings.splice(i, 1);
  }

  _addPoint(tr, t) {
    const pts = tr.pts, last = pts[pts.length - 1];
    if (last && Math.abs(last.x - tr.x) + Math.abs(last.y - tr.y) < 4) { last.t = t; return; }
    pts.push({ x: tr.x, y: tr.y, t });
    const cap = this.app.lite ? MAX_PTS / 2 : MAX_PTS;
    if (pts.length > cap) pts.splice(0, pts.length - cap);
  }

  cupRadius() {
    const cfg = this.app.config;
    return ((cfg.cupDiameterMm || 92) / 2 / cfg.tableLengthMm) * this.app.W;
  }

  render(ctx) {
    if (!this.enabled) return;
    const fl = this.flags();
    const hasTrails = fl.trails && this.tracks.length;
    const hasCups = fl.cups && this.halos.size;
    if (!hasTrails && !hasCups && !this.rings.length) return; // idle: nothing extra
    const app = this.app, t = this.time, lite = app.lite;
    const calm = app.party && app.party.calm ? 0.6 : 1;
    const [outer, core, warm] = this.colors();
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // cup halos (under everything else of ours)
    if (hasCups) {
      const r = this.cupRadius(), spr = haloSprite(warm);
      for (const h of this.halos.values()) {
        const breathe = 0.5 + 0.5 * Math.sin(t * 1.1 + h.seed);
        const k = h.k * h.k * (3 - 2 * h.k);
        const s = r * 6.4 * (0.98 + 0.05 * breathe);
        ctx.globalAlpha = k * (0.42 + 0.2 * breathe) * calm;
        ctx.drawImage(spr, h.x - s / 2, h.y - s / 2, s, s);
      }
    }

    // rings: touch-down ripples and cup set-down pulses
    for (const rg of this.rings) {
      if (rg.warm ? !fl.cups : !fl.rings) continue;
      const k = rg.t / rg.life, e = 1 - (1 - k) * (1 - k) * (1 - k);
      const rad = rg.r0 + (rg.r1 - rg.r0) * e;
      ctx.globalAlpha = (1 - k) * (1 - k) * rg.a * calm;
      ctx.strokeStyle = `rgb(${rg.warm ? warm : outer})`;
      ctx.lineWidth = rg.w * (1 - k * 0.6);
      ctx.beginPath();
      ctx.arc(rg.x, rg.y, rad, 0, 6.2832);
      ctx.stroke();
      if (!rg.warm && k < 0.4 && !lite) { // a brief soft flash where the finger landed
        const s = 110 * (1 - k);
        ctx.globalAlpha = (0.4 - k) * 0.6 * calm;
        ctx.drawImage(glowSprite(outer, 64), rg.x - s / 2, rg.y - s / 2, s, s);
      }
    }

    // finger trails: a soft wide glow pass and a bright thin core, tapering with age
    if (hasTrails) {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const passes = lite ? [[core, 7, 0.75]] : [[outer, 32, 0.16], [outer, 14, 0.34], [core, 6, 0.85]];
      for (const tr of this.tracks) {
        const pts = tr.pts;
        if (pts.length >= 2) {
          for (const [col, w, a] of passes) {
            ctx.strokeStyle = `rgb(${col})`;
            for (let i = 1; i < pts.length; i++) {
              const p0 = pts[i - 1], p1 = pts[i];
              const k = Math.max(0, 1 - (t - p1.t) / TRAIL_LIFE) * (i / pts.length);
              if (k <= 0.02) continue;
              ctx.globalAlpha = a * k * calm;
              ctx.lineWidth = w * (0.35 + 0.65 * k);
              ctx.beginPath();
              ctx.moveTo(p0.x, p0.y);
              ctx.lineTo(p1.x, p1.y);
              ctx.stroke();
            }
          }
        }
        if (tr.alive) { // the comet's head: a small glow at the fingertip
          const s = 64;
          ctx.globalAlpha = 0.32 * calm;
          ctx.drawImage(glowSprite(outer, 64), tr.x - s / 2, tr.y - s / 2, s, s);
        }
      }
    }
    ctx.restore();
  }
}
