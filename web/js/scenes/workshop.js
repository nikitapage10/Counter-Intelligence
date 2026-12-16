// SANTA'S WORKSHOP (build scene)
// A long conveyor runs down the workbench. Boxes of parts roll out of the hopper; elves at their
// stations hammer them into toys (teddy bears, trains, balls, blocks). Hover a hand: it holds a big
// ribbon bow, and the toy under it lifts while a see-through box in the paper it would get unfolds
// around it (over a box of parts: a glow says "touch to build"). Touch a toy to wrap it in that
// shiny paper with a bow (anything left unwrapped gets plain brown paper at the end of the line).
// Every present lands on a growing 3D pile at the end of the bench; when the pile is full, Santa's
// sleigh swoops in and carries it off in a shower of confetti. Cups become stacks of presents that
// grow taller the longer they stand. Everything with height is drawn in real perspective.
// Music: elves hammer on the beat, the conveyor speeds up on a build, confetti on drops.

import { Sparkles, clamp, rand, textBothSides, loadImage } from '../fx.js';
import { sfx } from '../sfx.js';
import { proj, drawBox, sphereSprite, shadowSprite, beatOf } from './xmas-common.js';
import { Hands } from './hands.js';

const BELT = { x0: 170, x1: 1630, y: 491, w: 200, z: 34 };
const PILE = { x: 1778, y: 491 };
const ELF_STATIONS = [{ x: 560, side: -1 }, { x: 860, side: 1 }, { x: 1160, side: -1 }, { x: 1460, side: 1 }];
const PAPERS = [[214, 40, 50], [30, 140, 70], [40, 90, 200], [230, 180, 40], [150, 60, 190], [240, 240, 245], [230, 90, 150]];
const RIBBONS = [[255, 215, 80], [255, 255, 255], [220, 30, 40], [40, 160, 80]];
const KRAFT = [176, 132, 86];
const CONFETTI = ['#ff4d6d', '#ffd23f', '#3bceac', '#4cc9f0', '#ffffff', '#ff8c42', '#b388ff'];
const TOYS = ['teddy', 'train', 'ball', 'blocks'];

// Pile spots: a 3-level pyramid of presents at the end of the bench.
const SPOTS = (() => {
  const out = [];
  for (const [n, z, sp] of [[3, 0, 74], [2, 62, 74], [1, 124, 0]]) {
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) out.push({ dx: (i - (n - 1) / 2) * sp * 0.82, dy: (j - (n - 1) / 2) * sp * 1.2, z });
  }
  return out;
})();

