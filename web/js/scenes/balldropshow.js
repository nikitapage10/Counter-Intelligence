// BALL DROP SHOW: the last 15 minutes of the year, as one big show around a crystal ball.
// party.js locks the table at 23:45 and switches here after setting app.midnightTarget (ms timestamp
// of midnight); without it, midnight is 15 min after the scene starts. Every phase, camera move and
// card position is computed from Date.now() each frame (never accumulated), so the show stays exact at
// any frame rate, and joining late (or a test that moves app.midnightTarget) lands in the right moment.
//
// THE PICTURE: a small 3D world (balldropshow-ball.js): the aerial photo of a packed city plaza as the
// ground, towers with lit windows round it, thousands of 3D people packed round the plaza (bouncing
// to the room's music, waves, phone lights), moving-head light pools, searchlights, fireworks over
// the plaza, the tall pole standing in the plaza's dark circle with the crystal ball at the top,
// confetti in the air, the guests' photos and notes as cards floating around the ball. A directed
// camera films it. The ball is always in the middle of the table (the camera always looks at it),
// except in the last minute, when the camera holds still and the ball travels along the table.
//
// THE SHOTS (they change every 32 s, with a 3.5 s eased camera flight between them):
//   plunge   straight down the pole onto the ball, slowly turning; the photo ring orbits around it
//   orbit    the camera circles the ball at a 40-55° tilt so the facets, the pole and the plaza
//            below read in depth; halfway it rolls over so the other long side gets it upright
//   lowup    from low among the crowd's lights looking UP at the ball against the sky, the
//            searchlights and fireworks (the pole along the table, so both sides get it)
//   tunnel   looking down the pole while photos and notes stream up past the camera in a spiral
//   flyover  a slow crane sweep over the crowd: people below at one end, sky and beams at the other
//   city     high above the plaza, a glowing street grid with streaks of light running into the ball
// (lowup and flyover need the 3D city; without it the classic four cycle.)
// The camera also creeps closer over the 15 minutes (the ball grows and glitters more), and a ring of
// 15 minute-lights on the plaza (11:45 ... 12:00) fills in as the minutes pass.
// The last minute builds toward midnight, always with the ball and its pole in view (the pole lies
//   along the table; the stretch the ball has already come down glows, with a mark every 2 units):
//   60-40 s  'descent': the calm overview, the whole pole in frame, the ball crossing the table,
//            a slow drift round
//   40-20 s  long blended moves every ~6.5 s: 'track' (low side view travelling down with the ball,
//            city and searchlights behind), 'crane' (over the crowd), back to the overview
//   20-10 s  shorter moves (~3.3 s) pushing closer; the moving heads and searchlights swing round
//            onto the ball; the crowd's hands rise
//   10-3 s   a clearly different angle on every countdown second, cut on the number: low
//            side view (pole diagonal, city behind), up from the crowd against the sky with shells
//            bursting, a three-quarter view, over the crowd's raised hands, steep look-down, the
//            other side, a tight sweep; a punch-in + light flash on every tick. The big number moves
//            off to one end so it never sits on the ball
//   3-0 s    'chase': one continuous push-in following the ball to the bottom, turning to meet the
//            landing close-up exactly at midnight
//   0:00 the ball lands: impact flash, a shockwave across the plaza, the ball bursts into gold sparks
//   that fly out past you, "2027" + HAPPY NEW YEAR, confetti cannons, photo mosaic, notes as
//   lanterns; the ball re-forms with 2027 on its facets. With the 3D city the camera then cranes
//   up into the 'finale' view: the crowd jumping, a barrage of 3D fireworks over their heads (it
//   thins out after a few minutes; a drop in the music sets off a salvo). Without it the plaza falls
//   away to the night-sky picture and the flat fireworks play as before.
//   celebrate after ~20 s: fireworks, confetti, lanterns, a photo / note carousel, until party.js moves
//   on (~00:06).
// MONTAGE (until 23:58, 48 s segments, laid out for both long sides):
//   photos   party photos fly in from the edges on spiral paths into a slowly turning ring around the
//            ball (bobbing, tilting with depth); every 6.5 s one swoops to the front, big, facing one
//            side, then swings over to face the other side, then goes back to the ring
//   notes    the same with guest notes as glowing lantern cards (built-in wishes when there are none)
//   stats    the night in numbers: count-ups, MVP, champions, highlights (app.stats), flying in
//   invite   the guest QR code: "send a photo or a note, it'll be in the show"
//   goodbye  23:58 - 23:59: "GOODBYE 2026" typographic moment
// Taps: glitter bursts (and fireworks after midnight). Cups: sparklers.
// Music: no soundtrack of its own. The room's music (app.music, the mic beat analyser) drives the
// ball's sparkle and strobe, the beams' brightness, the crowd's bounce and raised hands; a drop sets
// off confetti and a firework salvo (not in the last minute). Sound effects only: ticks, chimes,
// booms, the horn and cheer at midnight, soft firework booms. nye-score.js (NyeScore) can still be
// opted into (loadScore).

import { clamp, rand, glowSprite, Sparkles } from '../fx.js';
import { sfx } from '../sfx.js';
import { Confetti, FONT } from './games-common.js';
import { TouchTracker, BeatClock, canvas, TAU } from './colorado-common.js';
import { bothSides, glowText, drawSprite, nextYear } from './midnight.js';
import FireworksScene from './fireworks.js';
import { Stage, CameraRig, distForFrac, PLAZA_R } from './balldropshow-ball.js';
import {
  PANEL_X, SLOT_Y, PW, PH, ease, onSide, env, bigText, plainText, drawPolaroid, drawKenBurns, noteCard,
  lanternSprite, qrCard, WISHES, SAYINGS, shuffle, statCards, drawCard, sideRot,
} from './balldropshow-montage.js';

const GOLDS = ['255,205,90', '255,225,140', '240,240,250', '255,180,60', '255,170,170', '210,215,230'];
const PARTY = ['255,205,90', '255,225,140', '240,240,250', '255,120,170', '120,190,255', '255,180,60'];
const FLAKE = ['#ffd36a', '#fff1c4', '#e9ecf5', '#ffb347', '#ffffff', '#f6c1d0'];
const SEG = 48;            // montage segment length (s)
const SHOW = 900;          // 15 minutes
const TOP = 22;            // the ball's height on the pole before the drop (ball radius = 1; a person is ~0.9)
const POLE_TOP = TOP + 1.4; // the pole runs on above the ball to the crown and its guide light
const FOV = 0.87;
const PHRASE = 32;         // 16 bars of the soundtrack
const CYCLE = ['plunge', 'orbit', 'lowup', 'tunnel', 'flyover', 'city'];
// the last minute, by song time (s = 900 - seconds to midnight)
// one calm shot: a tilted view along the table with the whole pole in frame, so the ball is seen
// sliding all the way down (cuts and orbits here felt too busy)
// [song time, shot, blend-in seconds]. It builds toward midnight: one calm overview, then slow
// blended moves (~6.5 s) between angles that all keep the ball and its pole in view, then shorter
// ones (~3.3 s) pushing closer, then a new angle on every countdown second (cut with the number),
// and a continuous push-in following the ball to the bottom that hands over to the landing close-up.
const FINAL = [
  [840, 'descent', 5],
  [860, 'track', 3], [866.5, 'crane', 3], [873, 'descent', 3],
  [880, 'track', 1.6], [883.3, 'crane', 1.6], [886.6, 'orbitC', 1.6],
  [890, 'sideL', 0], [891, 'lowupC', 0], [892, 'threeQ', 0], [893, 'hands', 0],
  [894, 'overD', 0], [895, 'sideR', 0], [896, 'orbitC', 0],
  [897, 'chase', 0.6],
];
const TITLES = { photos: 'TONIGHT AT THE ISLAND', notes: 'NOTES FROM THE PARTY', stats: 'THE NIGHT IN NUMBERS', invite: 'BE IN THE SHOW', wishes: 'WISHES FOR 2027' };
const SKY = 'bg-balldropsky.jpg';
const PLAZA = { image: 'bg-balldropshow.jpg', fx: 'still', dim: 0.78, snow: 0.04, veil: 0.12, atmos: [0.02, 0.02, 0.06], vignette: 0.55, glow: [1.2, 0.95, 0.7] };
const FEAT = 6.5;          // featured card cycle (s)
// the final-minute camera: look-at height, elevation, distance. The whole pole (crown to plaza) stays
// in frame and the ball travels ~1300 px, about 70 % of the table length, from one end to the other.
const DESC = { tz: 13.0, el: 0.3, dist: 15.6 };

