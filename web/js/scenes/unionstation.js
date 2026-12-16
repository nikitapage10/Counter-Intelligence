// UNION STATION
// Downtown Denver on a snowy Christmas night, seen from above: a photo-real aerial of Union Station
// (hybrid backdrop) with a live, stylized layer on top. The station roof carries a big neon sign
// that alternates "UNION STATION" / "TRAVEL BY TRAIN", light-rail, commuter and a long silver
// passenger train glide along the real curve of the tracks to the terminal and back out with
// headlights and lit windows, string lights cross the streets, a Christmas tree glows on the snowy
// plaza, the bare trees twinkle with fairy lights, tiny people stroll and cars cruise up the avenue.
// Touch a track: a light sweep runs down the rails and a train arrives (or a waiting one leaves).
// Touch a building: its windows switch to new festive colours (and off again). Touch the station:
// the neon sign flips. Touch the plaza tree: new light colours. Hover a hand: you hold a conductor's
// lantern (it swings, shows the colour of what a touch will do and previews it: a signal chase down
// the rails, the next window colours, the other sign, the next tree lights) and people gather to look.
// Cups get a ring of fairy lights; lifting a cup or a bounce sets off fireworks over downtown.

import { Sparkles, glowSprite, clamp, rand, lerp } from '../fx.js';
import { drawPine } from './pond.js';
import { Fireworks, Path, seeded } from './winter-common.js';
import { sfx } from '../sfx.js';
import { Hands } from './hands.js';

// --- geometry traced from bg-denver.jpg (canvas px, 1920 x 982)
// The light-rail line: terminal at the left (s = 0), curving up and off to the right.
const TRACK_PTS = [
  [[470, 830], [800, 829], [1000, 811], [1200, 742], [1500, 600], [1750, 505], [1990, 438], [2300, 350], [2800, 210]],
  [[470, 860], [800, 859], [1005, 841], [1212, 770], [1515, 628], [1765, 533], [2000, 466], [2310, 378], [2810, 238]],
];
const TRACK_TYPES = [['light', 'long'], ['commuter', 'light']];
const STOP_S = 40; // where the nose stops at the terminal
const STATION = { x0: 830, x1: 1180, y0: 0, y1: 245 }; // the historic station building (touch: flip sign)
const SIGN = { x: 1005, y: 50 }; // neon sign centre on the roof
const ARCHES = [[942, 188], [1000, 185], [1058, 188]];
const PAVILION = [[815, 382], [1222, 382], [1222, 466], [815, 466]];
const TREE = { x: 1025, y: 582, r: 62 };
const BARE_TREES = [[830, 690], [740, 720], [840, 460], [862, 540], [1250, 500], [1340, 480], [1420, 470], [1300, 772], [1350, 800], [650, 650], [760, 600], [1200, 560]];
const BUILDINGS = [
  [[0, 0], [470, 0], [490, 260], [0, 268]],
  [[0, 272], [250, 262], [292, 556], [0, 560]],
  [[160, 350], [392, 348], [372, 600], [300, 790], [160, 790]],
  [[0, 712], [120, 700], [205, 982], [0, 982]],
  [[1585, 0], [1920, 0], [1920, 140], [1605, 140]],
  [[1605, 150], [1920, 145], [1920, 432], [1665, 426]],
  [[1722, 548], [1920, 548], [1920, 905], [1702, 905]],
  [[1182, 892], [1850, 892], [1850, 982], [1182, 982]],
  [[458, 882], [850, 882], [850, 982], [458, 982]],
  PAVILION,
];
// the avenue on the left (cars) and its crossing strands of lights
const AVENUE = [[668, -60], [600, 200], [540, 420], [475, 640], [430, 820], [385, 1050]];
const PED_PATHS = [
  { pts: [[700, 264], [1000, 266], [1300, 262]] },
  { pts: [[905, 500], [1142, 500], [1142, 668], [905, 668]], loop: true },
  { pts: [[540, 792], [730, 790], [920, 792]] },
  { pts: [[712, -10], [640, 260], [580, 480], [520, 720], [505, 800]] },
  { pts: [[1180, 486], [1340, 470], [1520, 452]] },
  { pts: [[880, 470], [880, 600], [880, 760]] },
  { pts: [[1160, 520], [1160, 640], [1240, 700]] },
];

const TYPES = {
  light: { n: [2, 3], len: 118, wid: 36, body: '#eef2f7', roof: '#c9d1dc', stripe: '30,130,235', panto: true },
  commuter: { n: [3, 4], len: 128, wid: 42, body: '#dfe3ea', roof: '#b9c1cc', stripe: '215,35,55', panto: true },
  long: { n: [4, 5], len: 112, wid: 44, body: '#c5ccd6', roof: '#a7b0bc', stripe: '200,40,50', stripe2: '40,80,190', loco: true },
};
const SCALE = 0.78; // train sprite scale to match the photo
const SCHEMES = [
  ['255,70,70', '90,235,120', '255,225,130'], // festive
  ['130,200,255', '225,242,255', '150,140,255'], // ice
  ['255,190,80', '255,230,150'], // gold
  ['255,60,90', '255,255,255'], // candy cane
  ['255,70,70', '255,160,60', '255,240,90', '90,230,120', '90,170,255', '200,120,255'], // rainbow
];
const BULBS = ['255,70,70', '90,235,120', '255,215,90', '100,180,255', '255,140,230'];
const TREE_SCHEMES = [BULBS, ['255,200,110', '255,235,170'], ['255,60,60', '255,255,255'], ['120,200,255', '210,240,255'], ['255,60,60', '80,230,110']];
const COATS = ['#e53935', '#1e88e5', '#43a047', '#fdd835', '#8e24aa', '#fb8c00', '#00acc1', '#d81b60', '#fafafa', '#6d4c41'];
const HATS = ['#3e2723', '#f5f5f5', '#c62828', '#ffd54f', '#212121', '#6d4c41', '#1565c0'];
const CAR_COLS = ['#c62828', '#1565c0', '#eeeeee', '#37474f', '#2e7d32', '#795548', '#9e9e9e', '#f9a825'];

const canvas = (w, h) => {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return c;
};
const pick = (a, r = Math.random) => a[(r() * a.length) | 0];
const easeOut = (t) => 1 - (1 - t) ** 3;
const easeIn = (t) => t * t * t;
const inPoly = (pts, x, y) => {
  let ins = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins;
  }
  return ins;
};
const avenueX = (y) => {
  for (let i = 1; i < AVENUE.length; i++) {
    const [x0, y0] = AVENUE[i - 1], [x1, y1] = AVENUE[i];
    if (y <= y1) return lerp(x0, x1, (y - y0) / (y1 - y0));
  }
  return AVENUE[AVENUE.length - 1][0];
};

