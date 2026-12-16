// MILE HIGH
// Game night at the stadium under the lights, seen from the blimp: a photo-real field with orange
// and navy end zones (hybrid backdrop), and a live offense in orange against a navy defense.
//  - THROW: touch the quarterback and drag to where you want the ball. Let go and it spirals out
//    in a real 3D arc (it rises toward you and its shadow races across the turf). A flick is a
//    bullet; a slow drag is a high lob that sails over defenders. Reach the end zone: TOUCHDOWN,
//    with flame cannons in the end zone. Miss and it's INCOMPLETE.
//  - DRAW THE PLAY: before the snap, trace a route with your finger starting on a receiver.
//    The receivers then run your play, and keep it for the next snap.
//  - DEFENCE: every cup is a defender with a reach ring; a low pass through it gets picked off.
//  - Slap the edge of the table: the crowd stomps and an orange wave runs along the stands.
//  - Nobody playing? The offense runs plays by itself.
//  - Music: stomp-stomp-CLAP from the crowd on the beat, players bounce, and a drop sets off the
//    end-zone flame cannons.

import { glowSprite, clamp, rand, loadImage } from '../fx.js';
import { sfx } from '../sfx.js';
import { proj, drawShadow, drawPlayer, Tracker, Fireworks3D, Flames, stadiumSfx, textAt, Callouts, inMenuZone, font } from './stadium-common.js';

// --- geometry traced from bg-milehigh.jpg (canvas px, 1920 x 982)
const END = [75, 1846];
const GOAL = [230, 1693];
const SIDE = [138, 845];
const CY = 491;
const YD = (GOAL[1] - GOAL[0]) / 100; // px per yard
const ORANGE = '251,79,20';
const NAVY = '40,80,170';
const START_YD = 25;

const ROUTES = {
  GO: [[0, 0], [760, 0]],
  SLANT: [[0, 0], [70, 0], [420, -250]],
  OUT: [[0, 0], [250, 0], [300, 150]],
  POST: [[0, 0], [280, 0], [640, -260]],
  CORNER: [[0, 0], [280, 0], [580, 210]],
  CURL: [[0, 0], [330, 0], [290, -40]],
  DIG: [[0, 0], [300, 0], [330, -380]],
};
const ROUTE_NAMES = Object.keys(ROUTES);

