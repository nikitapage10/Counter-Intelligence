// STARGAZING — lying in a Rocky Mountain clearing looking straight up at the Milky Way.
// The photo backdrop is the sky framed by black pine silhouettes; a few hundred live stars sit on
// top and brighten under hovering hands.
// BUILD: trace with a finger from star to star to connect them. Lift your finger after 3+ stars and
// your constellation is born: it gets a Colorado-flavoured name, lifts off the sky as a real 3D
// star-figure (stars at different depths, perspective-projected) that slowly sways and turns, with
// light pulses running along its lines. Up to 6 figures stay; the oldest ascends to make room.
// Real constellations (Orion, Big Dipper, Cassiopeia) reveal now and then, lines drawing themselves,
// with labels readable from both long sides. Shooting stars streak by.
// Cups become planets (Saturn, Jupiter, Mars, Neptune) with moons on tilted 3D orbits that pass
// behind and in front. Music: stars twinkle per spectrum band and flash on beats, figures pulse,
// a drop sets off a meteor shower.
// Two-state hands: HOVER = a star-finder reticle locks onto the star under your hand and faint
// dotted hints point to the stars you could trace to next. TOUCH = start tracing from that star.

import { clamp, rand, glowSprite } from '../fx.js';
import { sfx } from '../sfx.js';
import { TouchTracker, BeatClock, haloText, haloTextBoth, sphereSprite, canvas, TAU } from './colorado-common.js';
import { Hands } from './hands.js';

const ADJ = ['Great', 'Little', 'Dancing', 'Sleepy', 'Mighty', 'Lost', 'Lucky', 'Frosty', 'Wandering', 'Jolly', 'Brave', 'Cosmic'];
const NOUN = ['Ski Lift', 'Moose', 'Snowboard', 'Marmot', 'Bighorn', 'Margarita', 'Green Chile', 'Bronco', 'Fondue Pot', 'Hot Tub', 'Elk', 'Mountain Goat', 'Snowplow', 'Trout', 'Gondola', 'Yeti', 'Pika', 'Mitten'];
const FIG_COLORS = ['130,200,255', '255,190,120', '190,150,255', '140,255,210', '255,140,190', '255,230,140'];
const PENTA = [1, 1.125, 1.25, 1.5, 1.667, 2, 2.25, 2.5];

// Real constellations: star positions in "units" (y down) and line pairs.
const REAL = [
  { name: 'ORION', stars: [[0, 0], [1.1, 0.15], [0.55, -0.45], [0.35, 1.0], [0.55, 0.95], [0.75, 0.88], [0.2, 1.9], [1.2, 1.75]], mag: [1.6, 1.2, 0.7, 1, 1, 1, 1, 1.6], lines: [[0, 2], [2, 1], [0, 3], [1, 5], [3, 4], [4, 5], [3, 6], [5, 7]] },
  { name: 'BIG DIPPER', stars: [[0, 0], [0.05, 0.55], [0.75, 0.75], [0.85, 0.3], [1.35, 0.35], [1.8, 0.38], [2.35, 0.78]], mag: [1.3, 1.2, 1, 0.8, 1.2, 1.2, 1.2], lines: [[0, 1], [1, 2], [2, 3], [3, 0], [3, 4], [4, 5], [5, 6]] },
  { name: 'CASSIOPEIA', stars: [[0, 0], [0.5, 0.6], [1.0, 0.25], [1.5, 0.75], [2.0, 0.1]], mag: [1.1, 1.2, 1.3, 1.1, 1], lines: [[0, 1], [1, 2], [2, 3], [3, 4]] },
];

const PLANETS = [
  { name: 'SATURN', rgb: '225,195,140', r: 52, rings: true, moons: 1 },
  { name: 'JUPITER', rgb: '215,170,130', r: 62, bands: true, moons: 3 },
  { name: 'MARS', rgb: '220,100,60', r: 40, moons: 2 },
  { name: 'NEPTUNE', rgb: '90,140,255', r: 48, moons: 1 },
];

