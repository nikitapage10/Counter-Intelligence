// MILE HIGH
// Game night at the stadium under the lights, seen from the blimp: a photo-real field with orange
// and navy end zones (hybrid backdrop), a live offense in orange against a navy defense, with a
// small football engine underneath:
//  - PHYSICS: the ball flies a real 3D arc (gravity, launch angle from the throw, spiral spin and
//    nose wobble; it grows as it climbs toward the blimp camera while its shadow peels away on the
//    turf). Catches depend on the ball's height at the receiver, contested balls, bobbles, tips off
//    linemen's and defenders' hands, interceptions, and fumbles that bounce like a pointed ball does.
//    Players have momentum: they accelerate, plant and cut, collide, get tackled with the combined
//    momentum of both bodies, and tumble to the turf.
//  - AI: receivers run crisp routes (plant-and-cut breaks, look back, come back to underthrown
//    balls, fight for position), the defense plays a mix of man and zone (Cover 1 / 2 / 3), reads
//    the quarterback's eyes and aim, breaks on the ball, blitzes sometimes, and safeties close on
//    deep balls. The lines jostle at the snap: a pocket forms, the pocket clock runs down and a
//    rusher sheds his block. Ball carriers pick lanes, juke and spin away from tacklers.
//  - HOVER over the quarterback: he sets in the shotgun and every receiver shows open (green) /
//    tight (gold) / covered (red); after the snap a hovering hand shows a ghost arc from the QB to
//    the hand (the defense reads it). Hover over a receiver before the snap: his route plays as a
//    ghost runner.
//  - TOUCH the quarterback to snap and drag to aim (a power meter fills with distance; the flick
//    speed picks a bullet or a lob); lift to throw. After the snap, touching anywhere aims there.
//    Before the snap, a finger traced from a receiver draws his route (kept for later snaps).
//  - Cups are defenders with a long reach. Slap the table edge: the stands stomp.
//  - Downs and distance with chains on both sidelines, first-down line, referees signalling to
//    each side, spikes / dances / team piles, slow motion on a touchdown, shake on big hits, crowd
//    reactions and end-zone flame cannons. Nobody playing: the teams run varied plays by themselves.
//  - Music: stomp-stomp-CLAP from the crowd on the beat; a drop sets off the flame cannons.
// Everything on the field is drawn in photo coordinates (pinned to the slowly drifting backdrop).

import { glowSprite, clamp, rand, loadImage } from '../fx.js';
import { sfx } from '../sfx.js';
import { proj, drawShadow, shadowSprite, Fireworks3D, Flames, stadiumSfx, textAt, bothSides, Callouts, inMenuZone, font, segDist } from './stadium-common.js';
import { glassPanel, chip, rr, pressScale } from '../ui-style.js';
import { Hands } from './hands.js';
import { stillView } from './winter-common.js';
import { isNye } from '../party.js';
import { loadTeams, loadNfl, nflTeams, teams as collegeTeams, popularTeams, anyTeamById, isNfl, drawLogo, logoCss } from '../teams.js';
import { kitPair, tintBody, endZoneArt, endZoneWord, logoPaint } from './milehigh-kit.js';

// --- geometry traced from bg-milehigh.jpg (photo px, 1920 x 982)
const END = [75, 1846];
const GOAL = [230, 1693];
const EZ = [[78, 140, 227, 842], [1695, 140, 1841, 842]]; // painted end zones in the photo (home, away)
const DEFAULT_TEAMS = ['nfl-den', 'nfl-kc'];
const DEFAULT_COLLEGE = ['38', '158']; // Colorado, Nebraska
const SIDE = [138, 845];
const CY = 491;
const YD = (GOAL[1] - GOAL[0]) / 100; // px per yard
const ORANGE = '251,79,20';
const NAVY = '40,80,170';
const GOLD = '255,206,120';
const START_YD = 25;
const G = 900; // gravity, px/s^2 (stylised: passes arc high enough to read from the blimp)
const TAU = Math.PI * 2;

// Movement: top speed (px/s), acceleration (px/s^2), sprite size, mass.
const SPEC = {
  QB: { sp: 175, ac: 800, size: 84, m: 1 },
  RB: { sp: 212, ac: 1000, size: 84, m: 1 },
  WR: { sp: 208, ac: 1050, size: 82, m: 0.9 },
  OL: { sp: 128, ac: 520, size: 94, m: 1.5 },
  DL: { sp: 150, ac: 620, size: 94, m: 1.4 },
  LB: { sp: 192, ac: 850, size: 88, m: 1.2 },
  CB: { sp: 204, ac: 860, size: 82, m: 0.9 },
  S: { sp: 202, ac: 840, size: 84, m: 1 },
};