const smooth = (a, b, v) => { const k = clamp((v - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
const wrapA = (a) => { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; };
const lerpA = (a, b, k) => a + wrapA(b - a) * k;
const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

class FireworksEngine extends FireworksScene {
  renderShow() {}
}

let beamSpr = null;
function beamSprite() {
  if (beamSpr) return beamSpr;
  const w = 1024, h = 160, c = canvas(w, h), g = c.getContext('2d');
  for (let i = 0; i < h; i++) {
    const v = (i - h / 2) / (h / 2);
    const a = Math.exp(-v * v * 5);
    const grd = g.createLinearGradient(0, 0, w, 0);
    grd.addColorStop(0, `rgba(255,235,200,${0.9 * a})`);
    grd.addColorStop(0.25, `rgba(255,220,170,${0.45 * a})`);
    grd.addColorStop(1, 'rgba(255,220,170,0)');
    g.fillStyle = grd;
    // the beam widens away from the ball
    g.fillRect(0, i, w, 1);
  }
  // taper toward the source
  g.globalCompositeOperation = 'destination-in';
  g.beginPath();
  g.moveTo(0, h / 2 - 4); g.lineTo(w, 0); g.lineTo(w, h); g.lineTo(0, h / 2 + 4);
  g.closePath();
  g.fill();
  beamSpr = c;
  return c;
}

export default class BallDropShowScene {
  static id = 'balldropshow';
  static touchFx = false; // touch FX layer (touchfx.js) off: precise UI / own touch feedback
  static title = 'Ball Drop Show';
  static kind = 'ambient';
  static cupArt = true;
  static noAutoLeave = true;   // party.js decides when to move on (about 00:06)
  static backdrop = PLAZA;

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.ownSounds = true;
    this.tracker = new TouchTracker(this.W, this.H);
    this.sparkles = new Sparkles();
    this.confetti = new Confetti();
    this.stage = new Stage(this.W, this.H, { lite: app.lite });
    this.cam = new CameraRig(this.W, this.H);
    this.clock = new BeatClock(116);
    this.fw = new FireworksEngine({
      W: app.W, H: app.H,
      get backdrop() { return app.backdrop; },
      get music() { return app.music; },
      cups: { cups: [] },
    });
    this.score = null;
    this.scoreFailed = false;
    this.dead = false;
    // no soundtrack of its own any more: the show follows the room's music (app beat analyser,
    // microphone) and only plays sound effects. loadScore() is kept for a possible opt-in.
    this.reset();
  }

  // the crystal ball renderer (kept under its old name for tooling)
  get ball() { return this.stage; }

  loadScore() {
    import('./nye-score.js').then((m) => {
      if (this.dead || this.score || !m || !m.NyeScore) return;
      try { this.score = new m.NyeScore(this.app); } catch (e) { this.scoreFailed = true; }
    }).catch(() => { this.scoreFailed = true; });
  }


  reset() {
    if (this.score) { try { this.score.stop(); } catch (e) { /* ignore */ } this.score = null; this.loadScore(); }
    this.started = Date.now();
    this.year = nextYear();
    this.time = 0;
    this.rem = SHOW;
    this.segIdx = null;
    this.seg = null;
    this.prevKind = null;
    this.kindN = 0;
    this.lastSec = null;
    this.mid = null;          // midnight state, null before it
    this.flash = 0;
    this.pulse = 0;
    this.beat = 0;
    this.level = 0.4;
    this.extra = null;        // cards for the tunnel outside photo / note segments
    this.flakes = [];
    this.sparks = [];
    this.confetti.p.length = 0;
    this.sparkles.parts.length = 0;
    this.sparkles.rings.length = 0;
    this.fw.reset();
    this.stage.fw3.p.length = 0;
    this.stage.fw3.shells.length = 0;
    this.hype = 0;
    this.fwIn = 4;
    this.ballScr = { x: this.W / 2, y: this.H / 2, r: 150 };
    this.prof = { n: 0, u: 0, r: 0, s: 0, b: 0 };
    if (this.app.backdrop && this.app.backdrop.spec && this.app.backdrop.spec.image === SKY) this.app.backdrop.tweak({ ...PLAZA });
  }

  destroy() {
    this.dead = true;
    if (this.score) { try { this.score.stop(); } catch (e) { /* ignore */ } }
    this.score = null;
  }

  get target() { return this.app.midnightTarget || this.started + SHOW * 1000; }

  get phase() {
    const r = this.rem;
    if (r > 120) return 'montage';
    if (r > 60) return 'goodbye';
    if (r > 0) return 'final';
    if (r > -20) return 'midnight';
    return 'celebrate';
  }

  // ------------------------------------------------------------------ data
  get photos() {
    const n = this.app.net;
    return (n && n.photos) ? n.photos.filter((p) => !p.hidden && !p.gone) : [];
  }

  get notes() {
    const n = this.app.net;
    return (n && n.messages) ? n.messages.filter((m) => !m.hidden && m.text) : [];
  }

  img(p) {
    if (!p) return null;
    if (!p.img && this.app.net && this.app.net.ensureImg) { try { this.app.net.ensureImg(p); } catch (e) { /* ignore */ } }
    return p.img || null;
  }

  qr() {
    const n = this.app.net;
    if (!n || !n.qr || !n.guestUrl) return null;
    try { return n.qr(n.guestUrl); } catch (e) { return null; }
  }

  // ------------------------------------------------------------------ montage segments
  pickKind() {
    const hasPhotos = this.photos.length > 0, cards = statCards(this.app.stats);
    const order = [];
    if (hasPhotos) order.push('photos');
    order.push('notes');
    if (cards.length >= 2) order.push('stats');
    if (hasPhotos) order.push('photos');
    if (this.qr()) order.push('invite');
    let k = order[this.kindN++ % order.length];
    if (k === this.prevKind && order.length > 1) k = order[this.kindN++ % order.length];
    this.prevKind = k;
    return k;
  }


  newSegment(idx) {
    const kind = this.pickKind();
    const seg = { idx, kind, cards: [], ring: false };
    if (kind === 'photos') {
      const pool = shuffle(this.photos.slice(-40));
      const n = Math.min(10, Math.max(6, pool.length));
      for (let i = 0; i < n; i++) seg.cards.push({ kind: 'p', item: pool[i % pool.length], seed: rand(0, 10) });
      seg.ring = true;
    } else if (kind === 'notes') {
      const notes = this.notes;
      let list = notes.length ? shuffle(notes.slice(-30)) : shuffle(WISHES);
      if (notes.length && notes.length < 4) list = list.concat(shuffle(WISHES).slice(0, 4 - notes.length));
      seg.wishes = !notes.length;
      const n = Math.min(8, Math.max(5, list.length));
      for (let i = 0; i < n; i++) seg.cards.push({ kind: 'n', item: list[i % list.length], seed: i });
      seg.ring = true;
    } else {
      if (kind === 'stats') seg.cards2 = statCards(this.app.stats);
      seg.cards = this.extraCards();
    }
    this.seg = seg;
  }

  // photos (or notes / wishes) for the tunnel when no photo / note segment is on
  extraCards() {
    if (this.extra && this.time - this.extra.t < 60) return this.extra.cards;
    const photos = this.photos, cards = [];
    if (photos.length) {
      const pool = shuffle(photos.slice(-40));
      for (let i = 0; i < Math.min(12, Math.max(8, pool.length)); i++) cards.push({ kind: 'p', item: pool[i % pool.length], seed: rand(0, 10) });
    } else {
      const list = this.notes.length ? shuffle(this.notes.slice(-20)) : shuffle(WISHES);
      for (let i = 0; i < Math.min(8, Math.max(6, list.length)); i++) cards.push({ kind: 'n', item: list[i % list.length], seed: i });
    }
    this.extra = { t: this.time, cards };
    return cards;
  }

  // ------------------------------------------------------------------ the camera director
  // song time: 0 at 23:45, 900 at midnight (the soundtrack's clock; its phrases start at 8 + 32 k)
  get songT() { return SHOW - this.rem; }

  // the ball's height on the pole: at the top until 23:59, then it comes down (accelerating)
  ballZ(s = this.songT) {
    if (s < 840) return TOP;
    if (s < 900) return TOP - (TOP - 1) * Math.pow((s - 840) / 60, 1.1);
    return 1;
  }

  // the ball's size (fraction of the table height) in the top-down shots during the montage:
  // creeps up over the 15 minutes as the camera comes down
  montageFrac(s) { return 0.27 + 0.13 * clamp(s / 840, 0, 1); }

  shotAt(s) {
    if (s >= 900) {
      // the landing close-up, then (with the 3D city) a wide finale view: fireworks over the crowd
      if (s < 905 || !this.stage.has3D) return { name: 'land', k: 0, t0: 900, dur: 1e9, blend: 0 };
      return { name: 'finale', k: 0, t0: 905, dur: 1e9, blend: 5, prev: { name: 'land', k: 0, t0: 900 } };
    }
    if (s >= 840) {
      let i = 0;
      while (i + 1 < FINAL.length && FINAL[i + 1][0] <= s) i++;
      const t0 = FINAL[i][0], name = FINAL[i][1];
      const prev = i ? { name: FINAL[i - 1][1], k: 26 + i - 1, t0: FINAL[i - 1][0] } : this.shotAt(839.9);
      return { name, k: 26 + i, t0, dur: (FINAL[i + 1] ? FINAL[i + 1][0] : 900) - t0, blend: FINAL[i][2], prev };
    }
    const k = Math.floor((s - 8) / PHRASE), t0 = 8 + k * PHRASE;
    // the low / crowd shots need the 3D city; without it they fall back to the classic four
    const cyc = this.stage.has3D ? CYCLE : CYCLE.filter((c) => c !== 'lowup' && c !== 'flyover');
    const at = (j) => cyc[((j % cyc.length) + cyc.length) % cyc.length];
    const name = at(k + 1);
    const prev = k >= 0 ? { name: at(k), k: k - 1, t0: t0 - PHRASE } : null;
    return { name, k, t0, dur: PHRASE, blend: 3.5, prev };
  }

  shotParams(name, k, lt, s) {
    const zb = this.ballZ(s);
    const azB = -Math.PI / 2 + 0.035 * s;
    const P = { tx: 0, ty: 0, tz: zb, dist: 10, el: Math.PI / 2, az: azB, roll: 0, fov: FOV, city: 0 };
    const fm = this.montageFrac(s);
    const sec = Math.ceil(900 - s), push = s >= 840 && s < 900 ? Math.exp(-(sec - (900 - s)) * 6) : 0;
    const azF = -Math.PI / 2 + 0.035 * 840 + 0.02 * (s - 840);   // the final minute's slow reference turn
    switch (name) {
      case 'plunge':
        P.dist = distForFrac(fm * (0.93 + 0.07 * smooth(0, 1, lt / PHRASE)), FOV);
        break;
      case 'orbit': {
        const dir = k % 2 ? -1 : 1, side0 = ((k >> 1) % 2 + 2) % 2;
        P.az = azB + dir * 0.16 * lt;
        P.roll = side0 * Math.PI + dir * Math.PI * smooth(0.42, 0.62, lt / PHRASE);
        P.el = 0.92 - 0.14 * Math.sin(Math.PI * clamp(lt / PHRASE, 0, 1));
        P.dist = (8.2 - 1.8 * clamp(s / 840, 0, 1)) - 0.9 * lt / PHRASE;
        break;
      }
      case 'tunnel':
        P.dist = distForFrac(s >= 840 ? 0.26 : 0.2, 0.95);
        P.fov = 0.95;
        P.az = azB + (s >= 840 ? 0.6 : 0.22) * lt;
        break;
      case 'city':
        P.el = 1.1 + 0.06 * Math.sin(lt * 0.2);
        P.dist = 17 - 3 * lt / PHRASE;
        P.az = azB + 0.05 * lt;
        P.roll = (k % 2) * Math.PI;
        P.city = 1;
        break;
      case 'descent': {
        // the overview: look at a point mid-pole so the whole pole (crown to plaza) stays in frame;
        // the pole lies along the table's length (roll a quarter turn) so both long sides see the
        // ball travel right across the table; a slow drift round and a gentle push-in
        const u = clamp((s - 840) / 60, 0, 1);
        P.tz = DESC.tz - 0.6 * u;
        P.el = DESC.el + 0.05 * u + 0.04 * Math.sin((s - 840) * 0.12);
        P.az = -Math.PI / 2 + 0.035 * 840 + 0.045 * (s - 840);
        P.roll = Math.PI / 2;
        P.dist = DESC.dist - 0.6 * Math.pow(u, 1.3) - 0.2 * push;
        break;
      }
      case 'lowup': {
        // from down among the crowd's lights looking UP at the ball against the night sky, the
        // searchlights and the fireworks; the pole lies along the table so both sides get it
        const u = clamp(lt / PHRASE, 0, 1);
        P.el = -0.45 + 0.12 * Math.sin(Math.PI * u);
        P.dist = 14.5 - 2.5 * u;
        P.az = azB + 0.06 * lt;
        P.roll = (k % 2 ? -1 : 1) * Math.PI / 2;
        P.fov = 0.95;
        break;
      }
      case 'flyover': {
        // a long, slow crane sweep over the crowd: the people below on one end of the table, the sky
        // and the beams on the other, the ball in the middle
        const u = clamp(lt / PHRASE, 0, 1), dir = k % 2 ? -1 : 1;
        P.el = 0.5 - 0.24 * Math.sin(Math.PI * u);
        P.dist = 24 - 5 * u;
        P.az = azB + dir * 1.5 * (u - 0.5);
        P.roll = dir * Math.PI / 2;
        break;
      }
      case 'finale': {
        // after the landing: a crane view over the plaza, the crowd jumping below, fireworks
        // bursting over their heads round the re-formed ball
        const m = s - 905;
        P.tz = 1.2;
        P.el = 0.72 + 0.05 * Math.sin(m * 0.05);
        P.dist = 12.5 + 0.6 * Math.sin(m * 0.031);
        P.fov = 0.8;     // a touch longer lens, the camera no closer to the crowd
        P.az = -Math.PI / 2 + 0.035 * 900 + 0.25 + 0.025 * m;
        P.roll = Math.PI / 2;
        break;
      }
      // ---- the final minute's build-up (all keep the ball centred, the pole along the table) ----
      // c: how far into the build (0 at 40 s to go, 1 at 3 s): the camera creeps closer
      case 'track': {
        // a low side view travelling down with the ball, the city and searchlights behind
        const c = smooth(860, 897, s), dist = 12.5 - 5 * c;
        P.dist = dist;
        P.el = Math.max(0.06 + 0.04 * Math.sin(lt * 0.5), Math.asin(clamp((6 - zb) / dist, -0.9, 0.9)));
        P.az = azF + 0.9 + 0.05 * lt;
        P.roll = Math.PI / 2 - 0.25;
        P.fov = 0.9;
        break;
      }
      case 'crane': {
        // high over the crowd looking down across them at the ball on its pole
        const c = smooth(860, 897, s);
        P.el = 0.78 - 0.06 * Math.sin(lt * 0.3);
        P.dist = 14 - 6 * c - 0.15 * lt;
        P.az = azF - 0.8 - 0.06 * lt;
        P.roll = Math.PI / 2 + 0.25;
        break;
      }
      case 'orbitC': {
        // close, circling the ball (in the last seconds a tighter, faster sweep)
        const c = smooth(880, 897, s), last = s >= 896 ? 1 : 0;
        P.el = 0.38 - 0.12 * last;
        P.dist = 9 - 2.5 * c - 0.8 * last;
        P.az = azF + 2.2 + (0.28 + 0.5 * last) * lt + 1.2 * last;
        P.roll = Math.PI / 2 - 0.15 - 0.3 * last;
        break;
      }
      // ---- the last 10 s: a clearly different angle on every countdown second; each keeps the ball
      // big and centred and tilts the pole a different way (it still runs along the table, not across)
      case 'sideL': case 'sideR': {
        // low, from the side, just above the ball: the pole runs diagonally, the city and the
        // searchlights behind
        const R = name === 'sideR' ? 1 : -1;
        P.dist = 7 - 0.6 * R;
        P.el = 0.07 + 0.05 * (R + 1) + 0.03 * lt;
        P.az = azF + (R > 0 ? -2.6 : 0.9) + 0.12 * R * lt;
        P.roll = R > 0 ? -Math.PI / 2 + 0.5 : Math.PI / 2 - 0.55;
        P.fov = 0.9;
        break;
      }
      case 'lowupC': {
        // from down among the crowd looking up at the ball against the sky (shells burst behind it)
        const dist = 6.8;
        P.dist = dist;
        P.el = Math.max(-0.6, Math.asin(clamp((1.5 - zb) / dist, -0.9, 0.9)));
        P.az = azF - 2.0 - 0.15 * lt;
        P.roll = Math.PI / 2 + 0.45;
        P.fov = 1.0;
        break;
      }
      case 'threeQ': {
        // a three-quarter view from above one side, the plaza and the crowd round the base of the pole
        P.el = 0.62;
        P.dist = 6.6;
        P.az = azF + 2.6 + 0.3 * lt;
        P.roll = -Math.PI / 2 + 0.15;
        break;
      }
      case 'hands': {
        // over the heads at the edge of the crowd, their raised hands in the foreground
        const dist = 8.6;
        P.dist = dist;
        P.el = Math.asin(clamp((1.7 - zb) / dist, -0.9, 0.9));
        P.az = azF - 0.6 + 0.1 * lt;
        P.roll = -Math.PI / 2 - 0.4;
        P.fov = 0.98;
        break;
      }
      case 'overD': {
        // high and steep, looking down past the ball onto the packed plaza
        P.el = 1.08;
        P.dist = 7.2;
        P.az = azF + 0.3 + 0.25 * lt;
        P.roll = Math.PI / 2 + 0.65;
        break;
      }
      case 'chase': {
        // the last 3 s: one continuous push-in, rising to look straight down and turning to meet
        // the landing close-up exactly at midnight
        const u = clamp(lt / 3, 0, 1), e = ease.inOut(u);
        const landAz = -Math.PI / 2 + 0.035 * 900;
        P.el = 0.45 + (Math.PI / 2 - 0.45) * e;
        P.dist = distForFrac(0.45 + 0.55 * Math.pow(u, 1.6), FOV);
        P.az = lerpA(azF + 1.4, landAz, e);
        P.roll = (Math.PI / 2) * (1 - e);
        break;
      }
      case 'land': {
        const m = s - 900;
        const f = m < 0.12 ? 1 + 0.12 * smooth(0, 0.12, m) : 1.12 + (0.45 - 1.12) * ease.out((m - 0.12) / 2.2);
        P.dist = distForFrac(f, FOV);
        P.az = -Math.PI / 2 + 0.035 * 900 + 0.05 * Math.min(m, 4) + 0.01 * Math.max(0, m - 4);
        break;
      }
      default: break;
    }
    // the last 20 s: a small punch-in on every countdown tick (harder in the last 10) and a slight
    // breath with the room's beat; a touch of shake on the last ticks
    if (s >= 880 && s < 900 && name !== 'descent') {
      const hard = smooth(888, 891, s);
      P.dist *= 1 - (0.03 + 0.05 * hard) * push - 0.015 * this.beat;
      if (hard > 0 && name !== 'chase') {
        const sh = 0.04 * push * hard;
        P.tx += (hash(sec * 3.1) - 0.5) * sh;
        P.ty += (hash(sec * 7.7) - 0.5) * sh;
      }
    }
    return P;
  }

  // the camera for song time s: the current shot, blended in from the previous one
  direct(s) {
    const sh = this.shotAt(s);
    let P = this.shotParams(sh.name, sh.k, s - sh.t0, s);
    const w = { [sh.name]: 1 };
    if (sh.prev && sh.blend > 0 && s - sh.t0 < sh.blend) {
      const e = ease.inOut((s - sh.t0) / sh.blend);
      const Q = this.shotParams(sh.prev.name, sh.prev.k, s - sh.prev.t0, s);
      P = {
        tx: Q.tx + (P.tx - Q.tx) * e, ty: Q.ty + (P.ty - Q.ty) * e, tz: Q.tz + (P.tz - Q.tz) * e,
        dist: Q.dist + (P.dist - Q.dist) * e, el: Q.el + (P.el - Q.el) * e,
        az: lerpA(Q.az, P.az, e), roll: lerpA(Q.roll, P.roll, e), fov: Q.fov + (P.fov - Q.fov) * e,
        city: Q.city + (P.city - Q.city) * e,
      };
      w[sh.name] = e;
      w[sh.prev.name] = (w[sh.prev.name] || 0) + 1 - e;
    }
    // without the 3D ground the backdrop picture can't move: stay top-down, only the ball grows
    if (!this.stage.hasGround) {
      P = this.shotParams(sh.name === 'land' ? 'land' : 'plunge', 0, s % PHRASE, s);
      if (s >= 840 && s < 900) P.dist = distForFrac(0.4 + 0.6 * Math.pow((s - 840) / 60, 1.6), FOV);
      P.az = -Math.PI / 2;
      P.roll = 0;
      P.city = 0;
      this.shotW = { plunge: 1 };
    } else this.shotW = w;
    this.shot = sh;
    this.camP = P;
    this.cam.set(P);
  }

  // ------------------------------------------------------------------ update
  update(dt, field) {
    const t0 = performance.now();
    const { W, H } = this;
    this.time += dt;
    const now = Date.now();
    this.rem = (this.target - now) / 1000;
    const rem = this.rem, phase = this.phase;

    // soundtrack
    let beat = 0, level = 0.4, drop = false, onBeat = false;
    if (this.score) {
      const ts = performance.now();
      try { this.score.update(this.target - now); beat = this.score.beat || 0; level = this.score.level ?? 0.4; } catch (e) { /* keep the show going */ }
      this.prof.s += performance.now() - ts;
    } else {
      const b = this.clock.update(dt, this.app.music);
      beat = clamp(b.bass * 1.6, 0, 1);
      level = b.level ?? 0.4;
      drop = !!b.drop;
      onBeat = !!b.onBeat;
    }
    this.beat = beat;
    this.level = level;
    this.onBeat = onBeat;
    // a drop in the room's music: the crowd goes up, confetti, a salvo over the plaza
    this.hype = Math.max(0, (this.hype || 0) - dt * 0.12);
    if (drop && !(rem > 0 && rem < 60)) this.onDrop();

    // re-armed (a test moved midnight back into the future)
    if (rem > 0 && this.mid) {
      this.mid = null;
      this.sparks.length = 0;
      this.confetti.p.length = 0;
      this.fw.reset();
      this.stage.fw3.p.length = 0;
      this.stage.fw3.shells.length = 0;
      if (this.app.backdrop && this.app.backdrop.spec && this.app.backdrop.spec.image === SKY) this.app.backdrop.tweak({ ...PLAZA });
    }

    // montage segment bookkeeping
    if (phase === 'montage') {
      const idx = Math.floor((rem - 120) / SEG);
      if (idx !== this.segIdx) { this.segIdx = idx; this.newSegment(idx); }
      this.segT = SEG - ((rem - 120) - idx * SEG);
      if (this.seg) for (const c of this.seg.cards) if (c.kind === 'p') this.img(c.item);
    } else {
      this.segIdx = null;
      this.seg = null;
    }

    // seconds: ticks + flashes
    const sec = Math.ceil(rem);
    if (sec !== this.lastSec && rem > 0) {
      if (this.lastSec !== null) this.onSecond(sec);
      this.lastSec = sec;
    }
    if (rem <= 0 && !this.mid) this.midnight(-rem);

    this.flash = Math.max(0, this.flash - dt * (this.mid ? 0.7 : 2.5));
    this.pulse = Math.max(0, this.pulse - dt * 2.5);

    // the camera
    this.direct(this.songT);

    // ball programs: glitter and brightness creep up through the 15 minutes
    const pr = clamp(this.songT / 840, 0, 1);
    const k = this.seg ? this.seg.kind : null;
    const w = { gold: 1, rainbow: 0, ripple: 0, text: 0, bright: 0.9 + 0.25 * pr, glint: 0.7 + 0.5 * pr, spin: 0.25 + 0.15 * pr, strobe: beat * (0.15 + 0.2 * pr) };
    if (phase === 'montage') {
      if (k === 'stats') { w.gold = 0.3; w.rainbow = 0.8; }
      else if (k === 'notes') { w.gold = 0.4; w.ripple = 0.9; }
      else if (k === 'invite') { w.gold = 0.6; w.ripple = 0.4; }
    } else if (phase === 'goodbye') {
      w.text = 0.15 + 0.25 * clamp((120 - rem) / 60, 0, 1);
    } else if (phase === 'final') {
      const u = clamp((60 - rem) / 60, 0, 1);
      w.text = 0.4 + 0.6 * clamp((60 - rem) / 50, 0, 1);
      w.spin = 0.4 + u * 1.6;
      w.glint = 1.2 + 1.3 * u;
      w.bright = 1.05 + 0.1 * u - 0.25 * clamp((12 - rem) / 6, 0, 1);
      w.strobe = Math.max(beat * 0.3, this.pulse * (rem < 10 ? 0.6 : 0.3));
    } else {
      const m = this.mid ? this.mid.t : 0;
      const cyc = Math.floor(m / 9) % 3;
      w.text = m < 25 || cyc === 0 ? 1 : 0.15;
      w.rainbow = m < 4 ? 0 : cyc === 1 ? 1 : 0.4;
      w.ripple = cyc === 2 ? 1 : 0;
      w.gold = 0.5;
      w.spin = 0.5;
      w.bright = 0.9;
      w.glint = 1.2;
      w.strobe = Math.max(beat * 0.3, this.flash * 0.35, m < 0.15 ? 1 : 0);
    }
    w.glint += beat * 0.5;
    w.beat = beat;
    w.level = level;
    w.ballZ = this.ballZ();
    w.calm = phase === 'final' ? 1 - smooth(860, 880, this.songT) : 0;
    w.focus = phase === 'final' ? smooth(880, 892, this.songT) : 0;
    w.pulse = phase === 'final' && rem < 20 ? this.pulse : 0;
    w.lights = 1;
    this.stage.update(dt, w);
    this.updateFireworks3D(dt);

    this.updateFlakes(dt);

    // touches
    const tracked = this.tracker.update(dt, field.touches);
    for (const t of tracked) {
      if (t.down) {
        if (this.mid) {
          this.fw.launch(t.x, t.y, { vol: 0.5 });
          this.confetti.burst(t.x, t.y, 50, 600, PARTY);
          sfx.play('pop', { x: t.x / W, vol: 0.45, pitch: rand(0.9, 1.2) });
        } else {
          for (let n = 0; n < 2; n++) this.sparkles.burst(t.x, t.y, { count: 14, color: GOLDS[(Math.random() * GOLDS.length) | 0], speed: 360, life: 1.1, size: 24 });
          this.sparkles.ring(t.x, t.y, { color: '255,225,160', radius: 130, life: 0.6, width: 6 });
          sfx.play('sparkle', { x: t.x / W, vol: 0.35, pitch: rand(0.9, 1.3) });
        }
      } else if (Math.random() < dt * 10 && this.sparkles.parts.length < 380) {
        this.sparkles.burst(t.x, t.y, { count: 3, color: GOLDS[(Math.random() * 3) | 0], speed: 150, life: 0.8, size: 18 });
      }
    }
    // cups are sparklers
    for (const c of this.app.cups.cups) {
      if (this.sparkles.parts.length > 420) break;
      if (Math.random() < dt * 40) this.sparkles.burst(c.x * W, c.y * H, { count: 3, color: Math.random() < 0.7 ? '255,215,140' : '255,255,255', speed: 520, life: 0.5, size: 18, gravity: 0 });
    }
    this.sparkles.update(dt);

    if (this.mid) this.updateMidnight(dt);
    this.updateSparks(dt);
    this.confetti.update(dt);
    const cap = this.app.lite ? 500 : 900;
    if (this.confetti.p.length > cap) this.confetti.p.splice(0, this.confetti.p.length - cap);
    this.prof.u += performance.now() - t0;
  }

  // ------------------------------------------------------------------ 3D fireworks over the plaza
  // During the montage: an occasional shell (more often in the low shot that looks up at the sky),
  // a salvo when the room's music drops. The final minute stays calm (a few, softer). At midnight
  // the big finale: a salvo, then a steady barrage that thins out. Taps after midnight still fire
  // the 2D fireworks right where you touch.
  updateFireworks3D(dt) {
    const st = this.stage;
    if (!st.has3D) return;
    const fw = st.fw3;
    if (!fw.onBurst) {
      fw.onBurst = (sh) => {
        const now = this.time;
        if (now - (this._boomT || 0) < 0.12) return;
        this._boomT = now;
        const p = this.cam.project(sh.x, sh.y, sh.z, this._pfw || (this._pfw = {}));
        const x = clamp(p.x / this.W, 0, 1);
        const big = !!this.mid && this.mid.t < 40;
        sfx.play('boom', { x, vol: (big ? 0.32 : 0.14) * (0.7 + 0.3 * sh.size), pitch: rand(0.75, 1.15) });
        if (sh.type === 'willow' || sh.type === 'strobe') setTimeout(() => { if (!this.dead) sfx.play(sh.type === 'willow' ? 'sparkle' : 'fire', { x, vol: big ? 0.2 : 0.08 }); }, 500);
      };
    }
    const rem = this.rem, m = this.mid ? this.mid.t : -1;
    this.fwIn = (this.fwIn ?? 4) - dt;
    if (this.fwIn > 0) return;
    const lowW = (this.shotW && this.shotW.lowup) || 0;
    if (m >= 0) {
      if (m < 0.3) return;
      fw.launch({ size: m < 30 ? 1.25 : 1, at: Math.random() < 0.6 ? this.fwBehind() : null });
      if (m < 25 && Math.random() < 0.5) fw.launch({ delay: 0.25, at: this.fwBehind() });
      this.fwIn = m < 25 ? rand(0.35, 0.8) : m < 120 ? rand(0.9, 2.2) : rand(2, 4.5);
      if (this.app.lite) this.fwIn *= 1.6;
    } else if (rem > 60) {
      fw.launch({ at: lowW > 0.3 || Math.random() < 0.4 ? this.fwBehind() : null });
      this.fwIn = lowW > 0.3 ? rand(1.5, 3.5) : rand(5, 11);
    } else if (rem > 12) {
      fw.launch({ size: 0.8, at: this.fwBehind() });
      this.fwIn = rand(5, 8);
    } else {
      // the last seconds: shells behind the ball when the camera looks up at it against the sky
      const upW = (this.shotW && this.shotW.lowupC) || 0;
      if (upW > 0.3) { fw.launch({ size: 0.9, at: this.fwBehind() }); this.fwIn = rand(0.25, 0.45); } else this.fwIn = 0.2;
    }
  }

  // a burst point beyond the ball as the camera sees it (so it frames the ball, not hides it)
  fwBehind() {
    const e = this.cam.eye, zb = this.ballZ();
    let dx = -e[0], dy = -e[1];
    const l = Math.hypot(dx, dy);
    if (l < 2) { const a = rand(0, TAU); dx = Math.cos(a); dy = Math.sin(a); } else { dx /= l; dy /= l; }
    const a = Math.atan2(dy, dx) + rand(-0.9, 0.9);
    // after midnight the camera is low: keep the bursts over the crowd, in front of the buildings
    if (this.mid) { const r = rand(5, 15); return [Math.cos(a) * r, Math.sin(a) * r, rand(8, 18)]; }
    // a camera looking down: burst below it, round the ball, over the crowd
    if (this.cam.f[2] < -0.75) { const r = rand(7, 20), b = rand(0, TAU); return [Math.cos(b) * r, Math.sin(b) * r, rand(6, Math.max(8, Math.min(zb, e[2] - 8)))]; }
    const r = rand(10, 26);
    return [Math.cos(a) * r, Math.sin(a) * r, clamp(zb + rand(-6, 9), 10, 34)];
  }

  onDrop() {
    this.hype = 1;
    const { W, H } = this, { x, y } = this.ballScr;
    this.confetti.burst(x, y, this.app.lite ? 60 : 120, 900, PARTY);
    for (const [cx, cy] of [[0.2, 0.3], [0.8, 0.7]]) this.confetti.burst(cx * W, cy * H, this.app.lite ? 25 : 50, 600, PARTY);
    if (this.stage.has3D) this.stage.fw3.salvo(this.mid ? 7 : 4, 1.2, 1.1);
  }

  // ------------------------------------------------------------------ confetti in the air (3D)
  // Flakes drift toward the camera (and a little down), so the camera seems to fly forward through
  // them: they appear small near the ball and stream outward past the edges, faster as midnight nears.
  updateFlakes(dt) {
    const cam = this.cam, W = this.W, H = this.H;
    const n = this.mid && this.mid.t > 3 ? 0 : (this.app.lite ? 45 : 85);
    const rem = this.rem;
    const speed = rem > 60 ? 0.7 + 1.4 * this.beat : rem > 10 ? 2.2 + 2.5 * (60 - rem) / 50 + 2 * this.beat : 6 + 4 * this.beat;
    const bd = Math.hypot(cam.eye[0], cam.eye[1], cam.eye[2] - this.ballZ());
    const pc = this._pf || (this._pf = {});
    const spawn = (q, any) => {
      const d = any ? rand(0.6, bd * 1.25) : rand(bd * 0.7, bd * 1.3);
      const p = cam.unproject(rand(-0.1, 1.1) * W, rand(-0.1, 1.1) * H, d);
      q.x = p[0]; q.y = p[1]; q.z = p[2];
      q.c = FLAKE[(Math.random() * FLAKE.length) | 0];
      q.ph = rand(0, TAU); q.vr = rand(-6, 6); q.rot = rand(0, TAU); q.sz = rand(0.05, 0.1);
      return q;
    };
    while (this.flakes.length < n) this.flakes.push(spawn({}, true));
    if (this.flakes.length > n) this.flakes.length = n;
    const f = cam.f;
    for (const q of this.flakes) {
      q.x -= f[0] * speed * dt; q.y -= f[1] * speed * dt; q.z -= f[2] * speed * dt + 0.25 * dt;
      q.x += Math.sin(q.ph) * 0.25 * dt; q.y += Math.cos(q.ph * 0.7) * 0.25 * dt;
      q.ph += dt * 2.2; q.rot += q.vr * dt;
      cam.project(q.x, q.y, q.z, pc);
      if (pc.d < 0.5 || pc.x < -W * 0.25 || pc.x > W * 1.25 || pc.y < -H * 0.3 || pc.y > H * 1.3 || pc.d > bd * 1.6) spawn(q, false);
    }
  }

  renderFlakes(ctx, near) {
    const cam = this.cam, bd = this.ballDepth, pc = this._pf2 || (this._pf2 = {});
    ctx.save();
    for (const q of this.flakes) {
      cam.project(q.x, q.y, q.z, pc);
      if (pc.d <= 0.3 || (pc.d < bd) !== near) continue;
      const s = Math.min(70, q.sz * pc.k);
      if (s < 1.2) continue;
      ctx.globalAlpha = clamp((pc.d - 0.3) * 2, 0, 0.9);
      ctx.fillStyle = q.c;
      const face = Math.cos(q.ph * 2), af = Math.abs(face);
      const c = Math.cos(q.rot), sn = Math.sin(q.rot), fl = 0.3 + 0.7 * af;
      ctx.setTransform(c, sn, -sn * fl, c * fl, pc.x, pc.y);
      ctx.fillRect(-s / 2, -s / 4, s, s / 2);
      // a flake turned away is in shade; one that turns flat to the lights flashes
      if (af < 0.6) {
        ctx.globalAlpha *= 0.55 * (1 - af / 0.6);
        ctx.fillStyle = '#05040c';
        ctx.fillRect(-s / 2, -s / 4, s, s / 2);
      } else if (af > 0.93) {
        const g = (af - 0.93) / 0.07;
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.9 * g * (0.6 + 0.4 * this.beat);
        ctx.fillStyle = '#fff6e0';
        ctx.fillRect(-s / 2, -s / 4, s, s / 2);
        ctx.globalCompositeOperation = 'source-over';
      }
    }
    ctx.restore();
  }

  // midnight: the ball bursts into gold sparks that fly out in 3D (many come right past the camera)
  burstSparks() {
    const n = this.app.lite ? 90 : 170, z = this.ballZ(900);
    for (let i = 0; i < n; i++) {
      const u = rand(-0.2, 1), a = rand(0, TAU), r = Math.sqrt(1 - u * u), v = rand(4, 15);
      this.sparks.push({ x: 0, y: 0, z, vx: Math.cos(a) * r * v, vy: Math.sin(a) * r * v, vz: u * v * 0.8 + rand(0, 3), life: rand(1.4, 2.6), t: 0, c: GOLDS[(Math.random() * 4) | 0] });
    }
  }

  updateSparks(dt) {
    if (!this.sparks.length) return;
    const drag = Math.exp(-1.6 * dt);
    for (const p of this.sparks) {
      p.t += dt;
      p.vx *= drag; p.vy *= drag; p.vz = p.vz * drag - 2.5 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    }
    this.sparks = this.sparks.filter((p) => p.t < p.life);
  }

  renderSparks(ctx) {
    if (!this.sparks.length) return;
    const cam = this.cam, pc = {};
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const p of this.sparks) {
      cam.project(p.x, p.y, p.z, pc);
      if (pc.d < 0.2) continue;
      const s = Math.min(90, 0.3 * pc.k);
      ctx.globalAlpha = clamp(1 - p.t / p.life, 0, 1) * 0.8;
      ctx.drawImage(glowSprite(p.c, 32), pc.x - s / 2, pc.y - s / 2, s, s);
    }
    ctx.restore();
  }

  onSecond(sec) {
    const { x: bx, y: by } = this.ballScr;
    if (sec <= 10) {
      this.flash = 0.35 + (10 - sec) * 0.025;
      this.pulse = 1;
      // one ring from the ball per tick; with the 3D camera moving it is thin and faint (it mustn't
      // swamp the ball and the view)
      if (this.stage.has3D) this.sparkles.ring(bx, by, { color: '150,120,70', radius: 420, life: 0.6, width: 5 });
      else this.sparkles.ring(bx, by, { color: '255,215,140', radius: 560, life: 0.8, width: 18 });
      this.app.backdrop?.splash(0.5, 0.5, 1.2, 6);
      if (!this.score) { sfx.play('boom', { vol: 0.45 + (10 - sec) * 0.04, pitch: 0.55 + (10 - sec) * 0.05 }); sfx.play('tick', { vol: 0.9, pitch: 0.8 }); }
    } else if (sec <= 60) {
      this.pulse = 0.6;
      if (sec % 5 === 0) this.sparkles.ring(bx, by, { color: '255,225,160', radius: 380, life: 0.7, width: 8 });
      if (!this.score) sfx.play('tick', { vol: 0.25 + (60 - sec) / 120, pitch: 1.3 });
    } else if (sec % 60 === 0) {
      // every minute: a chime and a ring from the ball
      this.pulse = 1;
      this.sparkles.ring(bx, by, { color: '255,225,160', radius: 480, life: 1.3, width: 12 });
      if (!this.score) sfx.play('chime', { vol: 0.45 });
    }
  }

  // ------------------------------------------------------------------ midnight
  midnight(late) {
    const { W, H } = this;
    const big = late < 4;
    this.mid = { t: late, lanternIn: 0.8, showIn: big ? 0.7 : 0, cannonIn: big ? 7 : 2, salvoIn: big ? 25 : 10, carIn: 0, lanterns: [], burst: [], tiles: [], mosaic: null, noteI: 0 };
    this.app.backdrop?.tweak({ image: SKY, fx: 'still', dim: 0.95, veil: 0.05 });
    // photos: up to 14 fly out of the ball, then the mosaic rains in
    const photos = this.photos;
    if (photos.length) {
      const pick = shuffle(photos.slice(-60));
      for (let i = 0; i < Math.min(14, pick.length * 2); i++) {
        const a = (i / Math.min(14, pick.length * 2)) * TAU + rand(-0.2, 0.2);
        this.mid.burst.push({ item: pick[i % pick.length], a, d: rand(520, 900), spin: rand(-3, 3), side: Math.sin(a) < 0 ? 1 : 0, delay: 0.35 + i * 0.05 });
      }
      const cols = 10, rows = 6, tw = W / cols, th = H / rows;
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const x = (c + 0.5) * tw, y = (r + 0.5) * th;
        const d = Math.hypot(x - W / 2, (y - H / 2) * 1.6);
        this.mid.tiles.push({ x, y, w: tw - 6, h: th - 6, item: pick[(r * 7 + c * 3 + ((r * c) % 5)) % pick.length], side: r < rows / 2 ? 1 : 0, delay: 2.2 + d * 0.0026 + rand(0, 0.4), seed: rand(0, 10) });
      }
    }
    this.mid.notes = this.notes.length ? shuffle(this.notes.slice(-40)) : [];
    if (big) {
      this.flash = 1;
      this.burstSparks();
      for (const [cx, cy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) this.cannon(cx, cy, 150);
      this.confetti.burst(W / 2, H / 2, 200, 1300, PARTY);
      this.fw.finaleSalvo();
      if (this.stage.has3D) { this.stage.fw3.salvo(this.app.lite ? 8 : 14, 2.2, 1.3); this.fwIn = 2.4; }
      for (let k = 0; k < 3; k++) this.sparkles.ring(W / 2, H / 2, { color: k ? '255,230,170' : '255,255,255', radius: 700 + k * 300, life: 1 + k * 0.4, width: 26 - k * 6 });
      this.app.backdrop?.splash(0.5, 0.5, 2.5, 12);
      if (!this.score) {
        sfx.play('boom', { vol: 1, pitch: 0.55 });
        sfx.play('horn', { vol: 0.9 });
        sfx.play('cheer', { vol: 0.9 });
        setTimeout(() => sfx.play('win', { vol: 0.8 }), 350);
      } else {
        sfx.play('boom', { vol: 0.7, pitch: 0.5 });
      }
    }
    const key = this.target;
    if (this.app.stats && this.app._bdsHighlight !== key) {
      this.app._bdsHighlight = key;
      try { this.app.stats.event('highlight', { game: 'balldropshow', text: 'Dropped the ball at midnight together' }); } catch (e) { /* ignore */ }
    }
  }

  cannon(cx, cy, n) {
    const { W, H } = this;
    const x = cx ? W - 30 : 30, y = cy ? H - 30 : 30;
    const a0 = Math.atan2(H / 2 - y, W / 2 - x);
    for (let k = 0; k < n; k++) {
      const a = a0 + rand(-0.5, 0.5), v = rand(500, 1600);
      this.confetti.p.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, rot: rand(0, TAU), vr: rand(-12, 12), z: rand(0.6, 1.4),
        w: rand(12, 22), h: rand(6, 11), c: PARTY[(Math.random() * PARTY.length) | 0], life: rand(3, 5.5), ph: rand(0, TAU) });
    }
    sfx.play('pop', { x: x / W, vol: 0.7, pitch: 0.7 });
    sfx.play('whoosh', { x: x / W, vol: 0.35 });
  }

  updateMidnight(dt) {
    const { W, H } = this, m = this.mid;
    m.t = -this.rem;
    this.fw.idle = 0;
    this.fw.update(dt, { touches: [], hovers: [] });
    m.showIn -= dt;
    if (m.showIn <= 0) {
      const n = Math.random() < 0.3 ? 2 : 1;
      for (let k = 0; k < n; k++) {
        // keep bursts away from the text bands a little: mostly left/right of centre
        const x = Math.random() < 0.5 ? rand(160, 760) : rand(1160, W - 160);
        this.fw.launch(x, rand(150, H - 150), { vol: 0.3, delay: k * 0.3 });
      }
      // with the 3D fireworks over the plaza the flat ones are only a sprinkle (taps still fire them)
      m.showIn = (m.t < 25 ? rand(0.4, 0.9) : rand(1.0, 2.4)) * (this.app.lite ? 1.7 : 1) * (this.stage.has3D ? 3 : 1);
    }
    m.cannonIn -= dt;
    if (m.cannonIn <= 0) { this.cannon(Math.random() < 0.5 ? 0 : 1, Math.random() < 0.5 ? 0 : 1, 90); m.cannonIn = rand(7, 12); }
    m.salvoIn -= dt;
    if (m.salvoIn <= 0) { this.fw.finaleSalvo(); m.salvoIn = rand(40, 60); }
    // lanterns float up (they grow as they rise toward you), carrying notes when there are any
    m.lanternIn -= dt;
    if (m.lanternIn <= 0 && m.lanterns.length < 14) {
      const note = m.notes.length && Math.random() < 0.55 ? m.notes[m.noteI++ % m.notes.length] : null;
      const side = Math.random() < 0.5 ? 0 : 1;
      const x = Math.random() < 0.5 ? rand(150, 700) : rand(1220, W - 150);
      m.lanterns.push({ x, y: rand(200, H - 200), vx: rand(-14, 14), vy: rand(-10, 10), t: 0, life: note ? 10 : rand(7, 11), note, side, s0: note ? 0.42 : rand(0.4, 0.8), ph: rand(0, TAU) });
      m.lanternIn = m.t < 20 ? rand(0.35, 0.8) : rand(1.0, 2.0);
    }
    for (const l of m.lanterns) { l.t += dt; l.x += l.vx * dt; l.y += l.vy * dt; }
    m.lanterns = m.lanterns.filter((l) => l.t < l.life);
    for (const s of m.tiles) this.img(s.item);
  }

  onEvent(name, e) {
    if (name === 'cupAdded') {
      const x = (e.x ?? 0.5) * this.W, y = (e.y ?? 0.5) * this.H;
      if (this.mid) { this.confetti.burst(x, y, 70, 650, PARTY); sfx.play('pop', { x: e.x, vol: 0.5 }); }
      else this.sparkles.burst(x, y, { count: 30, color: '255,205,90', speed: 260 });
      sfx.play('clink', { x: e.x, vol: 0.55 });
    }
  }

  // ------------------------------------------------------------------ cards in 3D
  // Every card on screen this frame: [{ card, x, y, rot, h, a, d, kb }], plus the featured one.
  layoutCards() {
    const out = [];
    const s = this.songT, cam = this.cam, zb = this.ballZ(s), W = this.W, H = this.H;
    const wT = (this.shotW && this.shotW.tunnel) || 0;
    const seg = this.seg;
    const pc = {};
    // the ring is laid out along the table's axes as the camera sees them (wide, flat ellipse)
    const az = this.camP.az, s0 = [-Math.sin(az), Math.cos(az)], d0 = [-Math.cos(az), -Math.sin(az)];
    const fm = this.montageFrac(s), ry = 0.75 / fm, rx = ry * 1.45, ch = 0.36 / fm;
    const camH = cam.eye[2];
    const beat = this.beat;
    this.feature = null;
    // ring (photo / note segments)
    if (seg && seg.ring && wT < 0.999 && this.phase === 'montage') {
      const t = this.segT, n = seg.cards.length;
      const feat = this.featureState(t, n);
      for (let i = 0; i < n; i++) {
        const kin = clamp((t - 0.2 - i * 0.16) / 1.7, 0, 1), e = ease.out(kin);
        const kout = clamp((t - (SEG - 2.3) - i * 0.1) / 1.5, 0, 1), eo = kout * kout;
        const a = (i / n) * TAU + 0.11 * t + (1 - e) * 2.4 - eo * 1.6;
        const m = (1 + (1 - e) * 2.4) * (1 + eo * 2.2);
        const bob = 0.16 * ry * Math.sin(t * 1.3 + i * 1.7) + 0.05 * ry * beat;
        const z = zb + bob + ((1 - e) * 0.45 + eo * 0.4) * (camH - zb);
        const card = seg.cards[i];
        const lx = Math.cos(a) * rx * m, ly = Math.sin(a) * ry * m;
        cam.project(s0[0] * lx + d0[0] * ly, s0[1] * lx + d0[1] * ly, z, pc);
        if (pc.d < 0.3) continue;
        const h = Math.min(card.kind === 'n' ? 240 : 430, ch * pc.k * (card.kind === 'n' ? 0.6 : 1));
        let alpha = clamp(kin * 2.5, 0, 1) * (1 - kout) * (1 - wT);
        const rot = sideRot(pc.x, pc.y, W, H) + 0.08 * Math.sin(t * 0.9 + i * 2.1) + (1 - e) * 1.8 * (i % 2 ? 1 : -1);
        const item = { card, x: pc.x, y: pc.y, rot, h, a: alpha, d: pc.d, kb: clamp(t / SEG, 0, 1) };
        if (feat && feat.i === i) { this.feature = this.featurePose(feat, item, card); alpha = 0; item.a = 0; }
        if (alpha > 0.01) out.push(item);
      }
    }
    // tunnel: cards stream up the pole past the camera in a spiral
    if (wT > 0.001) {
      const cards = seg ? seg.cards : this.extraCards();
      const n = cards.length, N = Math.max(8, n), fast = s >= 840;
      const zLow = zb + 1.3, zHigh = camH - 0.6;
      for (let i = 0; i < N; i++) {
        const p = ((i / N + s * (fast ? 0.16 : 0.085)) % 1 + 1) % 1;
        const a = i * 2.39996 + p * 2.5 + s * 0.1;
        const r = 2.3;
        const lx = Math.cos(a) * r * 1.3, ly = Math.sin(a) * r;
        const z = zLow + p * (zHigh - zLow);
        cam.project(s0[0] * lx + d0[0] * ly, s0[1] * lx + d0[1] * ly, z, pc);
        if (pc.d < 0.3) continue;
        const h = (cards[i % n].kind === 'n' ? 0.6 : 0.95) * pc.k;
        const alpha = smooth(0, 0.15, p) * (1 - smooth(0.72, 0.92, p)) * (1 - smooth(500, 900, h)) * wT;
        if (alpha <= 0.01) continue;
        out.push({ card: cards[i % n], x: pc.x, y: pc.y, rot: sideRot(pc.x, pc.y, W, H, 140) + 0.3 * Math.sin(p * 6 + i), h: Math.min(900, h), a: alpha, d: pc.d, kb: p });
      }
    }
    return out;
  }

  // which ring card is featured now, and where it is in its 6.5 s cycle
  featureState(t, n) {
    const ft = t - 2.6;
    if (ft < 0 || t > SEG - 2.8 || !n) return null;
    const j = Math.floor(ft / FEAT), lf = ft - j * FEAT;
    if (2.6 + (j + 1) * FEAT > SEG - 2.4) return null;   // only whole cycles
    return { i: (j * 3 + 1) % n, lf, side: j % 2, dir: (j >> 1) % 2 ? -1 : 1 };
  }

  // The featured card: swoops from the ring to the front facing one long side, holds, swings round
  // to face the other side, holds, goes back to its place in the ring.
  featurePose(f, ring, card) {
    const { W, H } = this;
    // the two spots are point-symmetric about the table centre: the same place as seen from each
    // long side, beside the ball (not over it, and clear of the menu pill at the edge centre)
    const FH = card.kind === 'p' ? 390 : 230, dx = card.kind === 'p' ? 330 : 420, dy = card.kind === 'p' ? 190 : 215;
    const bot = { x: W / 2 - dx, y: H / 2 + dy }, top = { x: W / 2 + dx, y: H / 2 - dy };
    const A = f.side ? { ...top, r: Math.PI * f.dir } : { ...bot, r: 0 };
    const B = f.side ? { ...bot, r: 2 * Math.PI * f.dir } : { ...top, r: Math.PI * f.dir };
    const lf = f.lf, bob = Math.sin(this.time * 1.7) * 6, pulse = 1 + 0.035 * this.beat;
    const r0 = ring.rot;
    let x, y, rot, h;
    if (lf < 1.1) {
      const k = ease.inOut(lf / 1.1);
      const cx = (ring.x + A.x) / 2 + (ring.x < W / 2 ? -200 : 200), cy = (ring.y + A.y) / 2 + (A.y > H / 2 ? 160 : -160);
      x = (1 - k) * (1 - k) * ring.x + 2 * k * (1 - k) * cx + k * k * A.x;
      y = (1 - k) * (1 - k) * ring.y + 2 * k * (1 - k) * cy + k * k * A.y;
      rot = r0 + wrapA(A.r - r0) * k; h = ring.h + (FH - ring.h) * k;
    } else if (lf < 3.0) {
      x = A.x; y = A.y + bob; rot = A.r + 0.03 * Math.sin(this.time); h = FH * pulse;
    } else if (lf < 4.1) {
      const k = ease.inOut((lf - 3.0) / 1.1);
      // swoops across the ball toward you (bigger in the middle), turning round for the other side
      const b = Math.sin(Math.PI * k);
      x = A.x + (B.x - A.x) * k + f.dir * 120 * b; y = A.y + (B.y - A.y) * k;
      rot = A.r + (B.r - A.r) * k; h = FH * (1 + 0.18 * b);
    } else if (lf < 5.6) {
      x = B.x; y = B.y - bob; rot = B.r + 0.03 * Math.sin(this.time); h = FH * pulse;
    } else {
      const k = ease.inOut((lf - 5.6) / 0.9);
      x = B.x + (ring.x - B.x) * k; y = B.y + (ring.y - B.y) * k;
      rot = B.r + wrapA(r0 - B.r) * k; h = FH + (ring.h - FH) * k;
    }
    return { card, x, y, rot, h, a: 1, kb: clamp(lf / FEAT, 0, 1) };
  }

  drawCards(ctx, list) {
    for (const c of list) {
      if (c.card.kind === 'p') this.img(c.card.item);
      drawCard(ctx, c.card, c.x, c.y, c.rot, c.h, c.a, c.kb);
    }
  }

  // ------------------------------------------------------------------ render
  render(ctx) {
    const t0 = performance.now();
    const { W, H } = this;
    const phase = this.phase, rem = this.rem;
    const s = this.songT, zb = this.ballZ(s), m = this.mid ? this.mid.t : -1;
    if (!this.camP) this.direct(s);
    ctx.save();

    // the world: plaza + pole (fades to the night sky after the landing)
    // with the 3D city the world stays after midnight (the finale is filmed in it); without it the
    // plaza falls away to the night-sky picture as before
    const has3D = this.stage.has3D;
    const groundA = m < 0 || has3D ? 1 : 1 - smooth(1.3, 3.5, m);
    const shock = m >= 0 && m < 2.2 ? { r: 1 + 30 * ease.out(m / 2.2), a: 1.6 * (1 - m / 2.2) } : { r: 0, a: 0 };
    const city = (this.camP && this.camP.city) || 0;
    const tw = performance.now();
    const drew = this.stage.drawWorld(ctx, this.cam, {
      pool: clamp(zb / 6, 0.25, 1), ballZ: zb, poleTop: POLE_TOP, trail: phase === 'final' ? 1 : 0, city, shock: shock.r, shockA: shock.a, beat: this.beat, alpha: groundA,
      dim: (0.78 + 0.08 * this.level + 0.12 * city) * (m > 4 ? 0.8 : 1), crowd: this.crowdState(), lite: this.app.lite, amb: m > 4 ? 0.65 : 0.75,
    });
    this.prof.w = (this.prof.w || 0) + performance.now() - tw;
    if (!drew && !this.mid) {
      const dark = phase === 'final' ? 0.18 + 0.27 * clamp((60 - rem) / 60, 0, 1) : 0.08;
      ctx.fillStyle = `rgba(2,2,10,${dark})`;
      ctx.fillRect(0, 0, W, H);
    }
    if (!this.mid) this.renderDial(ctx);

    if (this.mid) this.renderMosaic(ctx);
    // where the ball is on screen this frame
    const bp = this.cam.project(0, 0, zb, {});
    this.ballDepth = bp.d;
    this.renderBeams(ctx, bp.x, bp.y);
    if (this.mid) { this.fw.render(ctx); ctx.setTransform(1, 0, 0, 1, 0, 0); }

    const cards = this.mid ? [] : this.layoutCards();
    const far = cards.filter((c) => c.d >= bp.d), near = cards.filter((c) => c.d < bp.d);
    far.sort((a, b) => b.d - a.d);
    near.sort((a, b) => b.d - a.d);
    this.drawCards(ctx, far);
    this.renderFlakes(ctx, false);

    // the ball (bursts at midnight, re-forms with 2027 on its facets)
    let ba = 1, bs = 1;
    if (m >= 0) {
      if (m < 0.15) bs = 1 + 0.25 * smooth(0, 0.15, m);
      else if (m < 0.7) { bs = 1.25 + 0.4 * (m - 0.15); ba = 1 - smooth(0.15, 0.7, m); }
      else { ba = smooth(2.2, 3.4, m); bs = 0.7 + 0.3 * ease.back(clamp((m - 2.2) / 1.2, 0, 1)); }
      // in the wide finale view the re-formed ball grows a little so "2027" on its facets reads
      if (this.stage.has3D) bs *= 1 + 0.4 * smooth(4, 9, m);
    }
    const glow = 0.7 + this.level * 0.4 + this.beat * 0.35 + this.pulse * 0.3 + (this.mid ? 0.2 : 0) + 0.25 * clamp(s / 840, 0, 1);
    const tb = performance.now();
    this.ballScr = this.stage.drawBall(ctx, this.cam, 0, 0, zb, { glow, alpha: ba, scale: bs, haloRGB: this.mid ? '255,225,170' : '255,200,110' });
    this._lastBall = this.ballScr;
    this.prof.b += performance.now() - tb;

    this.renderSparks(ctx);
    this.drawCards(ctx, near);
    this.renderFlakes(ctx, true);
    if (this.feature) {
      const f = this.feature;
      ctx.save();
      ctx.globalAlpha = 0.5;
      const gs = f.h * 2.2;
      ctx.drawImage(glowSprite('0,0,6', 64), f.x - gs / 2, f.y - gs / 2, gs, gs);
      ctx.restore();
      this.drawCards(ctx, [f]);
    }

    if (phase === 'montage') this.renderMontage(ctx);
    else if (phase === 'goodbye') this.renderGoodbye(ctx);
    else if (phase === 'final') this.renderFinal(ctx);
    else this.renderCelebrate(ctx);

    this.confetti.render(ctx);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.sparkles.render(ctx);
    // sparkler cores on the cups
    if (this.app.cups.cups.length) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const c of this.app.cups.cups) {
        const sz = 90 + 30 * Math.random();
        ctx.globalAlpha = 0.75;
        ctx.drawImage(glowSprite('255,230,170', 64), c.x * W - sz / 2, c.y * H - sz / 2, sz, sz);
      }
      ctx.restore();
    }
    this.renderCorners(ctx);

    if (this.flash > 0) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(255,225,170,${this.flash * (this.mid ? 0.6 : 0.28)})`;
      ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.restore();
    this.prof.r += performance.now() - t0;
    this.prof.n++;
  }

  // what the 3D crowd is doing: a wave running round the ring now and then, hands going up with
  // the music (more after a drop), everyone's arms up in the last seconds, jumping at midnight
  crowdState() {
    const rem = this.rem, m = this.mid ? this.mid.t : -1, t = this.time;
    const c = this._crowd || (this._crowd = { wave: 0, waveA: 0, jump: 0, hands: 0.3 });
    c.waveA = t * 0.85;
    if (m >= 0) {
      c.jump = m < 25 ? 1 : 0.3 + 0.7 * (1 - smooth(25, 60, m));
      c.wave = 0.6;
      c.hands = 0.7;
    } else if (rem < 60) {
      c.jump = rem < 10 ? 0.12 * (10 - rem) / 10 : 0;
      c.wave = rem < 10 ? 0 : 0.7;
      c.hands = 0.25 + 0.4 * this.level + (rem < 20 ? 0.035 * (20 - rem) : 0);
    } else {
      c.jump = 0.15 * (this.hype || 0);
      c.wave = smooth(0.2, 0.6, Math.sin(t * 0.05 + 1.2)) * 0.9;
      c.hands = 0.12 + 0.5 * this.level + 0.5 * (this.hype || 0);
    }
    return c;
  }

  renderBeams(ctx, cx, cy) {
    const t = this.time;
    const big = clamp(260 / Math.max(1, this.ballScr.r), 0.35, 1);   // a near ball: fewer beams
    const spr = beamSprite();
    const n = this.mid ? 6 : 4;
    // with the 3D rig the real beams do this job: the flat rays stay a faint glow (they read as hard
    // wedges when the camera is close to the ball in the last seconds)
    const has3D = this.stage.has3D, fin = this.rem > 0 && this.rem < 60;
    const tame = this.mid ? 1 : has3D ? (fin ? 0.15 : 0.45) : 1;
    const amp = ((this.mid ? 0.16 : 0.08) + this.level * 0.06 + this.beat * 0.08 + this.pulse * 0.06) * (1 - 0.6 * ((this.camP && this.camP.city) || 0)) * big * tame;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + t * (i % 2 ? -0.11 : 0.15) + Math.sin(t * 0.3 + i) * 0.4;
      const len = 1150 + 150 * Math.sin(t * 0.5 + i * 2);
      ctx.globalAlpha = amp * (0.6 + 0.4 * Math.sin(t * 0.9 + i * 1.7));
      ctx.setTransform(Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), cx, cy);
      ctx.drawImage(spr, 0, -110, len, 220);
    }
    ctx.restore();
  }

  // The 15-minute timeline: a ring of 15 minute-lights on the plaza round the pole (11:45 at the top,
  // clockwise to 12:00), filling in as the minutes pass; the current minute blinks; a bright dot
  // runs round with the seconds. Drawn on the ground, so it moves with the camera.
  renderDial(ctx) {
    const rem = this.rem;
    const fade = rem > 60 ? 1 : clamp((rem - 55) / 5, 0, 1);
    if (fade <= 0) return;
    const done = clamp((SHOW - rem) / 60, 0, 15), cam = this.cam, R = PLAZA_R + 0.3, pc = {};
    // (a camera too close to / behind the ring can't draw it)
    for (let i = 0; i < 8; i++) { cam.project(R * Math.sin(i * 0.785), R * Math.cos(i * 0.785), 0.02, pc); if (pc.d < 1) return; }
    const a0 = (15 / 180) * Math.PI, span = TAU - 2 * a0, segA = span / 15;
    const pt = (a, r = R) => cam.project(r * Math.sin(a), r * Math.cos(a), 0.02, pc);
    const path = (from, to) => {
      ctx.beginPath();
      for (let i = 0; i <= 6; i++) { const p = pt(from + (to - from) * (i / 6)); if (i) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); }
    };
    const k0 = pt(0).k, lw = Math.max(3, 0.17 * k0);
    ctx.save();
    ctx.lineCap = 'round';
    for (let j = 0; j < 15; j++) {
      const s0 = a0 + j * segA + segA * 0.08, s1 = a0 + (j + 1) * segA - segA * 0.08;
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 0.65 * fade;
      ctx.strokeStyle = 'rgba(10,8,20,0.8)';
      ctx.lineWidth = lw * 1.8;
      path(s0, s1); ctx.stroke();
      ctx.strokeStyle = 'rgba(150,140,175,0.55)';
      ctx.lineWidth = lw * 0.6;
      ctx.stroke();
      const lit = clamp(done - j, 0, 1);
      if (lit > 0) {
        const cur = lit < 1, blink = cur ? 0.6 + 0.4 * Math.sin(this.time * 6) : 1;
        const e = s0 + (s1 - s0) * lit;
        path(s0, e);
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.35 * fade * blink;
        ctx.strokeStyle = 'rgb(255,170,60)';
        ctx.lineWidth = lw * 3.2;
        ctx.stroke();
        ctx.globalAlpha = fade * blink;
        ctx.strokeStyle = cur ? '#fff2cc' : '#ffc95e';
        ctx.lineWidth = lw;
        ctx.stroke();
      }
    }
    // the seconds runner
    const ar = a0 + span * clamp(done / 15, 0, 1) + (this.time % 1) * 0;
    const p = pt(ar), sz = lw * (5 + 3 * this.beat);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = fade;
    ctx.drawImage(glowSprite('255,240,200', 64), p.x - sz / 2, p.y - sz / 2, sz, sz);
    ctx.restore();
    // labels just outside the ring, each turned toward the nearer long side
    const px = clamp(0.36 * k0, 20, 34);
    for (const [j, txt] of [[0, '11:45'], [5, '11:50'], [10, '11:55'], [15, '12:00']]) {
      const a = a0 + j * segA + (j === 0 ? 0.12 : j === 15 ? -0.12 : 0);
      const q = pt(a, R + 0.75);
      const on = done >= j;
      ctx.save();
      ctx.translate(q.x, q.y);
      ctx.rotate(sideRot(q.x, q.y, this.W, this.H, 160));
      plainText(ctx, txt, 0, 0, px, { color: on ? '#ffe2a0' : '#c9c4d8', alpha: (on ? 0.95 : 0.7) * fade, weight: 800 });
      ctx.restore();
    }
  }

  // 2027 IN MM:SS (bottom-left of each side) and the segment title (bottom-right)
  renderCorners(ctx) {
    const { W, H } = this;
    const rem = this.rem;
    let left = '', right = '';
    if (rem > 0) {
      const s = Math.ceil(rem);
      left = `${this.year} IN ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
      if (this.phase === 'montage' && this.seg) right = (this.seg.kind === 'notes' && this.seg.wishes) ? TITLES.wishes : TITLES[this.seg.kind];
      else if (this.phase === 'goodbye') right = 'LAST MINUTES OF 2026';
    } else {
      left = `HAPPY ${this.year}!`;
      right = 'TAP FOR FIREWORKS';
    }
    if (this.phase === 'final' && rem <= 10) return;
    const segA = this.phase === 'montage' ? env(this.segT, 0, SEG, 1, 0.8) : 1;
    const slide = this.phase === 'montage' ? (1 - ease.out(clamp(this.segT / 0.9, 0, 1))) * 60 : 0;
    bothSides(ctx, W, H, () => {
      bigText(ctx, left, W / 2 - 600, H - 52, 40, { align: 'center', bed: false });
      if (right) plainText(ctx, right, W / 2 + 600 + slide, H - 52, 30, { color: '#ffe7b8', alpha: 0.9 * segA, weight: 800 });
    });
  }

  // ------------------------------------------------------------------ montage (2D overlays)
  renderMontage(ctx) {
    const seg = this.seg;
    if (!seg) return;
    const t = this.segT;
    if (seg.kind === 'stats') this.renderStats(ctx, seg, t);
    else if (seg.kind === 'invite') this.renderInvite(ctx, t, env(t, 0.3, SEG - 0.3, 1, 1));
  }

  // stat cards fly up from the table edge, settle with a little overshoot, bob on the beat, then
  // lift off and fade while the next one comes in
  renderStats(ctx, seg, t) {
    const { W, H } = this;
    const cards = seg.cards2 || [], per = 8;
    if (!cards.length) return;
    const beat = this.beat;
    bothSides(ctx, W, H, () => {
      for (let p = 0; p < 2; p++) {
        const off = 0.5 + p * 0.7;
        if (t < off) continue;
        const j = Math.floor((t - off) / per), lt = (t - off) - j * per;
        const end = Math.min(per - 0.2, SEG - 0.6 - (off + j * per));
        if (end <= 0.5) continue;
        const kin = clamp(lt / 0.9, 0, 1), kout = clamp((lt - (end - 0.8)) / 0.8, 0, 1);
        const a = clamp(kin * 2, 0, 1) * (1 - kout);
        if (a <= 0.01) continue;
        const card = cards[(j * 2 + p) % cards.length];
        const x0 = PANEL_X[p], y0 = SLOT_Y - 30;
        const x = x0 + (1 - ease.out(kin)) * (p ? 220 : -220) + 6 * Math.sin(this.time * 0.8 + p * 2);
        const y = y0 + (1 - ease.back(kin)) * 220 - kout * 90 + 7 * Math.sin(this.time * 1.4 + p);
        const rot = (1 - ease.out(kin)) * (p ? 0.5 : -0.5) + kout * (p ? -0.2 : 0.2) + 0.025 * Math.sin(this.time + p);
        const pop = (0.9 + 0.1 * ease.back(kin)) * (1 + 0.05 * beat) * (1 + kout * 0.3);
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rot);
        if (card.n !== undefined) {
          const k = ease.out(lt / 2.2);
          const v = card.n * k;
          const txt = card.fmt ? card.fmt(v) : Math.round(v).toLocaleString();
          bigText(ctx, txt, 0, 0, 128 * pop, { alpha: a });
        } else if (card.text) {
          let px = 84;
          ctx.font = `900 ${px}px ${FONT}`;
          while (ctx.measureText(card.text).width > 560 && px > 40) { px -= 4; ctx.font = `900 ${px}px ${FONT}`; }
          bigText(ctx, card.text, 0, 0, px * pop, { alpha: a, top: '#ffffff', bottom: '#ffd27a' });
        } else if (card.quote) {
          const spr = noteCard({ id: 'hl' + card.quote, text: card.quote, name: 'tonight' });
          drawSprite(ctx, spr, 0, 20, Math.min(1, 560 / spr.width) * pop, a);
          ctx.restore();
          continue;
        }
        plainText(ctx, card.label, 0, 98, 34, { color: '#ffe7b8', alpha: a * clamp((lt - 0.4) / 0.5, 0, 1), weight: 800 });
        ctx.restore();
      }
    });
  }

  renderInvite(ctx, t, a) {
    const { W, H } = this;
    const qr = this.qr();
    const card = qrCard(qr, 'SCAN ME');
    const lines = ['SEND A PHOTO', 'OR A NOTE', 'IT’LL BE IN THE', 'MIDNIGHT SHOW'];
    const kout = clamp((t - (SEG - 1.2)) / 1.0, 0, 1);
    bothSides(ctx, W, H, () => {
      if (qr) {
        const kin = clamp((t - 0.2) / 1.2, 0, 1);
        ctx.save();
        ctx.translate(PANEL_X[0] - (1 - ease.out(kin)) * 380, SLOT_Y - 20 + 8 * Math.sin(this.time * 1.2) - kout * 80);
        ctx.rotate(-0.05 + 0.04 * Math.sin(this.time * 0.9) - (1 - ease.back(kin)) * 0.9);
        const sc = 0.82 * (0.9 + 0.1 * ease.back(kin)) * (1 + 0.04 * this.beat);
        ctx.globalAlpha = a * 0.6 * (1 - kout);
        ctx.drawImage(glowSprite('255,200,120', 64), -card.width * sc, -card.height * sc, card.width * sc * 2, card.height * sc * 2);
        drawSprite(ctx, card, 0, 0, sc, a * kin * (1 - kout));
        ctx.restore();
      }
      lines.forEach((l, i) => {
        const k = ease.out(clamp((t - 0.6 - i * 0.25) / 0.7, 0, 1));
        const x = PANEL_X[1] + (1 - k) * 260 + 5 * Math.sin(this.time * 1.1 + i);
        const al = a * k * (1 - kout);
        if (i < 2) bigText(ctx, l, x, SLOT_Y - 110 + i * 70 - kout * 50, 60 * (1 + 0.04 * this.beat), { alpha: al, bed: i === 0 });
        else plainText(ctx, l, x, SLOT_Y + 40 + (i - 2) * 44 - kout * 50, 36, { color: '#ffe7b8', alpha: al });
      });
    });
  }

  // ------------------------------------------------------------------ goodbye 2026 (23:58 - 23:59)
  renderGoodbye(ctx) {
    const { W, H } = this;
    const t = 120 - this.rem;   // 0 .. 60
    const old = String(this.year - 1);
    const a = env(t, 0, 60, 1.2, 1.5);
    const bye = glowText('GOODBYE', 92, { top: '#ffffff', bottom: '#ffd890', glow: 'rgba(255,200,120,0.6)' });
    const say = SAYINGS[Math.floor(t / 7) % SAYINGS.length];
    const sk = ((t % 7) / 7);
    bothSides(ctx, W, H, () => {
      // letters of the year drop in one by one
      const cx = W / 2 + 230, y = SLOT_Y + 10;
      drawSprite(ctx, bye, W / 2 - 250, y, 0.9 + 0.1 * ease.back(t / 1.2), a);
      const digits = old.split('');
      ctx.font = `900 150px ${FONT}`;
      const adv = ctx.measureText('0').width * 1.0;
      digits.forEach((d, i) => {
        const k = clamp((t - 0.4 - i * 0.25) / 0.7, 0, 1);
        const spr = glowText(d, 150);
        const glint = 0.5 + 0.5 * Math.sin(this.time * 2 + i);
        drawSprite(ctx, spr, cx + (i - 1.5) * adv, y - (1 - ease.out(k)) * 120, 1.4 - 0.4 * ease.back(k), a * k * (0.85 + 0.15 * glint));
      });
      plainText(ctx, say, PANEL_X[0] - 60, SLOT_Y - 150, 34, { color: '#ffe7b8', alpha: a * env(sk, 0, 1, 0.15, 0.15) * 0.95 });
      plainText(ctx, say, PANEL_X[1] + 60, SLOT_Y - 150, 34, { color: '#ffe7b8', alpha: a * env(sk, 0, 1, 0.15, 0.15) * 0.95 });
    });
  }

  // ------------------------------------------------------------------ the last minute
  renderFinal(ctx) {
    const { W, H } = this;
    const rem = Math.max(0, this.rem), sec = Math.ceil(rem);
    const k = clamp(sec - rem, 0, 1);   // 0 → 1 through this second
    if (sec > 10) {
      const num = glowText(String(sec), 190, { weight: 800 });
      const lab1 = glowText('SECONDS', 46, { top: '#ffffff', bottom: '#ffe2a8', glow: 'rgba(255,200,120,0.6)' });
      const lab2 = glowText(`TO ${this.year}`, 46, { top: '#ffffff', bottom: '#ffe2a8', glow: 'rgba(255,200,120,0.6)' });
      const s = k < 0.1 ? 1.12 - k * 1.2 : 1;
      bothSides(ctx, W, H, () => {
        drawSprite(ctx, num, W / 2, SLOT_Y + 30, s);
        drawSprite(ctx, lab1, W / 2 - 330, SLOT_Y + 30, 1, 0.9);
        drawSprite(ctx, lab2, W / 2 + 330, SLOT_Y + 30, 1, 0.9);
      });
    } else {
      const num = glowText(String(sec), 310, { glow: 'rgba(255,190,80,0.9)', weight: 800 });
      const s = k < 0.12 ? 1.35 - (k / 0.12) * 0.35 : 1 - (k - 0.12) * 0.1;
      const a = k > 0.86 ? (1 - k) / 0.14 : 1;
      const shout = glowText(`${sec}!`, 72, { top: '#ffffff', bottom: '#ffd0d8', glow: 'rgba(255,120,160,0.8)' });
      const shake = (1 - k) * 5 * (11 - sec) / 10;
      // the ball is big and centred now: the number sits off to one end (each side sees it to its
      // right of the ball), the shout at the other end
      const nx = this.stage.has3D ? W / 2 + 400 : W / 2;
      bothSides(ctx, W, H, () => {
        drawSprite(ctx, num, nx + rand(-shake, shake), SLOT_Y + 24, s, a);
        drawSprite(ctx, shout, PANEL_X[0] - 40, SLOT_Y - 40, 1 + (1 - k) * 0.35, 0.55 + 0.45 * (1 - k));
        if (nx === W / 2) drawSprite(ctx, shout, PANEL_X[1] + 40, SLOT_Y - 40, 1 + (1 - k) * 0.35, 0.55 + 0.45 * (1 - k));
      });
    }
  }

  // ------------------------------------------------------------------ midnight + celebration
  renderMosaic(ctx) {
    const m = this.mid, { W, H } = this;
    if (!m.tiles.length) return;
    const t = m.t;
    if (m.mosaic) { ctx.globalAlpha = 0.24; ctx.drawImage(m.mosaic, 0, 0); ctx.globalAlpha = 1; return; }
    let all = true;
    const draw = (g, tile, k, base = 1) => {
      const img = tile.item.img;
      if (!img) { all = false; return; }
      g.save();
      g.translate(tile.x, tile.y);
      if (tile.side) g.rotate(Math.PI);
      const sc = 1 + (1 - ease.out(k)) * 0.6;   // rains down onto the table (from big to its size)
      g.scale(sc, sc);
      g.globalAlpha = k * base;
      drawKenBurns(g, img, -tile.w / 2, -tile.h / 2, tile.w, tile.h, 0.3, tile.seed);
      g.restore();
    };
    ctx.save();
    for (const tile of m.tiles) {
      const k = clamp((t - tile.delay) / 0.7, 0, 1);
      if (k < 1) all = false;
      if (k <= 0) continue;
      ctx.globalAlpha = 1;
      draw(ctx, tile, k, 0.24);
    }
    ctx.restore();
    if (all) {
      // bake it: one drawImage per frame from now on
      const c = canvas(W, H), g = c.getContext('2d');
      for (const tile of m.tiles) draw(g, tile, 1);
      m.mosaic = c;
      if (typeof createImageBitmap === 'function') createImageBitmap(c).then((b) => { if (this.mid === m) m.mosaic = b; }).catch(() => {});
    }
  }

  renderCelebrate(ctx) {
    const { W, H } = this, m = this.mid;
    if (!m) return;
    const t = m.t;
    const cx = W / 2, cy = H / 2;
    // the ball "hits bottom": shockwave rings for the first second
    if (t < 1.4) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 3; i++) {
        const k = clamp((t - i * 0.15) / 1.2, 0, 1);
        if (k <= 0 || k >= 1) continue;
        ctx.globalAlpha = (1 - k) * 0.8;
        ctx.strokeStyle = '#fff3d6';
        ctx.lineWidth = 30 * (1 - k);
        ctx.beginPath(); ctx.arc(cx, cy, 120 + ease.out(k) * 900, 0, TAU); ctx.stroke();
      }
      ctx.restore();
    }
    // photos burst out of the ball
    for (const b of m.burst) {
      const k = clamp((t - b.delay) / 1.8, 0, 1);
      if (k <= 0 || k >= 1) continue;
      const e = ease.out(k);
      const x = cx + Math.cos(b.a) * b.d * e, y = cy + Math.sin(b.a) * b.d * e * 0.7;
      const sc = 0.3 + 1.1 * Math.sin(k * Math.PI * 0.8);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(b.side ? Math.PI + b.spin * (1 - e) : b.spin * (1 - e));
      ctx.scale(sc * 0.8, sc * 0.8);
      drawPolaroid(ctx, { name: b.item.name, img: b.item.img }, k, 1, 1 - Math.pow(k, 4));
      ctx.restore();
    }
    // lanterns
    for (const l of m.lanterns) {
      const k = l.t / l.life;
      const a = Math.min(clamp(l.t / 1.2, 0, 1), clamp((l.life - l.t) / 2, 0, 1));
      const sc = l.s0 * (0.6 + k * 0.9);   // rising toward you
      const sway = Math.sin(l.t * 1.3 + l.ph) * 0.08;
      onSide(ctx, l.side, W, H, () => {
        ctx.save();
        ctx.translate(l.x, l.y);
        ctx.rotate(sway);
        if (l.note) {
          const spr = noteCard(l.note);
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = a * 0.4;
          ctx.drawImage(glowSprite('255,150,50', 64), -spr.width * sc * 0.75, -spr.height * sc * 0.8, spr.width * sc * 1.5, spr.height * sc * 1.6);
          ctx.globalCompositeOperation = 'source-over';
          drawSprite(ctx, spr, 0, 0, sc, a * 0.92);
        } else {
          const s = 120 * sc * (0.95 + 0.05 * Math.sin(this.time * 9 + l.ph));
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = a;
          ctx.drawImage(lanternSprite(), -s / 2, -s / 2, s, s);
        }
        ctx.restore();
      });
    }
    // giant type
    const kY = clamp((t - 0.35) / 0.6, 0, 1), kH = clamp((t - 0.15) / 0.6, 0, 1);
    const pop = (k) => (k < 1 ? 0.4 + 0.75 * Math.sin(k * Math.PI * 0.62) / Math.sin(Math.PI * 0.62) - 0.15 * k : 1 + 0.025 * Math.sin(t * 3));
    const year = glowText(String(this.year), 176);
    const happy = glowText('HAPPY NEW YEAR', 84, { top: '#ffffff', bottom: '#ffd27a' });
    // carousel on the right panel: alternate a photo and a note every 7 s
    const photos = this.photos, notes = m.notes;
    const items = [];
    if (photos.length) items.push('p');
    if (notes.length) items.push('n');
    const slotK = Math.floor((t - 6) / 7), lt = (t - 6) - slotK * 7;
    bothSides(ctx, W, H, () => {
      ctx.globalAlpha = 0.5 * kH;
      ctx.drawImage(glowSprite('0,0,8', 64), W / 2 - 520, SLOT_Y - 40, 1040, 200);
      ctx.globalAlpha = 1;
      drawSprite(ctx, year, PANEL_X[0] - 70, SLOT_Y - 50, pop(kY), kY);
      drawSprite(ctx, happy, W / 2 + 60, SLOT_Y + 82, pop(kH), kH);
    });
    if (t > 6 && items.length) {
      const kind = items[slotK % items.length];
      const a = env(lt, 0, 7, 0.8, 0.8);
      for (const side of [0, 1]) {
        onSide(ctx, side, W, H, () => {
          ctx.save();
          ctx.translate(PANEL_X[1] + 80, SLOT_Y - 70);
          ctx.rotate(0.06 * Math.sin(this.time * 0.7 + side));
          const sc = 0.78 * (0.85 + 0.15 * ease.back(lt / 0.8));
          if (kind === 'p') {
            const p = photos[(slotK * 2 + side) % photos.length];
            this.img(p);
            ctx.scale(sc, sc);
            drawPolaroid(ctx, { name: p.name, img: p.img }, lt / 7, slotK + side, a);
          } else {
            const spr = noteCard(notes[(slotK * 2 + side) % notes.length]);
            drawSprite(ctx, spr, 0, 0, Math.min(0.8, 440 / spr.width), a);
          }
          ctx.restore();
        });
      }
    }
  }
}

// exported for tests / the lead's tooling
export { PW, PH };
