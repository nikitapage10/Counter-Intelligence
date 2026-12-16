// WINTER VILLAGE
// A photo-real alpine village on Christmas Eve (bg-village.jpg) under the 'lantern' effect: the
// town sleeps in blue moonlight and every hand is a warm light that wakes it up; cups glow like
// candles. Stylized life on top: villagers (some carrying lanterns) stroll the streets around the
// town tree, skaters loop the rink, chimneys puff smoke, windows twinkle, and the big tree wears
// code-drawn lights. HOVER: you hold a lit paper sky lantern and villagers gather to look at it;
// over the big tree its lights preview the next colour scheme. TOUCH: let the lantern go and it
// drifts up into the night; touch the big tree and its lights switch to that scheme. Villagers
// scatter from touches. Cups get a ring of fairy lights;
// lifting a cup (or a bounce) sets off fireworks over the town.

import { sfx } from '../sfx.js';
import { Sparkles, clamp, rand, glowSprite, groove } from '../fx.js';
import { Path, Presser, Fireworks, photoLights, drawCharacter, sprites, hueVariants } from './winter-common.js';
import { Hands } from './hands.js';

const COATS = ['#d32f2f', '#1976d2', '#388e3c', '#fbc02d', '#7b1fa2', '#f57c00', '#0097a7', '#c2185b', '#5d4037', '#eceff1'];
const WARM = '255,190,110';
const SCHEMES = [
  { name: 'classic', cols: ['255,70,70', '255,210,80', '90,230,120', '90,170,255', '240,120,255'], mode: 'twinkle' },
  { name: 'gold', cols: ['255,200,110', '255,235,170', '255,165,70'], mode: 'pulse' },
  { name: 'candy', cols: ['255,60,60', '255,255,255'], mode: 'chase' },
  { name: 'ice', cols: ['120,200,255', '210,240,255', '170,150,255'], mode: 'twinkle' },
  { name: 'holly', cols: ['255,60,60', '80,230,110', '255,215,120'], mode: 'chase' },
  { name: 'rainbow', cols: ['255,70,70', '255,160,60', '255,240,90', '90,230,120', '90,170,255', '200,120,255'], mode: 'wave' },
];

// Landmarks of bg-village.jpg in canvas px (the lantern effect does not move the photo).
const TREE = { x: 916, top: 212, base: 418, w: 62 }; // the town Christmas tree (a cone seen obliquely)
const RINK = { x: 1392, y: 405, rx: 215, ry: 72 };
const CAROL_FOCUS = [1010, 545];
const CAROLERS = [[960, 585], [990, 605], [1028, 607], [1060, 588]];
const SNOWMAN = [1095, 640];
const CHIMNEYS = [[378, 52], [545, 40], [418, 160], [463, 183], [500, 395], [243, 225], [1283, 592], [1648, 540],
  [1845, 382], [1350, 75], [1078, 40], [225, 742], [180, 915], [1765, 527]];

