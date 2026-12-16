// COORS FIELD
// A night game at the ballpark in LoDo, seen from the blimp: a photo-real stadium (hybrid backdrop)
// with a live layer on top. The famous row of purple seats at 5,280 ft glows in the upper deck.
//  - SWING: swipe (or tap) through home plate. The ball flies in a real 3D arc (it grows and drifts
//    as it climbs, its shadow stays on the grass); the harder the swipe, the further it goes.
//    Clear the wall for a HOME RUN: fireworks over the outfield, the organ plays "Charge!".
//  - BUILD THE DEFENCE: every cup on the field is a fielder with a catch zone. Fly balls into a
//    zone get run down and caught (and they can rob a home run at the wall).
//  - FILL THE STANDS: touch the stands and fans pour into the seats; sell the place out.
//  - Sweep a hand along the stands at the edge to start a wave around the ballpark.
//  - Hits put runners on base; ghost runners from games gone by round the bases all night.
//  - HOVER near home plate: your bat appears in your hand, the strike zone lights up, the pitcher
//    gets ready, and an aim line from the plate shows where your hit will go (steer it by where
//    your hand is; hold longer to charge the power). TOUCH = swing along that line.
//    HOVER over the stands: a spotlight on the seats and the fans there get on their feet.
//  - Music: the crowd stomps on every beat, the light towers pulse, the organ plays "Charge!",
//    and a drop sets off a fireworks salvo.

import { glowSprite, clamp, rand, loadImage } from '../fx.js';
import { sfx } from '../sfx.js';
import { Hands } from './hands.js';
import { CAM, proj, drawShadow, drawPlayer, Tracker, Fireworks3D, stadiumSfx, bothSides, textAt, Callouts, segDist, crossesPoly, pointInPoly, inMenuZone } from './stadium-common.js';

// --- geometry traced from bg-coors.jpg (canvas px, 1920 x 982)
const HOME = [345, 518];
const BASES = [[345, 518], [619, 753], [898, 540], [665, 347]];
const MOUND = [624, 530];
const PXFT = 3.77; // canvas px per foot (centre field wall = 413 ft)
const FOUL = [Math.atan2(68 - 518, 1315 - 345), Math.atan2(982 - 518, 870 - 345)]; // 3B line, 1B line angles
const WALL = [[1300, 10], [1320, 28], [1450, 50], [1560, 80], [1660, 115], [1750, 165], [1810, 215], [1860, 290], [1890, 380], [1902, 480], [1903, 580], [1895, 700], [1880, 800], [1860, 900], [1838, 982], [1790, 1150], [1650, 1400]];
const FRONT = [[1300, 20], [1100, 70], [960, 130], [800, 170], [660, 205], [500, 250], [400, 290], [320, 330], [260, 390], [225, 460], [212, 540], [220, 620], [250, 690], [300, 760], [380, 830], [470, 890], [520, 930], [600, 982], [640, 1012]];
const FIELD_POLY = [...FRONT, [1990, 1012], [1990, -12], [1300, -12]];
const PURPLE = [[118, 268], [160, 205], [200, 170], [260, 130], [330, 95], [420, 60], [520, 30], [620, 12], [730, -4]];
const BOWL = [900, 560]; // centre the stands curve around (for the wave)
const TOWERS = [[92, 14], [1812, 12], [34, 972]];

const PURPLE_RGB = '150,80,255';
const SHIRTS = ['#5b2a9a', '#6f3fc0', '#18181e', '#26262e', '#8d96a0', '#3a2a5a', '#5b2a9a', '#b9c1ca'];
const HEADS = ['#b08f74', '#8f6a4f', '#6b4630', '#3e2a1e', '#1e1826', '#4b2484', '#9aa3ad', '#a07f66'];
const FW = ['170,100,255', '220,200,255', '255,255,255', '190,200,215', '255,120,220'];

const CATCH_R = 190; // a cup fielder's zone

// A wooden bat, top-down, knob at the left, barrel to the right (+x). Cached.
let batSpr = null;
function batSprite() {
  if (batSpr) return batSpr;
  const c = document.createElement('canvas');
  c.width = 200; c.height = 32;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(0,0,0,0.45)';
  g.beginPath(); g.moveTo(14, 20); g.lineTo(80, 20); g.quadraticCurveTo(150, 30, 190, 28); g.quadraticCurveTo(198, 18, 190, 10); g.closePath(); g.fill();
  const wood = g.createLinearGradient(0, 4, 0, 26);
  wood.addColorStop(0, '#f3d39c'); wood.addColorStop(0.45, '#d9a866'); wood.addColorStop(1, '#8d5f2c');
  g.fillStyle = wood;
  g.beginPath();
  g.moveTo(14, 13); g.lineTo(80, 13.5); g.quadraticCurveTo(140, 4, 186, 5); g.quadraticCurveTo(196, 15, 186, 25); g.quadraticCurveTo(140, 26, 80, 18.5); g.lineTo(14, 19); g.closePath();
  g.fill();
  g.fillStyle = '#2a1f3a'; // grip tape + knob
  g.fillRect(14, 12.5, 40, 7);
  g.beginPath(); g.ellipse(12, 16, 4, 6, 0, 0, 6.283); g.fill();
  return (batSpr = c);
}
const fair = (a) => a >= FOUL[0] && a <= FOUL[1];
// keep pop-up words on the open field, clear of the scoreboards and the plate
const spot = (x, y) => [clamp(x, 560, 1180), clamp(y, 330, 650)];