// Routes: [forward, lateral] px; lateral > 0 runs toward the receiver's own sideline.
const ROUTES = {
  GO: [[0, 0], [950, 0]],
  SLANT: [[0, 0], [70, 0], [480, -300]],
  OUT: [[0, 0], [230, 0], [245, 260]],
  POST: [[0, 0], [290, 0], [760, -330]],
  CORNER: [[0, 0], [290, 0], [640, 240]],
  CURL: [[0, 0], [330, 0], [295, -45]],
  HITCH: [[0, 0], [165, 0], [140, -10]],
  DIG: [[0, 0], [300, 0], [320, -470]],
  COMEBACK: [[0, 0], [390, 0], [335, 70]],
  DRAG: [[0, 0], [60, -40], [110, -560]],
  SEAM: [[0, 0], [40, -40], [900, -70]],
  WHEEL: [[0, 0], [40, 170], [190, 260], [800, 270]],
  FLAT: [[0, 0], [40, 100], [130, 280]],
};
const STOPS = new Set(['CURL', 'HITCH', 'COMEBACK']);
// Pass concepts for the self-running offense: [X (top WR), Z (bottom WR), slot, RB]
const CONCEPTS = [
  ['FOUR VERTS', 'GO', 'GO', 'SEAM', 'FLAT'],
  ['SLANTS', 'SLANT', 'SLANT', 'HITCH', 'FLAT'],
  ['SMASH', 'HITCH', 'CURL', 'CORNER', 'FLAT'],
  ['MESH', 'DRAG', 'OUT', 'DIG', 'FLAT'],
  ['POST WHEEL', 'POST', 'COMEBACK', 'WHEEL', 'FLAT'],
  ['FLOOD', 'GO', 'OUT', 'CORNER', 'FLAT'],
  ['DAGGER', 'DIG', 'GO', 'SEAM', 'FLAT'],
];
const CALLS = ['COVER 1', 'COVER 2', 'COVER 3'];
// Head to head: the play cards each side picks from (concept = index into CONCEPTS).
const OFF_CARDS = [
  { name: 'SLANTS', concept: 1 },
  { name: 'FOUR VERTS', concept: 0 },
  { name: 'FLOOD', concept: 5 },
  { name: 'HB RUN', run: true },
];
const DEF_CARDS = [
  { name: 'COVER 2', call: 'COVER 2', blitz: false, dia: { deep: [[-44, -50, 38], [44, -50, 38]], under: [[-66, -8], [-22, -12], [22, -12], [66, -8]], man: false, blitz: [] } },
  { name: 'COVER 3', call: 'COVER 3', blitz: false, dia: { deep: [[-62, -50, 26], [0, -56, 26], [62, -50, 26]], under: [[-50, -10], [0, -14], [50, -10]], man: false, blitz: [] } },
  { name: 'MAN BLITZ', call: 'COVER 1', blitz: true, dia: { deep: [[0, -56, 30]], under: [], man: true, blitz: [[-20, -16], [20, -16]] } },
  { name: 'ZONE BLITZ', call: 'COVER 3', blitz: true, dia: { deep: [[-62, -50, 26], [0, -56, 26], [62, -50, 26]], under: [[-50, -10], [50, -10]], man: false, blitz: [[0, -18]] } },
];
const CARD_W = 196, CARD_H = 168;
const CALL_TIME = 15;   // s to pick a play before the coordinator picks for you
const PLAY_CLOCK = 10;  // s after the calls before the ball is snapped anyway
const GAME_TIME = 600;  // a 10-minute game...
const WIN_TDS = 3;      // ...or first to three touchdowns
const STATES = ['up', 'fall', 'down', 'rise'];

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
    this.bgImg = loadImage('bg-milehigh.jpg');
    this.spr = { O: null, D: null };
    // teams: [home, away]. Home starts on offense going right; the away team defends.
    this.team = [null, null];
    this.kits = null;
    this.sprT = [null, null];   // tinted body sprites per team
    this.ezArt = [null, null];  // painted end zones per team
    this.midLogo = null;
    this.poss = 0;              // which team has the ball (0 home, 1 away)
    this.cO = ORANGE; this.cD = NAVY; this.tO = '#ffe2d4'; this.tD = '#cfe0ff';
    this.plates = [{ open: 0, hold: 0, rot: 0, hov: {} }, { open: 0, hold: 0, rot: 0, hov: {} }];
    this.btnState = {};
    this.h2h = (app.config || {}).mhMode === '2p';
    this.ballSpr = makeBallSprites();
    this.refSpr = makeRefSprite();
    this.vig = makeVignette();
    this.hands = new Hands();
    this.recs = new Map(); // hand id -> touch record (path, mode)
    this.fw = new Fireworks3D();
    this.flames = new Flames();
    this.calls = new Callouts();
    this.pings = [];
    this.puffs = [];
    this.confetti = [];
    this.view = stillView(app);
    this._buildCrowd();
    this.reset();
    Promise.all([loadTeams(), loadNfl()]).then(() => {
      const saved = (app.config || {}).mhTeams || [];
      this.team = [0, 1].map((s) => anyTeamById(saved[s]) || anyTeamById(DEFAULT_TEAMS[s]) || null);
      this.applyTeams();
    });
    this.buildDom();
  }

  reset() {
    this.time = 0;
    this.dir = 1;
    this.losYd = START_YD;
    this.down = 1;
    this.fdYd = START_YD + 10;
    this.chain = null;
    this.custom = [null, null, null, null]; // drawn routes (relative), per receiver
    this.stats = { td: 0, int: 0, comp: 0, att: 0 };
    this.score = [0, 0];
    this.poss = 0;
    this.clock = GAME_TIME;
    this.overtime = false;
    this.final = null;
    this.replay = null;
    this.recBuf = [];
    this.recT = 0;
    this.sideSeen = { bottom: 99, top: 99 };
    this.hoverDef = null;
    this.roleColours();
    this.waves = [];
    this.idle = 0;
    this.noHands = 0;
    this.horseGlow = 0;
    this.beatHop = 0;
    this.clapFlash = 0;
    this.hype = { O: 0, D: 0 };
    this.lastSlap = [-9, -9];
    this.shake = 0;
    this.punch = null;
    this.slow = 0;
    this.timeScale = 1;
    this.spot = null;
    this.refs = [{ x: 960, y: SIDE[1] - 40, rot: 0, sig: 'idle', st: 0, ph: 0 }, { x: 960, y: SIDE[0] + 40, rot: Math.PI, sig: 'idle', st: 0, ph: 0 }];
    this.setupPlay(true);
  }

  destroy() { if (this.dom) this.dom.remove(); }

  get los() { return xOfYd(this.losYd, this.dir); }
  get fdX() { return xOfYd(Math.min(100, this.fdYd), this.dir); }

  // ------------------------------------------------------------------ teams
  teamWord(i) { const t = this.team[i]; return t ? endZoneWord(t) : i ? 'DEFENSE' : 'OFFENSE'; }
  teamAbbr(i) { const t = this.team[i]; return t ? (t.abbr || endZoneWord(t)).toUpperCase() : i ? 'AWY' : 'HOME'; }
  teamRgb(i) { return this.kits ? this.kits[i].rgb : i ? NAVY : ORANGE; }
  // team index of a role ('O' / 'D')
  teamOf(role) { return role === 'O' ? this.poss : 1 - this.poss; }

  setTeam(i, team) {
    if (!team) return;
    this.team[i] = team;
    const c = this.app.config;
    c.mhTeams = this.team.map((t) => (t ? t.id : null));
    if (this.app.saveConfig) this.app.saveConfig();
    this.applyTeams();
    const x = i ? 1770 : 150;
    this.flameBurst(i, 1);
    sfx.play('whoosh', { x: x / this.W, vol: 0.5 });
    this.pings.push({ x, y: CY, t: 0, col: this.teamRgb(i) });
  }

  applyTeams() {
    if (!this.team[0] || !this.team[1]) return;
    this.kits = kitPair(this.team[0], this.team[1]);
    this.sprT = [null, null];
    this.ezArt = [null, null];
    this.midLogo = null;
    this.artDirty = true;
    this.paintCrowd();
    this.roleColours();
    this.refreshDom();
  }

  // Build the cached art once its images are in: tinted sprites, end zones, the midfield logo.
  // (Runs at most a few times per team change, never per frame once done.)
  ensureArt() {
    if (!this.kits) { // before the team list loads: the original photos
      if (!this.spr.O && this.imgO.ready) this.spr.O = makeBodySprites(this.imgO);
      if (!this.spr.D && this.imgD.ready) this.spr.D = makeBodySprites(this.imgD);
      return;
    }
    if (!this.artDirty) return;
    let done = true;
    for (const i of [0, 1]) {
      const img = i ? this.imgD : this.imgO;
      if (!this.sprT[i]) { if (img.ready) this.sprT[i] = makeBodySprites(tintBody(img, i ? 'D' : 'O', this.kits[i])); else done = false; }
      if (!this.ezArt[i]) { if (this.bgImg.ready) this.ezArt[i] = endZoneArt(this.bgImg, EZ[i], i, this.team[i], this.kits[i]); else done = false; }
    }
    if (!this.midLogo) { this.midLogo = logoPaint(this.team[0]); if (!this.midLogo) done = false; }
    this.roleColours();
    this.artDirty = !done;
  }

  // Offense / defense colours and sprites follow possession.
  roleColours() {
    const k = this.kits;
    if (!k) return;
    const kO = k[this.poss], kD = k[1 - this.poss];
    this.cO = kO.rgb; this.cD = kD.rgb;
    this.tO = `rgb(${kO.text})`; this.tD = `rgb(${kD.text})`;
    this.spr.O = this.sprT[this.poss] || this.spr.O;
    this.spr.D = this.sprT[1 - this.poss] || this.spr.D;
  }

  // The stands in the two teams' colours (most of the crowd is the home team's).
  paintCrowd() {
    const k = this.kits;
    if (!k) return;
    for (const f of this.fans) { const pal = k[f.away ? 1 : 0].fans; f.c = pal[(f.seed * pal.length) | 0]; }
    this.fanCache.clear();
  }

  // ------------------------------------------------------------------ formation
  setupPlay(instant) {
    const d = this.dir, L = this.los;
    const facing = (team) => (team === 'O' ? (d > 0 ? 0 : Math.PI) : d > 0 ? Math.PI : 0);
    const P = (x, y, team, role, extra = {}) => mkPlayer(clamp(x, END[0] + 30, END[1] - 30), y, team, role, facing(team), extra);
    const O = [], D = [];
    const slotSide = Math.random() < 0.5 ? -1 : 1;
    this.qb = P(L - 78 * d, CY, 'O', 'QB');
    this.rb = P(L - 118 * d, CY - slotSide * 46, 'O', 'RB');
    O.push(this.qb, this.rb);
    this.ol = [];
    for (let k = -2; k <= 2; k++) { const p = P(L - 20 * d, CY + k * 40, 'O', 'OL'); this.ol.push(p); O.push(p); }
    this.wr = [P(L - 14 * d, CY - 282, 'O', 'WR'), P(L - 14 * d, CY + 282, 'O', 'WR'), P(L - 30 * d, CY + slotSide * 168, 'O', 'WR')];
    O.push(...this.wr);
    this.recv = [...this.wr, this.rb];
    this.recv.forEach((w, i) => { w.idx = i; });
    // defense: front four, two backers, two corners, a nickel and two safeties
    this.call = CALLS[(Math.random() * CALLS.length) | 0];
    const press = this.call === 'COVER 2' || (this.call === 'COVER 1' && Math.random() < 0.5);
    this.dl = [-66, -22, 22, 66].map((k) => P(L + 24 * d, CY + k, 'D', 'DL'));
    this.lb = [P(L + 120 * d, CY - 72, 'D', 'LB'), P(L + 120 * d, CY + 72, 'D', 'LB')];
    this.cb = [P(L + (press ? 40 : 110) * d, CY - 282, 'D', 'CB'), P(L + (press ? 40 : 110) * d, CY + 282, 'D', 'CB')];
    this.nb = P(L + 95 * d, CY + slotSide * 168, 'D', 'CB');
    const oneHigh = this.call !== 'COVER 2';
    this.sf = [P(L + (oneHigh ? 400 : 360) * d, oneHigh ? CY : CY - 190, 'D', 'S'), P(L + (oneHigh ? 200 : 360) * d, oneHigh ? CY - slotSide * 120 : CY + 190, 'D', 'S')];
    D.push(...this.dl, ...this.lb, ...this.cb, this.nb, ...this.sf);
    this.dList = D;
    const players = [...O, ...D];
    // keep old bodies so everyone jogs to the new spots instead of teleporting
    // (after a change of possession the defenders walk over to become the offense, and back)
    if (!instant && this.players) {
      const oO = this.players.filter((p) => p.team === 'O'), oD = this.players.filter((p) => p.team === 'D');
      const old = this.possFlipped ? { O: oD, D: oO } : { O: oO, D: oD };
      const used = new Set();
      for (const p of players) {
        let best = null, bd = 1e9;
        for (const o of old[p.team]) {
          if (used.has(o)) continue;
          const dd = (o.x - p.hx) ** 2 + (o.y - p.hy) ** 2;
          if (dd < bd) { bd = dd; best = o; }
        }
        if (best) {
          used.add(best);
          p.x = best.x; p.y = best.y; p.heading = best.heading;
          if (best.state !== 'up') { p.state = 'rise'; p.st = 0; p.fallDir = best.fallDir; }
        }
      }
    }
    this.players = players;
    this.slotSide = slotSide;
    this.concept = CONCEPTS[(Math.random() * CONCEPTS.length) | 0];
    this.recv.forEach((w, i) => this.assignRoute(i));
    this.possFlipped = false;
    this.state = instant ? (this.h2h ? 'call' : 'presnap') : 'reset';
    // head-to-head: play calls, the user-controlled defender, the play clock
    this.forceRun = null;
    this.forceBlitz = null;
    this.pick = { O: -1, D: -1, t: 0, ready: 0, flash: { O: -9, D: -9 } };
    this.userD = this.dList[clamp(this.userIdx ?? 4, 0, this.dList.length - 1)];
    this.driveRec = null;
    this.steerRec = null;
    this.playClock = 0;
    this.hike = 0;
    this.t = 0;
    this.carrier = null;
    this.ball = { mode: 'held', holder: this.qb, x: this.qb.x, y: this.qb.y, z: 34, vx: 0, vy: 0, vz: 0, spin: 0, spinRate: 0, wobble: 0, tumble: 0, tumbleRate: 0, trail: [], tried: new Map(), t: 0, pass: false, target: -1, bounces: 0 };
    this.aimRec = null;
    this.hoverAim = null;
    this.eyes = null;
    this.tackle = null;
    this.result = null;
    this.playType = 'pass';
    this.cupPick = null;
    this.celebrate = null;
    this.spot = null;
    this.byHuman = false;
    this.fumbleT = 0;
    this.pressure = 0;
    this.pocketT = 0;
    this.next = null;
    for (const r of this.refs) r.sig = 'idle';
  }

  assignRoute(i) {
    const w = this.recv[i], d = this.dir;
    const rel = this.custom[i];
    let pts, name;
    const side = w.role === 'RB' ? -Math.sign(w.hy - CY) || 1 : Math.sign(w.hy - CY) || 1;
    if (rel) { pts = rel.map(([fx, ly]) => [w.hx + fx * d, w.hy + ly]); name = 'YOUR ROUTE'; }
    else {
      name = this.concept[1 + i];
      pts = ROUTES[name].map(([f, l]) => [w.hx + f * 0.82 * d, w.hy + l * side]);
    }
    w.route = pts.map(([x, y]) => [clamp(x, END[0] + 20, END[1] - 20), clamp(y, SIDE[0] + 26, SIDE[1] - 26)]);
    w.routeName = name;
    w.stopRoute = !rel && STOPS.has(name);
    w.wi = 1;
  }

  // Coverage: each defender gets a job for the play.
  callDefense(blitzOK) {
    const d = this.dir, L = this.los;
    const Z = (f, y, r, deep = false) => ({ type: 'zone', ax: L + f * d, ay: y, r, deep });
    const blitz = this.forceBlitz != null ? this.forceBlitz : blitzOK && Math.random() < 0.32;
    for (const p of this.dl) p.job = { type: 'rush' };
    const [lb0, lb1] = this.lb, [cb0, cb1] = this.cb, [s0, s1] = this.sf, nb = this.nb;
    const ss = this.slotSide;
    if (this.call === 'COVER 1') {
      cb0.job = { type: 'man', w: this.wr[0] };
      cb1.job = { type: 'man', w: this.wr[1] };
      nb.job = { type: 'man', w: this.wr[2] };
      lb0.job = { type: 'man', w: this.rb };
      lb1.job = blitz ? { type: 'rush', blitz: true } : Z(150, CY, 190);
      s0.job = { type: 'deep' };
      s1.job = Z(210, CY + ss * 60, 200);
    } else if (this.call === 'COVER 3') {
      cb0.job = Z(400, SIDE[0] + 130, 270, true);
      cb1.job = Z(400, SIDE[1] - 130, 270, true);
      s0.job = Z(440, CY, 270, true);
      nb.job = Z(120, CY + ss * 270, 210);
      s1.job = Z(120, CY - ss * 270, 210);
      lb0.job = blitz && Math.random() < 0.5 ? { type: 'rush', blitz: true } : Z(160, CY - 105, 180);
      lb1.job = lb0.job.type !== 'rush' && blitz ? { type: 'rush', blitz: true } : Z(160, CY + 105, 180);
    } else {
      cb0.job = Z(100, SIDE[0] + 90, 200);
      cb1.job = Z(100, SIDE[1] - 90, 200);
      s0.job = Z(390, CY - 190, 280, true);
      s1.job = Z(390, CY + 190, 280, true);
      nb.job = Z(150, CY + ss * 130, 180);
      lb0.job = Z(160, CY - ss * 40, 180);
      lb1.job = blitz ? { type: 'rush', blitz: true } : Z(160, CY - ss * 160, 180);
    }
    this.blitzers = this.players.filter((p) => p.team === 'D' && p.job.type === 'rush' && p.job.blitz);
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
          const c = cols[(Math.random() * cols.length) | 0];
          const navy = c === '#2a4f9a' || c === '#1d3c78';
          fans.push({ x: x + rand(-2, 2), y: y + rand(-2, 2), band, c, h: heads[(Math.random() * heads.length) | 0], ph: Math.random() * 6, navy, away: navy, seed: Math.random(), reach: 0 });
        }
      }
    }
    this.fans = fans;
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

  // ------------------------------------------------------------------ helpers
  cupDefs() {
    const v = this.view;
    return this.app.cups.cups.map((c) => { const p = v.toPhoto(c.x * this.W, c.y * this.H); return { id: c.id, x: p.x, y: p.y }; });
  }

  // Where a receiver will be in `T` seconds if he keeps running his route.
  predict(w, T) {
    let x = w.x, y = w.y;
    const pts = w.route;
    if (!pts || this.state === 'presnap' || this.state === 'reset') { x = w.hx; y = w.hy; }
    if (!pts) return [x, y];
    let rem = w.sp * 0.9 * Math.max(0, T - (this.state === 'live' ? 0 : 0.15));
    let i = this.state === 'live' ? w.wi : 1;
    while (rem > 0 && i < pts.length) {
      const dx = pts[i][0] - x, dy = pts[i][1] - y, L = Math.hypot(dx, dy);
      if (L >= rem) return [x + (dx / L) * rem, y + (dy / L) * rem];
      x = pts[i][0]; y = pts[i][1]; rem -= L; i++;
    }
    if (rem > 0 && !w.stopRoute && pts.length > 1) {
      const a = pts[pts.length - 2], b = pts[pts.length - 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      x += ((b[0] - a[0]) / L) * rem; y += ((b[1] - a[1]) / L) * rem;
    }
    return [clamp(x, END[0] + 20, END[1] - 20), clamp(y, SIDE[0] + 24, SIDE[1] - 24)];
  }

  flightT(D, k) { // k: 0 = lob ... 1 = bullet
    const lob = 0.55 + D / 640, bullet = 0.3 + D / 1350;
    return lob + (bullet - lob) * k;
  }

  // How open a receiver is: the head start (s) he has over the closest defender to the spot.
  openness(w, k = 0.35) {
    const qb = this.qb;
    let [px, py] = this.predict(w, 0.9);
    const T = this.flightT(Math.hypot(px - qb.x, py - qb.y), k);
    [px, py] = this.predict(w, T + 0.05);
    let best = 9;
    const pre = this.state !== 'live';
    for (const p of this.players) {
      if (p.team !== 'D' || p.state !== 'up' || p.engaged) continue;
      if (p.role === 'DL' || (p.job && p.job.type === 'rush')) continue;
      // how far short of the spot he'll still be when the ball gets there (he reads it late)
      const reach = p.sp * 0.85 * Math.max(0, T - (pre ? 0.6 : 0.18));
      best = Math.min(best, (Math.hypot(p.x - px, p.y - py) - 26 - reach) / 200);
    }
    for (const c of this.cupDefs()) {
      if (segDist(c.x, c.y, qb.x, qb.y, px, py) < 100) best = Math.min(best, -0.5);
      best = Math.min(best, (Math.hypot(c.x - px, c.y - py) - 100) / 200);
    }
    return { o: best, x: px, y: py, T };
  }

  statusColor(o) { return o > 0.32 ? '120,255,150' : o > 0 ? '255,205,90' : '255,85,80'; }

  shakeIt(a, x, y) {
    this.shake = Math.max(this.shake, a);
    this.punch = { x, y, t: 0, a: Math.min(1, a / 12) };
  }

  puff(x, y, n = 3, col = '190,170,130') {
    for (let i = 0; i < n; i++) this.puffs.push({ x: x + rand(-8, 8), y: y + rand(-8, 8), vx: rand(-40, 40), vy: rand(-40, 40), t: 0, life: rand(0.35, 0.6), s: rand(18, 30), col });
    if (this.puffs.length > 60) this.puffs.splice(0, this.puffs.length - 60);
  }

  // ------------------------------------------------------------------ input (hover + touch)
  handleHands(dt, field) {
    const hands = this.hands, v = this.view, H = this.H;
    hands.update(dt, field, this.W, H);
    const live = new Set();
    this.hoverQB = 0;
    this.hoverWR = null;
    this.hoverAim = null;
    this.hoverDef = null;
    let bestAim = 0;
    for (const h of hands.list) {
      const P = v.toPhoto(h.x, h.y);
      h.px = P.x; h.py = P.y;
      h.plate = null;
      if (this.sideSeen) this.sideSeen[h.side] = 0;
    }
    this.updatePlates(dt); // a hand over an end zone between plays belongs to that team's plate
    for (const h of hands.list) {
      live.add(h.id);
      const P = { x: h.px, y: h.py };
      const role = this.roleOfHand(h);
      let rec = this.recs.get(h.id);
      if (h.state === 'touch') {
        if (!rec) {
          rec = { id: h.id, h, x: P.x, y: P.y, sx: P.x, sy: P.y, path: [{ x: P.x, y: P.y }], mode: 'none', spd: [], role };
          this.recs.set(h.id, rec);
          if (h.plate != null) rec.mode = 'ui';
          else this.touchStart(rec, h);
        }
        rec.h = h;
        rec.x = P.x; rec.y = P.y;
        const last = rec.path[rec.path.length - 1];
        if (Math.hypot(last.x - P.x, last.y - P.y) > 10) rec.path.push({ x: P.x, y: P.y });
        rec.spd.push({ t: this.time, s: Math.hypot(h.vx, h.vy) });
        while (rec.spd.length && this.time - rec.spd[0].t > 0.16) rec.spd.shift();
      } else {
        if (rec) { this.touchEnd(rec); this.recs.delete(h.id); }
        // hover: what is the hand over?
        if (h.hover < 0.05 || h.plate != null || this.state === 'call' || this.state === 'final') continue;
        if (role === 'D') { this.defHover(h, P); continue; }
        if (this.state === 'presnap' || this.state === 'reset') {
          const dq = Math.hypot(P.x - this.qb.x, P.y - this.qb.y);
          if (dq < 170) this.hoverQB = Math.max(this.hoverQB, h.hover);
          else {
            let bi = -1, bd = 95;
            this.recv.forEach((w, i) => { const dd = Math.hypot(P.x - w.x, P.y - w.y); if (dd < bd) { bd = dd; bi = i; } });
            if (bi >= 0 && (!this.hoverWR || h.hover > this.hoverWR.a)) this.hoverWR = { i: bi, a: h.hover, h };
          }
        } else if (this.state === 'live' && this.qbHasBall() && this.playType === 'pass') {
          const dq = Math.hypot(P.x - this.qb.x, P.y - this.qb.y);
          if (dq < 150) this.hoverQB = Math.max(this.hoverQB, h.hover);
          else if (P.y > SIDE[0] - 20 && P.y < SIDE[1] + 20 && h.hover > bestAim) { bestAim = h.hover; this.hoverAim = { x: P.x, y: P.y, a: h.hover, h }; }
        }
      }
    }
    for (const [id, rec] of this.recs) if (!live.has(id)) { this.touchEnd(rec); this.recs.delete(id); }
    // fans reach up toward a hand hovering over the stands
    this.standHands = hands.list.filter((h) => h.y < 130 || h.y > H - 130);
  }

  touchStart(rec, h) {
    const H = this.H;
    if (h.y < 105 || h.y > H - 105) {
      rec.mode = 'slap';
      if (!inMenuZone(h.x, h.y, H)) this.stompWave(h.y < H / 2 ? 0 : 1, rec.x);
      return;
    }
    if (this.state === 'call' || this.state === 'final') { rec.mode = 'ui'; return; }
    if (this.h2h && rec.role === 'D' && !(this.carrier && this.carrier.team === 'D')) return this.defTouchStart(rec);
    // head to head, after the catch / handoff / pick: your finger steers the ball carrier
    const c = this.carrier;
    if (this.h2h && this.state === 'live' && c && c !== this.qb && c.state === 'up' && rec.role === c.team) {
      rec.mode = 'steer';
      let np = null, nd = 100;
      for (const q of this.players) { if (q.team === c.team || q.state !== 'up') continue; const dd = Math.hypot(q.x - c.x, q.y - c.y); if (dd < nd) { nd = dd; np = q; } }
      if (np && !(c.stiff > 0) && Math.hypot(rec.x - np.x, rec.y - np.y) < 110) this.stiffArm(c, np);
      if (!this.steerRec) this.steerRec = rec;
      return;
    }
    if (this.h2h && rec.role !== 'O') return;
    if (this.state === 'presnap') {
      if (Math.hypot(rec.x - this.qb.x, rec.y - this.qb.y) < 125) {
        rec.mode = 'aim';
        this.aimRec = rec;
        this.snap(true);
        return;
      }
      let bi = -1, bd = 90;
      this.recv.forEach((w, i) => { const dd = Math.hypot(rec.x - w.x, rec.y - w.y); if (dd < bd) { bd = dd; bi = i; } });
      if (bi >= 0) { rec.mode = 'route'; rec.ri = bi; rec.path = [{ x: this.recv[bi].x, y: this.recv[bi].y }]; sfx.play('tick', { x: h.x / this.W, vol: 0.4 }); }
    } else if (this.state === 'live' && this.qbHasBall() && this.playType === 'pass' && !this.aimRec) {
      rec.mode = 'aim';
      this.aimRec = rec;
      this.byHuman = true;
      sfx.play('tick', { x: h.x / this.W, vol: 0.3, pitch: 0.8 });
    }
  }

  touchEnd(rec) {
    if (rec === this.driveRec) this.driveRec = null;
    if (rec === this.steerRec) this.steerRec = null;
    if (rec.mode === 'route') this.finishRoute(rec);
    if (rec.mode === 'aim' && this.aimRec === rec) {
      this.aimRec = null;
      const qb = this.qb;
      if (this.state === 'live' && this.qbHasBall() && Math.hypot(rec.x - qb.x, rec.y - qb.y) > 90) {
        const spd = rec.spd.reduce((m, s) => Math.max(m, s.s), 0);
        const k = clamp((spd - 260) / 900, 0, 1);
        this.throwBall(rec.x, rec.y, k, 0.6);
      }
    }
  }

  finishRoute(rec) {
    const i = rec.ri;
    if (this.state !== 'presnap' || i === undefined) return;
    const w = this.recv[i];
    const pts = [[w.hx, w.hy]];
    for (const p of rec.path) {
      const l = pts[pts.length - 1];
      if (Math.hypot(p.x - l[0], p.y - l[1]) > 28) pts.push([p.x, p.y]);
    }
    let len = 0;
    for (let k = 1; k < pts.length; k++) len += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
    if (len < 90) return;
    this.custom[i] = simplify(pts).map(([x, y]) => [(x - w.hx) * this.dir, y - w.hy]);
    this.assignRoute(i);
    sfx.play('chime', { x: w.x / this.W, vol: 0.45, pitch: 1.2 + i * 0.15 });
    this.calls.add('PLAY CALLED', clamp(w.x + this.dir * 260, 520, 1400), clamp(w.y, 340, 640), { px: 40, color: this.tO, glow: this.cO, gap: 70, life: 1.3 });
  }

  qbHasBall() { return this.ball && this.ball.mode === 'held' && this.ball.holder === this.qb; }

  // ------------------------------------------------------------------ update
  update(dt, field) {
    this.time += dt;
    this.view = stillView(this.app);
    const m = this.app.music;
    this.handleHands(dt, field);
    if (field.touches.length) this.idle = 0; else this.idle += dt;
    if (this.hands.list.length) this.noHands = 0; else this.noHands += dt;

    // slow motion on the big moments
    this.slow = Math.max(0, this.slow - dt);
    this.timeScale += ((this.slow > 0 ? 0.28 : 1) - this.timeScale) * Math.min(1, dt * (this.slow > 0 ? 14 : 4));
    const sdt = dt * this.timeScale;
    this.t += sdt;

    this.horseGlow = Math.max(0, this.horseGlow - dt * 0.4);
    this.beatHop = Math.max(0, this.beatHop - dt * 5);
    this.clapFlash = Math.max(0, this.clapFlash - dt * 4);
    this.hype.O = Math.max(0, this.hype.O - dt * 0.3);
    this.hype.D = Math.max(0, this.hype.D - dt * 0.3);
    this.shake = Math.max(0, this.shake - dt * 30);
    if (this.punch && (this.punch.t += dt) > 0.5) this.punch = null;

    for (const p of this.players) { p.wvx = 0; p.wvy = 0; p.look = null; }

    if (this.h2h) this.updateGame(dt);
    if (this.state === 'presnap') this.updatePresnap(sdt);
    else if (this.state === 'call') this.updateCall(sdt);
    else if (this.state === 'final') this.updateFinal(dt);
    else if (this.state === 'live') this.updateLive(sdt);
    else if (this.state === 'dead') this.updateDead(sdt);
    else if (this.state === 'reset') this.updateReset(sdt);

    for (const p of this.players) integrate(p, sdt);
    this.collide(sdt);
    this.updateBall(sdt);
    if (this.h2h) this.recordFrame(sdt);
    this.updateRefs(sdt);
    this.updateChains(dt);

    for (const w of this.waves) w.t += dt;
    this.waves = this.waves.filter((w) => w.t < 2);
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
    for (const p of this.puffs) { p.t += sdt; p.x += p.vx * sdt; p.y += p.vy * sdt; }
    this.puffs = this.puffs.filter((p) => p.t < p.life);
    for (const c of this.confetti) {
      c.t += sdt;
      c.vz = Math.max(-90, c.vz - 260 * sdt);
      c.x += c.vx * sdt; c.y += c.vy * sdt; c.z += c.vz * sdt;
      c.vx *= 1 - sdt * 0.8; c.vy *= 1 - sdt * 0.8;
      c.ph += c.spin * sdt;
    }
    this.confetti = this.confetti.filter((c) => c.z > 0 && c.t < 5);
    this.flames.update(dt);
    this.fw.update(dt);
    this.calls.update(dt);
    this.pings = this.pings.filter((p) => (p.t += dt) < 0.8);
  }

  updateReset(dt) {
    let far = 0;
    for (const p of this.players) {
      if (p.state !== 'up') continue;
      const dd = Math.hypot(p.hx - p.x, p.hy - p.y);
      far = Math.max(far, dd);
      if (dd > 4) steer(p, p.hx, p.hy, 0.62, 60);
      else p.look = p.face;
    }
    if (far < 8 || this.t > 3.2) {
      this.state = this.h2h ? 'call' : 'presnap';
      this.t = 0;
      for (const p of this.players) { p.x = p.hx; p.y = p.hy; p.vx = p.vy = 0; p.heading = p.face; if (p.state !== 'up') { p.state = 'up'; p.z = 0; } }
    }
  }

  updatePresnap(dt) {
    for (const p of this.players) {
      p.look = p.face;
      steer(p, p.hx, p.hy, 0.3, 30);
    }
    // the QB reads the defense while a hand hovers over him: head on a swivel
    if (this.hoverQB > 0.2) this.qb.look = this.qb.face + Math.sin(this.time * 2.6) * 0.9;
    if (this.h2h) {
      // head-to-head: the user defender can creep around (not past the line); the play clock snaps it
      const u = this.userD, r = this.driveRec;
      if (u && r) {
        const lim = this.los + this.dir * 26;
        const tx = this.dir > 0 ? Math.max(lim, r.x) : Math.min(lim, r.x);
        steer(u, tx, clamp(r.y, SIDE[0] + 20, SIDE[1] - 20), 0.7, 20);
        u.hx = u.x; u.hy = u.y;
      }
      this.playClock -= dt;
      if (this.sideSeen.bottom > 6 && this.sideSeen.top > 6 && this.t > 1.6) this.playClock = Math.min(this.playClock, 0); // nobody there
      if (this.playClock <= 0 && !this.recs.size) this.snap(true);
      else if (this.playClock <= 0 && this.playClock < -4) this.snap(true);
      return;
    }
    // autoplay: snap quickly when nobody's around, or after a while without a touch
    const quiet = this.noHands > 4 && this.t > 1.7;
    if ((quiet || this.idle > (this.hands.list.length ? 20 : 12)) && !this.recs.size) this.snap(false);
  }

  snap(byHuman) {
    this.state = 'live';
    this.t = 0;
    this.idle = 0;
    this.byHuman = byHuman;
    const customAny = this.custom.some((c) => c);
    this.playType = this.h2h ? (this.forceRun ? 'run' : 'pass') : !byHuman && !customAny && Math.random() < 0.26 ? 'run' : 'pass';
    this.callDefense(true);
    for (const p of this.players) {
      if (this.h2h && p === this.userD) { p.hx = p.x; p.hy = p.y; }
      p.x = p.hx; p.y = p.hy; p.vx = p.vy = 0; p.state = 'up'; p.z = 0;
    }
    this.hike = 0.2; // the center snaps it back to the quarterback
    this.recBuf = [];
    this.recT = 0;
    // pass protection: every rusher is picked up by the nearest lineman; the RB picks up a blitzer
    const rushers = this.players.filter((p) => p.team === 'D' && p.job.type === 'rush');
    const base = this.t + (this.playType === 'run' ? rand(0.7, 1.2) : rand(2.5, 3.6)) - (this.blitzers.length ? 0.5 : 0);
    let first = true;
    const used = new Set();
    for (const r of [...rushers].sort(() => Math.random() - 0.5)) {
      let best = null, bd = 1e9;
      const pool = r.job.blitz && this.playType === 'pass' ? [this.rb, ...this.ol] : this.ol;
      for (const o of pool) { if (used.has(o)) continue; const dd = Math.hypot(o.x - r.x, o.y - r.y); if (dd < bd) { bd = dd; best = o; } }
      r.shedAt = first ? base : base + rand(0.3, 1.6);
      first = false;
      if (best && bd < 260) {
        used.add(best);
        r.engaged = best; best.engaged = r;
        r.ex = (r.x + best.x) / 2; r.ey = (r.y + best.y) / 2;
        if (best === this.rb) { this.rb.route = null; r.shedAt = base + rand(0.4, 1.0); }
      } else r.shedAt = 0; // unblocked
    }
    this.pocketT = base;
    // the auto quarterback's progression
    this.reads = [0, 1, 2, 3].sort(() => Math.random() - 0.5);
    this.readI = 0;
    this.readT = 0.8;
    this.holeY = CY + (Math.random() < 0.5 ? -1 : 1) * (Math.random() < 0.5 ? 40 : 120);
    stadiumSfx.thump(this.qb.x / this.W, 0.5);
    sfx.play('click', { x: this.qb.x / this.W, vol: 0.5 });
    if (this.h2h) {
      // the calls are revealed at the snap
      const oc = OFF_CARDS[this.pick.O] || null, dc = DEF_CARDS[this.pick.D] || null;
      if (oc && dc) this.calls.add(`${oc.name}  vs  ${dc.name}`, clamp(this.los, 640, 1280), CY, { px: 34, color: '#ffffff', glow: this.cO, gap: 300, life: 1.6 });
      sfx.play('tick', { vol: 0.4, pitch: 0.6 });
    } else if (!byHuman) this.calls.add(this.playType === 'run' ? 'HANDOFF' : this.concept[0], clamp(this.los, 520, 1400), CY, { px: 34, color: this.tO, glow: this.cO, gap: 300, life: 1.2 });
  }

  // ------------------------------------------------------------------ the play
  updateLive(dt) {
    const qb = this.qb, b = this.ball;
    this.aimPt = this.aimRec ? { x: this.aimRec.x, y: this.aimRec.y } : this.hoverAim ? { x: this.hoverAim.x, y: this.hoverAim.y } : this.eyes;
    const holder = b.mode === 'held' ? b.holder : null;
    this.updateTrenches(dt);
    if (holder === qb) this.updateQB(dt);
    else if (qb.state === 'up' && qb !== this.carrier) {
      if (qb.engaged) { qb.engaged.engaged = null; qb.engaged = null; }
      steer(qb, qb.x + this.dir * 10, qb.y, 0.2, 20);
    }
    if (this.carrier) this.carrierAI(this.carrier, dt);
    // receivers (defenders read a slightly lagged picture of them)
    const lk = 1 - Math.exp(-dt / 0.22);
    for (const w of this.recv) {
      if (w.lx === undefined) { w.lx = w.x; w.ly = w.y; w.lvx = 0; w.lvy = 0; }
      w.lx += (w.x - w.lx) * lk; w.ly += (w.y - w.ly) * lk;
      w.lvx += (w.vx - w.lvx) * lk; w.lvy += (w.vy - w.lvy) * lk;
    }
    for (const w of this.recv) {
      if (w === this.carrier || w.state !== 'up' || w.engaged) continue;
      if (b.mode === 'air') this.playBall(w, dt, true);
      else if (b.mode === 'loose') this.chaseLoose(w);
      else if (this.carrier) this.blockFor(w, this.carrier);
      else if (this.playType === 'run' && w.role === 'RB') { /* handled by the handoff */ }
      else this.runRoute(w, dt);
    }
    if (this.playType === 'run' && holder === qb) this.handoff(dt);
    for (const o of this.ol) {
      if (o.state !== 'up' || o.engaged) continue;
      if (this.carrier && this.carrier !== qb) this.blockFor(o, this.carrier);
      else if (b.mode === 'loose') this.chaseLoose(o);
      else steer(o, o.hx - this.dir * 18, o.hy, 0.4, 30);
    }
    // defense
    for (const p of this.players) {
      if (p.team !== 'D' || p.state !== 'up' || p.engaged) continue;
      if (this.h2h && p === this.userD && this.driveRec) { // the defense player's man runs to his finger
        const r = this.driveRec;
        steer(p, r.x, r.y, 1, 14);
        if (b.mode === 'air' && Math.hypot(b.land.x - p.x, b.land.y - p.y) < 160) p.look = Math.atan2(b.y - p.y, b.x - p.x);
        continue;
      }
      if (p.job.type === 'rush' && holder === qb && !this.carrier) {
        steer(p, qb.x, qb.y, 1, 0);
        continue;
      }
      if (this.carrier && this.carrier.team === 'O') this.pursue(p, this.carrier);
      else if (this.carrier) this.blockFor(p, this.carrier);
      else if (b.mode === 'air') this.playBall(p, dt, false);
      else if (b.mode === 'loose') this.chaseLoose(p);
      else this.cover(p, dt);
    }
    // an interception return: the offense turns into tacklers
    if (this.carrier && this.carrier.team === 'D') for (const p of this.players) if (p.team === 'O' && p.state === 'up' && !p.engaged && p !== this.carrier) this.pursue(p, this.carrier);
    this.checkTackles(dt);
    if (this.t > 14 && this.state === 'live') this.endPlay('tackle', (holder || b).x);
  }

  // Offensive line vs defensive line: engaged pairs lean on a shared contact point that drifts
  // toward the quarterback (pass) or gets driven off the hole (run). At its shed time a rusher
  // swims past and the blocker can lose his feet.
  updateTrenches(dt) {
    const qb = this.qb, d = this.dir, b = this.ball;
    const run = this.playType === 'run';
    for (const r of this.players) {
      if (r.team !== 'D' || !r.engaged) continue;
      const o = r.engaged;
      if (o.state !== 'up' || r.state !== 'up' || o.engaged !== r) { r.engaged = null; if (o.engaged === r) o.engaged = null; continue; }
      const thrown = b.mode !== 'held' || b.holder !== qb;
      if (this.h2h && r === this.userD && this.driveRec) r.shedAt -= dt * 1.4; // fight off the block
      if (this.t >= r.shedAt || (thrown && this.t > r.shedAt - 1.2 && !run)) {
        r.engaged = null; o.engaged = null;
        const side = Math.random() < 0.5 ? -1 : 1;
        r.vx += -d * 60; r.vy += side * 140;
        if (Math.random() < 0.35) knockDown(o, -d * 40, -side * 60, 60);
        else o.stumble = 0.5;
        this.puff(o.x, o.y, 3);
        if (!thrown && !run) stadiumSfx.thump(r.x / this.W, 0.25);
        continue;
      }
      const tgt = this.carrier && run ? this.carrier : qb;
      let ux = tgt.x - r.ex, uy = tgt.y - r.ey;
      const ul = Math.hypot(ux, uy) || 1;
      ux /= ul; uy /= ul;
      if (run) {
        r.ex += d * 22 * dt;
        r.ey += Math.sign(r.ey - this.holeY || 1) * 34 * dt;
      } else if (!thrown) {
        const push = 10 + 9 * this.t;
        r.ex += ux * push * dt;
        r.ey += uy * push * dt;
      }
      const j = Math.sin(this.time * 9 + r.seed) * 5;
      const jx = -uy * j, jy = ux * j;
      steer(r, r.ex - ux * 14 + jx, r.ey - uy * 14 + jy, 1, 25);
      steer(o, r.ex + ux * 14 + jx, r.ey + uy * 14 + jy, 1, 25);
      r.look = Math.atan2(uy, ux);
      o.look = Math.atan2(-uy, -ux);
      r.handsUp = qb.throwAnim > 0 || (b.mode === 'air' && b.t < 0.3);
    }
  }

  updateQB(dt) {
    const qb = this.qb, d = this.dir;
    const setX = qb.hx - d * 44;
    // the most dangerous free rusher
    let fr = null, fd = 1e9;
    for (const p of this.players) {
      if (p.team !== 'D' || p.state !== 'up' || p.engaged) continue;
      const dd = Math.hypot(p.x - qb.x, p.y - qb.y);
      if (dd < fd) { fd = dd; fr = p; }
    }
    this.pressure = fr ? clamp(1 - (fd - 40) / 200, 0, 1) : 0;
    if (this.t < 0.7) { steer(qb, setX, qb.hy, 0.85, 20); qb.look = qb.face; } // the drop: backpedal, eyes downfield
    else if (fr && fd < 170) {
      // feel the rush: slide away inside the pocket
      const ax = qb.x - fr.x, ay = qb.y - fr.y, al = Math.hypot(ax, ay) || 1;
      steer(qb, clamp(qb.x + (ax / al) * 80, Math.min(this.los - d * 170, this.los - d * 30), Math.max(this.los - d * 170, this.los - d * 30)), clamp(qb.y + (ay / al) * 80, CY - 170, CY + 170), 0.75, 0);
    } else steer(qb, setX, qb.y + (qb.hy - qb.y) * 0.3, 0.4, 30);
    const aim = this.aimPt;
    if (aim) qb.look = Math.atan2(aim.y - qb.y, aim.x - qb.x);
    // the auto quarterback: progression reads (also takes over if a human snapped and walked off)
    const human = this.h2h ? this.aimRec || this.sideSeen[this.sideOf(this.poss)] < 3 : this.byHuman && (this.aimRec || this.hands.list.length || this.noHands < 1.2);
    if (human) return;
    const w = this.recv[this.reads[this.readI]];
    const usable = w.route && w.state === 'up';
    const o = usable ? this.openness(w, 0.4) : null;
    if (o) this.eyes = { x: o.x, y: o.y };
    if (this.t < this.readT) return;
    const thresh = 0.14 - Math.max(0, this.t - 1) * 0.25;
    const hurry = this.pressure > 0.6;
    let pick = o && (o.o > thresh || (hurry && o.o > -0.15)) ? o : null;
    if (!pick && (hurry || this.t > 1.9)) {
      // late in the down: take the best look on the field
      for (const r of this.recv) {
        if (!r.route || r.state !== 'up') continue;
        const q = this.openness(r, 0.4);
        q.score = q.o - Math.hypot(q.x - qb.x, q.y - qb.y) / 1500;
        if (q.o > (hurry ? -0.1 : thresh) && (!pick || q.score > pick.score)) pick = q;
      }
    }
    if (pick) {
      const D = Math.hypot(pick.x - qb.x, pick.y - qb.y);
      this.throwBall(pick.x, pick.y, clamp(1 - D / 900, 0.1, 0.85) * rand(0.7, 1.1), 0.85);
    } else if (this.pressure > 0.8 && Math.random() < 0.5 && this.t > 2) {
      // throw it away: over everyone's head, out of bounds
      const sy = qb.y < CY ? SIDE[0] - 60 : SIDE[1] + 60;
      this.throwBall(qb.x + d * rand(120, 300), sy, 0.5, 0);
      this.calls.add('THROWN AWAY', clamp(qb.x, 520, 1400), CY, { px: 36, color: '#ffffff', gap: 250, life: 1.1 });
    } else {
      this.readI = (this.readI + 1) % this.reads.length;
      this.readT = this.t + 0.4;
    }
  }

  handoff(dt) {
    const qb = this.qb, rb = this.rb, d = this.dir;
    const meshX = qb.hx - d * 10, meshY = (qb.hy + rb.hy) / 2;
    steer(qb, meshX, meshY + (qb.hy - rb.hy) * 0.3, 0.7, 10);
    steer(rb, meshX + d * 10, meshY, 1, 0);
    if (this.t > 0.42 || Math.hypot(qb.x - rb.x, qb.y - rb.y) < 34) {
      this.ball.holder = rb;
      this.carrier = rb;
      rb.runA = d > 0 ? 0 : Math.PI;
      sfx.play('tick', { x: rb.x / this.W, vol: 0.3, pitch: 0.7 });
    }
  }

  runRoute(w, dt) {
    const pts = w.route;
    if (!pts) { steer(w, w.hx - this.dir * 10, w.hy, 0.3, 20); return; }
    if (w.wi < pts.length) {
      const [tx, ty] = pts[w.wi];
      if (Math.hypot(tx - w.x, ty - w.y) < 16) {
        const nx = pts[w.wi + 1];
        if (nx) {
          // a crisp cut: plant and redirect the momentum
          const a0 = Math.atan2(w.vy, w.vx), a1 = Math.atan2(nx[1] - ty, nx[0] - tx);
          const amt = Math.abs(angDiff(a1, a0));
          if (amt > 0.45) {
            const sp = Math.hypot(w.vx, w.vy) * (1 - 0.32 * Math.min(1, amt / 1.6));
            w.vx = Math.cos(a1) * sp; w.vy = Math.sin(a1) * sp;
            w.cut = 0.25;
            this.puff(w.x, w.y, 2);
          }
        }
        w.wi++;
      } else steer(w, tx, ty, 1, 0);
    } else if (w.stopRoute) {
      // sit down in the hole, face the quarterback, slide away from the closest defender
      let nd = null, ndd = 1e9;
      for (const p of this.players) if (p.team === 'D' && p.state === 'up') { const dd = Math.hypot(p.x - w.x, p.y - w.y); if (dd < ndd) { ndd = dd; nd = p; } }
      if (nd && ndd < 90) steer(w, w.x + (w.x - nd.x) * 0.6, w.y + (w.y - nd.y) * 0.6, 0.35, 0);
      w.look = Math.atan2(this.qb.y - w.y, this.qb.x - w.x);
    } else {
      const a = pts[pts.length - 2], z = pts[pts.length - 1];
      const L = Math.hypot(z[0] - a[0], z[1] - a[1]) || 1;
      steer(w, clamp(w.x + ((z[0] - a[0]) / L) * 200, END[0] + 30, END[1] - 30), clamp(w.y + ((z[1] - a[1]) / L) * 200, SIDE[0] + 30, SIDE[1] - 30), 1, 40);
    }
  }

  // Coverage before the throw: man, zone and deep help, shading toward the QB's eyes / your aim.
  cover(p, dt) {
    const d = this.dir, qb = this.qb, L = this.los, job = p.job, aim = this.aimPt;
    let tx = p.x, ty = p.y, frac = 0.9, read = 0.15;
    if (job.type === 'man') {
      const w = job.w;
      if (!w.route) { // his man stayed in to block: spy the quarterback
        tx = L + d * 110; ty = qb.y; frac = 0.5;
      } else {
        // trail technique off a lagged read of his man: a step underneath, on the inside hip.
        // Sharp cuts beat the lag, so separation is earned at the break.
        const inside = Math.sign(CY - w.y) || 1;
        tx = w.lx + w.lvx * 0.3 - d * 16;
        ty = w.ly + w.lvy * 0.3 + inside * 20;
        frac = 1;
      }
    } else if (job.type === 'zone') {
      read = 0.35;
      let threat = null, tb = -1e9;
      for (const w of this.recv) {
        if (!w.route || w.state !== 'up') continue;
        const dd = Math.hypot(w.x - job.ax, w.y - job.ay);
        const depth = (w.x - L) * d;
        if (job.deep) {
          if (Math.abs(w.y - job.ay) < job.r && depth > (job.ax - L) * d - 260) { const sc = depth; if (sc > tb) { tb = sc; threat = w; } }
        } else if (dd < job.r) { const sc = -dd; if (sc > tb) { tb = sc; threat = w; } }
      }
      if (threat) {
        if (job.deep) {
          tx = (Math.max((threat.x - L) * d + 70, (job.ax - L) * d - 40)) * d + L;
          ty = threat.y + (job.ay - threat.y) * 0.25;
        } else {
          const qx = qb.x - threat.x, qy = qb.y - threat.y, ql = Math.hypot(qx, qy) || 1;
          tx = threat.x + threat.vx * 0.25 + (qx / ql) * 28;
          ty = threat.y + threat.vy * 0.25 + (qy / ql) * 28;
        }
        frac = 1;
      } else { tx = job.ax; ty = job.ay; frac = 0.6; p.look = Math.atan2(qb.y - p.y, qb.x - p.x); }
    } else if (job.type === 'deep') {
      let deep = null;
      for (const w of this.recv) if (w.route && (!deep || (w.x - deep.x) * d > 0)) deep = w;
      tx = L + d * Math.max((deep.x - L) * d + 110, 380);
      ty = (deep.y + CY) / 2;
      frac = 1;
      read = 0.25;
    }
    // read the quarterback: shade toward where he's looking / where your hand is
    if (aim) {
      const w8 = read * clamp(1 - Math.hypot(aim.x - p.x, aim.y - p.y) / 480, 0, 1);
      tx += (aim.x - tx) * w8;
      ty += (aim.y - ty) * w8;
    }
    steer(p, tx, ty, frac, 25);
  }

  // Ball in the air: the intended receiver (or anyone close) goes to where it comes down;
  // defenders break on it once they've read the throw.
  playBall(p, dt, offense) {
    const b = this.ball, land = b.land;
    const toL = Math.hypot(land.x - p.x, land.y - p.y), left = Math.max(0, land.t - b.t);
    const dh = Math.hypot(b.x - p.x, b.y - p.y);
    if (offense) {
      const mine = p.idx === b.target || toL < 230;
      if (mine) {
        steer(p, land.x, land.y, 1, 10);
        if (left < 0.5) p.look = Math.atan2(b.y - p.y, b.x - p.x);
      } else this.runRoute(p, dt);
    } else if (b.t > p.react) {
      const can = toL / p.sp < left + 0.5;
      if (can && toL < 480) steer(p, land.x + (b.x - land.x) * 0.06, land.y + (b.y - land.y) * 0.06, 1, 0);
      else steer(p, land.x, land.y, 0.7, 40);
      if (left < 0.6) p.look = Math.atan2(b.y - p.y, b.x - p.x);
    } else this.cover(p, dt);
    // go up for it / lay out for it
    if (p.z === 0 && dh < 70 && b.vz < 0 && b.z - p.z > 68 && b.z < 140 && p.role !== 'DL') { p.vz = 300; }
    if (offense && p.idx === b.target && left < 0.22 && toL > 32 && toL < 80 && !p.dive) {
      p.dive = 0.35;
      const a = Math.atan2(land.y - p.y, land.x - p.x);
      knockDown(p, Math.cos(a) * 330, Math.sin(a) * 330, 120, true);
    }
  }

  chaseLoose(p) {
    const b = this.ball;
    if (Math.hypot(b.x - p.x, b.y - p.y) < 480) steer(p, b.x + b.vx * 0.2, b.y + b.vy * 0.2, 1, 0);
    else steer(p, b.x, b.y, 0.4, 60);
  }

  // Angle of pursuit: run at where the carrier is going to be.
  pursue(q, c) {
    const dd = Math.hypot(c.x - q.x, c.y - q.y);
    const lead = clamp(dd / q.sp, 0, 1.1) * 0.75;
    steer(q, c.x + c.vx * lead, c.y + c.vy * lead, q.role === 'DL' || q.role === 'OL' ? 0.9 : 1, 0);
  }

  // Lead blocking for the ball carrier: get between him and the nearest chaser.
  blockFor(o, c) {
    if (o.blockT > 0 && o.blockOn && o.blockOn.state === 'up') {
      const q = o.blockOn;
      steer(o, q.x + (c.x - q.x) * 0.1, q.y + (c.y - q.y) * 0.1, 1, 0);
      o.look = Math.atan2(q.y - o.y, q.x - o.x);
      return;
    }
    let best = null, bd = 1e9;
    for (const q of this.players) {
      if (q.team === o.team || q.state !== 'up' || q.blockT > 0) continue;
      const dq = Math.hypot(q.x - c.x, q.y - c.y);
      if (dq > 300) continue;
      const dd = Math.hypot(q.x - o.x, q.y - o.y);
      if (dd < bd) { bd = dd; best = q; }
    }
    if (best && bd < 320) {
      const ux = c.x - best.x, uy = c.y - best.y, ul = Math.hypot(ux, uy) || 1;
      steer(o, best.x + (ux / ul) * 22, best.y + (uy / ul) * 22, 1, 0);
      if (bd < 30) {
        o.blockT = best.blockT = rand(0.45, 0.9);
        o.blockOn = best;
        best.vx *= 0.3; best.vy *= 0.3;
        stadiumSfx.thump(o.x / this.W, 0.18);
      }
    } else steer(o, c.x - this.dir * (o.team === 'O' ? 40 : -40), c.y + (o.y - c.y) * 0.5, 0.55, 50);
  }

  // Ball carrier: pick the best lane among a fan of headings, juke or spin when a tackler closes.
  carrierAI(c, dt) {
    if (c.state !== 'up') return;
    if (this.h2h && this.steerRec && this.steerRec.role === c.team) return this.userCarrier(c, dt);
    const g = c.team === 'O' ? this.dir : -this.dir;
    c.laneT = (c.laneT || 0) - dt;
    if (c.laneT <= 0) {
      c.laneT = 0.1;
      const base = g > 0 ? 0 : Math.PI;
      let best = base, bs = -1e9;
      for (let k = -5; k <= 5; k++) {
        const a = base + k * 0.27;
        const px = c.x + Math.cos(a) * 110, py = c.y + Math.sin(a) * 110;
        let s = (px - c.x) * g;
        for (const q of this.players) {
          if (q.team === c.team || q.state !== 'up' || q.blockT > 0 || q.engaged) continue;
          const dq = Math.hypot(q.x - px, q.y - py);
          s -= 190 * Math.exp(-Math.max(0, dq - 20) / 75);
        }
        for (const cu of this.cupDefs()) s -= 200 * Math.exp(-Math.max(0, Math.hypot(cu.x - px, cu.y - py) - 60) / 60);
        if (py < SIDE[0] + 34 || py > SIDE[1] - 34) s -= 220;
        if (this.playType === 'run' && c === this.rb && (c.x - this.los) * this.dir < 10) s -= Math.abs(py - this.holeY) * 0.7;
        s -= Math.abs(angDiff(a, c.runA ?? base)) * 25; // don't zig-zag for nothing
        if (s > bs) { bs = s; best = a; }
      }
      c.runA = best;
    }
    steer(c, c.x + Math.cos(c.runA) * 200, c.y + Math.sin(c.runA) * 200, 1, 0);
    // jukes and spins
    c.jukeCd = (c.jukeCd || 0) - dt;
    if (c.jukeCd > 0) return;
    let np = null, nd = 1e9;
    for (const q of this.players) {
      if (q.team === c.team || q.state !== 'up' || q.blockT > 0 || q.engaged) continue;
      const dd = Math.hypot(q.x - c.x, q.y - c.y);
      if (dd < nd) { nd = dd; np = q; }
    }
    if (!np || nd > 85) return;
    const ux = (c.x - np.x) / nd, uy = (c.y - np.y) / nd;
    const closing = (np.vx - c.vx) * ux + (np.vy - c.vy) * uy;
    if (closing < 70) return;
    c.jukeCd = 1.1;
    const r = Math.random();
    if (r < 0.5) {
      const sp = Math.hypot(c.vx, c.vy) || 1;
      const px = -c.vy / sp, py = c.vx / sp;
      const s = px * (np.x - c.x) + py * (np.y - c.y) > 0 ? -1 : 1;
      c.vx = c.vx * 0.55 + px * s * 250; c.vy = c.vy * 0.55 + py * s * 250;
      c.juke = 0.35;
      c.runA = Math.atan2(c.vy, c.vx);
      this.puff(c.x, c.y, 3);
      if (Math.random() < 0.4) { np.stumble = 0.6; if (Math.random() < 0.35) { knockDown(np, np.vx, np.vy, 30); this.calls.add('ANKLES!', clamp(c.x, 520, 1400), CY, { px: 40, color: this.tO, glow: this.cO, gap: 250, life: 1 }); } }
      sfx.play('whoosh', { x: c.x / this.W, vol: 0.25, pitch: 1.6 });
    } else if (r < 0.75) {
      c.spinT = 0.42;
      c.juke = 0.3;
      sfx.play('whoosh', { x: c.x / this.W, vol: 0.25, pitch: 1.2 });
    }
  }

  checkTackles(dt) {
    const b = this.ball;
    if (b.mode !== 'held' || this.state !== 'live') return;
    const c = b.holder;
    const d = this.dir;
    if (c.state !== 'up' && !this.tackle) this.tackle = { t: 0, c }; // down by contact (a diving catch)
    if (c.state === 'up') {
      // touchdown?
      if (c.team === 'O' && (d > 0 ? c.x > GOAL[1] + 4 : c.x < GOAL[0] - 4)) return this.touchdown(c);
      if (c.team === 'D' && (d > 0 ? c.x < GOAL[0] - 4 : c.x > GOAL[1] + 4)) return this.touchdown(c);
      // out of bounds
      if (c !== this.qb || this.carrier === c) {
        if (c.y < SIDE[0] - 2 || c.y > SIDE[1] + 2 || c.x < END[0] || c.x > END[1]) {
          stadiumSfx.whistle(c.x / this.W, 0.4);
          return this.endPlay('oob', c.x);
        }
      }
      for (const q of this.players) {
        if (q.team === c.team || q.state !== 'up' || q.engaged || q.tackleCd > 0) continue;
        if (Math.hypot(q.x - c.x, q.y - c.y) < 28 && Math.abs(q.z - c.z) < 40) { this.tryTackle(q, c); if (c.state !== 'up') break; }
      }
      // head to head: the defense player's diving tackle
      const u = this.userD;
      if (c.state === 'up' && u && u.diveAt === c && u.state === 'fall' && Math.hypot(u.x - c.x, u.y - c.y) < 46 && Math.abs(u.z - c.z) < 60) {
        u.diveAt = null;
        this.tryTackle(u, c, 0.14);
        if (c.state !== 'up') this.calls.add('DIVING TACKLE!', clamp(c.x, 520, 1400), CY, { px: 46, color: this.tD, glow: this.cD, gap: 250, life: 1.1 });
      }
      if (c.state === 'up' && c.team === 'O') {
        for (const cu of this.cupDefs()) {
          if (Math.hypot(cu.x - c.x, cu.y - c.y) < 70) {
            const a = Math.atan2(c.y - cu.y, c.x - cu.x);
            knockDown(c, c.vx * 0.3 + Math.cos(a) * 120, c.vy * 0.3 + Math.sin(a) * 120, 90);
            this.tackle = { t: 0, c, kind: 'cup' };
            this.shakeIt(6, c.x, c.y);
            stadiumSfx.thump(c.x / this.W, 0.9);
            this.calls.add('CUP STOP!', clamp(c.x, 520, 1400), CY, { px: 46, color: this.tD, glow: this.cD, gap: 250, life: 1.2 });
            break;
          }
        }
      }
    }
    if (this.tackle) {
      this.tackle.t += dt;
      if (c.state === 'down' || this.tackle.t > 0.9) {
        stadiumSfx.whistle(c.x / this.W, 0.4);
        this.endPlay(c === this.qb && !this.carrier ? 'sack' : 'tackle', c.x);
      }
    }
  }

  tryTackle(q, c, bonus = 0) {
    q.tackleCd = 0.6;
    const rvx = q.vx - c.vx, rvy = q.vy - c.vy, rel = Math.hypot(rvx, rvy);
    let p = 0.74 + bonus;
    if (c.stiff > 0) p -= 0.35;
    if (c.juke > 0) p -= 0.3;
    if (c.spinT > 0) p -= 0.25;
    if (c === this.qb && !this.carrier) p += 0.25;
    if (q.role === 'DL' && c !== this.qb) p -= 0.12;
    if (rel > 300) p += 0.1;
    if (Math.random() < p) {
      // wrapped up: both bodies keep their combined momentum and go down together
      const mq = q.m, mc = c.m;
      const vx = (c.vx * mc + q.vx * mq) / (mc + mq), vy = (c.vy * mc + q.vy * mq) / (mc + mq);
      knockDown(c, vx * 0.95, vy * 0.95, 60 + rel * 0.18);
      knockDown(q, vx * 0.85 + rand(-30, 30), vy * 0.85 + rand(-30, 30), 50);
      this.tackle = { t: 0, c, q };
      stadiumSfx.thump(c.x / this.W, Math.min(1, 0.5 + rel / 600));
      this.puff(c.x, c.y, 5);
      const big = rel > 330;
      if (big) {
        this.shakeIt(10, c.x, c.y);
        this.hype.D = 1;
        sfx.play('boom', { x: c.x / this.W, vol: 0.35 });
        this.calls.add(c === this.qb && !this.carrier ? 'SACK!' : 'BIG HIT!', clamp(c.x, 520, 1400), CY, { px: 50, color: this.tD, glow: this.cD, gap: 260, life: 1.1 });
      } else this.shakeIt(3, c.x, c.y);
      if (Math.random() < (big ? 0.22 : 0.04) && c !== this.qb) this.fumble(c);
    } else {
      // broken tackle
      if (Math.random() < 0.55) knockDown(q, q.vx * 0.6, q.vy * 0.6, 40);
      else q.stumble = 0.6;
      c.stumble = 0.22;
      c.vx *= 0.8; c.vy *= 0.8;
      this.puff(c.x, c.y, 3);
      stadiumSfx.thump(c.x / this.W, 0.35);
      if (Math.random() < 0.5) this.calls.add('BROKE A TACKLE!', clamp(c.x, 520, 1400), CY, { px: 38, color: this.tO, glow: this.cO, gap: 260, life: 1 });
    }
  }

  fumble(c) {
    const b = this.ball;
    const a = Math.random() * TAU;
    b.mode = 'loose';
    b.holder = null;
    b.x = c.x; b.y = c.y; b.z = 40;
    b.vx = c.vx * 0.5 + Math.cos(a) * rand(70, 160);
    b.vy = c.vy * 0.5 + Math.sin(a) * rand(70, 160);
    b.vz = rand(170, 280);
    b.tumbleRate = rand(-16, 16);
    b.tried = new Map();
    this.carrier = null;
    this.tackle = null;
    this.fumbleT = 0;
    this.state = 'live';
    this.calls.add('FUMBLE!', clamp(c.x, 520, 1400), CY, { px: 64, color: '#ffffff', glow: GOLD, gap: 140, life: 1.4 });
    sfx.play('buzz', { x: c.x / this.W, vol: 0.2 });
  }

  // ------------------------------------------------------------------ the ball
  // Throw from the QB to (tx, ty). k: 0 = high lob ... 1 = flat bullet. assist: how much the
  // throw is pulled onto the receiver who'll be nearest the spot when the ball gets there.
  throwBall(tx, ty, k, assist) {
    const b = this.ball, qb = this.qb;
    if (b.mode !== 'held' || b.holder !== qb || this.state !== 'live') return;
    const z0 = 64;
    let T = this.flightT(Math.hypot(tx - qb.x, ty - qb.y), k);
    let best = null;
    if (assist > 0) {
      for (let pass = 0; pass < 2; pass++) {
        let bd = 150;
        best = null;
        for (const w of this.recv) {
          if (!w.route || w.state !== 'up') continue;
          const [px, py] = this.predict(w, T);
          const dd = Math.hypot(px - tx, py - ty);
          if (dd < bd) { bd = dd; best = { w, px, py }; }
        }
        if (!best) break;
        tx += (best.px - tx) * assist;
        ty += (best.py - ty) * assist;
        T = this.flightT(Math.hypot(tx - qb.x, ty - qb.y), k);
      }
    }
    const D = Math.hypot(tx - qb.x, ty - qb.y);
    const err = (this.byHuman ? 6 : 12 + D * 0.025) * (1 + (this.pressure || 0) * 1.5);
    tx += gauss() * err;
    ty += gauss() * err;
    const hx = qb.x + Math.cos(qb.heading + 1.2) * 12, hy = qb.y + Math.sin(qb.heading + 1.2) * 12;
    b.mode = 'air';
    b.holder = null;
    b.pass = true;
    b.x = hx; b.y = hy; b.z = z0;
    b.vx = (tx - hx) / T;
    b.vy = (ty - hy) / T;
    b.vz = (42 - z0) / T + (G * T) / 2;
    b.t = 0;
    b.spin = Math.random() * TAU;
    b.spinRate = TAU * rand(4, 5) * (k > 0.5 ? 1.25 : 1);
    b.wobble = 0.05 + (this.pressure || 0) * 0.3 + rand(0, 0.05);
    b.tumble = 0; b.tumbleRate = 0;
    b.trail = [];
    b.tried = new Map();
    b.tipped = false;
    b.target = best ? best.w.idx : -1;
    b.T = T;
    b.land = landOf(b);
    qb.throwAnim = 0.3;
    for (const p of this.players) p.react = rand(0.1, 0.32) + (p.job && p.job.type === 'man' ? 0.12 : 0);
    this.stats.att++;
    this.eyes = null;
    sfx.play('whoosh', { x: qb.x / this.W, vol: 0.5, pitch: k > 0.5 ? 1.4 : 0.9 });
  }

  updateBall(dt) {
    const b = this.ball;
    if (!b) return;
    if (b.mode === 'held') {
      const p = b.holder;
      const qbAim = p === this.qb && this.state === 'live' && !this.carrier;
      const side = qbAim ? 1.4 : 1.1;
      b.x = p.x + Math.cos(p.heading + side) * 13;
      b.y = p.y + Math.sin(p.heading + side) * 13;
      b.z = p.z + (qbAim && (this.aimRec || p.throwAnim > 0) ? 66 : 34);
      if (this.hike > 0 && p === this.qb && this.ol && this.ol[2]) { // the snap: center to quarterback
        this.hike = Math.max(0, this.hike - dt);
        const k = 1 - this.hike / 0.2, c = this.ol[2];
        b.x = c.x + (b.x - c.x) * k; b.y = c.y + (b.y - c.y) * k;
        b.z = 16 + (b.z - 16) * k + Math.sin(k * Math.PI) * 20;
      }
      b.trail.length = 0;
      return;
    }
    b.t += dt;
    b.vz -= G * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.z += b.vz * dt;
    b.spin += b.spinRate * dt;
    b.tumble += b.tumbleRate * dt;
    if (b.mode === 'air' || b.mode === 'loose') {
      b.trail.push({ x: b.x, y: b.y, z: b.z });
      if (b.trail.length > (b.mode === 'air' ? 20 : 8)) b.trail.shift();
    } else if (b.trail.length) b.trail.shift();
    if (b.mode === 'air') this.ballContacts();
    if (b.mode === 'loose' && this.state === 'live') this.looseContacts(dt);
    if (b.z <= 0 && b.vz < 0) {
      if (b.mode === 'air') {
        b.mode = 'dead';
        if (this.state === 'live') {
          stadiumSfx.whistle(b.x / this.W, 0.4);
          sfx.play('buzz', { x: b.x / this.W, vol: 0.15 });
          this.endPlay('inc', b.x);
        }
      }
      this.bounce(b);
    }
    if (b.z < 0) b.z = 0;
    if (b.z === 0 && b.vz === 0) {
      const f = Math.exp(-3 * dt);
      b.vx *= f; b.vy *= f; b.tumbleRate *= f;
    }
  }

  // A pointed ball: nose-first landings kick off at odd angles and pop up; flat ones skid.
  bounce(b) {
    b.z = 0;
    if (Math.abs(b.vz) < 70) { b.vz = 0; return; }
    const nose = Math.abs(Math.cos(b.tumble));
    const sp = Math.hypot(b.vx, b.vy);
    const a = Math.atan2(b.vy, b.vx) + (nose > 0.6 ? rand(-1.4, 1.4) : rand(-0.35, 0.35));
    const ns = sp * (nose > 0.6 ? rand(0.35, 0.85) : rand(0.6, 0.85));
    b.vx = Math.cos(a) * ns; b.vy = Math.sin(a) * ns;
    b.vz = Math.abs(b.vz) * (nose > 0.6 ? rand(0.45, 0.75) : rand(0.12, 0.3));
    b.tumbleRate = rand(-20, 20);
    b.spinRate *= 0.3;
    if (b.bounces++ < 5) stadiumSfx.thump(b.x / this.W, 0.22);
  }

  ballContacts() {
    const b = this.ball;
    if (b.t < 0.1) return;
    let best = null, bd = 1e9;
    for (const p of this.players) {
      if (p.state !== 'up' && !(p.dive > 0)) continue;
      if (p.role === 'OL' || (p === this.qb && b.t < 0.6)) continue;
      const user = this.h2h && p === this.userD && p.swat > 0;
      const reach = p.dive > 0 ? 58 : user ? 48 : p.role === 'DL' ? 30 : p.team === 'O' ? 34 : 31;
      const top = p.z + (user ? 120 : p.role === 'DL' ? (p.handsUp ? 84 : 56) : p.team === 'O' ? 96 : 88);
      const dh = Math.hypot(p.x - b.x, p.y - b.y);
      if (dh > reach || b.z > top || b.z < 3) continue;
      const tr = b.tried.get(p);
      if (tr !== undefined && this.time < tr) continue;
      if (dh < bd) { bd = dh; best = p; }
    }
    // cups have long arms
    if (b.t > 0.2) {
      for (const c of this.cupDefs()) {
        const key = 'cup' + c.id;
        if (b.tried.has(key) || Math.hypot(c.x - b.x, c.y - b.y) > 95 || b.z > 115) continue;
        b.tried.set(key, Infinity);
        this.cupJump = { id: c.id, t: 0 };
        if (Math.random() < 0.5) {
          this.stats.int++;
          this.cupPick = { x: c.x, y: c.y };
          b.mode = 'dead'; b.vx *= 0.05; b.vy *= 0.05; b.vz = 0; b.z = 0;
          this.hype.D = 1;
          stadiumSfx.thump(c.x / this.W, 0.8);
          stadiumSfx.whistle(c.x / this.W, 0.4);
          this.app.backdrop.splash(c.x / this.W, c.y / this.H, 1.4, 1.6);
          return this.endPlay('cupint', c.x);
        }
        this.tip(b, null);
        return;
      }
    }
    if (best) this.contest(best);
  }

  contest(p) {
    const b = this.ball;
    const opp = (team, r) => this.players.some((q) => q.team !== team && q.state === 'up' && Math.hypot(q.x - p.x, q.y - p.y) < r);
    if (p.team === 'O') {
      const hz = b.z - p.z;
      let q = hz < 14 ? 0.55 : hz < 72 ? 0.96 : 0.72;
      if (Math.hypot(b.vx, b.vy) > 950) q -= 0.12;
      if (b.tumbleRate) q -= 0.15;
      const contested = opp('O', 40);
      if (contested) q *= 0.62;
      if (p.dive > 0) q *= 0.78;
      const r = Math.random();
      if (r < q) return this.catchBall(p, contested);
      if (r < q + (1 - q) * 0.5) return this.bobble(p);
      // off his hands and down
      b.tried.set(p, Infinity);
      b.vx *= 0.25; b.vy *= 0.25; b.vz = -Math.abs(b.vz) * 0.3 - 60;
      b.tumbleRate = rand(10, 18);
      b.land = landOf(b);
      if (Math.random() < 0.6) this.calls.add('DROPPED!', clamp(p.x, 520, 1400), CY, { px: 40, color: '#ffffff', gap: 260, life: 1 });
    } else {
      const user = this.h2h && p === this.userD;
      let pInt = p.role === 'DL' && !user ? 0 : user ? (p.swat > 0 ? 0.24 : 0.12) : p.role === 'LB' ? 0.07 : 0.13;
      if (opp('D', 34)) pInt *= 0.7;
      const r = Math.random();
      if (r < pInt) return this.intercept(p);
      if (user && r < pInt + (p.swat > 0 ? 0.62 : 0.4)) return this.tip(b, p, 'SWATTED!');
      if (r < pInt + 0.38 || p.role === 'DL') return this.tip(b, p);
      b.tried.set(p, Infinity);
    }
  }

  tip(b, p, label = null) {
    b.vx = b.vx * 0.35 + rand(-90, 90);
    b.vy = b.vy * 0.35 + rand(-90, 90);
    b.vz = rand(140, 300);
    b.tumbleRate = rand(12, 20) * (Math.random() < 0.5 ? -1 : 1);
    b.spinRate *= 0.4;
    b.tipped = true;
    if (p) b.tried.set(p, this.time + 0.5);
    b.land = landOf(b);
    b.target = -1;
    stadiumSfx.thump(b.x / this.W, 0.4);
    this.calls.add(label || (p && p.role === 'DL' ? 'BATTED AT THE LINE!' : 'TIPPED!'), clamp(b.x, 520, 1400), CY, { px: 40, color: this.tD, glow: this.cD, gap: 260, life: 1 });
  }

  bobble(p) {
    const b = this.ball;
    b.vz = rand(150, 240);
    b.vx = b.vx * 0.12 + rand(-50, 50);
    b.vy = b.vy * 0.12 + rand(-50, 50);
    b.tumbleRate = rand(10, 18) * (Math.random() < 0.5 ? -1 : 1);
    b.tried.set(p, this.time + 0.28);
    b.land = landOf(b);
    b.target = p.idx ?? -1;
    stadiumSfx.thump(p.x / this.W, 0.3);
    this.calls.add('BOBBLED…', clamp(p.x, 520, 1400), CY, { px: 40, color: '#ffffff', gap: 260, life: 0.9 });
  }

  catchBall(p, contested) {
    const b = this.ball;
    this.stats.comp++;
    b.mode = 'held';
    b.holder = p;
    this.carrier = p;
    p.runA = this.dir > 0 ? 0 : Math.PI;
    p.jukeCd = 0.3;
    stadiumSfx.thump(p.x / this.W, 0.7);
    sfx.play('cheer', { x: p.x / this.W, vol: 0.45 });
    this.hype.O = Math.max(this.hype.O, 0.6);
    const inEZ = this.dir > 0 ? p.x > GOAL[1] : p.x < GOAL[0];
    if (inEZ) return this.touchdown(p);
    this.calls.add(b.tipped ? 'TIPPED… CAUGHT!' : contested ? 'CONTESTED CATCH!' : 'CAUGHT!', clamp(p.x, 520, 1400), CY, { px: 48, color: this.tO, glow: this.cO, gap: 260, life: 1.1 });
  }

  intercept(p) {
    const b = this.ball;
    this.stats.int++;
    b.mode = 'held';
    b.holder = p;
    this.carrier = p;
    p.runA = this.dir > 0 ? Math.PI : 0;
    p.jukeCd = 0.4;
    this.hype.D = 1;
    stadiumSfx.thump(p.x / this.W, 0.8);
    sfx.play('buzz', { x: p.x / this.W, vol: 0.25 });
    this.app.backdrop.splash(p.x / this.W, p.y / this.H, 1.4, 1.6);
    this.shakeIt(5, p.x, p.y);
    this.calls.add('INTERCEPTED!', clamp(p.x, 520, 1400), CY, { px: 64, color: this.tD, glow: this.cD, gap: 150, life: 1.6 });
  }

  looseContacts(dt) {
    const b = this.ball;
    this.fumbleT += dt;
    if (b.z > 22) return;
    let best = null, bd = 1e9;
    for (const p of this.players) {
      if (p.state !== 'up') continue;
      const dd = Math.hypot(p.x - b.x, p.y - b.y);
      const tr = b.tried.get(p);
      if (dd > (this.fumbleT > 3 ? 60 : 24) || (tr !== undefined && this.time < tr)) continue;
      if (dd < bd) { bd = dd; best = p; }
    }
    if (!best) return;
    b.tried.set(best, this.time + 0.25);
    if (Math.random() > (this.fumbleT > 3 ? 1 : 0.45)) { // squirts away
      b.vx += rand(-120, 120); b.vy += rand(-120, 120); b.vz = rand(40, 120);
      return;
    }
    b.mode = 'held';
    b.holder = best;
    this.carrier = best;
    best.runA = (best.team === 'O' ? this.dir : -this.dir) > 0 ? 0 : Math.PI;
    if (best.team === 'D') this.hype.D = 1;
    this.calls.add(best.team === 'O' ? 'RECOVERED!' : 'DEFENSE BALL!', clamp(best.x, 520, 1400), CY, { px: 50, color: best.team === 'O' ? this.tO : this.tD, glow: best.team === 'O' ? this.cO : this.cD, gap: 260, life: 1.2 });
    stadiumSfx.thump(best.x / this.W, 0.6);
    if (Math.random() < 0.5) { // falls on it
      knockDown(best, best.vx * 0.4, best.vy * 0.4, 40);
      this.tackle = { t: 0, c: best };
    }
  }

  // ------------------------------------------------------------------ results
  touchdown(p) {
    const d = this.dir;
    const team = p.team;
    this.slow = 0.65;
    this.shakeIt(6, p.x, p.y);
    const ezRight = team === 'O' ? d > 0 : d < 0;
    const ex = ezRight ? (GOAL[1] + END[1]) / 2 : (END[0] + GOAL[0]) / 2;
    this.flameBurst(ezRight ? 1 : 0, 2);
    const col = team === 'O' ? this.cO : this.cD;
    for (let i = 0; i < 5; i++) this.fw.launch(ex + rand(-60, 60), rand(200, 780), ex - (ezRight ? 1 : -1) * rand(100, 400), rand(220, 760), rand(380, 560), i % 2 ? col : isNye(this.app.config || {}) ? GOLD : '255,255,255', 0.3 + i * 0.25);
    this.horseGlow = 1;
    this.hype[team] = 1;
    this.stompWave(0, ex);
    this.stompWave(1, ex);
    sfx.play('horn', { x: ex / this.W, vol: 0.7 });
    sfx.play('cheer', { x: ex / this.W, vol: 0.9 });
    setTimeout(() => sfx.play('win', { vol: 0.5 }), 600);
    this.app.backdrop.splash(ex / this.W, 0.5, 2.5, 3);
    const tm = this.team[this.teamOf(team)];
    this.celebrate = { p, t: 0, spiked: false, team, style: !tm || tm.id === 'nfl-den' ? 0 : hashStr(tm.id) % 4 };
    // gold confetti
    for (let i = 0; i < 90; i++) {
      const a = Math.random() * TAU, s = rand(60, 260);
      this.confetti.push({ x: p.x, y: p.y, z: rand(220, 380), vx: Math.cos(a) * s, vy: Math.sin(a) * s, vz: rand(-20, 140), t: rand(-0.3, 0), ph: Math.random() * TAU, spin: rand(6, 14), c: i % 3 === 0 ? '255,255,255' : i % 3 === 1 ? GOLD : team === 'O' ? this.cO : '150,190,255' });
    }
    this.endPlay(team === 'O' ? 'td' : 'pick6', p.x);
  }

  // Close the play: downs, distance, possession, the referee's signal, the verdict text.
  endPlay(kind, x) {
    if (this.state !== 'live') return;
    const d = this.dir;
    this.state = 'dead';
    this.t = 0;
    this.result = kind;
    this.calls.list = this.calls.list.filter((c) => c.t < 0.4);
    this.spot = x;
    const spotYd = clamp(ydOfX(x, d), 0, 100);
    const b = this.ball;
    const holder = b.mode === 'held' ? b.holder : null;
    let text, sub = null, sig = 'dead', glow = this.cO, big = false;
    const next = { flip: false, losYd: this.losYd, down: this.down + 1, fdYd: this.fdYd };
    if (kind === 'td') {
      this.stats.td++;
      const ti = this.teamOf('O'), word = this.teamWord(ti);
      this.score[ti] += 7;
      text = word.length <= 10 ? `${word} TOUCHDOWN!` : 'TOUCHDOWN!';
      sub = (word.length <= 10 ? '' : word + ' · ') + this.scoreLine();
      sig = 'td'; big = true;
      Object.assign(next, { flip: true, losYd: START_YD, down: 1, fdYd: START_YD + 10 });
    } else if (kind === 'pick6') {
      const ti = this.teamOf('D');
      this.score[ti] += 7;
      text = 'PICK SIX!'; sub = `${this.teamWord(ti)} DEFENSE SCORES · ${this.scoreLine()}`; sig = 'td'; glow = this.cD; big = true;
      Object.assign(next, { losYd: START_YD, down: 1, fdYd: START_YD + 10 });
    } else if (kind === 'inc') {
      text = 'INCOMPLETE'; sig = 'inc';
    } else if (kind === 'cupint' || (holder && holder.team === 'D')) {
      text = kind === 'cupint' ? 'INTERCEPTED!' : 'TURNOVER!';
      sub = kind === 'cupint' ? 'THE CUP READ IT' : 'BALL ON THE ' + Math.round(Math.min(spotYd, 100 - spotYd));
      sig = 'turn'; glow = this.cD;
      Object.assign(next, { flip: true, losYd: clamp(100 - spotYd, 10, 80), down: 1 });
      next.fdYd = next.losYd + 10;
    } else {
      const gain = Math.round(spotYd - this.losYd);
      next.losYd = clamp(this.losYd + gain, 1, 99);
      sub = gain >= 0 ? `GAIN OF ${gain}` : `LOSS OF ${-gain}`;
      text = kind === 'sack' ? 'SACKED!' : kind === 'oob' ? 'OUT OF BOUNDS' : 'TACKLED';
      if (kind === 'sack') glow = this.cD;
      if (next.losYd >= this.fdYd) {
        Object.assign(next, { down: 1, fdYd: next.losYd + 10 });
        text = 'FIRST DOWN!'; sig = 'first';
        sfx.play('cheer', { x: x / this.W, vol: 0.4 });
        this.hype.O = Math.max(this.hype.O, 0.7);
      }
    }
    if (next.down > 4 && !next.flip) {
      text = 'TURNOVER ON DOWNS'; sig = 'turn'; glow = this.cD;
      Object.assign(next, { flip: true, losYd: clamp(100 - next.losYd, 10, 80), down: 1 });
      next.fdYd = next.losYd + 10;
    } else if (!next.flip && next.down > 1 && kind !== 'td' && kind !== 'pick6') sub = (sub ? sub + ' · ' : '') + downText(next.down, next.fdYd - next.losYd);
    this.next = next;
    for (const r of this.refs) { r.sig = sig; r.st = 0; }
    this.calls.add(text, big ? 960 : clamp(x, 640, 1280), CY, { px: big ? 104 : 70, color: glow === this.cD ? this.tD : '#ffffff', glow, gap: big ? 150 : 95, life: big ? 3.8 : 2.4, sub });
  }

  updateDead(dt) {
    const c = this.celebrate, b = this.ball;
    if (c) {
      c.t += dt;
      const p = c.p;
      if (p.state === 'up') {
        steer(p, p.x + p.vx * 0.2, p.y + p.vy * 0.2, 0.15, 0);
        if (!c.spiked && c.t > 0.45 && b.mode === 'held' && b.holder === p) {
          c.spiked = true;
          b.mode = 'dead'; b.holder = null;
          b.x = p.x; b.y = p.y; b.z = 70;
          b.vx = p.vx * 0.3 + rand(-60, 60); b.vy = p.vy * 0.3 + rand(-60, 60); b.vz = -620;
          b.tumble = 0; b.tumbleRate = rand(-6, 6);
          stadiumSfx.thump(p.x / this.W, 0.9);
          this.puff(p.x, p.y, 4);
        }
        if (c.t > 0.8) this.dance(p, c); // the team's touchdown dance
      }
      let i = 0;
      for (const q of this.players) {
        if (q === p || q.state !== 'up') continue;
        if (q.team === c.team) {
          const a = (i++ / 5) * TAU + c.t * 0.6;
          const tx = p.x + Math.cos(a) * 52, ty = p.y + Math.sin(a) * 52;
          const dd = Math.hypot(tx - q.x, ty - q.y);
          if (dd < 900 || c.t > 1) steer(q, tx, ty, 0.95, 30);
          if (dd < 40 && q.z === 0 && Math.sin(c.t * 9 + q.seed) > 0.85) q.vz = 230;
          if (dd < 60) q.look = Math.atan2(p.y - q.y, p.x - q.x);
        } else steer(q, q.x - Math.sign(q.vx || 1) * 30, q.y, 0.2, 0); // heads down, walking off
      }
    } else {
      // the pile: tacklers nearby jump on
      const sx = this.spot ?? 960, sy = this.tackle ? this.tackle.c.y : CY;
      for (const q of this.players) {
        if (q.state !== 'up') continue;
        const dd = Math.hypot(q.x - sx, q.y - sy);
        if (this.t < 0.6 && this.tackle && q.team === 'D' && dd < 170) {
          steer(q, sx, sy, 1, 0);
          if (dd < 34 && Math.random() < 0.08) knockDown(q, q.vx * 0.5, q.vy * 0.5, 70);
        } else steer(q, q.x + (sx - q.x) * 0.2, q.y + (sy - q.y) * 0.2, 0.25, 80);
      }
    }
    // head to head: a slow-motion replay of the touchdown
    if (c && this.h2h && !c.replayed && c.t > 1.3) { c.replayed = true; this.startReplay(); }
    if (!this.replay && this.t > (c ? 4.3 : 2.5)) this.nextPlay();
  }

  nextPlay() {
    if (this.h2h && this.checkGameOver()) return;
    const n = this.next;
    if (n) {
      if (n.flip) {
        this.dir = -this.dir;
        if (this.h2h) { // change of possession: the other player has the ball, going the other way
          this.poss = 1 - this.poss;
          this.possFlipped = true;
          this.custom = [null, null, null, null];
          this.roleColours();
        }
        this.custom = this.custom.map((r) => r); // drawn plays carry over (mirrored by dir)
      }
      this.losYd = n.losYd;
      this.down = n.down;
      this.fdYd = Math.min(100, n.fdYd);
      if (n.down === 1 && !n.flip) sfx.play('chime', { vol: 0.25, pitch: 1.5 });
    }
    this.next = null;
    this.setupPlay(false);
  }

  // Flame cannons along an end zone (0 = left/orange, 1 = right/navy).
  flameBurst(side, rounds = 1) {
    const gx = side ? GOAL[1] + 14 : GOAL[0] - 14, bx = side ? END[1] - 60 : END[0] + 60;
    for (let r = 0; r < rounds; r++) {
      const t0 = r * 0.9;
      [180, 335, 491, 647, 802].forEach((y, i) => this.flames.fire(gx, y, { dur: 0.7, height: 360, delay: t0 + Math.abs(i - 2) * 0.07 }));
      for (const y of [300, 682]) this.flames.fire(bx, y, { dur: 0.5, height: 200, delay: t0 + 0.25 });
      setTimeout(() => sfx.play('fire', { x: gx / this.W, vol: 0.7 }), t0 * 1000);
    }
  }

  // Bodies bump: overlapping players are pushed apart and trade some momentum.
  collide(dt) {
    const ps = this.players;
    for (let i = 0; i < ps.length; i++) {
      const a = ps[i];
      if (a.state !== 'up') continue;
      for (let j = i + 1; j < ps.length; j++) {
        const b = ps[j];
        if (b.state !== 'up' || a.engaged === b) continue;
        const dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy;
        if (d2 > 24 * 24 || d2 < 0.01) continue;
        const dd = Math.sqrt(d2), nx = dx / dd, ny = dy / dd, ov = 24 - dd;
        const wa = b.m / (a.m + b.m), wb = a.m / (a.m + b.m);
        a.x -= nx * ov * wa; a.y -= ny * ov * wa;
        b.x += nx * ov * wb; b.y += ny * ov * wb;
        const rv = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (rv < 0) {
          const j2 = -rv * 0.6;
          a.vx -= nx * j2 * wa; a.vy -= ny * j2 * wa;
          b.vx += nx * j2 * wb; b.vy += ny * j2 * wb;
        }
      }
    }
  }

  updateRefs(dt) {
    const b = this.ball;
    const tx = this.state === 'dead' ? (this.spot ?? this.los) - this.dir * 60 : this.state === 'live' ? b.x - this.dir * 90 : this.los - this.dir * 90;
    for (const r of this.refs) {
      r.st += dt;
      const dx = clamp(tx, GOAL[0] - 20, GOAL[1] + 20) - r.x;
      const v = clamp(dx * 3, -230, 230);
      r.x += v * dt;
      r.ph += Math.abs(v) * dt / 14;
      r.run = Math.abs(v) > 30;
    }
  }

  updateChains(dt) {
    const want = { a: xOfYd(Math.max(0, this.fdYd - 10), this.dir), b: this.fdX, los: this.los };
    if (!this.chain) this.chain = { ...want };
    const k = Math.min(1, dt * 2.5);
    if (this.state !== 'dead') for (const key of ['a', 'b', 'los']) this.chain[key] += (want[key] - this.chain[key]) * k;
  }

  onEvent(name, e) {
    const p = this.view.toPhoto((e.x ?? 0.5) * this.W, (e.y ?? 0.5) * this.H);
    if (name === 'cupAdded') {
      sfx.play('clink', { x: e.x, vol: 0.4 });
      stadiumSfx.thump(e.x, 0.4);
      this.pings.push({ x: p.x, y: p.y, t: 0 });
    } else if (name === 'bounce') {
      this.flameBurst(Math.random() < 0.5 ? 0 : 1, 1);
    }
  }

  // ------------------------------------------------------------------ team plates (pick teams on the table)
  // Between plays a hand over an end zone opens that team's plate, facing whoever reached in:
  // the logo with arrows to cycle, NFL / COLLEGE, SEARCH (on-table keyboard) and the game mode.
  plateCenter(i) { return { x: i ? 1670 : 250, y: CY }; }

  plateButtons(i) {
    const pl = this.plates[i], c = this.plateCenter(i), rot = pl.rot, cs = Math.cos(rot), sn = Math.sin(rot);
    const nfl = isNfl(this.team[i]);
    const B = [
      { key: 'prev', u: -132, v: -95, w: 92, h: 92, round: true, press: () => this.cycle(i, -1) },
      { key: 'next', u: 132, v: -95, w: 92, h: 92, round: true, press: () => this.cycle(i, 1) },
      { key: 'nfl', u: -82, v: 92, w: 150, h: 58, label: 'NFL', on: nfl, press: () => this.setLeague(i, true) },
      { key: 'ncaa', u: 82, v: 92, w: 150, h: 58, label: 'COLLEGE', on: !nfl, press: () => this.setLeague(i, false) },
      { key: 'find', u: -82, v: 162, w: 150, h: 58, label: 'SEARCH', icon: '⌕', press: (h) => this.openSearch(i, h) },
      { key: 'mode', u: 82, v: 162, w: 150, h: 58, label: this.h2h ? '2 PLAYERS' : 'vs CPU', on: this.h2h, press: () => this.setMode(!this.h2h) },
    ];
    for (const b of B) { b.key = i + b.key; b.x = c.x + b.u * cs - b.v * sn; b.y = c.y + b.u * sn + b.v * cs; }
    return B;
  }

  // a point (photo px) in a plate's / card's own frame
  local(x, y, cx, cy, rot) { const dx = x - cx, dy = y - cy, cs = Math.cos(rot), sn = Math.sin(rot); return { u: dx * cs + dy * sn, v: -dx * sn + dy * cs }; }

  updatePlates(dt) {
    const ui = this.app.tableui;
    const open = this.state !== 'live' && !(ui && ui.open) && !!this.kits;
    for (const i of [0, 1]) {
      const pl = this.plates[i], c = this.plateCenter(i);
      let who = null;
      for (const h of this.hands.list) {
        const inEZ = (i ? h.px > GOAL[1] - 25 && h.px < END[1] + 60 : h.px < GOAL[0] + 25 && h.px > END[0] - 60) && Math.abs(h.py - CY) < 380;
        const q = this.local(h.px, h.py, c.x, c.y, pl.rot);
        const inPlate = pl.open > 0.4 && Math.abs(q.u) < 195 && Math.abs(q.v + 5) < 255;
        if (open && (inEZ || inPlate)) { who = who || h; h.plate = i; }
      }
      if (who) { if (pl.open < 0.05) pl.rot = who.rot; pl.hold = 1.4; } else pl.hold -= dt;
      pl.open += ((open && pl.hold > 0 ? 1 : 0) - pl.open) * Math.min(1, dt * 9);
      if (pl.open < 0.5) continue;
      for (const b of this.plateButtons(i)) {
        const st = this.btnState[b.key] ||= { hov: 0, cool: 0, press: -9 };
        st.cool -= dt;
        let hov = false, tap = null;
        for (const h of this.hands.list) {
          if (h.plate !== i) continue;
          const q = this.local(h.px, h.py, b.x, b.y, pl.rot);
          if (Math.abs(q.u) < b.w / 2 + 12 && Math.abs(q.v) < b.h / 2 + 12) { if (h.state === 'hover') hov = true; if (h.tapped) tap = h; }
        }
        st.hov += ((hov ? 1 : 0) - st.hov) * Math.min(1, dt * 10);
        if (tap && st.cool <= 0) {
          st.cool = 0.35; st.press = this.time;
          sfx.play('click', { x: b.x / this.W });
          b.press(tap);
        }
      }
    }
  }

  cycle(i, dir) {
    const cur = this.team[i];
    const list = isNfl(cur) ? nflTeams() : popularTeams();
    if (!list.length) return;
    const k = list.indexOf(cur);
    this.setTeam(i, list[k < 0 ? (dir > 0 ? 0 : list.length - 1) : (k + dir + list.length) % list.length]);
  }

  setLeague(i, nfl) {
    const cur = this.team[i];
    if (isNfl(cur) === nfl) return;
    this.lastPick ||= [{}, {}];
    if (cur) this.lastPick[i][isNfl(cur) ? 'nfl' : 'ncaa'] = cur;
    this.setTeam(i, this.lastPick[i][nfl ? 'nfl' : 'ncaa'] || anyTeamById(nfl ? DEFAULT_TEAMS[i] : DEFAULT_COLLEGE[i]) || (nfl ? nflTeams() : popularTeams())[0]);
  }

  openSearch(i, h) {
    const ui = this.app.tableui;
    if (!ui) return;
    const facing = h && h.side === 'top' ? 'top' : 'bottom';
    const nflPicks = ['nfl-den', 'nfl-kc', 'nfl-lv', 'nfl-lac', 'nfl-dal', 'nfl-phi'].map(anyTeamById).filter(Boolean);
    ui.openTeamSearch(facing, `Pick a team · ${i ? 'away' : 'home'}`, (t) => this.setTeam(i, t), {
      pool: () => [...nflTeams(), ...collegeTeams()],
      suggest: () => (isNfl(this.team[i]) ? nflPicks : popularTeams().filter((t) => /Colorado|Air Force|Wyoming|Nebraska|Utah|Alabama/.test(t.name))),
      hint: 'Type a team · all 32 NFL teams + 1,200 colleges',
    });
  }

  // vs CPU (the default: you run the offense, the computer defends) or 2 PLAYERS head to head.
  setMode(h2h) {
    if (this.h2h === h2h) return;
    this.h2h = h2h;
    this.app.config.mhMode = h2h ? '2p' : 'cpu';
    if (this.app.saveConfig) this.app.saveConfig();
    this.reset();
    this.calls.add(h2h ? 'HEAD TO HEAD' : 'vs CPU', 960, CY, { px: 80, color: '#ffffff', glow: this.cO, gap: 150, life: 2.2, sub: h2h ? `${this.teamWord(0)} (THIS SIDE) vs ${this.teamWord(1)}` : 'YOU RUN THE OFFENSE' });
    sfx.play('horn', { vol: 0.4 });
    this.refreshDom();
  }

  // ------------------------------------------------------------------ head to head: play calling
  sideOf(ti) { return ti === 0 ? 'bottom' : 'top'; }
  roleOfHand(h) { return !this.h2h ? 'O' : h.side === this.sideOf(this.poss) ? 'O' : 'D'; }

  // Four cards in a row along a player's own edge of the field, facing him.
  cardPos(role, k) {
    const ti = this.teamOf(role), rot = ti === 0 ? 0 : Math.PI, s = ti === 0 ? 1 : -1;
    return { x: 960 + s * (k - 1.5) * 218, y: CY + s * 252, rot };
  }

  updateCall(dt) {
    for (const p of this.players) { p.look = p.face; steer(p, p.hx, p.hy, 0.3, 30); }
    // pre-snap motion: the slot receiver jogs across and back; the QB walks the line calling the audible
    const m = this.wr[2];
    if (m) { steer(m, m.hx - this.dir * 10, m.hy - this.slotSide * (60 + 60 * Math.sin(this.time * 1.4)), 0.4, 20); m.look = Math.atan2(-this.slotSide, 0); }
    this.qb.look = this.qb.face + Math.sin(this.time * 2.4) * 0.8;
    this.qb.shimmy = 1;
    const P = this.pick;
    P.t += dt;
    for (const role of ['O', 'D']) {
      const cards = role === 'O' ? OFF_CARDS : DEF_CARDS, side = this.sideOf(this.teamOf(role));
      for (let k = 0; k <= cards.length; k++) {
        const key = role + k, st = this.btnState[key] ||= { hov: 0, cool: 0, press: -9 };
        st.cool -= dt;
        // k === cards.length: the READY plate (tap to change your mind)
        if ((k === cards.length) !== (P[role] >= 0)) { st.hov *= 0.8; continue; }
        const c = k < cards.length ? this.cardPos(role, k) : this.cardPos(role, 1.5);
        let hov = false, tap = false;
        for (const h of this.hands.list) {
          if (h.side !== side || h.plate != null) continue;
          const q = this.local(h.px, h.py, c.x, c.y, c.rot);
          if (Math.abs(q.u) < CARD_W / 2 + 8 && Math.abs(q.v) < CARD_H / 2 + 8) { if (h.state === 'hover') hov = true; if (h.tapped) tap = true; }
        }
        st.hov += ((hov ? 1 : 0) - st.hov) * Math.min(1, dt * 10);
        if (tap && st.cool <= 0 && P.ready === 0) {
          st.cool = 0.4; st.press = this.time;
          if (k < cards.length) { P[role] = k; P.flash[role] = this.time; sfx.play('chime', { x: c.x / this.W, vol: 0.4, pitch: 1.3 }); }
          else { P[role] = -1; sfx.play('tick', { x: c.x / this.W, vol: 0.4 }); }
        }
      }
    }
    // nobody picking (or the clock ran out): the coordinators pick
    const away = this.sideSeen.bottom > 6 && this.sideSeen.top > 6;
    if (P.t > (away ? 2.5 : CALL_TIME)) {
      if (P.O < 0) P.O = (Math.random() * OFF_CARDS.length) | 0;
      if (P.D < 0) P.D = (Math.random() * DEF_CARDS.length) | 0;
    } else {
      // one side not there: pick for it quickly
      for (const role of ['O', 'D']) if (P[role] < 0 && this.sideSeen[this.sideOf(this.teamOf(role))] > 6 && P.t > 2.5) P[role] = (Math.random() * (role === 'O' ? OFF_CARDS : DEF_CARDS).length) | 0;
    }
    if (P.O >= 0 && P.D >= 0) {
      if (P.ready === 0) sfx.play('whoosh', { vol: 0.35, pitch: 0.8 });
      P.ready += dt;
      if (P.ready > 0.9) this.applyCalls();
    }
  }

  applyCalls() {
    const P = this.pick, oc = OFF_CARDS[P.O], dc = DEF_CARDS[P.D];
    this.forceRun = !!oc.run;
    if (!oc.run) this.concept = CONCEPTS[oc.concept];
    this.recv.forEach((w, i) => this.assignRoute(i));
    this.call = dc.call;
    this.forceBlitz = dc.blitz;
    this.alignDefense();
    this.qb.shimmy = 0;
    this.state = 'presnap';
    this.t = 0;
    this.playClock = PLAY_CLOCK;
    stadiumSfx.clap(0.5, 0.4);
    this.calls.add('SET…', clamp(this.los, 640, 1280), CY, { px: 56, color: '#ffffff', glow: this.cO, gap: 240, life: 1.1 });
  }

  // Re-spot the back seven for the defense's call (they shift before the snap, so a sharp
  // quarterback can read it).
  alignDefense() {
    const d = this.dir, L = this.los, ss = this.slotSide, blitz = !!this.forceBlitz;
    const set = (p, f, y) => { p.hx = clamp(L + f * d, END[0] + 30, END[1] - 30); p.hy = y; };
    const press = this.call === 'COVER 2' || (this.call === 'COVER 1' && blitz);
    set(this.cb[0], press ? 40 : 110, CY - 282);
    set(this.cb[1], press ? 40 : 110, CY + 282);
    set(this.nb, blitz ? 60 : 95, CY + ss * 168);
    const oneHigh = this.call !== 'COVER 2';
    set(this.sf[0], oneHigh ? 400 : 360, oneHigh ? CY : CY - 190);
    set(this.sf[1], oneHigh ? 200 : 360, oneHigh ? CY - ss * 120 : CY + 190);
    set(this.lb[0], blitz ? 62 : 120, CY - (blitz ? 52 : 72));
    set(this.lb[1], blitz ? 62 : 120, CY + (blitz ? 52 : 72));
  }

  // ------------------------------------------------------------------ head to head: the defense's player
  setUserD(p) {
    if (!p || p === this.userD) return;
    this.userD = p;
    this.userIdx = this.dList.indexOf(p);
    this.userFlash = this.time;
    sfx.play('tick', { x: p.x / this.W, vol: 0.5, pitch: 1.4 });
  }

  defHover(h, P) {
    if (this.state !== 'presnap' && this.state !== 'live') return;
    let best = null, bd = 60;
    for (const p of this.dList) { if (p === this.userD || p.state !== 'up') continue; const dd = Math.hypot(p.x - P.x, p.y - P.y); if (dd < bd) { bd = dd; best = p; } }
    if (best && (!this.hoverDef || h.hover > this.hoverDef.a)) this.hoverDef = { p: best, a: h.hover, h };
  }

  defTouchStart(rec) {
    rec.mode = 'drive';
    if (this.state !== 'presnap' && this.state !== 'live') return;
    const b = this.ball, c = this.carrier;
    // the nearest defender on his feet to a spot (the user's man first if he's close enough)
    const near = (x, y, r) => {
      const u = this.userD;
      if (u && u.state === 'up' && Math.hypot(u.x - x, u.y - y) < r) return u;
      let best = null, bd = r;
      for (const p of this.dList) { if (p.state !== 'up') continue; const dd = Math.hypot(p.x - x, p.y - y); if (dd < bd) { bd = dd; best = p; } }
      return best;
    };
    if (this.state === 'live' && b.mode === 'air') {
      // tap at the ball (or where it comes down): your closest man goes up for it
      const tapAt = Math.hypot(rec.x - b.x, rec.y - b.y) < 140 ? { x: b.x, y: b.y } : Math.hypot(rec.x - b.land.x, rec.y - b.land.y) < 140 ? b.land : null;
      const p = tapAt && (near(b.land.x, b.land.y, 120) || near(b.x, b.y, 120));
      if (p) { this.setUserD(p); this.swat(p); this.driveRec = rec; return; }
    } else if (this.state === 'live' && c && c.team === 'O' && c.state === 'up' && Math.hypot(rec.x - c.x, rec.y - c.y) < 95) {
      // tap the ball carrier: your closest man dives at him
      const p = near(c.x, c.y, 150);
      if (p) { this.setUserD(p); this.diveTackle(p, c); return; }
    }
    // tap a defender: take control of him
    let best = null, bd = 58;
    for (const p of this.dList) { if (p.state !== 'up') continue; const dd = Math.hypot(p.x - rec.x, p.y - rec.y); if (dd < bd) { bd = dd; best = p; } }
    if (best) this.setUserD(best);
    this.driveRec = rec;
  }

  swat(u) {
    if (u.z > 0) return;
    u.vz = 340;
    u.swat = 0.6;
    u.handsUp = true;
    this.puff(u.x, u.y, 2);
    sfx.play('whoosh', { x: u.x / this.W, vol: 0.35, pitch: 1.5 });
  }

  diveTackle(u, c) {
    const T = Math.hypot(c.x - u.x, c.y - u.y) / 430;
    const a = Math.atan2(c.y + c.vy * T - u.y, c.x + c.vx * T - u.x);
    knockDown(u, Math.cos(a) * 440, Math.sin(a) * 440, 110, true);
    u.dive = 0.5;
    u.diveAt = c;
    sfx.play('whoosh', { x: u.x / this.W, vol: 0.4, pitch: 0.9 });
  }

  // ------------------------------------------------------------------ head to head: the ball carrier's player
  // Drag to run; a quick sideways flick = juke, a circle = spin, a tap on a closing defender = stiff arm.
  userCarrier(c, dt) {
    const r = this.steerRec, h = r.h;
    const dx = r.x - c.x, dy = r.y - c.y, dd = Math.hypot(dx, dy);
    if (dd > 26) c.runA = Math.atan2(dy, dx);
    steer(c, c.x + Math.cos(c.runA ?? 0) * 200, c.y + Math.sin(c.runA ?? 0) * 200, dd > 26 ? 1 : 0.55, 0);
    c.jukeCd = (c.jukeCd || 0) - dt;
    const hv = Math.hypot(h.vx, h.vy), ha = Math.atan2(h.vy, h.vx);
    if (hv > 240) { if (r.lastA != null) r.turn = (r.turn || 0) + angDiff(ha, r.lastA); r.lastA = ha; } else r.lastA = null;
    r.turn = (r.turn || 0) * Math.exp(-dt * 1.2);
    if (c.jukeCd > 0) return;
    if (Math.abs(r.turn) > 4.8) { r.turn = 0; this.spinMove(c); return; }
    const sp = Math.hypot(c.vx, c.vy);
    if (sp < 60) return;
    const px = -c.vy / sp, py = c.vx / sp, lat = h.vx * px + h.vy * py;
    if (Math.abs(lat) > 1000) this.juke(c, Math.sign(lat), null);
  }

  juke(c, s, np) {
    const sp = Math.hypot(c.vx, c.vy) || 1;
    const px = -c.vy / sp, py = c.vx / sp;
    c.vx = c.vx * 0.55 + px * s * 250; c.vy = c.vy * 0.55 + py * s * 250;
    c.juke = 0.35;
    c.jukeCd = 0.9;
    c.runA = Math.atan2(c.vy, c.vx);
    this.puff(c.x, c.y, 3);
    if (!np) {
      let nd = 110;
      for (const q of this.players) { if (q.team === c.team || q.state !== 'up') continue; const dd = Math.hypot(q.x - c.x, q.y - c.y); if (dd < nd) { nd = dd; np = q; } }
    }
    if (np && Math.random() < 0.45) { np.stumble = 0.6; if (Math.random() < 0.4) { knockDown(np, np.vx, np.vy, 30); this.calls.add('ANKLES!', clamp(c.x, 520, 1400), CY, { px: 40, color: this.tO, glow: this.cO, gap: 250, life: 1 }); } }
    sfx.play('whoosh', { x: c.x / this.W, vol: 0.25, pitch: 1.6 });
  }

  spinMove(c) {
    c.spinT = 0.42;
    c.juke = 0.3;
    c.jukeCd = 1;
    sfx.play('whoosh', { x: c.x / this.W, vol: 0.3, pitch: 1.2 });
    this.calls.add('SPIN!', clamp(c.x, 520, 1400), CY, { px: 36, color: this.tO, glow: this.cO, gap: 250, life: 0.8 });
  }

  stiffArm(c, q) {
    c.stiff = 0.45;
    c.stiffAt = q;
    const a = Math.atan2(q.y - c.y, q.x - c.x);
    if (Math.random() < 0.6) knockDown(q, Math.cos(a) * 160 + c.vx * 0.3, Math.sin(a) * 160 + c.vy * 0.3, 40);
    else { q.stumble = 0.8; q.vx += Math.cos(a) * 120; q.vy += Math.sin(a) * 120; }
    q.tackleCd = 0.7;
    stadiumSfx.thump(c.x / this.W, 0.5);
    this.puff(q.x, q.y, 3);
    this.calls.add('STIFF ARM!', clamp(c.x, 520, 1400), CY, { px: 44, color: this.tO, glow: this.cO, gap: 250, life: 1 });
  }

  // ------------------------------------------------------------------ head to head: game, clock, replay
  updateGame(dt) {
    for (const s of ['bottom', 'top']) this.sideSeen[s] += dt;
    if (this.state !== 'final' && !this.replay) this.clock = Math.max(0, this.clock - dt);
    if (this.replay && (this.replay.t += dt) > this.replay.dur) this.replay = null;
  }

  recordFrame(sdt) {
    if (this.state !== 'live' && !(this.state === 'dead' && this.t < 0.7)) return;
    this.recT += sdt;
    const ps = this.players, b = this.ball;
    this.recBuf.push({
      t: this.recT,
      p: ps.map((p) => [p.x, p.y, p.z, p.heading, p.lean, p.phase, p.speed, STATES.indexOf(p.state), p.fallDir, p.roll, p.st, p.spinT, p.spinA, p.throwAnim]),
      b: { mode: b.mode, x: b.x, y: b.y, z: b.z, vx: b.vx, vy: b.vy, vz: b.vz, spin: b.spin, tumble: b.tumble, tumbleRate: b.tumbleRate, wobble: b.wobble, t: b.t, tipped: b.tipped, h: b.holder ? ps.indexOf(b.holder) : -1 },
    });
    while (this.recBuf.length && this.recBuf[0].t < this.recT - 4) this.recBuf.shift();
  }

  startReplay() {
    const buf = this.recBuf, end = buf.length ? buf[buf.length - 1].t : 0;
    const frames = buf.filter((f) => f.t >= end - 2.2);
    if (frames.length < 20) return;
    const span = end - frames[0].t, speed = 0.55;
    this.replay = { frames, t: 0, t0: frames[0].t, speed, dur: span / speed + 0.3, players: this.players.slice(), ghosts: this.players.map(() => ({})), ball: { trail: [] }, i: 0 };
    sfx.play('whoosh', { vol: 0.5, pitch: 0.5 });
  }

  // The recorded play at the replay's time: ghost players and ball (interpolated).
  replayState() {
    const R = this.replay, F = R.frames, tt = R.t0 + Math.min(R.t, R.dur - 0.3) * R.speed;
    while (R.i < F.length - 2 && F[R.i + 1].t < tt) R.i++;
    const a = F[R.i], b = F[Math.min(F.length - 1, R.i + 1)], k = b.t > a.t ? clamp((tt - a.t) / (b.t - a.t), 0, 1) : 0;
    R.players.forEach((p, j) => {
      const g = R.ghosts[j], A = a.p[j], B = b.p[j];
      g.team = p.team; g.role = p.role; g.size = p.size; g.sp = p.sp;
      g.x = A[0] + (B[0] - A[0]) * k; g.y = A[1] + (B[1] - A[1]) * k; g.z = A[2] + (B[2] - A[2]) * k;
      g.heading = A[3] + angDiff(B[3], A[3]) * k; g.lean = A[4]; g.phase = A[5] + (B[5] - A[5]) * k; g.speed = A[6];
      g.state = STATES[A[7]]; g.fallDir = A[8]; g.roll = A[9] + (B[9] - A[9]) * k; g.st = A[10]; g.spinT = A[11]; g.spinA = A[12]; g.throwAnim = A[13];
      g.stiff = 0;
    });
    const gb = R.ball, ab = a.b, bb = b.b;
    Object.assign(gb, ab);
    gb.x = ab.x + (bb.x - ab.x) * k; gb.y = ab.y + (bb.y - ab.y) * k; gb.z = ab.z + (bb.z - ab.z) * k;
    gb.holder = ab.h >= 0 ? R.ghosts[ab.h] : null;
    gb.target = -1;
    gb.trail.length = 0;
    if (gb.mode === 'air') for (let q = Math.max(0, R.i - 14); q <= R.i; q++) gb.trail.push({ x: F[q].b.x, y: F[q].b.y, z: F[q].b.z });
    return { players: R.ghosts, ball: gb };
  }

  endGame(w) {
    this.state = 'final';
    this.final = { t: 0, w, fw: 0 };
    this.calls.list = [];
    this.celebrate = null;
    for (const r of this.refs) { r.sig = 'td'; r.st = 0; }
    sfx.play('horn', { vol: 0.8 });
    sfx.play('cheer', { vol: 0.9 });
    setTimeout(() => sfx.play('win', { vol: 0.6 }), 500);
    this.flameBurst(0, 2);
    this.flameBurst(1, 2);
    this.hype.O = this.hype.D = 1;
  }

  updateFinal(dt) {
    const F = this.final;
    F.t += dt;
    const wRole = this.teamOf('O') === F.w ? 'O' : 'D';
    if (F.t < 7 && (F.fw -= dt) <= 0) {
      F.fw = 0.55;
      const x = rand(300, 1620);
      this.fw.launch(x, rand(250, 730), x + rand(-200, 200), rand(250, 730), rand(380, 560), Math.random() < 0.5 ? this.teamRgb(F.w) : GOLD, 0);
    }
    this.hype[wRole] = 1;
    let i = 0;
    for (const p of this.players) {
      if (p.state !== 'up') continue;
      if (p.team === wRole) { // a pile of joy at midfield
        const a = (i++ / 11) * TAU + F.t * 0.5, r = 70 + (i % 3) * 40;
        steer(p, 960 + Math.cos(a) * r, CY + Math.sin(a) * r, 0.7, 30);
        if (p.z === 0 && Math.sin(F.t * 8 + p.seed) > 0.9) p.vz = 240;
        p.look = Math.atan2(CY - p.y, 960 - p.x);
      } else steer(p, p.x, p.team === 'O' ? SIDE[0] - 10 : SIDE[1] + 10, 0.25, 0); // the losers walk off
    }
    // PLAY AGAIN buttons, one facing each side
    if (F.t > 2.5) {
      for (const k of [0, 1]) {
        const st = this.btnState['again' + k] ||= { hov: 0, cool: 0, press: -9 };
        const y = k ? CY - 300 : CY + 300, rot = k ? Math.PI : 0;
        let hov = false, tap = false;
        for (const h of this.hands.list) {
          const q = this.local(h.px, h.py, 960, y, rot);
          if (Math.abs(q.u) < 170 && Math.abs(q.v) < 50) { if (h.state === 'hover') hov = true; if (h.tapped) tap = true; }
        }
        st.hov += ((hov ? 1 : 0) - st.hov) * Math.min(1, dt * 10);
        if (tap) { st.press = this.time; sfx.play('click'); this.newGame(); return; }
      }
    }
    if (F.t > 90) this.newGame();
  }

  newGame() {
    this.score = [0, 0];
    this.clock = GAME_TIME;
    this.overtime = false;
    this.final = null;
    this.poss = 0;
    this.dir = 1;
    this.losYd = START_YD; this.down = 1; this.fdYd = START_YD + 10;
    this.custom = [null, null, null, null];
    this.roleColours();
    this.setupPlay(true);
    this.calls.add('KICKOFF!', 960, CY, { px: 80, color: '#ffffff', glow: this.cO, gap: 150, life: 2, sub: `${this.teamWord(0)} vs ${this.teamWord(1)} · FIRST TO ${WIN_TDS} TDs` });
  }

  // Before the next snap: is the game over (or into overtime)?
  checkGameOver() {
    const [a, b] = this.score;
    if (a >= WIN_TDS * 7 || b >= WIN_TDS * 7 || (this.clock <= 0 && a !== b)) { this.endGame(a > b ? 0 : 1); return true; }
    if (this.clock <= 0 && !this.overtime) {
      this.overtime = true;
      this.calls.add('OVERTIME', 960, CY, { px: 90, color: '#ffffff', glow: GOLD, gap: 150, life: 2.6, sub: 'NEXT SCORE WINS' });
    }
    return false;
  }

  // Touchdown dances: each team has its own (the Broncos keep the classic spin).
  dance(p, c) {
    const st = c.style, t = c.t;
    if (st === 0) {
      if (p.z === 0 && Math.sin(t * 7) > 0.9) p.vz = 200;
      p.spinA = t * 9;
    } else if (st === 1) { // the leap: one big jump into the crowd's arms, then a slow strut
      if (!c.leapt) { c.leapt = true; p.vz = 430; }
      p.spinA = Math.sin(t * 3) * 0.3;
    } else if (st === 2) { // the shuffle: side to side, little hops on the beat
      p.spinA = Math.sin(t * 11) * 0.55;
      if (p.z === 0 && Math.sin(t * 14) > 0.95) p.vz = 150;
    } else { // the bow: lean, sway, and the whole team jumps together
      p.spinA = Math.sin(t * 4) * 0.7;
      if (p.z === 0 && Math.sin(t * 6) > 0.93) p.vz = 230;
    }
  }

  // ------------------------------------------------------------------ the DOM team picker (laptop / browser)
  buildDom() {
    const d = document.createElement('div');
    d.className = 'ui';
    d.style.cssText = 'position:fixed;right:14px;top:14px;z-index:24;display:flex;gap:6px;font:14px system-ui,sans-serif';
    d.innerHTML = `
      <button data-a="teams">Teams</button><button data-a="mode"></button>
      <div class="panel hidden" style="right:0;top:52px;width:min(440px,92vw);max-height:70vh;display:flex;flex-direction:column;gap:8px">
        <div style="display:flex;gap:6px"><button data-side="0">Home</button><button data-side="1">Away</button></div>
        <div style="display:flex;gap:6px"><button data-lg="nfl">NFL</button><button data-lg="ncaa">College</button></div>
        <input type="search" placeholder="Search NFL + college teams…" style="font:inherit;padding:8px 10px;border-radius:8px;border:1px solid #3a4a70;background:#0b1428;color:#fff">
        <div class="list" style="overflow:auto;display:grid;grid-template-columns:1fr 1fr;gap:4px"></div>
      </div>`;
    const style = 'color:#e8f1ff;background:rgba(8,16,34,.85);border:1px solid rgba(150,200,255,.3);border-radius:9px;min-height:40px;padding:0 12px;cursor:pointer;font:inherit';
    d.querySelectorAll('button').forEach((b) => (b.style.cssText = style));
    document.body.appendChild(d);
    this.dom = d;
    this.pickSide = 0;
    this.domLeague = 'nfl';
    const panel = d.querySelector('.panel'), input = d.querySelector('input');
    input.addEventListener('keydown', (e) => e.stopPropagation());
    input.addEventListener('input', () => this.refreshDom());
    d.addEventListener('pointerdown', (e) => e.stopPropagation());
    d.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.a === 'teams') { panel.classList.toggle('hidden'); if (!panel.classList.contains('hidden')) input.focus(); }
      if (b.dataset.a === 'mode') this.setMode(!this.h2h);
      if (b.dataset.side) { this.pickSide = +b.dataset.side; this.domLeague = isNfl(this.team[this.pickSide]) ? 'nfl' : 'ncaa'; }
      if (b.dataset.lg) this.domLeague = b.dataset.lg;
      if (b.dataset.id) this.setTeam(this.pickSide, anyTeamById(b.dataset.id));
      this.refreshDom();
    });
    this.refreshDom();
  }

  refreshDom() {
    const d = this.dom;
    if (!d) return;
    d.querySelector('[data-a="mode"]').textContent = this.h2h ? '2 players' : 'vs CPU';
    d.querySelectorAll('[data-side]').forEach((b) => {
      const s = +b.dataset.side, t = this.team[s];
      b.textContent = `${s ? 'Away' : 'Home'}: ${t ? t.name : '—'}`;
      b.style.outline = s === this.pickSide ? '2px solid #ffd54a' : 'none';
    });
    d.querySelectorAll('[data-lg]').forEach((b) => (b.style.outline = b.dataset.lg === this.domLeague ? '2px solid #ffd54a' : 'none'));
    const q = d.querySelector('input').value.trim().toLowerCase();
    const pool = q ? [...nflTeams(), ...collegeTeams()] : this.domLeague === 'nfl' ? nflTeams() : popularTeams();
    const list = pool.filter((t) => !q || (t.name + ' ' + t.abbr).toLowerCase().includes(q)).slice(0, 300);
    d.querySelector('.list').innerHTML = list.map((t) =>
      `<button data-id="${t.id}" style="display:flex;align-items:center;gap:8px;text-align:left;color:#e8f1ff;background:${this.team[this.pickSide] === t ? 'rgba(255,213,74,.25)' : 'rgba(255,255,255,.05)'};border:1px solid rgba(150,200,255,.15);border-radius:8px;padding:4px 6px;cursor:pointer;font:13px system-ui">
        <span style="flex:none;width:34px;height:34px;${logoCss(t, 34)}"></span><span>${t.name}${isNfl(t) ? ' <small style="opacity:.6">NFL</small>' : ''}</span></button>`).join('');
  }

  // ------------------------------------------------------------------ render: team plates, play cards, head to head
  renderPlates(ctx) {
    if (!this.kits) return;
    const t = this.time, picking = this.state !== 'live' && this.state !== 'final';
    for (const i of [0, 1]) {
      const pl = this.plates[i], c = this.plateCenter(i), team = this.team[i], col = this.kits[i].rgb;
      if (picking && pl.open < 0.5) {
        // closed: a quiet hint in the end zone, facing both sides
        const ex = (EZ[i][0] + EZ[i][2]) / 2;
        ctx.save();
        ctx.globalAlpha = (0.4 + 0.25 * Math.sin(t * 2.5)) * (1 - pl.open * 2);
        textAt(ctx, '‹ TEAM ›', ex, SIDE[1] - 44, 0, { px: 20, weight: 900, color: '#ffffff', halo: 0.7 });
        textAt(ctx, '‹ TEAM ›', ex, SIDE[0] + 44, Math.PI, { px: 20, weight: 900, color: '#ffffff', halo: 0.7 });
        ctx.restore();
      }
      if (pl.open < 0.02) continue;
      const k = pl.open, sc = 0.8 + 0.2 * k;
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(pl.rot);
      ctx.scale(sc, sc);
      ctx.globalAlpha = k;
      glassPanel(ctx, -185, -252, 370, 494, { r: 28, alpha: 0.9 });
      ctx.fillStyle = `rgb(${col})`;
      rr(ctx, -150, -252, 300, 8, 4); ctx.fill();
      textAt(ctx, (i ? 'AWAY' : 'HOME') + (this.h2h ? (i ? ' · TOP SIDE' : ' · THIS SIDE') : i ? ' · DEFENSE' : ' · OFFENSE'), 0, -220, 0, { px: 20, weight: 800, color: 'rgba(255,255,255,0.75)', halo: 0 });
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = k * 0.45;
      ctx.drawImage(glowSprite(col, 64), -140, -235, 280, 280);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = k;
      drawLogo(ctx, team, 0, -95, 168 + Math.sin(t * 2) * 4);
      const name = team ? team.name.toUpperCase() : '';
      ctx.font = font(32, 900);
      const px = Math.min(32, Math.floor(32 * 340 / Math.max(1, ctx.measureText(name).width)));
      textAt(ctx, name, 0, 22, 0, { px, weight: 900, color: '#ffffff', halo: 0.6 });
      textAt(ctx, isNfl(team) ? 'NFL' : 'COLLEGE', 0, 52, 0, { px: 17, weight: 800, color: `rgb(${col})`, halo: 0.5 });
      for (const b of this.plateButtons(i)) {
        const st = this.btnState[b.key] || { hov: 0, press: -9 };
        if (b.round) {
          const s2 = pressScale(this.time - st.press) * (1 + st.hov * 0.12);
          ctx.save();
          ctx.translate(b.u, b.v);
          ctx.scale(s2, s2);
          ctx.fillStyle = `rgba(${col},${0.25 + st.hov * 0.5})`;
          ctx.strokeStyle = `rgba(${col},0.95)`;
          ctx.lineWidth = 4;
          ctx.beginPath(); ctx.arc(0, 0, 40, 0, TAU); ctx.fill(); ctx.stroke();
          const d = b.key.endsWith('next') ? 1 : -1;
          ctx.fillStyle = '#ffffff';
          ctx.beginPath(); ctx.moveTo(16 * d, 0); ctx.lineTo(-10 * d, -18); ctx.lineTo(-10 * d, 18); ctx.closePath(); ctx.fill();
          ctx.restore();
        } else chip(ctx, b.u - b.w / 2, b.v - b.h / 2, b.w, b.h, { label: b.label, icon: b.icon || '', state: b.on ? 'on' : 'idle', hover: st.hov, press: this.time - st.press, size: 20, weight: 800 });
      }
      ctx.restore();
    }
  }

  renderCall(ctx) {
    if (this.state !== 'call' || !this.pick) return;
    const P = this.pick;
    // dim the field a touch so the cards read
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(GOAL[0], SIDE[0], GOAL[1] - GOAL[0], SIDE[1] - SIDE[0]);
    ctx.restore();
    const left = Math.max(0, Math.ceil(CALL_TIME - P.t));
    for (const role of ['O', 'D']) {
      const ti = this.teamOf(role), cards = role === 'O' ? OFF_CARDS : DEF_CARDS, col = this.teamRgb(ti);
      const c0 = this.cardPos(role, 1.5);
      ctx.save();
      ctx.translate(c0.x, c0.y);
      ctx.rotate(c0.rot);
      textAt(ctx, `${this.teamWord(ti)} ${role === 'O' ? 'OFFENSE' : 'DEFENSE'} · CALL A PLAY${P[role] < 0 && P.ready === 0 ? ' · ' + left : ''}`, 0, -CARD_H / 2 - 34, 0, { px: 26, weight: 900, color: `rgb(${col})`, halo: 0.8 });
      ctx.restore();
      if (P[role] >= 0 && this.time - P.flash[role] > 0.35) {
        // picked: only READY shows, so the other side can't peek
        const st = this.btnState[role + cards.length] || { hov: 0, press: -9 };
        ctx.save();
        ctx.translate(c0.x, c0.y);
        ctx.rotate(c0.rot);
        const s2 = (1 + st.hov * 0.06) * pressScale(this.time - st.press);
        ctx.scale(s2, s2);
        glassPanel(ctx, -170, -58, 340, 116, { r: 26, alpha: 0.9 });
        ctx.fillStyle = `rgb(${col})`;
        rr(ctx, -130, -58, 260, 7, 3); ctx.fill();
        textAt(ctx, 'READY ✓', 0, -6, 0, { px: 46, weight: 900, color: '#ffffff', halo: 0.5 });
        textAt(ctx, P.ready > 0 ? 'HERE WE GO' : 'TAP TO CHANGE · WAITING…', 0, 36, 0, { px: 16, weight: 800, color: 'rgba(255,255,255,0.7)', halo: 0 });
        ctx.restore();
      } else {
        cards.forEach((card, k) => {
          const c = this.cardPos(role, k), st = this.btnState[role + k] || { hov: 0, press: -9 };
          const chosen = P[role] === k;
          if (P[role] >= 0 && !chosen) return;
          this.drawCard(ctx, role, card, c, st.hov + (chosen ? 0.6 : 0), this.time - st.press, col);
        });
      }
    }
  }

  drawCard(ctx, role, card, c, hov, press, col) {
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(c.rot);
    const s = (1 + hov * 0.14) * pressScale(press);
    ctx.scale(s, s);
    glassPanel(ctx, -CARD_W / 2, -CARD_H / 2, CARD_W, CARD_H, { r: 18, alpha: 0.9, glow: Math.min(1, hov) });
    ctx.fillStyle = `rgba(${col},0.95)`;
    rr(ctx, -CARD_W / 2 + 16, -CARD_H / 2, CARD_W - 32, 7, 3); ctx.fill();
    this.drawDiagram(ctx, role, card, col);
    textAt(ctx, card.name, 0, CARD_H / 2 - 22, 0, { px: 23, weight: 900, color: '#ffffff', halo: 0.5 });
    ctx.restore();
  }

  // A chalkboard sketch of the call: offense going up the card.
  drawDiagram(ctx, role, card, col) {
    const LOS = 22, S = 0.07;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-84, LOS); ctx.lineTo(84, LOS); ctx.stroke();
    const dot = (u, v, c) => { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(u, v, 5, 0, TAU); ctx.fill(); };
    const arrow = (pts, c, w = 3) => {
      ctx.strokeStyle = c; ctx.lineWidth = w;
      ctx.beginPath(); pts.forEach(([u, v], i) => (i ? ctx.lineTo(u, v) : ctx.moveTo(u, v))); ctx.stroke();
      const [u1, v1] = pts[pts.length - 1], [u0, v0] = pts[pts.length - 2], a = Math.atan2(v1 - v0, u1 - u0);
      ctx.fillStyle = c;
      ctx.beginPath(); ctx.moveTo(u1 + Math.cos(a) * 7, v1 + Math.sin(a) * 7); ctx.lineTo(u1 + Math.cos(a + 2.3) * 7, v1 + Math.sin(a + 2.3) * 7); ctx.lineTo(u1 + Math.cos(a - 2.3) * 7, v1 + Math.sin(a - 2.3) * 7); ctx.fill();
    };
    const O = [[-74, LOS + 6, -1], [74, LOS + 6, 1], [40, LOS + 10, 1], [-16, LOS + 30, -1]]; // X, Z, slot, RB
    const oc = `rgb(${this.teamRgb(this.teamOf('O'))})`;
    if (role === 'O') {
      for (const u of [-24, -12, 0, 12, 24]) dot(u, LOS + 6, 'rgba(255,255,255,0.55)');
      dot(0, LOS + 20, '#ffffff');
      if (card.run) {
        for (const [u, v] of O.slice(0, 3)) { dot(u, v, oc); arrow([[u, v], [u, v - 14]], 'rgba(255,255,255,0.6)', 2); }
        dot(-16, LOS + 30, oc);
        arrow([[-16, LOS + 30], [-6, LOS + 6], [-10, LOS - 20], [-22, -52]], '#ffd54a', 4);
      } else {
        const names = CONCEPTS[card.concept];
        O.forEach(([u, v, side], i) => {
          dot(u, v, oc);
          const r = ROUTES[names[1 + i]];
          arrow(r.map(([f, l]) => [clamp(u + l * side * S, -88, 88), Math.max(-CARD_H / 2 + 14, v - f * S)]), '#ffffff', 2.5);
        });
      }
    } else {
      for (const [u, v] of O) dot(u, v, 'rgba(255,255,255,0.45)');
      const D = card.dia, dc = `rgb(${col})`;
      ctx.fillStyle = `rgba(${col},0.22)`;
      ctx.strokeStyle = `rgba(${col},0.8)`;
      ctx.lineWidth = 2;
      for (const [u, v, rx] of D.deep) { ctx.beginPath(); ctx.ellipse(u, v, rx, 14, 0, 0, TAU); ctx.fill(); ctx.stroke(); }
      for (const [u, v] of D.under) { ctx.beginPath(); ctx.ellipse(u, v, 17, 10, 0, 0, TAU); ctx.fill(); ctx.stroke(); }
      if (D.man) {
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = 'rgba(255,255,255,0.7)';
        for (const [u, v] of O) { ctx.beginPath(); ctx.moveTo(u, v - 26); ctx.lineTo(u, v - 8); ctx.stroke(); }
        ctx.setLineDash([]);
        for (const [u, v] of O) dot(u, v - 28, dc);
      }
      for (const [u, v] of D.blitz) { dot(u, v, dc); arrow([[u, v], [u * 0.4, LOS + 14]], '#ff6a4a', 3); }
      for (const u of [-27, -9, 9, 27]) dot(u, LOS - 8, dc);
    }
    ctx.restore();
  }

  // Madden-style ring under the defense player's man (and under a steerable ball carrier).
  renderUser(ctx, t) {
    if (!this.h2h) return;
    const u = this.userD, st = this.state;
    if (u && (st === 'presnap' || st === 'live' || st === 'call')) {
      const col = this.cD, flash = Math.max(0, 1 - (this.time - (this.userFlash ?? -9)) * 2);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.6;
      ctx.drawImage(glowSprite(col, 64), u.x - 60, u.y - 60, 120, 120);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = `rgba(${col},0.95)`;
      ctx.lineWidth = 6;
      ctx.beginPath(); ctx.ellipse(u.x, u.y, 40 + flash * 40, 34 + flash * 34, 0, 0, TAU); ctx.stroke();
      ctx.setLineDash([10, 9]);
      ctx.lineDashOffset = -t * 40;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
      ctx.beginPath(); ctx.ellipse(u.x, u.y, 50, 43, 0, 0, TAU); ctx.stroke();
      ctx.restore();
      const rot = this.poss === 0 ? Math.PI : 0, off = this.poss === 0 ? -62 : 62;
      textAt(ctx, 'YOU', u.x, u.y + off, rot, { px: 20, weight: 900, color: `rgb(${col})`, halo: 0.85 });
    }
    const hd = this.hoverDef;
    if (hd && hd.p !== u) {
      const p = hd.p, rot = hd.h.rot;
      ctx.save();
      ctx.globalAlpha = hd.a;
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 4;
      ctx.setLineDash([8, 8]);
      ctx.beginPath(); ctx.arc(p.x, p.y, 40, 0, TAU); ctx.stroke();
      ctx.setLineDash([]);
      textAt(ctx, 'TAP TO CONTROL', p.x, p.y + (rot ? -66 : 66), rot, { px: 22, weight: 900, color: '#ffffff', halo: 0.85 });
      ctx.restore();
    }
    const c = this.carrier;
    if (st === 'live' && c && c !== this.qb && c.state === 'up') {
      const col = c.team === 'O' ? this.cO : this.cD;
      ctx.save();
      ctx.strokeStyle = `rgba(${col},${this.steerRec ? 0.95 : 0.5})`;
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.ellipse(c.x, c.y, 38, 32, 0, 0, TAU); ctx.stroke();
      ctx.restore();
    }
  }

  // GAME! The winner's logo and the final score, for both sides of the table, and PLAY AGAIN.
  renderFinal(ctx) {
    const F = this.final;
    if (!F) return;
    const a = Math.min(1, F.t * 1.5), w = F.w, col = this.teamRgb(w);
    ctx.save();
    ctx.globalAlpha = a * 0.55;
    ctx.fillStyle = '#000';
    ctx.fillRect(GOAL[0], SIDE[0], GOAL[1] - GOAL[0], SIDE[1] - SIDE[0]);
    ctx.globalAlpha = a;
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(glowSprite(col, 64), 960 - 260, CY - 260, 520, 520);
    ctx.globalCompositeOperation = 'source-over';
    drawLogo(ctx, this.team[w], 960, CY, 230 + Math.sin(F.t * 3) * 10);
    bothSides(ctx, 'GAME!', 960, CY, 178, { px: 92, weight: 900, color: '#ffffff', glow: col, alpha: a });
    bothSides(ctx, `${this.teamWord(w)} WIN  ${Math.max(...this.score)}–${Math.min(...this.score)}`, 960, CY, 128, { px: 34, weight: 900, color: `rgb(${col})`, alpha: a });
    if (F.t > 2.5) {
      for (const k of [0, 1]) {
        const st = this.btnState['again' + k] || { hov: 0, press: -9 };
        ctx.save();
        ctx.translate(960, k ? CY - 300 : CY + 300);
        if (k) ctx.rotate(Math.PI);
        ctx.globalAlpha = Math.min(1, (F.t - 2.5) * 2);
        chip(ctx, -160, -40, 320, 80, { label: 'PLAY AGAIN', icon: '↺', state: 'accent', hover: st.hov, press: this.time - st.press, size: 28, weight: 900 });
        ctx.restore();
      }
    }
    ctx.restore();
  }

  renderReplayOverlay(ctx) {
    const R = this.replay;
    if (!R) return;
    const W = this.W, H = this.H, a = Math.min(1, R.t * 4, (R.dur - R.t) * 4);
    ctx.save();
    ctx.globalAlpha = a * 0.35;
    ctx.fillStyle = '#0a1830';
    ctx.fillRect(0, 0, W, 150);
    ctx.fillRect(0, H - 150, W, 150);
    ctx.globalAlpha = a;
    const blink = Math.sin(this.time * 6) > 0 ? 1 : 0.3;
    for (const [y, rot] of [[H - 190, 0], [190, Math.PI]]) {
      ctx.save();
      ctx.translate(W / 2, y);
      ctx.rotate(rot);
      ctx.fillStyle = `rgba(255,60,50,${blink})`;
      ctx.beginPath(); ctx.arc(-120, 0, 11, 0, TAU); ctx.fill();
      textAt(ctx, 'REPLAY', 20, 0, 0, { px: 46, weight: 900, color: '#ffffff', halo: 0.8 });
      ctx.restore();
    }
    ctx.restore();
  }

  // ------------------------------------------------------------------ render
  render(ctx) {
    const W = this.W, H = this.H, t = this.time;
    this.ensureArt();
    this.nye = isNye(this.app.config || {});
    const [z, , , , e, f] = this.view.matrix;
    let s = 1, fx = 0, fy = 0;
    if (this.punch) { const k = 1 - this.punch.t / 0.5; s = 1 + 0.028 * this.punch.a * k * k; fx = this.punch.x; fy = this.punch.y; }
    const sh = this.shake;
    ctx.save();
    ctx.setTransform(z * s, 0, 0, z * s, e + z * fx * (1 - s) + (Math.random() - 0.5) * sh, f + z * fy * (1 - s) + (Math.random() - 0.5) * sh);

    this.renderPaint(ctx);
    this.renderLines(ctx);
    this.renderChains(ctx);
    this.renderRoutes(ctx, t);
    this.renderHover(ctx, t);
    this.renderCups(ctx, t);
    this.renderUser(ctx, t);
    // dust
    if (this.puffs.length) {
      ctx.save();
      for (const p of this.puffs) {
        const k = p.t / p.life;
        ctx.globalAlpha = 0.45 * (1 - k);
        const S = p.s * (1 + k);
        ctx.drawImage(glowSprite(p.col, 32), p.x - S / 2, p.y - S / 2, S, S);
      }
      ctx.restore();
    }
    // players: bodies on the ground first, then by depth (during a replay: the recorded play)
    const liveBall = this.ball, rp = this.replay ? this.replayState() : null;
    if (rp) this.ball = rp.ball;
    const list = [...(rp ? rp.players : this.players)].sort((p, q) => p.z - q.z || p.y - q.y);
    for (const p of list) if (p.state === 'down') this.drawBody(ctx, p);
    for (const p of list) if (p.state !== 'down') this.drawBody(ctx, p);
    this.renderBall(ctx, this.ball);
    this.ball = liveBall;
    if (this.cupPick) {
      const p = proj(this.cupPick.x, this.cupPick.y, 40);
      ctx.drawImage(this.ballSpr[0], p.x - 20, p.y - 12, 40, 25);
    }
    this.renderRefs(ctx);
    this.flames.render(ctx);
    this.fw.render(ctx);
    if (this.confetti.length) {
      ctx.save();
      for (const c of this.confetti) {
        if (c.t < 0) continue;
        const p = proj(c.x, c.y, c.z);
        ctx.fillStyle = `rgba(${c.c},${Math.min(1, (5 - c.t) * 2)})`;
        const w = (7 * Math.abs(Math.cos(c.ph)) + 1.5) * p.s;
        ctx.fillRect(p.x - w / 2, p.y - 2.5 * p.s, w, 5 * p.s);
      }
      ctx.restore();
    }
    this.renderCrowd(ctx);
    this.renderCall(ctx);
    this.renderFinal(ctx);
    this.renderPlates(ctx);
    for (const p of this.pings) {
      const k = p.t / 0.8;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = `rgba(${p.col || this.cD},${1 - k})`;
      ctx.lineWidth = 10 * (1 - k) + 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 40 + k * 200, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();

    // camera: a spotlight closes in during slow motion and big hits
    const spot = Math.max(this.slow > 0 ? Math.min(1, this.slow * 3) : (1 - this.timeScale) * 1.2, this.punch ? 0.6 * this.punch.a * (1 - this.punch.t / 0.5) : 0);
    if (spot > 0.02) {
      const focus = this.celebrate ? this.celebrate.p : this.punch || this.ball;
      const R = 2600;
      ctx.save();
      ctx.globalAlpha = Math.min(0.85, spot);
      ctx.drawImage(this.vig, focus.x * z + e - R, focus.y * z + f - R, R * 2, R * 2);
      ctx.restore();
    }
    this.renderStrips(ctx);
    if (!this.replay) this.calls.render(ctx);
    this.renderReplayOverlay(ctx);
  }

  renderPaint(ctx) {
    if (this.ezArt[0] && this.ezArt[1]) {
      // the teams' painted end zones over the photo's orange / navy ones
      ctx.save();
      for (const i of [0, 1]) { const [x0, y0, x1, y1] = EZ[i]; ctx.drawImage(this.ezArt[i], x0, y0, x1 - x0, y1 - y0); }
      ctx.restore();
    } else if (!this.kits) {
      ctx.save();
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
    }
    // the home logo painted at midfield, once for each side of the table
    const art = this.midLogo || (!this.kits && this.horse.ready ? this.horse : null);
    if (art) {
      const g = this.horseGlow, glow = this.teamRgb(0);
      ctx.save();
      for (const flip of [0, 1]) {
        ctx.save();
        ctx.translate(960, flip ? CY - 120 : CY + 120);
        if (flip) ctx.rotate(Math.PI);
        const s = 210 * (1 + g * 0.15);
        if (g > 0.05) {
          ctx.globalAlpha = g * 0.6;
          ctx.globalCompositeOperation = 'lighter';
          ctx.drawImage(glowSprite(glow, 128), -s, -s, s * 2, s * 2);
          ctx.globalCompositeOperation = 'source-over';
        }
        ctx.globalAlpha = (this.midLogo ? 0.3 : 0.2) + g * 0.55;
        ctx.drawImage(art, -s / 2, -s / 2, s, s);
        ctx.restore();
      }
      ctx.restore();
    }
  }

  // Line of scrimmage (blue) and the line to gain (yellow), like the TV broadcast.
  renderLines(ctx) {
    if (this.state === 'dead' || !this.chain) return;
    const los = this.chain.los, fd = this.chain.b;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = 'rgba(80,150,255,0.35)';
    ctx.fillRect(los - 4, SIDE[0], 8, SIDE[1] - SIDE[0]);
    if (this.fdYd < 100) {
      ctx.fillStyle = 'rgba(255,220,40,0.42)';
      ctx.fillRect(fd - 4, SIDE[0], 8, SIDE[1] - SIDE[0]);
    }
    ctx.restore();
  }

  // The chain crew on both sidelines: two poles 10 yards apart and the down marker at the ball.
  renderChains(ctx) {
    const c = this.chain;
    if (!c) return;
    const cap = this.nye ? GOLD : this.cO;
    ctx.save();
    for (const [y, rot] of [[SIDE[1] - 12, 0], [SIDE[0] + 12, Math.PI]]) {
      ctx.strokeStyle = this.nye ? 'rgba(255,214,140,0.85)' : 'rgba(255,190,150,0.8)';
      ctx.lineWidth = 3;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(c.a, y);
      ctx.lineTo(c.b, y);
      ctx.stroke();
      ctx.setLineDash([]);
      for (const x of [c.a, c.b]) {
        const top = proj(x, y, 40, {});
        ctx.strokeStyle = '#f4f4f4';
        ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(top.x, top.y); ctx.stroke();
        ctx.fillStyle = `rgb(${cap})`;
        ctx.beginPath(); ctx.arc(top.x, top.y, 8, 0, TAU); ctx.fill();
      }
      // the down box
      const top = proj(c.los, y, 40, {});
      ctx.strokeStyle = '#f4f4f4';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(c.los, y); ctx.lineTo(top.x, top.y); ctx.stroke();
      ctx.save();
      ctx.translate(top.x, top.y);
      ctx.rotate(rot);
      ctx.fillStyle = `rgb(${cap})`;
      ctx.fillRect(-14, -14, 28, 28);
      ctx.fillStyle = '#10182c';
      ctx.font = font(22, 900);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(this.down), 0, 1);
      ctx.restore();
    }
    ctx.restore();
  }

  renderRoutes(ctx, t) {
    if (this.state === 'presnap' || this.state === 'reset' || (this.state === 'live' && this.playType === 'pass' && this.qbHasBall())) {
      const a = this.state === 'live' ? 0.22 : 0.8;
      const hw = this.hoverWR;
      this.recv.forEach((w, i) => {
        if (!w.route) return;
        const hov = hw && hw.i === i ? hw.a : 0;
        const col = hov > 0.05 ? `rgba(${GOLD},${0.5 + hov * 0.5})` : this.custom[i] ? `rgba(255,150,90,${a})` : `rgba(255,255,255,${a * 0.7})`;
        drawRoute(ctx, this.state === 'live' ? w.route.slice(Math.max(0, w.wi - 1)) : w.route, col, hov > 0.05 ? 9 : this.custom[i] ? 7 : 5, t);
      });
    }
    for (const rec of this.recs.values()) {
      if (rec.mode !== 'route') continue;
      drawRoute(ctx, rec.path.map((p) => [p.x, p.y]), `rgba(${GOLD},0.95)`, 9, t);
    }
  }

  // Hover / aim previews (under the players).
  renderHover(ctx, t) {
    const qb = this.qb;
    // presnap: a pulsing ring on the QB (gold when a hand is over him)
    if (this.state === 'presnap') {
      const pulse = 0.5 + 0.5 * Math.sin(t * 4);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = `rgba(${this.hoverQB > 0.1 ? GOLD : this.cO},${0.45 + pulse * 0.4})`;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(qb.x, qb.y, 70 + pulse * 10 - this.hoverQB * 8, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
    // QB hover: read the defense — open / tight / covered rings, and a ghost throw to the best
    const live = this.state === 'live' && this.playType === 'pass' && this.qbHasBall();
    if (this.hoverQB > 0.05 && (this.state === 'presnap' || live)) {
      const a = this.hoverQB;
      let best = null;
      for (const w of this.recv) {
        if (!w.route) continue;
        const o = this.openness(w);
        if (!best || o.o > best.o.o) best = { w, o };
        statusRing(ctx, w.x, w.y, this.statusColor(o.o), a, t);
      }
      if (best) drawArc(ctx, this, qb.x, qb.y, best.o.x, best.o.y, 0.35, a * 0.55, false, t);
      const h = this.hands.nearest(qb.x * this.view.matrix[0] + this.view.matrix[4], qb.y * this.view.matrix[0] + this.view.matrix[5], 400);
      if (h && this.state === 'presnap') {
        const rot = h.edgeRot ?? h.rot;
        const vx = -Math.sin(rot), vy = Math.cos(rot);
        ctx.save();
        ctx.globalAlpha = a;
        textAt(ctx, 'TOUCH TO SNAP', qb.x - vx * 120, qb.y - vy * 120, rot, { px: 26, weight: 900, color: `rgb(${GOLD})`, halo: 0.85 });
        ctx.restore();
      }
    }
    // receiver hover before the snap: his route as a ghost runner
    const hw = this.hoverWR;
    if (hw && (this.state === 'presnap' || this.state === 'reset')) {
      const w = this.recv[hw.i];
      if (w.route) {
        const len = pathLen(w.route);
        const s = ((t * w.sp * 0.9) % (len + 160));
        const [gx, gy, ga] = alongPath(w.route, s);
        const spr = this.spr.O;
        if (spr) {
          ctx.save();
          ctx.globalAlpha = 0.45 * hw.a;
          ctx.translate(gx, gy);
          ctx.rotate(ga + Math.PI / 2);
          if (Math.sin(t * 16) > 0) ctx.scale(-1, 1);
          ctx.drawImage(spr.n, -40, -40, 80, 80);
          ctx.restore();
        }
        const rot = hw.h.edgeRot ?? hw.h.rot;
        const vx = -Math.sin(rot), vy = Math.cos(rot);
        ctx.save();
        ctx.globalAlpha = hw.a;
        textAt(ctx, w.routeName, w.x - vx * 80, w.y - vy * 80, rot, { px: 28, weight: 900, color: `rgb(${GOLD})`, halo: 0.85 });
        textAt(ctx, 'TRACE TO CHANGE', w.x - vx * 112, w.y - vy * 112, rot, { px: 18, weight: 800, color: '#ffffff', halo: 0.8 });
        ctx.restore();
      }
    }
    if (!live) return;
    // the pocket clock
    if (this.pocketT) {
      const frac = clamp(1 - this.t / this.pocketT, 0, 1);
      const col = frac > 0.5 ? '120,255,150' : frac > 0.2 ? GOLD : '255,80,70';
      const flash = frac < 0.2 ? 0.5 + 0.5 * Math.sin(t * 20) : 1;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.lineWidth = 9;
      ctx.beginPath(); ctx.arc(qb.x, qb.y, 54, 0, TAU); ctx.stroke();
      ctx.strokeStyle = `rgba(${col},${0.9 * flash})`;
      ctx.lineWidth = 6;
      ctx.beginPath(); ctx.arc(qb.x, qb.y, 54, -Math.PI / 2, -Math.PI / 2 + TAU * frac); ctx.stroke();
      ctx.restore();
    }
    // aiming: hover = ghost arc, touch = solid arc + power meter
    const rec = this.aimRec;
    const aim = rec ? { x: rec.x, y: rec.y, a: 1, h: rec.h } : this.hoverAim;
    if (!aim) return;
    const D = Math.hypot(aim.x - qb.x, aim.y - qb.y);
    if (D < 90) return;
    let k = 0.35;
    if (rec) { const spd = rec.spd.reduce((m, q) => Math.max(m, q.s), 0); k = clamp((spd - 260) / 900, 0, 1); }
    drawArc(ctx, this, qb.x, qb.y, aim.x, aim.y, k, rec ? 1 : aim.a * 0.85, !!rec, t);
    // who would it go to?
    let bw = null, bd = 150;
    const T = this.flightT(D, k);
    for (const w of this.recv) {
      if (!w.route || w.state !== 'up') continue;
      const [px, py] = this.predict(w, T);
      const dd = Math.hypot(px - aim.x, py - aim.y);
      if (dd < bd) { bd = dd; bw = w; }
    }
    if (bw) statusRing(ctx, bw.x, bw.y, this.statusColor(this.openness(bw, k).o), rec ? 1 : aim.a, t);
    if (rec) {
      const n = Math.round(clamp(D / 1100, 0, 1) * 12);
      ctx.save();
      ctx.lineCap = 'round';
      for (let i = 0; i < 12; i++) {
        const a0 = Math.atan2(aim.y - qb.y, aim.x - qb.x) - 1.1 + (i / 12) * 2.2;
        const col = i < 5 ? '120,255,150' : i < 9 ? GOLD : this.cO;
        ctx.strokeStyle = i < n ? `rgba(${col},0.95)` : 'rgba(255,255,255,0.18)';
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.arc(qb.x, qb.y, 82, a0, a0 + 0.13);
        ctx.stroke();
      }
      ctx.restore();
      const h = rec.h;
      const rot = h ? h.edgeRot ?? h.rot : 0;
      const label = k < 0.33 ? 'LOB' : k < 0.66 ? 'TOUCH' : 'BULLET';
      const ux = (qb.x - aim.x) / D, uy = (qb.y - aim.y) / D;
      textAt(ctx, label, qb.x + ux * 125, qb.y + uy * 125, rot, { px: 30, weight: 900, color: `rgb(${GOLD})`, halo: 0.85 });
    }
  }

  renderCups(ctx, t) {
    const b = this.ball;
    for (const c of this.cupDefs()) {
      const threat = b.mode === 'air' && Math.hypot(c.x - b.x, c.y - b.y) < 260;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = threat ? 0.9 : 0.5;
      ctx.drawImage(glowSprite(this.cD, 64), c.x - 120, c.y - 120, 240, 240);
      ctx.strokeStyle = threat ? 'rgba(150,200,255,0.95)' : 'rgba(110,160,255,0.6)';
      ctx.lineWidth = threat ? 7 : 5;
      ctx.setLineDash([12, 10]);
      ctx.lineDashOffset = t * 25;
      ctx.beginPath();
      ctx.arc(c.x, c.y, 100, 0, TAU);
      ctx.stroke();
      ctx.restore();
      // the defender stands in front of the cup, facing the ball
      const a = Math.atan2(b.y - c.y, b.x - c.x);
      const jump = threat ? Math.abs(Math.sin(t * 6)) * 22 : 0;
      const spr = this.spr.D;
      const px = c.x + Math.cos(a) * 58, py = c.y + Math.sin(a) * 58;
      drawShadow(ctx, px, py, jump, 27);
      if (spr) {
        const p = proj(px, py, jump);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(a + Math.PI / 2);
        ctx.drawImage(spr.n, -42 * p.s, -42 * p.s, 84 * p.s, 84 * p.s);
        ctx.restore();
      }
    }
  }

  drawBody(ctx, p) {
    const spr = this.spr[p.team];
    const size = p.size;
    let z = p.z, rot, sx = 1, sy = 1, mir = false, img;
    if (p.state === 'up') {
      const k = Math.min(1, p.speed / p.sp);
      rot = p.heading + Math.PI / 2 + p.lean * 0.9;
      if (p.speed > 30) {
        z += Math.abs(Math.sin(p.phase)) * 5 * k;
        rot += Math.sin(p.phase) * 0.07 * k;
        mir = Math.sin(p.phase) > 0;
        sy = 1 + 0.05 * k * Math.cos(2 * p.phase);
      } else if (this.state === 'presnap' && (p.role === 'OL' || p.role === 'DL')) { sx = 1.06; sy = 0.9; }
      else if (this.state === 'presnap') z += this.beatHop * 8;
      if (p.spinT > 0) rot += (1 - p.spinT / 0.42) * TAU;
      if (p.spinA) rot += p.spinA;
      if (p.throwAnim > 0) rot += p.throwAnim > 0.15 ? -0.4 : 0.3;
      if (p.shimmy && this.state === 'call') { rot += Math.sin(this.time * 9) * 0.12; z += Math.abs(Math.sin(this.time * 4.5)) * 4; } // the audible
      img = spr && (mir ? spr.m : spr.n);
    } else if (p.state === 'fall') {
      rot = p.fallDir + Math.PI / 2 + p.roll;
      sx = 1.02; sy = 1.06;
      img = spr && spr.n;
    } else {
      const lie = p.state === 'rise' ? Math.max(0, 1 - p.st / 0.4) : 1;
      rot = p.fallDir + Math.PI / 2 + p.roll * lie;
      sx = 1 - 0.08 * lie; sy = 1 + 0.12 * lie;
      img = spr && (lie > 0.5 ? spr.d : spr.n);
    }
    drawShadow(ctx, p.x, p.y, z, size * 0.32);
    const pp = proj(p.x, p.y, z);
    const S = size * pp.s;
    const b = this.ball;
    const hot = b.mode === 'held' && b.holder === p && p !== this.qb ? (p.team === 'O' ? (this.nye ? GOLD : this.cO) : '120,160,255')
      : b.mode === 'air' && b.target >= 0 && this.recv[b.target] === p ? '255,200,150' : null;
    ctx.save();
    ctx.translate(pp.x, pp.y);
    if (hot) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.8;
      ctx.drawImage(glowSprite(hot, 64), -S * 0.7, -S * 0.7, S * 1.4, S * 1.4);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.rotate(rot);
    ctx.scale(sx, sy);
    if (img) ctx.drawImage(img, -S / 2, -S / 2, S, S);
    else { ctx.fillStyle = p.team === 'O' ? '#fb4f14' : '#28509a'; ctx.beginPath(); ctx.arc(0, 0, S * 0.25, 0, TAU); ctx.fill(); }
    ctx.restore();
    if (p.stiff > 0 && p.stiffAt) { // the stiff arm: a locked-out arm into the tackler's chest
      const q = p.stiffAt, a = Math.atan2(q.y - p.y, q.x - p.x), L = S * 0.5 * Math.min(1, (0.45 - p.stiff) * 12 + 0.3);
      const sx = pp.x + Math.cos(a + 1.2) * S * 0.14, sy = pp.y + Math.sin(a + 1.2) * S * 0.14;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.lineWidth = 11;
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + Math.cos(a) * L, sy + Math.sin(a) * L); ctx.stroke();
      ctx.strokeStyle = `rgb(${p.team === 'O' ? this.cO : this.cD})`; ctx.lineWidth = 7;
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + Math.cos(a) * L, sy + Math.sin(a) * L); ctx.stroke();
      ctx.fillStyle = '#f2f2f2';
      ctx.beginPath(); ctx.arc(sx + Math.cos(a) * L, sy + Math.sin(a) * L, 5, 0, TAU); ctx.fill();
      ctx.restore();
    }
  }

  renderBall(ctx, b) {
    if (!b) return;
    if (b.mode === 'held') {
      const p = proj(b.x, b.y, b.z);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(b.holder.heading);
      ctx.drawImage(this.ballSpr[3], -15 * p.s, -9.5 * p.s, 30 * p.s, 19 * p.s);
      ctx.restore();
      return;
    }
    // the shadow stays on the turf (light from the stadium rig), peeling away as the ball climbs
    const head = Math.atan2(b.vy, b.vx);
    const zk = b.z;
    ctx.save();
    ctx.globalAlpha = clamp(1 / (1 + zk / 450), 0.45, 0.95);
    ctx.translate(b.x + zk * 0.22, b.y + zk * 0.3);
    ctx.rotate(head);
    const ss = 34 * (1 + zk / 500);
    ctx.drawImage(shadowSprite(), -ss * 0.75, -ss * 0.45, ss * 1.5, ss * 0.9);
    if (zk > 40) { // a faint tracker ring so the shadow reads on the dark turf
      ctx.globalAlpha = Math.min(0.5, (zk - 40) / 300);
      ctx.strokeStyle = `rgb(${this.nye ? GOLD : '255,220,180'})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(0, 0, ss * 0.62, ss * 0.4, 0, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
    // spiral contrail
    if (b.trail.length > 2) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      let prev = null;
      const tc = this.nye ? [255, 214, 150] : [255, 190, 140];
      b.trail.forEach((q, i) => {
        const k = i / b.trail.length;
        const tw = Math.sin(b.spin * 0.5 - i * 0.9) * 8 * k;
        const p = proj(q.x, q.y + tw, q.z + tw * 0.5, {});
        if (prev) {
          ctx.strokeStyle = `rgba(${tc[0]},${tc[1]},${tc[2]},${k * 0.65})`;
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
    const s = p.s * (1 + b.z / 600);
    const vh = Math.hypot(b.vx, b.vy);
    let ang, len;
    if (!b.tumbleRate || b.mode === 'air' && !b.tipped && b.tumbleRate === 0) {
      ang = head + b.wobble * Math.sin(b.t * 11);
      len = Math.max(0.55, Math.cos(Math.atan2(Math.abs(b.vz), vh)));
    } else {
      ang = head + b.tumble * 0.25;
      len = Math.max(0.32, Math.abs(Math.cos(b.tumble)));
    }
    const frame = (((Math.floor((b.spin / TAU) * 12) % 12) + 12) % 12);
    ctx.save();
    ctx.translate(p.x, p.y);
    if (b.mode === 'air') {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.4;
      ctx.drawImage(glowSprite(this.nye ? GOLD : '255,220,180', 64), -30 * s, -30 * s, 60 * s, 60 * s);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.rotate(ang);
    ctx.drawImage(this.ballSpr[frame], -19 * s * len, -12 * s, 38 * s * len, 24 * s);
    ctx.restore();
  }

  // Referees on both sidelines, each one signalling to his own side of the table.
  renderRefs(ctx) {
    const d = this.dir;
    for (const r of this.refs) {
      const bob = r.run ? Math.abs(Math.sin(r.ph)) * 3 : 0;
      ctx.save();
      ctx.translate(r.x, r.y - (r.rot ? -bob : bob));
      ctx.rotate(r.rot);
      ctx.globalAlpha = 0.5;
      ctx.drawImage(shadowSprite(), -20, 22, 40, 14);
      ctx.globalAlpha = 1;
      const st = r.st, sig = r.sig;
      const fwd = (r.rot ? -1 : 1) * d; // which way is downfield for this referee's viewers
      let la = -2.75, ra = 2.75;
      if (r.run) { la = -2.75 + Math.sin(r.ph) * 0.5; ra = 2.75 + Math.sin(r.ph) * 0.5; }
      if (sig === 'td') { la = -0.12 + Math.sin(st * 8) * 0.06; ra = 0.12 - Math.sin(st * 8) * 0.06; }
      else if (sig === 'inc') { const k = 0.5 + 0.5 * Math.sin(st * 8); la = -1.6 + k * 3.3; ra = 1.6 - k * 3.3; }
      else if (sig === 'first' || sig === 'turn') { const dir = sig === 'first' ? fwd : -fwd; if (dir > 0) ra = Math.PI / 2; else la = -Math.PI / 2; }
      else if (sig === 'dead' && st < 1.2) ra = 0.15;
      ctx.lineCap = 'round';
      for (const [sxh, a] of [[-11, la], [11, ra]]) {
        const ex = sxh + Math.sin(a) * 27, ey = -19 - Math.cos(a) * 27;
        ctx.strokeStyle = '#111';
        ctx.lineWidth = 8;
        ctx.beginPath(); ctx.moveTo(sxh, -19); ctx.lineTo(ex, ey); ctx.stroke();
        ctx.strokeStyle = '#f2f2f2';
        ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(sxh, -19); ctx.lineTo(sxh + Math.sin(a) * 14, -19 - Math.cos(a) * 14); ctx.stroke();
        ctx.fillStyle = '#e8c4a0';
        ctx.beginPath(); ctx.arc(ex, ey, 4, 0, TAU); ctx.fill();
      }
      ctx.drawImage(this.refSpr, -24, -48, 48, 80);
      ctx.restore();
    }
  }

  renderCrowd(ctx) {
    const stomp = this.beatHop;
    const hands = this.standHands || [];
    ctx.save();
    for (const f of this.fans) {
      let lift = stomp * 0.35;
      for (const w of this.waves) {
        if (w.band !== f.band) continue;
        const r = w.t * 1100, dd = Math.abs(Math.abs(f.x - w.x) - r);
        if (dd < 140) lift = Math.max(lift, (1 - dd / 140) * (1 - w.t / 2));
      }
      const hy = this.hype[(f.away ? 1 : 0) === this.poss ? 'O' : 'D'];
      if (hy > 0.05) lift = Math.max(lift, hy * (0.5 + 0.5 * Math.sin(this.time * 9 + f.ph)));
      for (const h of hands) if ((h.y < this.H / 2) === (f.band === 0) && Math.abs(h.px - f.x) < 110) lift = Math.max(lift, 0.55 * Math.max(h.hover, h.press));
      const idle = Math.sin(this.time * 3 + f.ph) * 0.05;
      const z = (lift + Math.max(0, idle)) * 30;
      const p = proj(f.x, f.y, z);
      const S = 26 * p.s * (1 + lift * 0.3);
      ctx.drawImage(this.fanSprite(f, lift > 0.35), p.x - S / 2, p.y - S / 2, S, S);
      if (lift > 0.25) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = lift * 0.6;
        ctx.drawImage(glowSprite(this.teamRgb(f.away ? 1 : 0), 64), p.x - 22, p.y - 22, 44, 44);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      }
    }
    // the clap: camera-flash sparkle through the stands
    const flash = Math.max(this.clapFlash, this.celebrate ? Math.max(0, 1 - this.celebrate.t / 4) * (Math.random() < 0.5 ? 1 : 0) : 0);
    if (flash > 0.05) {
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < this.fans.length; i += 7) {
        const f = this.fans[(i + Math.floor(this.time * 30)) % this.fans.length];
        ctx.globalAlpha = flash * 0.8;
        ctx.drawImage(glowSprite('255,255,255', 64), f.x - 12, f.y - 12, 24, 24);
      }
    }
    ctx.restore();
  }

  scoreLine() { return `${this.teamAbbr(0)} ${this.score[0]} · ${this.teamAbbr(1)} ${this.score[1]}`; }

  // Score bug: both logos, abbreviations and points, a football by the team with the ball.
  drawScoreBug(ctx, x, y, rot) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.fillStyle = 'rgba(4,8,18,0.55)';
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(-205, -27, 410, 54, 27) : ctx.rect(-205, -27, 410, 54);
    ctx.fill();
    for (const i of [0, 1]) {
      const bx = i ? 100 : -100;
      ctx.fillStyle = `rgb(${this.teamRgb(i)})`;
      ctx.fillRect(bx - 96, -20, 5, 40);
      drawLogo(ctx, this.team[i], bx - 60, 0, 44);
      textAt(ctx, this.teamAbbr(i), bx - 30, 0, 0, { px: 24, weight: 900, color: '#ffffff', align: 'left', halo: 0.6 });
      textAt(ctx, String(this.score[i]), bx + 66, 0, 0, { px: 30, weight: 900, color: `rgb(${this.teamRgb(i)})`, align: 'right', halo: 0.7 });
      if (this.poss === i) {
        ctx.save();
        ctx.translate(bx + 85, 0);
        ctx.drawImage(this.ballSpr[3], -9, -6, 18, 12);
        ctx.restore();
      }
    }
    ctx.restore();
  }

  // Sideline strips (screen space): hint, down & distance, and the score, facing each side.
  renderStrips(ctx) {
    const s = this.stats;
    const score = `TD ${s.td}   INT ${s.int}   ${s.comp}/${s.att}`;
    const togo = this.fdYd >= 100 ? 'GOAL' : String(Math.max(1, Math.round(this.fdYd - this.losYd)));
    const on = this.losYd <= 50 ? `OWN ${Math.round(this.losYd)}` : `OPP ${Math.round(100 - this.losYd)}`;
    let dd = `${ordinal(this.down)} & ${togo}  ·  ${on}`;
    if (this.h2h) dd += `  ·  ${this.overtime ? 'OT' : clockText(this.clock)}`;
    const hints = ['TOUCH THE QB TO SNAP', 'HOVER OVER THE QB TO READ THE D', 'TRACE A ROUTE FROM A RECEIVER', 'CUPS ARE DEFENDERS', 'SLAP THE EDGE TO STOMP', 'HOVER AN END ZONE TO PICK TEAMS'];
    let hint = hints[Math.floor(this.time / 4) % hints.length];
    if (this.state === 'live' && this.playType === 'pass' && this.qbHasBall()) hint = this.aimRec ? 'LIFT TO THROW' : 'HOVER TO AIM · TOUCH TO THROW';
    else if (this.state === 'live' || this.state === 'dead') hint = '';
    const gold = this.nye ? '#ffd88a' : '#ffd2bf';
    [[879, 0, [430, 1290, 1650]], [103, Math.PI, [1490, 630, 270]]].forEach(([y, rot, xs], ti) => {
      const h = this.h2h ? this.h2hHint(ti) : hint;
      if (h) textAt(ctx, h, xs[0], y, rot, { px: this.h2h ? 24 : 28, weight: 900, color: this.h2h ? `rgb(${this.teamRgb(ti)})` : '#ffd2bf', halo: 0.85 });
      textAt(ctx, dd, this.h2h ? xs[1] + (rot ? 110 : -110) : xs[1], y, rot, { px: this.h2h ? 26 : 28, weight: 900, color: gold, halo: 0.85 });
      if (this.kits) this.drawScoreBug(ctx, xs[2], y, rot);
      else textAt(ctx, score, xs[2], y, rot, { px: 26, weight: 900, color: '#ffffff', halo: 0.85 });
    });
  }

  // What the player on this side (team ti) can do right now.
  h2hHint(ti) {
    const role = ti === this.poss ? 'O' : 'D', st = this.state, b = this.ball, c = this.carrier;
    if (st === 'call') return this.pick[role] >= 0 ? 'CALL IN · WAITING FOR THE OTHER SIDE' : `YOU'RE ON ${role === 'O' ? 'OFFENSE' : 'DEFENSE'} · PICK A PLAY`;
    if (st === 'final') return '';
    if (st === 'presnap') return role === 'O' ? `TOUCH THE QB TO SNAP · ${Math.max(0, Math.ceil(this.playClock))}` : 'DRAG YOUR MAN · TAP A DEFENDER TO SWITCH';
    if (st !== 'live') return '';
    if (role === 'O') {
      if (this.qbHasBall() && this.playType === 'pass') return this.aimRec ? 'LIFT TO THROW' : 'TOUCH & DRAG TO AIM · LIFT TO THROW';
      if (c && c.team === 'O' && c !== this.qb) return 'DRAG TO RUN · FLICK = JUKE · CIRCLE = SPIN';
      if (c && c.team === 'D') return 'TACKLE HIM!';
      return '';
    }
    if (b.mode === 'air') return 'TAP THE BALL TO JUMP FOR IT';
    if (c && c.team === 'O' && c !== this.qb) return 'TAP THE RUNNER TO DIVE AT HIM';
    if (c && c.team === 'D') return 'PICKED! DRAG TO RUN IT BACK';
    return 'DRAG YOUR MAN · TAP A DEFENDER TO SWITCH';
  }
}

