// SNOW GLOBE (build scene)
// The island is the inside of a giant snow globe with a tiny village in the middle. Snow is a real
// lit 3D height field (xmas-common Relief): flakes that land pile up into drifts, and a hand held
// still PACKS SNOW, rolling a snowman ball by ball (base, body, head + hat and carrot), facing whoever
// built it. Snowmen stay. A hovering hand wears a knit mitten: falling flakes are caught and swirl
// around its fingertips, and a ghost snowball shows where a touch would start rolling a snowman.
// Swipe or wave to shake the globe: a vortex kicks the snow up into a swirling 3D blizzard that
// slowly settles. Cups become little lit pine trees. Music: snow swirls on beats, snowmen hop,
// tree lights chase, a drop sets off a full blizzard.

import { clamp, rand, glowSprite, textBothSides, makeNoise } from '../fx.js';
import { sfx } from '../sfx.js';
import { Relief, proj, sphereSprite, shadowSprite, beatOf, makeCanvas } from './xmas-common.js';
import { Hands } from './hands.js';

const SNOW = [214, 224, 244];
const VILLAGE = { x: 960, y: 452, rx: 260, ry: 205 };
const MAX_FLAKES = 1100;
const LIGHTS = ['255,80,80', '255,210,90', '120,220,255', '140,255,150', '255,140,230'];