export default class VillageScene {
  static id = 'village';
  static cupArt = true;
  static title = 'Winter Village';
  static kind = 'ambient';
  static backdrop = { image: 'bg-village.jpg', fx: 'lantern', drift: false, night: 0.3, snow: 0.35, veil: 0.15, atmos: [0.05, 0.06, 0.12], edgeFrost: 0.4 };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.time = 0;
    this._buildPaths();
    this._buildTree();
    this.lights = photoLights('bg-village.jpg', this.W, this.H, { threshold: 0.55 });
    this.fx = new Sparkles();
    this.fw = new Fireworks();
    this.presser = new Presser(0.6);
    this.smokeSprite = glowSprite('215,222,240', 64);
    this.halo = makeHalo();
    this.paper = makeSkyLantern();
    this.img = sprites('villager', 'caroler', 'husky', 'snowman', 'skater-1', 'skater-2', 'skater-3');
    this.villagerImgs = hueVariants(this.img.villager, [0, 335, 22, 195, 160]);
    this.carolerImgs = hueVariants(this.img.caroler, [0, 0, 180, 0]);
    this.reset();
  }

  reset() {
    this.scheme = 0;
    this.treeFlash = 0;
    this.smoke = [];
    this.cupRings = new Map();
    this._ambientFw = rand(25, 45);
    this.chimneys = CHIMNEYS.map(([x, y]) => ({ x, y, t: rand(0, 1) }));
    this.villagers = Array.from({ length: 18 }, (_, i) => new Villager(this, i));
    this.notes = [];
    this._noteT = 0;
    this.hands = new Hands();
    this.sky = [];
    this.dog = { x: this.villagers[1].x, y: this.villagers[1].y, heading: 0, phase: 0 };
    this.skaters = Array.from({ length: 9 }, (_, i) => ({
      img: ['skater-1', 'skater-2', 'skater-3'][i % 3],
      a: rand(0, 6.28), r: rand(0.45, 0.88), v: rand(0.25, 0.4) * (i % 4 ? 1 : -1), wob: rand(0, 6),
      coat: COATS[(i * 3) % COATS.length], hat: COATS[(i * 7 + 2) % COATS.length], spin: 0,
    }));
  }

  // ------------------------------------------------------------------------------- layout

  // Walkways traced over the streets and squares of the photo.
  _buildPaths() {
    const ring = [];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ring.push([TREE.x + Math.cos(a) * 150, TREE.base + Math.sin(a) * 82]);
    }
    const P = (pts, loop) => new Path(pts, { loop });
    const R = (i) => ring[i];
    this.paths = [
      P(ring, true),
      P([R(0), [1080, 320], [1010, 230], [960, 130], [935, -40]]),
      P([R(3), [960, 570], [1005, 650], [975, 730], [950, 800], [1060, 880], [1150, 1030]]),
      P([R(5), [820, 540], [870, 620], [880, 700], [760, 728], [600, 712], [400, 682], [150, 640], [-40, 625]]),
      P([[600, 712], [565, 800], [540, 900], [540, 1030]]),
    ];
    const J = [R(0), R(3), R(5), [600, 712]];
    this.junctions = this.paths.map(() => []);
    for (const [jx, jy] of J) {
      const on = [];
      this.paths.forEach((p, i) => {
        const n = p.nearest(jx, jy);
        if (n.d < 14) on.push({ path: i, s: n.s });
      });
      for (const a of on) this.junctions[a.path].push({ s: a.s, links: on.filter((b) => b !== a) });
    }
  }

  // Bulbs spiralling round the photo's tree, plus a big round touch target over it.
  _buildTree() {
    const n = 80;
    this.bigTree = { x: TREE.x, y: (TREE.top + TREE.base) / 2 + 10, r: 125, shake: 0 };
    this.bigTree.lights = Array.from({ length: n }, (_, i) => {
      const k = Math.pow((i + 2) / (n + 2), 0.8); // 0 at the top .. 1 at the base
      const turn = i * 0.9;
      const hw = 6 + k * TREE.w;
      return { x: TREE.x + Math.sin(turn) * hw * 0.92, y: TREE.top + 14 + k * (TREE.base - TREE.top - 26), front: Math.cos(turn) > -0.3, i, ph: Math.random() * 6.28 };
    });
  }

  // ------------------------------------------------------------------------------- update

  update(dt, field) {
    this.time += dt;
    const { W, H } = this;
    this.hands.update(dt, field, W, H);
    const touches = field.touches.map((t) => ({ x: t.x * W, y: t.y * H }));
    const hovers = this.hands.list.filter((h) => h.state === 'hover');
    const bt = this.bigTree;
    for (const h of this.hands.list) {
      const ro = h.edgeRot ?? h.rot;
      h.ax = h.x + Math.sin(ro) * 70; h.ay = h.y - Math.cos(ro) * 70;
      h.onTree = (h.x - bt.x) ** 2 + (h.y - bt.y) ** 2 < bt.r * bt.r;
      const onRink = ((h.x - RINK.x) / RINK.rx) ** 2 + ((h.y - RINK.y) / RINK.ry) ** 2 < 1;
      if (h.tapped && !h.onTree && !onRink && this.sky.length < 14) {
        this.sky.push({ x: h.ax, y: h.ay, vx: rand(-14, 14) + h.vx * 0.05, vy: rand(-14, 14) + h.vy * 0.05, t: 0, life: rand(8, 11), rot: (h.edgeRot ?? h.rot), ph: rand(0, 6) });
        this.fx.burst(h.ax, h.ay, { count: 16, color: '255,210,140', speed: 160, size: 16, life: 0.8 });
        sfx.play('whoosh', { x: h.x / W, vol: 0.25, pitch: 1.5 });
      }
    }
    for (const L of this.sky) {
      L.t += dt;
      L.x += (L.vx + Math.sin(this.time * 0.6 + L.ph) * 10) * dt;
      L.y += (L.vy + Math.cos(this.time * 0.5 + L.ph) * 8) * dt;
    }
    this.sky = this.sky.filter((L) => L.t < L.life);

    this.presser.update(dt, [this.bigTree], touches, () => this._pressBigTree());
    // a soft sparkle when a hand lands on the village (rate-limited)
    this._sndT = (this._sndT || 0) - dt;
    if (touches.length > (this._nTouch || 0) && this._sndT <= 0) {
      this._sndT = 0.6;
      sfx.play('sparkle', { x: touches[touches.length - 1].x / W, vol: 0.3 });
    }
    this._nTouch = touches.length;

    for (const c of this.chimneys) {
      c.t -= dt;
      if (c.t <= 0) {
        c.t = rand(0.35, 0.6);
        this.smoke.push({ x: c.x, y: c.y, vx: rand(10, 22), vy: rand(-8, 2), age: 0, life: rand(3.5, 5), spin: rand(0, 6) });
      }
    }
    for (let i = this.smoke.length - 1; i >= 0; i--) {
      const p = this.smoke[i];
      p.age += dt;
      if (p.age > p.life) { this.smoke.splice(i, 1); continue; }
      p.x += (p.vx + Math.sin(this.time * 0.7 + p.spin) * 6) * dt;
      p.y += p.vy * dt;
    }
    this.bigTree.shake = Math.max(0, this.bigTree.shake - dt * 1.4);
    this.treeFlash = Math.max(0, this.treeFlash - dt * 1.2);

    for (const v of this.villagers) v.update(dt, touches, hovers, this.villagers);

    // the husky trots after its owner
    const owner = this.villagers[1], dog = this.dog;
    const tx = owner.x - Math.cos(owner.heading) * 34 + Math.cos(owner.heading + 1.6) * 16;
    const ty = owner.y - Math.sin(owner.heading) * 34 + Math.sin(owner.heading + 1.6) * 16;
    const dd = Math.hypot(tx - dog.x, ty - dog.y);
    if (dd > 3) {
      const st = Math.min(dd, Math.max(40, dd * 3) * dt);
      dog.x += ((tx - dog.x) / dd) * st;
      dog.y += ((ty - dog.y) / dd) * st;
      dog.heading = Math.atan2(ty - dog.y, tx - dog.x);
      dog.phase += st * 0.25;
    }
    // carolers sing: little notes drift up from the group
    this._noteT -= dt;
    if (this._noteT <= 0) {
      this._noteT = rand(0.35, 0.7);
      const c = CAROLERS[(Math.random() * CAROLERS.length) | 0];
      this.notes.push({ x: c[0], y: c[1], vx: rand(-15, 15), vy: rand(-45, -30), t: 0, life: rand(1.8, 2.6), ch: Math.random() < 0.5 ? '♪' : '♫' });
    }
    for (let i = this.notes.length - 1; i >= 0; i--) {
      const n = this.notes[i];
      n.t += dt;
      n.x += (n.vx + Math.sin(n.t * 4) * 12) * dt;
      n.y += n.vy * dt;
      if (n.t > n.life) this.notes.splice(i, 1);
    }

    // skaters loop the rink; a touch on the ice sends nearby skaters into a spin
    for (const s of this.skaters) {
      s.a += s.v * dt * (s.spin > 0 ? 0.3 : 1);
      s.spin = Math.max(0, s.spin - dt);
      s.x = RINK.x + Math.cos(s.a) * RINK.rx * s.r;
      s.y = RINK.y + Math.sin(s.a) * RINK.ry * s.r;
      for (const t of touches) {
        if (s.spin <= 0 && Math.hypot(s.x - t.x, s.y - t.y) < 90) {
          s.spin = 1.2;
          sfx.play('ice', { x: s.x / W, vol: 0.4 });
          this.fx.burst(s.x, s.y, { count: 10, color: '220,240,255', speed: 140, size: 12, life: 0.6 });
        }
      }
    }

    // the occasional firework over the village
    this._ambientFw -= dt;
    if (this._ambientFw <= 0) {
      this._ambientFw = rand(30, 55);
      const x = rand(300, W - 300), y = rand(200, H - 200);
      this._launch(x, y, 0);
      this._launch(x + rand(-200, 200), y + rand(-120, 120), 0.5);
    }

    // cups: track a twinkling ring of lights around each
    const cups = this.app.cups ? this.app.cups.cups : [];
    const seen = new Set();
    for (const cup of cups) {
      seen.add(cup.id);
      let r = this.cupRings.get(cup.id);
      if (!r) this.cupRings.set(cup.id, (r = { grow: 0, rot: Math.random() * 6 }));
      r.x = cup.x * W;
      r.y = cup.y * H;
      r.grow = Math.min(1, r.grow + dt * 1.5);
      r.rot += dt * 0.4;
    }
    for (const id of this.cupRings.keys()) if (!seen.has(id)) this.cupRings.delete(id);

    // pending firework flashes light up the town (backdrop splash when each shell bursts)
    for (let i = this._flashes?.length - 1; i >= 0; i--) {
      const f = this._flashes[i];
      f.t -= dt;
      if (f.t <= 0) {
        this.app.backdrop?.splash(f.x / W, f.y / H, 1.4, 3);
        sfx.play('boom', { x: f.x / W, vol: 0.35, pitch: 0.8 + Math.random() * 0.5 });
        this._flashes.splice(i, 1);
      }
    }
    this.fx.update(dt);
    this.fw.update(dt);
  }

  _launch(x, y, delay) {
    this.fw.launch(x, y, delay);
    (this._flashes ||= []).push({ x, y, t: delay });
  }

  _pressBigTree() {
    this.scheme = (this.scheme + 1) % SCHEMES.length;
    this.treeFlash = 1;
    this.bigTree.shake = 0.6;
    const { x, y } = this.bigTree;
    for (const c of SCHEMES[this.scheme].cols) this.fx.burst(x, y, { count: 22, color: c, speed: 420, size: 22, life: 1.3 });
    this.fx.ring(x, y, { color: '255,230,150', radius: 330, width: 12, life: 1 });
    this.fx.ring(x, y, { color: SCHEMES[this.scheme].cols[0], radius: 220, width: 8, life: 0.8 });
    this.app.backdrop?.splash(x / this.W, y / this.H, 1.6, 3);
    sfx.play('chime', { x: x / this.W, vol: 0.6, pitch: 0.8 + this.scheme * 0.08 });
  }

  onEvent(name, e) {
    const { W, H } = this;
    const x = (e.x ?? rand(0.25, 0.75)) * W, y = (e.y ?? rand(0.25, 0.75)) * H;
    if (name === 'cupAdded') {
      this.fx.ring(x, y, { color: WARM, radius: 140, width: 8 });
      this.fx.burst(x, y, { count: 40, color: '255,225,170', speed: 260, size: 20 });
    } else if (name === 'cupRemoved') {
      this._launch(x, y, 0);
      this._launch(x + rand(-160, 160), y + rand(-110, 110), 0.35);
      this._launch(x + rand(-220, 220), y + rand(-140, 140), 0.75);
    } else if (name === 'bounce') {
      for (let i = 0; i < 6; i++) this._launch(i === 0 ? x : rand(200, W - 200), i === 0 ? y : rand(150, H - 150), i * 0.28);
    }
  }

  // ------------------------------------------------------------------------------- render

  render(ctx) {
    const { time } = this;

    // the photo's own windows and string lights, twinkling softly through the night
    if (this.lights.canvas) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.5 + 0.06 * Math.sin(time * 1.3) + this.treeFlash * 0.25;
      ctx.drawImage(this.lights.canvas, 0, 0);
      ctx.restore();
    }

    // the big tree's glow on the square
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const sc = SCHEMES[this.scheme];
    ctx.globalAlpha = 0.3 + this.treeFlash * 0.6;
    ctx.drawImage(glowSprite(sc.cols[0], 128), TREE.x - 260, TREE.base - 300, 520, 520);
    ctx.restore();

    this._renderSkaters(ctx);
    this._renderCarolers(ctx);
    const d = this.dog;
    drawCharacter(ctx, this.img.husky, d.x, d.y, 34, d.heading, { bob: Math.abs(Math.sin(d.phase)), lean: Math.sin(d.phase) * 0.1, shadow: 0.6 });
    const sorted = [...this.villagers].sort((a, b) => a.y - b.y);
    for (const v of sorted) v.render(ctx);

    this._renderTreeLights(ctx);

    // chimney smoke (a faint dark underlay keeps it visible against snowy roofs)
    ctx.save();
    for (const p of this.smoke) {
      const k = p.age / p.life;
      const s = 22 + k * 110;
      ctx.globalAlpha = Math.min(1, k * 6) * (1 - k) * 0.6;
      ctx.drawImage(this.smokeSprite, p.x - s / 2, p.y - s / 2, s, s);
    }
    ctx.restore();

    this._renderCupRings(ctx);
    this._renderLanterns(ctx);
    this.fx.render(ctx);
    this.fw.render(ctx);
  }

  // Sky lanterns: the one each hovering hand holds (plus a preview of the next tree lights when the
  // hand is over the big tree), and released ones rising toward the viewer, swelling and fading.
  _renderLanterns(ctx) {
    const t = this.time, P = this.paper;
    const draw = (x, y, rot, sc, a, flick) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = a * 0.45;
      const g = 230 * sc * flick;
      ctx.drawImage(glowSprite(WARM, 64), -g / 2, -g / 2, g, g);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = a;
      ctx.drawImage(P, -P.width * sc / 2, -P.height * sc / 2, P.width * sc, P.height * sc);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = a * flick;
      ctx.drawImage(glowSprite('255,235,180', 32), -18 * sc, -18 * sc, 36 * sc, 36 * sc);
      ctx.restore();
    };
    for (const L of this.sky) {
      const k = L.t / L.life;
      draw(L.x, L.y, L.rot + Math.sin(t + L.ph) * 0.2, 1 + k * 1.6, Math.min(1, L.t * 3) * (k > 0.7 ? (1 - k) / 0.3 : 1), 0.85 + 0.15 * Math.sin(t * 11 + L.ph));
    }
    const sc = SCHEMES[(this.scheme + 1) % SCHEMES.length];
    for (const h of this.hands.list.concat(this.hands.fading)) {
      const a = h.hover;
      if (a < 0.03 || h.ax === undefined) continue;
      if (h.onTree) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const step = (t * 8) | 0;
        for (const L of this.bigTree.lights) {
          if ((L.i + step) % 3) continue;
          ctx.globalAlpha = a * 0.8;
          ctx.drawImage(glowSprite(sc.cols[L.i % sc.cols.length]), L.x - 16, L.y - 16, 32, 32);
        }
        ctx.restore();
      }
      draw(h.ax, h.ay, (h.edgeRot ?? h.rot) + Math.sin(t * 2 + h.id) * 0.1, 0.8, a, 0.85 + 0.15 * Math.sin(t * 13 + h.id));
    }
  }

  _renderCarolers(ctx) {
    const t = this.time;
    drawCharacter(ctx, this.img.snowman, SNOWMAN[0], SNOWMAN[1], 62, -Math.PI / 2 + 0.2, { shadow: 0.6 });
    CAROLERS.forEach(([x, y], i) => {
      const face = Math.atan2(CAROL_FOCUS[1] - y, CAROL_FOCUS[0] - x);
      const img = this.carolerImgs[i] || this.img.caroler;
      drawCharacter(ctx, img, x, y, 50, face, { lean: Math.sin(t * 2.4 + i * 0.9) * 0.07, bob: 0.5 + 0.5 * Math.sin(t * 4.8 + i), shadow: 0.6 });
    });
    ctx.save();
    ctx.font = 'bold 30px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(10,8,25,0.75)';
    for (const n of this.notes) {
      ctx.globalAlpha = Math.min(1, n.t * 3) * (1 - n.t / n.life);
      ctx.strokeText(n.ch, n.x, n.y);
      ctx.fillStyle = '#ffe6a6';
      ctx.fillText(n.ch, n.x, n.y);
    }
    ctx.restore();
  }

  _renderSkaters(ctx) {
    const t = this.time;
    for (const s of this.skaters) {
      const heading = s.a + (s.v > 0 ? Math.PI / 2 : -Math.PI / 2) + (s.spin > 0 ? s.spin * 14 : 0);
      if (drawCharacter(ctx, this.img[s.img], s.x, s.y, 46, heading, { lean: Math.sin(t * 2.5 + s.wob) * 0.18, shadow: 0.6 })) continue;
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.drawImage(this.halo, -18, -18, 36, 36);
      ctx.rotate(heading);
      ctx.scale(1.15, 1.15);
      const sw = Math.sin(t * 5 + s.wob) * 0.5;
      ctx.strokeStyle = s.coat;
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, -7);
      ctx.lineTo(-4 - sw * 4, -12);
      ctx.moveTo(0, 7);
      ctx.lineTo(-4 + sw * 4, 12);
      ctx.stroke();
      ctx.fillStyle = s.coat;
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.ellipse(0, 0, 6, 8.5, 0, 0, 6.28);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = s.hat;
      ctx.beginPath();
      ctx.arc(1, 0, 4.5, 0, 6.28);
      ctx.fill();
      ctx.restore();
    }
  }

  _lightColor(i, ph) {
    const sc = SCHEMES[this.scheme], t = this.time, n = sc.cols.length;
    // music mode: lights chase one step per beat, and flash on the beat
    if (groove.on) return [sc.cols[(i + groove.count) % n], 0.45 + 0.55 * Math.max(groove.bass, (i + groove.count) % 4 === 0 ? 0.8 : 0)];
    switch (sc.mode) {
      case 'chase': return [sc.cols[(i + Math.floor(t * 4)) % n], 0.75 + 0.25 * Math.sin(t * 8 + i)];
      case 'pulse': return [sc.cols[i % n], 0.55 + 0.45 * Math.sin(t * 2.2 + ph * 0.3)];
      case 'wave': return [sc.cols[Math.floor(i / 4 + t * 3) % n], 0.8 + 0.2 * Math.sin(t * 5 + ph)];
      default: return [sc.cols[i % n], 0.5 + 0.5 * Math.max(0, Math.sin(t * 3 + ph * 5))];
    }
  }

  _renderTreeLights(ctx) {
    const bt = this.bigTree, t = this.time;
    const ox = Math.sin(t * 40) * bt.shake * 5;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const L of bt.lights) {
      const [c, a] = this._lightColor(L.i, L.ph);
      const s = 30 + this.treeFlash * 22;
      ctx.globalAlpha = clamp(a * (L.front ? 0.55 : 0.25) + this.treeFlash * 0.4, 0, 1);
      ctx.drawImage(glowSprite(c), ox + L.x - s / 2, L.y - s / 2, s, s);
    }
    ctx.globalCompositeOperation = 'source-over';
    for (const L of bt.lights) {
      if (!L.front) continue;
      const [c, a] = this._lightColor(L.i, L.ph);
      ctx.globalAlpha = clamp(0.35 + a * 0.65 + this.treeFlash, 0, 1);
      ctx.fillStyle = `rgb(${c})`;
      ctx.beginPath();
      ctx.arc(ox + L.x, L.y, 4, 0, 6.28);
      ctx.fill();
    }
    // star on the tip
    const sx = TREE.x - 4 + ox, sy = TREE.top + 4;
    const pulse = 1 + Math.sin(t * 3) * 0.08 + this.treeFlash * 0.4;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.75;
    ctx.drawImage(glowSprite('255,225,140', 128), sx - 90 * pulse, sy - 90 * pulse, 180 * pulse, 180 * pulse);
    ctx.globalAlpha = 0.35;
    ctx.strokeStyle = 'rgba(255,235,170,1)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = t * 0.3 + (i / 8) * Math.PI * 2, len = (i % 2 ? 50 : 90) * pulse;
      ctx.moveTo(sx + Math.cos(a) * 22, sy + Math.sin(a) * 22);
      ctx.lineTo(sx + Math.cos(a) * len, sy + Math.sin(a) * len);
    }
    ctx.stroke();
    ctx.restore();
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(Math.sin(t * 0.8) * 0.15);
    ctx.fillStyle = '#ffd54f';
    ctx.strokeStyle = '#5a3a00';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 - Math.PI / 2, r = (i % 2 ? 9 : 22) * pulse;
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  _renderCupRings(ctx) {
    const t = this.time;
    ctx.save();
    for (const r of this.cupRings.values()) {
      const R = 95 * r.grow;
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 0.6 * r.grow;
      ctx.drawImage(this.halo, r.x - R * 1.3, r.y - R * 1.3, R * 2.6, R * 2.6);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.35 * r.grow;
      ctx.drawImage(glowSprite(WARM, 128), r.x - R * 2, r.y - R * 2, R * 4, R * 4);
      const n = 16;
      for (let i = 0; i < n; i++) {
        const a = r.rot + (i / n) * Math.PI * 2;
        ctx.globalAlpha = r.grow * (0.6 + 0.4 * Math.sin(t * 4 + i * 1.7));
        const c = SCHEMES[0].cols[i % 5];
        ctx.drawImage(glowSprite(c), r.x + Math.cos(a) * R - 13, r.y + Math.sin(a) * R - 13, 26, 26);
      }
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }
}