// --------------------------------------------------------------------------------- helpers

function xOfYd(yd, d) { return d > 0 ? GOAL[0] + yd * YD : GOAL[1] - yd * YD; }
function ydOfX(x, d) { return d > 0 ? (x - GOAL[0]) / YD : (GOAL[1] - x) / YD; }
function clockText(t) { const s = Math.max(0, Math.ceil(t)); return `${(s / 60) | 0}:${String(s % 60).padStart(2, '0')}`; }
function ordinal(n) { return ['1ST', '2ND', '3RD', '4TH'][clamp(n, 1, 4) - 1]; }
function downText(down, togo) { return `${ordinal(down)} & ${Math.max(1, Math.round(togo))}`; }
function hashStr(s) { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
function gauss() { return (Math.random() + Math.random() + Math.random() - 1.5) * 1.15; }

function mkPlayer(x, y, team, role, face, extra) {
  const s = SPEC[role];
  return {
    x, y, hx: x, hy: y, vx: 0, vy: 0, wvx: 0, wvy: 0, heading: face, face, team, role,
    sp: s.sp * rand(0.95, 1.05), ac: s.ac, size: s.size, m: s.m, phase: Math.random() * TAU,
    z: 0, vz: 0, state: 'up', st: 0, roll: 0, rollRate: 0, fallDir: face, lean: 0, speed: 0, look: null,
    engaged: null, stumble: 0, blockT: 0, blockOn: null, tackleCd: 0, jukeCd: 0, juke: 0, spinT: 0, spinA: 0,
    throwAnim: 0, cut: 0, dive: 0, react: 0.2, seed: Math.random() * 10, job: null, swat: 0, stiff: 0, stiffAt: null, diveAt: null, shimmy: 0, ...extra,
  };
}

// Ask a player to run toward (tx, ty) at a fraction of his top speed (easing in within `arrive` px).
function steer(p, tx, ty, frac, arrive = 0) {
  const dx = tx - p.x, dy = ty - p.y, dd = Math.hypot(dx, dy);
  if (dd < 0.5) { p.wvx = 0; p.wvy = 0; return; }
  let sp = p.sp * frac;
  if (arrive && dd < arrive) sp *= dd / arrive;
  p.wvx = (dx / dd) * sp;
  p.wvy = (dy / dd) * sp;
}

// Momentum: velocity chases the wanted velocity with limited acceleration; falls slide and roll.
function integrate(p, dt) {
  if (dt <= 0) return;
  p.st += dt;
  p.stumble = Math.max(0, p.stumble - dt);
  p.blockT = Math.max(0, p.blockT - dt);
  if (p.blockT <= 0) p.blockOn = null;
  p.tackleCd = Math.max(0, p.tackleCd - dt);
  p.juke = Math.max(0, p.juke - dt);
  p.spinT = Math.max(0, p.spinT - dt);
  p.throwAnim = Math.max(0, p.throwAnim - dt);
  p.cut = Math.max(0, p.cut - dt);
  p.dive = Math.max(0, p.dive - dt);
  p.swat = Math.max(0, p.swat - dt);
  p.stiff = Math.max(0, p.stiff - dt);
  if (p.swat <= 0 && p.role !== 'DL') p.handsUp = false;
  if (p.state === 'up') {
    const slow = (p.stumble > 0 ? 0.5 : 1) * (p.blockT > 0 ? 0.35 : 1);
    let dvx = p.wvx * slow - p.vx, dvy = p.wvy * slow - p.vy;
    const m = Math.hypot(dvx, dvy), lim = p.ac * dt * (p.stumble > 0 ? 0.6 : 1);
    if (m > lim) { dvx *= lim / m; dvy *= lim / m; }
    p.vx += dvx; p.vy += dvy;
    const sp = Math.hypot(p.vx, p.vy);
    const lat = sp > 20 ? (p.vx * dvy - p.vy * dvx) / sp / dt : 0;
    p.lean += (clamp(lat / 2600, -0.35, 0.35) - p.lean) * Math.min(1, dt * 10);
    if (p.z > 0 || p.vz > 0) { p.vz -= G * dt; p.z += p.vz * dt; if (p.z <= 0) { p.z = 0; p.vz = 0; } }
  } else if (p.state === 'fall') {
    const f = Math.exp(-2.2 * dt);
    p.vx *= f; p.vy *= f;
    p.vz -= G * dt; p.z += p.vz * dt;
    if (p.z <= 0) { p.z = 0; p.vz = 0; }
    p.roll += p.rollRate * dt;
    p.rollRate *= Math.exp(-3 * dt);
    p.lean *= 0.9;
    if (p.st > 0.55 && p.z === 0) { p.state = 'down'; p.st = 0; p.downFor = rand(0.8, 1.6); p.diveAt = null; }
  } else if (p.state === 'down') {
    const f = Math.exp(-7 * dt);
    p.vx *= f; p.vy *= f;
    if (p.st > p.downFor) { p.state = 'rise'; p.st = 0; }
  } else {
    p.vx = p.vy = 0;
    if (p.st > 0.4) { p.state = 'up'; p.st = 0; p.heading = p.fallDir; p.roll = 0; }
  }
  p.x += p.vx * dt;
  p.y += p.vy * dt;
  const sp = Math.hypot(p.vx, p.vy);
  p.speed = sp;
  if (p.state === 'up') {
    const want = p.look != null ? p.look : sp > 25 ? Math.atan2(p.vy, p.vx) : p.heading;
    p.heading = turn(p.heading, want, dt * (p.look != null ? 7 : 11));
  }
  p.phase += (dt * sp) / 16;
}

// Down he goes: keeps his momentum, hops a little and tumbles.
function knockDown(p, vx, vy, hop, dive = false) {
  if (p.engaged) { if (p.engaged.engaged === p) p.engaged.engaged = null; p.engaged = null; }
  p.state = 'fall';
  p.st = 0;
  p.vx = vx; p.vy = vy;
  p.vz = hop;
  p.fallDir = Math.hypot(vx, vy) > 20 ? Math.atan2(vy, vx) : p.heading;
  p.roll = 0;
  p.rollRate = dive ? rand(-0.8, 0.8) : rand(4, 8) * (Math.random() < 0.5 ? -1 : 1);
  if (dive) p.dive = 0.35;
}

// Where (and when, in ball time) a ball in flight comes down to catching height.
function landOf(b) {
  const zc = 45, disc = b.vz * b.vz + 2 * G * (b.z - zc);
  const t = disc > 0 ? (b.vz + Math.sqrt(disc)) / G : 0;
  return { x: b.x + b.vx * t, y: b.y + b.vy * t, t: b.t + t };
}

function turn(a, b, k) { return a + clamp(angDiff(b, a), -k, k); }
function angDiff(b, a) {
  let d = b - a;
  while (d > Math.PI) d -= TAU;
  while (d < -Math.PI) d += TAU;
  return d;
}

// Thin a traced path to its corners (cuts), at most 8 points.
function simplify(pts) {
  if (pts.length <= 3) return pts;
  const out = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const a = out[out.length - 1], b = pts[i], c = pts[i + 1];
    const a1 = Math.atan2(b[1] - a[1], b[0] - a[0]), a2 = Math.atan2(c[1] - b[1], c[0] - b[0]);
    if (Math.abs(angDiff(a2, a1)) > 0.35) out.push(b);
  }
  out.push(pts[pts.length - 1]);
  while (out.length > 8) out.splice(1 + ((Math.random() * (out.length - 2)) | 0), 1);
  return out;
}