export default class SnowGlobeScene {
  static id = 'snowglobe';
  static cupArt = true;
  static title = 'Snow Globe';
  static kind = 'ambient';
  static backdrop = { image: 'bg-snowglobe.jpg', fx: 'still', snow: 0.08, veil: 0.18, atmos: [0.12, 0.18, 0.35], edgeFrost: 0.35, dim: 0.95 };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.ownSounds = true;
    this.relief = new Relief(this.W, this.H, 6, { maxH: 170, ambient: 0.3, sparkle: 0.9, shadow: 0.6 });
    this.glass = this._glass();
    this.flakeSpr = glowSprite('255,255,255', 32);
    this.mitten = makeMitten();
    this.reset();
  }

  destroy() { this.relief.dispose(); }

  reset() {
    this.time = 0;
    this.flakes = [];
    this.snowmen = [];
    this.builds = [];
    this.trees = new Map();
    this.swirl = 0.6; // starts mid-shake, settling
    this.prevHands = [];
    this.idle = 0;
    this.sndCool = {};
    this.hands = new Hands();
    // soft drifts banked against the glass
    const r = this.relief, nz = makeNoise(7);
    r.clear();
    for (let i = 0; i < r.h.length; i++) {
      const gx = i % r.gw, gy = (i / r.gw) | 0;
      const ex = Math.min(gx, r.gw - 1 - gx) / r.gw, ey = Math.min(gy, r.gh - 1 - gy) / r.gh;
      const e = Math.min(ex * 2.1, ey);
      const n = nz(gx / 22, gy / 22, 4) - 0.5;
      const v = (0.11 - e + n * 0.09) * 420;
      r.h[i] = v > 0 ? Math.max(0, 70 * (1 - Math.exp(-v / 45)) + n * 10 * Math.min(1, v / 40) - 2) : 0;
      r.col.set([...SNOW, 70], i * 4);
    }
    r.touchAll();
    for (let i = 0; i < 500; i++) this._spawnFlake(rand(0, this.W), rand(0, this.H), rand(0, 650));
  }

  _spawnFlake(x, y, z, vx = 0, vy = 0, vz = 0) {
    if (this.flakes.length >= MAX_FLAKES) return;
    this.flakes.push({ x, y, z, vx, vy, vz, s: rand(0.6, 1.4), w: rand(0, 6.28) });
  }

  inVillage(x, y) {
    const dx = (x - VILLAGE.x) / VILLAGE.rx, dy = (y - VILLAGE.y) / VILLAGE.ry;
    return dx * dx + dy * dy < 1;
  }

  // Curved glass reflections on the inside of the globe (static, pre-rendered).
  _glass() {
    const { W, H } = this, c = makeCanvas(W, H), g = c.getContext('2d');
    g.lineCap = 'round';
    const arc = (cx, cy, rx, ry, a0, a1, w, a) => {
      g.strokeStyle = `rgba(220,235,255,${a})`;
      g.lineWidth = w;
      g.beginPath();
      g.ellipse(cx, cy, rx, ry, 0, a0, a1);
      g.stroke();
    };
    g.filter = 'blur(6px)';
    arc(W / 2, H / 2, W * 0.47, H * 0.44, Math.PI * 1.08, Math.PI * 1.42, 26, 0.16);
    arc(W / 2, H / 2, W * 0.45, H * 0.41, Math.PI * 1.12, Math.PI * 1.3, 8, 0.25);
    arc(W / 2, H / 2, W * 0.47, H * 0.44, Math.PI * 0.08, Math.PI * 0.4, 22, 0.1);
    g.filter = 'none';
    const v = g.createRadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, W * 0.62);
    v.addColorStop(0, 'rgba(10,20,50,0)');
    v.addColorStop(1, 'rgba(10,20,50,0.45)');
    g.fillStyle = v;
    g.fillRect(0, 0, W, H);
    return c;
  }

  _sound(name, x, opts = {}, cool = 0.3) {
    if ((this.sndCool[name] || 0) > this.time) return;
    this.sndCool[name] = this.time + cool;
    sfx.play(name, { x, ...opts });
  }

  update(dt, field) {
    this.time += dt;
    const { W, H } = this, r = this.relief, beat = beatOf(this.app);
    this.hands.update(dt, field, W, H);
    const catchers = [];
    for (const h of this.hands.list) {
      const ro = h.edgeRot ?? h.rot;
      h.ax = h.x + Math.sin(ro) * 60; h.ay = h.y - Math.cos(ro) * 60;
      h.canBuild = !this.inVillage(h.ax, h.ay) && !this.snowmen.some((s) => Math.hypot(s.x - h.ax, s.y - h.ay) < 120);
      if (h.state === 'hover' && h.hover > 0.2 && Math.hypot(h.vx, h.vy) < 500) catchers.push(h);
    }

    // --- hands: track velocity by matching to last frame's blobs
    const hands = field.touches.map((t) => ({ x: t.x * W, y: t.y * H, touch: true })).concat(field.hovers.map((t) => ({ x: t.x * W, y: t.y * H, touch: false })));
    for (const h of hands) {
      let best = null, bd = 160;
      for (const p of this.prevHands) { const d = Math.hypot(p.x - h.x, p.y - h.y); if (d < bd) { bd = d; best = p; } }
      h.vx = best ? (h.x - best.x) / Math.max(dt, 1e-3) : 0;
      h.vy = best ? (h.y - best.y) / Math.max(dt, 1e-3) : 0;
      h.speed = best ? Math.hypot(h.vx, h.vy) * 0.5 + (best.speed || 0) * 0.5 : 0;
    }
    this.prevHands = hands;
    this.idle = hands.length ? 0 : this.idle + dt;

    // --- building: a still touch packs snow and rolls a snowman
    for (const b of this.builds) b.held = false;
    for (const h of hands) {
      if (!h.touch) continue;
      if (h.speed > 380) {
        // fast swipe: shake the globe and kick snow off the ground
        this.swirl = Math.min(2, this.swirl + dt * h.speed / 900);
        let taken = 0;
        r.each(h.x, h.y, 70, (i, d) => { const m = Math.min(r.h[i], (1 - d) * 18 * dt * 10); r.h[i] -= m; taken += m; });
        const n = Math.min(14, taken / 6);
        for (let k = 0; k < n; k++) this._spawnFlake(h.x + rand(-50, 50), h.y + rand(-50, 50), rand(5, 40), h.vx * 0.4 + rand(-80, 80), h.vy * 0.4 + rand(-80, 80), rand(120, 320));
        this._sound('whoosh', h.x / W, { vol: 0.35 }, 1.6);
        continue;
      }
      const th = this.hands.nearest(h.x, h.y, 160), hx = th ? th.ax : h.x, hy = th ? th.ay : h.y;
      if (this.inVillage(hx, hy)) continue;
      let b = this.builds.find((o) => Math.hypot(o.x - hx, o.y - hy) < 110);
      if (!b) {
        if (this.snowmen.some((s) => Math.hypot(s.x - hx, s.y - hy) < 120)) continue;
        b = { x: hx, y: hy, t: 0, stage: 0 };
        this.builds.push(b);
      }
      b.held = true;
      b.x += (hx - b.x) * dt * 2;
      b.y += (hy - b.y) * dt * 2;
      b.t += dt;
      r.add(b.x, b.y, 110, dt * 14, SNOW, 0.3);
      if (Math.random() < dt * 20) this._spawnFlake(b.x + rand(-60, 60), b.y + rand(-60, 60), rand(5, 30), rand(-60, 60), rand(-60, 60), rand(40, 140));
      const stage = b.t > 3.3 ? 3 : b.t > 2.2 ? 2 : b.t > 1.1 ? 1 : 0;
      if (stage > b.stage) {
        b.stage = stage;
        if (!b.man) {
          b.man = new Snowman(b.x, b.y, H);
          const who = this.hands.nearest(b.x, b.y, 220);
          if (who) { const ro = who.edgeRot ?? who.rot; b.man.face = Math.atan2(Math.cos(ro), -Math.sin(ro)) + rand(-0.3, 0.3); }
          this.snowmen.push(b.man);
        }
        b.man.stage = stage;
        b.man.pop = 1;
        this._sound(stage === 3 ? 'chime' : 'pop', b.x / W, { vol: 0.5, pitch: 0.8 + stage * 0.15 }, 0.1);
        if (stage === 3) {
          this._sound('sparkle', b.x / W, { vol: 0.5 }, 0.2);
          this.app.backdrop.splash(b.x / W, b.y / H, 1, 1.6);
          for (let k = 0; k < 40; k++) { const a = rand(0, 6.28); this._spawnFlake(b.x, b.y, 90, Math.cos(a) * 260, Math.sin(a) * 260, rand(150, 300)); }
        }
      }
    }
    // abandoned builds: finished ones are done, unfinished snowmen stay as they are
    this.builds = this.builds.filter((b) => b.held || (b.stage < 3 && b.t > 0 && (b.idle = (b.idle || 0) + dt) < 2.5));
    if (this.snowmen.length > 9) {
      const old = this.snowmen.find((s) => !s.melting);
      if (old) old.melting = true;
    }
    for (const s of this.snowmen) s.update(dt, beat, r);
    this.snowmen = this.snowmen.filter((s) => s.melt < 1);

    // --- music
    if (beat.onBeat) {
      this.swirl = Math.min(2, this.swirl + 0.18 + beat.bass * 0.3);
      for (const s of this.snowmen) s.hop = 1;
    }
    if (beat.drop) {
      this.swirl = 2;
      this._sound('whoosh', 0.5, { vol: 0.6, pitch: 0.7 }, 0.5);
      for (let k = 0; k < 260; k++) {
        const x = rand(0, W), y = rand(0, H), hh = r.heightAt(x, y);
        if (hh > 4) r.add(x, y, 30, -3);
        this._spawnFlake(x, y, rand(5, 60), rand(-120, 120), rand(-120, 120), rand(200, 420));
      }
    }

    // --- flakes: gravity + globe vortex + local gusts from moving hands
    this.swirl = Math.max(0.08, this.swirl * Math.pow(0.86, dt));
    const sw = this.swirl, cx = W / 2, cy = H / 2;
    const fl = this.flakes;
    for (let i = fl.length - 1; i >= 0; i--) {
      const f = fl[i];
      const dx = f.x - cx, dy = (f.y - cy) * 1.9, d = Math.hypot(dx, dy) + 1;
      // tangential swirl (counter-clockwise), gently pulled inward, lifted while the globe is shaken
      const tang = sw * 260 * Math.min(1, d / 300);
      let ax = (-dy / d) * tang - (dx / d) * sw * 30 - f.vx;
      let ay = (dx / d) * tang * 0.55 - (dy / d) * sw * 18 - f.vy;
      for (const h of hands) {
        const hx = f.x - h.x, hy = f.y - h.y, hd2 = hx * hx + hy * hy;
        if (hd2 < 200 * 200 && h.speed > 60) {
          const k = (1 - Math.sqrt(hd2) / 200) * Math.min(1.5, h.speed / 500);
          ax += h.vx * k * 2 + (-hy) * k * 3;
          ay += h.vy * k * 2 + hx * k * 3;
          f.vz += k * 260 * dt;
        }
      }
      // a hovering mitten catches flakes: they swirl in a little eddy around its fingertips
      for (const h of catchers) {
        const hx = h.ax - f.x, hy = h.ay - f.y, d2 = hx * hx + hy * hy;
        if (d2 > 280 * 280) continue;
        const dd = Math.sqrt(d2) + 1, k = h.hover * (1 - dd / 280);
        ax += ((hx / dd) * (dd - 70) * 2.2 - (hy / dd) * 160) * k;
        ay += ((hy / dd) * (dd - 70) * 2.2 + (hx / dd) * 160) * k;
        f.vz += (60 - f.z) * k * dt * 1.5;
      }
      f.vx += ax * dt * 1.2;
      f.vy += ay * dt * 1.2;
      f.vz += (-45 + sw * 22 * Math.sin(f.w + this.time) - f.vz * 0.6) * dt;
      f.w += dt * 2;
      f.x += (f.vx + Math.sin(f.w) * 12) * dt;
      f.y += (f.vy + Math.cos(f.w * 0.7) * 8) * dt;
      f.z = Math.min(900, f.z + f.vz * dt);
      if (f.x < -40) f.x += W + 80; else if (f.x > W + 40) f.x -= W + 80;
      if (f.y < -40) f.y += H + 80; else if (f.y > H + 40) f.y -= H + 80;
      const ground = r.heightAt(f.x, f.y);
      if (f.z <= ground) {
        if (!this.inVillage(f.x, f.y) && f.x > 0 && f.x < W && f.y > 0 && f.y < H) r.add(f.x, f.y, 16, 0.55 * f.s, SNOW, 0.25);
        fl[i] = fl[fl.length - 1];
        fl.pop();
      }
    }
    // gentle constant snowfall from the top of the globe
    const want = 380 + sw * 120;
    for (let k = 0; k < 12 && fl.length < want; k++) this._spawnFlake(rand(0, W), rand(0, H), rand(550, 800), 0, 0, -20);

    // snow settles: relax steep slopes (only every other frame) and very slowly sinter/melt so it never fills up
    this._slumpT = (this._slumpT || 0) + dt;
    if (this._slumpT > 0.033) {
      this._slumpT = 0;
      r.slump(1.05, 0.2);
      this._meltT = (this._meltT || 0) + 1;
      if (this._meltT % 30 === 0) for (let i = 0; i < r.h.length; i++) if (r.h[i] > 0) r.h[i] = Math.max(0, r.h[i] - 0.06 - r.h[i] * 0.002);
    }

    for (const tr of this.trees.values()) {
      tr.grow = Math.min(1, tr.grow + dt * 2.5);
      if (tr.dying) tr.grow -= dt * 5;
    }
    for (const [k, tr] of this.trees) if (tr.dying && tr.grow <= 0) this.trees.delete(k);
    // follow the tracked cups
    for (const c of this.app.cups.cups) {
      const tr = this.trees.get(c.id);
      if (tr && !tr.dying) { tr.x = c.x * W; tr.y = c.y * H; }
    }
  }

  onEvent(name, e) {
    const { W, H } = this;
    const x = (e.x ?? 0.5) * W, y = (e.y ?? 0.5) * H;
    if (name === 'cupAdded') {
      const id = e.id ?? (this.app.cups.cups.find((c) => Math.abs(c.x - e.x) < 0.02 && Math.abs(c.y - e.y) < 0.02) || {}).id ?? Math.random();
      this.trees.set(id, new Tree(x, y));
      this.relief.add(x, y, 120, 26, SNOW, 0.3);
      sfx.play('sparkle', { x: e.x, vol: 0.45 });
      for (let k = 0; k < 30; k++) { const a = rand(0, 6.28); this._spawnFlake(x, y, 60, Math.cos(a) * 200, Math.sin(a) * 200, rand(100, 250)); }
    } else if (name === 'cupRemoved') {
      let best = this.trees.has(e.id) ? e.id : null, bd = 1e9;
      if (best == null) for (const [k, tr] of this.trees) { const d = Math.hypot(tr.x - x, tr.y - y); if (!tr.dying && d < bd) { bd = d; best = k; } }
      if (best != null) this.trees.get(best).dying = true;
      sfx.play('pop', { x: e.x, vol: 0.4 });
      for (let k = 0; k < 50; k++) { const a = rand(0, 6.28); this._spawnFlake(x, y, rand(40, 120), Math.cos(a) * 300, Math.sin(a) * 300, rand(150, 300)); }
    } else if (name === 'bounce') {
      this.swirl = Math.min(2, this.swirl + 0.6);
      sfx.play('whoosh', { x: e.x ?? 0.5, vol: 0.4 });
    }
  }

  render(ctx) {
    const { W, H } = this, beat = beatOf(this.app);
    this.relief.render(ctx, 1 / 60);

    // draw ground things and falling flakes back-to-front by height so the 3D reads
    const items = [];
    for (const s of this.snowmen) items.push(s);
    for (const t of this.trees.values()) items.push(t);
    for (const it of items) it.renderShadow(ctx);
    // low flakes under objects
    this._drawFlakes(ctx, 0, 120);
    for (const it of items) it.render(ctx, W, H, beat, this.time);
    this._drawFlakes(ctx, 120, 1e9);
    this._renderHands(ctx);
    ctx.drawImage(this.glass, 0, 0);

    // a gentle hint while nobody is playing and nothing is built yet
    if (this.idle > 5 && this.snowmen.filter((s) => s.stage === 3).length < 2) {
      const a = clamp((this.idle - 5) / 1.5, 0, 1) * (0.75 + 0.25 * Math.sin(this.time * 2));
      ctx.save();
      ctx.globalAlpha = a;
      const msg = Math.floor(this.time / 7) % 2 ? 'SWIPE TO SHAKE THE SNOW GLOBE' : 'HOLD A HAND ON THE SNOW TO BUILD A SNOWMAN';
      textBothSides(ctx, msg, W / 2, H / 2, 372, { font: '700 34px system-ui, sans-serif', color: '#f2f7ff', glow: 'rgba(10,25,70,0.95)' });
      ctx.restore();
    }
  }

  // Hover: a ghost snowball where a touch would start a snowman, and the knit mitten itself.
  _renderHands(ctx) {
    const t = this.time;
    for (const h of this.hands.list.concat(this.hands.fading)) {
      const a = h.hover;
      if (a < 0.03 || h.ax === undefined) continue;
      if (h.canBuild) {
        ctx.save();
        ctx.globalAlpha = a * 0.55;
        const R = 58 * (1 + 0.05 * Math.sin(t * 3));
        ctx.drawImage(shadowSprite(), h.ax - R + 12, h.ay - R + 14, R * 2, R * 2);
        ctx.drawImage(sphereSprite(SNOW), h.ax - R, h.ay - R, R * 2, R * 2);
        ctx.globalAlpha = a * 0.8;
        ctx.strokeStyle = 'rgba(235,245,255,0.95)';
        ctx.lineWidth = 3;
        ctx.setLineDash([8, 10]);
        ctx.lineDashOffset = t * 24;
        ctx.beginPath(); ctx.arc(h.ax, h.ay, R + 10, 0, 6.283); ctx.stroke();
        ctx.restore();
      }
      ctx.save();
      ctx.translate(h.x, h.y);
      ctx.rotate((h.edgeRot ?? h.rot) + Math.sin(t * 1.8 + h.id) * 0.08);
      ctx.globalAlpha = a;
      const M = this.mitten;
      ctx.drawImage(M, -M.width / 2, -M.height / 2 + 10);
      ctx.restore();
    }
  }

  _drawFlakes(ctx, z0, z1) {
    const { W, H } = this, spr = this.flakeSpr;
    ctx.save();
    for (const f of this.flakes) {
      if (f.z < z0 || f.z >= z1) continue;
      const [x, y, k] = proj(W, H, f.x, f.y, f.z);
      const s = (7 + f.z * 0.018) * f.s * k;
      ctx.globalAlpha = clamp(0.5 + f.z / 900, 0.5, 0.95);
      ctx.drawImage(spr, x - s / 2, y - s / 2, s, s);
    }
    ctx.restore();
  }
}