// A soft dark disc drawn under small figures so they read on any part of the photo.
function makeHalo() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(5,8,20,0.75)');
  grd.addColorStop(0.55, 'rgba(5,8,20,0.45)');
  grd.addColorStop(1, 'rgba(5,8,20,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  return c;
}

// ----------------------------------------------------------------------------------- villagers

class Villager {
  constructor(scene, i) {
    this.s = scene;
    this.pi = i % scene.paths.length;
    this.path = scene.paths[this.pi];
    this.sAt = Math.random() * this.path.total;
    this.dir = Math.random() < 0.5 ? 1 : -1;
    const p = this.path.at(this.sAt);
    this.x = p.x;
    this.y = p.y;
    this.heading = p.a;
    this.lane = rand(-11, 11);
    this.speed = rand(38, 58);
    this.coat = COATS[i % COATS.length];
    this.hat = COATS[(i * 3 + 4) % COATS.length];
    this.tophat = i % 7 === 3;
    this.variant = i;
    this.lantern = i % 5 === 0 || i % 5 === 3;
    this.kid = i % 6 === 5;
    this.phase = Math.random() * 6.28;
    this.state = 'walk';
    this.timer = 0;
    this.gatherR = rand(85, 135);
    this.stepAcc = 0;
    this.foot = 1;
  }