export default class StargazeScene {
  static id = 'stargaze';
  static cupArt = true;
  static title = 'Stargazing';
  static kind = 'ambient';
  static backdrop = { image: 'bg-stargaze.jpg', fx: 'still', dim: 0.85, snow: 0, veil: 0.12, atmos: [0.02, 0.03, 0.08], vignette: 0.3, glow: [0.7, 0.8, 1] };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.ownSounds = true;
    this.tracker = new TouchTracker(this.W, this.H);
    this.hands = new Hands();
    this.clock = new BeatClock(84);
    this.flare = makeFlare();
    this.planetSprites = PLANETS.map(makePlanet);
    this.reset();
  }

  reset() {
    const { W, H } = this;
    this.time = 0;
    this.stars = [];
    let tries = 0;
    while (this.stars.length < 230 && tries++ < 5000) {
      const x = rand(60, W - 60), y = rand(50, H - 50);
      // keep clear of the pine silhouettes framing the photo
      const ex = (x / W - 0.5) / 0.39, ey = (y / H - 0.47) / 0.6;
      if (ex * ex + ey * ey > 1) continue;
      if (this.stars.some((s) => Math.hypot(s.x - x, s.y - y) < 46)) continue;
      const big = Math.random() < 0.12;
      this.stars.push({ x, y, size: big ? rand(16, 24) : rand(7, 13), tw: rand(0, TAU), band: (Math.random() * 24) | 0, glow: 0, flash: 0, col: ['255,255,255', '200,220,255', '255,235,200', '170,200,255'][(Math.random() * 4) | 0] });
    }
    this.strokes = new Map();
    this.fading = [];
    this.figures = [];
    this.reveal = null;
    this.revealIn = 9;
    this.revealIdx = (Math.random() * 3) | 0;
    this.meteors = [];
    this.meteorIn = 4;
    this.planetLabels = [];
    this.lastChime = 0;
  }

  nearestStar(x, y, r = 72) {
    let best = -1, bd = r;
    this.stars.forEach((s, i) => { const d = Math.hypot(s.x - x, s.y - y); if (d < bd) { bd = d; best = i; } });
    return best;
  }

  update(dt, field) {
    const { W, H } = this;
    this.time += dt;
    const beat = this.clock.update(dt, this.app.music);

    // hands brighten stars
    const hands = field.touches.concat(field.hovers).map((b) => [b.x * W, b.y * H]);
    for (const s of this.stars) {
      let g = 0;
      for (const [hx, hy] of hands) g = Math.max(g, 1 - Math.hypot(s.x - hx, s.y - hy) / 230);
      s.glow += (g - s.glow) * Math.min(1, dt * 6);
      s.flash = Math.max(0, s.flash - dt * 2.5);
      if (beat.onBeat && Math.random() < (beat.music ? 0.3 : 0.06)) s.flash = 1;
    }

    // ---- hover: lock onto the star under the hand, hint at its neighbours
    this.hands.update(dt, field, W, H);
    for (const h of this.hands.list) {
      if (h.state !== 'hover') continue;
      const i = this.nearestStar(h.x, h.y, 130);
      if (i !== h.lock) { h.lock = i; h.lockT = 0; if (i >= 0 && h.hover > 0.5) sfx.play('tick', { x: h.x / W, vol: 0.08, pitch: 1.6 }); }
      h.lockT = (h.lockT || 0) + dt;
      h.hints = [];
      if (i >= 0) {
        const s0 = this.stars[i];
        h.hints = this.stars.map((s, j) => [j, Math.hypot(s.x - s0.x, s.y - s0.y)]).filter(([j, d]) => j !== i && d > 60 && d < 300).sort((a, b) => a[1] - b[1]).slice(0, 3).map(([j]) => j);
      }
    }

    // ---- tracing
    const tracked = this.tracker.update(dt, field.touches);
    for (const t of tracked) {
      let st = this.strokes.get(t.id);
      if (!st) this.strokes.set(t.id, (st = { chain: [], x: t.x, y: t.y }));
      st.x = t.x; st.y = t.y;
      const i = this.nearestStar(t.x, t.y);
      const last = st.chain[st.chain.length - 1];
      if (i >= 0 && i !== last && i !== st.chain[st.chain.length - 2]) {
        st.chain.push(i);
        this.stars[i].flash = 1;
        if (this.time - this.lastChime > 0.08) {
          this.lastChime = this.time;
          sfx.play('chime', { x: t.x / W, vol: 0.32, pitch: PENTA[Math.min(st.chain.length - 1, PENTA.length - 1)] });
        }
      }
    }
    for (const u of this.tracker.ups) {
      const st = this.strokes.get(u.id);
      if (!st) continue;
      this.strokes.delete(u.id);
      const uniq = new Set(st.chain);
      if (uniq.size >= 3) this.makeFigure(st.chain);
      else if (st.chain.length > 1) this.fading.push({ chain: st.chain, t: 0 });
    }
    for (const f of this.fading) f.t += dt;
    this.fading = this.fading.filter((f) => f.t < 1.5);

    // ---- figures
    for (const f of this.figures) {
      f.age += dt;
      f.pulse = Math.max(beat.onBeat ? 1 : 0, f.pulse - dt * 3);
      const near = hands.some(([hx, hy]) => Math.hypot(hx - f.cx, hy - f.cy) < f.rad + 120);
      f.labelA += ((f.age < 12 || near ? 1 : 0) - f.labelA) * Math.min(1, dt * 2);
      if (f.leaving) f.leave += dt;
    }
    this.figures = this.figures.filter((f) => !(f.leaving && f.leave > 2.5));

    // ---- real constellation reveals
    this.revealIn -= dt;
    if (!this.reveal && this.revealIn <= 0) this.startReveal();
    if (this.reveal) {
      this.reveal.t += dt;
      if (this.reveal.t > 13) { this.reveal = null; this.revealIn = rand(16, 26); }
    }

    // ---- shooting stars
    this.meteorIn -= dt;
    if (this.meteorIn <= 0) { this.spawnMeteor(); this.meteorIn = rand(5, 11); }
    if (beat.drop) this.meteorShower();
    for (const m of this.meteors) { m.t += dt; if (m.t > 0 && !m.snd) { m.snd = true; if (m.loud) sfx.play('whoosh', { x: m.x / W, vol: 0.18, pitch: 1.8 }); } }
    this.meteors = this.meteors.filter((m) => m.t < m.life);

    for (const l of this.planetLabels) l.t += dt;
    this.planetLabels = this.planetLabels.filter((l) => l.t < 4);
  }

  makeFigure(chain) {
    const pts = [], map = new Map(), edges = [];
    for (const i of chain) if (!map.has(i)) { map.set(i, pts.length); const s = this.stars[i]; pts.push({ x: s.x, y: s.y, size: s.size, col: s.col }); }
    for (let k = 1; k < chain.length; k++) {
      const a = map.get(chain[k - 1]), b = map.get(chain[k]);
      if (!edges.some(([p, q]) => (p === a && q === b) || (p === b && q === a))) edges.push([a, b]);
    }
    const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length, cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
    const rad = Math.max(60, ...pts.map((p) => Math.hypot(p.x - cx, p.y - cy)));
    for (const p of pts) { p.lx = p.x - cx; p.ly = p.y - cy; p.lz = rand(-1, 1) * Math.min(rad * 0.6, 150); }
    const name = `The ${ADJ[(Math.random() * ADJ.length) | 0]} ${NOUN[(Math.random() * NOUN.length) | 0]}`;
    const col = FIG_COLORS[this.figures.length % FIG_COLORS.length];
    const minY = Math.min(...pts.map((p) => p.y)), maxY = Math.max(...pts.map((p) => p.y));
    this.figures.push({ pts, edges, cx, cy, rad, minY, maxY, name, col, age: 0, pulse: 1, labelA: 0, seed: rand(0, TAU), leaving: false, leave: 0 });
    const live = this.figures.filter((f) => !f.leaving);
    if (live.length > 6) live[0].leaving = true;
    sfx.play('sparkle', { x: cx / this.W, vol: 0.5 });
    setTimeout(() => sfx.play('chime', { x: cx / this.W, vol: 0.35, pitch: 2 }), 180);
    this.app.backdrop?.splash(cx / this.W, cy / this.H, 1, 4);
  }

  startReveal() {
    const def = REAL[this.revealIdx++ % REAL.length];
    const { W, H } = this;
    const scale = def.name === 'ORION' ? 150 : 165;
    const bw = Math.max(...def.stars.map((s) => s[0])) * scale, bh = (Math.max(...def.stars.map((s) => s[1])) - Math.min(...def.stars.map((s) => s[1]))) * scale;
    let best = null, bestD = -1;
    for (let k = 0; k < 10; k++) {
      const cx = rand(W * 0.3, W * 0.7), cy = rand(H * 0.4, H * 0.6);
      const d = Math.min(9999, ...this.figures.map((f) => Math.hypot(f.cx - cx, f.cy - cy)));
      if (d > bestD) { bestD = d; best = [cx, cy]; }
    }
    const minY = Math.min(...def.stars.map((s) => s[1]));
    const ox = best[0] - bw / 2, oy = best[1] - bh / 2 - minY * scale;
    const rot = rand(-0.3, 0.3);
    const pts = def.stars.map(([x, y]) => {
      const dx = x * scale + ox - best[0], dy = y * scale + oy - best[1];
      return [best[0] + dx * Math.cos(rot) - dy * Math.sin(rot), best[1] + dx * Math.sin(rot) + dy * Math.cos(rot)];
    });
    this.reveal = { def, pts, cx: best[0], cy: best[1], half: Math.max(bh, bw * 0.4) / 2, t: 0 };
    sfx.play('chime', { x: best[0] / W, vol: 0.3, pitch: 0.75 });
  }

  spawnMeteor(loud = true, from = null) {
    const { W, H } = this;
    const a = from ? Math.atan2(rand(-1, 1), rand(-1, 1)) : rand(0, TAU);
    const x = from ? from[0] + Math.cos(a) * rand(30, 200) : rand(W * 0.2, W * 0.8);
    const y = from ? from[1] + Math.sin(a) * rand(30, 120) : rand(H * 0.2, H * 0.8);
    this.meteors.push({ x, y, a, speed: rand(900, 1500), len: rand(160, 300), t: from ? -rand(0, 2.5) : 0, life: rand(0.6, 0.9), loud });
  }

  meteorShower() {
    const from = [rand(this.W * 0.35, this.W * 0.65), rand(this.H * 0.35, this.H * 0.65)];
    for (let k = 0; k < 26; k++) this.spawnMeteor(k % 6 === 0, from);
    sfx.play('sparkle', { vol: 0.5 });
  }

  onEvent(name, e) {
    if (name === 'cupAdded') {
      const c = this.app.cups.cups.find((c) => Math.hypot(c.x - e.x, c.y - e.y) < 0.02);
      const p = PLANETS[this.planetIndex(c ? c.id : 0)];
      this.planetLabels.push({ x: e.x * this.W, y: e.y * this.H, name: p.name, t: 0 });
      sfx.play('chime', { x: e.x, vol: 0.4, pitch: 0.6 });
    }
    if (name === 'bounce') this.meteorShower();
  }

  planetIndex(id) {
    const n = typeof id === 'number' ? id : String(id).split('').reduce((s, ch) => s + ch.charCodeAt(0), 0);
    return Math.abs(n) % PLANETS.length;
  }

  // ------------------------------------------------------------------ render
  render(ctx) {
    const { W, H } = this;
    const beat = this.clock;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // stars
    for (const s of this.stars) {
      const tw = 0.75 + 0.25 * Math.sin(this.time * 2.3 + s.tw) + (beat.spectrum[s.band] || 0) * (beat.music ? 0.7 : 0.15);
      const k = tw + s.glow * 1.6 + s.flash * 0.9;
      const sz = s.size * (0.8 + k * 0.6);
      ctx.globalAlpha = clamp(0.55 * k, 0, 1);
      ctx.drawImage(glowSprite(s.col, 32), s.x - sz / 2, s.y - sz / 2, sz, sz);
      if (s.size > 15 || s.glow > 0.35 || s.flash > 0.3) {
        const f = sz * (1.4 + s.glow * 1.5 + s.flash);
        ctx.globalAlpha = clamp(0.25 + s.glow * 0.5 + s.flash * 0.4, 0, 1);
        ctx.drawImage(this.flare, s.x - f, s.y - f, f * 2, f * 2);
      }
    }

    // live strokes and fading short strokes
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const drawChain = (chain, a, tip) => {
      ctx.beginPath();
      chain.forEach((i, k) => (k ? ctx.lineTo(this.stars[i].x, this.stars[i].y) : ctx.moveTo(this.stars[i].x, this.stars[i].y)));
      if (tip) ctx.lineTo(tip[0], tip[1]);
      ctx.strokeStyle = `rgba(140,200,255,${0.35 * a})`;
      ctx.lineWidth = 12;
      ctx.stroke();
      ctx.strokeStyle = `rgba(230,245,255,${0.9 * a})`;
      ctx.lineWidth = 3;
      ctx.stroke();
    };
    for (const st of this.strokes.values()) if (st.chain.length) drawChain(st.chain, 1, [st.x, st.y]);
    for (const f of this.fading) drawChain(f.chain, 1 - f.t / 1.5);

    // star-finder reticles under hovering hands
    for (const h of [...this.hands.list, ...this.hands.fading]) {
      const a = h.hover;
      if (a < 0.03 || h.lock == null || h.lock < 0) continue;
      const s0 = this.stars[h.lock], snap = Math.min(1, (h.lockT || 0) * 5);
      const R = 34 + (1 - snap) * 30 + Math.sin(this.time * 4) * 2;
      ctx.globalAlpha = a * 0.9;
      ctx.strokeStyle = 'rgba(190,225,255,0.9)';
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(s0.x, s0.y, R, 0, TAU); ctx.stroke();
      ctx.beginPath();
      for (let q = 0; q < 4; q++) {
        const an = q * (Math.PI / 2) + this.time * 0.8;
        ctx.moveTo(s0.x + Math.cos(an) * (R + 4), s0.y + Math.sin(an) * (R + 4));
        ctx.lineTo(s0.x + Math.cos(an) * (R + 18), s0.y + Math.sin(an) * (R + 18));
      }
      ctx.stroke();
      // dotted hints to the neighbours you could trace to
      ctx.setLineDash([5, 10]);
      ctx.lineDashOffset = -this.time * 25;
      ctx.lineWidth = 4;
      for (const j of h.hints || []) {
        const s1 = this.stars[j], d = Math.hypot(s1.x - s0.x, s1.y - s0.y) || 1;
        const ux = (s1.x - s0.x) / d, uy = (s1.y - s0.y) / d;
        ctx.globalAlpha = a * 0.85 * snap;
        ctx.beginPath(); ctx.moveTo(s0.x + ux * (R + 6), s0.y + uy * (R + 6)); ctx.lineTo(s1.x - ux * 14, s1.y - uy * 14); ctx.stroke();
        ctx.globalAlpha = a * 0.7 * snap;
        ctx.drawImage(glowSprite('190,225,255', 32), s1.x - 26, s1.y - 26, 52, 52);
      }
      ctx.setLineDash([]);
    }
    ctx.globalAlpha = 1;

    // real constellation reveal
    if (this.reveal) this.renderReveal(ctx);

    // user figures in 3D
    for (const f of this.figures) this.renderFigure(ctx, f);

    // meteors
    for (const m of this.meteors) {
      if (m.t < 0) continue;
      const k = m.t / m.life, d = m.speed * m.t;
      const hx = m.x + Math.cos(m.a) * d, hy = m.y + Math.sin(m.a) * d;
      const tx = hx - Math.cos(m.a) * m.len, ty = hy - Math.sin(m.a) * m.len;
      const a = Math.sin(k * Math.PI);
      const g = ctx.createLinearGradient(tx, ty, hx, hy);
      g.addColorStop(0, 'rgba(160,200,255,0)');
      g.addColorStop(1, `rgba(255,255,255,${a})`);
      ctx.strokeStyle = g;
      ctx.lineWidth = 3.5;
      ctx.globalAlpha = 1;
      ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(hx, hy); ctx.stroke();
      ctx.globalAlpha = a;
      ctx.drawImage(glowSprite('220,235,255', 32), hx - 14, hy - 14, 28, 28);
    }
    ctx.restore();

    // planets (normal blending so they read as solid bodies)
    this.app.cups.cups.forEach((c) => this.renderPlanet(ctx, c));
    for (const l of this.planetLabels) {
      const a = Math.min(1, l.t * 3) * Math.min(1, (4 - l.t) * 1.5);
      haloTextBoth(ctx, l.name, l.x, l.y, 105, { font: 'bold 28px system-ui, sans-serif', color: '#ffe9c4', alpha: a });
    }

    // labels for figures (both sides)
    for (const f of this.figures) {
      const a = f.labelA * (f.leaving ? Math.max(0, 1 - f.leave / 1.2) : 1);
      if (a < 0.03) continue;
      const o = { font: 'bold 30px system-ui, sans-serif', color: `rgb(${f.col})`, alpha: a };
      const xl = clamp(f.cx, 260, W - 260);
      haloText(ctx, f.name, xl, Math.min(H - 115, f.maxY + 50), o);
      haloText(ctx, f.name, xl, Math.max(115, f.minY - 50), { ...o, rot: Math.PI });
    }

    if (!this.figures.length && !this.strokes.size) {
      const a = 0.5 + 0.3 * Math.sin(this.time * 1.6);
      haloTextBoth(ctx, 'HOVER TO FIND A STAR · TRACE FROM STAR TO STAR', W / 2, H / 2, 380, { font: 'bold 40px system-ui, sans-serif', color: '#dbe8ff', alpha: a });
      haloTextBoth(ctx, 'to draw your own constellation', W / 2, H / 2, 330, { font: '600 28px system-ui, sans-serif', color: '#b8c8ee', alpha: a * 0.9 });
    }
  }

  renderReveal(ctx) {
    const r = this.reveal, { def, pts } = r;
    const fadeIn = clamp(r.t / 1.5, 0, 1), fadeOut = clamp((13 - r.t) / 2, 0, 1), a = fadeIn * fadeOut;
    // lines draw themselves one after another
    const drawn = clamp((r.t - 1) / 2.5, 0, 1) * def.lines.length;
    ctx.lineCap = 'round';
    def.lines.forEach(([i, j], k) => {
      const part = clamp(drawn - k, 0, 1);
      if (part <= 0) return;
      const [x0, y0] = pts[i], [x1, y1] = pts[j];
      const xe = x0 + (x1 - x0) * part, ye = y0 + (y1 - y0) * part;
      ctx.globalAlpha = a;
      ctx.strokeStyle = 'rgba(255,215,140,0.3)';
      ctx.lineWidth = 12;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(xe, ye); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,240,210,0.9)';
      ctx.lineWidth = 3;
      ctx.stroke();
    });
    pts.forEach(([x, y], i) => {
      const sz = 26 * def.mag[i];
      ctx.globalAlpha = a;
      ctx.drawImage(glowSprite('255,240,215', 32), x - sz / 2, y - sz / 2, sz, sz);
      ctx.globalAlpha = a * 0.7;
      ctx.drawImage(this.flare, x - sz * 1.6, y - sz * 1.6, sz * 3.2, sz * 3.2);
    });
    ctx.globalCompositeOperation = 'source-over';
    const la = a * clamp((r.t - 2.5) / 1, 0, 1);
    if (la > 0) haloTextBoth(ctx, def.name, r.cx, r.cy, r.half + 70, { font: 'bold 42px Georgia, serif', color: '#ffe3b0', alpha: la, width: 12 });
    ctx.globalCompositeOperation = 'lighter';
  }

  renderFigure(ctx, f) {
    // 3D: sway around Y and X, breathe, perspective projection
    const t = this.time + f.seed;
    const lift = clamp(f.age / 1.5, 0, 1);
    const ry = Math.sin(t * 0.45) * 0.75 * lift, rx = Math.sin(t * 0.31) * 0.35 * lift;
    const leave = f.leaving ? clamp(f.leave / 2.5, 0, 1) : 0;
    const sc = (1 + 0.1 * lift + 0.06 * f.pulse) * (1 - leave * 0.7);
    const cy_ = Math.cos(ry), sy_ = Math.sin(ry), cx_ = Math.cos(rx), sx_ = Math.sin(rx);
    const P = f.pts.map((p) => {
      let x = p.lx * sc, y = p.ly * sc, z = p.lz * sc * lift;
      const x1 = x * cy_ + z * sy_, z1 = -x * sy_ + z * cy_;
      const y1 = y * cx_ - z1 * sx_, z2 = y * sx_ + z1 * cx_;
      const s = 900 / (900 - z2);
      return [f.cx + x1 * s, f.cy + y1 * s - leave * 120, s];
    });
    const a = (1 - leave) * clamp(f.age * 3, 0, 1);
    const glowA = 0.25 + 0.25 * f.pulse + 0.4 * Math.max(0, 1 - f.age / 1.5);
    ctx.lineCap = 'round';
    for (const [i, j] of f.edges) {
      const [x0, y0, s0] = P[i], [x1, y1, s1] = P[j];
      const w = (s0 + s1) / 2;
      ctx.globalAlpha = a;
      ctx.strokeStyle = `rgba(${f.col},${glowA})`;
      ctx.lineWidth = 14 * w;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
      ctx.strokeStyle = `rgba(255,255,255,0.85)`;
      ctx.lineWidth = 2.6 * w;
      ctx.stroke();
      // a light pulse travelling along each line
      const k = (t * 0.6 + i * 0.37) % 1;
      const px = x0 + (x1 - x0) * k, py = y0 + (y1 - y0) * k;
      ctx.drawImage(glowSprite(f.col, 32), px - 12 * w, py - 12 * w, 24 * w, 24 * w);
    }
    P.forEach(([x, y, s], i) => {
      const sz = (f.pts[i].size + 14) * s * (1 + f.pulse * 0.3);
      ctx.globalAlpha = a;
      ctx.drawImage(glowSprite('255,255,255', 32), x - sz / 2, y - sz / 2, sz, sz);
      ctx.globalAlpha = a * 0.6;
      ctx.drawImage(this.flare, x - sz * 1.3, y - sz * 1.3, sz * 2.6, sz * 2.6);
    });
  }

  renderPlanet(ctx, c) {
    const p = PLANETS[this.planetIndex(c.id)], spr = this.planetSprites[PLANETS.indexOf(p)];
    const x = c.x * this.W, y = c.y * this.H, t = this.time;
    const pulse = 1 + (this.clock.onBeat ? 0.04 : 0) + this.clock.bass * 0.05;
    const tilt = 1.15;
    const moons = Array.from({ length: p.moons }, (_, k) => {
      const R = p.r * (1.9 + k * 0.7), a = t * (0.9 - k * 0.22) + k * 2.1;
      return { x: x + Math.cos(a) * R, y: y + Math.sin(a) * R * Math.cos(tilt), z: Math.sin(a), R, size: 9 + (k === 0 ? 5 : 2) };
    });
    ctx.save();
    // soft dark halo so the planet reads on the bright Milky Way
    ctx.globalAlpha = 0.55;
    ctx.drawImage(glowSprite('0,0,10', 64), x - p.r * 2.6, y - p.r * 2.6, p.r * 5.2, p.r * 5.2);
    // orbits
    ctx.globalAlpha = 0.35;
    ctx.strokeStyle = 'rgba(200,220,255,0.6)';
    ctx.lineWidth = 1.5;
    for (const m of moons) { ctx.beginPath(); ctx.ellipse(x, y, m.R, m.R * Math.cos(tilt), 0, 0, TAU); ctx.stroke(); }
    ctx.globalAlpha = 1;
    const drawMoon = (m) => { const s = m.size * (1 + m.z * 0.25); ctx.drawImage(sphereSprite('200,200,210', 48), m.x - s, m.y - s, s * 2, s * 2); };
    for (const m of moons) if (m.z < 0) drawMoon(m);
    if (p.rings) this.drawRings(ctx, x, y, p.r * pulse, true);
    const r = p.r * pulse;
    ctx.drawImage(spr, x - r, y - r, r * 2, r * 2);
    if (p.rings) this.drawRings(ctx, x, y, r, false);
    for (const m of moons) if (m.z >= 0) drawMoon(m);
    ctx.restore();
  }

  drawRings(ctx, x, y, r, back) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-0.35);
    ctx.beginPath();
    if (back) ctx.rect(-r * 3, -r * 3, r * 6, r * 3); else ctx.rect(-r * 3, 0, r * 6, r * 3);
    ctx.clip();
    for (const [rr, w, a] of [[1.55, 9, 0.75], [1.85, 7, 0.55], [2.1, 4, 0.4]]) {
      ctx.strokeStyle = `rgba(235,215,170,${a})`;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.ellipse(0, 0, r * rr, r * rr * 0.32, 0, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
  }
}