// ------------------------------------------------------------------ snowman

const BALLS = [58, 44, 33]; // base, body, head radius (px)

class Snowman {
  constructor(x, y, H) {
    this.x = x;
    this.y = y;
    this.stage = 0;
    this.grow = [0, 0, 0];
    this.pop = 0;
    this.hop = 0;
    this.melt = 0;
    this.melting = false;
    // face whichever long side is nearer, with a little variety
    this.face = (y > H / 2 ? Math.PI / 2 : -Math.PI / 2) + rand(-0.5, 0.5);
    this.scarf = [[220, 40, 50], [40, 120, 220], [40, 170, 80], [240, 180, 40]][Math.floor(Math.random() * 4)];
    this.wob = rand(0, 6);
  }

  update(dt, beat, relief) {
    for (let i = 0; i < 3; i++) {
      const target = this.stage > i ? 1 : 0;
      this.grow[i] += (target - this.grow[i]) * Math.min(1, dt * 7);
    }
    this.pop = Math.max(0, this.pop - dt * 3);
    this.hop = Math.max(0, this.hop - dt * 4);
    this.wob += dt;
    if (this.melting) {
      this.melt += dt * 0.4;
      if (Math.random() < dt * 4) relief.add(this.x, this.y, 70, 3, SNOW, 0.3);
    }
  }