function pathLen(pts) {
  let L = 0;
  for (let k = 1; k < pts.length; k++) L += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
  return L;
}
function alongPath(pts, s) {
  for (let k = 1; k < pts.length; k++) {
    const dx = pts[k][0] - pts[k - 1][0], dy = pts[k][1] - pts[k - 1][1], L = Math.hypot(dx, dy);
    if (s <= L) return [pts[k - 1][0] + (dx * s) / L, pts[k - 1][1] + (dy * s) / L, Math.atan2(dy, dx)];
    s -= L;
  }
  const a = pts[pts.length - 2], b = pts[pts.length - 1];
  return [b[0], b[1], Math.atan2(b[1] - a[1], b[0] - a[0])];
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

// Open (green) / tight (gold) / covered (red) ring at a receiver's feet.
function statusRing(ctx, x, y, col, a, t) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = a * 0.45;
  ctx.drawImage(glowSprite(col, 64), x - 55, y - 55, 110, 110);
  ctx.globalAlpha = a;
  ctx.strokeStyle = `rgba(${col},0.95)`;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(x, y, 42 + Math.sin(t * 6) * 3, 0, TAU);
  ctx.stroke();
  ctx.restore();
}

const _ap = { x: 0, y: 0, s: 1 };
// The flight a throw would take: dots along the real 3D arc (bigger as they climb), its ground
// track, and a landing reticle. Ghosted (pulsing) for hover, solid while aiming.
function drawArc(ctx, scene, x0, y0, tx, ty, k, a, solid, t) {
  const dx = tx - x0, dy = ty - y0, D = Math.hypot(dx, dy);
  const T = scene.flightT(D, k), vz = (42 - 64) / T + (G * T) / 2;
  const col = scene.nye ? GOLD : '255,200,150';
  ctx.save();
  ctx.globalAlpha = a * 0.6;
  ctx.strokeStyle = 'rgba(0,0,0,0.7)';
  ctx.lineWidth = 4;
  ctx.setLineDash([10, 10]);
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(tx, ty); ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = `rgb(${col})`;
  const n = 26;
  for (let i = 1; i < n; i++) {
    const u = i / n, tt = u * T;
    const z = 64 + vz * tt - (G * tt * tt) / 2;
    const p = proj(x0 + dx * u, y0 + dy * u, z, _ap);
    const r = (3 + z / 45) * p.s;
    ctx.globalAlpha = a * (0.35 + 0.6 * u) * (solid ? 1 : 0.55 + 0.45 * Math.sin(t * 8 - i * 0.6));
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, TAU);
    ctx.fill();
  }
  ctx.globalAlpha = a;
  ctx.strokeStyle = `rgba(${solid ? scene.cO : col},0.95)`;
  ctx.lineWidth = solid ? 6 : 4;
  ctx.beginPath();
  ctx.arc(tx, ty, solid ? 44 : 36, 0, TAU);
  if (solid) {
    ctx.moveTo(tx - 64, ty); ctx.lineTo(tx - 26, ty);
    ctx.moveTo(tx + 26, ty); ctx.lineTo(tx + 64, ty);
    ctx.moveTo(tx, ty - 64); ctx.lineTo(tx, ty - 26);
    ctx.moveTo(tx, ty + 26); ctx.lineTo(tx, ty + 64);
  }
  ctx.stroke();
  ctx.restore();
}