export default class MileHighScene {
  static id = 'milehigh';
  static touchFx = 'touch'; // touch FX layer: trails + ripples, no cup glow (cups / table are game pieces)
  static cupArt = true;
  static title = 'Mile High';
  static kind = 'ambient';
  static backdrop = { image: 'bg-milehigh.jpg', fx: 'still', dim: 1, snow: 0.22, veil: 0.08, atmos: [0.04, 0.05, 0.12], vignette: 0.35, edgeFrost: 0.25 };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.ownSounds = true;
    this.imgO = loadImage('fb-orange.png');
    this.imgD = loadImage('fb-navy.png');
    this.horse = loadImage('mh-horse.png');
    this.ballSpr = makeBallSprites();
    this.tracker = new Tracker(this.W, this.H);
    this.fw = new Fireworks3D();
    this.flames = new Flames();
    this.calls = new Callouts();
    this.pings = []; // rings where a cup was set down
    this._buildCrowd();
    this.reset();
  }

  reset() {
    this.time = 0;
    this.dir = 1;
    this.losYd = START_YD;
    this.custom = [null, null, null]; // drawn routes (relative), per receiver
    this.stats = { td: 0, int: 0, comp: 0, att: 0 };
    this.waves = [];
    this.ball = null;
    this.drawing = new Map(); // track id -> receiver index (route being traced)
    this.idle = 0;
    this.horseGlow = 0;
    this.beatHop = 0;
    this.clapFlash = 0;
    this.lastSlap = [-9, -9];
    this.setupPlay(true);
  }

  destroy() {}

  get los() { return this.dir > 0 ? GOAL[0] + this.losYd * YD : GOAL[1] - this.losYd * YD; }

  // ------------------------------------------------------------------ formation
  setupPlay(instant) {
    const d = this.dir, L = this.los;
    const P = (x, y, team, role, extra = {}) => ({ hx: x, hy: y, x, y, z: 0, team, role, heading: team === 'O' ? (d > 0 ? 0 : Math.PI) : d > 0 ? Math.PI : 0, phase: Math.random() * 6, speed: 0, ...extra });
    const players = [];
    this.qb = P(L - 95 * d, CY, 'O', 'QB');
    players.push(this.qb);
    players.push(P(L - 170 * d, CY + 50, 'O', 'RB'));
    for (let k = -2; k <= 2; k++) players.push(P(L - 24 * d, CY + k * 44, 'O', 'OL'));
    this.wr = [P(L - 16 * d, CY - 275, 'O', 'WR'), P(L - 16 * d, CY + 275, 'O', 'WR'), P(L - 36 * d, CY - 165, 'O', 'WR')];
    this.wr.forEach((w, i) => { w.idx = i; players.push(w); });
    for (const k of [-66, -22, 22, 66]) players.push(P(L + 30 * d, CY + k, 'D', 'DL'));
    this.db = [P(L + 125 * d, CY - 275, 'D', 'CB', { man: 0 }), P(L + 125 * d, CY + 275, 'D', 'CB', { man: 1 }), P(L + 160 * d, CY - 150, 'D', 'CB', { man: 2 }), P(L + 390 * d, CY + 40, 'D', 'S', { man: -1 })];
    players.push(...this.db);
    // keep old bodies so everyone jogs to the new spots instead of teleporting
    if (!instant && this.players) {
      const old = { O: this.players.filter((p) => p.team === 'O'), D: this.players.filter((p) => p.team === 'D') };
      const used = new Set();
      for (const p of players) {
        let best = null, bd = 1e9;
        for (const o of old[p.team]) {
          if (used.has(o)) continue;
          const dd = (o.x - p.hx) ** 2 + (o.y - p.hy) ** 2;
          if (dd < bd) { bd = dd; best = o; }
        }
        if (best) { used.add(best); p.x = best.x; p.y = best.y; }
      }
    }
    this.players = players;
    this.routes = this.wr.map((w, i) => this.routeFor(i));
    this.state = instant ? 'presnap' : 'reset';
    this.t = 0;
    this.carrier = null;
    this.aim = null;
    this.ball = null;
    this.sacked = false;
  }

  // A receiver's route in absolute canvas px (custom drawn, or a random playbook route).
  routeFor(i) {
    const w = this.wr[i], d = this.dir;
    let rel = this.custom[i];
    let pts;
    if (rel) pts = rel.map(([fx, ly]) => [w.hx + fx * d, w.hy + ly]);
    else {
      const name = ROUTE_NAMES[(Math.random() * ROUTE_NAMES.length) | 0];
      const side = Math.sign(w.hy - CY) || 1;
      pts = ROUTES[name].map(([f, l]) => [w.hx + f * d, w.hy + l * side]);
    }
    return pts.map(([x, y]) => [clamp(x, END[0] + 20, END[1] - 20), clamp(y, SIDE[0] + 26, SIDE[1] - 26)]);
  }

  // Where receiver i will be after running for time s along its route.
  routePos(i, s) {
    const pts = this.routes[i];
    let dist = Math.max(0, s * 260 - 30); // short build-up
    for (let k = 1; k < pts.length; k++) {
      const L = Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
      if (dist <= L) {
        const f = dist / L;
        return [pts[k - 1][0] + (pts[k][0] - pts[k - 1][0]) * f, pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * f];
      }
      dist -= L;
    }
    return pts[pts.length - 1];
  }

  // ------------------------------------------------------------------ crowd
  _buildCrowd() {
    const fans = [];
    const cols = ['#fb4f14', '#fb4f14', '#d9480f', '#f4f4f4', '#2a4f9a', '#1d3c78', '#fb4f14', '#ff7a3d'];
    const heads = ['#e8c4a0', '#c99a72', '#8d5a3b', '#5b3a26', '#fb4f14', '#1d3c78', '#f4f4f4'];
    for (const band of [0, 1]) {
      for (let r = 0; r < 3; r++) {
        const y = band ? this.H - 16 - r * 19 : 16 + r * 19;
        for (let x = 24 + (r % 2) * 6; x < this.W - 20; x += 12.5) {
          if (x > 820 && x < 1100) continue; // the menu button's spot
          if (Math.random() < 0.08) continue;
          fans.push({ x: x + rand(-2, 2), y: y + rand(-2, 2), band, c: cols[(Math.random() * cols.length) | 0], h: heads[(Math.random() * heads.length) | 0], ph: Math.random() * 6 });
        }
      }
    }
    this.fans = fans;
    // fan sprites: [shirt+head] combos cached on demand
    this.fanCache = new Map();
  }

  fanSprite(f, up) {
    const key = f.c + f.h + up;
    let c = this.fanCache.get(key);
    if (c) return c;
    c = document.createElement('canvas');
    c.width = c.height = 26;
    const g = c.getContext('2d');
    g.translate(13, 13);
    if (up) {
      g.strokeStyle = f.c;
      g.lineWidth = 2.8;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(-4, 0); g.lineTo(-10, -7);
      g.moveTo(4, 0); g.lineTo(10, -7);
      g.stroke();
    }
    g.fillStyle = 'rgba(0,0,0,0.55)';
    g.beginPath(); g.ellipse(0.8, 1.2, 6.6, 4.6, 0, 0, 6.283); g.fill();
    g.fillStyle = f.c;
    g.beginPath(); g.ellipse(0, 0.5, 5.8, 3.8, 0, 0, 6.283); g.fill();
    g.fillStyle = f.h;
    g.beginPath(); g.arc(0, -0.5, 2.8, 0, 6.283); g.fill();
    this.fanCache.set(key, c);
    return c;
  }

  stompWave(band, x) {
    if (this.time - this.lastSlap[band] < 0.3) return;
    this.lastSlap[band] = this.time;
    this.waves.push({ band, x, t: 0 });
    if (this.waves.length > 6) this.waves.shift();
    stadiumSfx.stomp(x / this.W, 0.5);
    setTimeout(() => stadiumSfx.stomp(x / this.W, 0.45), 230);
    setTimeout(() => stadiumSfx.clap(x / this.W, 0.5), 470);
  }

  // ------------------------------------------------------------------ play logic
  snap(byHuman) {
    this.state = 'live';
    this.t = 0;
    this.idle = 0;
    this.byHuman = byHuman;
    this.autoThrowAt = byHuman ? 4.2 : rand(1.4, 2.1);
    for (const p of this.players) { p.x = p.hx; p.y = p.hy; }
    stadiumSfx.thump(this.qb.x / this.W, 0.5);
    sfx.play('click', { x: this.qb.x / this.W, vol: 0.5 });
  }

  // Throw from the QB to (tx, ty). fast = a flicked bullet, else a lob.
  throwTo(tx, ty, fast) {
    if (this.ball || this.state !== 'live') return;
    const qb = this.qb;
    const plan = (x, y) => {
      const D = Math.hypot(x - qb.x, y - qb.y);
      const T = (0.5 + D / 1100) * (fast ? 0.78 : 1.18);
      return { D, T };
    };
    // aim assist: lead the receiver who will be nearest the spot when the ball gets there
    let { T } = plan(tx, ty);
    let best = null, bd = 210;
    for (let pass = 0; pass < 2; pass++) {
      best = null; bd = 210;
      this.wr.forEach((w, i) => {
        const [px, py] = this.predictWR(i, T);
        const d = Math.hypot(px - tx, py - ty);
        if (d < bd) { bd = d; best = { i, px, py }; }
      });
      if (best) {
        tx = best.px;
        ty = best.py;
        T = plan(tx, ty).T;
      }
    }
    const D = Math.hypot(tx - qb.x, ty - qb.y);
    const apex = (40 + D * 0.32) * (fast ? 0.55 : 1.35);
    this.ball = { x0: qb.x, y0: qb.y, x: qb.x, y: qb.y, z: 50, tx, ty, T, t: 0, apex, spin: 0, trail: [], state: 'air', target: best ? best.i : -1, tipped: new Set() };
    this.stats.att++;
    sfx.play('whoosh', { x: qb.x / this.W, vol: 0.5, pitch: fast ? 1.4 : 0.9 });
  }

  predictWR(i, ahead) {
    const w = this.wr[i];
    if (this.state === 'live') return this.routePos(i, this.t + ahead);
    return [w.x, w.y];
  }

  // Most open receiver (for the auto quarterback).
  openReceiver() {
    let best = 0, bs = -1;
    this.wr.forEach((w, i) => {
      const [px, py] = this.predictWR(i, 0.9);
      let near = 1e9;
      for (const d of this.db) near = Math.min(near, Math.hypot(d.x - px, d.y - py));
      for (const c of this.cupDefs()) near = Math.min(near, Math.hypot(c.x - px, c.y - py) - 60);
      const score = near + (px - this.los) * this.dir * 0.25 + Math.random() * 60;
      if (score > bs) { bs = score; best = i; }
    });
    return best;
  }

  cupDefs() {
    return this.app.cups.cups.map((c) => ({ id: c.id, x: c.x * this.W, y: c.y * this.H }));
  }

  endPlay(kind, text, sub, x, y) {
    this.state = 'dead';
    this.t = 0;
    this.result = kind;
    this.calls.list = []; // one verdict at a time
    const [cx, cy] = [clamp(x ?? 960, 640, 1280), CY]; // verdicts sit mid-field, readable from both sides
    const big = kind === 'td';
    const glow = kind === 'int' ? NAVY : ORANGE;
    this.calls.add(text, big ? 960 : cx, big ? CY : cy, { px: big ? 104 : 74, color: kind === 'int' ? '#cfe0ff' : '#ffffff', glow, gap: big ? 150 : 95, life: big ? 3.6 : 2.4, sub });
  }

  touchdown(p) {
    this.stats.td++;
    this.endPlay('td', 'TOUCHDOWN!', 'MILE HIGH!', 960, CY);
    const ez = this.dir > 0 ? [GOAL[1], END[1]] : [END[0], GOAL[0]];
    const ex = (ez[0] + ez[1]) / 2;
    this.flameBurst(this.dir > 0 ? 1 : 0, 2);
    for (let i = 0; i < 5; i++) this.fw.launch(ex + rand(-60, 60), rand(200, 780), ex - this.dir * rand(100, 400), rand(220, 760), rand(380, 560), i % 2 ? ORANGE : '255,255,255', 0.3 + i * 0.25);
    this.horseGlow = 1;
    this.stompWave(0, ex);
    this.stompWave(1, ex);
    sfx.play('horn', { x: ex / this.W, vol: 0.7 });
    sfx.play('cheer', { x: ex / this.W, vol: 0.9 });
    setTimeout(() => sfx.play('win', { vol: 0.5 }), 600);
    this.app.backdrop.splash(ex / this.W, 0.5, 2.5, 3);
    p.spike = 0;
  }

  // Flame cannons along an end zone (0 = left/orange, 1 = right/navy).
  flameBurst(side, rounds = 1) {
    // cannons along the goal line and at the back corners (kept in from the edge: tall flames lean
    // outward in perspective)
    const gx = side ? GOAL[1] + 14 : GOAL[0] - 14, bx = side ? END[1] - 60 : END[0] + 60;
    for (let r = 0; r < rounds; r++) {
      const t0 = r * 0.9;
      [180, 335, 491, 647, 802].forEach((y, i) => this.flames.fire(gx, y, { dur: 0.7, height: 360, delay: t0 + Math.abs(i - 2) * 0.07 }));
      for (const y of [300, 682]) this.flames.fire(bx, y, { dur: 0.5, height: 200, delay: t0 + 0.25 });
      setTimeout(() => sfx.play('fire', { x: gx / this.W, vol: 0.7 }), t0 * 1000);
    }
  }

  // ------------------------------------------------------------------ update
  update(dt, field) {
    this.time += dt;
    this.t += dt;
    const W = this.W, H = this.H, d = this.dir;
    const m = this.app.music;
    this.tracker.update(dt, field.touches);
    this.horseGlow = Math.max(0, this.horseGlow - dt * 0.4);
    this.beatHop = Math.max(0, this.beatHop - dt * 5);
    this.clapFlash = Math.max(0, this.clapFlash - dt * 4);
    if (field.touches.length) this.idle = 0;
    else this.idle += dt;

    // slap the edge: the crowd stomps
    for (const tr of this.tracker.started) {
      if (inMenuZone(tr.x, tr.y, H)) continue;
      if (tr.y < 105) this.stompWave(0, tr.x);
      else if (tr.y > H - 105) this.stompWave(1, tr.x);
    }

    // input by state
    if (this.state === 'presnap') {
      for (const tr of this.tracker.started) {
        if (tr.y < 105 || tr.y > H - 105) continue;
        if (Math.hypot(tr.x - this.qb.x, tr.y - this.qb.y) < 125) { this.aimId = tr.id; this.snap(true); break; }
        // a finger on a receiver starts tracing a route
        let bi = -1, bd = 90;
        this.wr.forEach((w, i) => { const dd = Math.hypot(tr.x - w.x, tr.y - w.y); if (dd < bd) { bd = dd; bi = i; } });
        if (bi >= 0) { this.drawing.set(tr.id, bi); sfx.play('tick', { x: tr.x / W, vol: 0.4 }); }
      }
      for (const tr of this.tracker.tracks) {
        if (!this.drawing.has(tr.id)) continue;
        const L = tr.path.length;
        if (L > (tr._ticks || 0) + 4) { tr._ticks = L; sfx.play('tick', { x: tr.x / W, vol: 0.15, pitch: 1.4 }); }
      }
      for (const tr of this.tracker.ended) this.finishRoute(tr);
      if (this.idle > 12 && !this.drawing.size) this.snap(false);
    } else if (this.state === 'live') {
      for (const tr of this.tracker.ended) this.finishRoute(tr);
      const aimTr = this.tracker.tracks.find((t) => t.id === this.aimId);
      if (aimTr) this.aim = { x: aimTr.x, y: aimTr.y };
      const endedAim = this.tracker.ended.find((t) => t.id === this.aimId);
      if (endedAim && !this.ball) {
        this.aimId = null;
        const moved = this.aim && Math.hypot(this.aim.x - this.qb.x, this.aim.y - this.qb.y) > 100;
        if (moved) this.throwTo(this.aim.x, this.aim.y, endedAim.speed > 700);
        else this.autoThrowAt = Math.min(this.autoThrowAt, this.t + 0.9);
        this.aim = null;
      }
      if (!this.ball && this.t > this.autoThrowAt && !this.sacked) {
        if (aimTr && this.aim && Math.hypot(this.aim.x - this.qb.x, this.aim.y - this.qb.y) > 100) this.throwTo(this.aim.x, this.aim.y, false);
        else {
          const i = this.openReceiver();
          const [px, py] = this.predictWR(i, 0.9);
          this.throwTo(px, py, Math.random() < 0.4);
        }
        this.aimId = null;
        this.aim = null;
      }
      this.updateLive(dt);
    } else if (this.state === 'run') {
      this.updateRun(dt);
    } else if (this.state === 'dead') {
      if (this.ball) this.updateLooseBall(dt);
      if (this.carrier && this.carrier.spike !== undefined) this.carrier.spike += dt;
      if (this.t > (this.result === 'td' ? 3.6 : 2.6)) this.nextPlay();
    } else if (this.state === 'reset') {
      let moving = false;
      for (const p of this.players) {
        const dx = p.hx - p.x, dy = p.hy - p.y, dd = Math.hypot(dx, dy);
        if (dd > 3) {
          moving = true;
          const st = Math.min(dd, 330 * dt);
          p.x += (dx / dd) * st;
          p.y += (dy / dd) * st;
          p.heading = turn(p.heading, Math.atan2(dy, dx), dt * 8);
          p.phase += dt * 12;
        } else p.heading = turn(p.heading, p.team === 'O' ? (d > 0 ? 0 : Math.PI) : d > 0 ? Math.PI : 0, dt * 6);
      }
      if (!moving || this.t > 2.5) { this.state = 'presnap'; this.t = 0; for (const p of this.players) { p.x = p.hx; p.y = p.hy; } }
    }

    // crowd waves
    for (const w of this.waves) w.t += dt;
    this.waves = this.waves.filter((w) => w.t < 2);

    // music: stomp, stomp, CLAP
    if (m) {
      if (m.onBeat) {
        const k = m.count % 4;
        if (k === 0 || k === 1) { this.beatHop = 1; stadiumSfx.stomp(0.5, 0.28); }
        else if (k === 2) { this.clapFlash = 1; stadiumSfx.clap(0.5, 0.3); }
      }
      if (m.drop) {
        this.flameBurst(0, 1);
        this.flameBurst(1, 1);
        sfx.play('boom', { vol: 0.6 });
        this.horseGlow = 1;
        this.stompWave(0, 300);
        this.stompWave(1, 1620);
      }
    }

    this.flames.update(dt);
    this.fw.update(dt);
    this.calls.update(dt);
    this.pings = this.pings.filter((p) => (p.t += dt) < 0.8);
  }

  finishRoute(tr) {
    const i = this.drawing.get(tr.id);
    if (i === undefined) return;
    this.drawing.delete(tr.id);
    if (this.state !== 'presnap') return;
    const w = this.wr[i];
    const pts = [[w.hx, w.hy]];
    for (const p of tr.path) {
      const l = pts[pts.length - 1];
      if (Math.hypot(p.x - l[0], p.y - l[1]) > 28) pts.push([p.x, p.y]);
    }
    let len = 0;
    for (let k = 1; k < pts.length; k++) len += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
    if (len < 90) return;
    this.custom[i] = pts.map(([x, y]) => [(x - w.hx) * this.dir, y - w.hy]);
    this.routes[i] = this.routeFor(i);
    sfx.play('chime', { x: w.x / this.W, vol: 0.45, pitch: 1.2 + i * 0.15 });
    this.calls.add('PLAY CALLED', clamp(w.x + this.dir * 260, 520, 1400), clamp(w.y, 340, 640), { px: 40, color: '#ffd9c7', glow: ORANGE, gap: 70, life: 1.3 });
  }

  updateLive(dt) {
    const d = this.dir, qb = this.qb;
    // receivers run their routes; if a ball is coming their way they go and get it
    this.wr.forEach((w, i) => {
      let [tx, ty] = this.routePos(i, this.t);
      const b = this.ball;
      const homing = b && b.state === 'air' && b.target === i && b.T - b.t < 1.3;
      if (homing) { tx = b.tx; ty = b.ty; }
      this.moveTo(w, tx, ty, homing ? 380 : 300, dt);
    });
    // QB drops back
    this.moveTo(qb, qb.hx - d * 45, qb.hy, 120, dt);
    for (const p of this.players) {
      if (p.role === 'OL') this.moveTo(p, p.hx - d * 12, p.hy, 50, dt);
      if (p.role === 'RB') this.moveTo(p, p.hx + d * 10, p.hy - 40, 80, dt);
      if (p.role === 'DL') {
        // rush the passer (the line holds them up for a while)
        const push = this.t < 1.2 ? 20 : 58;
        this.moveTo(p, qb.x, qb.y + (p.hy - CY) * 0.3, push, dt);
        if (!this.ball && !this.sacked && Math.hypot(p.x - qb.x, p.y - qb.y) < 40) this.sack(p);
      }
    }
    // man coverage, a step slower than the receivers
    for (const db of this.db) {
      if (db.man >= 0) {
        const w = this.wr[db.man];
        // trail a step behind, on the inside shoulder
        this.moveTo(db, w.x - d * 26, w.y + Math.sign(CY - w.y) * 30, 240, dt);
      } else {
        let deep = this.wr[0];
        for (const w of this.wr) if ((w.x - deep.x) * d > 0) deep = w;
        this.moveTo(db, Math.max(deep.x * d + 120, db.hx * d) * d, (deep.y + CY) / 2, 225, dt);
      }
    }
    if (this.ball) this.updateBall(dt);
  }

  sack(p) {
    this.sacked = true;
    p.z = 0;
    stadiumSfx.thump(this.qb.x / this.W, 0.8);
    stadiumSfx.whistle(0.5, 0.4);
    this.losYd = clamp(this.losYd - 7, 1, 95);
    this.endPlay('sack', 'SACKED!', 'LOSS OF 7', this.qb.x, this.qb.y);
  }

  updateBall(dt) {
    const b = this.ball;
    b.t += dt;
    b.spin += dt * 34;
    const k = Math.min(1, b.t / b.T);
    b.x = b.x0 + (b.tx - b.x0) * k;
    b.y = b.y0 + (b.ty - b.y0) * k;
    b.z = 50 + (32 - 50) * k + 4 * b.apex * k * (1 - k);
    b.trail.push({ x: b.x, y: b.y, z: b.z });
    if (b.trail.length > 18) b.trail.shift();
    // defenders: a cup has a long reach; the man defenders only get a hand on it close up
    for (const c of this.cupDefs()) {
      const dd = Math.hypot(c.x - b.x, c.y - b.y);
      if (dd < 100 && b.z < 120 && k > 0.12) return this.intercept(c.x, c.y, 'cup');
    }
    for (const db of this.db) {
      if (k < 0.7 || b.tipped.has(db) || Math.hypot(db.x - b.x, db.y - b.y) > 32 || b.z > 75) continue;
      b.tipped.add(db);
      const r = Math.random();
      if (r < 0.15) return this.intercept(db.x, db.y, db);
      if (r < 0.35) { this.endPlay('inc', 'BROKEN UP!', 'INCOMPLETE', b.x, b.y); this.dropBall(); stadiumSfx.whistle(b.x / this.W); return; }
    }
    if (k >= 1) {
      let best = null, bd = 80;
      this.wr.forEach((w, i) => {
        const dd = Math.hypot(w.x - b.x, w.y - b.y) - (i === b.target ? 60 : 0); // the intended man can dive for it
        if (dd < bd) { bd = dd; best = w; }
      });
      if (best) this.catchBall(best);
      else {
        this.endPlay('inc', 'INCOMPLETE', null, b.x, b.y);
        this.dropBall();
        stadiumSfx.whistle(b.x / this.W, 0.45);
        sfx.play('buzz', { x: b.x / this.W, vol: 0.2 });
      }
    }
  }

  dropBall() {
    const b = this.ball;
    if (!b) return;
    const k = Math.min(1, b.t / b.T);
    b.state = 'loose';
    b.vx = ((b.tx - b.x0) / b.T) * 0.5 * (k < 1 ? 0.6 : 1);
    b.vy = ((b.ty - b.y0) / b.T) * 0.5 * (k < 1 ? 0.6 : 1);
    b.vz = 60;
    b.bounces = 0;
    stadiumSfx.thump(b.x / this.W, 0.35);
  }

  updateLooseBall(dt) {
    const b = this.ball;
    if (b.state !== 'loose') return;
    b.spin += dt * 10;
    b.vz -= 900 * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.z += b.vz * dt;
    if (b.z < 6) {
      b.z = 6;
      b.vz = Math.abs(b.vz) * 0.45;
      b.vx *= 0.6;
      b.vy *= 0.6;
      if (b.bounces++ < 3) stadiumSfx.thump(b.x / this.W, 0.2);
    }
    b.trail.push({ x: b.x, y: b.y, z: b.z });
    if (b.trail.length > 10) b.trail.shift();
  }

  catchBall(w) {
    this.stats.comp++;
    this.ball = null;
    this.carrier = w;
    w.z = 0;
    w.leap = 0;
    this.state = 'run';
    this.t = 0;
    stadiumSfx.thump(w.x / this.W, 0.7);
    sfx.play('cheer', { x: w.x / this.W, vol: 0.5 });
    this.calls.add('CAUGHT!', clamp(w.x, 520, 1400), clamp(w.y, 340, 640), { px: 50, color: '#ffe2d4', glow: ORANGE, gap: 75, life: 1.1 });
  }

  intercept(x, y, who) {
    const b = this.ball;
    this.stats.int++;
    this.ball = null;
    stadiumSfx.thump(x / this.W, 0.8);
    stadiumSfx.whistle(x / this.W, 0.4);
    sfx.play('buzz', { x: x / this.W, vol: 0.25 });
    this.app.backdrop.splash(x / this.W, y / this.H, 1.4, 1.6);
    if (who !== 'cup') { who.z = 0; who.leap = 0; this.carrier = who; }
    else this.cupPick = { x, y, t: 0 };
    this.endPlay('int', 'INTERCEPTED!', who === 'cup' ? 'THE CUP READ IT' : 'PICKED OFF', x, y);
    this.flip = true;
  }

  updateRun(dt) {
    const c = this.carrier, d = this.dir;
    c.leap = (c.leap || 0) + dt;
    c.z = c.leap < 0.35 ? Math.sin((c.leap / 0.35) * Math.PI) * 34 : 0;
    // run for the end zone, cutting away from the closest defender
    let nd = null, ndd = 1e9;
    for (const p of this.players) {
      if (p.team !== 'D') continue;
      const dd = Math.hypot(p.x - c.x, p.y - c.y);
      if (dd < ndd) { ndd = dd; nd = p; }
    }
    let ty = c.y;
    if (nd && ndd < 220) ty += (c.y > nd.y ? 1 : -1) * 120;
    ty = clamp(ty, SIDE[0] + 40, SIDE[1] - 40);
    this.moveTo(c, c.x + d * 200, ty, 310, dt);
    for (const p of this.players) {
      if (p.team !== 'D') continue;
      const sp = p.role === 'DL' ? 150 : 268;
      this.moveTo(p, c.x + d * 20, c.y, sp, dt);
    }
    for (const p of this.players) if (p.team === 'O' && p !== c) p.phase += dt * 4;
    // into the end zone?
    if ((d > 0 && c.x > GOAL[1] + 8) || (d < 0 && c.x < GOAL[0] - 8)) return this.touchdown(c);
    // tackled by a defender or wrapped up by a cup
    const cupHit = this.cupDefs().some((q) => Math.hypot(q.x - c.x, q.y - c.y) < 70);
    if ((nd && ndd < 30) || cupHit || this.t > 3) {
      const gain = Math.round(((c.x - this.los) * d) / YD);
      this.losYd = clamp(this.losYd + gain, 1, 95);
      stadiumSfx.thump(c.x / this.W, 0.9);
      stadiumSfx.whistle(c.x / this.W, 0.35);
      this.endPlay('tackle', gain >= 10 ? 'FIRST DOWN!' : 'TACKLED', gain >= 0 ? `GAIN OF ${gain}` : `LOSS OF ${-gain}`, c.x, c.y);
      if (gain >= 10) sfx.play('cheer', { x: c.x / this.W, vol: 0.4 });
    }
  }

  nextPlay() {
    if (this.result === 'td' || this.flip) {
      this.dir = -this.dir;
      this.losYd = START_YD;
      this.flip = false;
      this.custom = this.custom.map((r) => r); // drawn plays carry over (mirrored by dir)
    }
    this.cupPick = null;
    this.setupPlay(false);
  }

  moveTo(p, tx, ty, speed, dt) {
    const dx = tx - p.x, dy = ty - p.y, dd = Math.hypot(dx, dy);
    if (dd < 2) { p.speed = 0; return; }
    const st = Math.min(dd, speed * dt);
    p.x += (dx / dd) * st;
    p.y += (dy / dd) * st;
    const want = Math.atan2(dy, dx);
    const before = p.heading;
    p.heading = turn(p.heading, want, dt * 9);
    p.lean = clamp(angDiff(p.heading, before) / Math.max(dt, 0.001) * 0.04, -0.3, 0.3);
    p.speed = st / Math.max(dt, 0.001);
    p.phase += dt * (6 + p.speed / 25);
  }

  onEvent(name, e) {
    const x = (e.x ?? 0.5) * this.W, y = (e.y ?? 0.5) * this.H;
    if (name === 'cupAdded') {
      sfx.play('clink', { x: e.x, vol: 0.4 });
      stadiumSfx.thump(e.x, 0.4);
      this.pings.push({ x, y, t: 0 });
    } else if (name === 'bounce') {
      this.flameBurst(Math.random() < 0.5 ? 0 : 1, 1);
    }
  }

  // ------------------------------------------------------------------ render
  render(ctx) {
    const W = this.W, H = this.H, t = this.time, d = this.dir;
    const m = this.app.music;

    // painted turf: end zone lettering and the horse at midfield
    this.renderPaint(ctx);

    // line of scrimmage and the first-down line, like the TV broadcast
    if (this.state !== 'dead') {
      const los = this.los, fd = clamp(los + d * 10 * YD, GOAL[0], GOAL[1]);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = 'rgba(80,150,255,0.35)';
      ctx.fillRect(los - 4, SIDE[0], 8, SIDE[1] - SIDE[0]);
      ctx.fillStyle = 'rgba(255,220,40,0.4)';
      ctx.fillRect(fd - 4, SIDE[0], 8, SIDE[1] - SIDE[0]);
      ctx.restore();
    }

    // routes: chalk lines with arrowheads, like a playbook
    if (this.state === 'presnap' || this.state === 'live' || this.state === 'reset') {
      const a = this.state === 'live' ? 0.35 : 0.85;
      this.routes.forEach((r, i) => drawRoute(ctx, r, this.custom[i] ? `rgba(255,150,90,${a})` : `rgba(255,255,255,${a * 0.75})`, this.custom[i] ? 7 : 5, t));
    }
    for (const tr of this.tracker.tracks) {
      const i = this.drawing.get(tr.id);
      if (i === undefined) continue;
      const pts = [[this.wr[i].x, this.wr[i].y], ...tr.path.map((p) => [p.x, p.y])];
      drawRoute(ctx, pts, 'rgba(255,170,110,0.95)', 9, t);
    }

    // cups are defenders: navy reach rings
    for (const c of this.cupDefs()) {
      const threat = this.ball && this.ball.state === 'air' && Math.hypot(c.x - this.ball.x, c.y - this.ball.y) < 260;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = threat ? 0.9 : 0.5;
      ctx.drawImage(glowSprite(NAVY, 64), c.x - 120, c.y - 120, 240, 240);
      ctx.strokeStyle = threat ? 'rgba(150,200,255,0.95)' : 'rgba(110,160,255,0.6)';
      ctx.lineWidth = threat ? 7 : 5;
      ctx.setLineDash([12, 10]);
      ctx.lineDashOffset = t * 25;
      ctx.beginPath();
      ctx.arc(c.x, c.y, 100, 0, 6.283);
      ctx.stroke();
      ctx.restore();
      // the defender stands in front of the cup, facing the quarterback
      const a = Math.atan2(this.qb.y - c.y, this.qb.x - c.x);
      const jump = threat ? Math.abs(Math.sin(t * 6)) * 18 : 0;
      drawPlayer(ctx, this.imgD, c.x + Math.cos(a) * 58, c.y + Math.sin(a) * 58, 84, a, { z: jump });
    }

    // players, far ones first
    const hop = this.beatHop * 10;
    const list = [...this.players].sort((p, q) => p.z - q.z || p.y - q.y);
    for (const p of list) {
      const run = p.speed > 20 || this.state === 'reset';
      const bob = run ? Math.abs(Math.sin(p.phase)) * 5 : 0;
      let z = p.z + bob + (this.state === 'presnap' ? hop : 0);
      let heading = p.heading;
      if (p === this.carrier && p.spike !== undefined) { z += Math.max(0, Math.sin(p.spike * 5)) * 30; heading += p.spike * 8; }
      const glow = p === this.carrier ? (p.team === 'O' ? ORANGE : NAVY) : this.ball && this.ball.target >= 0 && this.wr[this.ball.target] === p ? '255,200,150' : null;
      drawPlayer(ctx, p.team === 'O' ? this.imgO : this.imgD, p.x, p.y, p.role === 'OL' || p.role === 'DL' ? 92 : 84, heading, { z, lean: (p.lean || 0) + (run ? Math.sin(p.phase) * 0.06 : 0), glow });
    }

    // the quarterback's aim: a 3D arc preview to the finger
    if (this.state === 'live' && this.aim && !this.ball) this.renderAim(ctx);
    // presnap: a pulsing ring on the QB
    if (this.state === 'presnap') {
      const pulse = 0.5 + 0.5 * Math.sin(t * 4);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = `rgba(${ORANGE},${0.45 + pulse * 0.4})`;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(this.qb.x, this.qb.y, 70 + pulse * 10, 0, 6.283);
      ctx.stroke();
      ctx.restore();
    }

    if (this.ball) this.renderBall(ctx, this.ball);
    if (this.cupPick) {
      this.cupPick.t += 1 / 60;
      const p = proj(this.cupPick.x, this.cupPick.y, 40);
      ctx.drawImage(this.ballSpr[0], p.x - 20, p.y - 12, 40, 24);
    }

    this.flames.render(ctx);
    this.fw.render(ctx);
    this.renderCrowd(ctx);
    this.renderStrips(ctx);
    for (const p of this.pings) {
      const k = p.t / 0.8;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = `rgba(${NAVY},${1 - k})`;
      ctx.lineWidth = 10 * (1 - k) + 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 40 + k * 200, 0, 6.283);
      ctx.stroke();
      ctx.restore();
    }
    this.calls.render(ctx);
  }

  renderPaint(ctx) {
    ctx.save();
    // end zone lettering, reading from each end (decoration, painted on the turf)
    ctx.globalAlpha = 0.5;
    ctx.font = font(78, 900);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = 'rgba(10,20,50,0.7)';
    ctx.lineWidth = 6;
    for (const [x, rot, text] of [[(END[0] + GOAL[0]) / 2, -Math.PI / 2, 'MILE HIGH'], [(END[1] + GOAL[1]) / 2, Math.PI / 2, '5280']]) {
      ctx.save();
      ctx.translate(x, CY);
      ctx.rotate(rot);
      ctx.strokeText(text, 0, 0);
      ctx.fillText(text, 0, 0);
      ctx.restore();
    }
    ctx.restore();
    // the bucking horse at midfield, one facing each side
    if (this.horse.ready) {
      const g = this.horseGlow;
      ctx.save();
      for (const flip of [0, 1]) {
        ctx.save();
        ctx.translate(960, flip ? CY - 120 : CY + 120);
        if (flip) ctx.rotate(Math.PI);
        const s = 210 * (1 + g * 0.15);
        ctx.globalAlpha = 0.2 + g * 0.6;
        if (g > 0.05) {
          ctx.globalCompositeOperation = 'lighter';
          ctx.drawImage(glowSprite(ORANGE, 128), -s, -s, s * 2, s * 2);
          ctx.globalCompositeOperation = 'source-over';
        }
        ctx.drawImage(this.horse, -s / 2, -s / 2, s, s);
        ctx.restore();
      }
      ctx.restore();
    }
  }

  renderAim(ctx) {
    const qb = this.qb, a = this.aim;
    const D = Math.hypot(a.x - qb.x, a.y - qb.y);
    const apex = (40 + D * 0.32) * 1.35;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = 'rgba(255,200,150,0.9)';
    for (let i = 1; i < 24; i++) {
      const k = i / 24;
      const p = proj(qb.x + (a.x - qb.x) * k, qb.y + (a.y - qb.y) * k, 50 - 18 * k + 4 * apex * k * (1 - k));
      const r = 4.5 * p.s;
      ctx.globalAlpha = 0.35 + 0.6 * k;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, 6.283);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = `rgba(${ORANGE},0.95)`;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(a.x, a.y, 46, 0, 6.283);
    ctx.moveTo(a.x - 66, a.y); ctx.lineTo(a.x - 26, a.y);
    ctx.moveTo(a.x + 26, a.y); ctx.lineTo(a.x + 66, a.y);
    ctx.moveTo(a.x, a.y - 66); ctx.lineTo(a.x, a.y - 26);
    ctx.moveTo(a.x, a.y + 26); ctx.lineTo(a.x, a.y + 66);
    ctx.stroke();
    ctx.restore();
  }

  renderBall(ctx, b) {
    drawShadow(ctx, b.x, b.y, b.z, 12);
    // spiral contrail: a ribbon twisting around the flight path
    if (b.trail.length > 2) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      let prev = null;
      b.trail.forEach((q, i) => {
        const k = i / b.trail.length;
        const tw = Math.sin(b.spin * 0.5 - i * 0.9) * 9 * k;
        const p = proj(q.x, q.y + tw, q.z + tw * 0.5, {});
        if (prev) {
          ctx.strokeStyle = `rgba(255,${180 + k * 60},${120 + k * 100},${k * 0.7})`;
          ctx.lineWidth = 7 * k * p.s;
          ctx.beginPath();
          ctx.moveTo(prev.x, prev.y);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
        }
        prev = p;
      });
      ctx.restore();
    }
    const p = proj(b.x, b.y, b.z);
    const head = b.state === 'air' ? Math.atan2(b.ty - b.y0, b.tx - b.x0) : Math.atan2(b.vy, b.vx);
    const frame = Math.floor(b.spin) % this.ballSpr.length;
    const s = p.s * p.s * 1.05;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.45;
    ctx.drawImage(glowSprite('255,220,180', 64), -34 * s, -34 * s, 68 * s, 68 * s);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.rotate(head);
    ctx.drawImage(this.ballSpr[frame], -24 * s, -15 * s, 48 * s, 30 * s);
    ctx.restore();
  }

  renderCrowd(ctx) {
    const m = this.app.music;
    const stomp = this.beatHop;
    ctx.save();
    for (const f of this.fans) {
      let lift = stomp * 0.35;
      for (const w of this.waves) {
        if (w.band !== f.band) continue;
        const r = w.t * 1100, dd = Math.abs(Math.abs(f.x - w.x) - r);
        if (dd < 140) lift = Math.max(lift, (1 - dd / 140) * (1 - w.t / 2));
      }
      const idle = Math.sin(this.time * 3 + f.ph) * 0.05;
      const z = (lift + Math.max(0, idle)) * 30;
      const p = proj(f.x, f.y, z);
      const S = 26 * p.s * (1 + lift * 0.3);
      ctx.drawImage(this.fanSprite(f, lift > 0.35), p.x - S / 2, p.y - S / 2, S, S);
      if (lift > 0.25) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = lift * 0.6;
        ctx.drawImage(glowSprite(ORANGE, 64), p.x - 22, p.y - 22, 44, 44);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      }
    }
    // the clap: camera-flash sparkle through the stands
    if (this.clapFlash > 0.05) {
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < this.fans.length; i += 7) {
        const f = this.fans[(i + Math.floor(this.time * 30)) % this.fans.length];
        ctx.globalAlpha = this.clapFlash * 0.8;
        ctx.drawImage(glowSprite('255,255,255', 64), f.x - 12, f.y - 12, 24, 24);
      }
    }
    ctx.restore();
  }

  // Sideline strips between the stands and the field: scoreboard + instructions, facing each side.
  renderStrips(ctx) {
    const s = this.stats;
    const score = `TD ${s.td}   INT ${s.int}   COMP ${s.comp}/${s.att}`;
    const hints = ['DRAG FROM THE QB TO THROW', 'TRACE A ROUTE FROM A RECEIVER', 'CUPS ARE DEFENDERS', 'SLAP THE EDGE TO STOMP'];
    const hint = this.state === 'live' && this.byHuman ? 'LET GO TO THROW' : hints[Math.floor(this.time / 4) % hints.length];
    for (const [y, rot, xs] of [[879, 0, [430, 1460]], [103, Math.PI, [1490, 460]]]) {
      textAt(ctx, hint, xs[0], y, rot, { px: 30, weight: 900, color: '#ffd2bf', halo: 0.85 });
      textAt(ctx, score, xs[1], y, rot, { px: 28, weight: 900, color: '#ffffff', halo: 0.85 });
    }
  }
}