  renderShadow(ctx) {
    const s = 1 - this.melt, r = BALLS[0] * Math.max(0.3, this.grow[0]) * s;
    ctx.drawImage(shadowSprite(), this.x - r * 0.7, this.y - r * 0.6, r * 3.2, r * 2.6);
  }

  render(ctx, W, H, beat, t) {
    const s = 1 - this.melt;
    if (s <= 0) return;
    const hopZ = Math.sin(this.hop * Math.PI) * 26;
    let z = hopZ;
    const balls = [];
    for (let i = 0; i < 3; i++) {
      const g = this.grow[i];
      if (g < 0.02) break;
      const pop = i === this.stage - 1 ? 1 + Math.sin(this.pop * Math.PI) * 0.15 : 1;
      const r = BALLS[i] * g * s * pop;
      z += r * (i ? 0.62 : 0.7);
      balls.push({ r, z });
      z += r * 0.62;
    }
    const spr = sphereSprite([238, 244, 255], 128, 0.35);
    const lean = Math.sin(this.wob * 1.3) * 3;
    for (let i = 0; i < balls.length; i++) {
      const b = balls[i];
      const [x, y, k] = proj(W, H, this.x + lean * i, this.y, b.z);
      const R = b.r * k;
      ctx.drawImage(spr, x - R, y - R, R * 2, R * 2);
      if (i === 1) this._arms(ctx, W, H, b, this.x + lean, this.y);
      if (i === 1 && this.grow[2] > 0.5) {
        // scarf ring where body meets head
        const [sx, sy, sk] = proj(W, H, this.x + lean * 1.5, this.y, b.z + b.r * 0.85);
        ctx.strokeStyle = `rgb(${this.scarf.join(',')})`;
        ctx.lineWidth = 9 * sk;
        ctx.beginPath();
        ctx.arc(sx, sy, BALLS[2] * 0.82 * s * sk, 0, 6.283);
        ctx.stroke();
        const ex = sx + Math.cos(this.face + 0.9) * 26 * sk, ey = sy + Math.sin(this.face + 0.9) * 26 * sk;
        ctx.lineWidth = 8 * sk;
        ctx.beginPath();
        ctx.moveTo(sx + Math.cos(this.face + 0.6) * 18 * sk, sy + Math.sin(this.face + 0.6) * 18 * sk);
        ctx.lineTo(ex + Math.cos(this.face) * 12, ey + Math.sin(this.face) * 12);
        ctx.stroke();
      }
    }
    if (balls.length === 3 && this.grow[2] > 0.6) this._face(ctx, W, H, balls[2], this.x + lean * 2, this.y, beat, t);
  }

