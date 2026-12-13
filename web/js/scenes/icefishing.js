// ICE FISHING
// Clear black ice over a deep lake (ripple backdrop). Trout swim at different depths beneath the
// ice, rendered in 3D perspective: deep fish are smaller, bluer, blurrier and drift with parallax,
// shallow ones are sharp; their tails really bend as they swim. Touch the ice and nearby fish dart
// away. Cups cut fishing holes: fish gather and circle under them, the bobber twitches, and every so
// often a fish bites and LEAPS out of the hole in a full 3D arc with a splash. Bubbles rise from the
// deep and get trapped under the ice. Music: fish swim to the beat, bubbles burst on beats, and a
// drop sends the school into a whirl and fish leaping from every hole.

import { Sparkles, clamp, rand, textBothSides, loadImage } from '../fx.js';
import { sfx } from '../sfx.js';
import { proj, beatOf, makeCanvas, shadowSprite, sphereSprite } from './xmas-common.js';

const N_FISH = 15;
const HOLE_R = 112;

export default class IceFishingScene {
  static id = 'icefishing';
  static cupArt = true;
  static title = 'Ice Fishing';
  static kind = 'ambient';
  static backdrop = { image: 'bg-icefish.jpg', fx: 'ripple', refract: 0.75, snow: 0.22, veil: 0.32, atmos: [0.12, 0.22, 0.3], edgeFrost: 0.75, dim: 0.9 };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.ownSounds = true;
    this.img = loadImage('fish.png');
    this.variants = null;
    this.fx = new Sparkles();
    this.reset();
  }

  reset() {
    this.time = 0;
    this.idle = 0;
    this.fish = Array.from({ length: N_FISH }, (_, i) => new Fish(this, i));
    this.holes = new Map();
    this.bubbles = [];
    this.trapped = [];
    this.cool = {};
    this.whirl = 0;
  }

  _sound(name, x, opts, cool) {
    if ((this.cool[name] || 0) > this.time) return;
    this.cool[name] = this.time + cool;
    sfx.play(name, { x, ...opts });
  }

  // Three looks for three depths: sharp, slightly soft + cool, deep (blurred, blue, dark).
  _makeVariants() {
    const img = this.img, S = 200;
    const mk = (blur, tint, a) => {
      const c = makeCanvas(S, S), g = c.getContext('2d');
      g.filter = blur ? `blur(${blur}px)` : 'none';
      g.drawImage(img, 10, 10, S - 20, S - 20);
      g.filter = 'none';
      if (tint) {
        g.globalCompositeOperation = 'source-atop';
        g.fillStyle = tint;
        g.globalAlpha = a;
        g.fillRect(0, 0, S, S);
      }
      return c;
    };
    this.variants = [mk(0, 'rgb(60,120,140)', 0.14), mk(1.5, 'rgb(40,90,110)', 0.35), mk(4, 'rgb(15,45,70)', 0.6)];
    this.leapImg = mk(0, null, 0);
  }

  update(dt, field) {
    this.time += dt;
    const { W, H } = this, beat = beatOf(this.app);
    if (!this.variants && this.img.ready) this._makeVariants();
    const touches = field.touches.map((t) => ({ x: t.x * W, y: t.y * H }));
    this.idle = touches.length ? 0 : this.idle + dt;

    for (const t of touches) {
      // a new touch: frosty ring + the nearby fish bolt
      if (!this._prev || !this._prev.some((p) => Math.hypot(p.x - t.x, p.y - t.y) < 120)) {
        this.fx.ring(t.x, t.y, { color: '200,240,255', radius: 200, life: 0.8, width: 6 });
        this._sound('ice', t.x / W, { vol: 0.4 }, 0.25);
      }
    }
    this._prev = touches;

    if (beat.onBeat) {
      for (let k = 0; k < 3 + beat.bass * 6; k++) {
        const f = this.fish[Math.floor(Math.random() * this.fish.length)];
        this._bubble(f.x, f.y, f.z + 20, 3);
      }
      for (const b of this.trapped) b.pop = true;
    }
    if (beat.drop) {
      this.whirl = 4;
      for (const h of this.holes.values()) h.bite = 0.01;
      this._sound('splash', 0.5, { vol: 0.6, pitch: 0.8 }, 0.5);
    }
    this.whirl = Math.max(0, this.whirl - dt);

    for (const f of this.fish) f.update(dt, touches, beat);

    // holes: bobber, bites
    for (const h of this.holes.values()) {
      h.grow = Math.min(1, h.grow + dt * 3);
      h.bob += dt;
      h.dip = Math.max(0, h.dip - dt * 2);
      h.bite -= dt;
      if (h.bite <= 0) {
        h.bite = rand(7, 15);
        // nearest free fish takes the bait
        let best = null, bd = 900;
        for (const f of this.fish) { const d = Math.hypot(f.x - h.x, f.y - h.y); if (f.state === 'swim' && d < bd) { bd = d; best = f; } }
        if (best) best.goBite(h);
        h.dip = 1;
      }
      if (Math.random() < dt * 0.8) h.dip = Math.max(h.dip, 0.35); // nibbles
    }
    for (const c of this.app.cups.cups) { const h = this.holes.get(c.id); if (h) { h.x = c.x * W; h.y = c.y * H; } }

    // bubbles rise from the deep; under the ice they spread out and stay a while
    if (Math.random() < dt * 2.5) { const f = this.fish[Math.floor(Math.random() * this.fish.length)]; this._bubble(f.x, f.y, f.z + 20, 1); }
    for (const b of this.bubbles) {
      b.z += b.vz * dt;
      b.x += Math.sin(this.time * 3 + b.w) * 12 * dt;
      if (b.z >= -6) { b.dead = true; this.trapped.push({ x: b.x, y: b.y, r: b.r, life: rand(4, 9), pop: false, a: 0 }); }
    }
    this.bubbles = this.bubbles.filter((b) => !b.dead);
    for (const b of this.trapped) {
      b.a = Math.min(1, b.a + dt * 3);
      b.life -= dt;
      if (b.pop) { b.life = 0; this.fx.ring(b.x, b.y, { color: '220,250,255', radius: 40 + b.r * 3, life: 0.4, width: 3 }); }
      for (const t of touches) if (Math.hypot(t.x - b.x, t.y - b.y) < 90) b.pop = true;
    }
    this.trapped = this.trapped.filter((b) => b.life > 0);
    if (this.trapped.length > 90) this.trapped.splice(0, this.trapped.length - 90);
    this.fx.update(dt);
  }

  _bubble(x, y, z, n) {
    for (let i = 0; i < n; i++) this.bubbles.push({ x: x + rand(-15, 15), y: y + rand(-15, 15), z: Math.min(-40, z), vz: rand(120, 220), r: rand(4, 11), w: rand(0, 6) });
  }

  splash(x, y, big = 1) {
    this.app.backdrop.splash(x / this.W, y / this.H, 1.5 * big, 1.8 * big);
    this.fx.burst(x, y, { count: Math.round(40 * big), color: '210,240,255', speed: 380 * big, size: 20, life: 0.9 });
    this.fx.ring(x, y, { color: '210,240,255', radius: 180 * big, life: 0.8, width: 8 });
    this._sound('splash', x / this.W, { vol: 0.55 }, 0.15);
  }

  onEvent(name, e) {
    const { W, H } = this, x = (e.x ?? 0.5) * W, y = (e.y ?? 0.5) * H;
    if (name === 'cupAdded') {
      const rim = Array.from({ length: 22 }, () => rand(0.9, 1.12));
      const chips = Array.from({ length: 16 }, () => ({ a: rand(0, 6.28), r: rand(1.1, 1.6), s: rand(5, 13) }));
      this.holes.set(e.id, { x, y, grow: 0, bob: rand(0, 6), dip: 0, bite: rand(3, 7), rim, chips, ba: rand(0, 6.28) });
      this.fx.burst(x, y, { count: 50, color: '230,248,255', speed: 300, size: 18, life: 0.8 });
      sfx.play('ice', { x: e.x, vol: 0.6, pitch: 0.7 });
    } else if (name === 'cupRemoved') {
      this.holes.delete(e.id);
      this.splash(x, y, 0.8);
    } else if (name === 'bounce') {
      this.splash(x, y, 0.7);
      for (const f of this.fish) f.scare(x, y, 400);
    }
  }

  render(ctx) {
    const { W, H } = this;
    // deep first; leaping fish are drawn after the ice details
    const sorted = [...this.fish].sort((a, b) => a.z - b.z);
    for (const b of this.bubbles) this._renderBubble(ctx, b);
    for (const f of sorted) if (f.state !== 'leap') f.render(ctx, W, H);
    // bubbles trapped under the ice
    ctx.save();
    for (const b of this.trapped) {
      ctx.globalAlpha = b.a * clamp(b.life, 0, 1) * 0.8;
      ctx.strokeStyle = 'rgba(225,245,255,0.9)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r * 1.6, 0, 6.283);
      ctx.stroke();
      ctx.fillStyle = 'rgba(200,235,255,0.25)';
      ctx.fill();
    }
    ctx.restore();
    for (const h of this.holes.values()) this._renderHole(ctx, h);
    for (const f of sorted) if (f.state === 'leap') f.render(ctx, W, H);
    this.fx.render(ctx);

    if (this.idle > 6 && this.time > 3) {
      const a = clamp((this.idle - 6) / 1.5, 0, 1) * (0.8 + 0.2 * Math.sin(this.time * 2));
      ctx.save();
      ctx.globalAlpha = a;
      const msg = Math.floor(this.time / 7) % 2 ? 'SET A CUP DOWN TO CUT A FISHING HOLE' : 'TOUCH THE ICE · WATCH THE FISH DART AWAY';
      textBothSides(ctx, msg, W / 2, H / 2, 372, { font: '700 32px system-ui, sans-serif', color: '#eaf8ff', glow: 'rgba(0,20,40,0.95)' });
      ctx.restore();
    }
  }

  _renderBubble(ctx, b) {
    const [x, y, k] = proj(this.W, this.H, b.x, b.y, b.z);
    ctx.save();
    ctx.globalAlpha = 0.25 + 0.5 * (1 + b.z / 600);
    ctx.strokeStyle = '#d8f4ff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, b.r * k, 0, 6.283);
    ctx.stroke();
    ctx.restore();
  }

  _renderHole(ctx, h) {
    const { W, H } = this, R = HOLE_R * h.grow;
    if (R < 2) return;
    ctx.save();
    // ice shavings piled around the hole
    for (const c of h.chips) {
      ctx.fillStyle = 'rgba(235,248,255,0.9)';
      ctx.beginPath();
      ctx.arc(h.x + Math.cos(c.a) * R * c.r, h.y + Math.sin(c.a) * R * c.r, c.s, 0, 6.283);
      ctx.fill();
    }
    // the cut: jagged rim
    const rimPath = new Path2D();
    h.rim.forEach((m, i) => {
      const a = (i / h.rim.length) * 6.283, px = h.x + Math.cos(a) * R * m, py = h.y + Math.sin(a) * R * m;
      i ? rimPath.lineTo(px, py) : rimPath.moveTo(px, py);
    });
    rimPath.closePath();
    ctx.lineWidth = 16;
    ctx.strokeStyle = 'rgba(240,250,255,0.95)';
    ctx.stroke(rimPath);
    ctx.save();
    ctx.clip(rimPath);
    // ice wall going down (the water sits 40px below, pulled toward the table centre)
    ctx.fillStyle = '#4b8aa0';
    ctx.fill(rimPath);
    const [wx, wy, wk] = proj(W, H, h.x, h.y, -60);
    const grd = ctx.createRadialGradient(wx, wy, 0, wx, wy, R * wk);
    grd.addColorStop(0, '#04161f');
    grd.addColorStop(0.75, '#0a3242');
    grd.addColorStop(1, '#1d5a70');
    ctx.fillStyle = grd;
    ctx.beginPath();
    ctx.arc(wx, wy, R * wk * 0.96, 0, 6.283);
    ctx.fill();
    // slush and the bobber
    const bob = Math.sin(h.bob * 2.4) * 3 - h.dip * 10;
    const bx = wx + Math.cos(h.ba) * R * 0.66, by = wy + Math.sin(h.ba) * R * 0.66;
    ctx.strokeStyle = `rgba(200,240,255,${0.35 + h.dip * 0.5})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(bx, by, 16 + (h.bob * 30) % 26, 0, 6.283);
    ctx.stroke();
    ctx.restore();
    const s = 26 * (1 - h.dip * 0.4);
    ctx.drawImage(sphereSprite([230, 40, 40], 64, 0.7), bx - s / 2, by - s / 2 + bob * 0.3, s, s);
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(bx, by + bob * 0.3, s * 0.2, 0, 6.283);
    ctx.fill();
    ctx.restore();
  }
}

// ------------------------------------------------------------------ fish

class Fish {
  constructor(scene, i) {
    this.s = scene;
    const { W, H } = scene;
    this.x = rand(150, W - 150);
    this.y = rand(150, H - 150);
    this.depth = i < 5 ? rand(0.05, 0.3) : i < 10 ? rand(0.3, 0.6) : rand(0.6, 1);
    this.z = -60 - this.depth * 600;
    this.heading = rand(0, 6.28);
    this.base = rand(60, 95);
    this.speed = this.base;
    this.size = rand(205, 265);
    this.phase = rand(0, 6);
    this.state = 'swim';
    this.fear = 0;
    this.hole = null;
    this.orbit = Math.random() < 0.5 ? 1 : -1;
  }

  scare(x, y, r) {
    const dx = this.x - x, dy = this.y - y, d = Math.hypot(dx, dy) || 1;
    if (d > r || this.state === 'leap') return;
    this.heading = Math.atan2(dy, dx) + rand(-0.4, 0.4);
    this.fear = 1;
    if (this.state === 'bite') this.state = 'swim';
  }

  goBite(h) { this.state = 'bite'; this.target = h; }

  update(dt, touches, beat) {
    const s = this.s, { W, H } = s;
    this.fear = Math.max(0, this.fear - dt * 0.8);
    const tailHz = beat.count ? 0 : 1;
    this.phase += dt * (3 + this.speed / 25) * tailHz;
    if (beat.count) this.beatPhase = beat.phase;

    if (this.state === 'leap') {
      this.lt += dt / 1.3;
      const k = this.lt;
      this.x = this.lx + this.ldx * k;
      this.y = this.ly + this.ldy * k;
      this.z = -40 + Math.sin(k * Math.PI) * 340;
      this.pitch = Math.cos(k * Math.PI);
      if (k >= 1) {
        s.splash(this.x, this.y, 0.9);
        this.state = 'swim';
        this.z = -80;
        this.fear = 0.5;
      }
      return;
    }

    for (const t of touches) this.scare(t.x, t.y, 300 - this.depth * 120);

    let want = this.heading + Math.sin(s.time * 0.5 + this.phase * 0.1) * 0.6 * dt * 5;
    if (this.state === 'bite' && !Array.from(s.holes.values()).includes(this.target)) this.state = 'swim';
    if (this.state === 'bite' && this.target) {
      const h = this.target, dx = h.x - this.x, dy = h.y - this.y, d = Math.hypot(dx, dy);
      want = Math.atan2(dy, dx);
      this.z += (-50 - this.z) * dt * 1.5;
      if (d < 40) {
        // leap out through the hole
        this.state = 'leap';
        this.lt = 0;
        this.lx = this.x; this.ly = this.y;
        this.ldx = Math.cos(this.heading) * 190; this.ldy = Math.sin(this.heading) * 190;
        s.splash(this.x, this.y, 1);
        s._sound('chime', this.x / W, { vol: 0.35, pitch: 1.3 }, 0.3);
        return;
      }
    } else {
      // circle under the nearest hole
      let hole = null, bd = 700;
      for (const h of s.holes.values()) { const d = Math.hypot(h.x - this.x, h.y - this.y); if (d < bd) { bd = d; hole = h; } }
      if (hole && this.fear < 0.3) {
        const dx = this.x - hole.x, dy = this.y - hole.y, d = Math.hypot(dx, dy) || 1;
        const rr = 150 + this.depth * 90;
        want = Math.atan2(dy, dx) + this.orbit * (Math.PI / 2 + clamp((d - rr) / 200, -0.9, 0.9));
      }
      if (s.whirl > 0) {
        const dx = this.x - W / 2, dy = this.y - H / 2;
        want = Math.atan2(dy, dx) + Math.PI / 2 + clamp((Math.hypot(dx, dy * 1.8) - 330) / 300, -0.8, 0.8);
      }
      // edges + spacing
      let sx = Math.cos(want), sy = Math.sin(want);
      const m = 140;
      if (this.x < m) sx += 1.5; if (this.x > W - m) sx -= 1.5; if (this.y < m) sy += 1.5; if (this.y > H - m) sy -= 1.5;
      for (const o of s.fish) { if (o === this || Math.abs(o.depth - this.depth) > 0.25) continue; const dx = this.x - o.x, dy = this.y - o.y, d = Math.hypot(dx, dy) || 1; if (d < 110) { sx += (dx / d) * 0.6; sy += (dy / d) * 0.6; } }
      want = Math.atan2(sy, sx);
      this.z += (-60 - this.depth * 600 - this.z) * dt * 0.5;
    }
    let d = want - this.heading;
    while (d > Math.PI) d -= 6.283;
    while (d < -Math.PI) d += 6.283;
    this.heading += clamp(d, -2.4 * dt * (1 + this.fear * 2), 2.4 * dt * (1 + this.fear * 2));
    const pulse = beat.count ? 1 + Math.max(0, 1 - beat.phase * 3) * 0.8 : 1;
    this.speed = this.base * (1 + this.fear * 5) * pulse * (s.whirl > 0 ? 2 : 1);
    this.x += Math.cos(this.heading) * this.speed * dt;
    this.y += Math.sin(this.heading) * this.speed * dt;
  }

  render(ctx, W, H) {
    const v = this.s.variants, img = this.s.img;
    if (!img.ready) return;
    const leap = this.state === 'leap';
    const [x, y, k] = proj(W, H, this.x, this.y, this.z);
    const S = this.size * k;
    const vi = leap ? 0 : this.depth < 0.3 ? 0 : this.depth < 0.6 ? 1 : 2;
    const src = v ? (leap ? this.s.leapImg : v[vi]) : img;
    // the tail beats: either free-running or locked to the music
    const ph = this.beatPhase != null && this.s.app.music ? this.beatPhase * 6.283 * 2 : this.phase;
    const bend = Math.sin(ph) * (0.22 + this.fear * 0.2);
    if (leap) {
      // shadow on the ice below the jumping fish
      const sh = this.size * 0.8;
      ctx.drawImage(shadowSprite(), this.x - sh / 2 + this.z * 0.25, this.y - sh / 4 + this.z * 0.3, sh, sh / 2);
    }
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(this.heading + Math.PI / 2);
    if (leap) ctx.scale(1 - Math.abs(this.pitch) * 0.25, 1);
    ctx.globalAlpha = leap ? 1 : 0.9 - this.depth * 0.45;
    const sw = src.width, sh2 = src.height;
    // front half (head at the top of the sprite)
    ctx.drawImage(src, 0, 0, sw, sh2 * 0.5, -S / 2, -S / 2, S, S * 0.5);
    // back half bends at the middle
    ctx.rotate(bend);
    ctx.drawImage(src, 0, sh2 * 0.5 - 1, sw, sh2 * 0.5 + 1, -S / 2, -1, S, S * 0.5 + 1);
    ctx.restore();
  }
}