  _goto(tx, ty, speed, dt) {
    const dx = tx - this.x, dy = ty - this.y, d = Math.hypot(dx, dy);
    if (d < 1) return d;
    const step = Math.min(d, speed * dt);
    this.x += (dx / d) * step;
    this.y += (dy / d) * step;
    this._turn(Math.atan2(dy, dx), dt * 6);
    this._walked(step);
    return d;
  }

  _turn(target, rate) {
    let d = target - this.heading;
    while (d > Math.PI) d -= 6.283;
    while (d < -Math.PI) d += 6.283;
    this.heading += clamp(d, -rate, rate);
  }

  _walked(step) {
    this.phase += step * 0.16;
    this.stepAcc += step;
    if (this.stepAcc > 13) { this.stepAcc = 0; this.foot = -this.foot; }
  }

  _switch(links) {
    const L = links[(Math.random() * links.length) | 0];
    this.pi = L.path;
    this.path = this.s.paths[L.path];
    this.sAt = L.s;
    if (this.path.loop) this.dir = Math.random() < 0.5 ? 1 : -1;
    else this.dir = L.s < this.path.total / 2 ? 1 : -1;
  }

  update(dt, touches, hovers, all) {
    const s = this.s;
    this.timer -= dt;

    // scatter from touches
    let flee = null;
    for (const t of touches) {
      const d = Math.hypot(this.x - t.x, this.y - t.y);
      if (d < 230 && (!flee || d < flee.d)) flee = { d, t };
    }
    if (flee) {
      if (this.state !== 'scatter' && flee.d < 70) s.fx.burst(this.x, this.y, { count: 8, color: '255,255,255', speed: 120, size: 12, life: 0.5 });
      this.state = 'scatter';
      this.timer = 0.9;
      this.fleeA = Math.atan2(this.y - flee.t.y, this.x - flee.t.x) + rand(-0.3, 0.3);
    }
    if (this.state === 'scatter') {
      const sp = 190;
      const nx = clamp(this.x + Math.cos(this.fleeA) * sp * dt, 15, s.W - 15), ny = clamp(this.y + Math.sin(this.fleeA) * sp * dt, 15, s.H - 15);
      this._goto(nx, ny, sp, dt);
      this.heading = this.fleeA;
      if (this.timer <= 0) this.state = 'walk';
      return;
    }

    // gather around a hovering hand
    let hv = null;
    for (const h of hovers) {
      const d = Math.hypot(this.x - h.x, this.y - h.y);
      if (d < 330 && (!hv || d < hv.d)) hv = { d, h };
    }
    if (hv) {
      const a = Math.atan2(this.y - hv.h.y, this.x - hv.h.x);
      let tx = hv.h.x + Math.cos(a) * this.gatherR, ty = hv.h.y + Math.sin(a) * this.gatherR;
      for (const o of all) {
        if (o === this) continue;
        const dx = this.x - o.x, dy = this.y - o.y, d = Math.hypot(dx, dy);
        if (d < 36 && d > 0) { tx += (dx / d) * 30; ty += (dy / d) * 30; }
      }
      const d = this._goto(tx, ty, this.speed * 1.6, dt);
      if (d < 6) this._turn(Math.atan2(hv.h.y - this.y, hv.h.x - this.x), dt * 5);
      this.state = 'gather';
      return;
    }
    this.state = 'walk';

    // walk along the path (first walk back to it if we wandered off)
    const p = this.path.at(this.sAt);
    const px = p.x - Math.sin(p.a) * this.lane, py = p.y + Math.cos(p.a) * this.lane;
    if (Math.hypot(px - this.x, py - this.y) > 6) { this._goto(px, py, this.speed * 1.3, dt); return; }
    const s0 = this.sAt;
    this.sAt += this.dir * this.speed * dt;
    const s1 = this.sAt;
    const path = this.path;
    const junctions = s.junctions[this.pi];
    if (!path.loop && (s1 <= 0 || s1 >= path.total)) {
      const end = s1 <= 0 ? 0 : path.total;
      const j = junctions.find((jj) => Math.abs(jj.s - end) < 20);
      if (j) this._switch(j.links);
      else { this.sAt = clamp(s1, 0, path.total); this.dir = -this.dir; }
    } else {
      for (const j of junctions) {
        const lo = Math.min(s0, s1), hi = Math.max(s0, s1);
        const js = j.s;
        const crossed = (js > lo && js <= hi) || (path.loop && (js + path.total > lo && js + path.total <= hi || js - path.total > lo && js - path.total <= hi));
        if (crossed && Math.random() < 0.4) { this._switch(j.links); break; }
      }
    }
    const q = this.path.at(this.sAt);
    const qa = q.a + (this.dir < 0 ? Math.PI : 0);
    this.x = q.x - Math.sin(q.a) * this.lane;
    this.y = q.y + Math.cos(q.a) * this.lane;
    this._turn(qa, dt * 5);
    this._walked(this.speed * dt);
  }