  _arms(ctx, W, H, b, x, y) {
    if (this.grow[1] < 0.7) return;
    ctx.strokeStyle = '#4a2f1c';
    ctx.lineCap = 'round';
    for (const side of [-1, 1]) {
      const a = this.face + side * Math.PI / 2;
      const [x0, y0] = proj(W, H, x + Math.cos(a) * b.r * 0.8, y + Math.sin(a) * b.r * 0.8, b.z);
      const [x1, y1] = proj(W, H, x + Math.cos(a) * b.r * 2, y + Math.sin(a) * b.r * 2, b.z + 18);
      const [x2, y2] = proj(W, H, x + Math.cos(a + side * 0.4) * b.r * 1.7, y + Math.sin(a + side * 0.4) * b.r * 1.7, b.z + 22);
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(x0, y0); ctx.lineTo(x1, y1);
      ctx.moveTo((x0 + x1 * 2) / 3, (y0 + y1 * 2) / 3); ctx.lineTo(x2, y2);
      ctx.stroke();
    }
  }

  _face(ctx, W, H, b, x, y, beat, t) {
    const f = this.face, top = b.z + b.r;
    const P = (dx, dy, dz) => proj(W, H, x + dx, y + dy, dz);
    // carrot nose sticking out toward the face direction
    const [nx, ny] = P(Math.cos(f) * b.r * 0.6, Math.sin(f) * b.r * 0.6, b.z + b.r * 0.4);
    const [tx, ty] = P(Math.cos(f) * b.r * 1.6, Math.sin(f) * b.r * 1.6, b.z + b.r * 0.35);
    const px = -Math.sin(f) * 6, py = Math.cos(f) * 6;
    ctx.fillStyle = '#ff8a1e';
    ctx.strokeStyle = '#a24a00';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(nx + px, ny + py); ctx.lineTo(tx, ty); ctx.lineTo(nx - px, ny - py);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // coal eyes
    ctx.fillStyle = '#15151a';
    for (const side of [-1, 1]) {
      const a = f + side * 0.55;
      const [ex, ey] = P(Math.cos(a) * b.r * 0.55, Math.sin(a) * b.r * 0.55, b.z + b.r * 0.75);
      ctx.beginPath();
      ctx.arc(ex, ey, 4.5, 0, 6.283);
      ctx.fill();
    }
    // top hat seen from above: brim + crown, nods to the beat
    const nod = beat.onBeat || beat.phase < 0.15 ? 3 : 0;
    const [hx, hy, hk] = P(-Math.cos(f) * (4 + nod), -Math.sin(f) * (4 + nod), top + 14);
    ctx.fillStyle = '#1b1b22';
    ctx.beginPath();
    ctx.arc(hx, hy, b.r * 0.95 * hk, 0, 6.283);
    ctx.fill();
    const [cx2, cy2, ck] = P(-Math.cos(f) * (4 + nod), -Math.sin(f) * (4 + nod), top + 40);
    ctx.fillStyle = '#2c2c36';
    ctx.beginPath();
    ctx.arc(cx2, cy2, b.r * 0.6 * ck, 0, 6.283);
    ctx.fill();
    ctx.strokeStyle = `rgb(${this.scarf.join(',')})`;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc((hx + cx2) / 2, (hy + cy2) / 2, b.r * 0.66 * ck, 0, 6.283);
    ctx.stroke();
  }
}

