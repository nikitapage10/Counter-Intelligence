// RED ROCKS
// Hybrid scene: an aerial photo of Red Rocks Amphitheatre at night is the backdrop (stage at the
// top centre, seating fanning down toward the bottom edge, the red monoliths left and right).
// On top, live: a crowd of phone lights and glow sticks across the rows bobbing to the beat
// (mic or demo beat), moving-head beams and lasers sweeping from the stage, colour washes on the
// rocks, and pyro. Touch the crowd: a wave of lights rolls through the rows. Touch the stage:
// pyro + a laser fan. Touch the rocks: they flare up. Hover: you hold up a lighter and a follow-spot
// finds you; over the crowd the nearby phones turn warm and sway with you (lighters-up), over the
// stage the pyro cannons near you arm and smoulder, over the rocks the wash gathers toward you.
// Bounce / drops: everything at once.

import { Sparkles, clamp, rand, lerp, glowSprite } from '../fx.js';
import { beat, PALETTES, drawBeam, drawBeamTo, drawBeatBadge } from './audio-common.js';
import { Hands } from './hands.js';

const TAU = Math.PI * 2;
const WARM = '255,196,110';
const STICKS = ['80,255,120', '255,60,200', '60,200,255', '255,220,60', '200,90,255', '255,120,40'];

// Photo geometry in normalized coordinates (bg-redrocks.jpg).
const STAGE = { x: 0.52, y: 0.37 }; // front edge of the stage
const SEATS = { top: 0.45, bottom: 0.97, topL: 0.42, topR: 0.64, botL: 0.3, botR: 0.79 };
const ROCKS = [{ x: 0.14, y: 0.5, r: 0.2 }, { x: 0.88, y: 0.38, r: 0.2 }];