// --------------------------------------------------------------------------------- helpers

function turn(a, b, k) {
  return a + clamp(angDiff(b, a), -k, k);
}
function angDiff(b, a) {
  let d = b - a;
  while (d > Math.PI) d -= 6.283;
  while (d < -Math.PI) d += 6.283;
  return d;
}

function drawRoute(ctx, pts, color, width, t) {
  if (pts.length < 2) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = width + 6;
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.setLineDash([22, 12]);
  ctx.lineDashOffset = -t * 40;
  ctx.stroke();
  ctx.setLineDash([]);
  // arrowhead
  const [x1, y1] = pts[pts.length - 1], [x0, y0] = pts[Math.max(0, pts.length - 2)];
  const a = Math.atan2(y1 - y0, x1 - x0);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x1 + Math.cos(a) * 18, y1 + Math.sin(a) * 18);
  ctx.lineTo(x1 + Math.cos(a + 2.4) * 18, y1 + Math.sin(a + 2.4) * 18);
  ctx.lineTo(x1 + Math.cos(a - 2.4) * 18, y1 + Math.sin(a - 2.4) * 18);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

// A football in 8 spin frames: the laces roll around as it spirals.
function makeBallSprites() {
  const out = [];
  for (let f = 0; f < 8; f++) {
    const c = document.createElement('canvas');
    c.width = 48;
    c.height = 30;
    const g = c.getContext('2d');
    g.translate(24, 15);
    const grd = g.createLinearGradient(0, -12, 0, 12);
    grd.addColorStop(0, '#b0622c');
    grd.addColorStop(0.5, '#7a3a14');
    grd.addColorStop(1, '#4a2208');
    g.fillStyle = grd;
    g.strokeStyle = 'rgba(0,0,0,0.7)';
    g.lineWidth = 2;
    g.beginPath();
    g.ellipse(0, 0, 21, 12, 0, 0, 6.283);
    g.fill();
    g.stroke();
    // white stripes near the tips
    g.strokeStyle = 'rgba(255,255,255,0.8)';
    g.lineWidth = 2;
    for (const sx of [-13, 13]) { g.beginPath(); g.ellipse(sx, 0, 2, 10.5, 0, 0, 6.283); g.stroke(); }
    // the laces, rolling with the spin
    const ly = Math.sin((f / 8) * 6.283) * 8;
    const vis = Math.cos((f / 8) * 6.283);
    if (vis > -0.3) {
      g.globalAlpha = clamp(vis + 0.3, 0, 1);
      g.strokeStyle = '#ffffff';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(-7, ly); g.lineTo(7, ly);
      for (let i = -6; i <= 6; i += 3) { g.moveTo(i, ly - 2.5); g.lineTo(i, ly + 2.5); }
      g.stroke();
    }
    out.push(c);
  }
  return out;
}