// ------------------------------------------------------------------ lit pine tree (cup)

const layerCache = new Map();
function pineLayer(r, shade) {
  const key = r + ':' + shade;
  if (layerCache.has(key)) return layerCache.get(key);
  const s = Math.ceil(r * 2 + 8), c = makeCanvas(s, s), g = c.getContext('2d');
  g.translate(s / 2, s / 2);
  const pts = 9;
  g.fillStyle = ['#17402a', '#1f5a36', '#2a7344', '#368a52'][shade];
  g.beginPath();
  for (let i = 0; i < pts * 2; i++) {
    const a = (i / (pts * 2)) * 6.283;
    const rr = (i % 2 ? 0.6 : 1) * r;
    g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  g.closePath();
  g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.35)';
  g.lineWidth = 2;
  g.stroke();
  g.fillStyle = 'rgba(245,250,255,0.9)';
  for (let i = 0; i < pts; i++) {
    const a = (i / pts) * 6.283;
    g.beginPath();
    g.arc(Math.cos(a) * r * 0.82, Math.sin(a) * r * 0.82, r * 0.09, 0, 6.283);
    g.fill();
  }
  layerCache.set(key, c);
  return c;
}

class Tree {
  constructor(x, y) {
    this.x = x;
    this.y = y;
    this.grow = 0;
    this.dying = false;
    this.rot = rand(0, 6.28);
  }

