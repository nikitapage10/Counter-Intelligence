// CHAMPAGNE — a golden NYE toast. The island is the surface of a glass of bubbly (photo backdrop
// with live ripples). Hundreds of fizz bubbles rise and drift; hands stir them into swirling
// vortices. Gold, silver and rose confetti falls in real 3D: every piece is a tumbling card
// (perspective-projected, flipping between its bright face and dark back with a glint) that lands
// and stays on the table until a hand sweeps it away; curly streamers fall as 3D helices.
// Now and then the fizz gathers into "2027" / "CHEERS" (both sides) and bursts apart.
// Cups become champagne coupes with their own fizz; bring two together and they CLINK in sparkles.
// Music: fizz bursts with the bass, coupes overflow on beats, a drop fires confetti cannons from
// every corner.
// Hands: HOVER = a champagne bottle appears in your hand, neck toward the table; it trembles and
// fizz leaks from the cork as the pressure builds. TOUCH = POP: the cork flies out in a 3D arc,
// foam and confetti spray forward; keep the hand down and it pours a golden stream (straight into
// a drink if one is in front of you, which overflows). Moving hands still stir the fizz.

import { Sparkles, clamp, rand, glowSprite } from '../fx.js';
import { sfx } from '../sfx.js';
import { BeatClock, haloTextBoth, canvas, TAU } from './colorado-common.js';
import { Hands } from './hands.js';

const rotOf = (h) => h.edgeRot ?? h.rot;
const NECK = 150;   // bottle neck tip, ahead of the hand
const POUR = 300;   // where the pour lands, ahead of the hand

const CONF = [[255, 200, 70], [240, 240, 250], [255, 170, 160], [255, 220, 120], [200, 205, 215], [230, 170, 60]];
const F = 1400;
const WORDS = ['2027', 'CHEERS'];