export default class CoorsFieldScene {
  static id = 'coorsfield';
  static touchFx = 'touch'; // touch FX layer: trails + ripples, no cup glow (cups / table are game pieces)
  static cupArt = true;
  static title = 'Coors Field';
  static kind = 'ambient';
  static backdrop = { image: 'bg-coors.jpg', fx: 'still', dim: 0.82, snow: 0.12, veil: 0.22, atmos: [0.07, 0.04, 0.13], vignette: 0.5 };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.ownSounds = true;
    this.img = loadImage('bb-player.png');
    this.tracker = new Tracker(this.W, this.H);
    this.hands = new Hands();
    this.fw = new Fireworks3D();
    this.calls = new Callouts();
    this.pings = []; // rings where a cup was set down
    this.crowdC = document.createElement('canvas');
    this.crowdC.width = this.W;
    this.crowdC.height = this.H;
    this._makeFanSprites();
    this._buildFans();
    this.skyline = this._makeSkyline(140, 104);
    this.longest = 0;
    this.reset();
  }

  reset() {
    this.time = 0;
    this.balls = [];
    this.runners = [];
    this.ghosts = [0, 2.1].map((u) => ({ u, hop: 0 }));
    this.fielders = new Map();
    this.waves = [];
    this.runs = 0;
    this.outs = 0;
    this.hrs = 0;
    this.lastSwing = -9;
    this.lastWave = -9;
    this.swing = null; // batter swing animation
    this.pitch = null;
    this.nextPitch = 2;
    this.flash = null; // scoreboard message
    this.bump = 0;
    this.lampKick = 0;
    this.sellout = false;
    this.lastFill = 0;
    this._leaveT = 0;
    for (let i = 0; i < this.fanN; i++) this.fanOn[i] = this.fanSeed[i] < 0.42 ? 1 : 0;
    this.fanPop.fill(-1);
    this.dirty = true;
  }

  destroy() {}

  // ------------------------------------------------------------------ crowd
  _makeFanSprites() {
    this.fanSpr = [];
    this.fanUp = [];
    for (let i = 0; i < 16; i++) {
      for (const up of [0, 1]) {
        const c = document.createElement('canvas');
        c.width = c.height = 24;
        const g = c.getContext('2d');
        g.translate(12, 12);
        const shirt = SHIRTS[i % SHIRTS.length], head = HEADS[(i * 5) % HEADS.length];
        if (up) { // arms in the air
          g.strokeStyle = shirt;
          g.lineWidth = 2.6;
          g.lineCap = 'round';
          g.beginPath();
          g.moveTo(-4, 0); g.lineTo(-9, -6);
          g.moveTo(4, 0); g.lineTo(9, -6);
          g.stroke();
        }
        g.fillStyle = 'rgba(0,0,0,0.55)';
        g.beginPath(); g.ellipse(0.8, 1.2, 6.2, 4.4, 0, 0, 6.283); g.fill();
        g.fillStyle = shirt;
        g.beginPath(); g.ellipse(0, 0.6, 5.4, 3.6, 0, 0, 6.283); g.fill();
        g.fillStyle = head;
        g.beginPath(); g.arc(0, -0.4, 2.6, 0, 6.283); g.fill();
        (up ? this.fanUp : this.fanSpr).push(c);
      }
    }
  }

  // Seats: rows parallel to the front of the stands, filling outward to the edge of the table.
  _buildFans() {
    const out = [], grid = new Map(), cell = 9;
    const resample = (pts, step) => {
      const res = [];
      for (let i = 1; i < pts.length; i++) {
        const [ax, ay] = pts[i - 1], [bx, by] = pts[i], L = Math.hypot(bx - ax, by - ay);
        for (let d = 0; d < L; d += step) res.push([ax + ((bx - ax) * d) / L, ay + ((by - ay) * d) / L]);
      }
      return res;
    };
    const normals = FRONT.map((p, i) => {
      const a = FRONT[Math.max(0, i - 1)], b = FRONT[Math.min(FRONT.length - 1, i + 1)];
      let nx = b[1] - a[1], ny = -(b[0] - a[0]);
      const l = Math.hypot(nx, ny) || 1;
      nx /= l; ny /= l;
      if (nx * (p[0] - BOWL[0]) + ny * (p[1] - BOWL[1]) < 0) { nx = -nx; ny = -ny; }
      return [nx, ny];
    });
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let k = 0; k < 48; k++) {
      const off = 26 + k * 15;
      const row = FRONT.map((p, i) => [p[0] + normals[i][0] * off, p[1] + normals[i][1] * off]);
      for (const [x0, y0] of resample(row, 12)) {
        const x = x0 + (rnd() - 0.5) * 3, y = y0 + (rnd() - 0.5) * 3;
        if (x < 8 || y < 8 || x > this.W - 8 || y > this.H - 8) continue;
        if (x > 1180 && y < 60) continue; // past the foul pole, top right: trees
        if (pointInPoly(FIELD_POLY, x, y)) continue;
        let nearPurple = false;
        for (let i = 1; i < PURPLE.length && !nearPurple; i++) if (segDist(x, y, ...PURPLE[i - 1], ...PURPLE[i]) < 14) nearPurple = true;
        if (nearPurple) continue; // keep the purple row visible
        const key = Math.floor(x / cell) + ',' + Math.floor(y / cell);
        if (grid.has(key)) continue;
        grid.set(key, 1);
        let a = Math.atan2(y - BOWL[1], x - BOWL[0]) * 57.2958;
        if (a < 0) a += 360;
        out.push([x, y, a]);
      }
    }
    out.sort((p, q) => p[2] - q[2]);
    const n = (this.fanN = out.length);
    this.fanX = new Float32Array(n);
    this.fanY = new Float32Array(n);
    this.fanA = new Float32Array(n);
    this.fanC = new Uint8Array(n);
    this.fanOn = new Uint8Array(n);
    this.fanPop = new Float32Array(n);
    this.fanSeed = new Float32Array(n);
    out.forEach(([x, y, a], i) => {
      this.fanX[i] = x;
      this.fanY[i] = y;
      this.fanA[i] = a;
      this.fanC[i] = Math.floor(rnd() * 16);
      // clumpy initial crowd: groups of friends
      this.fanSeed[i] = (Math.sin(x * 0.013 + y * 0.021) * 0.5 + 0.5) * 0.6 + rnd() * 0.4;
    });
    this.aMin = out[0][2];
    this.aMax = out[n - 1][2];
    // spatial buckets for filling around a hand
    this.buckets = new Map();
    for (let i = 0; i < n; i++) {
      const key = Math.floor(this.fanX[i] / 80) + ',' + Math.floor(this.fanY[i] / 80);
      if (!this.buckets.has(key)) this.buckets.set(key, []);
      this.buckets.get(key).push(i);
    }
  }

  get fill() {
    let on = 0;
    for (let i = 0; i < this.fanN; i++) on += this.fanOn[i];
    return on / this.fanN;
  }

  _bakeCrowd() {
    const g = this.crowdC.getContext('2d');
    g.clearRect(0, 0, this.W, this.H);
    for (let i = 0; i < this.fanN; i++) {
      if (!this.fanOn[i] || this.fanPop[i] >= 0) continue;
      g.drawImage(this.fanSpr[this.fanC[i]], this.fanX[i] - 12, this.fanY[i] - 12);
    }
    this.dirty = false;
    this.lastFill = this.fill;
  }

  // Fans pour into empty seats around a point.
  fillAround(x, y, r, max) {
    let added = 0;
    const bx = Math.floor(x / 80), by = Math.floor(y / 80), br = Math.ceil(r / 80);
    const cand = [];
    for (let i = bx - br; i <= bx + br; i++) {
      for (let j = by - br; j <= by + br; j++) {
        const b = this.buckets.get(i + ',' + j);
        if (b) for (const f of b) if (!this.fanOn[f] && (this.fanX[f] - x) ** 2 + (this.fanY[f] - y) ** 2 < r * r) cand.push(f);
      }
    }
    while (added < max && cand.length) {
      const f = cand.splice(Math.floor(Math.random() * cand.length), 1)[0];
      this.fanOn[f] = 1;
      this.fanPop[f] = 0;
      added++;
    }
    if (added) this.dirty = true;
    return added;
  }

  startWave(a, dir) {
    if (this.waves.length >= 3) return;
    this.waves.push({ a, dir: dir || (Math.random() < 0.5 ? 1 : -1), t: 0 });
    this.lastWave = this.time;
    sfx.play('cheer', { x: 0.2, vol: 0.35 });
  }

  // ------------------------------------------------------------------ hitting
  // The hit a hand hovering near the plate is lining up: direction from where the hand is
  // (a hand behind the plate pushes the ball out the other way), power from how long it waited.
  aimOf(h) {
    // sideways offset of the hand from the centre-field line steers the hit to the other side
    const c = (FOUL[0] + FOUL[1]) / 2, half = (FOUL[1] - FOUL[0]) / 2;
    const side = (h.x - HOME[0]) * -Math.sin(c) + (h.y - HOME[1]) * Math.cos(c);
    const ang = c - clamp(side / 240, -1, 1) * (half - 0.03);
    const power = clamp(h.hoverTime / 2.2, 0, 1);
    return { ang, ft: 190 + power * 290, power };
  }

  doSwing(vx, vy, speed, tap, aim = null) {
    if (this.time - this.lastSwing < 0.9) return;
    this.lastSwing = this.time;
    this.idle = 0;
    let ang, ft;
    const span = FOUL[1] - FOUL[0];
    if (aim) {
      ang = aim.ang + rand(-0.05, 0.05);
      ft = aim.ft + rand(-25, 25);
    } else if (tap) {
      ang = rand(FOUL[0] - 0.05, FOUL[1] + 0.05);
      ft = rand(190, 455);
    } else {
      if (Math.abs(vx) >= 0.6 * Math.abs(vy)) {
        const a = clamp(Math.atan2(vy, Math.abs(vx)), -1, 1);
        ang = FOUL[0] - 0.08 + ((a + 1) / 2) * (span + 0.16);
      } else ang = rand(FOUL[0] + 0.03, FOUL[1] - 0.03);
      ft = clamp(140 + speed * 0.26 + rand(-30, 30), 110, 480);
    }
    this.swing = { t: 0 };
    this.pitch = null;
    this.nextPitch = 3.5;
    stadiumSfx.crack(0.18);
    this.launch(ang, ft);
  }

  launch(ang, ft) {
    const grounder = ft < 165;
    const liner = !grounder && ft < 280 && Math.random() < 0.5;
    const D = ft * PXFT;
    const b = { x: HOME[0] + 4, y: HOME[1] - 4, z: 22, ang, ft, state: 'fly', t: 0, trail: [], bounces: 0, landed: false, fairCall: null, hr: false, done: 0 };
    if (grounder) {
      const v = D * 1.25;
      b.vx = Math.cos(ang) * v;
      b.vy = Math.sin(ang) * v;
      b.vz = 260;
      b.g = 1600;
      b.fric = (v * v) / (2 * D);
      b.grounder = true;
    } else {
      const T = (0.9 + ft / 190) * (liner ? 0.8 : 1);
      const apex = ft * (liner ? 0.75 : 1.55);
      b.vx = (Math.cos(ang) * D) / T;
      b.vy = (Math.sin(ang) * D) / T;
      b.vz = (4 * apex) / T;
      b.g = (8 * apex) / (T * T);
      b.T = T;
    }
    // where will it come down / cross the wall? (simulate the flight once)
    const sim = { x: b.x, y: b.y, z: b.z, vz: b.vz };
    b.pred = null;
    for (let t = 0; t < 8; t += 1 / 60) {
      const nx = sim.x + b.vx / 60, ny = sim.y + b.vy / 60;
      sim.vz -= b.g / 60;
      const nz = sim.z + sim.vz / 60;
      if (crossesPoly(WALL, sim.x, sim.y, nx, ny)) { b.pred = { x: nx, y: ny, z: nz, t, wall: true }; break; }
      if (nz <= 0) { b.pred = { x: nx, y: ny, z: 0, t, wall: false }; break; }
      sim.x = nx; sim.y = ny; sim.z = nz;
    }
    b.willHR = !grounder && fair(ang) && b.pred && ((b.pred.wall && b.pred.z > 70) || (!b.pred.wall && !pointInPoly(FIELD_POLY, b.pred.x, b.pred.y) && b.pred.x > 700));
    this.assignChaser(b);
    this.balls.push(b);
  }

  // The nearest idle cup fielder runs to where a fly ball will come down (or to the wall).
  assignChaser(b) {
    const ang = b.ang;
    if (b.grounder || !b.pred || !fair(ang) || b.chaser || b.landed || b.hr || b.state !== 'fly') return;
    const left = b.pred.t - b.t;
    if (left < 0.25) return;
    let best = null, bd = b.pred.wall ? 170 : CATCH_R;
    for (const f of this.fielders.values()) {
      if (f.state !== 'idle') continue;
      const d = Math.hypot(f.hx - b.pred.x, f.hy - b.pred.y);
      if (d < bd) { bd = d; best = f; }
    }
    if (best && (!b.pred.wall || b.pred.z < 230)) {
      best.state = 'chase';
      best.ball = b;
      best.tx = b.pred.x - Math.cos(ang) * (b.pred.wall ? 18 : 0);
      best.ty = b.pred.y - Math.sin(ang) * (b.pred.wall ? 18 : 0);
      best.speed = Math.hypot(best.tx - best.x, best.ty - best.y) / Math.max(0.2, left * 0.8);
      b.chaser = best;
    }
  }

  updateBall(b, dt) {
    b.t += dt;
    const px = b.x, py = b.y;
    if (b.state === 'fly') {
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.vz -= b.g * dt;
      b.z += b.vz * dt;
      if (b.grounder) {
        const v = Math.hypot(b.vx, b.vy), nv = Math.max(0, v - b.fric * dt);
        if (v > 0) { b.vx *= nv / v; b.vy *= nv / v; }
        if (b.z <= 0) { b.z = 0; b.vz = Math.abs(b.vz) * 0.45; if (b.vz < 40) b.vz = 0; }
        if (!b.landed && b.t > 0.35) this.landing(b);
        // a cup fielder scoops up a grounder rolling past
        for (const f of this.fielders.values()) {
          if (f.state === 'idle' && Math.hypot(b.x - f.x, b.y - f.y) < 105 && b.z < 30 && !b.out) this.fielded(b, f);
        }
        if (nv < 12) this.dead(b);
      } else if (b.z <= 0 && b.vz < 0) {
        b.z = 0;
        if (!b.landed) this.landing(b);
        b.vz = -b.vz * 0.32;
        b.vx *= 0.55;
        b.vy *= 0.55;
        b.bounces++;
        if (b.vz < 50 || b.bounces > 4) { b.state = 'roll'; b.vz = 0; }
      }
      // the wall: over it is a home run, off it is a bounce back
      if (!b.hr && crossesPoly(WALL, px, py, b.x, b.y)) {
        if (b.z > 70 && fair(b.ang)) this.homeRun(b);
        else if (b.z <= 70) {
          const nx = b.x - HOME[0], ny = b.y - HOME[1], l = Math.hypot(nx, ny);
          const d = (b.vx * nx + b.vy * ny) / l;
          b.vx = (b.vx - (2 * d * nx) / l) * 0.35;
          b.vy = (b.vy - (2 * d * ny) / l) * 0.35;
          b.x = px; b.y = py;
          b.offWall = true;
          if (!b.landed) this.landing(b);
          sfx.play('plunk', { x: b.x / this.W, pitch: 0.5 });
        }
      }
      // foul balls into the seats: a souvenir for somebody
      if (!b.fanCatch && !b.hr && !fair(b.ang) && !pointInPoly(FIELD_POLY, b.x, b.y)) {
        b.fanCatch = true;
        this.calls.add('SOUVENIR!', ...spot(b.x, b.y), { px: 46, color: '#e6d8ff', gap: 70, life: 1.6 });
        this.fillAround(b.x, b.y, 90, 12);
        this.dead(b, 0.6);
      }
    } else if (b.state === 'roll') {
      const v = Math.hypot(b.vx, b.vy), nv = Math.max(0, v - 420 * dt);
      if (v > 0) { b.vx *= nv / v; b.vy *= nv / v; }
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (nv < 10) this.dead(b);
    } else if (b.state === 'caught') {
      // thrown back in to the infield
      b.tt += dt;
      const k = Math.min(1, b.tt / b.tT);
      b.x = b.fx + (MOUND[0] - b.fx) * k;
      b.y = b.fy + (MOUND[1] - b.fy) * k;
      b.z = 30 + Math.sin(k * Math.PI) * b.tH;
      if (k >= 1) b.done = 1;
    } else if (b.state === 'dead') {
      b.deadT -= dt;
      if (b.deadT <= 0) b.done = 1;
    }
    if (b.x < -80 || b.x > this.W + 80 || b.y < -80 || b.y > this.H + 80) {
      if (b.willHR && !b.hr) this.homeRun(b);
      b.done = 1;
    }
    const p = proj(b.x, b.y, b.z, {});
    b.trail.push(p);
    if (b.trail.length > 16) b.trail.shift();
  }

  landing(b) {
    b.landed = true;
    const a = Math.atan2(b.y - HOME[1], b.x - HOME[0]);
    if (b.out || b.hr) return;
    if (!fair(a) && !b.offWall) {
      this.calls.add('FOUL BALL', ...spot(b.x, b.y), { px: 50, color: '#ffffff', gap: 70, life: 1.5 });
      sfx.play('buzz', { x: b.x / this.W, vol: 0.25 });
      return;
    }
    const ft = Math.hypot(b.x - HOME[0], b.y - HOME[1]) / PXFT;
    const bases = b.grounder || ft < 210 ? 1 : ft < 315 || !b.offWall ? 2 : 3;
    const word = ['', 'SINGLE', 'DOUBLE', 'TRIPLE'][bases];
    this.calls.add(word + '!', ...spot(b.x, b.y), { px: 62, color: '#d9c2ff', glow: PURPLE_RGB, gap: 80, life: 1.8, sub: `${Math.round(ft)} FT` });
    sfx.play('cheer', { x: b.x / this.W, vol: 0.45 });
    if (b.chaser) { b.chaser.state = 'return'; b.chaser.ball = null; }
    this.advance(bases);
  }

  fielded(b, f) {
    b.out = true;
    this.out(f.x, f.y, 'OUT!', 'FIELDED');
    f.state = 'scoop';
    f.t = 0;
    this.dead(b, 0.2);
  }

  dead(b, delay = 1) {
    if (b.state === 'dead') return;
    b.state = 'dead';
    b.deadT = delay;
  }

  out(x, y, word, sub) {
    this.outs++;
    stadiumSfx.mitt(x / this.W, 0.8);
    stadiumSfx.organ([72, 76, 79], x / this.W, 0.4, 0.12);
    this.calls.add(word, ...spot(x, y), { px: 74, color: '#ffffff', glow: '190,200,215', gap: 85, life: 1.9, sub });
    this.app.backdrop.splash(x / this.W, y / this.H, 1, 1.4);
    if (this.outs >= 3) {
      setTimeout(() => {
        this.calls.add('SIDE RETIRED', 1300, 491, { px: 64, color: '#d9c2ff', glow: PURPLE_RGB, gap: 120, life: 2.2, sub: 'THREE OUTS' });
        sfx.play('horn', { vol: 0.35 });
      }, 900);
      this.outs = 0;
      this.runners = [];
    }
  }

  homeRun(b) {
    b.hr = true;
    if (b.chaser && b.chaser.state === 'chase') { b.chaser.state = 'return'; b.chaser.ball = null; }
    this.hrs++;
    const ft = Math.round(b.ft);
    const record = ft > this.longest;
    this.longest = Math.max(this.longest, ft);
    this.calls.add('HOME RUN!', 1330, 491, { px: 96, color: '#ffffff', glow: PURPLE_RGB, gap: 150, life: 3.2, sub: `${ft} FT${record && this.hrs > 1 ? ' · LONGEST TONIGHT' : ''}` });
    this.flash = { text: 'HOME RUN!', t: 0 };
    this.salvo(6, 0.25);
    stadiumSfx.charge(0.7, 0.75);
    sfx.play('boom', { x: 0.85, vol: 0.6 });
    sfx.play('cheer', { x: 0.5, vol: 0.8 });
    this.startWave(this.aMin, 1);
    this.fillAround(rand(200, 700), rand(60, 200), 160, 30);
    this.advance(4);
  }

  salvo(n, gap = 0.2) {
    for (let i = 0; i < n; i++) {
      const tx = rand(1200, 1620), ty = rand(170, 810);
      const sx = this.W + 60, sy = clamp(ty + rand(-200, 200), 60, this.H - 60);
      const c = FW[(Math.random() * FW.length) | 0];
      this.fw.launch(sx, sy, tx, ty, rand(420, 620), c, i * gap, Math.random() < 0.3 ? 'ring' : 'peony');
      setTimeout(() => { this.app.backdrop.splash(tx / this.W, ty / this.H, 1.2, 2); sfx.play('boom', { x: tx / this.W, vol: 0.4, pitch: rand(0.8, 1.2) }); }, (i * gap + 1.05) * 1000);
    }
  }

  // Runners move up; a home run clears the bases.
  advance(bases) {
    for (const r of this.runners) r.target = Math.min(4, Math.floor(r.u + 0.01) + bases);
    this.runners.push({ u: 0, target: bases, hop: 0 });
  }

  // ------------------------------------------------------------------ update
  update(dt, field) {
    this.time += dt;
    this.idle = (this.idle || 0) + dt;
    const W = this.W, H = this.H;
    const m = this.app.music;
    this.tracker.update(dt, field.touches);
    this.hands.update(dt, field, W, H);

    // hover at the plate = step in and aim; touch = swing along the aim line
    for (const h of this.hands.list) {
      const dHome = Math.hypot(h.x - HOME[0], h.y - HOME[1]);
      h.atPlate = dHome < 300;
      h.inStands = !h.atPlate && !pointInPoly(FIELD_POLY, h.x, h.y) && !inMenuZone(h.x, h.y, H);
      if (h.atPlate && h.state === 'hover') {
        h.aim = this.aimOf(h);
        if (!this.pitch && this.nextPitch > 0.8) this.nextPitch = 0.8; // the pitcher gets set
      }
      if (h.tapped && h.atPlate) {
        this.doSwing(0, 0, 0, true, h.aim || this.aimOf(h));
        for (const tr of this.tracker.tracks) if (Math.hypot(tr.x - h.x, tr.y - h.y) < 150) tr.used = true;
        h.aim = null;
      }
      // fans under a hovering hand get up and cheer
      if (h.inStands && h.hover > 0.6 && Math.random() < dt * 6) {
        for (let k = 0; k < 4; k++) {
          const i = Math.floor(Math.random() * this.fanN);
          if (this.fanOn[i] && this.fanPop[i] < 0 && Math.hypot(this.fanX[i] - h.x, this.fanY[i] - h.y) < 140) this.fanPop[i] = 0.25;
        }
      }
    }

    // swings: a fast swipe through the plate, or a tap on it
    for (const tr of this.tracker.tracks) {
      const near = Math.hypot(tr.x - HOME[0], tr.y - HOME[1]) < 250;
      if (near && !tr.used && tr.speed > 650 && tr.age > 0.04) { tr.used = true; this.doSwing(tr.vx, tr.vy, tr.speed, false); }
      if (!tr.used && tr.age > 0.6 && Math.hypot(tr.sx - HOME[0], tr.sy - HOME[1]) < 200) { tr.used = true; this.doSwing(0, 0, 0, true); }
    }
    for (const tr of this.tracker.ended) {
      if (!tr.used && Math.hypot(tr.sx - HOME[0], tr.sy - HOME[1]) < 200) this.doSwing(0, 0, 0, true);
    }

    // hands in the stands: fans pour in; a sweep along the edge starts a wave
    this._fillT = (this._fillT || 0) - dt;
    for (const tr of this.tracker.tracks) {
      if (pointInPoly(FIELD_POLY, tr.x, tr.y) || inMenuZone(tr.x, tr.y, H)) continue;
      if (Math.hypot(tr.x - HOME[0], tr.y - HOME[1]) < 250) continue;
      if (this._fillT <= 0 && this.fillAround(tr.x, tr.y, 120, 6)) {
        if (Math.random() < 0.25) sfx.play('pop', { x: tr.x / W, vol: 0.2, pitch: rand(1.2, 1.8) });
      }
      if (tr.speed > 320 && tr.path.length > 2 && this.time - this.lastWave > 1.2) {
        const p0 = tr.path[Math.max(0, tr.path.length - 4)];
        const a0 = Math.atan2(p0.y - BOWL[1], p0.x - BOWL[0]), a1 = Math.atan2(tr.y - BOWL[1], tr.x - BOWL[0]);
        let da = a1 - a0;
        if (da > Math.PI) da -= 6.283;
        if (da < -Math.PI) da += 6.283;
        let a = a1 * 57.2958;
        if (a < 0) a += 360;
        if (Math.abs(da) > 0.02) this.startWave(clamp(a, this.aMin, this.aMax), Math.sign(da));
      }
    }
    if (this._fillT <= 0) this._fillT = 0.07;

    // fans drift out over time, so there's always something to fill
    this._leaveT += dt;
    if (this._leaveT > 1.4) {
      this._leaveT = 0;
      if (this.lastFill > 0.4) {
        for (let k = 0; k < 3; k++) {
          const i = Math.floor(Math.random() * this.fanN);
          if (this.fanOn[i] && this.fanPop[i] < 0) { this.fanOn[i] = 0; this.dirty = true; }
        }
      }
    }
    for (let i = 0; i < this.fanN; i++) {
      if (this.fanPop[i] >= 0) {
        this.fanPop[i] += dt;
        if (this.fanPop[i] > 0.5) { this.fanPop[i] = -1; this.dirty = true; }
      }
    }
    this._bakeT = (this._bakeT || 0) - dt;
    if (this.dirty && this._bakeT <= 0) { this._bakeCrowd(); this._bakeT = 0.2; }
    if (!this.sellout && this.lastFill > 0.95) {
      this.sellout = true;
      this.calls.add('SELLOUT!', 1300, 491, { px: 90, color: '#ffffff', glow: PURPLE_RGB, gap: 140, life: 3, sub: 'A FULL HOUSE AT 5,280 FT' });
      this.flash = { text: 'SELLOUT!', t: 0 };
      this.salvo(8, 0.18);
      stadiumSfx.charge(0.5, 0.7);
      this.startWave(this.aMin, 1);
    } else if (this.sellout && this.lastFill < 0.8) this.sellout = false;

    // waves travel around the bowl
    for (const w of this.waves) w.t += dt;
    this.waves = this.waves.filter((wv) => {
      wv.a += wv.dir * 75 * dt;
      const out = wv.a < this.aMin - 10 || wv.a > this.aMax + 10;
      if (out && !wv.bounced) { wv.bounced = true; wv.dir = -wv.dir; return true; } // and back again
      return !out;
    });

    // cups are fielders
    const seen = new Set();
    for (const c of this.app.cups.cups) {
      seen.add(c.id);
      const cx = c.x * W, cy = c.y * H;
      let f = this.fielders.get(c.id);
      if (!f) {
        // stand just in front of the cup (towards home) so the cup doesn't hide the player
        const a = Math.atan2(HOME[1] - cy, HOME[0] - cx);
        f = { id: c.id, hx: cx + Math.cos(a) * 52, hy: cy + Math.sin(a) * 52, cx, cy, state: 'idle', z: 0, t: 0, phase: Math.random() * 6 };
        f.x = f.hx;
        f.y = f.hy;
        this.fielders.set(c.id, f);
      }
      f.cx = cx;
      f.cy = cy;
    }
    for (const id of [...this.fielders.keys()]) if (!seen.has(id)) this.fielders.delete(id);
    for (const f of this.fielders.values()) this.updateFielder(f, dt);

    for (const b of this.balls) { this.assignChaser(b); this.updateBall(b, dt); }
    this.balls = this.balls.filter((b) => !b.done);

    // runners
    for (const r of this.runners) {
      if (r.u < r.target) {
        const before = Math.floor(r.u);
        r.u = Math.min(r.target, r.u + dt * 0.62);
        r.hop += dt * 11;
        if (Math.floor(r.u) > before && r.u < 4) stadiumSfx.stomp(basePos(r.u)[0] / W, 0.15);
      }
      if (r.u >= 4 && !r.scored) {
        r.scored = true;
        this.runs++;
        this.calls.add('RUN SCORES', HOME[0] + 220, HOME[1], { px: 46, color: '#e6d8ff', glow: PURPLE_RGB, gap: 120, life: 1.6 });
        stadiumSfx.organ([67, 72, 76, 79], 0.15, 0.45, 0.11);
        this.fw.launch(HOME[0] - 60, HOME[1], HOME[0] + 300, HOME[1] + rand(-120, 120), 380, FW[this.runs % FW.length], 0.1);
      }
    }
    this.runners = this.runners.filter((r) => !r.scored);
    for (const g of this.ghosts) {
      g.u = (g.u + dt * 0.24) % 4;
      g.hop += dt * 9;
    }

    // the pitcher keeps the game going between swings
    this.nextPitch -= dt;
    if (!this.pitch && this.nextPitch <= 0) { this.pitch = { t: 0 }; this.nextPitch = rand(3, 4.5); }
    if (this.pitch) {
      this.pitch.t += dt;
      if (this.pitch.t > 0.9) { this.pitch = null; stadiumSfx.mitt(0.15, 0.12); }
    }
    if (this.swing) { this.swing.t += dt; if (this.swing.t > 0.6) this.swing = null; }
    if (this.flash) { this.flash.t += dt; if (this.flash.t > 3) this.flash = null; }

    // music
    this.bump = Math.max(0, this.bump - dt * 5);
    this.lampKick = Math.max(0, this.lampKick - dt * 3);
    if (m) {
      if (m.onBeat) {
        this.bump = 1;
        this.lampKick = Math.max(this.lampKick, 0.6 + m.bass * 0.4);
        stadiumSfx.stomp(0.5, 0.2);
        for (const g of this.ghosts) g.hop = 0;
        if (m.count % 32 === 0) stadiumSfx.charge(0.5, 0.4);
      }
      if (m.drop) {
        this.salvo(8, 0.12);
        this.lampKick = 1.5;
        this.startWave(this.aMin, 1);
        this.flash = { text: 'CHARGE!', t: 0 };
        stadiumSfx.charge(0.5, 0.6);
      }
    }

    this.fw.update(dt);
    this.calls.update(dt);
    this.pings = this.pings.filter((p) => (p.t += dt) < 0.8);
  }

  updateFielder(f, dt) {
    f.t += dt;
    if (f.state === 'chase' && f.ball) {
      const b = f.ball;
      const dx = f.tx - f.x, dy = f.ty - f.y, d = Math.hypot(dx, dy);
      if (d > 4) {
        const step = Math.min(d, f.speed * dt);
        f.x += (dx / d) * step;
        f.y += (dy / d) * step;
        f.heading = Math.atan2(dy, dx);
        f.phase += dt * 14;
      } else f.heading = Math.atan2(HOME[1] - f.y, HOME[0] - f.x);
      // leap at the wall to rob a home run
      const atWall = b.pred && b.pred.wall;
      f.z = atWall && b.t > b.pred.t - 0.35 ? Math.sin(clamp((b.t - b.pred.t + 0.35) / 0.6, 0, 1) * Math.PI) * 70 : 0;
      const bd = Math.hypot(b.x - f.x, b.y - f.y);
      if ((bd < 60 && b.z < 70 + f.z && b.state === 'fly') || (atWall && bd < 80 && b.z < 260 && b.t >= b.pred.t - 0.05 && !b.hr)) {
        // caught!
        b.state = 'caught';
        b.out = true;
        b.fx = f.x; b.fy = f.y; b.tt = 0;
        b.tT = Math.hypot(MOUND[0] - f.x, MOUND[1] - f.y) / 900 + 0.3;
        b.tH = 60;
        this.out(f.x, f.y, atWall ? 'ROBBED!' : 'OUT!', atWall ? 'HOME RUN STOLEN' : 'CAUGHT');
        if (atWall) sfx.play('cheer', { x: f.x / this.W, vol: 0.7 });
        f.state = 'return';
        f.ball = null;
        f.catchT = 0;
      }
      if (b.done || b.hr || b.state === 'dead' || b.state === 'roll') { f.state = 'return'; f.ball = null; }
    } else if (f.state === 'return' || f.state === 'scoop') {
      if (f.state === 'scoop' && f.t < 0.5) return;
      f.z = Math.max(0, f.z - dt * 300);
      const dx = f.hx - f.x, dy = f.hy - f.y, d = Math.hypot(dx, dy);
      if (d < 4) { f.state = 'idle'; f.x = f.hx; f.y = f.hy; return; }
      const step = Math.min(d, 260 * dt);
      f.x += (dx / d) * step;
      f.y += (dy / d) * step;
      f.heading = Math.atan2(dy, dx);
      f.phase += dt * 10;
    } else {
      f.heading = Math.atan2(HOME[1] - f.y, HOME[0] - f.x);
    }
    if (f.catchT !== undefined) f.catchT += dt;
  }

  onEvent(name, e) {
    const x = (e.x ?? 0.5) * this.W, y = (e.y ?? 0.5) * this.H;
    if (name === 'cupAdded') {
      sfx.play('clink', { x: e.x, vol: 0.4 });
      stadiumSfx.mitt(e.x, 0.4);
      this.pings.push({ x, y, t: 0 });
    } else if (name === 'bounce') {
      this.salvo(3, 0.2);
    }
  }

  // ------------------------------------------------------------------ render
  render(ctx) {
    const W = this.W, H = this.H, t = this.time;
    const m = this.app.music;
    const beat = m ? m.bass : 0;

    // light towers: hot lamp heads and a pool of light on the stands below
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const [x, y] of TOWERS) {
      const k = 0.75 + this.lampKick * 0.5 + Math.sin(t * 2 + x) * 0.04;
      ctx.globalAlpha = 0.35 * k;
      ctx.drawImage(glowSprite('255,245,225', 128), x - 230, y - 230, 460, 460);
      ctx.globalAlpha = Math.min(1, 0.8 * k);
      ctx.drawImage(glowSprite('255,255,245', 64), x - 60, y - 60, 120, 120);
    }
    // the purple row at 5,280 ft
    const pr = 0.5 + 0.25 * Math.sin(t * 1.6) + beat * 0.5 + this.lampKick * 0.3;
    ctx.globalAlpha = clamp(pr, 0.2, 1);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const [w, a] of [[34, 0.25], [16, 0.55], [6, 0.9]]) {
      ctx.strokeStyle = `rgba(${PURPLE_RGB},${a})`;
      ctx.lineWidth = w;
      ctx.beginPath();
      PURPLE.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
    }
    // a light chase running along the row
    const chase = (t * 0.35) % 1;
    const seg = Math.floor(chase * (PURPLE.length - 1)), f = chase * (PURPLE.length - 1) - seg;
    const cx = PURPLE[seg][0] + (PURPLE[seg + 1][0] - PURPLE[seg][0]) * f, cy = PURPLE[seg][1] + (PURPLE[seg + 1][1] - PURPLE[seg][1]) * f;
    ctx.globalAlpha = 0.9;
    ctx.drawImage(glowSprite('210,170,255', 64), cx - 50, cy - 50, 100, 100);
    ctx.restore();
    // its label, along the row, facing the top side (the bottom side gets it on the scoreboard)

    // the crowd (one blit; on a beat everyone jumps, which in perspective scales from the camera)
    const s = 1 + this.bump * 0.01;
    ctx.globalAlpha = 0.92;
    if (s !== 1) {
      ctx.save();
      ctx.translate(CAM.cx, CAM.cy);
      ctx.scale(s, s);
      ctx.drawImage(this.crowdC, -CAM.cx, -CAM.cy);
      ctx.restore();
    } else ctx.drawImage(this.crowdC, 0, 0);
    ctx.globalAlpha = 1;
    this.renderLiveFans(ctx);
    textAt(ctx, 'ONE MILE HIGH · 5,280 FT', 300, 150, Math.atan2(95 - 205, 330 - 160) + Math.PI + 0.12, { px: 28, weight: 900, color: '#e3d0ff', halo: 0.85 });

    // home plate: the swing zone
    const ready = this.time - this.lastSwing > 0.9;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const pulse = 0.5 + 0.5 * Math.sin(t * 3);
    ctx.strokeStyle = `rgba(${PURPLE_RGB},${ready ? 0.35 + pulse * 0.3 : 0.15})`;
    ctx.lineWidth = 6;
    ctx.setLineDash([18, 14]);
    ctx.lineDashOffset = -t * 30;
    ctx.beginPath();
    ctx.arc(HOME[0], HOME[1], 120, 0, 6.283);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // ghost runners from games gone by
    for (const g of this.ghosts) {
      for (let k = 4; k >= 0; k--) {
        const u = (g.u - k * 0.035 + 4) % 4;
        const [x, y, hd] = basePos(u);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = k ? 0.12 * (5 - k) / 5 : 0.5;
        ctx.drawImage(glowSprite('200,160,255', 64), x - 40, y - 40, 80, 80);
        ctx.restore();
        if (!k) drawPlayer(ctx, this.img, x, y, 78, hd, { z: Math.abs(Math.sin(g.hop)) * 6, alpha: 0.45, glow: '170,120,255' });
      }
    }

    // fielders (cups)
    for (const f of this.fielders.values()) {
      const hot = f.state === 'chase';
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = `rgba(${PURPLE_RGB},${hot ? 0.75 : 0.32})`;
      ctx.lineWidth = hot ? 6 : 4;
      ctx.setLineDash([10, 12]);
      ctx.lineDashOffset = t * 20;
      ctx.beginPath();
      ctx.arc(f.cx, f.cy, CATCH_R, 0, 6.283);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 0.5;
      ctx.drawImage(glowSprite(PURPLE_RGB, 64), f.cx - 70, f.cy - 70, 140, 140);
      ctx.restore();
      const run = f.state === 'chase' || f.state === 'return';
      drawPlayer(ctx, this.img, f.x, f.y, 86, f.heading ?? 0, { z: f.z + (run ? Math.abs(Math.sin(f.phase)) * 4 : 0), lean: run ? Math.sin(f.phase) * 0.12 : 0 });
    }

    // runners on base
    for (const r of this.runners) {
      const [x, y, hd] = basePos(r.u);
      const moving = r.u < r.target;
      drawPlayer(ctx, this.img, x, y, 84, moving ? hd : Math.atan2(HOME[1] - y, HOME[0] - x), { z: moving ? Math.abs(Math.sin(r.hop)) * 7 : 0, lean: moving ? Math.sin(r.hop) * 0.1 : 0, glow: moving ? '200,170,255' : null });
    }

    // pitcher, catcher, batter
    const wind = this.pitch ? clamp(this.pitch.t / 0.35, 0, 1) : 0;
    drawPlayer(ctx, this.img, MOUND[0] + (this.pitch && this.pitch.t > 0.35 ? -8 : 0), MOUND[1], 88, Math.PI + Math.sin(wind * Math.PI) * 0.5, { z: 0 });
    drawPlayer(ctx, this.img, HOME[0] - 40, HOME[1] + 2, 76, 0, { squash: 0.85 });
    this.renderBatter(ctx);
    if (this.pitch && this.pitch.t > 0.35) {
      const k = clamp((this.pitch.t - 0.35) / 0.5, 0, 1);
      const x = MOUND[0] + (HOME[0] - 30 - MOUND[0]) * k, y = MOUND[1] + (HOME[1] - MOUND[1]) * k, z = 40 + Math.sin(k * Math.PI) * 25 - k * 15;
      this.drawBall(ctx, x, y, z, null);
    }

    this.renderBoards(ctx);
    // where each fly ball will come down
    for (const b of this.balls) {
      if (b.state !== 'fly' || b.landed || b.grounder || !b.pred || b.willHR || b.pred.wall) continue;
      const k = clamp(b.t / b.pred.t, 0, 1), r = 70 - k * 40;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = `rgba(200,150,255,${0.5 + k * 0.5})`;
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.arc(b.pred.x, b.pred.y, r, 0, 6.283);
      for (let q = 0; q < 4; q++) {
        const a = q * 1.5708 + t * 2;
        ctx.moveTo(b.pred.x + Math.cos(a) * (r + 6), b.pred.y + Math.sin(a) * (r + 6));
        ctx.lineTo(b.pred.x + Math.cos(a) * (r + 24), b.pred.y + Math.sin(a) * (r + 24));
      }
      ctx.stroke();
      ctx.globalAlpha = 0.25 + k * 0.4;
      ctx.drawImage(glowSprite(PURPLE_RGB, 64), b.pred.x - r, b.pred.y - r, r * 2, r * 2);
      ctx.restore();
    }
    for (const b of this.balls) this.drawBall(ctx, b.x, b.y, b.z, b.trail, b);
    this.fw.render(ctx);

    // a hint at the plate when nobody has swung for a while
    const hintA = clamp((this.idle - 5) / 1.5, 0, 1);
    if (hintA > 0 && !this.calls.list.length) bothSides(ctx, 'SWIPE THROUGH HOME TO SWING', HOME[0] + 30, HOME[1], 170, { px: 30, weight: 900, color: '#efe4ff', alpha: hintA, glow: PURPLE_RGB });
    for (const p of this.pings) {
      const k = p.t / 0.8;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = `rgba(${PURPLE_RGB},${1 - k})`;
      ctx.lineWidth = 10 * (1 - k) + 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 40 + k * 200, 0, 6.283);
      ctx.stroke();
      ctx.restore();
    }
    this.renderHands(ctx);
    this.calls.render(ctx);
  }

  renderHands(ctx) {
    const t = this.time, ready = this.time - this.lastSwing > 0.9;
    for (const h of [...this.hands.list, ...this.hands.fading]) {
      const a = h.hover;
      if (a < 0.03) continue;
      if (h.inStands) {
        // spotlight on the seats
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = a * (0.45 + 0.1 * Math.sin(t * 5));
        ctx.drawImage(glowSprite('225,205,255', 128), h.x - 150, h.y - 150, 300, 300);
        ctx.restore();
        continue;
      }
      if (!h.atPlate) continue;
      const aim = h.aim || this.aimOf(h);
      ctx.save();
      // strike zone glow at the plate
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = a * (0.5 + 0.3 * Math.sin(t * 8));
      ctx.strokeStyle = 'rgb(230,210,255)';
      ctx.lineWidth = 4;
      ctx.translate(HOME[0] + 22, HOME[1] - 10);
      ctx.rotate(-0.73);
      ctx.strokeRect(-26, -34, 52, 68);
      ctx.restore();
      if (ready) {
        // aim line: dotted arc from the plate to where the ball should come down, power fills it
        const D = aim.ft * PXFT, ex = HOME[0] + Math.cos(aim.ang) * D, ey = HOME[1] + Math.sin(aim.ang) * D;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const n = 22;
        for (let i = 1; i <= n; i++) {
          const k = i / n, x = HOME[0] + (ex - HOME[0]) * k, y = HOME[1] + (ey - HOME[1]) * k;
          const z = Math.sin(k * Math.PI) * aim.ft * 0.9;
          const p = proj(x, y, z), lit = ((k - t * 0.9) % 1 + 1) % 1 < 0.15;
          ctx.globalAlpha = a * (lit ? 0.95 : 0.45);
          const r = (lit ? 18 : 12) * p.s;
          ctx.drawImage(glowSprite('210,180,255', 32), p.x - r, p.y - r, r * 2, r * 2);
        }
        // landing target
        ctx.strokeStyle = `rgba(220,200,255,${a * 0.8})`;
        ctx.lineWidth = 4;
        ctx.setLineDash([10, 8]);
        ctx.lineDashOffset = -t * 30;
        ctx.beginPath(); ctx.arc(ex, ey, 34 + aim.power * 20, 0, 6.283); ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
        const label = aim.ft > 405 ? `${Math.round(aim.ft)} FT · GONE?` : `${Math.round(aim.ft)} FT`;
        const [lx, ly] = spot(HOME[0] + (ex - HOME[0]) * 0.55, HOME[1] + (ey - HOME[1]) * 0.55);
        textAt(ctx, label, lx, ly, h.edgeRot ?? h.rot, { px: 28, weight: 900, color: '#efe4ff', halo: 0.8 });
      }
      // the bat in your hand, pointing at the plate, waggling
      const ba = Math.atan2(HOME[1] - h.y, HOME[0] - h.x) + Math.sin(t * 5) * 0.12;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(h.x, h.y);
      ctx.rotate(ba);
      ctx.drawImage(batSprite(), -30, -16);
      ctx.restore();
    }
  }

  renderLiveFans(ctx) {
    // fans standing for the wave, and fans dropping into their seats
    const draw = (i, lift, flash) => {
      const p = proj(this.fanX[i], this.fanY[i], lift * 45);
      const S = 24 * p.s * (1 + lift * 0.45);
      ctx.drawImage(lift > 0.3 ? this.fanUp[this.fanC[i]] : this.fanSpr[this.fanC[i]], p.x - S / 2, p.y - S / 2, S, S);
      if (flash > 0.05) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = flash * 0.55;
        ctx.drawImage(glowSprite('190,140,255', 64), p.x - 22, p.y - 22, 44, 44);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      }
    };
    ctx.save();
    for (const w of this.waves) {
      const lo = lowerBound(this.fanA, w.a - 9), hi = lowerBound(this.fanA, w.a + 9);
      for (let i = lo; i < hi; i++) {
        if (!this.fanOn[i]) continue;
        const d = Math.abs(this.fanA[i] - w.a) / 9;
        const lift = Math.cos(d * Math.PI * 0.5);
        draw(i, lift, lift);
      }
    }
    for (let i = 0; i < this.fanN; i++) {
      const pt = this.fanPop[i];
      if (pt < 0) continue;
      const k = pt / 0.5;
      ctx.globalAlpha = Math.min(1, k * 3);
      draw(i, (1 - k) * 2.2, 1 - k);
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  renderBatter(ctx) {
    const bx = HOME[0] - 6, by = HOME[1] - 52;
    const sw = this.swing ? clamp(this.swing.t / 0.16, 0, 1) : 0;
    drawPlayer(ctx, this.img, bx, by, 88, Math.PI / 2 - sw * 0.6, {});
    // the bat: cocked over the shoulder, then whipped through the zone
    const a = -2.6 + sw * 3.9;
    const hx = bx + 10, hy = by + 14, L = 64;
    ctx.save();
    if (this.swing && this.swing.t < 0.3) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(220,200,255,${0.35 * (1 - this.swing.t / 0.3)})`;
      ctx.beginPath();
      ctx.moveTo(hx, hy);
      ctx.arc(hx, hy, L + 8, -2.6, a);
      ctx.closePath();
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.lineTo(hx + Math.cos(a) * L, hy + Math.sin(a) * L);
    ctx.stroke();
    ctx.strokeStyle = '#d9b27a';
    ctx.lineWidth = 7;
    ctx.stroke();
    ctx.restore();
  }

  drawBall(ctx, x, y, z, trail, b) {
    drawShadow(ctx, x, y, z, 10);
    const p = proj(x, y, z);
    if (trail && trail.length > 2) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      for (let i = 1; i < trail.length; i++) {
        const k = i / trail.length;
        ctx.strokeStyle = b && b.hr ? `rgba(200,160,255,${k * 0.8})` : `rgba(255,255,255,${k * 0.55})`;
        ctx.lineWidth = 10 * k * trail[i].s;
        ctx.beginPath();
        ctx.moveTo(trail[i - 1].x, trail[i - 1].y);
        ctx.lineTo(trail[i].x, trail[i].y);
        ctx.stroke();
      }
      ctx.restore();
    }
    const r = 9 * p.s * p.s;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.6;
    ctx.drawImage(glowSprite('255,255,255', 64), p.x - r * 3, p.y - r * 3, r * 6, r * 6);
    ctx.restore();
    ctx.fillStyle = '#fbfbf6';
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, 6.283);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#d23a3a'; // the stitches
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(p.x - r * 0.9, p.y, r * 0.7, -0.9, 0.9);
    ctx.moveTo(p.x + r * 0.9 + r * 0.7 * Math.cos(Math.PI - 0.9), p.y + r * 0.7 * Math.sin(Math.PI - 0.9));
    ctx.arc(p.x + r * 0.9, p.y, r * 0.7, Math.PI - 0.9, Math.PI + 0.9);
    ctx.stroke();
  }

  // Two scoreboards, one facing each long side, with a little LoDo-and-mountains panorama.
  renderBoards(ctx) {
    const fillPct = Math.round(this.lastFill * 100);
    for (const [x, y, rot] of [[1450, 906, 0], [1450, 76, Math.PI]]) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      const w = 560, h = 128;
      ctx.fillStyle = 'rgba(8,6,16,0.82)';
      ctx.strokeStyle = 'rgba(200,205,215,0.85)';
      ctx.lineWidth = 3;
      roundRect(ctx, -w / 2, -h / 2, w, h, 16);
      ctx.fill();
      ctx.stroke();
      ctx.drawImage(this.skyline, -w / 2 + 12, -h / 2 + 12);
      ctx.strokeStyle = 'rgba(160,110,255,0.7)';
      ctx.lineWidth = 2;
      ctx.strokeRect(-w / 2 + 12, -h / 2 + 12, 140, 104);
      const tx = -w / 2 + 168;
      if (this.flash && this.flash.t < 3) {
        const on = Math.floor(this.flash.t * 6) % 2 === 0;
        textAt(ctx, this.flash.text, tx + 150, 0, 0, { px: 54, weight: 900, color: on ? '#ffffff' : '#c9a6ff', halo: 0 });
        // chase lights around the board
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 14; i++) {
          const u = (i / 14 + this.flash.t * 0.5) % 1;
          const [px, py] = rectPoint(u, w, h);
          ctx.drawImage(glowSprite(PURPLE_RGB, 64), px - 16, py - 16, 32, 32);
        }
      } else {
        textAt(ctx, `RUNS ${this.runs}`, tx, -34, 0, { px: 34, weight: 900, color: '#ffffff', align: 'left', halo: 0 });
        textAt(ctx, `OUTS ${this.outs}`, tx + 168, -34, 0, { px: 34, weight: 900, color: '#c9a6ff', align: 'left', halo: 0 });
        textAt(ctx, this.longest ? `HR ${this.hrs} · BEST ${this.longest} FT` : 'SWIPE HOME TO SWING', tx, 6, 0, { px: 27, weight: 800, color: '#e8e8ef', align: 'left', halo: 0 });
        textAt(ctx, this.fielders.size ? `CROWD ${fillPct}% · ${this.fielders.size} FIELDER${this.fielders.size > 1 ? 'S' : ''}` : `CROWD ${fillPct}% · ADD CUPS`, tx, 42, 0, { px: 26, weight: 800, color: '#b8bfc9', align: 'left', halo: 0 });
      }
      ctx.restore();
    }
  }

  _makeSkyline(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    const sky = g.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#120a2a');
    sky.addColorStop(0.6, '#3a1d6e');
    sky.addColorStop(1, '#6b3fa0');
    g.fillStyle = sky;
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 18; i++) { g.fillStyle = `rgba(255,255,255,${rand(0.3, 0.9)})`; g.fillRect(rand(0, w), rand(0, h * 0.4), 1.2, 1.2); }
    // the Front Range, snow on the peaks
    const peaks = [[0, 62], [18, 44], [34, 54], [52, 30], [70, 50], [88, 38], [104, 56], [122, 34], [140, 52], [150, 46]];
    g.fillStyle = '#2a2244';
    g.beginPath();
    g.moveTo(0, h);
    for (const [x, y] of peaks) g.lineTo(x, y);
    g.lineTo(w, h);
    g.fill();
    g.fillStyle = 'rgba(235,240,255,0.85)';
    for (const [x, y] of peaks) {
      if (y > 50) continue;
      g.beginPath();
      g.moveTo(x - 7, y + 8);
      g.lineTo(x, y);
      g.lineTo(x + 7, y + 8);
      g.fill();
    }
    // LoDo skyline in front
    const bld = [[4, 72, 14], [20, 60, 12], [34, 48, 16], [52, 66, 10], [64, 40, 14], [80, 56, 12], [94, 30, 16], [112, 50, 14], [128, 62, 18]];
    for (const [x, y, bw] of bld) {
      g.fillStyle = '#0c0a16';
      g.fillRect(x, y, bw, h - y);
      g.fillStyle = 'rgba(255,214,140,0.85)';
      for (let yy = y + 4; yy < h - 4; yy += 6) for (let xx = x + 2; xx < x + bw - 2; xx += 4) if (Math.random() < 0.35) g.fillRect(xx, yy, 2, 2);
    }
    g.fillStyle = '#c9d1d8';
    g.fillRect(94 + 7, 22, 2, 8); // antenna
    return c;
  }
}

// Position and running direction at progress u (0..4) around the bases.
function basePos(u) {
  const i = Math.floor(u) % 4, f = u - Math.floor(u);
  const a = BASES[i], b = BASES[(i + 1) % 4];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, Math.atan2(b[1] - a[1], b[0] - a[0])];
}

function lowerBound(arr, v) {
  let lo = 0, hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] < v) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function rectPoint(u, w, h) {
  const per = 2 * (w + h);
  let d = u * per;
  if (d < w) return [-w / 2 + d, -h / 2];
  d -= w;
  if (d < h) return [w / 2, -h / 2 + d];
  d -= h;
  if (d < w) return [w / 2 - d, h / 2];
  d -= w;
  return [-w / 2, h / 2 - d];
}