  render(ctx) {
    const moving = this.state !== 'gather';
    const imgs = this.s.villagerImgs;
    if (imgs.length) {
      // high-detail sprite: everyone carries the lantern from the artwork
      const size = this.kid ? 40 : 52, th = this.heading + Math.PI / 2;
      const u = -0.19 * size, v = 0.2 * size;
      const lx = this.x + u * Math.cos(th) - v * Math.sin(th), ly = this.y + u * Math.sin(th) + v * Math.cos(th);
      const fl = 0.85 + Math.sin(this.s.time * 9 + this.x) * 0.08;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = (this.lantern ? 0.85 : 0.55) * fl;
      ctx.drawImage(glowSprite('255,185,95', 128), lx - 90, ly - 90, 180, 180);
      ctx.restore();
      drawCharacter(ctx, imgs[this.variant % imgs.length], this.x, this.y, size, this.heading, {
        bob: moving ? Math.abs(Math.sin(this.phase)) : 0, lean: moving ? Math.sin(this.phase) * 0.08 : 0, shadow: 0.6,
      });
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = fl;
      ctx.drawImage(glowSprite('255,230,170'), lx - 10, ly - 10, 20, 20);
      ctx.restore();
      return;
    }
    ctx.save();
    ctx.translate(this.x, this.y);
    if (this.lantern) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const lx = -Math.sin(this.heading) * 16 + Math.cos(this.heading) * 6, ly = Math.cos(this.heading) * 16 + Math.sin(this.heading) * 6;
      const fl = 0.85 + Math.sin(this.s.time * 9 + this.x) * 0.08;
      ctx.globalAlpha = 0.6 * fl;
      ctx.drawImage(glowSprite('255,185,95', 128), lx - 110, ly - 110, 220, 220);
      ctx.globalAlpha = 1;
      ctx.drawImage(glowSprite('255,230,170'), lx - 14, ly - 14, 28, 28);
      ctx.restore();
    }
    // dark halo so the little figure reads on the busy photo
    ctx.drawImage(this.s.halo, -26, -26, 52, 52);
    ctx.rotate(this.heading + Math.PI / 2);
    const k = this.kid ? 1.2 : 1.55;
    ctx.scale(k, k);
    const swing = moving ? Math.sin(this.phase) * 0.6 : 0;
    // arms
    ctx.strokeStyle = this.coat;
    ctx.lineWidth = 3.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-7, 0);
    ctx.lineTo(-10, 5 * swing - (moving ? 0 : 3));
    ctx.moveTo(7, 0);
    ctx.lineTo(10, this.lantern ? 2 : -5 * swing - (moving ? 0 : 3));
    ctx.stroke();
    // body
    ctx.fillStyle = this.coat;
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(0, 0, 9, 6, 0, 0, 6.28);
    ctx.fill();
    ctx.stroke();
    // scarf
    ctx.strokeStyle = this.hat;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-3, 1);
    ctx.quadraticCurveTo(-4 - swing * 2, 7, -2 + swing * 3, 11);
    ctx.stroke();
    // head + hat
    if (this.tophat) {
      ctx.fillStyle = '#111';
      ctx.beginPath();
      ctx.arc(0, -1, 6.5, 0, 6.28);
      ctx.fill();
      ctx.fillStyle = '#2a2a2a';
      ctx.beginPath();
      ctx.arc(0, -1, 4, 0, 6.28);
      ctx.fill();
    } else {
      ctx.fillStyle = this.hat;
      ctx.beginPath();
      ctx.arc(0, -1, 5, 0, 6.28);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(0, -1, 2, 0, 6.28);
      ctx.fill();
    }
    ctx.restore();
  }
}

