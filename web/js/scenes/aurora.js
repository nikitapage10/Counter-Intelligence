// NORTHERN LIGHTS
// A night sky over the island: twinkling stars and big flowing aurora curtains (green, teal,
// violet) rippling slowly along the table, framed by snowy pine treelines on both long edges.
// Touch to place a bright star - stars placed in quick succession link up into a glowing
// constellation that lingers, then fades. Hovering hands make the aurora ripple and brighten.
// Shooting stars streak past now and then (more often when people play).
// Bounce: aurora flare + a burst of shooting stars. Cup lifted: a firework of stars.

import { Sparkles, clamp, rand, lerp, glowSprite } from '../fx.js';

const AS = 6; // aurora buffer downscale factor
const LINK_TIME = 3; // s: stars placed within this time join the same constellation
const LINGER = 10; // s a constellation stays after its last star
const FADE = 4; // s fade out
const STAR_TINTS = ['255,255,255', '200,235,255', '255,240,200', '210,255,235'];
const FIREWORK = ['255,90,90', '120,255,170', '255,220,110', '140,190,255', '230,140,255', '255,255,255'];

export default class AuroraScene {
  static id = 'aurora';
  static title = 'Northern Lights';
  static kind = 'ambient';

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
    for (let i = 3; i < this.aImg.data.length; i += 4) this.aImg.data[i] = 255;
    this.ribbons = [
      { y: 0.3, amp: 0.09, f1: 1.3, f2: 3.1, s1: 0.11, s2: -0.07, w: 0.05, dir: 1, ph: rand(0, 6), hue: 0 },
      { y: 0.52, amp: 0.12, f1: 0.9, f2: 2.3, s1: -0.08, s2: 0.12, w: 0.065, dir: -1, ph: rand(0, 6), hue: 1 },
      { y: 0.72, amp: 0.08, f1: 1.6, f2: 3.7, s1: 0.06, s2: 0.09, w: 0.045, dir: 1, ph: rand(0, 6), hue: 2 },
    ];
    this.cols = this.ribbons.map(() => ({ c: new Float32Array(this.aw), b: new Float32Array(this.aw) }));
    this.rays = new Float32Array(this.aw);