export default class WorkshopScene {
  static id = 'workshop';
  static cupArt = true;
  static title = "Santa's Workshop";
  static kind = 'ambient';
  static backdrop = { image: 'bg-workshop.jpg', fx: 'still', snow: 0.04, veil: 0.24, atmos: [0.2, 0.12, 0.05], dim: 0.85 };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.ownSounds = true;
    this.img = { teddy: loadImage('toy-teddy.png'), train: loadImage('toy-train.png'), elf: loadImage('elf.png') };
    this.fx = new Sparkles();
    this.reset();
  }

  reset() {
    this.time = 0;
    this.hands = new Hands();
    this.idle = 0;
    this.scroll = 0;
    this.speed = 100;
    this.spawnT = 0.5;
    this.toys = [];
    this.pile = [];
    this.flyers = [];
    this.confetti = [];
    this.stacks = new Map();
    this.elves = ELF_STATIONS.map((s, i) => ({ ...s, y: BELT.y + s.side * 200, swing: 0, hits: 0, hop: 0, target: null, idx: i, bob: rand(0, 6) }));
    this.banner = null;
    this.total = 0;
    this.lvlFast = 0;
    this.lvlSlow = 0;
    this.cool = {};
  }

  _sound(name, x, opts, cool) {
    if ((this.cool[name] || 0) > this.time) return;
    this.cool[name] = this.time + cool;
    sfx.play(name, { x, ...opts });
  }

  update(dt, field) {
    this.time += dt;
    const { W, H } = this, beat = beatOf(this.app);
    const touches = field.touches.map((t) => ({ x: t.x * W, y: t.y * H }));
    this.idle = touches.length ? 0 : this.idle + dt;
    (this.hands ||= new Hands()).update(dt, field, W, H);
    for (const h of this.hands.list) {
      h.toy = null;
      if (h.state !== 'hover') continue;
      let bd = 110;
      for (const t of this.toys) { const d = Math.hypot(h.x - t.x, h.y - t.y); if (d < bd && t.state !== 'wrapped') { bd = d; h.toy = t; } }
      if (h.toy && !h.toy.paperNext) { h.toy.paperNext = PAPERS[Math.floor(Math.random() * PAPERS.length)]; h.toy.ribbonNext = RIBBONS[Math.floor(Math.random() * RIBBONS.length)]; }
    }

    // --- conveyor speed: speeds up while the music builds
    let target = 100;
    if (this.app.music) {
      this.lvlFast += (beat.level - this.lvlFast) * dt * 2;
      this.lvlSlow += (beat.level - this.lvlSlow) * dt * 0.25;
      const build = clamp((this.lvlFast - this.lvlSlow) / Math.max(0.05, this.lvlSlow) * 3, 0, 1);
      target = 110 + build * 190 + beat.bass * 30;
    }
    this.speed += (target - this.speed) * dt * 2;
    this.scroll = (this.scroll + this.speed * dt) % 48;

    // --- new parts roll out of the hopper
    this.spawnT -= dt * (this.speed / 100);
    if (this.spawnT <= 0 && !this.toys.some((t) => t.x < BELT.x0 + 160)) {
      this.spawnT = rand(1.8, 2.8);
      this.toys.push({ x: BELT.x0 + 40, y: BELT.y + rand(-30, 30), kind: TOYS[Math.floor(Math.random() * TOYS.length)], state: 'parts', rot: rand(-0.3, 0.3), pop: 0, hop: 0, paper: null, seed: rand(0, 99) });
    }

    // --- toys move; touches wrap them
    for (const t of this.toys) {
      t.x += this.speed * dt;
      t.pop = Math.max(0, t.pop - dt * 3);
      t.hop = Math.max(0, t.hop - dt * 3);
      for (const h of touches) {
        if (Math.hypot(h.x - t.x, h.y - t.y) > 100) continue;
        if (t.state === 'toy') this._wrap(t, true);
        else if (t.state === 'parts') this._assemble(t);
        else if (t.hop <= 0) { t.hop = 1; this._sound('chime', t.x / W, { vol: 0.25, pitch: 1.6 }, 0.3); }
      }
      if (t.x > BELT.x1 - 60 && t.state !== 'wrapped') {
        if (t.state === 'parts') this._assemble(t);
        this._wrap(t, false); // end-of-line elf: plain brown paper
      }
      if (t.x > BELT.x1) { t.done = true; this._toPile(t.x, t.y, 40, t.paper, t.ribbon, t.size); }
    }
    this.toys = this.toys.filter((t) => !t.done);

    // --- elves: hammer parts that pass their station (or on every beat)
    for (const e of this.elves) {
      e.swing = Math.max(0, e.swing - dt * 5);
      e.hop = Math.max(0, e.hop - dt * 3);
      e.bob += dt;
      const near = this.toys.find((t) => t.state === 'parts' && Math.abs(t.x - e.x) < 70);
      if (this.app.music) {
        if (beat.onBeat) this._hammer(e, near);
      } else if (near) {
        e.timer = (e.timer || 0) - dt;
        if (e.timer <= 0) { e.timer = 0.28; this._hammer(e, near); }
      }
      for (const h of touches) if (Math.hypot(h.x - e.x, h.y - e.y) < 90 && e.hop <= 0) { e.hop = 1; this._sound('pop', e.x / W, { vol: 0.35, pitch: 1.8 }, 0.3); }
    }

    // --- cup stacks grow
    for (const c of this.app.cups.cups) { const s = this.stacks.get(c.id); if (s) { s.x = c.x * W; s.y = c.y * H; } }
    for (const s of this.stacks.values()) {
      s.t += dt;
      if (s.boxes.length < 6 && s.t > s.boxes.length * 2.2) {
        const lvl = s.boxes.length;
        s.boxes.push({ w: 120 - lvl * 13, h: 52 - lvl * 4, rot: rand(-0.5, 0.5), paper: PAPERS[Math.floor(Math.random() * PAPERS.length)], ribbon: RIBBONS[Math.floor(Math.random() * RIBBONS.length)], pop: 1 });
        this._sound('pop', s.x / W, { vol: 0.3, pitch: 1 + lvl * 0.12 }, 0.1);
      }
      for (const b of s.boxes) b.pop = Math.max(0, b.pop - dt * 3);
      if (beat.onBeat) s.bounce = 1;
      s.bounce = Math.max(0, (s.bounce || 0) - dt * 4);
    }

    // --- presents flying to the pile / up to the sleigh
    for (const f of this.flyers) {
      f.t += dt / f.dur;
      if (f.t >= 1 && !f.sleigh) {
        f.done = true;
        this.pile.push({ spot: f.spot, paper: f.paper, ribbon: f.ribbon, rot: f.rot, size: f.size, pop: 1 });
        this._sound('plunk', 0.9, { vol: 0.35, pitch: 1.2 }, 0.1);
      }
      if (f.sleigh && f.t >= 1) f.done = true;
    }
    this.flyers = this.flyers.filter((f) => !f.done);
    for (const p of this.pile) p.pop = Math.max(0, p.pop - dt * 3);
    if (this.pile.length >= SPOTS.length && !this.flyers.some((f) => !f.sleigh)) this._sleigh();
    if (this.banner) { this.banner.t += dt; if (this.banner.t > 4) this.banner = null; }

    // --- music extras
    if (beat.drop) {
      this._confetti(W / 2, H / 2, 260, true);
      for (const e of this.elves) e.hop = 1.5;
      this._sound('cheer', 0.5, { vol: 0.5 }, 1);
    }

    // --- confetti flutters down
    for (const c of this.confetti) {
      c.vz -= 220 * dt;
      c.vz = Math.max(c.vz, -160);
      c.vx *= 1 - dt * 1.5;
      c.vy *= 1 - dt * 1.5;
      c.x += (c.vx + Math.sin(c.w + this.time * 3) * 30) * dt;
      c.y += c.vy * dt;
      c.z += c.vz * dt;
      c.rot += c.spin * dt;
      if (c.z <= 0) { c.z = 0; c.rest = (c.rest || 0) + dt; }
    }
    this.confetti = this.confetti.filter((c) => (c.rest || 0) < 2.5);
    if (this.confetti.length > 900) this.confetti.splice(0, this.confetti.length - 900);
    this.fx.update(dt);
  }

  _hammer(e, toy) {
    e.swing = 1;
    const tx = e.x, ty = BELT.y + e.side * 70;
    this.fx.burst(tx, ty, { count: 6, color: '255,220,140', speed: 160, size: 10, life: 0.35 });
    this._sound('click', e.x / this.W, { vol: 0.3, pitch: 0.8 + e.idx * 0.1 }, 0.06);
    if (toy) {
      toy.hits = (toy.hits || 0) + 1;
      if (toy.hits >= 3) this._assemble(toy);
    }
  }

  _assemble(t) {
    if (t.state !== 'parts') return;
    t.state = 'toy';
    t.pop = 1;
    this.fx.burst(t.x, t.y, { count: 22, color: '255,240,200', speed: 220, size: 16, life: 0.7 });
    this._sound('pop', t.x / this.W, { vol: 0.4 }, 0.08);
  }

  _wrap(t, fancy) {
    if (t.state === 'wrapped') return;
    t.state = 'wrapped';
    t.pop = 1;
    t.fancy = fancy;
    t.paper = fancy ? t.paperNext || PAPERS[Math.floor(Math.random() * PAPERS.length)] : KRAFT;
    t.ribbon = fancy ? t.ribbonNext || RIBBONS[Math.floor(Math.random() * RIBBONS.length)] : [230, 215, 180];
    t.size = t.kind === 'train' ? [110, 72, 58] : t.kind === 'teddy' ? [96, 96, 64] : [84, 84, 70];
    if (fancy) {
      this.fx.burst(t.x, t.y, { count: 40, color: t.paper.join(','), speed: 300, size: 20, life: 0.9 });
      this.fx.ring(t.x, t.y, { color: '255,240,190', radius: 150, life: 0.6, width: 6 });
      this._sound('sparkle', t.x / this.W, { vol: 0.5 }, 0.12);
      this.app.backdrop.splash(t.x / this.W, t.y / this.H, 0.6, 1);
    } else this._sound('card', t.x / this.W, { vol: 0.3 }, 0.1);
  }

  _toPile(x, y, z, paper, ribbon, size = [80, 80, 60]) {
    const used = new Set(this.pile.map((p) => p.spot).concat(this.flyers.filter((f) => !f.sleigh).map((f) => f.spot)));
    let spot = -1;
    for (let i = 0; i < SPOTS.length; i++) if (!used.has(i)) { spot = i; break; }
    if (spot < 0) return;
    this.total++;
    const s = Math.min(1, 74 / Math.max(size[0], size[1]));
    this.flyers.push({ x0: x, y0: y, z0: z, spot, t: 0, dur: 0.7, paper, ribbon, rot: rand(-0.2, 0.2), size: [size[0] * s, size[1] * s, Math.min(58, size[2])] });
  }

  _sleigh() {
    for (const p of this.pile) {
      const sp = SPOTS[p.spot];
      this.flyers.push({ sleigh: true, x0: PILE.x + sp.dx, y0: PILE.y + sp.dy, z0: sp.z, t: -Math.random() * 0.4, dur: 1.6, paper: p.paper, ribbon: p.ribbon, rot: p.rot, size: p.size });
    }
    this.pile = [];
    this._confetti(PILE.x - 100, PILE.y, 200, false);
    this.banner = { t: 0, n: this.total };
    sfx.play('chime', { x: 0.9, vol: 0.6 });
    setTimeout(() => sfx.play('chime', { x: 0.7, vol: 0.5, pitch: 1.25 }), 160);
    setTimeout(() => sfx.play('chime', { x: 0.5, vol: 0.5, pitch: 1.5 }), 320);
    sfx.play('cheer', { x: 0.8, vol: 0.5 });
    this.app.backdrop.splash(PILE.x / this.W, 0.5, 2, 3);
  }

  _confetti(x, y, n, everywhere) {
    for (let i = 0; i < n; i++) {
      const a = rand(0, 6.28), v = rand(100, 500);
      this.confetti.push({
        x: everywhere ? rand(0, this.W) : x, y: everywhere ? rand(0, this.H) : y, z: everywhere ? rand(300, 700) : 120,
        vx: everywhere ? rand(-40, 40) : Math.cos(a) * v, vy: everywhere ? rand(-40, 40) : Math.sin(a) * v, vz: everywhere ? 0 : rand(200, 500),
        rot: rand(0, 6.28), spin: rand(-8, 8), w: rand(0, 6), c: CONFETTI[Math.floor(Math.random() * CONFETTI.length)],
      });
    }
  }

  onEvent(name, e) {
    const { W, H } = this, x = (e.x ?? 0.5) * W, y = (e.y ?? 0.5) * H;
    if (name === 'cupAdded') {
      this.stacks.set(e.id, { x, y, t: 0, boxes: [], bounce: 0 });
      sfx.play('clink', { x: e.x, vol: 0.45 });
    } else if (name === 'cupRemoved') {
      const s = this.stacks.get(e.id);
      this.stacks.delete(e.id);
      if (!s) return;
      this._confetti(x, y, 60, false);
      sfx.play('sparkle', { x: e.x, vol: 0.4 });
      let z = 0;
      for (const b of s.boxes) { this._toPile(x, y, z, b.paper, b.ribbon, [b.w * 0.75, b.w * 0.75, 50]); z += b.h; }
    } else if (name === 'bounce') {
      this._confetti(x, y, 80, false);
      sfx.play('pop', { x: e.x ?? 0.5, vol: 0.4 });
    }
  }

  // ------------------------------------------------------------------ render
  render(ctx) {
    const { W, H } = this, beat = beatOf(this.app);
    this._renderBelt(ctx);
    this._renderPile(ctx);
    const hov = new Map();
    for (const h of (this.hands?.list || [])) if (h.toy) hov.set(h.toy, Math.max(hov.get(h.toy) || 0, h.hover));
    for (const t of this.toys) {
      const a = hov.get(t) || 0;
      if (a > 0.03 && t.state === 'toy') {
        // lifted toy + a ghost of the wrapping it would get
        const sz = t.kind === 'train' ? [110, 72, 58] : t.kind === 'teddy' ? [96, 96, 64] : [84, 84, 70];
        const br = 1 + 0.06 * Math.sin(this.time * 6);
        ctx.save();
        ctx.translate(t.x, t.y); ctx.scale(1.12, 1.12); ctx.translate(-t.x, -t.y - 6);
        this._renderToy(ctx, t);
        ctx.restore();
        drawBox(ctx, W, H, t.x, t.y, 6, sz[0] * br, sz[1] * br, sz[2], t.rot, t.paperNext, { ribbon: t.ribbonNext, alpha: 0.42 * a });
      } else {
        if (a > 0.03) {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = a * (0.5 + 0.2 * Math.sin(this.time * 8));
          ctx.drawImage(sphereSprite([255, 220, 140], 64, 0), t.x - 70, t.y - 70, 140, 140);
          ctx.restore();
        }
        this._renderToy(ctx, t);
      }
    }
    for (const e of this.elves) this._renderElf(ctx, e, beat);
    for (const s of this.stacks.values()) this._renderStack(ctx, s);
    // flying presents (3D arcs)
    for (const f of this.flyers) {
      const k = clamp(f.t, 0, 1);
      if (f.sleigh) {
        if (f.t < 0) { const sp = f; drawBox(ctx, W, H, sp.x0, sp.y0, sp.z0, f.size[0], f.size[1], f.size[2], f.rot, f.paper, { ribbon: f.ribbon }); continue; }
        const e = k * k;
        drawBox(ctx, W, H, f.x0 - e * 900, f.y0 + Math.sin(k * 3) * 60 * (f.y0 > H / 2 ? 1 : -1), f.z0 + e * 900, f.size[0], f.size[1], f.size[2], f.rot + k * 3, f.paper, { ribbon: f.ribbon, alpha: 1 - k * k });
        continue;
      }
      const sp = SPOTS[f.spot], tx = PILE.x + sp.dx, ty = PILE.y + sp.dy;
      const x = f.x0 + (tx - f.x0) * k, y = f.y0 + (ty - f.y0) * k, z = f.z0 + (sp.z - f.z0) * k + Math.sin(k * Math.PI) * 160;
      drawBox(ctx, W, H, x, y, z, f.size[0], f.size[1], f.size[2], f.rot + (1 - k) * 2, f.paper, { ribbon: f.ribbon });
    }
    this._renderConfetti(ctx);
    // the bow in each hovering hand, in the ribbon colour of the toy below (gold otherwise)
    for (const h of (this.hands ? this.hands.list.concat(this.hands.fading) : [])) {
      if (h.hover < 0.03) continue;
      const col = h.toy?.ribbonNext || [255, 215, 80];
      ctx.save();
      ctx.translate(h.x, h.y);
      ctx.rotate((h.edgeRot ?? h.rot) + Math.sin(this.time * 2 + h.id) * 0.1);
      ctx.translate(0, -60);
      ctx.globalAlpha = h.hover;
      const B = bowSprite(col);
      ctx.drawImage(B, -B.width / 2, -B.height / 2);
      ctx.restore();
    }
    this.fx.render(ctx);

    if (this.banner) {
      const b = this.banner, a = clamp(Math.min(b.t * 3, (4 - b.t) * 2), 0, 1);
      ctx.save();
      ctx.globalAlpha = a;
      textBothSides(ctx, "SANTA'S SLEIGH IS LOADED!", W / 2, H / 2, 300, { font: '900 52px system-ui, sans-serif', color: '#ffe082', glow: 'rgba(80,20,0,0.95)' });
      textBothSides(ctx, `${b.n} PRESENTS WRAPPED`, W / 2, H / 2, 362, { font: '700 32px system-ui, sans-serif', color: '#ffffff', glow: 'rgba(60,15,0,0.95)' });
      ctx.restore();
    } else if (this.idle > 6 && this.time > 3) {
      const a = clamp((this.idle - 6) / 1.5, 0, 1) * (0.8 + 0.2 * Math.sin(this.time * 2));
      ctx.save();
      ctx.globalAlpha = a;
      const msg = Math.floor(this.time / 7) % 2 ? 'SET A CUP DOWN FOR A STACK OF PRESENTS' : 'TOUCH A TOY ON THE BELT TO WRAP IT';
      textBothSides(ctx, msg, W / 2, H / 2, 372, { font: '700 32px system-ui, sans-serif', color: '#fff3dc', glow: 'rgba(40,15,0,0.95)' });
      ctx.restore();
    }
  }

  _renderBelt(ctx) {
    const { W, H } = this, { x0, x1, y, w, z } = BELT;
    // shadow + frame
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(x0 + 14, y - w / 2 + 22, x1 - x0 + 40, w + 10);
    drawBox(ctx, W, H, (x0 + x1) / 2, y, 0, x1 - x0 + 50, w + 34, z - 2, 0, [96, 70, 48]);
    // belt surface with moving slats
    const [ax, ay] = proj(W, H, x0, y - w / 2, z), [bx, by] = proj(W, H, x1, y + w / 2, z);
    ctx.fillStyle = '#26272b';
    ctx.fillRect(ax, ay, bx - ax, by - ay);
    ctx.save();
    ctx.beginPath();
    ctx.rect(ax, ay, bx - ax, by - ay);
    ctx.clip();
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let x = x0 - 48 + this.scroll; x < x1; x += 48) {
      const [px] = proj(W, H, x, y, z);
      ctx.moveTo(px, ay); ctx.lineTo(px, by);
    }
    ctx.stroke();
    // a soft sheen across the belt
    const g = ctx.createLinearGradient(0, ay, 0, by);
    g.addColorStop(0, 'rgba(255,255,255,0.10)');
    g.addColorStop(0.3, 'rgba(255,255,255,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.25)');
    ctx.fillStyle = g;
    ctx.fillRect(ax, ay, bx - ax, by - ay);
    ctx.restore();
    // brass rails with rivets
    for (const sy of [-1, 1]) {
      const yy = y + sy * (w / 2 + 9);
      const [r0x, r0y] = proj(W, H, x0 - 20, yy, z + 4), [r1x] = proj(W, H, x1 + 20, yy, z + 4);
      ctx.fillStyle = '#b8893a';
      ctx.fillRect(r0x, r0y - 6, r1x - r0x, 12);
      ctx.fillStyle = '#f0cf7a';
      ctx.fillRect(r0x, r0y - 6, r1x - r0x, 3);
      ctx.fillStyle = '#6e4f1c';
      for (let x = x0; x <= x1; x += 120) { const [px, py] = proj(W, H, x, yy, z + 4); ctx.beginPath(); ctx.arc(px, py, 3, 0, 6.283); ctx.fill(); }
    }
    // the hopper at the start: a wooden crate full of parts
    drawBox(ctx, W, H, x0 - 40, y, 0, 150, 230, 80, 0, [140, 96, 56]);
    const [hx, hy, hk] = proj(W, H, x0 - 40, y, 80);
    ctx.fillStyle = '#3a2614';
    ctx.fillRect(hx - 58 * hk, hy - 98 * hk, 116 * hk, 196 * hk);
    for (let i = 0; i < 9; i++) {
      const px = hx + Math.sin(i * 2.3) * 40 * hk, py = hy + Math.cos(i * 1.7) * 75 * hk;
      ctx.drawImage(sphereSprite(PAPERS[i % PAPERS.length], 64, 0.5), px - 14, py - 14, 28, 28);
    }
  }

  _renderToy(ctx, t) {
    const { W, H } = this, z = BELT.z + Math.sin(t.hop * Math.PI) * 30;
    const pop = 1 + Math.sin(t.pop * Math.PI) * 0.25;
    if (t.state === 'wrapped') {
      const [w, d, h] = t.size;
      drawBox(ctx, W, H, t.x, t.y, z, w * pop, d * pop, h * pop, t.rot, t.paper, { ribbon: t.ribbon });
      return;
    }
    const [x, y, k] = proj(W, H, t.x, t.y, z + 10);
    if (t.state === 'parts') {
      // a little kit of wooden parts and bolts
      for (let i = 0; i < 3; i++) {
        const a = t.seed + i * 2.1;
        drawBox(ctx, W, H, t.x + Math.cos(a) * 26, t.y + Math.sin(a) * 22, z, 34, 26, 18 + i * 6, a, [200 - i * 20, 150 - i * 15, 90]);
      }
      ctx.drawImage(sphereSprite([200, 50, 50], 64, 0.6), x - 14, y - 14, 28, 28);
      return;
    }
    ctx.drawImage(shadowSprite(), x - 50 + 8, y - 40 + 10, 110, 90);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(t.rot);
    ctx.scale(k * pop, k * pop);
    const S = 125;
    if (t.kind === 'teddy' && this.img.teddy.ready) ctx.drawImage(this.img.teddy, -S / 2, -S / 2, S, S);
    else if (t.kind === 'train' && this.img.train.ready) { ctx.rotate(Math.PI / 2); ctx.drawImage(this.img.train, -S / 2, -S / 2, S, S); }
    else if (t.kind === 'ball') {
      ctx.drawImage(sphereSprite([220, 40, 50], 128, 0.6), -42, -42, 84, 84);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.ellipse(0, 0, 40, 14, 0.5, 0, 6.283);
      ctx.stroke();
    } else {
      ctx.restore();
      const cols = [[220, 60, 60], [60, 120, 220], [240, 190, 50]];
      for (let i = 0; i < 3; i++) drawBox(ctx, W, H, t.x + (i - 1) * 4, t.y + (i % 2) * 6, z + i * 34, 52 - i * 6, 52 - i * 6, 34, t.rot + i * 0.4, cols[i]);
      return;
    }
    ctx.restore();
  }

  _renderElf(ctx, e, beat) {
    const { W, H } = this, img = this.img.elf, S = 150;
    const hopZ = Math.sin(Math.min(1, e.hop) * Math.PI) * 50 * Math.max(1, e.hop) + Math.abs(Math.sin(e.bob * 3)) * 4;
    const [x, y, k] = proj(W, H, e.x, e.y, hopZ + 10);
    ctx.drawImage(shadowSprite(), e.x - S * 0.4 + 12, e.y - S * 0.35 + 14, S * 0.85, S * 0.75);
    ctx.save();
    ctx.translate(x, y);
    // face the belt: sprite forward is the top of the image
    const facing = e.side < 0 ? Math.PI : 0;
    ctx.rotate(facing);
    const squash = 1 - e.swing * 0.08;
    ctx.scale(k * (2 - squash), k * squash);
    if (img.ready) ctx.drawImage(img, -S / 2, -S / 2, S, S);
    else {
      ctx.fillStyle = '#2e7d32';
      ctx.beginPath(); ctx.arc(0, 0, 40, 0, 6.283); ctx.fill();
      ctx.fillStyle = '#d32f2f';
      ctx.beginPath(); ctx.arc(0, -10, 24, 0, 6.283); ctx.fill();
    }
    // the hammer swings down toward the belt
    const ang = -0.9 + e.swing * 1.6;
    ctx.translate(-36, -30);
    ctx.rotate(ang);
    ctx.fillStyle = '#7a5230';
    ctx.fillRect(-4, -56, 8, 56);
    ctx.fillStyle = '#9aa3ad';
    ctx.fillRect(-16, -68, 32, 16);
    ctx.fillStyle = '#d7dde3';
    ctx.fillRect(-16, -68, 32, 4);
    ctx.restore();
  }

  _renderStack(ctx, s) {
    const { W, H } = this;
    let z = Math.sin((s.bounce || 0) * Math.PI) * 8;
    if (s.boxes.length) ctx.drawImage(shadowSprite(), s.x - 80 + 14, s.y - 80 + 18, 190, 190);
    for (const b of s.boxes) {
      const p = 1 + Math.sin(b.pop * Math.PI) * 0.2;
      drawBox(ctx, W, H, s.x, s.y, z, b.w * p, b.w * p, b.h * p, b.rot, b.paper, { ribbon: b.ribbon });
      z += b.h * p;
    }
  }

  _renderPile(ctx) {
    const { W, H } = this;
    ctx.drawImage(shadowSprite(), PILE.x - 150 + 14, PILE.y - 170 + 18, 300, 340);
    const sorted = [...this.pile].sort((a, b) => SPOTS[a.spot].z - SPOTS[b.spot].z);
    for (const p of sorted) {
      const sp = SPOTS[p.spot], k = 1 + Math.sin(p.pop * Math.PI) * 0.2;
      drawBox(ctx, W, H, PILE.x + sp.dx, PILE.y + sp.dy, sp.z, p.size[0] * k, p.size[1] * k, Math.min(60, p.size[2]) * k, p.rot, p.paper, { ribbon: p.ribbon });
    }
  }

  _renderConfetti(ctx) {
    const { W, H } = this;
    ctx.save();
    for (const c of this.confetti) {
      const [x, y, k] = proj(W, H, c.x, c.y, c.z);
      ctx.globalAlpha = c.rest ? clamp(1 - (c.rest - 1.5), 0, 1) : 1;
      ctx.fillStyle = c.c;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(c.rot);
      ctx.fillRect(-7 * k, -4 * k * Math.abs(Math.cos(c.rot * 1.7 + c.w)), 14 * k, 8 * k * Math.abs(Math.cos(c.rot * 1.7 + c.w)) + 1);
      ctx.restore();
    }
    ctx.restore();
  }
}