  renderShadow(ctx) {
    const r = 95 * this.grow;
    ctx.drawImage(shadowSprite(), this.x - r * 0.6, this.y - r * 0.5, r * 2.8, r * 2.4);
  }

  render(ctx, W, H, beat, t) {
    const g = Math.max(0, this.grow);
    if (g <= 0) return;
    const layers = [[92, 30, 0], [74, 70, 1], [55, 110, 2], [36, 148, 3]];
    for (let li = 0; li < layers.length; li++) {
      const [r0, z, sh] = layers[li];
      const r = r0 * g;
      const [x, y, k] = proj(W, H, this.x, this.y, z * g);
      const spr = pineLayer(Math.round(r0), sh);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(this.rot + li * 0.35);
      const s = (spr.width * r) / r0 * k;
      ctx.drawImage(spr, -s / 2, -s / 2, s, s);
      ctx.restore();
      // fairy lights on the layer tips, chasing with the music (or twinkling)
      const n = 7;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < n; i++) {
        const a = this.rot + li * 0.35 + (i / n) * 6.283 + 0.2;
        const lx = x + Math.cos(a) * r * 0.78 * k, ly = y + Math.sin(a) * r * 0.78 * k;
        const ci = (i + li * 2 + (beat.count || Math.floor(t * 2))) % LIGHTS.length;
        const on = this._twinkle(i, li, beat, t);
        const s2 = 22 * on * k;
        ctx.globalAlpha = 0.9;
        ctx.drawImage(glowSprite(LIGHTS[ci], 32), lx - s2 / 2, ly - s2 / 2, s2, s2);
      }
      ctx.restore();
    }
    // golden star on top
    const [sx, sy, sk] = proj(W, H, this.x, this.y, 175 * g);
    const pulse = 1 + (beat.onBeat ? 0.5 : 0) + Math.sin(t * 3) * 0.08;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(glowSprite('255,210,90', 64), sx - 40 * pulse * sk, sy - 40 * pulse * sk, 80 * pulse * sk, 80 * pulse * sk);
    ctx.restore();
    ctx.fillStyle = '#ffd54a';
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i / 10) * 6.283, rr = (i % 2 ? 7 : 17) * sk * g;
      ctx.lineTo(sx + Math.cos(a) * rr, sy + Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fill();
  }

  _twinkle(i, li, beat, t) {
    if (beat !== null && beat.count) return 0.6 + 0.6 * ((i + beat.count) % 3 === 0 ? 1 - beat.phase : 0.2);
    return 0.65 + 0.35 * Math.sin(t * 3 + i * 1.7 + li);
  }
}