// Player bodies, pre-scaled: normal, mirrored (the other stride) and shaded (lying on the turf).
function makeBodySprites(img) {
  const mk = (fn) => { const c = document.createElement('canvas'); c.width = c.height = 128; fn(c.getContext('2d')); return c; };
  return {
    n: mk((g) => g.drawImage(img, 0, 0, 128, 128)),
    m: mk((g) => { g.translate(128, 0); g.scale(-1, 1); g.drawImage(img, 0, 0, 128, 128); }),
    d: mk((g) => { g.drawImage(img, 0, 0, 128, 128); g.globalCompositeOperation = 'source-atop'; g.fillStyle = 'rgba(0,0,0,0.38)'; g.fillRect(0, 0, 128, 128); }),
  };
}

// A referee seen front-on (striped shirt, black trousers, white cap); arms are drawn live.
function makeRefSprite() {
  const c = document.createElement('canvas');
  c.width = 48; c.height = 80;
  const g = c.getContext('2d');
  g.fillStyle = '#111';
  g.fillRect(15, 52, 7, 26);
  g.fillRect(26, 52, 7, 26);
  g.save();
  g.beginPath();
  g.roundRect ? g.roundRect(12, 24, 24, 31, 6) : g.rect(12, 24, 24, 31);
  g.fillStyle = '#f4f4f4';
  g.fill();
  g.clip();
  g.fillStyle = '#111';
  for (let x = 13; x < 36; x += 7) g.fillRect(x, 24, 3.2, 31);
  g.restore();
  g.strokeStyle = '#111';
  g.lineWidth = 1.5;
  g.beginPath();
  g.roundRect ? g.roundRect(12, 24, 24, 31, 6) : g.rect(12, 24, 24, 31);
  g.stroke();
  g.fillStyle = '#d9a77f';
  g.beginPath(); g.arc(24, 14, 8, 0, TAU); g.fill();
  g.fillStyle = '#f8f8f8';
  g.beginPath(); g.arc(24, 12, 8.5, Math.PI, TAU); g.fill();
  g.fillRect(17, 10, 14, 3);
  g.strokeStyle = '#111';
  g.beginPath(); g.arc(24, 12, 8.5, Math.PI, TAU); g.stroke();
  return c;
}

