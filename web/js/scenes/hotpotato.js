// HOT POTATO
// A sizzling Christmas bomb sits on the island with a hidden fuse (8-25 s) whose ticking speeds
// up. Tap near it to fling it away from your hand: it slides, bounces off the edges and off cups.
// When it blows (boom, flash, screen shake), the nearest side of the table drinks and the closest
// player zone is lit up. Between rounds a rule card is drawn: pass only left / right, two bombs,
// cups are walls, hair trigger, double drinks, elbows only. Music mode: ticks lock to the beat,
// the bomb hops on beats, a drop gives it a kick, and the boom lands on a beat.
// Two states: a hand HOVERING near the bomb shows where a tap would send it (a dashed fling
// arrow); a TOUCH flings it.

import { Sparkles, glowSprite, clamp, rand, lerp, loadImage } from '../fx.js';
import { sfx } from '../sfx.js';
import { Confetti, shade } from './games-common.js';
import { ROT, face, label, panel, Btn, drawBtn, Shake, beatBump, aimLine } from './arcade-common.js';
import { Hands } from './hands.js';

const D = 150; // bomb sprite size on the table (px)
const BR = 54; // bomb ball radius (px)
const FLING_R = 200; // a fresh touch this close to the bomb flings it
const MAX_V = 2300;

const CARDS = [
  { id: 'classic', title: 'CLASSIC', text: 'Tap it away before it blows. Nearest side drinks.' },
  { id: 'left', title: 'PASS LEFT', text: 'Every tap sends it to YOUR LEFT.' },
  { id: 'right', title: 'PASS RIGHT', text: 'Every tap sends it to YOUR RIGHT.' },
  { id: 'two', title: 'TWO BOMBS', text: 'Two fuses. Two booms. Twice the fun.' },
  { id: 'walls', title: 'CUPS ARE WALLS', text: 'Cups link up into walls. Build a fort!' },
  { id: 'short', title: 'HAIR TRIGGER', text: 'Short fuse. Very short. Move fast.' },
  { id: 'double', title: 'DOUBLE DRINKS', text: 'Whoever it blows up next to drinks TWICE.' },
  { id: 'elbows', title: 'ELBOWS ONLY', text: 'Tap it with an elbow. Use a hand = drink.' },
];

// Player zones around the rim: three along each long side, one at each end.
const ZONES = [
  { edge: 'bottom', a: 0, b: 1 / 3, name: 'BOTTOM LEFT' }, { edge: 'bottom', a: 1 / 3, b: 2 / 3, name: 'BOTTOM MIDDLE' }, { edge: 'bottom', a: 2 / 3, b: 1, name: 'BOTTOM RIGHT' },
  { edge: 'top', a: 0, b: 1 / 3, name: 'TOP RIGHT' }, { edge: 'top', a: 1 / 3, b: 2 / 3, name: 'TOP MIDDLE' }, { edge: 'top', a: 2 / 3, b: 1, name: 'TOP LEFT' },
  { edge: 'left', a: 0, b: 1, name: 'LEFT END' }, { edge: 'right', a: 0, b: 1, name: 'RIGHT END' },
];