export default class ChampagneScene {
  static id = 'champagne';
  static cupArt = true;
  static title = 'Champagne';
  static kind = 'ambient';
  static touchFx = { trails: false }; // the bottle is the hand's feedback
  static backdrop = { image: 'bg-champagne.jpg', fx: 'ripple', refract: 0.6, dim: 0.5, snow: 0, veil: 0.34, atmos: [0.12, 0.07, 0.02], vignette: 0.5, glow: [1, 0.9, 0.7] };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.ownSounds = true;
    this.hands = new Hands();
    this.bottle = makeBottle();
    this.clock = new BeatClock(118);
    this.fx = new Sparkles();
    this.glass = makeGlass();
    this.wordPts = WORDS.map((w) => this.samplePoints(w));
    this.reset();
  }

  reset() {
    this.time = 0;
    this.bubbles = Array.from({ length: 520 }, () => this.newBubble(true));
    this.conf = [];
    this.streamers = [];
    this.cannonIn = 6;
    this.formIn = 22;
    this.form = null;
    this.wordIdx = 0;
    this.clinks = new Map();
    this.cheers = [];
    this.idle = 0;
    this.glint = [];
    this.corks = [];
    this.pours = new Map(); // hand id -> { popped, shake }
  }

  // a point in the hand's frame (forward toward the table centre = -y)
  local(h, lx, ly) {
    const r = rotOf(h), c = Math.cos(r), s = Math.sin(r);
    return [h.x + lx * c - ly * s, h.y + lx * s + ly * c];
  }

  // where the pour lands: ahead of the hand, or into a drink close to that spot
  pourTarget(h) {
    let [x, y] = this.local(h, 0, -POUR), cup = null, bd = 230;
    for (const c of this.app.cups.cups) { const d = Math.hypot(c.x * this.W - x, c.y * this.H - y); if (d < bd) { bd = d; cup = c; } }
    if (cup) { x = cup.x * this.W; y = cup.y * this.H; }
    return [x, y, cup];
  }

  popCork(h, st) {
    const { W, H } = this;
    st.popped = true;
    const [nx, ny] = this.local(h, 0, -NECK);
    const r = rotOf(h), fx = Math.sin(r), fy = -Math.cos(r);
    const v = rand(520, 700);
    this.corks.push({ x: nx, y: ny, z: 90, vx: fx * v + rand(-80, 80), vy: fy * v + rand(-80, 80), vz: rand(520, 700), rot: rand(0, TAU), spin: rand(-14, 14), t: 0, bounced: 0 });
    // a cone of foam out of the neck
    for (let k = 0; k < 60; k++) {
      const b = this.newBubble(), a = Math.atan2(fy, fx) + rand(-0.45, 0.45), sp = rand(150, 650);
      Object.assign(b, { x: nx, y: ny, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: rand(0.8, 1.8), r: rand(3, 8) });
      this.bubbles.push(b);
    }
    this.fx.burst(nx, ny, { count: 40, color: '255,235,170', speed: 380, size: 18, life: 0.8 });
    this.fx.ring(nx, ny, { color: '255,230,160', radius: 160, life: 0.5, width: 6 });
    this.cannon(nx, ny, 45, true);
    sfx.play('pop', { x: nx / W, vol: 0.95, pitch: 0.75 });
    setTimeout(() => sfx.play('sparkle', { x: nx / W, vol: 0.4 }), 140);
    this.app.backdrop?.splash(nx / W, ny / H, 1.2, 2.5);
  }

  newBubble(any = false) {
    const { W, H } = this;
    return { x: rand(0, W), y: rand(0, H), vx: rand(-8, 8), vy: rand(-8, 8), r: Math.random() < 0.1 ? rand(7, 11) : rand(2.5, 6), t: any ? rand(0, 5) : 0, life: rand(3, 7), tx: 0, ty: 0, tgt: false };
  }

  // points of a word, rendered big, for the bubble formation
  samplePoints(word) {
    const w = 1100, h = 300, c = canvas(w, h), g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.font = `900 ${word.length > 4 ? 190 : 250}px Georgia, serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(word, w / 2, h / 2);
    const d = g.getImageData(0, 0, w, h).data, pts = [];
    for (let y = 0; y < h; y += 11) for (let x = (y / 11) % 2 ? 5 : 0; x < w; x += 11) if (d[(y * w + x) * 4 + 3] > 128) pts.push([x - w / 2, y - h / 2]);
    return pts;
  }

  startFormation() {
    const pts = this.wordPts[this.wordIdx++ % WORDS.length];
    const { W, H } = this;
    const targets = [];
    for (const [x, y] of pts) {
      targets.push([W / 2 + x * 0.78, H / 2 + 175 + y * 0.78]);
      targets.push([W / 2 - x * 0.78, H / 2 - 175 - y * 0.78]);
    }
    while (this.bubbles.length < targets.length + 200) this.bubbles.push(this.newBubble(true));
    targets.forEach(([x, y], k) => { const b = this.bubbles[k]; b.tgt = true; b.tx = x; b.ty = y; b.r = rand(4, 6.5); b.t = 0; b.life = 99; });
    this.form = { t: 0, n: targets.length };
    sfx.play('sparkle', { vol: 0.45 });
  }

  endFormation() {
    for (const b of this.bubbles) if (b.tgt) {
      b.tgt = false;
      const a = Math.atan2(b.y - this.H / 2, b.x - this.W / 2);
      b.vx = Math.cos(a) * rand(150, 420); b.vy = Math.sin(a) * rand(150, 420);
      b.t = 0; b.life = rand(1, 2.5);
    }
    this.bubbles.length = Math.min(this.bubbles.length, 620);
    this.form = null;
    sfx.play('pop', { vol: 0.5 });
    this.app.backdrop?.splash(0.5, 0.5, 1.5, 6);
  }

  fizzBurst(x, y, n = 36, sp = 260) {
    for (let k = 0; k < n; k++) {
      const b = this.newBubble(); const a = rand(0, TAU), v = rand(0.3, 1) * sp;
      Object.assign(b, { x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rand(1, 2.2), r: rand(2.5, 7) });
      this.bubbles.push(b);
    }
    if (this.bubbles.length > 900) this.bubbles.splice(0, this.bubbles.length - 900);
  }

  cannon(x, y, n = 110, quiet = false) {
    const { W, H } = this;
    const a0 = Math.atan2(H / 2 - y, W / 2 - x);
    for (let k = 0; k < n && this.conf.length < 900; k++) {
      const a = a0 + rand(-0.55, 0.55), v = rand(500, 1700);
      const c = CONF[(Math.random() * CONF.length) | 0];
      this.conf.push({ x, y, z: rand(20, 80), vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rand(250, 700), rx: rand(0, TAU), ry: rand(0, TAU), rz: rand(0, TAU), sx: rand(4, 11), sy: rand(4, 11), sz: rand(-3, 3), w: rand(16, 26), h: rand(9, 14), c, landed: false, age: 0 });
    }
    for (let k = 0; k < 2; k++) this.addStreamer(x, y, a0 + rand(-0.4, 0.4));
    if (quiet) return;
    sfx.play('pop', { x: x / W, vol: 0.7, pitch: 0.8 });
    sfx.play('whoosh', { x: x / W, vol: 0.35 });
    this.app.backdrop?.splash(x / W, y / H, 1.2, 3);
  }

  addStreamer(x, y, a) {
    const v = rand(700, 1200);
    this.streamers.push({ x, y, z: 60, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rand(300, 550), ph: rand(0, TAU), spin: rand(4, 8), dir: a + rand(-1, 1), len: rand(260, 420), c: CONF[(Math.random() * CONF.length) | 0], landed: false, age: 0 });
    if (this.streamers.length > 16) this.streamers.shift();
  }

  // ------------------------------------------------------------------ update
  update(dt, field) {
    const { W, H } = this;
    this.time += dt;
    const beat = this.clock.update(dt, this.app.music);

    // hands: each one holds a bottle; hover builds pressure, touch pops then pours
    this.hands.update(dt, field, W, H);
    const hands = this.hands.list.map((h) => ({ x: h.x, y: h.y, vx: h.vx, vy: h.vy, r: h.state === 'touch' ? 240 : 160 }));
    const live = new Set();
    for (const h of this.hands.list) {
      live.add(h.id);
      let st = this.pours.get(h.id);
      if (!st) this.pours.set(h.id, (st = { popped: false, shake: 0, pour: 0 }));
      st.shake = h.state === 'hover' && !st.popped ? Math.min(1, st.shake + dt / 3) : Math.max(0, st.shake - dt * 2);
      // pressure: fizz leaking from the cork
      if (!st.popped && h.hover > 0.5 && Math.random() < dt * (3 + st.shake * 14)) {
        const [nx, ny] = this.local(h, rand(-6, 6), -NECK);
        const b = this.newBubble(), a = rand(0, TAU), sp = rand(20, 80);
        Object.assign(b, { x: nx, y: ny, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: rand(0.6, 1.2), r: rand(2, 4) });
        this.bubbles.push(b);
      }
      if (h.tapped) { if (!st.popped) this.popCork(h, st); else sfx.play('pop', { x: h.x / W, vol: 0.25, pitch: rand(1.2, 1.6) }); }
      st.pour = h.state === 'touch' && st.popped ? Math.min(1, st.pour + dt * 3) : Math.max(0, st.pour - dt * 4);
      if (st.pour > 0.1) {
        // a golden stream of fizz from the neck to the glass (or the table)
        const [nx, ny] = this.local(h, 0, -NECK - 8), [tx, ty, cup] = this.pourTarget(h);
        const d = Math.hypot(tx - nx, ty - ny) || 1, sp = 520;
        for (let k = 0; k < 5 * st.pour; k++) {
          const b = this.newBubble(), j = rand(-1, 1) * 10;
          Object.assign(b, { x: nx + j * 0.3, y: ny + j * 0.3, vx: ((tx - nx) / d) * sp * rand(0.9, 1.1), vy: ((ty - ny) / d) * sp * rand(0.9, 1.1), life: d / sp + rand(0, 0.15), r: rand(3, 6), stream: true });
          this.bubbles.push(b);
        }
        st.splashIn = (st.splashIn ?? 0) - dt;
        if (st.splashIn <= 0) {
          st.splashIn = cup ? 0.18 : 0.3;
          this.fizzBurst(tx, ty, cup ? 10 : 6, cup ? 220 : 120);
          if (cup) { st.fill = (st.fill || 0) + 1; if (st.fill % 6 === 0) sfx.play('sparkle', { x: tx / W, vol: 0.3 }); }
          this.app.backdrop?.splash(tx / W, ty / H, 0.5, 1);
        }
      }
    }
    for (const id of this.pours.keys()) if (!live.has(id) && !this.hands.fading.some((h) => h.id === id)) this.pours.delete(id);
    if (this.hands.list.length) this.idle = 0; else this.idle += dt;

    // corks: fly in a 3D arc, bounce once, rest a while
    for (const c of this.corks) {
      c.t += dt;
      if (c.z > 0 || c.vz > 0) {
        c.vz -= 1400 * dt;
        c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt; c.rot += c.spin * dt;
        if (c.z <= 0) {
          c.z = 0;
          if (c.bounced++ < 1) { c.vz = 260; c.vx *= 0.45; c.vy *= 0.45; c.spin *= 0.5; sfx.play('plunk', { x: c.x / W, vol: 0.4, pitch: 0.7 }); this.app.backdrop?.splash(c.x / W, c.y / H, 0.6, 1); }
          else { c.vx = c.vy = c.vz = 0; }
        }
      }
    }
    this.corks = this.corks.filter((c) => c.t < 9 && c.x > -60 && c.x < W + 60 && c.y > -60 && c.y < H + 60);

    // bubbles
    for (const b of this.bubbles) {
      b.t += dt;
      if (b.tgt) {
        const k = Math.min(1, dt * 3.2);
        b.x += (b.tx + Math.sin(this.time * 3 + b.tx) * 2 - b.x) * k;
        b.y += (b.ty + Math.cos(this.time * 2.6 + b.ty) * 2 - b.y) * k;
        continue;
      }
      if (b.stream) { b.x += b.vx * dt; b.y += b.vy * dt; if (b.t > b.life) b.popped = true; continue; }
      for (const h of hands) {
        const dx = b.x - h.x, dy = b.y - h.y, d = Math.hypot(dx, dy);
        if (d < h.r && d > 1) {
          const q = 1 - d / h.r;
          // drag along with the hand + swirl around it
          b.vx += (h.vx * 0.9 - b.vx) * q * dt * 4 + (-dy / d) * q * 520 * dt;
          b.vy += (h.vy * 0.9 - b.vy) * q * dt * 4 + (dx / d) * q * 520 * dt;
        }
      }
      b.vx *= 1 - dt * 0.9; b.vy *= 1 - dt * 0.9;
      b.vx += Math.sin(b.y * 0.01 + this.time * 0.5) * 6 * dt;
      b.vy += Math.cos(b.x * 0.01 + this.time * 0.4) * 6 * dt;
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (b.t > b.life || b.x < -20 || b.x > W + 20 || b.y < -20 || b.y > H + 20) {
        b.popped = true;
      }
    }
    for (let i = this.bubbles.length - 1; i >= 0; i--) if (this.bubbles[i].popped) {
      const b = this.bubbles[i];
      if (b.r > 6 && this.glint.length < 40) this.glint.push({ x: b.x, y: b.y, t: 0 });
      if (this.bubbles.length > 520) this.bubbles.splice(i, 1); else this.bubbles[i] = this.newBubble();
    }
    for (const g of this.glint) g.t += dt;
    this.glint = this.glint.filter((g) => g.t < 0.35);

    // formations
    if (this.form) { this.form.t += dt; if (this.form.t > 6.5) this.endFormation(); }
    else { this.formIn -= dt; if (this.formIn <= 0) { this.formIn = rand(30, 45); this.startFormation(); } }

    // music
    if (beat.onBeat && beat.music) {
      this.fizzBurst(rand(200, W - 200), rand(150, H - 150), 20 + (beat.bass * 40 | 0), 200 + beat.bass * 250);
      for (const c of this.app.cups.cups) this.fizzBurst(c.x * W, c.y * H, 14, 180);
    }
    if (beat.drop) this.allCannons();

    // idle cannons
    this.cannonIn -= dt;
    if (this.cannonIn <= 0) {
      this.cannonIn = beat.music ? rand(30, 50) : rand(14, 24);
      const corners = [[0, 0], [W, 0], [0, H], [W, H]];
      const [x, y] = corners[(Math.random() * 4) | 0];
      this.cannon(x, y, 90);
    }

    // confetti physics
    for (const p of this.conf) {
      p.age += dt;
      if (p.landed) {
        for (const h of hands) {
          const dx = p.x - h.x, dy = p.y - h.y, d = Math.hypot(dx, dy);
          if (d < 110 && d > 1) { const q = 1 - d / 110; p.x += (dx / d) * q * 500 * dt + h.vx * q * dt * 0.5; p.y += (dy / d) * q * 500 * dt + h.vy * q * dt * 0.5; p.rz += q * dt * 3; }
        }
        continue;
      }
      const drag = 1 - dt * 1.5;
      p.vx *= drag; p.vy *= drag;
      p.vz = p.vz * (1 - dt * 1.6) - 520 * dt;
      p.vz = Math.max(p.vz, -170); // flutter: terminal velocity
      p.x += (p.vx + Math.sin(p.age * 3 + p.rz) * 30) * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.rx += p.sx * dt; p.ry += p.sy * dt; p.rz += p.sz * dt;
      if (p.z <= 0) { p.z = 0; p.landed = true; p.rx = Math.random() < 0.5 ? 0 : Math.PI; p.ry = rand(-0.5, 0.5); }
    }
    this.conf = this.conf.filter((p) => p.x > -40 && p.x < W + 40 && p.y > -40 && p.y < H + 40);
    if (this.conf.length > 750) this.conf.splice(0, this.conf.length - 750);

    for (const s of this.streamers) {
      s.age += dt;
      if (s.landed) continue;
      s.vx *= 1 - dt * 1.8; s.vy *= 1 - dt * 1.8;
      s.vz = Math.max(s.vz * (1 - dt * 1.4) - 480 * dt, -220);
      s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
      s.ph += s.spin * dt;
      if (s.z <= 0) { s.z = 0; s.landed = true; }
    }

    // cups: clink when two are close
    const cups = this.app.cups.cups;
    for (let i = 0; i < cups.length; i++) for (let j = i + 1; j < cups.length; j++) {
      const a = cups[i], b = cups[j];
      const d = Math.hypot((a.x - b.x) * W, (a.y - b.y) * H);
      const key = `${a.id}:${b.id}`;
      const last = this.clinks.get(key) ?? -9;
      if (d < 280 && this.time - last > 3) {
        this.clinks.set(key, this.time);
        const mx = (a.x + b.x) / 2 * W, my = (a.y + b.y) / 2 * H;
        this.fx.burst(mx, my, { count: 70, color: '255,225,140', speed: 420, size: 22, life: 1.1 });
        this.fx.ring(mx, my, { color: '255,230,160', radius: 260, width: 8 });
        this.fizzBurst(mx, my, 40, 300);
        this.cheers.push({ x: clamp(mx, 300, W - 300), y: my, t: 0 });
        sfx.play('clink', { x: mx / W, vol: 0.8, pitch: 1.3 });
        setTimeout(() => sfx.play('sparkle', { x: mx / W, vol: 0.45 }), 120);
        this.app.backdrop?.splash(mx / W, my / H, 1, 2);
      }
    }
    for (const c of this.cheers) c.t += dt;
    this.cheers = this.cheers.filter((c) => c.t < 2);
    this.fx.update(dt);
  }

  allCannons() {
    const { W, H } = this;
    for (const [x, y] of [[0, 0], [W, 0], [0, H], [W, H], [0, H / 2], [W, H / 2]]) this.cannon(x, y, 80);
  }

  onEvent(name, e) {
    if (name === 'cupAdded') { this.fizzBurst(e.x * this.W, e.y * this.H, 40, 260); sfx.play('pop', { x: e.x, vol: 0.5 }); }
    if (name === 'bounce') this.allCannons();
  }

  // ------------------------------------------------------------------ render
  proj(x, y, z) {
    const s = F / (F - z), cx = this.W / 2, cy = this.H / 2;
    return [cx + (x - cx) * s, cy + (y - cy) * s, s];
  }

  render(ctx) {
    const { W, H } = this;
    const beat = this.clock;
    // landed streamers and confetti first (they're on the table)
    for (const s of this.streamers) if (s.landed) this.drawStreamer(ctx, s);
    for (const p of this.conf) if (p.landed) this.drawConf(ctx, p);

    // fizz
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const spr = glowSprite('255,225,150', 32), sprW = glowSprite('255,250,235', 32);
    const pulse = 1 + beat.bass * 0.5;
    for (const b of this.bubbles) {
      const k = b.tgt ? 1 : Math.min(1, b.t * 2) * Math.min(1, (b.life - b.t) * 2);
      if (k <= 0) continue;
      const r = b.r * (b.tgt ? 1.3 : 1) * pulse;
      ctx.globalAlpha = 0.95 * k;
      ctx.drawImage(b.tgt ? sprW : spr, b.x - r * 2.4, b.y - r * 2.4, r * 4.8, r * 4.8);
    }
    // gold glitter twinkling across the surface
    for (let k = 0; k < 46; k++) {
      const gx = ((k * 397.3 + this.time * (8 + k % 5)) % (W + 80)) - 40, gy = (k * 211.7 + Math.sin(this.time * 0.3 + k) * 40) % H;
      const tw = Math.max(0, Math.sin(this.time * (1.5 + (k % 7) * 0.4) + k * 1.7));
      const s = (14 + (k % 4) * 6) * tw * (1 + beat.bass * 0.8);
      if (s < 2) continue;
      ctx.globalAlpha = tw;
      ctx.fillStyle = 'rgb(255,230,160)';
      ctx.fillRect(gx - s, gy - 1, s * 2, 2);
      ctx.fillRect(gx - 1, gy - s, 2, s * 2);
      ctx.drawImage(sprW, gx - s * 0.5, gy - s * 0.5, s, s);
    }
    ctx.restore();
    // rings on the bigger bubbles
    ctx.save();
    ctx.strokeStyle = 'rgba(255,240,200,0.55)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (const b of this.bubbles) if (b.r > 6 && !b.tgt) { ctx.moveTo(b.x + b.r, b.y); ctx.arc(b.x, b.y, b.r, 0, TAU); }
    ctx.stroke();
    for (const g of this.glint) {
      ctx.globalAlpha = 1 - g.t / 0.35;
      ctx.beginPath(); ctx.arc(g.x, g.y, 8 + g.t * 60, 0, TAU); ctx.stroke();
    }
    ctx.restore();

    // glasses
    for (const c of this.app.cups.cups) this.drawGlass(ctx, c.x * W, c.y * H);

    // airborne confetti and streamers (sorted low to high)
    const air = this.conf.filter((p) => !p.landed).sort((a, b) => a.z - b.z);
    for (const p of air) this.drawConf(ctx, p);
    for (const s of this.streamers) if (!s.landed) this.drawStreamer(ctx, s);

    this.renderBottles(ctx);
    this.fx.render(ctx);
    for (const c of this.cheers) {
      const a = Math.min(1, c.t * 4) * Math.min(1, (2 - c.t) * 2), sc = 1 + Math.min(1, c.t * 3) * 0.2;
      haloTextBoth(ctx, 'CHEERS!', c.x, c.y, 120, { font: `900 ${52 * sc | 0}px Georgia, serif`, color: '#ffe28a', alpha: a, width: 12 });
    }
    if (this.idle > 6 && !this.form && !this.cheers.length) {
      const a = Math.min(1, (this.idle - 6) / 2) * (0.55 + 0.3 * Math.sin(this.time * 1.7));
      haloTextBoth(ctx, 'HOLD A HAND OVER THE TABLE · TOUCH TO POP & POUR', W / 2, H / 2, 370, { font: 'bold 40px Georgia, serif', color: '#ffe7a8', alpha: a });
      haloTextBoth(ctx, 'bring two drinks together to clink', W / 2, H / 2, 322, { font: '600 28px system-ui, sans-serif', color: '#fff2d6', alpha: a * 0.9 });
    }
  }

  renderBottles(ctx) {
    // flying / resting corks with their shadows
    for (const c of this.corks) {
      const [x, y, s] = this.proj(c.x, c.y, c.z);
      const a = clamp(9 - c.t, 0, 1);
      ctx.save();
      ctx.globalAlpha = a * 0.5;
      ctx.drawImage(glowSprite('0,0,0', 64), c.x + c.z * 0.15 - 20, c.y + c.z * 0.2 - 16, 40, 32);
      ctx.globalAlpha = a;
      ctx.translate(x, y);
      ctx.rotate(c.rot);
      const w = 30 * s, l = 40 * s * (0.6 + 0.4 * Math.abs(Math.sin(c.rot * 0.7)));
      ctx.fillStyle = '#b98a52';
      ctx.beginPath(); ctx.ellipse(0, 0, w / 2, l / 2, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#e1b57a';
      ctx.beginPath(); ctx.ellipse(-w * 0.1, -l * 0.1, w * 0.3, l * 0.3, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#d4af37'; ctx.lineWidth = 3 * s;
      ctx.beginPath(); ctx.ellipse(0, 0, w / 2, l / 2, 0, 0, TAU); ctx.stroke();
      ctx.restore();
    }
    // the bottles in the hands
    for (const h of [...this.hands.list, ...this.hands.fading]) {
      const st = this.pours.get(h.id) || { popped: false, shake: 0, pour: 0 };
      const a = clamp(Math.max(h.hover, h.press), 0, 1);
      if (a < 0.02) continue;
      const r = rotOf(h), t = this.time;
      const tremble = st.shake * st.shake * 0.07 * Math.sin(t * 47) + Math.sin(t * 2.2 + h.id) * 0.04 * h.hover;
      const tilt = 1 + st.pour * 0.18; // a pouring bottle tips over: it looks longer from above
      ctx.save();
      ctx.globalAlpha = a;
      // shadow on the table (light from the upper left)
      ctx.save();
      ctx.translate(h.x + 26, h.y + 30);
      ctx.rotate(r + tremble);
      ctx.globalAlpha = a * 0.35;
      ctx.drawImage(glowSprite('0,0,0', 64), -55, -150 * tilt, 110, 210 * tilt);
      ctx.restore();
      ctx.translate(h.x, h.y);
      ctx.rotate(r + tremble);
      ctx.scale(1, tilt);
      const B = this.bottle;
      ctx.drawImage(B, -B.width / 2, -NECK - 10, B.width, B.height);
      // the cork + cage until it pops, then the open neck with foam
      ctx.scale(1, 1 / tilt);
      const ny = (-NECK - 2) * tilt;
      if (!st.popped) {
        const bulge = 1 + st.shake * 0.25 + Math.sin(t * 30) * st.shake * 0.05;
        ctx.fillStyle = '#c89a5e';
        ctx.beginPath(); ctx.ellipse(0, ny - 4 * bulge, 14 * bulge, 12 * bulge, 0, 0, TAU); ctx.fill();
        ctx.strokeStyle = '#e8d9a8'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(-12, ny - 4); ctx.lineTo(12, ny - 4); ctx.moveTo(0, ny - 15); ctx.lineTo(0, ny + 6); ctx.stroke();
      } else {
        ctx.fillStyle = '#1a2a16';
        ctx.beginPath(); ctx.ellipse(0, ny, 10, 9, 0, 0, TAU); ctx.fill();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = a * (0.4 + st.pour * 0.6);
        ctx.drawImage(glowSprite('255,235,170', 64), -34, ny - 34, 68, 68);
      }
      ctx.restore();
    }
  }

  drawConf(ctx, p) {
    const [x, y, s] = this.proj(p.x, p.y, p.z);
    const cx = Math.cos(p.rx), cy = Math.cos(p.ry);
    const face = cx * cy;
    const shade = face >= 0 ? 0.55 + 0.45 * Math.abs(face) : 0.3 + 0.2 * Math.abs(face);
    const [r, g, b] = p.c;
    const glint = Math.abs(face) > 0.93 ? 70 : 0;
    const a = p.landed ? clamp(1 - (p.age - 40) / 10, 0, 1) : 1;
    if (a <= 0) return;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.translate(x, y);
    ctx.rotate(p.rz);
    ctx.fillStyle = `rgb(${Math.min(255, r * shade + glint) | 0},${Math.min(255, g * shade + glint) | 0},${Math.min(255, b * shade + glint) | 0})`;
    const w = p.w * s * Math.max(0.08, Math.abs(cx)), h = p.h * s * Math.max(0.08, Math.abs(cy));
    if (p.landed) { ctx.fillStyle = `rgba(0,0,0,0.35)`; ctx.fillRect(-w / 2 + 2, -h / 2 + 3, w, h); ctx.fillStyle = `rgb(${r * 0.85 | 0},${g * 0.85 | 0},${b * 0.85 | 0})`; }
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.restore();
  }

  drawStreamer(ctx, s) {
    // a 3D helix trailing behind the head, projected; front-facing segments brighter
    const n = 26, seg = s.len / n, R = 22;
    const ax = Math.cos(s.dir), ay = Math.sin(s.dir);
    const nx = -ay, ny = ax;
    const [r, g, b] = s.c;
    const a = s.landed ? clamp(1 - (s.age - 40) / 10, 0, 1) : 1;
    if (a <= 0) return;
    let prev = null;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.lineCap = 'round';
    for (let i = 0; i <= n; i++) {
      const ph = s.ph + i * 0.7;
      const zc = s.landed ? 0 : Math.sin(ph) * R + i * 4;
      const px = s.x - ax * seg * i + nx * Math.cos(ph) * R, py = s.y - ay * seg * i + ny * Math.cos(ph) * R;
      const [x, y, sc] = this.proj(px, py, Math.max(0, s.z + zc));
      if (prev) {
        const lit = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(ph));
        ctx.strokeStyle = `rgb(${r * lit | 0},${g * lit | 0},${b * lit | 0})`;
        ctx.lineWidth = 7 * sc;
        ctx.beginPath(); ctx.moveTo(prev[0], prev[1]); ctx.lineTo(x, y); ctx.stroke();
      }
      prev = [x, y];
    }
    ctx.restore();
  }

  drawGlass(ctx, x, y) {
    const R = 74, t = this.time, beat = this.clock;
    ctx.save();
    ctx.drawImage(glowSprite('0,0,0', 64), x - R * 1.6, y - R * 1.6, R * 3.2, R * 3.2);
    ctx.drawImage(this.glass, x - R, y - R, R * 2, R * 2);
    // fizz inside the bowl
    ctx.beginPath(); ctx.arc(x, y, R * 0.78, 0, TAU); ctx.clip();
    ctx.globalCompositeOperation = 'lighter';
    for (let k = 0; k < 18; k++) {
      const a = k * 2.4 + t * 0.3, ph = (t * 0.7 + k * 0.137) % 1;
      const rr = R * 0.7 * Math.sqrt((k * 0.618) % 1);
      const bx = x + Math.cos(a) * rr, by = y + Math.sin(a) * rr;
      const s = 3 + ph * 6 + beat.bass * 4;
      ctx.globalAlpha = Math.sin(ph * Math.PI) * 0.9;
      ctx.drawImage(glowSprite('255,240,200', 32), bx - s, by - s, s * 2, s * 2);
    }
    ctx.restore();
  }
}

// A champagne bottle seen from above, tipped toward the table centre: dark glass body near the hand,
// shoulders, gold-foiled neck pointing to -y. Cached.
function makeBottle() {
  const w = 110, h = 260, c = canvas(w, h), g = c.getContext('2d'), m = w / 2;
  // neck tip at y=8, body from y=110 to 250
  g.beginPath();
  g.moveTo(m - 14, 8);
  g.lineTo(m + 14, 8);
  g.lineTo(m + 16, 70);
  g.bezierCurveTo(m + 18, 92, m + 44, 100, m + 44, 125);
  g.lineTo(m + 44, 238);
  g.quadraticCurveTo(m + 44, 254, m + 28, 254);
  g.lineTo(m - 28, 254);
  g.quadraticCurveTo(m - 44, 254, m - 44, 238);
  g.lineTo(m - 44, 125);
  g.bezierCurveTo(m - 44, 100, m - 18, 92, m - 16, 70);
  g.closePath();
  const glass = g.createLinearGradient(m - 44, 0, m + 44, 0);
  glass.addColorStop(0, '#0d2a17');
  glass.addColorStop(0.3, '#2f6a3e');
  glass.addColorStop(0.55, '#173d22');
  glass.addColorStop(1, '#07170c');
  g.fillStyle = glass;
  g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.6)';
  g.lineWidth = 2;
  g.stroke();
  // gold foil over the neck
  const foil = g.createLinearGradient(m - 16, 0, m + 16, 0);
  foil.addColorStop(0, '#8a6a1e');
  foil.addColorStop(0.35, '#ffe08a');
  foil.addColorStop(0.6, '#d4a93a');
  foil.addColorStop(1, '#6e5214');
  g.fillStyle = foil;
  g.beginPath();
  g.moveTo(m - 15, 6); g.lineTo(m + 15, 6); g.lineTo(m + 17, 78); g.lineTo(m - 17, 78); g.closePath();
  g.fill();
  g.strokeStyle = 'rgba(90,60,10,0.6)';
  g.lineWidth = 1.5;
  for (let y = 18; y < 76; y += 9) { g.beginPath(); g.moveTo(m - 15, y); g.lineTo(m + 15, y + 3); g.stroke(); }
  // label: cream with a gold border and star
  g.fillStyle = '#f3ead2';
  g.fillRect(m - 36, 150, 72, 62);
  g.strokeStyle = '#c9a23a'; g.lineWidth = 3;
  g.strokeRect(m - 32, 154, 64, 54);
  g.fillStyle = '#c9a23a';
  g.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? 7 : 16; g.lineTo(m + Math.cos(a) * rr, 181 + Math.sin(a) * rr); }
  g.closePath(); g.fill();
  // highlight down the glass
  g.strokeStyle = 'rgba(220,255,230,0.45)';
  g.lineWidth = 5; g.lineCap = 'round';
  g.beginPath(); g.moveTo(m - 26, 128); g.lineTo(m - 26, 240); g.stroke();
  g.beginPath(); g.moveTo(m - 7, 84); g.lineTo(m - 8, 104); g.stroke();
  return c;
}

// Top-down champagne coupe: crystal rim, golden liquid, highlights.
function makeGlass() {
  const s = 200, c = canvas(s, s), g = c.getContext('2d'), m = s / 2;
  const liq = g.createRadialGradient(m * 0.8, m * 0.8, 4, m, m, m * 0.8);
  liq.addColorStop(0, 'rgba(255,236,160,0.95)');
  liq.addColorStop(0.7, 'rgba(230,175,60,0.92)');
  liq.addColorStop(1, 'rgba(160,110,30,0.95)');
  g.fillStyle = liq;
  g.beginPath(); g.arc(m, m, m * 0.8, 0, TAU); g.fill();
  // crystal rim
  g.strokeStyle = 'rgba(255,255,255,0.85)';
  g.lineWidth = 5;
  g.beginPath(); g.arc(m, m, m * 0.9, 0, TAU); g.stroke();
  g.strokeStyle = 'rgba(200,220,255,0.35)';
  g.lineWidth = 12;
  g.beginPath(); g.arc(m, m, m * 0.84, 0, TAU); g.stroke();
  // highlights
  g.strokeStyle = 'rgba(255,255,255,0.9)';
  g.lineWidth = 6;
  g.lineCap = 'round';
  g.beginPath(); g.arc(m, m, m * 0.9, Math.PI * 1.05, Math.PI * 1.45); g.stroke();
  g.lineWidth = 3;
  g.beginPath(); g.arc(m, m, m * 0.6, Math.PI * 1.1, Math.PI * 1.35); g.stroke();
  // stem seen through the liquid
  g.fillStyle = 'rgba(255,250,230,0.5)';
  g.beginPath(); g.arc(m, m, m * 0.1, 0, TAU); g.fill();
  return c;
}