export default class RedRocksScene {
  static id = 'redrocks';
  static cupArt = true;
  static title = 'Red Rocks';
  static kind = 'ambient';
  static backdrop = { image: 'bg-redrocks.jpg', fx: 'still', dim: 0.85, snow: 0.12, veil: 0.3, atmos: [0.06, 0.03, 0.07], vignette: 0.45 };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.sx = STAGE.x * this.W;
    this.sy = STAGE.y * this.H;
    this.fx = new Sparkles();
    this._buildCrowd();
    this.heads = Array.from({ length: 6 }, (_, i) => ({ x: this.sx + (i - 2.5) * 58, y: this.sy - 8 }));
    this.lighter = makeLighter();
    this.reset();
  }

  reset() {
    this.time = 0;
    this.beats = 0;
    this.pal = 0;
    this.waves = [];
    this.pyro = [];
    this.fans = [];
    this.spots = [];
    this.cool = [];
    this.rockWash = 0;
    this.laserMode = false;
    this.hands = new Hands();
  }

  // Seating trapezoid edges at canvas y.
  _seatSpan(y) {
    const k = (y / this.H - SEATS.top) / (SEATS.bottom - SEATS.top);
    return [lerp(SEATS.topL, SEATS.botL, k) * this.W, lerp(SEATS.topR, SEATS.botR, k) * this.W, k];
  }

  inSeats(x, y) {
    const [l, r, k] = this._seatSpan(y);
    return k >= -0.02 && k <= 1.02 && x > l && x < r;
  }

  inStage(x, y) { return Math.abs(x - this.sx) < 260 && y < this.sy + 60 && y > this.sy - 260; }

  _buildCrowd() {
    const { W, H } = this;
    this.lights = [];
    let row = 0;
    for (let y0 = SEATS.top * H; y0 < SEATS.bottom * H; y0 += 15, row++) {
      const [l, r] = this._seatSpan(y0);
      for (let x = l + 6; x < r - 6; x += 15) {
        if (Math.random() < 0.45) continue; // empty seats / no light
        const dx = (x - this.sx) / W;
        const y = y0 - dx * dx * 120 + rand(-2, 2); // rows curve gently around the stage
        const phone = Math.random() < 0.5;
        this.lights.push({ x: x + rand(-3, 3), y, row, ph: rand(0, TAU), phone,
          c: phone ? '255,246,225' : STICKS[(Math.random() * STICKS.length) | 0], s: phone ? rand(15, 20) : rand(17, 24) });
      }
    }
  }

  get colors() { return PALETTES[this.pal]; }

  update(dt, field) {
    const { W, H } = this;
    this.time += dt;
    this.hands.update(dt, field, W, H);
    beat.update(dt);
    if (beat.onBeat) {
      this.beats++;
      if (this.beats % 16 === 0) this.pal = (this.pal + 1 + ((Math.random() * 4) | 0)) % PALETTES.length;
      if (this.beats % 8 === 0) this.laserMode = !this.laserMode;
    }
    if (beat.drop) this._drop();
    this.rockWash = Math.max(0, this.rockWash - dt * 0.8);

    // touches (debounced per place)
    this.cool = this.cool.filter((c) => (c.t -= dt) > 0);
    for (const t of field.touches) {
      const x = t.x * W, y = t.y * H;
      const near = this.cool.find((c) => (c.x - x) ** 2 + (c.y - y) ** 2 < 200 ** 2);
      if (near) { near.x = x; near.y = y; near.t = Math.max(near.t, 0.25); continue; }
      this.cool.push({ x, y, t: 0.6 });
      if (this.inStage(x, y)) this._pyroShow(x);
      else if (this.inSeats(x, y)) this._wave(x, y);
      else {
        this.rockWash = 1;
        this.fx.burst(x, y, { count: 30, color: this.colors[0], speed: 380 });
        this.app.backdrop?.splash(t.x, t.y, 0.8, 2);
      }
    }

    for (const w of this.waves) w.t += dt;
    this.waves = this.waves.filter((w) => w.t < 3.2);
    for (const p of this.pyro) p.t += dt;
    this.pyro = this.pyro.filter((p) => p.t < p.life);
    for (const f of this.fans) f.t += dt;
    this.fans = this.fans.filter((f) => f.t < 2.2);

    // follow-spots ease toward hovering hands
    for (const h of this.hands.list) {
      h.zone = this.inStage(h.x, h.y) ? 'stage' : this.inSeats(h.x, h.y) ? 'seats' : 'rocks';
      if (h.zone === 'rocks' && h.state === 'hover') this.rockWash = Math.max(this.rockWash, 0.35 * h.hover);
    }
    for (const h of this.hands.list) {
      let s = this.spots.find((sp) => (sp.x - h.x) ** 2 + (sp.y - h.y) ** 2 < 260 ** 2 && !sp.claimed);
      if (!s) { s = { x: h.x, y: h.y, a: 0 }; this.spots.push(s); }
      s.claimed = true;
      s.x += (h.x - s.x) * Math.min(1, dt * 8);
      s.y += (h.y - s.y) * Math.min(1, dt * 8);
      s.a = Math.min(1, s.a + dt * 4);
    }
    for (const s of this.spots) { if (!s.claimed) s.a -= dt * 2; s.claimed = false; }
    this.spots = this.spots.filter((s) => s.a > 0);
    this.fx.update(dt);
  }

  _wave(x, y) {
    this.waves.push({ x, y, t: 0, c: this.colors[(Math.random() * 3) | 0] });
    this.app.backdrop?.splash(x / this.W, y / this.H, 0.6, 1.5);
  }

  _pyroShow(x) {
    for (let i = 0; i < 6; i++) {
      const px = this.sx + (i - 2.5) * 62;
      if (Math.abs(px - x) < 220 || Math.random() < 0.4) this.pyro.push({ x: px, y: this.sy + 10, t: -Math.random() * 0.12, life: 1.2 });
    }
    this.fx.burst(x, this.sy + 10, { count: 50, color: '255,190,90', speed: 600, size: 18, life: 1.2 });
    this.fans.push({ t: 0, c: this.colors[0], dir: Math.random() < 0.5 ? 1 : -1 });
    this.rockWash = Math.max(this.rockWash, 0.7);
    this.app.backdrop?.splash(STAGE.x, STAGE.y, 1.2, 2.5);
  }

  _drop() {
    for (let i = 0; i < 6; i++) this.pyro.push({ x: this.sx + (i - 2.5) * 62, y: this.sy + 10, t: -Math.random() * 0.15, life: 1.4 });
    this.fans.push({ t: 0, c: this.colors[1], dir: 1 });
    this.waves.push({ x: this.sx, y: this.sy, t: 0, c: this.colors[2] });
    this.rockWash = 1;
    this.fx.ring(this.sx, this.sy, { color: '255,220,160', radius: 700, width: 18, life: 1.2 });
    this.app.backdrop?.splash(STAGE.x, STAGE.y + 0.1, 2, 4);
  }

  onEvent(name, e) {
    if (name === 'bounce') this._drop();
    else if (name === 'cupAdded' && e.x != null) this._wave(e.x * this.W, e.y * this.H);
  }

  // Hover: a lighter held up at the fingertips (flame toward the table centre); over the stage the
  // nearest pyro cannons arm with a smouldering glow.
  _renderHands(ctx) {
    const t = this.time;
    const all = this.hands.list.concat(this.hands.fading);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const h of all) {
      if (h.hover < 0.03 || h.zone !== 'stage') continue;
      for (let i = 0; i < 6; i++) {
        const px = this.sx + (i - 2.5) * 62, near = Math.exp(-(((px - h.x) / 170) ** 2));
        if (near < 0.1) continue;
        const k = clamp(h.hoverTime / 1.2, 0, 1);
        const s = 50 + 70 * k * near + 12 * Math.sin(t * 17 + i * 2);
        ctx.globalAlpha = h.hover * near * (0.35 + 0.5 * k);
        ctx.drawImage(glowSprite('255,120,40', 64), px - s / 2, this.sy + 10 - s / 2, s, s);
        if (Math.random() < 0.15 * near * h.hover) this.fx.burst(px, this.sy + 10, { count: 1, color: '255,180,90', speed: 90, size: 10, life: 0.5 });
      }
    }
    ctx.restore();
    for (const h of all) {
      const a = h.hover;
      if (a < 0.03) continue;
      const lean = clamp(-h.vx / 900, -0.6, 0.6);
      ctx.save();
      ctx.translate(h.x, h.y);
      ctx.rotate(h.edgeRot ?? h.rot);
      ctx.globalAlpha = a;
      const L = this.lighter;
      ctx.drawImage(L, -L.width / 2, -40 - L.height / 2);
      // flame just past the fingertips, flickering, bending away from the motion
      ctx.globalCompositeOperation = 'lighter';
      const fx = Math.sin(lean) * 26 + Math.sin(t * 23 + h.id) * 2, fy = -110;
      const fl = 1 + 0.12 * Math.sin(t * 31 + h.id) + 0.08 * Math.sin(t * 13);
      ctx.globalAlpha = a * 0.5;
      ctx.drawImage(glowSprite('255,150,50', 64), fx - 90 * fl, fy - 90 * fl, 180 * fl, 180 * fl);
      ctx.globalAlpha = a * 0.9;
      ctx.drawImage(glowSprite('255,190,90', 64), fx - 30 * fl, fy - 34 * fl, 60 * fl, 68 * fl);
      ctx.globalAlpha = a;
      ctx.globalCompositeOperation = 'source-over';
      const F = FLAME || (FLAME = makeFlame());
      ctx.save();
      ctx.translate(fx * 0.4, -70);
      ctx.rotate(lean * 0.8 + Math.sin(t * 19 + h.id) * 0.06);
      ctx.scale(fl, fl * (1 + 0.1 * Math.sin(t * 27)));
      ctx.drawImage(F, -F.width / 2, -F.height + 6);
      ctx.restore();
      ctx.restore();
    }
  }

  render(ctx) {
    const { W, H, sx, sy } = this;
    const t = this.time, bass = beat.bass, lvl = beat.level, ph = beat.phase;
    const cols = this.colors;
    const bounce = Math.exp(-ph * 5); // the crowd jumps on each beat

    // soft dark bed under the seating so the crowd lights read over the photo
    ctx.save();
    const [l0, r0] = this._seatSpan(SEATS.top * H), [l1, r1] = this._seatSpan(SEATS.bottom * H);
    ctx.fillStyle = 'rgba(5,2,10,0.22)';
    ctx.beginPath();
    ctx.moveTo(l0 - 10, SEATS.top * H - 20); ctx.lineTo(r0 + 10, SEATS.top * H - 20);
    ctx.lineTo(r1 + 20, H); ctx.lineTo(l1 - 20, H);
    ctx.closePath();
    ctx.fill();

    ctx.globalCompositeOperation = 'lighter';
    // rock washes: palette light painting the monoliths
    const wash = 0.18 + 0.2 * bass + 0.35 * this.rockWash;
    ROCKS.forEach((rk, i) => {
      for (let k = 0; k < 3; k++) {
        const r = rk.r * W * (1.2 + 0.2 * Math.sin(t * 0.8 + k * 2));
        const x = rk.x * W + Math.sin(t * 0.5 + k * 2.1 + i) * 80, y = rk.y * H + (k - 1) * 160;
        ctx.globalAlpha = wash;
        ctx.drawImage(glowSprite(cols[(k + i) % 3], 128), x - r / 2, y - r / 2, r, r);
      }
    });

    // stage glow
    const sg = 520 + bass * 220;
    ctx.globalAlpha = 0.3 + 0.4 * bass;
    ctx.drawImage(glowSprite(cols[0], 128), sx - sg / 2, sy - 60 - sg / 2, sg, sg);
    ctx.globalAlpha = 1;

    // moving heads sweeping down over the crowd
    const beams = 0.4 + 0.35 * lvl + 0.3 * bass;
    this.heads.forEach((hd, i) => {
      const u = i / 5 - 0.5;
      const a = Math.PI / 2 - u * 1.1 + Math.sin((beat.count + ph) * Math.PI / 4 + i * 0.9) * 0.3;
      const c = cols[i % 3];
      drawBeam(ctx, hd.x, hd.y, a, 900, 70 + bass * 40, c, beams * 0.4);
      drawBeam(ctx, hd.x, hd.y, a, 900, 14, c, beams * 0.9);
      ctx.globalAlpha = 0.85;
      ctx.drawImage(glowSprite(c, 32), hd.x - 28, hd.y - 28, 56, 56);
      ctx.globalAlpha = 1;
    });

    // laser show on alternate 8-beat sections, plus fans from stage touches
    if (this.laserMode) {
      for (let i = 0; i < 9; i++) {
        const a = Math.PI / 2 + (i / 8 - 0.5) * 1.2 * (0.6 + 0.4 * Math.sin(t * 1.7)) + Math.sin(t * 0.9) * 0.2;
        drawBeam(ctx, sx, sy, a, 1000, 8, cols[1], 0.75 * (0.6 + 0.4 * bounce));
      }
    }
    for (const f of this.fans) {
      const k = f.t / 2.2;
      for (let i = 0; i < 15; i++) {
        const a = Math.PI / 2 + (i / 14 - 0.5) * 2 * Math.min(1, f.t * 3) + Math.sin(f.t * 3) * 0.25 * f.dir;
        drawBeam(ctx, sx, sy, a, 1100, 26, f.c, (1 - k) * 0.5);
        drawBeam(ctx, sx, sy, a, 1100, 7, f.c, 1 - k);
      }
    }

    // crowd lights (with a dark halo each, so they pop on the photo)
    const sway = Math.sin((beat.count + ph) * Math.PI / 2);
    const lit = [];
    const raised = this.hands.list.concat(this.hands.fading).filter((h) => h.hover > 0.05 && h.zone === 'seats');
    for (const p of this.lights) {
      let boost = 0, wc = null;
      for (const h of raised) {
        const e = h.hover * Math.exp(-((p.x - h.x) ** 2 + (p.y - h.y) ** 2) / (230 * 230)) * 0.75;
        if (e > boost) { boost = e; wc = WARM; }
      }
      for (const w of this.waves) {
        const d = Math.hypot(p.x - w.x, p.y - w.y);
        const e = Math.exp(-(((d - w.t * 600) / 70) ** 2)) * (1 - w.t / 3.2);
        if (e > boost) { boost = e; wc = w.c; }
      }
      const jump = bounce * (0.5 + 0.5 * Math.sin(p.ph + p.row * 0.4));
      lit.push([p, boost, wc, jump]);
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    for (const [p] of lit) ctx.fillRect(p.x - 5, p.y - 5, 10, 10);
    ctx.globalCompositeOperation = 'lighter';
    for (const [p, boost, wc, jump] of lit) {
      // lighters up: the lights near a raised lighter sway slowly together
      const x = p.x + (wc === WARM ? Math.sin(t * 2.2) * 10 * boost : sway * (p.phone ? 5 : 8) * Math.sin(p.ph));
      const y = p.y + jump * 3 * Math.cos(p.ph);
      const s = p.s * (0.9 + 0.5 * jump * (0.4 + bass) + boost * 1.3);
      ctx.globalAlpha = clamp(0.45 + 0.3 * lvl + 0.25 * jump + boost, 0, 1);
      ctx.drawImage(glowSprite(boost > 0.3 ? wc : p.c, 32), x - s / 2, y - s / 2, s, s);
    }
    ctx.globalAlpha = 1;

    // follow-spots from the stage truss
    for (const s of this.spots) {
      drawBeamTo(ctx, sx + (s.x < sx ? -150 : 150), sy - 20, s.x, s.y, 90, '255,245,220', 0.22 * s.a);
      const r = 300;
      ctx.globalAlpha = 0.5 * s.a;
      ctx.drawImage(glowSprite('255,248,230', 128), s.x - r / 2, s.y - r / 2, r, r);
    }
    ctx.globalAlpha = 1;

    // pyro fireballs (seen from above: blooming balls of flame)
    for (const p of this.pyro) {
      if (p.t < 0) continue;
      const k = p.t / p.life;
      const r = 70 + 240 * Math.sqrt(k);
      ctx.globalAlpha = (1 - k) * 0.9;
      ctx.drawImage(glowSprite('255,120,30', 128), p.x - r / 2, p.y - r / 2, r, r);
      const r2 = r * 0.5 * (1 - k * 0.5);
      ctx.globalAlpha = (1 - k) * (1 - k);
      ctx.drawImage(glowSprite('255,230,150', 64), p.x - r2 / 2, p.y - r2 / 2, r2, r2);
      if (!p.sparked) {
        p.sparked = true;
        this.fx.burst(p.x, p.y, { count: 18, color: '255,200,100', speed: 500, size: 14, life: 1 });
      }
    }
    ctx.restore();

    this._renderHands(ctx);
    this.fx.render(ctx);
    drawBeatBadge(ctx, W, H, t);
  }
}