export default class HotPotatoScene {
  static id = 'hotpotato';
  static touchFx = 'touch'; // touch FX layer: trails + ripples, no cup glow (cups / table are game pieces)
  static cupArt = true;
  static title = 'Hot Potato';
  static kind = 'game';
  static backdrop = { image: 'bg-hotpotato.jpg', fx: 'lantern', dim: 0.85, night: 0.25, snow: 0.1, glow: [1, 0.55, 0.25], veil: 0.25, atmos: [0.2, 0.09, 0.04], edgeFrost: 0.25 };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.ownSounds = false;
    this.img = loadImage('bomb.png');
    this.hands = new Hands();
    this.fx = new Sparkles();
    this.confetti = new Confetti();
    this.shake = new Shake();
    this.smoke = [];
    this.time = 0;
    this.prevTouches = [];
    const { W, H } = this;
    this.lightBtn = [new Btn(W / 2 - 600, H / 2 + 150, 92, { cooldown: 1 }), new Btn(W / 2 + 600, H / 2 - 150, 92, { cooldown: 1 })];
    this.cardBtn = [new Btn(W / 2 + 600, H / 2 + 150, 70, { cooldown: 0.6 }), new Btn(W / 2 - 600, H / 2 - 150, 70, { cooldown: 0.6 })];
    this.burns = ZONES.map(() => 0);
    this.reset();
  }

  reset() {
    this.state = 'card'; // card | live | boom
    this.stateT = 0;
    this.round = 0;
    this.bombs = [];
    this.scorch = [];
    this.burns = ZONES.map(() => 0);
    this.card = CARDS[0];
    this.lastBoom = null;
    this.flash = 0;
    this.app.backdrop.tweak({ tint: [1, 1, 1] });
  }

  destroy() { this.app.backdrop.tweak({ tint: [1, 1, 1] }); }

  // ------------------------------------------------------------------ rounds
  drawCard() {
    const pool = CARDS.filter((c) => c !== this.card);
    this.card = pool[Math.floor(Math.random() * pool.length)];
    sfx.play('card');
    this.cardFlip = 0;
  }

  light() {
    this.round++;
    this.go('live');
    this.scorch = [];
    this.boomQueue = [];
    const n = this.card.id === 'two' ? 2 : 1;
    this.bombs = [];
    for (let k = 0; k < n; k++) {
      const a = rand(0, Math.PI * 2);
      const short = this.card.id === 'short';
      this.bombs.push({
        x: this.W / 2 + (n > 1 ? (k ? 160 : -160) : 0), y: this.H / 2, vx: Math.cos(a) * 320, vy: Math.sin(a) * 320,
        ang: a, fuse: short ? rand(4, 10) : rand(8, 25), t: 0, nextTick: 0, alive: true, cool: 0, pulse: 0, overdue: 0,
      });
    }
    sfx.play('fire', { vol: 0.8 });
    sfx.play('whoosh');
    this.app.backdrop.splash(0.5, 0.5, 1.5, 3);
    this.fx.ring(this.W / 2, this.H / 2, { color: '255,170,60', radius: 500, life: 0.8, width: 16 });
  }

  go(state) { this.state = state; this.stateT = 0; }

  // ------------------------------------------------------------------ physics
  cupList() {
    return this.app.cups.cups.map((c) => ({ x: c.x * this.W, y: c.y * this.H }));
  }

  // Walls between neighbouring cups (CUPS ARE WALLS): each cup links to its nearest neighbour(s).
  walls(cups) {
    if (this.card.id !== 'walls' || cups.length < 2) return [];
    const out = [], seen = new Set();
    cups.forEach((c, i) => {
      const near = cups.map((d, j) => ({ j, d: Math.hypot(d.x - c.x, d.y - c.y) })).filter((o) => o.j !== i && o.d < 560).sort((p, q) => p.d - q.d).slice(0, 2);
      for (const { j } of near) {
        const key = Math.min(i, j) + ',' + Math.max(i, j);
        if (seen.has(key)) continue;
        seen.add(key);
        out.push([c, cups[j]]);
      }
    });
    return out;
  }

  // Direction a touch at (tx, ty) would send the bomb (unit vector; null = dead centre, random).
  flingDir(b, tx, ty) {
    let dx = b.x - tx, dy = b.y - ty;
    const d = Math.hypot(dx, dy);
    if (d < 20) return null;
    dx /= d; dy /= d;
    const rule = this.card.id;
    if (rule === 'left' || rule === 'right') {
      // the tapper stands at the nearest edge: send it to their left / right, a bit forward
      const { W, H } = this;
      const e = [ty, H - ty, tx * 0.7, (W - tx) * 0.7];
      const k = e.indexOf(Math.min(...e));
      const fwd = [[0, 1], [0, -1], [1, 0], [-1, 0]][k];
      const left = [[1, 0], [-1, 0], [0, -1], [0, 1]][k];
      const s = rule === 'left' ? 1 : -1;
      dx = left[0] * s + fwd[0] * 0.55;
      dy = left[1] * s + fwd[1] * 0.55;
      const n = Math.hypot(dx, dy);
      dx /= n; dy /= n;
    }
    return [dx, dy];
  }

  fling(b, tx, ty) {
    const d = Math.hypot(b.x - tx, b.y - ty);
    let dir = this.flingDir(b, tx, ty);
    if (!dir) { const a = rand(0, Math.PI * 2); dir = [Math.cos(a), Math.sin(a)]; }
    const [dx, dy] = dir;
    const v = 1450 + 600 * clamp(1 - d / FLING_R, 0, 1);
    b.vx = dx * v;
    b.vy = dy * v;
    b.cool = 0.22;
    b.spin = rand(-10, 10);
    sfx.play('whoosh', { x: b.x / this.W, pitch: 1.3, vol: 0.6 });
    sfx.play('pop', { x: b.x / this.W, pitch: 0.7 });
    this.fx.burst(b.x, b.y, { count: 18, color: '255,190,90', speed: 420, life: 0.5, size: 18 });
    this.fx.ring(tx, ty, { color: '255,220,160', radius: 120, life: 0.4, width: 8 });
    this.app.backdrop.splash(b.x / this.W, b.y / this.H, 0.7, 1);
  }

  bounceFx(b, x, y, k) {
    if (k < 0.15) return;
    sfx.play('clink', { x: x / this.W, vol: clamp(k, 0.2, 0.9), pitch: rand(0.8, 1.2) });
    this.fx.burst(x, y, { count: 8 + (k * 14) | 0, color: '255,200,120', speed: 300, life: 0.4, size: 14 });
    if (k > 0.5) this.shake.kick(4 * k);
  }

  physics(dt, b, cups, walls) {
    const { W, H } = this;
    const sub = Math.ceil((Math.hypot(b.vx, b.vy) * dt) / 30) || 1;
    const h = dt / sub;
    for (let s = 0; s < sub; s++) {
      b.x += b.vx * h;
      b.y += b.vy * h;
      // table edges
      const m = BR + 8;
      if (b.x < m) { b.x = m; this.bounceFx(b, b.x - BR, b.y, Math.abs(b.vx) / 1500); b.vx = Math.abs(b.vx) * 0.82; }
      if (b.x > W - m) { b.x = W - m; this.bounceFx(b, b.x + BR, b.y, Math.abs(b.vx) / 1500); b.vx = -Math.abs(b.vx) * 0.82; }
      if (b.y < m) { b.y = m; this.bounceFx(b, b.x, b.y - BR, Math.abs(b.vy) / 1500); b.vy = Math.abs(b.vy) * 0.82; }
      if (b.y > H - m) { b.y = H - m; this.bounceFx(b, b.x, b.y + BR, Math.abs(b.vy) / 1500); b.vy = -Math.abs(b.vy) * 0.82; }
      // cups are round bumpers
      const cr = (46 / this.app.config.tableLengthMm) * W;
      for (const c of cups) this.collideCircle(b, c.x, c.y, cr + BR, this.card.id === 'walls' ? 1.05 : 0.9);
      for (const [p, q] of walls) {
        const vx = q.x - p.x, vy = q.y - p.y, L2 = vx * vx + vy * vy;
        const u = clamp(((b.x - p.x) * vx + (b.y - p.y) * vy) / L2, 0, 1);
        this.collideCircle(b, p.x + vx * u, p.y + vy * u, BR + 8, 1.0);
      }
    }
  }

  collideCircle(b, cx, cy, rr, rest) {
    const dx = b.x - cx, dy = b.y - cy, d = Math.hypot(dx, dy);
    if (d >= rr || d < 0.01) return;
    const nx = dx / d, ny = dy / d;
    b.x = cx + nx * rr;
    b.y = cy + ny * rr;
    const vn = b.vx * nx + b.vy * ny;
    if (vn < 0) {
      b.vx -= (1 + rest) * vn * nx;
      b.vy -= (1 + rest) * vn * ny;
      b.spin = (b.spin || 0) + rand(-6, 6);
      this.bounceFx(b, cx + nx * (rr - BR), cy + ny * (rr - BR), -vn / 1300);
    }
  }

  // ------------------------------------------------------------------ update
  update(dt, field) {
    const { W, H } = this, m = this.app.music;
    this.hands.update(dt, field, W, H);
    this.time += dt;
    this.stateT += dt;
    this.fx.update(dt);
    this.confetti.update(dt);
    this.shake.update(dt);
    this.flash = Math.max(0, this.flash - dt * 2.5);
    this.cardFlip = Math.min(1, (this.cardFlip ?? 1) + dt * 3);
    for (let i = this.smoke.length - 1; i >= 0; i--) {
      const s = this.smoke[i];
      s.life -= dt;
      s.x += s.vx * dt; s.y += s.vy * dt; s.r += dt * 30;
      if (s.life <= 0) this.smoke.splice(i, 1);
    }
    if (this.tintBack && this.time > this.tintBack) { this.tintBack = 0; this.app.backdrop.tweak({ tint: [1, 1, 1] }); }

    // fresh touches (blobs that weren't there last frame)
    const pts = field.touches.map((t) => ({ x: t.x * W, y: t.y * H }));
    const fresh = pts.filter((p) => !this.prevTouches.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 90));
    this.prevTouches = pts;

    if (this.state === 'card' || this.state === 'boom') {
      const ready = this.state === 'card' || this.stateT > 2.5;
      for (let s = 0; s < 2; s++) {
        this.lightBtn[s].enabled = ready;
        this.cardBtn[s].enabled = ready;
        if (this.lightBtn[s].update(dt, field, W, H)) { sfx.play('click'); this.light(); break; }
        if (this.cardBtn[s].update(dt, field, W, H)) { sfx.play('click'); this.drawCard(); if (this.state === 'boom') this.go('card'); }
      }
      if (this.state === 'boom' && this.stateT > 5.5) this.go('card');
    }

    if (this.state === 'live') {
      const cups = this.cupList(), walls = this.walls(cups);
      this._walls = walls;
      const bump = beatBump(m);
      for (const b of this.bombs) {
        if (!b.alive) continue;
        b.cool -= dt;
        b.t += dt;
        b.pulse = Math.max(0, b.pulse - dt * 4);
        if (b.cool <= 0) {
          for (const p of fresh) if (Math.hypot(p.x - b.x, p.y - b.y) < FLING_R) { this.fling(b, p.x, p.y); break; }
        }
        if (m && m.drop && b.t > 1) { const a = rand(0, Math.PI * 2); b.vx += Math.cos(a) * 900; b.vy += Math.sin(a) * 900; this.fx.burst(b.x, b.y, { count: 40, color: '255,220,120', speed: 600, life: 0.7, size: 22 }); }
        // friction: rolling drag plus a constant slow-down
        const sp = Math.hypot(b.vx, b.vy);
        if (sp > MAX_V) { b.vx *= MAX_V / sp; b.vy *= MAX_V / sp; }
        const ns = Math.max(0, sp * Math.exp(-1.05 * dt) - 70 * dt);
        if (sp > 0) { b.vx *= ns / sp; b.vy *= ns / sp; }
        this.physics(dt, b, cups, walls);
        if (ns > 40) {
          const want = Math.atan2(b.vy, b.vx) + Math.PI; // the fuse trails behind
          let da = ((want - b.ang + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
          b.ang += da * Math.min(1, dt * 6);
        }
        b.ang += (b.spin || 0) * dt;
        b.spin = (b.spin || 0) * Math.exp(-3 * dt);
        b.hop = bump;
        this.tick(dt, b, m);
        // sparks and smoke from the fuse tip
        const tip = this.tip(b);
        if (Math.random() < dt * 40) this.fx.burst(tip.x, tip.y, { count: 2, color: Math.random() < 0.5 ? '255,230,140' : '255,140,40', speed: 160, life: 0.35, size: 14 });
        if (Math.random() < dt * 14) this.smoke.push({ x: tip.x, y: tip.y, vx: rand(-20, 20), vy: rand(-20, 20), r: 10, life: 1.2, max: 1.2 });
        if (b.t >= b.fuse) {
          b.overdue += dt;
          // music: the boom waits for the next beat (but not forever)
          if (!m || m.onBeat || b.overdue > 1.2) this.explode(b);
        }
      }
      if (this.bombs.length && this.bombs.every((b) => !b.alive) && this.state === 'live') this.go('boom');
      if (this.smoke.length > 120) this.smoke.splice(0, this.smoke.length - 120);
    }
  }

  // Fuse ticks: speed up as the fuse burns; with music they snap to beat subdivisions.
  tick(dt, b, m) {
    const k = clamp(b.t / b.fuse, 0, 1);
    let fire = false;
    if (m) {
      const n = k < 0.45 ? 1 : k < 0.8 ? 2 : 4;
      const slot = Math.floor((m.phase || 0) * n);
      if (m.onBeat || slot !== b.slot) fire = true;
      b.slot = slot;
    } else {
      b.nextTick -= dt;
      if (b.nextTick <= 0) { fire = true; b.nextTick = lerp(0.9, 0.1, Math.pow(k, 1.4)); }
    }
    if (fire) {
      b.pulse = 1;
      sfx.play('tick', { x: b.x / this.W, pitch: 0.8 + k * 0.7, vol: 0.45 + k * 0.4 });
    }
  }

  tip(b) {
    const a = b.ang + Math.PI / 2, L = 0.55 * D;
    // sprite "forward" (the fuse) points to the image top; rotated by heading + PI/2
    return { x: b.x + Math.sin(a) * L, y: b.y - Math.cos(a) * L };
  }

  explode(b) {
    b.alive = false;
    this.app.stats && this.app.stats.event('count', { key: 'boom', label: 'Hot Potato explosions', n: 1 });
    const { W, H } = this, nx = b.x / W, ny = b.y / H;
    sfx.play('boom', { x: nx });
    sfx.play('fire', { x: nx, vol: 0.7 });
    this.shake.kick(34);
    this.flash = 1;
    this.fx.burst(b.x, b.y, { count: 140, color: '255,170,60', speed: 1300, life: 1.4, size: 40 });
    this.fx.burst(b.x, b.y, { count: 70, color: '255,240,190', speed: 900, life: 0.9, size: 34 });
    this.fx.burst(b.x, b.y, { count: 40, color: '255,70,40', speed: 700, life: 1.6, size: 30 });
    this.fx.ring(b.x, b.y, { color: '255,200,120', radius: 900, life: 1.1, width: 30 });
    this.fx.ring(b.x, b.y, { color: '255,120,60', radius: 520, life: 0.8, width: 20 });
    this.confetti.burst(b.x, b.y, 120, 1500, ['255,170,60', '255,90,40', '255,230,150', '60,40,30', '255,255,255']);
    for (let k = 0; k < 6; k++) this.app.backdrop.splash(clamp(nx + rand(-0.12, 0.12), 0, 1), clamp(ny + rand(-0.15, 0.15), 0, 1), 2.5, 3.5);
    this.app.backdrop.tweak({ tint: [1.7, 1.05, 0.7] });
    this.tintBack = this.time + 0.7;
    for (let i = 0; i < 25; i++) this.smoke.push({ x: b.x + rand(-40, 40), y: b.y + rand(-40, 40), vx: rand(-120, 120), vy: rand(-120, 120), r: rand(30, 60), life: rand(1.5, 2.6), max: 2.6 });
    this.scorch.push({ x: b.x, y: b.y });
    // who drinks: nearest edge, then the zone along it
    const e = { top: b.y, bottom: H - b.y, left: b.x * 0.75, right: (W - b.x) * 0.75 };
    const edge = Object.keys(e).reduce((p, q) => (e[q] < e[p] ? q : p));
    let zi;
    if (edge === 'left') zi = 6;
    else if (edge === 'right') zi = 7;
    else {
      const third = Math.min(2, Math.floor((b.x / W) * 3));
      zi = edge === 'bottom' ? third : 3 + (2 - third);
    }
    this.burns[zi]++;
    this.lastBoom = { x: b.x, y: b.y, edge, zone: zi, t: this.time, sips: this.card.id === 'double' ? 2 : 1 };
  }

  onEvent(name, e) {
    if (name === 'cupAdded' && this.card.id === 'walls') sfx.play('chime', { x: e.x, vol: 0.4, pitch: 1.3 });
  }

  // ------------------------------------------------------------------ drawing
  render(ctx) {
    const { W, H } = this;
    ctx.save();
    this.shake.apply(ctx);
    this.drawRim(ctx);
    for (const s of this.scorch) this.drawScorch(ctx, s);
    if (this.state === 'live' || this.state === 'boom') this.drawWalls(ctx);
    this.drawSmoke(ctx);
    if (this.state === 'live') this.drawFlingPreview(ctx);
    for (const b of this.bombs) if (b.alive) this.drawBomb(ctx, b);
    this.fx.render(ctx);
    this.confetti.render(ctx);
    if (this.lastBoom && this.state === 'boom') this.drawDrink(ctx);
    if (this.state === 'card' || (this.state === 'boom' && this.stateT > 2.5)) this.drawCard(ctx);
    if (this.state === 'live') this.drawRuleTags(ctx);
    ctx.restore();
    if (this.flash > 0) {
      ctx.fillStyle = `rgba(255,236,200,${this.flash * 0.7})`;
      ctx.fillRect(0, 0, W, H);
    }
  }

  zoneRect(z) {
    const { W, H } = this, T = 70;
    if (z.edge === 'bottom') return [z.a * W, H - T, (z.b - z.a) * W, T];
    if (z.edge === 'top') return [(1 - z.b) * W, 0, (z.b - z.a) * W, T];
    if (z.edge === 'left') return [0, 0, T, H];
    return [W - T, 0, T, H];
  }

  zoneSpot(z, inset) {
    const { W, H } = this, mid = (z.a + z.b) / 2;
    if (z.edge === 'bottom') return [mid * W, H - inset, ROT.bottom];
    if (z.edge === 'top') return [(1 - mid) * W, inset, ROT.top];
    if (z.edge === 'left') return [inset, H / 2, ROT.left];
    return [W - inset, H / 2, ROT.right];
  }

  // Faint ember glow around the rim; each zone shows how many times it got blown up.
  drawRim(ctx) {
    const bump = beatBump(this.app.music);
    ZONES.forEach((z, i) => {
      const [x, y, w, h] = this.zoneRect(z);
      ctx.save();
      ctx.fillStyle = `rgba(255,120,40,${0.05 + bump * 0.08})`;
      ctx.fillRect(x + 6, y + 6, w - 12, h - 12);
      ctx.restore();
      const n = this.burns[i];
      if (!n || this.state === 'live') return;
      const [sx, sy, rot] = this.zoneSpot(z, 40);
      face(ctx, sx, sy, rot, (c) => {
        for (let k = 0; k < Math.min(n, 6); k++) {
          const px = (k - (Math.min(n, 6) - 1) / 2) * 34;
          c.drawImage(glowSprite('255,120,40', 64), px - 22, -22, 44, 44);
          c.fillStyle = '#ffcf7a';
          c.beginPath(); c.moveTo(px, -14); c.quadraticCurveTo(px + 11, 2, px, 12); c.quadraticCurveTo(px - 11, 2, px, -14); c.fill();
        }
      });
    });
  }

  drawScorch(ctx, s) {
    ctx.save();
    shade(ctx, s.x, s.y, 360, 360, 0.75);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.25 + 0.1 * Math.sin(this.time * 7 + s.x);
    ctx.drawImage(glowSprite('255,90,30', 128), s.x - 160, s.y - 160, 320, 320);
    ctx.restore();
  }

  drawWalls(ctx) {
    const walls = this._walls || [];
    if (this.card.id !== 'walls') return;
    const t = this.time, bump = beatBump(this.app.music);
    ctx.save();
    ctx.lineCap = 'round';
    for (const [p, q] of walls) {
      ctx.strokeStyle = 'rgba(255,120,40,0.35)';
      ctx.lineWidth = 28 + bump * 10;
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
      ctx.strokeStyle = `rgba(255,220,150,${0.8 + 0.2 * Math.sin(t * 10)})`;
      ctx.lineWidth = 7;
      ctx.stroke();
    }
    const cr = (46 / this.app.config.tableLengthMm) * this.W;
    for (const c of this.cupList()) {
      ctx.strokeStyle = 'rgba(255,190,90,0.9)';
      ctx.lineWidth = 6;
      ctx.beginPath(); ctx.arc(c.x, c.y, cr * 1.35, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
  }

  drawSmoke(ctx) {
    const spr = glowSprite('60,50,45', 64);
    ctx.save();
    for (const s of this.smoke) {
      ctx.globalAlpha = 0.5 * (s.life / s.max);
      ctx.drawImage(spr, s.x - s.r, s.y - s.r, s.r * 2, s.r * 2);
    }
    ctx.restore();
  }

  // Hover: a dashed arrow out of the bomb, the way a tap from this hand would fling it.
  drawFlingPreview(ctx) {
    for (const h of [...this.hands.list, ...this.hands.fading]) {
      if (h.hover < 0.03) continue;
      for (const b of this.bombs) {
        if (!b.alive) continue;
        const d = Math.hypot(b.x - h.x, b.y - h.y);
        const k = h.hover * clamp((FLING_R + 120 - d) / 120, 0, 1);
        if (k < 0.03) continue;
        const dir = this.flingDir(b, h.x, h.y);
        if (!dir) continue;
        const len = 260 + 240 * clamp(1 - d / FLING_R, 0, 1);
        const rgb = '255,215,120'; // never hint at the hidden fuse
        aimLine(ctx, b.x + dir[0] * 70, b.y + dir[1] * 70, b.x + dir[0] * len, b.y + dir[1] * len, k, { rgb, t: this.time, width: 8, head: 38 });
      }
    }
  }

  drawBomb(ctx, b) {
    const k = clamp(b.t / b.fuse, 0, 1);
    const heat = 0.25 + 0.75 * k;
    const scale = 1 + b.pulse * (0.06 + 0.1 * k) + (b.hop || 0) * 0.12;
    ctx.save();
    // heat glow under the bomb, redder and wider as the fuse burns
    ctx.globalCompositeOperation = 'lighter';
    const g = D * (1.8 + heat * 1.6 + b.pulse * 0.5);
    ctx.globalAlpha = 0.35 + heat * 0.45;
    ctx.drawImage(glowSprite(k > 0.75 ? '255,60,30' : '255,140,50', 128), b.x - g / 2, b.y - g / 2, g, g);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    // shadow
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.beginPath(); ctx.ellipse(b.x + 10, b.y + 14, BR * 1.05, BR * 1.05, 0, 0, Math.PI * 2); ctx.fill();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.ang + Math.PI / 2);
    ctx.scale(scale, scale);
    if (this.img.ready) ctx.drawImage(this.img, -D / 2, -D / 2 - 0.14 * D, D, D);
    else {
      ctx.fillStyle = '#111';
      ctx.beginPath(); ctx.arc(0, 0, BR, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#c0182a';
      ctx.fillRect(-BR, -9, BR * 2, 18);
      ctx.strokeStyle = '#d9b36a'; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(0, -BR); ctx.lineTo(0, -BR - 28); ctx.stroke();
    }
    // red-hot flash on each tick
    if (b.pulse > 0 && k > 0.3) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = b.pulse * k * 0.6;
      ctx.drawImage(glowSprite('255,40,20', 64), -BR * 1.3, -BR * 1.3, BR * 2.6, BR * 2.6);
    }
    ctx.restore();
    // spark at the fuse tip
    const tip = this.tip(b);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const s = 50 + 30 * Math.random();
    ctx.drawImage(glowSprite('255,220,140', 64), tip.x - s / 2, tip.y - s / 2, s, s);
    ctx.restore();
  }

  // After a boom: the nearest side and the closest zone light up, facing the people who drink.
  drawDrink(ctx) {
    const lb = this.lastBoom, z = ZONES[lb.zone], t = this.time;
    const pulse = 0.6 + 0.4 * Math.sin(t * 8);
    // whole side glow
    const sides = ZONES.filter((q) => q.edge === lb.edge);
    ctx.save();
    for (const q of sides) {
      const [x, y, w, h] = this.zoneRect(q);
      ctx.fillStyle = q === z ? `rgba(255,120,40,${0.55 * pulse + 0.2})` : 'rgba(255,120,40,0.22)';
      ctx.fillRect(x, y, w, h);
    }
    ctx.restore();
    const [zx, zy] = this.zoneRect(z);
    void zx; void zy;
    const [sx, sy, rot] = this.zoneSpot(z, z.edge === 'left' || z.edge === 'right' ? 190 : 170);
    const k = clamp(this.stateT * 3, 0, 1);
    face(ctx, sx, sy, rot, (c) => {
      shade(c, 0, 0, 760, 300, 0.8);
      c.scale(0.5 + 0.5 * k, 0.5 + 0.5 * k);
      label(c, lb.sips > 1 ? 'DRINK TWICE!' : 'DRINK!', 0, -30, { size: 78, color: '#ffd28a', glow: '#ff6a1a' });
      label(c, `you were closest · ${z.name.toLowerCase()}`, 0, 38, { size: 30, weight: 800, color: '#fff' });
    });
    // centre call-out for everyone
    if (this.stateT < 2.5) {
      for (const r of [0, Math.PI]) face(ctx, this.W / 2, this.H / 2, r, (c) => label(c, 'BOOM!', 0, 60, { size: 96, color: '#fff', glow: '#ff7a1a' }));
    }
  }

  drawCard(ctx) {
    const { W, H } = this, t = this.time, card = this.card;
    const k = this.cardFlip ?? 1;
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.scale(1, 0.2 + 0.8 * k);
    shade(ctx, 0, 0, 1100, 640, 0.75);
    panel(ctx, -380, -230, 760, 460, { rgb: '255,160,70', alpha: 0.82, r: 34, rim: 0.85 });
    // flame emblem in the middle
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(glowSprite('255,120,40', 128), -90, -90, 180, 180);
    ctx.globalCompositeOperation = 'source-over';
    ctx.restore();
    for (const r of [0, Math.PI]) {
      face(ctx, W / 2, H / 2, r, (c) => {
        c.scale(1, 0.2 + 0.8 * k);
        label(c, this.round === 0 ? 'HOT POTATO' : `ROUND ${this.round + 1}`, 0, 52, { size: 30, weight: 800, color: '#ffcf8a' });
        label(c, card.title, 0, 110, { size: 60, color: '#fff', glow: '#ff7a1a' });
        label(c, card.text, 0, 175, { size: 28, weight: 700, color: '#ffe9cf' });
      });
    }
    for (let s = 0; s < 2; s++) {
      const rot = s === 0 ? ROT.bottom : ROT.top;
      const en = this.lightBtn[s].enabled;
      drawBtn(ctx, this.lightBtn[s], ['LIGHT', 'IT!'], { rgb: '255,140,40', rot, t, size: 0.3, alpha: en ? 1 : 0.4 });
      drawBtn(ctx, this.cardBtn[s], ['NEW', 'CARD'], { rgb: '255,210,140', rot, t, size: 0.28, alpha: en ? 1 : 0.4 });
    }
  }

  drawRuleTags(ctx) {
    if (this.card.id === 'classic') return;
    const { W, H } = this;
    for (const [x, y, rot] of [[330, H - 50, ROT.bottom], [W - 330, 50, ROT.top]]) {
      face(ctx, x, y, rot, (c) => {
        panel(c, -170, -28, 340, 56, { rgb: '255,150,60', alpha: 0.7, r: 28 });
        label(c, this.card.title, 0, 1, { size: 28, color: '#ffd9a8' });
      });
    }
  }
}