// A big satin ribbon bow seen from above (two loops, two tails toward the holder), cached per colour.
const bowCache = new Map();
function bowSprite(rgb) {
  const key = rgb.join(',');
  if (bowCache.has(key)) return bowCache.get(key);
  const w = 150, h = 120, c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.translate(w / 2, h / 2 - 8);
  const col = (k) => `rgb(${rgb.map((v) => Math.round(Math.min(255, v * k))).join(',')})`;
  g.fillStyle = 'rgba(0,0,0,0.35)';
  g.beginPath(); g.ellipse(6, 8, 62, 30, 0, 0, Math.PI * 2); g.fill();
  for (const s of [-1, 1]) {
    g.fillStyle = col(0.75);
    g.beginPath(); g.moveTo(s * 6, 6); g.lineTo(s * 30, 52); g.lineTo(s * 18, 50); g.lineTo(s * 10, 58); g.lineTo(-s * 2, 8); g.closePath(); g.fill();
    const lg = g.createLinearGradient(0, -30, s * 64, 20);
    lg.addColorStop(0, col(0.7)); lg.addColorStop(0.5, col(1.15)); lg.addColorStop(1, col(0.6));
    g.fillStyle = lg;
    g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(s * 30, -44, s * 74, -26, s * 62, 4); g.bezierCurveTo(s * 54, 26, s * 24, 18, 0, 0); g.fill();
    g.fillStyle = col(0.5);
    g.beginPath(); g.moveTo(s * 8, 0); g.bezierCurveTo(s * 26, -18, s * 46, -10, s * 44, 2); g.bezierCurveTo(s * 34, 8, s * 20, 6, s * 8, 0); g.fill();
  }
  g.fillStyle = col(1);
  g.beginPath(); g.ellipse(0, 0, 13, 11, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.5)';
  g.beginPath(); g.ellipse(-4, -4, 5, 3, -0.5, 0, Math.PI * 2); g.fill();
  bowCache.set(key, c);
  return c;
}