    this.sky = this._makeSky();
    this.trees = this._makeTrees();
    this.starsBg = Array.from({ length: 320 }, () => ({
      x: Math.random() * this.W, y: Math.random() * this.H,
      s: Math.pow(Math.random(), 3) * 9 + 3, ph: rand(0, 6.28), sp: rand(0.8, 3.2),
      tint: STAR_TINTS[(Math.random() * STAR_TINTS.length) | 0],
    }));
    this.reset();
  }

  reset() {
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

  // ------------------------------------------------------------------ static layers

  _makeSky() {
    const { W, H } = this;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');
    // deep blue-black, a touch lighter in the middle (symmetric for both sides)
    const grd = g.createLinearGradient(0, 0, 0, H);
    grd.addColorStop(0, '#02040b');
    grd.addColorStop(0.5, '#0a1430');
    grd.addColorStop(1, '#02040b');
    g.fillStyle = grd;
    g.fillRect(0, 0, W, H);
    // faint milky way band diagonally across
    g.save();
    g.translate(W / 2, H / 2);
    g.rotate(-0.25);
    for (let i = 0; i < 900; i++) {
      const x = rand(-W * 0.6, W * 0.6);
      const y = (Math.random() + Math.random() + Math.random() - 1.5) * 120;
      g.fillStyle = `rgba(190,205,255,${rand(0.05, 0.35)})`;
      g.fillRect(x, y, rand(1, 2.2), rand(1, 2.2));
    }
    const band = g.createLinearGradient(0, -170, 0, 170);
    band.addColorStop(0, 'rgba(90,110,190,0)');
    band.addColorStop(0.5, 'rgba(90,110,190,0.10)');
    band.addColorStop(1, 'rgba(90,110,190,0)');
    g.fillStyle = band;
    g.fillRect(-W, -170, W * 2, 340);
    g.restore();
    // tiny static stars
    for (let i = 0; i < 700; i++) {
      g.fillStyle = `rgba(220,230,255,${rand(0.1, 0.5)})`;
      g.fillRect(Math.random() * W, Math.random() * H, 1.5, 1.5);
    }
    return c;
  }

  // Snowy pine silhouettes along both long edges, pointing inwards so each side reads upright.
  _makeTrees() {
    const { W, H } = this;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');
    const edge = () => {
      // snow bank
      g.fillStyle = '#c9d9ec';
      g.beginPath();
      g.moveTo(0, H);
      for (let x = 0; x <= W; x += 40) g.lineTo(x, H - 26 - Math.sin(x * 0.006) * 10 - Math.sin(x * 0.021) * 5);
      g.lineTo(W, H);
      g.fill();
      // trees, back row (smaller, bluish) then front row
      for (const row of [0, 1]) {
        let x = rand(-20, 20);
        while (x < W + 40) {
          const h = row ? rand(80, 150) : rand(60, 105);
          if (!(row && Math.random() < 0.18)) drawTree(g, x, H - (row ? 14 : 24), h, row ? '#03060d' : '#0b1526');
          x += row ? rand(38, 85) : rand(24, 50);
        }
      }
      // front snow lip
      g.fillStyle = '#e4eef9';
      g.beginPath();
      g.moveTo(0, H);
      for (let x = 0; x <= W; x += 30) g.lineTo(x, H - 10 - Math.sin(x * 0.013 + 1) * 4);
      g.lineTo(W, H);
      g.fill();
    };
    edge();
    g.save();
    g.translate(W, H);
    g.rotate(Math.PI);
    edge();
    g.restore();
    return c;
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
        this._placeStar(x, y);
      } else if (Math.hypot(best.sx - x, best.sy - y) > 170 && this.time - best.st > 0.25) {
        best.sx = x; best.sy = y; best.st = this.time;
        this._placeStar(x, y);
      }
      best.x = x; best.y = y;
      next.push(best);
    }
    this.tracks = next;
  }

  _placeStar(x, y) {
    let con = this.constellations[this.constellations.length - 1];
    const fresh = con && this.time - this.lastStarT < LINK_TIME && con.stars.length < 14 &&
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
    if (near && nd > 30) con.links.push({ a: near, b: star, t: this.time });
    con.stars.push(star);
    con.last = this.time;
    this.lastStarT = this.time;
    this.activity = Math.min(4, this.activity + 0.6);
    this.fx.burst(x, y, { count: 16, color: star.tint, speed: 240, size: 16, life: 0.7 });
    this.fx.ring(x, y, { radius: 110, life: 0.6, width: 5, color: '190,240,255' });
    this.ripples.push({ x, y, t: 0, k: 0.6 });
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
        d[o] = (400 * R) / (R + 320);
        d[o + 1] = (400 * G) / (G + 320);
        d[o + 2] = (400 * B) / (B + 320);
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
    this.flare = Math.max(this.flare, 0.6 * scale);
  }

  // ------------------------------------------------------------------ render

  render(ctx) {
    const { W, H, time } = this;
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(this.sky, 0, 0);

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
    ctx.restore();

    ctx.drawImage(this.trees, 0, 0);
    this.fx.render(ctx);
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

// A side-on pine silhouette standing at (x, baseY), height h, dusted with snow.
function drawTree(g, x, baseY, h, color) {
  const w = h * 0.42;
  g.fillStyle = color;
  g.fillRect(x - h * 0.03, baseY - h * 0.12, h * 0.06, h * 0.14);
  const tiers = 4;
  for (let i = 0; i < tiers; i++) {
    const t0 = i / tiers;
    const yb = baseY - h * 0.08 - t0 * h * 0.72;
    const yt = yb - h * 0.42;
    const ww = w * (1 - t0 * 0.7);
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(x - ww, yb);
    g.quadraticCurveTo(x - ww * 0.4, yb - h * 0.05, x, yt);
    g.quadraticCurveTo(x + ww * 0.4, yb - h * 0.05, x + ww, yb);
    g.quadraticCurveTo(x, yb - h * 0.06, x - ww, yb);
    g.fill();
    // snow lying along the bough
    const a = rand(0.15, 0.6);
    g.strokeStyle = 'rgba(215,230,250,0.7)';
    g.lineWidth = Math.max(1.5, h * 0.02);
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(x - ww * 0.88, yb - h * 0.01);
    g.quadraticCurveTo(x - ww * 0.4, yb - h * 0.06, x + ww * a * 0.5, yb - h * 0.05);
    g.stroke();
  }
}