export default class UnionStationScene {
  static id = 'unionstation';
  static cupArt = true;
  static title = 'Union Station';
  static kind = 'ambient';
  static backdrop = { image: 'bg-denver.jpg', fx: 'still', dim: 0.82, snow: 0.35, veil: 0.22, atmos: [0.04, 0.06, 0.13], vignette: 0.35, edgeFrost: 0.45 };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.rng = seeded(1881);
    this.time = 0;
    this.tracks = TRACK_PTS.map((pts) => new Path(pts, { step: 10 }));
    this.sprites = {};
    for (const k in TYPES) this.sprites[k] = this._trainSprites(TYPES[k]);
    this.signs = [this._makeSign('UNION STATION', '255,60,60', '#ffe2dc'), this._makeSign('TRAVEL BY TRAIN', '70,180,255', '#e2f4ff')];
    this.treeArt = this._makeTree();
    this._layoutLights();
    this.buildings = BUILDINGS.map((pts, i) => this._makeBuilding(pts, i));
    this.pedPaths = PED_PATHS.map((p) => new Path(p.pts, { loop: !!p.loop }));
    this.lanes = [-26, 26].map((dx) => new Path(AVENUE.map(([x, y]) => [x + dx, y])));
    this.fx = new Sparkles();
    this.fw = new Fireworks();
    this.lantern = makeLantern();
    this.reset();
  }

  reset() {
    this.trains = [null, null];
    this.nextTrain = [1.5, 6];
    this.trainCount = [0, 0];
    this.sweeps = [];
    this.riders = [];
    this.sign = 0;
    this.signT = 0;
    this.signFlick = 0;
    this.treeScheme = 0;
    this.treeFlash = 0;
    this.press = new Map();
    this.fwTimer = rand(35, 55);
    this.booms = [];
    this.buildings.forEach((b, i) => { b.scheme = i % 3 === 1 ? -1 : (i * 2) % SCHEMES.length; b.flare = 0; });
    this.peds = Array.from({ length: 44 }, (_, i) => new Ped(this, i));
    this.cars = Array.from({ length: 9 }, (_, i) => new Car(this, i));
    this.hovers = [];
    this.hands = new Hands();
    this.flares = [];
  }

  // ------------------------------------------------------------------------------ layout

  _makeBuilding(pts, i) {
    const r = seeded(100 + i);
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const box = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
    // window sparkles scattered inside, bulbs along the outline
    const wins = [];
    for (let k = 0; k < 400 && wins.length < 46; k++) {
      const x = lerp(box.x0, box.x1, r()), y = lerp(box.y0, box.y1, r());
      if (x > 6 && x < this.W - 6 && y > 6 && y < this.H - 6 && inPoly(pts, x, y)) wins.push({ x, y, ph: r() * 6.28, c: (r() * 6) | 0 });
    }
    const bulbs = [];
    for (let e = 0; e < pts.length; e++) {
      const [ax, ay] = pts[e], [qx, qy] = pts[(e + 1) % pts.length];
      const n = Math.max(1, Math.round(Math.hypot(qx - ax, qy - ay) / 26));
      for (let k = 0; k < n; k++) {
        const x = lerp(ax, qx, k / n), y = lerp(ay, qy, k / n);
        if (x > 4 && x < this.W - 4 && y > 4 && y < this.H - 4) bulbs.push([x, y]);
      }
    }
    return { pts, box, wins, bulbs, cx: (box.x0 + box.x1) / 2, cy: (box.y0 + box.y1) / 2 };
  }

  _layoutLights() {
    const r = this.rng;
    this.bulbs = [];
    const strand = (x0, y0, x1, y1, sag, step = 17) => {
      const n = Math.max(2, Math.round(Math.hypot(x1 - x0, y1 - y0) / step));
      for (let k = 0; k <= n; k++) {
        const t = k / n;
        this.bulbs.push({ x: lerp(x0, x1, t), y: lerp(y0, y1, t) + Math.sin(t * Math.PI) * sag, c: this.bulbs.length % 5, ph: r() * 6.28 });
      }
    };
    // strands zig-zagging across the avenue
    for (let y = 40; y < this.H; y += 130) {
      const a = avenueX(y), b = avenueX(y + 65);
      strand(a - 78, y, b + 78, y + 65, 10);
      strand(b + 78, y + 65, avenueX(y + 130) - 78, y + 130, 10);
    }
    // swags along the station promenade and the planters
    for (let x = 700; x < 1300; x += 100) strand(x, 252, x + 100, 252, 12);
    for (let x = 530; x < 920; x += 78) strand(x, 778, x + 78, 778, 9);
    // the glass pavilion's roof edge
    for (let e = 0; e < 4; e++) {
      const [ax, ay] = PAVILION[e], [bx, by] = PAVILION[(e + 1) % 4];
      strand(ax, ay, bx, by, 0, 20);
    }
    // fairy lights in the bare plaza trees
    this.trees = BARE_TREES.map(([x, y]) => ({
      x, y, lights: Array.from({ length: 14 }, () => {
        const a = r() * 6.28, d = Math.sqrt(r()) * 40;
        return { dx: Math.cos(a) * d, dy: Math.sin(a) * d, c: (r() * 5) | 0, ph: r() * 6.28 };
      }),
    }));
    this.treeLights = [];
    for (let i = 0; i < 64; i++) {
      const k = i / 64, a = k * 6.28 * 4.5, d = (1 - k) * TREE.r * 0.9 + 6;
      this.treeLights.push({ dx: Math.cos(a) * d, dy: Math.sin(a) * d, c: i % 5 });
    }
  }

  _makeTree() {
    const s = TREE.r * 2 + 60;
    const c = canvas(s, s);
    const g = c.getContext('2d');
    g.save();
    g.filter = 'blur(10px)';
    g.fillStyle = 'rgba(0,0,0,0.55)';
    g.beginPath(); g.arc(s / 2 + 8, s / 2 + 10, TREE.r + 6, 0, 6.28); g.fill();
    g.restore();
    drawPine(g, s / 2, s / 2, TREE.r);
    return c;
  }

  _makeSign(text, rgb, core) {
    const w = 520, h = 140;
    const c = canvas(w, h);
    const g = c.getContext('2d');
    // dark backing board so the neon reads on the snowy roof
    g.fillStyle = 'rgba(6,10,22,0.72)';
    g.beginPath(); g.roundRect(14, 8, w - 28, h - 16, 18); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.18)';
    g.lineWidth = 2;
    g.stroke();
    const draw = (y, rot) => {
      g.save();
      g.translate(w / 2, y);
      if (rot) g.rotate(Math.PI);
      g.font = '900 44px system-ui, "Segoe UI", Arial, sans-serif';
      g.letterSpacing = '3px';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const tw = g.measureText(text).width;
      if (tw > w - 70) g.scale((w - 70) / tw, 1);
      g.shadowColor = `rgb(${rgb})`;
      g.lineJoin = 'round';
      for (const [blur, lw, a] of [[30, 8, 0.55], [16, 5, 0.85]]) {
        g.shadowBlur = blur;
        g.lineWidth = lw;
        g.strokeStyle = `rgba(${rgb},${a})`;
        g.strokeText(text, 0, 0);
      }
      g.shadowBlur = 8;
      g.fillStyle = core;
      g.fillText(text, 0, 0);
      g.restore();
    };
    draw(h / 2 + 32, false);
    draw(h / 2 - 32, true);
    return c;
  }

  _trainSprites(T) {
    const out = { mid: this._carSprite(T, 'mid'), end: this._carSprite(T, 'end') };
    if (T.loco) out.loco = this._carSprite(T, 'loco');
    return out;
  }

  _carSprite(T, kind) {
    const L = kind === 'loco' ? 104 : T.len, Wd = T.wid, m = 14;
    const c = canvas(L + 2 * m, Wd + 2 * m);
    const g = c.getContext('2d');
    g.translate(m, m);
    const nose = kind === 'mid' ? 8 : Wd * 0.48;
    const body = () => { g.beginPath(); g.roundRect(0, 0, L, Wd, [8, nose, nose, 8]); };
    g.fillStyle = 'rgba(0,0,0,0.45)';
    g.beginPath(); g.roundRect(3, 4, L, Wd, [8, nose, nose, 8]); g.fill();
    body();
    g.fillStyle = kind === 'loco' ? '#36445a' : T.body;
    g.fill();
    // lit side windows
    g.save();
    g.shadowColor = 'rgba(255,200,110,1)';
    g.shadowBlur = 10;
    g.fillStyle = '#ffe2a0';
    const wEnd = kind === 'mid' ? L - 10 : L - Wd * 0.7;
    if (kind === 'loco') { g.fillRect(L - 34, 2.5, 10, 4); g.fillRect(L - 34, Wd - 6.5, 10, 4); }
    else for (let x = 10; x < wEnd - 8; x += 15) { g.fillRect(x, 2.5, 9, 4); g.fillRect(x, Wd - 6.5, 9, 4); }
    g.restore();
    // livery stripes
    const sl = L - 12 - (nose > 8 ? nose * 0.5 : 0);
    g.fillStyle = `rgb(${T.stripe})`;
    g.fillRect(6, 8, sl, 2.5);
    g.fillRect(6, Wd - 10.5, sl, 2.5);
    if (T.stripe2) {
      g.fillStyle = `rgb(${T.stripe2})`;
      g.fillRect(6, 11, sl, 2);
      g.fillRect(6, Wd - 13, sl, 2);
    }
    // roof
    g.beginPath();
    g.roundRect(6, 13.5, L - 12 - (nose - 8) * 0.6, Wd - 27, 5);
    const grd = g.createLinearGradient(0, 13, 0, Wd - 13);
    grd.addColorStop(0, kind === 'loco' ? '#566377' : T.roof);
    grd.addColorStop(0.5, kind === 'loco' ? '#7b889c' : '#f3f6fa');
    grd.addColorStop(1, kind === 'loco' ? '#566377' : T.roof);
    g.fillStyle = grd;
    g.fill();
    g.fillStyle = 'rgba(60,70,85,0.55)';
    if (kind === 'loco') {
      for (const x of [22, 46, 70]) { g.beginPath(); g.arc(x, Wd / 2, 6, 0, 6.28); g.fill(); }
    } else {
      g.fillRect(L * 0.22, Wd / 2 - 5, 16, 10);
      g.fillRect(L * 0.62, Wd / 2 - 5, 16, 10);
    }
    if (T.panto && kind === 'mid') {
      g.strokeStyle = 'rgba(30,35,45,0.9)';
      g.lineWidth = 2;
      const px = L / 2;
      g.beginPath();
      g.moveTo(px - 14, Wd / 2); g.lineTo(px, Wd / 2 - 9); g.lineTo(px + 14, Wd / 2); g.lineTo(px, Wd / 2 + 9); g.closePath();
      g.stroke();
    }
    // windscreen + nose livery
    if (kind !== 'mid') {
      g.fillStyle = '#16233a';
      g.beginPath();
      g.roundRect(L - nose * 0.9, 5, nose * 0.6, Wd - 10, [4, nose * 0.5, nose * 0.5, 4]);
      g.fill();
      g.fillStyle = 'rgba(160,200,255,0.35)';
      g.fillRect(L - nose * 0.8, 8, 3, Wd - 16);
      if (kind === 'loco') {
        g.fillStyle = 'rgb(200,40,50)'; g.fillRect(L - nose - 14, 0, 6, Wd);
        g.fillStyle = '#f2f4f8'; g.fillRect(L - nose - 8, 0, 4, Wd);
        g.fillStyle = 'rgb(40,80,190)'; g.fillRect(L - nose - 4, 0, 4, Wd);
      }
    }
    body();
    g.strokeStyle = 'rgba(255,255,255,0.4)';
    g.lineWidth = 1.5;
    g.stroke();
    return c;
  }

  // ------------------------------------------------------------------------------ actions

  _summon(ti, s) {
    const tr = this.trains[ti];
    const p = this.tracks[ti].at(s);
    if (tr) {
      tr.flash = 1;
      if (tr.state === 'dwell') tr.t = tr.dwell; // a waiting train leaves now
      sfx.play('horn', { x: p.x / this.W, vol: 0.25, pitch: 0.55 });
      this.fx.burst(p.x, p.y, { count: 14, color: '255,240,200', speed: 160, size: 16 });
      return;
    }
    this._spawnTrain(ti);
    sfx.play('whoosh', { x: p.x / this.W, vol: 0.5, pitch: 1.3 });
    sfx.play('chime', { x: p.x / this.W, vol: 0.35, pitch: 0.8 });
  }

  _spawnTrain(ti) {
    const types = TRACK_TYPES[ti];
    const t = new Train(this, ti, types[this.trainCount[ti]++ % types.length]);
    this.trains[ti] = t;
    const path = this.tracks[ti];
    const sEdge = path.nearest(this.W, ti ? 466 : 438).s;
    this.sweeps.push({ ti, s0: sEdge, s1: STOP_S, t: 0, rgb: t.type === 'long' ? '255,220,140' : '160,225,255' });
    this.app.backdrop?.splash(path.at(sEdge).x / this.W, path.at(sEdge).y / this.H, 0.5, 1);
  }

  _toggleBuilding(b) {
    b.scheme = b.scheme + 1 >= SCHEMES.length ? -1 : b.scheme + 1;
    b.flare = 1;
    const c = b.scheme < 0 ? '255,255,255' : SCHEMES[b.scheme][0];
    this.fx.burst(b.cx, b.cy, { count: 30, color: c, speed: 300, size: 24 });
    sfx.play(b.scheme < 0 ? 'click' : 'sparkle', { x: b.cx / this.W, vol: 0.4, pitch: 0.9 + b.scheme * 0.08 });
    this.app.backdrop?.splash(b.cx / this.W, b.cy / this.H, 0.6, 1.5);
  }

  _flipSign(touched = false) {
    if (touched) sfx.play('chime', { x: SIGN.x / this.W, vol: 0.45, pitch: this.sign ? 1.2 : 0.9 });
    this.sign = 1 - this.sign;
    this.signT = 0;
    this.signFlick = 0.5;
    this.fx.ring(SIGN.x, SIGN.y + 20, { color: this.sign ? '70,180,255' : '255,70,70', radius: 300, width: 12 });
  }

  _fireworks(x, y, n = 5) {
    const spots = [[250, 150], [250, 420], [1760, 70], [1780, 300], [1810, 720], [650, 930], [1500, 940], [120, 860]];
    for (let i = 0; i < n; i++) {
      let fx, fy;
      if (i === 0 && x != null) { fx = x; fy = y; } else { const s = pick(spots); fx = s[0] + rand(-90, 90); fy = s[1] + rand(-60, 60); }
      const d = i * rand(0.25, 0.5), bx = clamp(fx, 60, this.W - 60);
      this.fw.launch(bx, clamp(fy, 60, this.H - 60), d);
      this.booms.push({ t: d, x: bx / this.W });
    }
  }

  onEvent(name, e) {
    if (name === 'bounce') this._fireworks(e && e.x != null ? e.x * this.W : null, e && e.y != null ? e.y * this.H : null, 6);
    if (name === 'cupRemoved') this._fireworks(e.x * this.W, e.y * this.H, 4);
    if (name === 'cupAdded') this.fx.ring(e.x * this.W, e.y * this.H, { color: '255,215,120', radius: 110, width: 8 });
  }

  // What a touch at (x, y) would do (same tests as the presses in update()).
  _targetAt(x, y) {
    for (let i = 0; i < 2; i++) {
      const n = this.tracks[i].nearest(x, y), o = this.tracks[1 - i].nearest(x, y);
      if (n.d < 34 && n.d <= o.d && x < this.W) return { kind: 'track', i, s: n.s };
    }
    if (x > STATION.x0 && x < STATION.x1 && y < STATION.y1) return { kind: 'station' };
    if ((x - TREE.x) ** 2 + (y - TREE.y) ** 2 < 90 * 90) return { kind: 'tree' };
    for (const b of this.buildings) if (inPoly(b.pts, x, y)) return { kind: 'building', b };
    return null;
  }

  _targetColor(tg) {
    if (!tg) return '255,205,130';
    if (tg.kind === 'track') return this.trains[tg.i]?.state === 'dwell' ? '255,190,70' : '110,255,160';
    if (tg.kind === 'station') return this.sign ? '255,70,70' : '70,180,255';
    if (tg.kind === 'tree') return TREE_SCHEMES[(this.treeScheme + 1) % TREE_SCHEMES.length][0];
    const n = tg.b.scheme + 1 >= SCHEMES.length ? -1 : tg.b.scheme + 1;
    return n < 0 ? '235,240,255' : SCHEMES[n][0];
  }

  // Hover: the lantern and a preview of what a touch would do here.
  _renderHands(ctx) {
    const t = this.time;
    const glow = (rgb, x, y, s, a) => { ctx.globalAlpha = a; ctx.drawImage(glowSprite(rgb, 64), x - s / 2, y - s / 2, s, s); };
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const f of this.flares) {
      const k = f.t / 0.7;
      glow(f.c, f.x, f.y, 120 + 380 * easeOut(k), (1 - k) * 0.7);
    }
    for (const h of this.hands.list.concat(this.hands.fading)) {
      const a = h.hover;
      const tg = h.target;
      if (a < 0.02 || !tg) continue;
      if (tg.kind === 'track') {
        // signal chase along the rails: in toward the terminal (a train will come), or out (it leaves)
        const path = this.tracks[tg.i], out = this.trains[tg.i]?.state === 'dwell';
        for (let k = 0; k < 12; k++) {
          const u = ((t * 1.6 + k / 12) % 1);
          const d = out ? tg.s + u * 520 : tg.s - u * 520;
          if (d < 0 || d > path.total) continue;
          const p = path.at(d);
          glow(h.col, p.x, p.y, 30, a * 0.85 * (1 - u));
        }
        const p = path.at(tg.s);
        glow(h.col, p.x, p.y, 90, a * (0.5 + 0.3 * Math.sin(t * 8)));
      } else if (tg.kind === 'building') {
        const b = tg.b, n = b.scheme + 1 >= SCHEMES.length ? -1 : b.scheme + 1;
        const cols = n < 0 ? ['200,210,230'] : SCHEMES[n];
        b.bulbs.forEach(([x, y], i) => { if ((i + ((t * 6) | 0)) % 3 === 0) glow(cols[i % cols.length], x, y, 26, a * 0.8); });
        ctx.fillStyle = `rgba(${cols[0]},${0.07 * a})`;
        ctx.globalAlpha = 1;
        ctx.beginPath();
        b.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.closePath();
        ctx.fill();
      } else if (tg.kind === 'station') {
        const sc = this.signs[1 - this.sign];
        ctx.globalAlpha = a * (0.25 + 0.2 * (Math.sin(t * 23) > 0 ? 1 : 0));
        ctx.drawImage(sc, SIGN.x - sc.width / 2, SIGN.y - sc.height / 2 + 8);
      } else if (tg.kind === 'tree') {
        const sch = TREE_SCHEMES[(this.treeScheme + 1) % TREE_SCHEMES.length];
        for (let i = 0; i < 14; i++) {
          const ang = (i / 14) * TAU + t * 0.8;
          glow(sch[i % sch.length], TREE.x + Math.cos(ang) * 78, TREE.y + Math.sin(ang) * 78, 26, a * 0.8);
        }
      }
    }
    ctx.restore();
    // the lantern itself, swinging at the fingertips, its bail toward the person holding it
    for (const h of this.hands.list.concat(this.hands.fading)) {
      const a = h.hover;
      if (a < 0.02) continue;
      const sw = Math.sin(t * 2.3 + h.id) * 0.16 + clamp(h.vx / 1500, -0.3, 0.3);
      ctx.save();
      ctx.translate(h.x, h.y);
      ctx.rotate(h.edgeRot ?? h.rot);
      ctx.translate(0, -18);
      ctx.rotate(sw);
      ctx.globalCompositeOperation = 'lighter';
      glow(h.col, 0, -62, 300, a * 0.4);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = a;
      const L = this.lantern;
      ctx.drawImage(L, -L.width / 2, -62 - L.width / 2);
      ctx.globalCompositeOperation = 'lighter';
      glow(h.col, 0, -62, 70 + 8 * Math.sin(t * 9 + h.id), a);
      glow('255,255,255', 0, -62, 30, a * 0.8);
      ctx.restore();
    }
  }

  // ------------------------------------------------------------------------------ update

  _pressed(key, hit, dt) {
    let st = this.press.get(key);
    if (!st) this.press.set(key, (st = { down: false, lock: 0 }));
    st.lock -= dt;
    const fire = hit && !st.down && st.lock <= 0;
    st.down = hit;
    if (fire) st.lock = 0.6;
    return fire;
  }

  update(dt, field) {
    const { W, H } = this;
    this.time += dt;
    this.hands.update(dt, field, W, H);
    const touches = field.touches.map((t) => ({ x: t.x * W, y: t.y * H }));
    this.hovers = this.hands.list.filter((h) => h.state === 'hover');
    for (const h of this.hands.list) {
      if (h.state === 'hover' || !h.target) h.target = this._targetAt(h.x, h.y);
      h.col = this._targetColor(h.target);
      if (h.tapped) this.flares.push({ x: h.x, y: h.y, c: h.col, t: 0 });
    }
    for (const f of this.flares) f.t += dt;
    this.flares = this.flares.filter((f) => f.t < 0.7);

    // presses: tracks first, then station, tree, buildings
    const used = new Set();
    this.tracks.forEach((path, i) => {
      let hit = null;
      for (const p of touches) {
        const n = path.nearest(p.x, p.y);
        const other = this.tracks[1 - i].nearest(p.x, p.y);
        if (n.d < 26 && n.d <= other.d && p.x < W) { hit = { p, s: n.s }; break; }
      }
      if (hit) used.add(hit.p);
      if (this._pressed('track' + i, !!hit, dt)) this._summon(i, hit.s);
    });
    const free = touches.filter((p) => !used.has(p));
    const onStation = free.some((p) => p.x > STATION.x0 && p.x < STATION.x1 && p.y < STATION.y1);
    if (this._pressed('station', onStation, dt)) this._flipSign(true);
    if (this._pressed('tree', free.some((p) => (p.x - TREE.x) ** 2 + (p.y - TREE.y) ** 2 < 90 * 90), dt)) {
      this.treeScheme = (this.treeScheme + 1) % TREE_SCHEMES.length;
      this.treeFlash = 1;
      this.fx.burst(TREE.x, TREE.y, { count: 40, color: TREE_SCHEMES[this.treeScheme][0], speed: 300, size: 22 });
      this.app.backdrop?.splash(TREE.x / W, TREE.y / H, 0.8, 1.2);
      sfx.play('sparkle', { x: TREE.x / W, vol: 0.45, pitch: 1.1 });
    }
    for (const b of this.buildings) {
      if (this._pressed(b, free.some((p) => inPoly(b.pts, p.x, p.y)), dt)) this._toggleBuilding(b);
      b.flare = Math.max(0, b.flare - dt * 1.5);
    }
    this.treeFlash = Math.max(0, this.treeFlash - dt * 1.5);

    this.signT += dt;
    this.signFlick = Math.max(0, this.signFlick - dt);
    if (this.signT > 9) this._flipSign();

    this.trains.forEach((tr, i) => {
      if (tr) {
        tr.update(dt);
        if (tr.done) { this.trains[i] = null; this.nextTrain[i] = rand(5, 12); }
      } else if ((this.nextTrain[i] -= dt) <= 0) this._spawnTrain(i);
    });
    for (let i = this.sweeps.length - 1; i >= 0; i--) {
      const s = this.sweeps[i];
      s.t += dt;
      if (s.t > (s.s0 - s.s1) / 1500 + 1.2) this.sweeps.splice(i, 1);
    }
    for (let i = this.riders.length - 1; i >= 0; i--) {
      const r = this.riders[i];
      r.life -= dt;
      if (r.life <= 0) { this.riders.splice(i, 1); continue; }
      r.x += r.vx * dt;
      r.y += r.vy * dt;
      r.ph += dt * 8;
    }
    for (const p of this.peds) p.update(dt, this.hovers);
    for (const c of this.cars) c.update(dt);

    this.fwTimer -= dt;
    if (this.fwTimer <= 0) { this.fwTimer = rand(40, 70); this._fireworks(null, null, 3); }
    for (let i = this.booms.length - 1; i >= 0; i--) {
      if ((this.booms[i].t -= dt) <= 0) { sfx.play('boom', { x: this.booms[i].x, vol: 0.45, pitch: rand(0.85, 1.15) }); this.booms.splice(i, 1); }
    }
    this.fx.update(dt);
    this.fw.update(dt);
  }

  // ------------------------------------------------------------------------------ render

  render(ctx) {
    const t = this.time;
    const glow = (rgb, x, y, s, a = 1, size = 64) => {
      ctx.globalAlpha = a;
      ctx.drawImage(glowSprite(rgb, size), x - s / 2, y - s / 2, s, s);
    };

    // festive building lights
    ctx.save();
    for (const b of this.buildings) {
      if (b.scheme < 0 && b.flare <= 0) continue;
      const cols = b.scheme < 0 ? ['255,255,255'] : SCHEMES[b.scheme];
      ctx.save();
      ctx.beginPath();
      b.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      ctx.clip();
      ctx.globalCompositeOperation = 'lighter';
      if (b.scheme >= 0) {
        ctx.fillStyle = `rgba(${cols[0]},${0.07 + 0.03 * Math.sin(t * 1.3 + b.cx)})`;
        ctx.fillRect(b.box.x0, b.box.y0, b.box.x1 - b.box.x0, b.box.y1 - b.box.y0);
        b.wins.forEach((w, i) => {
          const k = 0.5 + 0.5 * Math.sin(t * 1.7 + w.ph);
          glow(cols[w.c % cols.length], w.x, w.y, 16 + 10 * k, 0.35 + 0.6 * k);
        });
      }
      if (b.flare > 0) {
        ctx.fillStyle = `rgba(${cols[0]},${b.flare * 0.35})`;
        ctx.fillRect(b.box.x0, b.box.y0, b.box.x1 - b.box.x0, b.box.y1 - b.box.y0);
      }
      ctx.restore();
      if (b.scheme >= 0) {
        ctx.globalCompositeOperation = 'lighter';
        b.bulbs.forEach(([x, y], i) => glow(cols[i % cols.length], x, y, 20, 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * 4 - i * 0.6))));
        ctx.globalCompositeOperation = 'source-over';
      }
    }
    ctx.restore();

    // the station's arched windows glow warmly
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const [x, y] of ARCHES) glow('255,190,100', x, y, 120 + 10 * Math.sin(t * 1.5 + x), 0.45, 128);
    ctx.restore();

    // light sweeps along the rails
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const s of this.sweeps) {
      const path = this.tracks[s.ti];
      const run = (s.s0 - s.s1) / 1500;
      const head = lerp(s.s0, s.s1, easeOut(clamp(s.t / run, 0, 1)));
      const fade = s.t > run ? clamp(1 - (s.t - run) / 1.2, 0, 1) : 1;
      for (let d = s.s0; d > head; d -= 22) {
        const p = path.at(d);
        const k = 1 - (d - head) / (s.s0 - head + 1);
        glow(s.rgb, p.x, p.y, 34, fade * (0.15 + 0.7 * k * k));
      }
      const p = path.at(head);
      glow(s.rgb, p.x, p.y, 150, fade, 128);
    }
    ctx.restore();

    // trains (shadow, cars, then lights)
    for (const tr of this.trains) if (tr) tr.render(ctx);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const tr of this.trains) if (tr) tr.renderGlow(ctx);
    ctx.restore();
    for (const r of this.riders) drawPerson(ctx, r.x, r.y, Math.atan2(r.vy, r.vx), r.coat, r.hat, r.ph, Math.min(1, r.life));

    // cars on the avenue
    for (const c of this.cars) c.render(ctx);

    // the plaza Christmas tree
    const tc = this.treeArt;
    ctx.drawImage(tc, TREE.x - tc.width / 2, TREE.y - tc.height / 2);

    // people (soft spotlight under a hovering hand)
    if (this.hovers.length) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const h of this.hovers) glow('255,220,160', h.x, h.y, 260, 0.22, 128);
      ctx.restore();
    }
    for (const p of this.peds) p.render(ctx);

    // string lights, tree lights
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const b of this.bulbs) glow(BULBS[b.c], b.x, b.y, 20, 0.55 + 0.45 * Math.sin(t * 3 + b.ph));
    for (const tr of this.trees) for (const l of tr.lights) glow(BULBS[l.c], tr.x + l.dx, tr.y + l.dy, 15, 0.5 + 0.5 * Math.sin(t * 2.5 + l.ph));
    const sch = TREE_SCHEMES[this.treeScheme];
    this.treeLights.forEach((l, i) => glow(sch[l.c % sch.length], TREE.x + l.dx, TREE.y + l.dy, 15, 0.55 + 0.45 * Math.sin(t * 3 - i * 0.35)));
    glow('255,230,150', TREE.x, TREE.y, 44 + 10 * Math.sin(t * 2) + this.treeFlash * 170, 0.8, 128);
    ctx.restore();
    drawStar(ctx, TREE.x, TREE.y, 14, t);

    // neon rooftop sign (crossfade with a little flicker)
    ctx.save();
    const flick = this.signFlick > 0 ? (Math.sin(t * 70) > 0 ? 1 : 0.35) : 1;
    const hum = 0.92 + 0.08 * Math.sin(t * 9) * Math.sin(t * 2.3);
    const k = clamp(this.signT / 0.4, 0, 1);
    const sc = this.signs[0];
    const sx = SIGN.x - sc.width / 2, sy = SIGN.y - sc.height / 2 + 8;
    ctx.globalAlpha = (1 - k) * flick;
    ctx.drawImage(this.signs[1 - this.sign], sx, sy);
    ctx.globalAlpha = k * flick * hum;
    ctx.drawImage(this.signs[this.sign], sx, sy);
    ctx.restore();

    // fairy-light rings around cups
    const cups = this.app.cups.cups;
    if (cups.length) {
      ctx.save();
      ctx.strokeStyle = 'rgba(40,150,80,0.95)';
      ctx.lineWidth = 10;
      ctx.setLineDash([14, 8]);
      for (const c of cups) { ctx.beginPath(); ctx.arc(c.x * this.W, c.y * this.H, 80, 0, 6.28); ctx.stroke(); }
      ctx.setLineDash([]);
      ctx.globalCompositeOperation = 'lighter';
      for (const c of cups) {
        const x = c.x * this.W, y = c.y * this.H;
        glow('255,210,140', x, y, 240, 0.3, 128);
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * 6.28 + t * 0.6;
          glow(BULBS[i % 5], x + Math.cos(a) * 80, y + Math.sin(a) * 80, 32, 0.6 + 0.4 * Math.sin(t * 4 + i));
        }
      }
      ctx.restore();
    }

    this._renderHands(ctx);
    this.fw.render(ctx);
    this.fx.render(ctx);
  }
}