// A classic flip-top lighter seen from above, lid open toward the flame end (-y), body toward the hand.
function makeLighter() {
  const w = 70, h = 120, c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.translate(w / 2, h / 2);
  g.fillStyle = 'rgba(0,0,0,0.45)';
  g.beginPath(); g.roundRect(-18, -30, 42, 86, 8); g.fill();
  const body = g.createLinearGradient(-20, 0, 20, 0);
  body.addColorStop(0, '#6b0d14'); body.addColorStop(0.35, '#d8323e'); body.addColorStop(0.6, '#ff7b84'); body.addColorStop(1, '#5a0a10');
  g.fillStyle = body;
  g.beginPath(); g.roundRect(-20, -14, 40, 66, 7); g.fill();
  const steel = g.createLinearGradient(-20, 0, 20, 0);
  steel.addColorStop(0, '#5b5f66'); steel.addColorStop(0.45, '#f1f3f6'); steel.addColorStop(1, '#4a4d53');
  g.fillStyle = steel;
  g.beginPath(); g.roundRect(-20, -38, 40, 26, 5); g.fill();
  g.fillStyle = '#2b2d31';
  g.beginPath(); g.ellipse(0, -30, 9, 6, 0, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.35)';
  g.lineWidth = 2;
  g.beginPath(); g.moveTo(-12, -8); g.lineTo(-12, 46); g.stroke();
  return c;
}