// A paper sky lantern seen from above: a rounded square of glowing red-orange paper with the ring
// opening and wick in the middle.
function makeSkyLantern() {
  const S = 110, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  g.translate(S / 2, S / 2);
  const p = g.createRadialGradient(0, 0, 8, 0, 0, 52);
  p.addColorStop(0, '#fff2c0'); p.addColorStop(0.45, '#ffb04a'); p.addColorStop(0.85, '#e0502a'); p.addColorStop(1, '#a8301c');
  g.fillStyle = p;
  g.beginPath(); g.roundRect(-44, -44, 88, 88, 22); g.fill();
  g.strokeStyle = 'rgba(140,40,20,0.55)';
  g.lineWidth = 2;
  for (const d of [-22, 0, 22]) { g.beginPath(); g.moveTo(d, -42); g.lineTo(d * 0.5, 0); g.moveTo(-42, d); g.lineTo(0, d * 0.5); g.moveTo(d, 42); g.lineTo(d * 0.5, 0); g.moveTo(42, d); g.lineTo(0, d * 0.5); g.stroke(); }
  g.strokeStyle = 'rgba(70,40,20,0.9)';
  g.lineWidth = 3;
  g.beginPath(); g.arc(0, 0, 15, 0, Math.PI * 2); g.stroke();
  g.fillStyle = '#fffbe8';
  g.beginPath(); g.arc(0, 0, 7, 0, Math.PI * 2); g.fill();
  return c;
}