function makeVignette() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  grd.addColorStop(0, 'rgba(0,0,0,0)');
  grd.addColorStop(0.16, 'rgba(0,0,0,0)');
  grd.addColorStop(0.4, 'rgba(0,0,0,0.55)');
  grd.addColorStop(1, 'rgba(0,0,0,0.85)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 256);
  return c;
}

// A football in 12 spin frames (2x resolution): the laces roll around the long axis.
function makeBallSprites() {
  const out = [];
  for (let f = 0; f < 12; f++) {
    const c = document.createElement('canvas');
    c.width = 96;
    c.height = 60;
    const g = c.getContext('2d');
    g.translate(48, 30);
    g.scale(2, 2);
    const roll = (f / 12) * TAU;
    const grd = g.createLinearGradient(0, -12, 0, 12);
    const hi = 0.5 + 0.35 * Math.sin(roll);
    grd.addColorStop(0, '#7a3a14');
    grd.addColorStop(clamp(hi - 0.3, 0, 1), '#a85a26');
    grd.addColorStop(clamp(hi, 0, 1), '#c87a3e');
    grd.addColorStop(clamp(hi + 0.3, 0, 1), '#7a3a14');
    grd.addColorStop(1, '#3e1c06');
    g.fillStyle = grd;
    g.strokeStyle = 'rgba(0,0,0,0.75)';
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(-22, 0);
    g.bezierCurveTo(-14, -13, 14, -13, 22, 0);
    g.bezierCurveTo(14, 13, -14, 13, -22, 0);
    g.fill();
    g.stroke();
    // white stripes near the tips, rolling too
    g.strokeStyle = 'rgba(255,255,255,0.85)';
    g.lineWidth = 2;
    for (const sx of [-12.5, 12.5]) { g.beginPath(); g.ellipse(sx, 0, 1.8, 9, 0, 0, TAU); g.stroke(); }
    const ly = Math.sin(roll) * 8;
    const vis = Math.cos(roll);
    if (vis > -0.3) {
      g.globalAlpha = clamp(vis + 0.3, 0, 1);
      g.strokeStyle = '#ffffff';
      g.lineWidth = 1.8;
      g.beginPath();
      g.moveTo(-7, ly); g.lineTo(7, ly);
      for (let i = -6; i <= 6; i += 3) { g.moveTo(i, ly - 2.4); g.lineTo(i, ly + 2.4); }
      g.stroke();
    }
    out.push(c);
  }
  return out;
}