// A teardrop lighter flame (blue root, white-gold core, orange tip); its root sits at (0, 0).
let FLAME = null;
function makeFlame() {
  const w = 44, h = 76, c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  const path = () => { g.beginPath(); g.moveTo(w / 2, 2); g.bezierCurveTo(w / 2 + 8, h * 0.35, w - 4, h * 0.62, w / 2, h - 4); g.bezierCurveTo(4, h * 0.62, w / 2 - 8, h * 0.35, w / 2, 2); g.closePath(); };
  const grd = g.createLinearGradient(0, 0, 0, h);
  grd.addColorStop(0, 'rgba(255,110,20,0)'); grd.addColorStop(0.25, 'rgba(255,140,30,0.95)'); grd.addColorStop(0.6, 'rgba(255,220,120,1)'); grd.addColorStop(0.88, 'rgba(255,250,230,1)'); grd.addColorStop(1, 'rgba(90,140,255,0.9)');
  g.fillStyle = grd; path(); g.fill();
  g.globalCompositeOperation = 'lighter';
  const core = g.createRadialGradient(w / 2, h * 0.72, 1, w / 2, h * 0.72, 14);
  core.addColorStop(0, 'rgba(255,255,255,0.9)'); core.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = core; g.fillRect(0, 0, w, h);
  return c;
}