const TAU = Math.PI * 2;

// A railway hand lantern seen from above: dark iron cap and rim around a round glass (tinted by a
// glow on top), with the wire bail reaching back toward the hand (+y).
function makeLantern() {
  const S = 120, c = canvas(S, S), g = c.getContext('2d'), m = S / 2;
  g.translate(m, m);
  g.fillStyle = 'rgba(0,0,0,0.4)';
  g.beginPath(); g.arc(5, 7, 40, 0, TAU); g.fill();
  g.strokeStyle = '#2a2622';
  g.lineWidth = 5;
  g.beginPath(); g.moveTo(-26, 8); g.quadraticCurveTo(0, 70, 26, 8); g.stroke();
  const rim = g.createRadialGradient(-10, -10, 4, 0, 0, 40);
  rim.addColorStop(0, '#6f6457'); rim.addColorStop(0.7, '#2f2a25'); rim.addColorStop(1, '#16130f');
  g.fillStyle = rim;
  g.beginPath(); g.arc(0, 0, 38, 0, TAU); g.fill();
  const gl = g.createRadialGradient(0, 0, 4, 0, 0, 30);
  gl.addColorStop(0, 'rgba(255,255,240,0.95)'); gl.addColorStop(1, 'rgba(255,240,200,0.35)');
  g.fillStyle = gl;
  g.beginPath(); g.arc(0, 0, 29, 0, TAU); g.fill();
  g.strokeStyle = 'rgba(30,26,22,0.9)';
  g.lineWidth = 3;
  for (let k = 0; k < 4; k++) { const a = (k / 4) * TAU + 0.4; g.beginPath(); g.moveTo(Math.cos(a) * 12, Math.sin(a) * 12); g.lineTo(Math.cos(a) * 30, Math.sin(a) * 30); g.stroke(); }
  const cap = g.createRadialGradient(-4, -4, 1, 0, 0, 14);
  cap.addColorStop(0, '#9a8c78'); cap.addColorStop(1, '#2a2520');
  g.fillStyle = cap;
  g.beginPath(); g.arc(0, 0, 13, 0, TAU); g.fill();
  g.fillStyle = '#d9c9a4';
  g.beginPath(); g.arc(-3, -3, 3, 0, TAU); g.fill();
  return c;
}