// 4-point star flare sprite.
function makeFlare() {
  const s = 128, c = canvas(s, s), g = c.getContext('2d');
  g.translate(s / 2, s / 2);
  for (const [a, len] of [[0, 1], [Math.PI / 2, 1], [Math.PI / 4, 0.45], [-Math.PI / 4, 0.45]]) {
    g.save();
    g.rotate(a);
    const grd = g.createLinearGradient(-s / 2, 0, s / 2, 0);
    grd.addColorStop(0, 'rgba(200,225,255,0)');
    grd.addColorStop(0.5, 'rgba(235,245,255,0.9)');
    grd.addColorStop(1, 'rgba(200,225,255,0)');
    g.fillStyle = grd;
    g.beginPath();
    g.ellipse(0, 0, (s / 2) * len, 2.2, 0, 0, TAU);
    g.fill();
    g.restore();
  }
  return c;
}

function makePlanet(p) {
  const s = 160, c = canvas(s, s), g = c.getContext('2d');
  g.drawImage(sphereSprite(p.rgb, s, { spec: 0.25, rim: 0 }), 0, 0);
  if (p.bands) {
    g.save();
    g.beginPath(); g.arc(s / 2, s / 2, s / 2 - 1, 0, TAU); g.clip();
    g.globalCompositeOperation = 'multiply';
    for (let k = 0; k < 9; k++) {
      g.fillStyle = k % 2 ? 'rgba(150,90,60,0.55)' : 'rgba(255,235,210,0.4)';
      g.fillRect(0, s * (0.12 + k * 0.085), s, s * 0.05);
    }
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = 'rgba(190,80,50,0.8)';
    g.beginPath(); g.ellipse(s * 0.62, s * 0.62, s * 0.08, s * 0.045, 0, 0, TAU); g.fill();
    g.restore();
  }
  // terminator shadow for depth
  const sh = g.createRadialGradient(s * 0.35, s * 0.35, s * 0.2, s * 0.5, s * 0.5, s * 0.55);
  sh.addColorStop(0, 'rgba(0,0,0,0)');
  sh.addColorStop(1, 'rgba(0,0,10,0.65)');
  g.fillStyle = sh;
  g.beginPath(); g.arc(s / 2, s / 2, s / 2 - 1, 0, TAU); g.fill();
  return c;
}