// A red knit mitten seen from above (fingers toward -y, cuff toward the person), with a white
// snowflake band and a fuzzy cuff.
function makeMitten() {
  const w = 130, h = 150, c = makeCanvas(w, h), g = c.getContext('2d');
  g.translate(w / 2, h / 2);
  g.fillStyle = 'rgba(0,10,40,0.35)';
  g.beginPath(); g.ellipse(8, 4, 40, 56, 0, 0, 6.283); g.fill();
  const knit = g.createRadialGradient(-10, -20, 6, 0, -6, 56);
  knit.addColorStop(0, '#ff6a5e'); knit.addColorStop(0.6, '#c8202a'); knit.addColorStop(1, '#7a0d14');
  g.fillStyle = knit;
  g.beginPath(); g.ellipse(0, -10, 36, 50, 0, 0, 6.283); g.fill();
  g.beginPath(); g.ellipse(-36, 4, 13, 24, -0.6, 0, 6.283); g.fill();
  g.fillStyle = '#f4f7ff';
  for (let i = -2; i <= 2; i++) { g.beginPath(); g.arc(i * 12, -8, 3.6, 0, 6.283); g.fill(); }
  g.strokeStyle = 'rgba(255,255,255,0.18)';
  g.lineWidth = 2;
  for (let y = -50; y < 30; y += 9) { g.beginPath(); g.moveTo(-28, y); g.lineTo(28, y); g.stroke(); }
  g.fillStyle = '#eef3ff';
  g.beginPath(); g.roundRect(-34, 32, 68, 24, 10); g.fill();
  g.fillStyle = 'rgba(160,175,210,0.6)';
  for (let i = 0; i < 9; i++) { g.beginPath(); g.arc(-28 + i * 7, 44 + (i % 2) * 4, 3, 0, 6.283); g.fill(); }
  return c;
}