// ------------------------------------------------------------------------------ helpers

function drawStar(ctx, x, y, r, t) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(t * 0.3);
  ctx.fillStyle = '#fff4c8';
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * 6.28, rr = i % 2 ? r * 0.45 : r;
    ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

// A tiny person seen from above: shaded coat with swinging arms, a scarf, and a knit hat with a
// pom-pom (or hair), with a soft shadow so they read on the photo.
function drawPerson(ctx, x, y, a, coat, hat, ph, alpha = 1) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.rotate(a);
  ctx.scale(1.2, 1.2);
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.beginPath(); ctx.ellipse(2.5, 3, 7.5, 10.5, 0, 0, 6.28); ctx.fill();
  const sw = Math.sin(ph) * 2.6;
  // arms (swing forward/back along the walking direction = +x)
  ctx.fillStyle = shade(coat, -0.25);
  ctx.beginPath(); ctx.ellipse(sw, -7.2, 3.2, 2.2, 0, 0, 6.28); ctx.fill();
  ctx.beginPath(); ctx.ellipse(-sw, 7.2, 3.2, 2.2, 0, 0, 6.28); ctx.fill();
  // shoulders / coat with a highlight
  const g = ctx.createRadialGradient(-1.5, -2.5, 0.5, 0, 0, 9);
  g.addColorStop(0, shade(coat, 0.35));
  g.addColorStop(0.6, coat);
  g.addColorStop(1, shade(coat, -0.45));
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.ellipse(0, 0, 5.2, 8.2, 0, 0, 6.28); ctx.fill();
  // scarf
  ctx.fillStyle = coat === '#e53935' ? '#f5f5f5' : '#e53935';
  ctx.fillRect(-1.2, -4.6, 2.6, 9.2);
  // head + hat
  const h = ctx.createRadialGradient(-0.8, -1.2, 0.3, 0.5, 0, 4.6);
  h.addColorStop(0, shade(hat, 0.45));
  h.addColorStop(1, shade(hat, -0.35));
  ctx.fillStyle = h;
  ctx.beginPath(); ctx.arc(0.5, 0, 4.1, 0, 6.28); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.beginPath(); ctx.arc(0.3, -0.3, 1.4, 0, 6.28); ctx.fill();
  ctx.restore();
}

// Lighten (k > 0) or darken (k < 0) a #rrggbb colour (cached).
const shadeCache = new Map();
function shade(hex, k) {
  const key = hex + k;
  let v = shadeCache.get(key);
  if (!v) {
    const n = parseInt(hex.slice(1), 16);
    const f = (c) => Math.round(k > 0 ? c + (255 - c) * k : c * (1 + k));
    v = `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
    shadeCache.set(key, v);
  }
  return v;
}

// ------------------------------------------------------------------------------ Train
// The train occupies [head, head + total] along its track (s = 0 is the terminal at the left).
// It arrives nose-first toward the terminal, waits, then reverses back out to the right.

class Train {
  constructor(scene, ti, type) {
    this.s = scene;
    this.ti = ti;
    this.type = type;
    this.path = scene.tracks[ti];
    const T = (this.T = TYPES[type]);
    const sp = scene.sprites[type];
    const n = T.n[0] + ((Math.random() * (T.n[1] - T.n[0] + 1)) | 0);
    const L = T.len * SCALE, LL = 104 * SCALE;
    this.cars = [];
    if (T.loco) {
      this.cars.push({ spr: sp.loco, len: LL, nose: -1 });
      for (let i = 0; i < n; i++) this.cars.push({ spr: sp.mid, len: L, nose: 0 });
      this.cars.push({ spr: sp.loco, len: LL, nose: 1 });
    } else {
      this.cars.push({ spr: sp.end, len: L, nose: -1 });
      for (let i = 0; i < n - 2; i++) this.cars.push({ spr: sp.mid, len: L, nose: 0 });
      this.cars.push({ spr: sp.end, len: L, nose: 1 });
    }
    this.gap = 4;
    let o = 0;
    for (const c of this.cars) { c.off = o; o += c.len + this.gap; }
    this.total = o - this.gap;
    this.start = this.path.nearest(scene.W + 30, 450).s + 10;
    this.head = this.start;
    this.state = 'arrive';
    this.t = 0;
    this.T1 = (this.start - STOP_S) / 190;
    this.dwell = rand(4, 7);
    this.T3 = (this.start + 40 - STOP_S) / 190;
    this.flash = 0;
    this.done = false;
  }

  get forward() { return this.state !== 'depart'; } // true: moving toward the terminal

  update(dt) {
    this.t += dt;
    this.flash = Math.max(0, this.flash - dt * 1.5);
    if (this.state === 'arrive') {
      this.head = lerp(this.start, STOP_S, easeOut(Math.min(1, this.t / this.T1)));
      if (this.t >= this.T1) { this.state = 'dwell'; this.t = 0; this._unload(); }
    } else if (this.state === 'dwell') {
      if (this.t >= this.dwell) { this.state = 'depart'; this.t = 0; }
    } else {
      this.head = lerp(STOP_S, this.start + 40, easeIn(Math.min(1, this.t / this.T3)));
      if (this.t >= this.T3) this.done = true;
    }
  }

  _unload() {
    const n = 4 + ((Math.random() * 6) | 0);
    for (let i = 0; i < n; i++) {
      const p = this.path.at(this.head + rand(10, this.total - 10));
      const side = this.ti === 0 ? -1 : 1; // upper track unloads toward the plaza, lower toward the street
      const nx = -Math.sin(p.a) * side, ny = Math.cos(p.a) * side;
      const sp = rand(22, 34);
      this.s.riders.push({ x: p.x + nx * 22, y: p.y + ny * 22, vx: nx * sp + rand(-8, 8), vy: ny * sp, ph: rand(0, 6), life: rand(3, 5), coat: pick(COATS), hat: pick(HATS) });
    }
  }

  render(ctx) {
    for (const c of this.cars) {
      const p = this.path.at(this.head + c.off + c.len / 2);
      if (p.x < -120 || p.x > this.s.W + 120) continue;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.a + (c.nose === 1 ? 0 : Math.PI));
      ctx.scale(SCALE, SCALE);
      const w = c.spr.width, h = c.spr.height;
      ctx.drawImage(c.spr, -w / 2, -h / 2);
      ctx.restore();
    }
  }

  renderGlow(ctx) {
    const wid = this.T.wid * SCALE;
    // warm window spill along the train
    for (const c of this.cars) {
      const p = this.path.at(this.head + c.off + c.len / 2);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.a);
      ctx.globalAlpha = 0.2;
      ctx.drawImage(glowSprite('255,200,120', 64), -c.len * 0.7, -wid * 1.6, c.len * 1.4, wid * 3.2);
      ctx.restore();
    }
    // headlights at the leading end, tail lights at the trailing end
    const fwd = this.forward;
    const lead = fwd ? this.path.at(this.head) : this.path.at(this.head + this.total);
    const tail = fwd ? this.path.at(this.head + this.total) : this.path.at(this.head);
    const f = 1 + this.flash * 1.5;
    ctx.save();
    ctx.translate(lead.x, lead.y);
    ctx.rotate(lead.a + (fwd ? Math.PI : 0));
    ctx.globalAlpha = Math.min(1, 0.45 * f);
    ctx.drawImage(glowSprite('255,245,215', 128), -10, -wid * 1.3, 280 * (0.8 + 0.2 * f), wid * 2.6);
    ctx.globalAlpha = 1;
    for (const dy of [-wid * 0.3, wid * 0.3]) ctx.drawImage(glowSprite('255,250,235'), -12, dy - 11 * f, 22 * f, 22 * f);
    ctx.restore();
    ctx.save();
    ctx.translate(tail.x, tail.y);
    ctx.rotate(tail.a);
    for (const dy of [-wid * 0.3, wid * 0.3]) ctx.drawImage(glowSprite('255,40,40'), -9, dy - 9, 18, 18);
    ctx.restore();
  }
}

// ------------------------------------------------------------------------------ Pedestrians

class Ped {
  constructor(scene, i) {
    this.sc = scene;
    this.path = scene.pedPaths[i % scene.pedPaths.length];
    this.loop = this.path.loop;
    this.s = Math.random() * this.path.total;
    this.side = rand(-8, 8);
    const p = this.path.at(this.s);
    this.x = p.x;
    this.y = p.y;
    this.dir = Math.random() < 0.5 ? 1 : -1;
    this.speed = rand(18, 32);
    this.coat = pick(COATS);
    this.hat = pick(HATS);
    this.ph = rand(0, 6.28);
    this.ga = rand(0, 6.28);
    this.gr = 46 + (i % 4) * 16;
    this.a = 0;
  }

  update(dt, hovers) {
    let target = null, best = 520 * 520;
    for (const h of hovers) {
      const d = (h.x - this.x) ** 2 + (h.y - this.y) ** 2;
      if (d < best) { best = d; target = h; }
    }
    let tx, ty, sp;
    if (target) {
      tx = target.x + Math.cos(this.ga) * this.gr;
      ty = target.y + Math.sin(this.ga) * this.gr;
      sp = 75;
    } else {
      this.s += this.dir * this.speed * dt;
      if (!this.loop && (this.s < 0 || this.s > this.path.total)) { this.dir *= -1; this.s = clamp(this.s, 0, this.path.total); }
      const p = this.path.at(this.s);
      tx = p.x - Math.sin(p.a) * this.side;
      ty = p.y + Math.cos(p.a) * this.side;
      sp = 60;
    }
    const dx = tx - this.x, dy = ty - this.y, d = Math.hypot(dx, dy);
    const v = Math.min(sp, d * 4);
    if (d > 0.5) {
      this.x += (dx / d) * v * dt;
      this.y += (dy / d) * v * dt;
    }
    const moving = d > 2 || !target;
    if (moving && d > 0.3) this.a = Math.atan2(dy, dx);
    else if (target) this.a = Math.atan2(target.y - this.y, target.x - this.x);
    if (moving) this.ph += dt * 9;
  }

  render(ctx) { drawPerson(ctx, this.x, this.y, this.a, this.coat, this.hat, this.ph); }
}

// ------------------------------------------------------------------------------ Cars

class Car {
  constructor(scene, i) {
    this.sc = scene;
    this.lane = i % 2;
    this.path = scene.lanes[this.lane];
    this.dir = this.lane ? -1 : 1; // left lane heads down the avenue, right lane up
    this.s = Math.random() * this.path.total;
    this.speed = rand(70, 110);
    this.col = pick(CAR_COLS);
    this.len = rand(36, 46);
  }

  update(dt) {
    this.s += this.dir * this.speed * dt;
    if (this.s > this.path.total) this.s -= this.path.total;
    if (this.s < 0) this.s += this.path.total;
  }

  render(ctx) {
    const p = this.path.at(this.s);
    const { len } = this;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.a + (this.dir < 0 ? Math.PI : 0));
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(-len / 2 + 2, -7, len, 17);
    ctx.fillStyle = this.col;
    ctx.beginPath(); ctx.roundRect(-len / 2, -9, len, 18, 5); ctx.fill();
    ctx.fillStyle = 'rgba(20,30,45,0.9)';
    ctx.fillRect(-len * 0.18, -7, len * 0.42, 14);
    ctx.fillStyle = 'rgba(240,246,255,0.8)';
    ctx.fillRect(-len * 0.12, -5.5, len * 0.28, 11); // snow on the roof
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.45;
    ctx.drawImage(glowSprite('255,245,215', 64), len / 2 - 4, -24, 120, 48);
    ctx.globalAlpha = 1;
    for (const dy of [-5.5, 5.5]) {
      ctx.drawImage(glowSprite('255,250,235'), len / 2 - 7, dy - 7, 14, 14);
      ctx.drawImage(glowSprite('255,40,40'), -len / 2 - 6, dy - 6, 12, 12);
    }
    ctx.restore();
  }
}
