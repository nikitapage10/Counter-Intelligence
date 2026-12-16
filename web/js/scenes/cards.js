// CARD TABLE
// Four card games on the green felt table (same look as Kings / Higher or Lower). A picker in the
// middle (big tiles, text both sides) opens a game; the small "◀ GAMES" buttons at both ends of
// the island go back to it, and a game in progress is kept, so going back by mistake loses nothing.
//
//   Poker Night     Texas Hold'em helper for a REAL deck: players keep their real hole cards and lay
//                   the real flop/turn/river in the dashed outlines; the table runs seats, chips,
//                   dealer button, blinds, turn order, pot, side pots, showdown payouts and UNDO.
//                   The game is saved in localStorage after every action, so a reload keeps the chips.
//   Blackjack       fully virtual, 1-6 seats against a dealer that stands on 17; drinks as stakes.
//   Ride the Bus    4 rounds (red/black, higher/lower, inside/outside, suit); a miss = drink the
//                   round number and start over.
//   Beat the Dealer guess the rank in two tries; the dealer drinks 5/3, a guesser who misses twice
//                   drinks the difference; 3 misses in a row and the dealer role passes on.
//
// Layout rules: players stand along both long sides, so everything for one player sits in a "seat"
// at their edge and faces them; shared info uses text on both sides. The middle ~600 px of each long
// edge stays clear for the on-table menu / rules pills. All touch targets are big (r >= 55),
// debounced (TouchButtons: touch must lift before it can fire again) and drop their state while
// hidden, so a hand resting where a button appears never fires it.

import { sfx } from '../sfx.js';
import { Sparkles, glowSprite, clamp, lerp, rand } from '../fx.js';
import {
  RANKS, makeDeck, shuffle, newDeck, drawCard, drawSuit, flipPose, shade, TouchButtons,
  roundRectPath, easeInOutCubic, isRed, hoverHalo, hoverFrame,
} from './cards-common.js';
import { Confetti, FONT } from './games-common.js';

let W = 1920, H = 982;
const PI = Math.PI;
const FLY = 0.42, FLIP = 0.38;
const HOLD_T = 1.4; // seconds to hold a name plate to rename it
const GOLD = '255,206,96', GREEN = '70,220,130', RED = '240,72,82', BLUE = '110,180,255', WHITE = '225,230,240', PURPLE = '190,130,255';
const PW = 276, PH = 130; // seat name plate (local units: centred on the seat, y negative = into the table)
const SAVE_KEY = 'counter-intelligence-cards-poker';

const fmt = (n) => Math.round(n).toLocaleString('en-US');
const F = (px, w = 800) => `${w} ${Math.max(8, Math.round(px))}px ${FONT}`;

// ------------------------------------------------------------------------------- drawing helpers

function text(ctx, s, x, y, o = {}) {
  const { px = 32, weight = 800, color = '#fff', glow = 'rgba(0,0,0,0.9)', blur = 12, maxW = 0, rot = 0, align = 'center' } = o;
  s = String(s);
  ctx.save();
  ctx.translate(x, y);
  if (rot) ctx.rotate(rot);
  let size = px;
  ctx.font = F(size, weight);
  if (maxW) {
    const w = ctx.measureText(s).width;
    if (w > maxW) { size = (px * maxW) / w; ctx.font = F(size, weight); }
  }
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  if (glow) { ctx.shadowColor = glow; ctx.shadowBlur = blur; }
  ctx.fillText(s, 0, 0);
  ctx.restore();
}
// once upright below (cx, cy), once upside-down above it
const both = (ctx, s, x, y, gap, o = {}) => { text(ctx, s, x, y + gap, o); text(ctx, s, x, y - gap, { ...o, rot: PI }); };

function pill(ctx, x, y, w, h, fill, stroke) {
  roundRectPath(ctx, x - w / 2, y - h / 2, w, h, Math.min(h / 2, 26));
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 3; ctx.stroke(); }
}

function drawChip(ctx, x, y, r, rgb = '200,40,50') {
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.beginPath();
  ctx.arc(x + r * 0.12, y + r * 0.16, r, 0, PI * 2);
  ctx.fill();
  ctx.fillStyle = `rgb(${rgb})`;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = r * 0.22;
  ctx.setLineDash([r * 0.45, r * 0.45]);
  ctx.beginPath();
  ctx.arc(x, y, r * 0.86, 0, PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(255,255,255,0.7)';
  ctx.beginPath();
  ctx.arc(x, y, r * 0.55, 0, PI * 2);
  ctx.stroke();
  ctx.restore();
}

function chipStack(ctx, x, y, n, r) {
  const cols = ['200,40,50', '30,90,200', '30,150,70', '20,20,24'];
  for (let i = 0; i < n; i++) drawChip(ctx, x + ((i * 7) % 5) - 2, y - i * r * 0.28, r, cols[i % cols.length]);
}

function dashedCard(ctx, x, y, w, h, color, lw = 3, rot = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.setLineDash([14, 10]);
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  roundRectPath(ctx, -w / 2, -h / 2, w, h, 12);
  ctx.stroke();
  ctx.restore();
}

// A local frame: origin (ox, oy), flipped 180 degrees for people on the top edge.
class Frame {
  constructor(ox, oy, flip) { this.ox = ox; this.oy = oy; this.flip = flip; }
  pt(lx, ly) { return this.flip ? { x: this.ox - lx, y: this.oy - ly } : { x: this.ox + lx, y: this.oy + ly }; }
  get rot() { return this.flip ? PI : 0; }
  enter(ctx) { ctx.save(); ctx.translate(this.ox, this.oy); if (this.flip) ctx.rotate(PI); }
  rect(lx0, ly0, lx1, ly1) {
    const a = this.pt(lx0, ly0), b = this.pt(lx1, ly1);
    return { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) };
  }
}

// Seats: up to 4 per long side, kept out of the middle of each edge (menu/rules pills). The top
// side mirrors the bottom, and the seat order runs clockwise (= to each player's left).
const SLOTS = { 1: [505], 2: [505, 1415], 3: [195, 505, 1415], 4: [195, 505, 1415, 1725] };
const layoutCache = new Map();
function layoutSeats(n) {
  const key = `${n}:${W}:${H}`;
  if (layoutCache.has(key)) return layoutCache.get(key);
  const k = W / 1920, nb = Math.ceil(n / 2), nt = n - nb;
  const top = (SLOTS[nt] || []).map((x) => W - x * k).sort((a, b) => a - b).map((x) => ({ x, side: 'top' }));
  const bot = (SLOTS[nb] || []).map((x) => x * k).sort((a, b) => b - a).map((x) => ({ x, side: 'bottom' }));
  const seats = [...top, ...bot].map((s, i) => ({ ...s, i, f: new Frame(s.x, s.side === 'top' ? 0 : H, s.side === 'top') }));
  layoutCache.set(key, seats);
  return seats;
}
// a frame at the seat's edge but slid sideways so a row of buttons stays on the table
const rowFrame = (seat, half) => new Frame(clamp(seat.x, half + 20, W - half - 20), seat.f.oy, seat.f.flip);

// x of the k-th of n setup steppers (- value +), around the START button in the middle
const stepX = (k, n) => ({ 1: [560], 2: [560, 1360], 3: [330, 630, 1290], 4: [330, 630, 1290, 1590] }[n][k]) * (W / 1920);

// A playing card that flies in from somewhere and (optionally) flips face up when it lands.
class Sprite {
  constructor(card, to, { from = null, delay = 0, up = true, fly = FLY, mute = false } = {}) {
    this.card = card;
    this.t = 0;
    this.to = { scale: 0.5, rot: 0, ...to };
    this.from = { ...this.to, ...(from || {}) };
    this.start = delay;
    this.fly = fly;
    this.up = up;
    this.flipAt = up ? delay + fly * 0.8 : Infinity;
    this.sound = !mute;
    this.glow = null;
    this.alpha = 1;
  }
  moveTo(to, fly = 0.4, delay = 0) {
    this.from = this.pose();
    this.to = { ...this.to, ...to };
    this.start = this.t + delay;
    this.fly = fly;
  }
  reveal(delay = 0) {
    if (this.up) return;
    this.up = true;
    this.flipAt = this.t + delay;
  }
  update(dt) {
    this.t += dt;
    if (this.sound && this.t >= this.start) {
      this.sound = false;
      sfx.play('card', { x: clamp(this.to.x / W, 0, 1), pitch: rand(0.9, 1.1), vol: 0.7 });
    }
  }
  get settled() { return this.t >= this.start + this.fly && (!this.up || this.t >= this.flipAt + FLIP); }
  pose() {
    const k = easeInOutCubic((this.t - this.start) / this.fly), f = this.from, o = this.to;
    return { x: lerp(f.x, o.x, k), y: lerp(f.y, o.y, k), rot: lerp(f.rot, o.rot, k), scale: lerp(f.scale, o.scale, k), arc: Math.sin(PI * clamp((this.t - this.start) / this.fly, 0, 1)) };
  }
  draw(ctx) {
    if (this.t < this.start && this.hideBefore) return;
    const p = this.pose();
    let sx = 1, faceUp = false, lift = 0;
    if (this.up) {
      const ft = (this.t - this.flipAt) / FLIP;
      if (ft >= 1) faceUp = true;
      else if (ft > 0) ({ sx, faceUp, lift } = flipPose(ft));
    }
    ctx.save();
    ctx.globalAlpha *= this.alpha;
    drawCard(ctx, this.card, p.x, p.y, { scale: p.scale, rot: p.rot, sx, faceUp, lift: Math.max(lift, p.arc * 0.5), glow: this.glow, glowAlpha: this.glow ? 0.55 + 0.25 * Math.sin(this.t * 5) : 0 });
    ctx.restore();
  }
}

// Tiny scheduler: game steps that wait for an animation. While anything is queued the game is busy.
class Timeline {
  constructor() { this.q = []; }
  add(delay, fn) { this.q.push({ t: delay, fn }); }
  get busy() { return this.q.length > 0; }
  clear() { this.q = []; }
  update(dt) {
    for (const e of this.q) e.t -= dt;
    const due = this.q.filter((e) => e.t <= 0);
    this.q = this.q.filter((e) => e.t > 0);
    for (const e of due) e.fn();
  }
}

// ----------------------------------------------------------------------------------- game base

class Game {
  constructor(S) {
    this.S = S;
    this.tl = new Timeline();
    this.sprites = [];
    this.sweeping = [];
  }
  get inProgress() { return !!this.st; }
  get seats() { return layoutSeats(this.st ? this.st.n : this.cfg.players); }

  restart() {
    this.st = null;
    this.tl.clear();
    this.sprites = [];
    this.sweeping = [];
  }

  updateSprites(dt) {
    this.tl.update(dt);
    for (const s of this.sprites) s.update(dt);
    for (const s of this.sweeping) { s.update(dt); s.alpha = clamp(1 - (s.t - s.start - 0.15) / 0.3, 0, 1); }
    this.sweeping = this.sweeping.filter((s) => s.t < s.start + 0.5);
  }

  // slide the given sprites off to (x, y) and fade them out
  sweep(list, x, y) {
    for (const s of list) {
      s.moveTo({ x, y, scale: 0.25 }, 0.35, rand(0, 0.08));
      s.sound = false;
      this.sweeping.push(s);
    }
  }

  // --- setup screen: steppers (- value +) plus START, seats shown so players can rename themselves
  // a single stepper is shown twice (one each side of START) so the layout stays symmetric
  stepList(steppers) { return steppers.length === 1 ? [steppers[0], { ...steppers[0], dup: true }] : steppers; }

  setupSpecs(steppers) {
    const out = [], list = this.stepList(steppers);
    list.forEach((st, k) => {
      const x = stepX(k, list.length), y = H / 2, i = Math.max(0, st.values.indexOf(this.cfg[st.key])), d = st.dup ? '-b' : '';
      const set = (j) => { this.cfg[st.key] = st.values[clamp(j, 0, st.values.length - 1)]; this.S.saveCfg(); sfx.play('tick', { x: x / W }); };
      out.push({ id: `dn-${st.key}${d}`, x: x - 80, y, r: 56, icon: '−', rgb: WHITE, disabled: i <= 0, press: () => set(i - 1) });
      out.push({ id: `up-${st.key}${d}`, x: x + 80, y, r: 56, icon: '+', rgb: WHITE, disabled: i >= st.values.length - 1, press: () => set(i + 1) });
    });
    out.push({ id: 'start', x: W / 2, y: H / 2, r: 84, label: 'START', rot: 'both', rgb: GREEN, pulse: true, px: 30, press: () => { sfx.play('chime'); this.start(); } });
    out.push(...this.nameHolds(layoutSeats(this.cfg.players)));
    return out;
  }

  renderSetup(ctx, title, rule, steppers, seatLine) {
    shade(ctx, W / 2, H / 2, 1700, 640, 0.55);
    both(ctx, title, W / 2, H / 2, 232, { px: 56, color: '#ffd977', glow: 'rgba(255,170,40,0.7)', blur: 20, maxW: 900 });
    both(ctx, rule, W / 2, H / 2, 182, { px: 24, weight: 600, color: '#d8eedd', maxW: 1150 });
    both(ctx, 'Hold your name plate to change your name', W / 2, H / 2, 300, { px: 24, weight: 600, color: '#bfe0c6', maxW: 560 });
    const list = this.stepList(steppers);
    list.forEach((st, k) => {
      const x = stepX(k, list.length);
      both(ctx, st.label, x, H / 2, 135, { px: 26, color: '#ffd977', maxW: 280 });
      both(ctx, st.show ? st.show(this.cfg[st.key]) : String(this.cfg[st.key]), x, H / 2, 82, { px: 42, maxW: 240 });
    });
    layoutSeats(this.cfg.players).forEach((seat) => this.S.plate(ctx, seat, { name: this.S.name(seat.i), line2: seatLine(seat.i), hold: this.S.holdK(`nm${seat.i}`) }));
  }

  nameHolds(seats, enabled = true) {
    if (!enabled) return [];
    return seats.map((seat) => ({ id: `nm${seat.i}`, hold: { rect: seat.f.rect(-PW / 2, -PH - 18, PW / 2, -PH + 40), fn: () => this.S.rename(seat) } }));
  }

  // action row of round buttons for one seat: items [{key, label, sub, rgb, r, press, disabled}]
  rowSpecs(seat, ly, items, gap = 140) {
    const half = ((items.length - 1) / 2) * gap + 66;
    const f = rowFrame(seat, half);
    return items.map((it, k) => {
      const p = f.pt((k - (items.length - 1) / 2) * gap, ly);
      return { id: `s${seat.i}-${it.key}`, x: p.x, y: p.y, r: it.r || 58, rot: f.rot, pad: 8, ...it };
    });
  }
}

// ======================================================================================= POKER

const BLINDS = [[5, 10], [10, 20], [25, 50], [50, 100], [100, 200]];
const CHIPS = [500, 1000, 1500, 2000, 2500, 5000, 10000];
const EVERY = [0, 5, 8, 10, 15, 20];
const LEVELS = [1, 2, 3, 4, 6, 8, 10, 15, 20, 30, 40, 60, 80, 100];
const ROUNDS = ['PRE-FLOP', 'FLOP', 'TURN', 'RIVER', 'SHOWDOWN'];
const BOARD = [0, 3, 4, 5, 5];
const HANDS = [
  ['Royal flush', 'A K Q J 10, one suit'], ['Straight flush', '5 in a row, one suit'],
  ['Four of a kind', '4 of one rank'], ['Full house', '3 of a kind + a pair'],
  ['Flush', '5 of one suit'], ['Straight', '5 in a row (A low or high)'],
  ['Three of a kind', '3 of one rank'], ['Two pair', 'two different pairs'],
  ['One pair', '2 of one rank'], ['High card', 'highest card plays'],
];
const POT = { x: 960, y: 491 };

class Poker extends Game {
  constructor(S) {
    super(S);
    this.cfg = S.cfg('poker', { players: 4, chips: 1000, blind: 1, every: 0 });
    this.st = null;
    this.undoStack = [];
    this.ranksOpen = 0;
    this.flights = [];
    this.load();
  }

  steppers() {
    return [
      { label: 'PLAYERS', key: 'players', values: [2, 3, 4, 5, 6, 7, 8] },
      { label: 'CHIPS EACH', key: 'chips', values: CHIPS, show: fmt },
      { label: 'BLINDS', key: 'blind', values: BLINDS.map((_, i) => i), show: (i) => `${BLINDS[i][0]} / ${BLINDS[i][1]}` },
      { label: 'BLINDS UP', key: 'every', values: EVERY, show: (v) => (v ? `every ${v} hands` : 'never') },
    ];
  }

  // ---- persistence: a page reload (or a scene change) keeps the chip counts
  save() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify({ t: Date.now(), st: this.st, undo: this.undoStack.slice(-12) })); } catch (e) { /* ignore */ }
  }
  load() {
    try {
      const d = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
      if (d && d.st && Array.isArray(d.st.seats) && d.st.seats.length >= 2 && Date.now() - d.t < 16 * 3600e3) {
        this.st = d.st;
        this.undoStack = Array.isArray(d.undo) ? d.undo : [];
      }
    } catch (e) { this.st = null; }
  }
  restart() {
    super.restart();
    this.undoStack = [];
    this.flights = [];
    try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* ignore */ }
  }
  pushUndo() {
    this.undoStack.push(JSON.stringify(this.st));
    if (this.undoStack.length > 40) this.undoStack.shift();
  }
  undo() {
    if (!this.undoStack.length) return;
    this.st = JSON.parse(this.undoStack.pop());
    this.st.sel = [];
    this.flights = [];
    this.save();
    sfx.play('whoosh', { vol: 0.6 });
    this.S.say('UNDONE', 'back one step', BLUE, 1.4);
  }

  blinds() {
    const m = LEVELS[Math.min(this.st.level, LEVELS.length - 1)];
    return { sb: this.st.sb0 * m, bb: this.st.bb0 * m };
  }

  start() {
    const c = this.cfg, n = c.players, [sb0, bb0] = BLINDS[c.blind] || BLINDS[1];
    this.undoStack = [];
    this.st = {
      n, sb0, bb0, every: c.every, level: 0, hand: 0, dealer: Math.floor(Math.random() * n),
      seats: Array.from({ length: n }, () => ({ chips: c.chips, bet: 0, total: 0, folded: false, allIn: false, out: false, acted: false, won: 0, last: '' })),
      phase: 'bet', pot: 0, round: 0, prevBoard: 0, curBet: 0, minRaise: bb0, toAct: 0, staged: 0, pots: null, potIdx: 0, sel: [], winners: [],
    };
    this.startHand();
    this.save();
  }

  // ---- seat helpers
  inHand() { return this.st.seats.map((s, i) => i).filter((i) => !this.st.seats[i].out && !this.st.seats[i].folded); }
  canAct(s) { return !s.out && !s.folded && !s.allIn; }
  nextLive(i) {
    const n = this.st.seats.length;
    for (let k = 1; k <= n; k++) { const j = (i + k) % n; if (!this.st.seats[j].out) return j; }
    return i;
  }
  nextActor(from) {
    const st = this.st, n = st.seats.length;
    for (let k = 1; k <= n; k++) {
      const j = (from + k) % n, s = st.seats[j];
      if (this.canAct(s) && (!s.acted || s.bet < st.curBet)) return j;
    }
    return -1;
  }
  callLevel(i) { const s = this.st.seats[i]; return Math.min(this.st.curBet, s.bet + s.chips); }
  maxLevel(i) { const s = this.st.seats[i]; return s.bet + s.chips; }

  post(i, amt) {
    const s = this.st.seats[i], a = Math.min(amt, s.chips);
    s.chips -= a;
    s.bet += a;
    s.total += a;
    if (s.chips <= 0) { s.chips = 0; s.allIn = true; }
  }

  startHand() {
    const st = this.st;
    for (const s of st.seats) if (s.chips <= 0) { s.chips = 0; s.out = true; }
    const live = st.seats.filter((s) => !s.out).length;
    if (live < 2) { this.gameOver(); return; }
    if (st.hand > 0 || st.seats[st.dealer].out) st.dealer = this.nextLive(st.dealer);
    st.hand++;
    let up = false;
    if (st.every > 0 && st.hand > 1 && (st.hand - 1) % st.every === 0 && st.level < LEVELS.length - 1) { st.level++; up = true; }
    for (const s of st.seats) Object.assign(s, { bet: 0, total: 0, folded: false, allIn: false, acted: false, won: 0, last: '' });
    Object.assign(st, { pot: 0, round: 0, prevBoard: 0, pots: null, potIdx: 0, sel: [], winners: [], phase: 'bet', champ: -1 });
    const { sb, bb } = this.blinds();
    if (live === 2) { st.sbI = st.dealer; st.bbI = this.nextLive(st.dealer); } else { st.sbI = this.nextLive(st.dealer); st.bbI = this.nextLive(st.sbI); }
    this.post(st.sbI, sb);
    this.post(st.bbI, bb);
    st.seats[st.sbI].last = 'SMALL BLIND';
    st.seats[st.bbI].last = 'BIG BLIND';
    st.curBet = Math.max(...st.seats.map((s) => s.bet));
    st.minRaise = bb;
    st.toAct = st.bbI;
    this.advance();
    if (up) { this.S.say(`BLINDS UP: ${sb} / ${bb}`, `hand ${st.hand}`, GOLD, 2.6); sfx.play('horn', { vol: 0.4 }); }
    else this.S.say(`HAND ${st.hand}`, 'deal 2 cards to each player', GOLD, 2);
    sfx.play('chime', { vol: 0.6 });
  }

  // after any action: next player, next round, or the hand is over
  advance() {
    const st = this.st;
    if (this.inHand().length <= 1) { this.collect(); this.showdown(); return; }
    const nx = this.nextActor(st.toAct);
    if (nx < 0) this.endRound();
    else { st.toAct = nx; st.staged = this.callLevel(nx); }
  }

  collect() {
    const st = this.st;
    this.S.seatsFor(this).forEach((seat, i) => {
      const s = st.seats[i];
      if (s.bet > 0) { this.flyChips(seat.f.pt(0, -196), POT, Math.min(6, 2 + Math.floor(s.bet / this.blinds().bb))); st.pot += s.bet; }
      s.bet = 0;
    });
  }

  endRound() {
    const st = this.st;
    this.collect();
    const actors = st.seats.filter((s) => this.canAct(s)).length;
    st.prevBoard = BOARD[st.round];
    st.round = actors <= 1 ? 4 : st.round + 1;
    for (const s of st.seats) { s.acted = false; if (!s.folded && !s.allIn) s.last = ''; }
    if (st.round >= 4) {
      if (actors <= 1 && st.prevBoard < 5) this.S.say('ALL-IN!', 'deal the rest of the board', GOLD, 2.4);
      this.showdown();
      return;
    }
    st.curBet = 0;
    st.minRaise = this.blinds().bb;
    st.toAct = this.nextActor(st.dealer);
    st.staged = this.callLevel(st.toAct);
    const what = ['', 'lay 3 cards: the flop', 'lay 1 card: the turn', 'lay 1 card: the river'][st.round];
    this.S.say(ROUNDS[st.round], what, GOLD, 2.2);
    sfx.play('chime', { pitch: 1 + st.round * 0.1 });
  }

  act(kind) {
    const st = this.st, i = st.toAct, s = st.seats[i];
    if (st.phase !== 'bet' || i < 0) return;
    this.pushUndo();
    const seat = this.S.seatsFor(this)[i];
    if (kind === 'fold') {
      s.folded = true;
      s.acted = true;
      s.last = 'FOLDED';
      sfx.play('whoosh', { x: seat.x / W, vol: 0.4 });
    } else {
      const to = clamp(st.staged, this.callLevel(i), this.maxLevel(i)), put = to - s.bet;
      const wasBet = st.curBet;
      s.chips -= put;
      s.bet = to;
      s.total += put;
      if (s.chips <= 0) { s.chips = 0; s.allIn = true; }
      if (to > st.curBet) {
        if (to - st.curBet >= st.minRaise) st.minRaise = to - st.curBet;
        st.curBet = to;
        for (const o of st.seats) if (o !== s) o.acted = false;
      }
      s.acted = true;
      s.last = s.allIn ? 'ALL-IN' : put === 0 ? 'CHECK' : to > wasBet ? (wasBet ? `RAISE TO ${fmt(to)}` : `BET ${fmt(to)}`) : `CALL ${fmt(put)}`;
      if (put > 0) { this.flyChips(seat.f.pt(0, -90), seat.f.pt(0, -196), 3); sfx.play('clink', { x: seat.x / W, vol: 0.6 }); }
      else sfx.play('tick', { x: seat.x / W });
      if (s.allIn) { sfx.play('horn', { vol: 0.35, pitch: 1.2 }); this.S.burst(seat.f.pt(0, -120), '255,210,90'); }
    }
    this.advance();
    this.save();
  }

  stage(dir) {
    const st = this.st, i = st.toAct, bb = this.blinds().bb;
    const lo = this.callLevel(i), hi = this.maxLevel(i), minTo = st.curBet + st.minRaise;
    let v = st.staged;
    if (dir > 0) v = v < minTo ? minTo : v + bb;
    else if (dir < 0) v = v - bb >= minTo ? v - bb : lo;
    else v = hi;
    st.staged = clamp(v, lo, hi);
    sfx.play('tick', { pitch: dir >= 0 ? 1.2 : 0.9 });
  }

  confirmLabel(i) {
    const st = this.st, s = st.seats[i], to = clamp(st.staged, this.callLevel(i), this.maxLevel(i)), put = to - s.bet;
    if (put <= 0) return ['CHECK', ''];
    if (to >= this.maxLevel(i)) return ['ALL-IN', fmt(put)];
    if (to <= st.curBet) return ['CALL', fmt(put)];
    if (st.curBet === 0) return ['BET', fmt(to)];
    return ['RAISE', `to ${fmt(to)}`];
  }

  // ---- showdown: build main/side pots from what each player put in; each pot goes to the best
  // hand among the players who matched it. The table asks for the winner only when it can't infer it.
  showdown() {
    const st = this.st;
    st.phase = 'show';
    st.pots = this.buildPots();
    st.potIdx = 0;
    st.sel = [];
    st.winners = [];
    st.toAct = -1;
    if (this.inHand().length > 1) { st.round = 4; sfx.play('chime', { pitch: 0.8 }); }
    this.resolvePots();
  }

  buildPots() {
    const st = this.st, live = this.inHand();
    const levels = [...new Set(live.map((i) => st.seats[i].total))].sort((a, b) => a - b);
    let prev = 0, sum = 0;
    const pots = [];
    for (const L of levels) {
      if (L <= prev) continue;
      let amt = 0;
      for (const s of st.seats) amt += clamp(s.total - prev, 0, L - prev);
      pots.push({ amt, elig: live.filter((i) => st.seats[i].total >= L) });
      sum += amt;
      prev = L;
    }
    if (!pots.length) pots.push({ amt: 0, elig: live });
    pots[pots.length - 1].amt += st.pot - sum; // folded chips above the top live level
    return pots;
  }

  resolvePots() {
    const st = this.st;
    while (st.potIdx < st.pots.length) {
      const p = st.pots[st.potIdx];
      const ws = p.elig.length === 1 ? p.elig : p.elig.filter((i) => st.winners.includes(i));
      if (!ws.length) { st.sel = []; return; } // wait for someone to tap the winner(s)
      this.award(p, ws);
      st.potIdx++;
    }
    this.finishHand();
  }

  award(p, ws) {
    const st = this.st, n = st.seats.length, seats = this.S.seatsFor(this);
    // odd chips go to the first winner clockwise from the dealer
    const order = ws.slice().sort((a, b) => ((a - st.dealer - 1 + n) % n) - ((b - st.dealer - 1 + n) % n));
    const share = Math.floor(p.amt / order.length);
    let rest = p.amt - share * order.length;
    for (const i of order) {
      const a = share + (rest > 0 ? 1 : 0);
      rest--;
      st.seats[i].chips += a;
      st.seats[i].won += a;
      st.pot -= a;
      if (!st.winners.includes(i)) st.winners.push(i);
      this.flyChips(POT, seats[i].f.pt(0, -90), 6);
    }
    sfx.play('clink', { vol: 0.8 });
  }

  pickWinner(i) {
    const st = this.st;
    const k = st.sel.indexOf(i);
    if (k >= 0) st.sel.splice(k, 1); else st.sel.push(i);
    sfx.play('tick', { pitch: k >= 0 ? 0.8 : 1.2 });
  }

  confirmAward() {
    const st = this.st;
    if (!st.sel.length) return;
    this.pushUndo();
    this.award(st.pots[st.potIdx], st.sel.slice());
    st.potIdx++;
    st.sel = [];
    this.resolvePots();
    this.save();
  }

  finishHand() {
    const st = this.st, seats = this.S.seatsFor(this);
    st.phase = 'won';
    st.pot = 0;
    const ws = st.seats.map((s, i) => i).filter((i) => st.seats[i].won > 0);
    const names = ws.map((i) => this.S.name(i));
    const total = ws.reduce((a, i) => a + st.seats[i].won, 0);
    const folded = this.inHand().length === 1;
    this.S.say(ws.length > 1 ? `SPLIT: ${names.join(' & ')}` : `${names[0] || '?'} WINS ${fmt(total)}`, folded ? 'everyone else folded' : 'collect the cards, pass the deck', GREEN, 3);
    sfx.play('win', { vol: 0.6 });
    for (const i of ws) this.S.burst(seats[i].f.pt(0, -90), '120,255,160');
    const busted = [];
    st.seats.forEach((s, i) => { if (s.chips <= 0 && !s.out) { s.out = true; busted.push(this.S.name(i)); } });
    const left = st.seats.map((s, i) => i).filter((i) => st.seats[i].chips > 0);
    if (left.length <= 1) this.gameOver(left[0]);
    else if (busted.length) this.S.tl.add(3.1, () => this.S.say(`${busted.join(' & ')} ${busted.length > 1 ? 'ARE' : 'IS'} OUT`, 'thanks for playing!', RED, 2.4));
  }

  nextHand() {
    this.pushUndo();
    this.flights = [];
    this.startHand();
    this.save();
  }

  gameOver(champ) {
    const st = this.st;
    if (champ == null) champ = st.seats.findIndex((s) => s.chips > 0);
    st.phase = 'over';
    st.champ = champ;
    st.toAct = -1;
    this.S.celebrate(`${this.S.name(Math.max(0, champ))} WINS THE GAME!`);
  }

  flyChips(a, b, n) {
    for (let k = 0; k < n; k++) this.flights.push({ x0: a.x + rand(-14, 14), y0: a.y + rand(-10, 10), x1: b.x + rand(-16, 16), y1: b.y + rand(-12, 12), t: -k * 0.05, dur: 0.55, rgb: ['200,40,50', '30,90,200', '30,150,70', '20,20,24'][k % 4] });
  }

  update(dt) {
    this.updateSprites(dt);
    for (const f of this.flights) f.t += dt;
    this.flights = this.flights.filter((f) => f.t < f.dur);
    if (this.ranksOpen > 0) this.ranksOpen = Math.max(0, this.ranksOpen - dt);
  }

  // ---- buttons
  specs() {
    if (!this.st) return this.setupSpecs(this.steppers());
    const st = this.st, seats = this.S.seatsFor(this), out = [];
    out.push({ id: 'undo', x: 250 * (W / 1920), y: H / 2, r: 56, label: 'UNDO', rot: 'both', rgb: BLUE, disabled: !this.undoStack.length, press: () => this.undo() });
    out.push({ id: 'ranks', x: W - 250 * (W / 1920), y: H / 2, r: 56, label: 'HANDS', rot: 'both', rgb: PURPLE, on: this.ranksOpen > 0, press: () => { this.ranksOpen = this.ranksOpen > 0 ? 0 : 30; sfx.play('pop'); } });
    if (this.ranksOpen > 0) return out;
    const mid = (id, label, rgb, press, disabled = false) => [
      { id: `${id}L`, x: 470 * (W / 1920), y: H / 2, r: 68, label, rot: 'both', rgb, press, disabled, pulse: !disabled },
      { id: `${id}R`, x: W - 470 * (W / 1920), y: H / 2, r: 68, label, rot: 'both', rgb, press, disabled, pulse: !disabled },
    ];
    if (st.phase === 'bet' && st.toAct >= 0) {
      const i = st.toAct, s = st.seats[i], seat = seats[i];
      const lo = this.callLevel(i), hi = this.maxLevel(i), [cl, cs] = this.confirmLabel(i);
      // list order matters on overlap: the harmless +/- win over CONFIRM and FOLD
      const row = this.rowSpecs(seat, -300, [
        { key: 'fold', label: 'FOLD', rgb: RED, disabled: lo <= s.bet, press: () => this.act('fold') },
        { key: 'dn', icon: '−', rgb: WHITE, disabled: st.staged <= lo, press: () => this.stage(-1) },
        { key: 'ok', label: cl, sub: cs, rgb: GREEN, r: 66, pulse: true, press: () => this.act('ok') },
        { key: 'up', icon: '+', rgb: WHITE, disabled: st.staged >= hi, press: () => this.stage(1) },
        { key: 'all', label: 'ALL-IN', rgb: GOLD, disabled: st.staged >= hi, press: () => this.stage(0) },
      ]);
      out.push(row[1], row[3], row[4], row[2], row[0]);
    } else if (st.phase === 'show') {
      const p = st.pots[st.potIdx];
      for (const i of p.elig) {
        out.push({ id: `win${i}`, shape: 'rect', ...seats[i].f.rect(-PW / 2, -PH - 18, PW / 2, -18), press: () => this.pickWinner(i), draw: false });
      }
      out.push(...mid('award', 'AWARD POT', GREEN, () => this.confirmAward(), !st.sel.length));
    } else if (st.phase === 'won') {
      out.push(...mid('next', 'NEXT HAND', GREEN, () => this.nextHand()));
    } else if (st.phase === 'over') {
      out.push(...mid('again', 'NEW GAME', GOLD, () => { this.restart(); sfx.play('whoosh'); }));
    }
    out.push(...this.nameHolds(seats, st.phase !== 'show'));
    return out;
  }

  // ---- drawing
  render(ctx) {
    if (!this.st) {
      this.renderSetup(ctx, 'POKER NIGHT', 'Real cards stay in your hands - the table keeps the chips, blinds, turns and the pot', this.steppers(), () => `${fmt(this.cfg.chips)} chips`);
      return;
    }
    const st = this.st, seats = this.S.seatsFor(this), t = this.S.time, k = W / 1920;
    shade(ctx, W / 2, H / 2, 1250, 560, 0.55);

    // community card outlines: where to lay the real flop / turn / river
    const board = BOARD[st.round], prev = st.phase === 'bet' || st.phase === 'show' ? st.prevBoard : board;
    const names = ['FLOP', 'FLOP', 'FLOP', 'TURN', 'RIVER'];
    for (let i = 0; i < 5; i++) {
      const x = W / 2 + (i - 2) * 140, cur = i >= prev && i < board && st.phase !== 'won' && st.phase !== 'over';
      if (cur) {
        const p = 0.5 + 0.5 * Math.sin(t * 4);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.25 + 0.2 * p;
        ctx.drawImage(glowSprite(GOLD), x - 120, H / 2 - 150, 240, 300);
        ctx.restore();
        dashedCard(ctx, x, H / 2, 120, 170, `rgba(255,214,110,${0.7 + 0.3 * p})`, 5);
        both(ctx, names[i], x, H / 2, 20, { px: 20, color: '#ffe7a8', maxW: 104 });
      } else {
        dashedCard(ctx, x, H / 2, 120, 170, i < board ? 'rgba(255,214,110,0.35)' : 'rgba(255,255,255,0.22)', 3);
      }
    }
    if (st.phase === 'bet' && st.round === 0 && !this.S.banner) both(ctx, 'deal 2 cards to each player', W / 2, H / 2, 34, { px: 26, weight: 700, color: '#ffe7a8', maxW: 620 });

    // pot + round name (centre, both sides)
    let potAmt = st.pot + st.seats.reduce((a, s) => a + s.bet, 0), potLabel = 'POT';
    if (st.phase === 'show' && st.pots) {
      const p = st.pots[st.potIdx];
      potAmt = p.amt;
      potLabel = st.pots.length > 1 ? (st.potIdx === 0 ? 'MAIN POT' : `SIDE POT ${st.potIdx}`) : 'POT';
    }
    if (st.phase !== 'won' && st.phase !== 'over') {
      both(ctx, `${potLabel} ${fmt(potAmt)}`, W / 2, H / 2, 124, { px: 40, color: '#fff', maxW: 205 });
      both(ctx, st.phase === 'show' ? 'WHO WON?' : ROUNDS[st.round], W / 2, H / 2, 168, { px: 30, color: '#ffd977', maxW: 205 });
    }
    if (st.phase === 'bet') {
      const { sb, bb } = this.blinds();
      both(ctx, `BLINDS ${fmt(sb)} / ${fmt(bb)}`, 470 * k, H / 2, 30, { px: 26, color: '#ffd977', maxW: 250 });
      const nextUp = st.every > 0 ? st.every - ((st.hand - 1) % st.every) : 0;
      both(ctx, st.every > 0 ? `HAND ${st.hand} · up in ${nextUp}` : `HAND ${st.hand}`, W - 470 * k, H / 2, 30, { px: 26, color: '#ffd977', maxW: 250 });
    }

    // seats
    seats.forEach((seat, i) => {
      const s = st.seats[i];
      const active = st.phase === 'bet' && st.toAct === i;
      let line3 = s.last, l3c = '#cfe8d4', rgb = null, dim = false;
      if (s.out) { line3 = 'OUT'; l3c = '#ff8a8a'; dim = true; }
      else if (s.folded) { line3 = 'FOLDED'; dim = true; }
      else if (active) { const tc = st.curBet - s.bet; line3 = tc > 0 ? `YOUR TURN · ${fmt(Math.min(tc, s.chips))} to call` : 'YOUR TURN'; l3c = '#ffe7a8'; }
      else if (s.allIn) { line3 = 'ALL-IN'; l3c = '#ffd257'; }
      if (st.phase === 'show' && st.pots) {
        const p = st.pots[st.potIdx];
        if (p.elig.includes(i)) {
          const sel = st.sel.includes(i);
          rgb = sel ? GREEN : WHITE;
          line3 = sel ? 'WINNER ✓ (tap to undo)' : 'TAP IF YOU WON';
          l3c = sel ? '#8dffb5' : '#ffffff';
        }
      }
      if (s.won > 0 && (st.phase === 'won' || st.phase === 'show' || st.phase === 'over')) { line3 = `WON ${fmt(s.won)}`; l3c = '#8dffb5'; rgb = GREEN; }
      if (st.phase === 'over' && i === st.champ) { line3 = 'CHAMPION'; l3c = '#ffd257'; rgb = GOLD; }
      this.S.plate(ctx, seat, { name: this.S.name(i), line2: fmt(s.chips), line3, line3c: l3c, active, rgb, dim, hold: this.S.holdK(`nm${i}`) });
      // dealer button
      if (i === st.dealer && !s.out) {
        const p = seat.f.pt(PW / 2 - 30, -PH - 18);
        ctx.save();
        ctx.fillStyle = 'rgba(0,0,0,0.45)';
        ctx.beginPath();
        ctx.arc(p.x + 3, p.y + 4, 22, 0, PI * 2);
        ctx.fill();
        ctx.fillStyle = '#f7f3e8';
        ctx.beginPath();
        ctx.arc(p.x, p.y, 22, 0, PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#c9a24a';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.restore();
        text(ctx, 'D', p.x, p.y + 1, { px: 24, weight: 900, color: '#1a1a1a', glow: null, rot: seat.f.rot });
      }
      // this round's bet in front of the plate
      if (s.bet > 0) {
        const p = seat.f.pt(-40, -196);
        chipStack(ctx, p.x, p.y, Math.min(4, 1 + Math.floor(s.bet / (st.bb0 * 5))), 15);
        const q = seat.f.pt(-14, -196);
        text(ctx, fmt(s.bet), q.x, q.y, { px: 30, color: '#fff', rot: seat.f.rot, align: 'left', maxW: 150 });
      }
    });

    for (const f of this.flights) {
      if (f.t < 0) continue;
      const e = easeInOutCubic(f.t / f.dur);
      drawChip(ctx, lerp(f.x0, f.x1, e), lerp(f.y0, f.y1, e) - Math.sin(PI * e) * 30, 13, f.rgb);
    }

    if (st.phase === 'over' && !this.S.banner) {
      const nm = this.S.name(Math.max(0, st.champ));
      both(ctx, `${nm} WINS!`, W / 2, H / 2, 110, { px: 64, color: '#ffd257', glow: 'rgba(255,180,40,0.95)', blur: 26, maxW: 760 });
    }
    if (this.ranksOpen > 0) this.renderRanks(ctx);
  }

  renderRanks(ctx) {
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
    for (const flip of [false, true]) {
      const f = new Frame(W / 2, H / 2, flip);
      f.enter(ctx);
      roundRectPath(ctx, -650, 8, 1300, 330, 26);
      ctx.fillStyle = 'rgba(10,16,14,0.94)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(190,130,255,0.8)';
      ctx.lineWidth = 3;
      ctx.stroke();
      text(ctx, 'HAND RANKINGS · best first · tap HANDS to close', 0, 42, { px: 26, color: '#e2ccff', maxW: 1200 });
      HANDS.forEach(([name, desc], k) => {
        const col = Math.floor(k / 5), row = k % 5, x = -620 + col * 640, y = 92 + row * 50;
        text(ctx, `${k + 1}. ${name}`, x, y, { px: 28, align: 'left', maxW: 270 });
        text(ctx, desc, x + 290, y, { px: 23, weight: 600, align: 'left', color: '#cfe8d4', maxW: 320 });
      });
      ctx.restore();
    }
  }
}

// =================================================================================== BLACKJACK

const bjv = (c) => (c.rank === 'A' ? 11 : 'JQK'.includes(c.rank) ? 10 : +c.rank);
function bjTotal(hand) {
  let v = 0, aces = 0;
  for (const c of hand) { v += bjv(c); if (c.rank === 'A') aces++; }
  while (v > 21 && aces) { v -= 10; aces--; }
  return { v, soft: aces > 0 && v <= 21 };
}
const isBJ = (h) => h.length === 2 && bjTotal(h).v === 21;
const SHOE = { x: 960, y: 491 };

class Blackjack extends Game {
  constructor(S) {
    super(S);
    this.cfg = S.cfg('blackjack', { players: 3, stake: 2 });
    this.st = null;
    this.shoe = [];
  }
  steppers() {
    return [
      { label: 'PLAYERS', key: 'players', values: [1, 2, 3, 4, 5, 6] },
      { label: 'STAKE', key: 'stake', values: [1, 2, 3, 4, 5], show: (v) => `${v} sip${v > 1 ? 's' : ''}` },
    ];
  }
  start() {
    const n = this.cfg.players;
    this.st = { n, seats: Array.from({ length: n }, () => ({ hand: [], spr: [], drank: 0, gave: 0 })), dealer: { hand: [], spr: [] }, phase: 'deal', active: -1, round: 0, auto: 0 };
    this.shoe = [];
    this.newRound();
  }
  draw() {
    if (!this.shoe.length) this.shoe = shuffle([0, 1, 2, 3].flatMap(() => makeDeck()));
    return this.shoe.pop();
  }

  cardTo(i, k, n) {
    const f = this.seats[i].f, off = (k - (n - 1) / 2);
    const p = f.pt(off * 44, -232);
    return { x: p.x, y: p.y, rot: f.rot + off * 0.05, scale: 0.45 };
  }
  dealerTo(k, n) { return { x: SHOE.x + (k - (n - 1) / 2) * 70, y: SHOE.y, rot: (k - (n - 1) / 2) * 0.03, scale: 0.5 }; }

  give(i, delay = 0, up = true) {
    const card = this.draw(), st = this.st;
    if (i < 0) {
      const d = st.dealer, n = d.hand.length + 1;
      d.hand.push(card);
      d.spr.forEach((s, k) => s.moveTo(this.dealerTo(k, n), 0.3, delay));
      const s = new Sprite(card, this.dealerTo(n - 1, n), { from: { x: SHOE.x, y: SHOE.y, scale: 0.15 }, delay, up });
      s.hideBefore = true;
      d.spr.push(s);
      this.sprites.push(s);
    } else {
      const seat = st.seats[i], n = seat.hand.length + 1;
      seat.hand.push(card);
      seat.spr.forEach((s, k) => s.moveTo(this.cardTo(i, k, n), 0.3, delay));
      const to = this.cardTo(i, n - 1, n);
      const s = new Sprite(card, to, { from: { x: SHOE.x, y: SHOE.y, scale: 0.15, rot: to.rot }, delay, up });
      s.hideBefore = true;
      seat.spr.push(s);
      this.sprites.push(s);
    }
    return card;
  }

  newRound() {
    const st = this.st;
    st.round++;
    if (this.sprites.length) this.sweep(this.sprites, SHOE.x, SHOE.y);
    this.sprites = [];
    let d = st.round > 1 ? 0.45 : 0.1;
    if (this.shoe.length < 26) { this.shoe = shuffle([0, 1, 2, 3].flatMap(() => makeDeck())); if (st.round > 1) this.S.say('SHUFFLING THE SHOE', '4 fresh decks', GOLD, 1.6); sfx.play('whoosh', { vol: 0.5 }); }
    for (const s of st.seats) Object.assign(s, { hand: [], spr: [], done: false, doubled: false, bust: false, bj: false, result: null });
    st.dealer = { hand: [], spr: [] };
    st.phase = 'deal';
    st.active = -1;
    for (let k = 0; k < 2; k++) {
      for (let i = 0; i < st.n; i++) { this.give(i, d); d += 0.24; }
      this.give(-1, d, k === 0);
      d += 0.24;
    }
    this.tl.add(d + FLY + FLIP, () => this.afterDeal());
  }

  afterDeal() {
    const st = this.st, d = st.dealer, up = d.hand[0];
    st.seats.forEach((s, i) => { if (isBJ(s.hand)) { s.bj = true; s.done = true; this.S.burst(this.seats[i].f.pt(0, -232), '255,215,90'); sfx.play('sparkle'); } });
    if ((up.rank === 'A' || bjv(up) === 10) && isBJ(d.hand)) {
      d.spr[1].reveal();
      this.S.say('DEALER BLACKJACK', 'ouch', RED, 2);
      this.tl.add(1.2, () => this.settle());
      st.phase = 'dealer';
      return;
    }
    this.nextPlayer(-1);
  }

  nextPlayer(from) {
    const st = this.st;
    for (let j = from + 1; j < st.n; j++) {
      if (!st.seats[j].done) { st.active = j; st.phase = 'play'; sfx.play('tick', { x: this.seats[j].x / W }); return; }
    }
    this.dealerPlay();
  }

  hit(double = false) {
    const st = this.st, i = st.active, s = st.seats[i];
    if (st.phase !== 'play' || this.tl.busy) return;
    if (double) s.doubled = true;
    this.give(i);
    this.tl.add(FLY + FLIP + 0.1, () => {
      const v = bjTotal(s.hand).v;
      if (v > 21) { s.bust = true; s.done = true; sfx.play('buzz', { x: this.seats[i].x / W }); this.S.app.backdrop?.splash(this.seats[i].x / W, this.seats[i].side === 'top' ? 0.2 : 0.8, 0.6, 1.4); }
      else if (v === 21 || s.doubled) s.done = true;
      if (s.done) this.nextPlayer(i);
    });
  }
  stand() {
    const st = this.st;
    if (st.phase !== 'play' || this.tl.busy) return;
    st.seats[st.active].done = true;
    sfx.play('pop', { vol: 0.5 });
    this.nextPlayer(st.active);
  }

  dealerPlay() {
    const st = this.st, d = st.dealer;
    st.phase = 'dealer';
    st.active = -1;
    d.spr[1].reveal();
    const contest = st.seats.some((s) => !s.bust && !s.bj);
    const step = () => {
      if (contest && bjTotal(d.hand).v < 17) { this.give(-1); this.tl.add(FLY + FLIP + 0.35, step); }
      else this.tl.add(0.4, () => this.settle());
    };
    this.tl.add(FLIP + 0.45, step);
  }

  settle() {
    const st = this.st, d = st.dealer, dv = bjTotal(d.hand).v, dbj = isBJ(d.hand), dbust = dv > 21, base = this.cfg.stake;
    let wins = 0, losses = 0, bjs = 0;
    for (const s of st.seats) {
      const v = bjTotal(s.hand).v, stake = base * (s.doubled ? 2 : 1);
      let r;
      if (s.bust) r = ['BUST', `DRINK ${stake}`, 'lose'];
      else if (s.bj && !dbj) r = ['BLACKJACK!', `HAND OUT ${Math.ceil(base * 1.5)}`, 'bj'];
      else if (s.bj && dbj) r = ['PUSH', 'safe', 'push'];
      else if (dbj) r = ['DEALER BLACKJACK', `DRINK ${stake}`, 'lose'];
      else if (dbust || v > dv) r = ['WIN', `HAND OUT ${stake}`, 'win'];
      else if (v === dv) r = ['PUSH', 'safe', 'push'];
      else r = ['LOSE', `DRINK ${stake}`, 'lose'];
      s.result = r;
      const n = +(r[1].match(/\d+/) || [0])[0];
      if (r[2] === 'lose') { s.drank += n; losses++; } else if (r[2] === 'win' || r[2] === 'bj') { s.gave += n; wins++; if (r[2] === 'bj') bjs++; }
    }
    st.phase = 'done';
    this.app.stats && this.app.stats.event('count', { key: 'bj', label: 'blackjack hands dealt', n: Math.max(1, wins + losses) });
    if (bjs) this.app.stats && this.app.stats.event('count', { key: 'bjs', label: 'blackjacks!', n: bjs });
    st.auto = 25;
    if (dbust) this.S.fx.ring(SHOE.x, SHOE.y, { color: '120,255,170', radius: 300 });
    if (bjs) sfx.play('win', { vol: 0.7 });
    else if (wins) sfx.play('chime', { pitch: 1.2 });
    if (losses && !wins) sfx.play('buzz', { vol: 0.6 });
    st.seats.forEach((s, i) => { if (s.result[2] === 'win' || s.result[2] === 'bj') this.S.burst(this.seats[i].f.pt(0, -232), '120,255,160'); });
  }

  update(dt) {
    this.updateSprites(dt);
    const st = this.st;
    if (st && st.phase === 'done' && !this.S.tableBusy) {
      st.auto -= dt;
      if (st.auto <= 0) this.newRound();
    }
  }

  specs() {
    if (!this.st) return this.setupSpecs(this.steppers());
    const st = this.st, out = [];
    if (st.phase === 'play' && st.active >= 0) {
      const s = st.seats[st.active], busy = this.tl.busy;
      out.push(...this.rowSpecs(this.seats[st.active], -425, [
        { key: 'hit', label: 'HIT', rgb: GREEN, r: 62, disabled: busy, press: () => this.hit() },
        { key: 'stand', label: 'STAND', rgb: RED, r: 62, disabled: busy, press: () => this.stand() },
        { key: 'dbl', label: 'DOUBLE', sub: 'one card', rgb: GOLD, r: 62, disabled: busy || s.hand.length !== 2, press: () => this.hit(true) },
      ], 145));
    } else if (st.phase === 'done') {
      for (const [id, x] of [['nextL', 470], ['nextR', 1450]]) {
        out.push({ id, x: x * (W / 1920), y: H / 2, r: 68, label: 'NEXT ROUND', rot: 'both', rgb: GREEN, pulse: true, ring: clamp(st.auto / 25, 0, 1), press: () => this.newRound() });
      }
    }
    out.push(...this.nameHolds(this.seats));
    return out;
  }

  render(ctx) {
    if (!this.st) {
      this.renderSetup(ctx, 'BLACKJACK', 'Beat the dealer to 21 without going over · dealer stands on 17 · lose = drink, win = hand out', this.steppers(), (i) => `seat ${i + 1}`);
      return;
    }
    const st = this.st, d = st.dealer;
    shade(ctx, W / 2, H / 2, 900, 520, 0.55);
    // dealer label
    let dl = 'DEALER';
    if (d.hand.length) {
      const shown = st.phase === 'dealer' || st.phase === 'done' ? d.hand : d.hand.slice(0, 1);
      const tv = bjTotal(shown).v;
      dl = st.phase === 'dealer' || st.phase === 'done' ? `DEALER ${tv > 21 ? `BUST (${tv})` : tv}` : `DEALER SHOWS ${tv}`;
    }
    both(ctx, dl, W / 2, H / 2, 128, { px: 34, color: '#ffd977', maxW: 300 });
    both(ctx, 'stands on 17', W / 2, H / 2, 166, { px: 22, weight: 600, color: '#bfe0c6', maxW: 260 });

    this.seats.forEach((seat, i) => {
      const s = st.seats[i], active = st.active === i && st.phase === 'play';
      let line3 = '', l3c = '#cfe8d4', rgb = null;
      if (active) { line3 = 'YOUR TURN'; l3c = '#ffe7a8'; }
      else if (s.result) { line3 = `${s.result[0]} · ${s.result[1]}`; l3c = s.result[2] === 'lose' ? '#ff9a9a' : s.result[2] === 'push' ? '#ffffff' : '#8dffb5'; rgb = s.result[2] === 'lose' ? RED : s.result[2] === 'push' ? null : GREEN; }
      this.S.plate(ctx, seat, { name: this.S.name(i), line2: `drank ${s.drank} · gave ${s.gave}`, line2px: 26, line3, line3c: l3c, active, rgb, hold: this.S.holdK(`nm${i}`) });
      // hand total / result above the cards, facing the player
      if (s.hand.length && s.spr.every((sp) => sp.settled || sp.t > sp.start + FLY)) {
        const tot = bjTotal(s.hand), p = seat.f.pt(0, -346);
        if (s.result && st.phase === 'done') {
          // short verdict above the cards; the plate below says what to drink / hand out
          const col = s.result[2] === 'lose' ? '#ff7b7b' : s.result[2] === 'push' ? '#ffffff' : '#7dffa8';
          const short = s.result[0] === 'DEALER BLACKJACK' ? 'LOSE' : s.result[0];
          text(ctx, short, p.x, p.y, { px: 36, color: col, rot: seat.f.rot, maxW: 190, glow: 'rgba(0,0,0,0.95)' });
        } else {
          const label = s.bust ? `BUST ${tot.v}` : s.bj ? 'BLACKJACK!' : `${tot.soft && tot.v < 21 ? 'soft ' : ''}${tot.v}${s.doubled ? ' · doubled' : ''}`;
          text(ctx, label, p.x, p.y, { px: 34, color: s.bust ? '#ff7b7b' : s.bj ? '#ffd257' : '#ffffff', rot: seat.f.rot, maxW: 210 });
        }
      }
    });
    for (const s of this.sweeping) s.draw(ctx);
    for (const s of this.sprites) s.draw(ctx);
  }
}

// ================================================================================ RIDE THE BUS

const BUS_Q = ['', 'RED OR BLACK?', 'HIGHER OR LOWER?', 'INSIDE OR OUTSIDE?', 'GUESS THE SUIT'];

class RideBus extends Game {
  constructor(S) {
    super(S);
    this.cfg = S.cfg('ridebus', { players: 4 });
    this.st = null;
    this.deck = [];
  }
  steppers() { return [{ label: 'PLAYERS', key: 'players', values: [1, 2, 3, 4, 5, 6, 7, 8] }]; }
  start() {
    const n = this.cfg.players;
    this.st = { n, active: 0, round: 1, phase: 'guess', stats: Array.from({ length: n }, () => ({ sips: 0, rides: 1, off: 0 })), msg: null };
    this.deck = newDeck();
    this.sprites = [];
  }
  stage() {
    const seat = this.seats[this.st.active];
    return new Frame(clamp(W / 2 + (seat.x - W / 2) * 0.35, 560, W - 560), H / 2, seat.side === 'top');
  }
  slot(k) { const f = this.stage(), p = f.pt((k - 1.5) * 180, -70); return { x: p.x, y: p.y, rot: f.rot, scale: 0.6 }; }

  options() {
    const r = this.st.round;
    if (r === 1) return [{ key: 'red', label: 'RED', rgb: RED }, { key: 'black', label: 'BLACK', rgb: WHITE }];
    if (r === 2) return [{ key: 'higher', label: 'HIGHER', rgb: GREEN }, { key: 'lower', label: 'LOWER', rgb: RED }];
    if (r === 3) return [{ key: 'inside', label: 'INSIDE', rgb: BLUE }, { key: 'outside', label: 'OUTSIDE', rgb: GOLD }];
    return ['H', 'S', 'D', 'C'].map((s) => ({ key: s, suit: s, rgb: isRed(s) ? RED : WHITE }));
  }

  guess(key) {
    const st = this.st;
    if (st.phase !== 'guess') return;
    if (!this.deck.length) { this.deck = newDeck(); this.S.say('NEW DECK', 'shuffled', GOLD, 1.4); }
    const card = this.deck.pop(), f = this.stage(), from = f.pt(470, -70);
    const s = new Sprite(card, this.slot(st.round - 1), { from: { x: from.x, y: from.y, scale: 0.45, rot: f.rot + 0.3 } });
    this.sprites.push(s);
    st.phase = 'reveal';
    st.msg = null;
    this.tl.add(FLY + FLIP + 0.1, () => this.judge(key, card, s));
  }

  judge(key, card, spr) {
    const st = this.st, c = this.sprites.map((s) => s.card), v = card.value, f = this.stage();
    let ok = false, why = 'WRONG!';
    if (st.round === 1) ok = isRed(card.suit) === (key === 'red');
    else if (st.round === 2) {
      const a = c[0].value;
      if (v === a) why = 'SAME CARD!'; else ok = (v > a) === (key === 'higher');
    } else if (st.round === 3) {
      const lo = Math.min(c[0].value, c[1].value), hi = Math.max(c[0].value, c[1].value);
      if (v === lo || v === hi) why = 'ON THE POST!'; else ok = (v > lo && v < hi) === (key === 'inside');
    } else ok = card.suit === key;
    const p = f.pt((st.round - 2.5) * 180, -70);
    if (ok) {
      spr.glow = '#3dff86';
      this.S.fx.burst(p.x, p.y, { count: 40, color: '120,255,160', speed: 340, size: 18 });
      if (st.round === 4) {
        st.phase = 'won';
        st.stats[st.active].off++;
        st.msg = ["YOU'RE OFF THE BUS!", 'hand out 5 sips'];
        this.S.celebrate(null, f.pt(0, 0));
      } else {
        sfx.play('chime', { pitch: 1 + st.round * 0.12 });
        st.round++;
        st.phase = 'guess';
        st.msg = ['CORRECT!', null];
      }
    } else {
      spr.glow = '#ff2b3a';
      const sips = st.round;
      st.stats[st.active].sips += sips;
      st.msg = [why, `DRINK ${sips} · back to the start`];
      st.phase = 'wrong';
      sfx.play('buzz');
      this.S.flashScreen('255,30,40');
      this.S.fx.ring(p.x, p.y, { color: '255,80,80', radius: 300, width: 14 });
      this.tl.add(2.4, () => {
        const f2 = this.stage(), to = f2.pt(470, -70);
        this.sweep(this.sprites, to.x, to.y);
        this.sprites = [];
        st.round = 1;
        st.stats[st.active].rides++;
        st.phase = 'guess';
      });
    }
  }

  nextPlayer() {
    const st = this.st;
    this.tl.clear();
    if (this.sprites.length) { const f = this.stage(), to = f.pt(470, -70); this.sweep(this.sprites, to.x, to.y); }
    this.sprites = [];
    st.active = (st.active + 1) % st.n;
    st.round = 1;
    st.phase = 'guess';
    st.msg = null;
    st.stats[st.active].rides++;
    sfx.play('whoosh', { vol: 0.5 });
  }

  update(dt) { this.updateSprites(dt); }

  specs() {
    if (!this.st) return this.setupSpecs(this.steppers());
    const st = this.st, f = this.stage(), out = [];
    const at = (lx, ly) => f.pt(lx, ly);
    if (st.phase === 'guess') {
      const opts = this.options(), gap = opts.length > 2 ? 165 : 300;
      opts.forEach((o, k) => {
        const p = at((k - (opts.length - 1) / 2) * gap, 215);
        out.push({ id: `bus${st.active}-${st.round}-${o.key}`, x: p.x, y: p.y, r: opts.length > 2 ? 62 : 74, rot: f.rot, pulse: true, pad: 8, ...o, press: () => this.guess(o.key) });
      });
      const p = at(-470, 215);
      out.push({ id: `busnext${st.active}`, x: p.x, y: p.y, r: 55, label: 'NEXT', sub: 'player', rgb: BLUE, rot: f.rot, confirm: st.round > 1, press: () => this.nextPlayer() });
    } else if (st.phase === 'won') {
      const p = at(0, 215);
      out.push({ id: `buswon${st.active}`, x: p.x, y: p.y, r: 76, label: 'NEXT', sub: 'PLAYER', rgb: GREEN, rot: f.rot, pulse: true, press: () => this.nextPlayer() });
    }
    out.push(...this.nameHolds(this.seats));
    return out;
  }

  render(ctx) {
    if (!this.st) {
      this.renderSetup(ctx, 'RIDE THE BUS', '4 calls in a row: red/black, higher/lower, inside/outside, suit · miss = drink the round number and start again', this.steppers(), (i) => `seat ${i + 1}`);
      return;
    }
    const st = this.st, f = this.stage();
    shade(ctx, f.ox, f.oy, 1300, 720, 0.6);
    this.seats.forEach((s, i) => {
      const k = st.stats[i], active = i === st.active;
      this.S.plate(ctx, s, { name: this.S.name(i), line2: `${k.sips} sip${k.sips === 1 ? '' : 's'}`, line3: active ? `ON THE BUS · round ${st.round}` : k.off ? `off the bus ×${k.off}` : '', line3c: active ? '#ffe7a8' : '#8dffb5', active, hold: this.S.holdK(`nm${i}`) });
    });
    f.enter(ctx);
    text(ctx, `${this.S.name(st.active)} · ROUND ${Math.min(st.round, 4)} OF 4`, 0, -250, { px: 34, color: '#ffd977', maxW: 820 });
    for (let k = 0; k < 4; k++) {
      const x = (k - 1.5) * 180;
      const cur = k === st.round - 1 && st.phase === 'guess';
      dashedCard(ctx, x, -70, 144, 204, cur ? `rgba(255,214,110,${0.6 + 0.4 * Math.sin(this.S.time * 4)})` : 'rgba(255,255,255,0.22)', cur ? 4 : 3);
      text(ctx, ['R/B', 'H/L', 'IN/OUT', 'SUIT'][k], x, -70, { px: 22, color: 'rgba(255,255,255,0.45)', glow: null });
    }
    // deck
    for (let k = 0; k < 3; k++) drawCard(ctx, null, 470 - k * 2, -70 - k * 3, { scale: 0.45, rot: 0.3, faceUp: false, shadow: k === 0 });
    const q = st.phase === 'guess' ? BUS_Q[st.round] : null;
    if (st.msg) {
      const bad = st.phase === 'wrong', won = st.phase === 'won';
      text(ctx, st.msg[0], 0, 64, { px: 52, color: bad ? '#ff6b6b' : won ? '#ffd257' : '#7dffa8', glow: bad ? 'rgba(255,40,40,0.9)' : 'rgba(0,0,0,0.9)', blur: 18, maxW: 900 });
      const sub = st.msg[1] || (q ? `next: ${q.toLowerCase()}` : null);
      if (sub) text(ctx, sub, 0, 116, { px: 32, weight: 700, color: '#fff', maxW: 900 });
    } else if (q) {
      text(ctx, q, 0, 80, { px: 50, color: '#fff', glow: 'rgba(255,220,140,0.7)', blur: 18, maxW: 900 });
    }
    ctx.restore();
    for (const s of this.sweeping) s.draw(ctx);
    for (const s of this.sprites) s.draw(ctx);
  }
}

// ============================================================================ BEAT THE DEALER

const rv = (c) => RANKS.indexOf(c.rank) + 1; // A=1 .. K=13

class BeatDealer extends Game {
  constructor(S) {
    super(S);
    this.cfg = S.cfg('beatdealer', { players: 4 });
    this.st = null;
    this.deck = [];
  }
  steppers() { return [{ label: 'PLAYERS', key: 'players', values: [2, 3, 4, 5, 6, 7, 8] }]; }
  start() {
    const n = this.cfg.players;
    this.st = { n, dealer: 0, guesser: 1 % n, misses: 0, phase: 'g1', g1: 0, hint: '', msg: null, board: Array.from({ length: 13 }, () => []), stats: Array.from({ length: n }, () => ({ drank: 0 })) };
    this.deck = newDeck();
    this.sprites = [];
    this.newCard();
  }
  next(i) { return (i + 1) % this.st.n; }
  stage() {
    const seat = this.seats[this.st.guesser];
    const top = seat.side === 'top'; // nudged toward the far side so the rank buttons clear the plates
    return new Frame(clamp(W / 2 + (seat.x - W / 2) * 0.3, 450, W - 450), H / 2 + (top ? 25 : -25), top);
  }

  newCard() {
    const st = this.st;
    if (!this.deck.length) {
      this.deck = newDeck();
      st.board = Array.from({ length: 13 }, () => []);
      this.S.say('NEW DECK', 'the board is cleared', GOLD, 1.8);
    }
    const f = this.stage(), p = f.pt(0, -66);
    this.myst = new Sprite(this.deck.pop(), { x: p.x, y: p.y, rot: f.rot, scale: 0.5 }, { from: { x: p.x, y: p.y, scale: 0.12, rot: f.rot + 1 }, up: false, fly: 0.45 });
    this.sprites = [this.myst];
    st.phase = 'g1';
    st.hint = '';
    st.msg = null;
  }

  pick(r) {
    const st = this.st, card = this.myst.card, v = rv(card);
    if (st.phase === 'g1') {
      if (r === v) return this.correct(1);
      st.g1 = r;
      st.hint = v > r ? 'HIGHER' : 'LOWER';
      st.phase = 'g2';
      sfx.play('tick');
      sfx.play(v > r ? 'chime' : 'pop', { pitch: v > r ? 1.3 : 0.7, vol: 0.5 });
    } else if (st.phase === 'g2') {
      if (r === v) return this.correct(2);
      this.miss(r);
    }
  }
  correct(k) {
    const st = this.st, n = k === 1 ? 5 : 3, f = this.stage(), p = f.pt(0, -66);
    this.myst.reveal();
    this.myst.glow = '#3dff86';
    st.misses = 0;
    st.stats[st.dealer].drank += n;
    st.msg = [`DEALER DRINKS ${n}!`, k === 1 ? 'first try!' : 'second try'];
    st.phase = 'result';
    sfx.play('win', { vol: 0.6 });
    this.S.fx.burst(p.x, p.y, { count: 70, color: '120,255,160', speed: 420, size: 22 });
    this.S.fx.ring(p.x, p.y, { color: '120,255,170', radius: 320 });
    this.tl.add(3, () => this.endCard());
  }
  miss(r) {
    const st = this.st, v = rv(this.myst.card), diff = Math.abs(v - r), f = this.stage(), p = f.pt(0, -66);
    this.myst.reveal();
    this.myst.glow = '#ff2b3a';
    st.stats[st.guesser].drank += diff;
    st.misses++;
    st.msg = [`DRINK ${diff}!`, `it was ${RANKS[v - 1]} · you said ${RANKS[r - 1]}`];
    st.phase = 'result';
    sfx.play('buzz');
    this.S.flashScreen('255,30,40');
    this.S.fx.ring(p.x, p.y, { color: '255,80,80', radius: 300, width: 14 });
    this.tl.add(3.2, () => this.endCard());
  }
  endCard() {
    const st = this.st;
    st.board[rv(this.myst.card) - 1].push(this.myst.card);
    if (st.misses >= 3) {
      st.dealer = this.next(st.dealer);
      st.misses = 0;
      st.guesser = this.next(st.dealer);
      this.S.say(`${this.S.name(st.dealer)} IS THE DEALER`, '3 misses in a row: the deal passes on', GOLD, 2.6);
      sfx.play('horn', { vol: 0.35 });
    } else {
      st.guesser = this.next(st.guesser);
      if (st.guesser === st.dealer) st.guesser = this.next(st.guesser);
    }
    this.newCard();
  }

  update(dt) { this.updateSprites(dt); }

  allowed(r) {
    const st = this.st;
    if (st.board[r - 1].length >= 4) return false;
    if (st.phase === 'g2') return st.hint === 'HIGHER' ? r > st.g1 : r < st.g1;
    return st.phase === 'g1';
  }

  specs() {
    if (!this.st) return this.setupSpecs(this.steppers());
    const st = this.st, f = this.stage(), out = [];
    if ((st.phase === 'g1' || st.phase === 'g2') && this.myst.settled) {
      for (let r = 1; r <= 13; r++) {
        const row = r <= 7 ? 0 : 1, k = row ? r - 8 : r - 1, n = row ? 6 : 7;
        const p = f.pt((k - (n - 1) / 2) * 124, row ? 264 : 150);
        out.push({ id: `rk${st.guesser}-${st.phase}-${r}`, x: p.x, y: p.y, r: 55, pad: 6, label: RANKS[r - 1], px: 40, rot: f.rot, rgb: st.phase === 'g2' ? GOLD : WHITE, pips: 4 - st.board[r - 1].length, disabled: !this.allowed(r), press: () => this.pick(r) });
      }
    }
    out.push(...this.nameHolds(this.seats));
    return out;
  }

  render(ctx) {
    if (!this.st) {
      this.renderSetup(ctx, 'BEAT THE DEALER', 'Guess the rank in 2 tries: dealer drinks 5 (first try) or 3 · miss twice = drink the difference · 3 misses and the deal passes on', this.steppers(), (i) => `seat ${i + 1}`);
      return;
    }
    const st = this.st, f = this.stage();
    shade(ctx, f.ox, f.oy, 1300, 760, 0.6);
    this.seats.forEach((s, i) => {
      const dealer = i === st.dealer, g = i === st.guesser;
      this.S.plate(ctx, s, {
        name: this.S.name(i), line2: `drank ${st.stats[i].drank}`, line2px: 30,
        line3: dealer ? `DEALER · misses ${'●'.repeat(st.misses)}${'○'.repeat(3 - st.misses)}` : g ? 'GUESSING' : '',
        line3c: dealer ? '#ffd257' : '#ffe7a8', active: g, rgb: dealer ? PURPLE : null, hold: this.S.holdK(`nm${i}`),
      });
    });
    f.enter(ctx);
    // board of played cards by rank
    for (let r = 0; r < 13; r++) {
      const x = (r - 6) * 68, cards = st.board[r];
      if (!cards.length) {
        dashedCard(ctx, x, -262, 50, 70, 'rgba(255,255,255,0.2)', 2);
        text(ctx, RANKS[r], x, -262, { px: 22, color: 'rgba(255,255,255,0.4)', glow: null });
      }
      cards.forEach((c, j) => drawCard(ctx, c, x, -262 - j * 8, { scale: 0.2, shadow: j === 0 }));
    }
    text(ctx, `DEALER: ${this.S.name(st.dealer)} · misses in a row ${st.misses}/3`, 0, -182, { px: 24, weight: 700, color: '#e2ccff', maxW: 860 });
    ctx.restore();
    for (const s of this.sprites) s.draw(ctx);
    f.enter(ctx);
    if (st.phase === 'g1') text(ctx, `${this.S.name(st.guesser)}: GUESS THE RANK`, 0, 60, { px: 42, color: '#fff', glow: 'rgba(255,220,140,0.7)', blur: 16, maxW: 860 });
    else if (st.phase === 'g2') text(ctx, `${st.hint} THAN ${RANKS[st.g1 - 1]} · last guess`, 0, 60, { px: 44, color: st.hint === 'HIGHER' ? '#7dffa8' : '#ffb86b', glow: 'rgba(0,0,0,0.9)', blur: 16, maxW: 860 });
    else if (st.msg) {
      const good = st.msg[0].startsWith('DEALER');
      text(ctx, st.msg[0], 0, 110, { px: 64, color: good ? '#7dffa8' : '#ff6b6b', glow: good ? 'rgba(40,255,120,0.8)' : 'rgba(255,40,40,0.9)', blur: 22, maxW: 860 });
      text(ctx, st.msg[1], 0, 180, { px: 34, weight: 700, color: '#fff', maxW: 860 });
    }
    if (st.phase === 'g2') {
      // big arrow next to the mystery card
      ctx.save();
      ctx.translate(150, -66);
      if (st.hint === 'LOWER') ctx.rotate(PI);
      ctx.fillStyle = st.hint === 'HIGHER' ? '#7dffa8' : '#ffb86b';
      ctx.shadowColor = 'rgba(0,0,0,0.8)';
      ctx.shadowBlur = 14;
      ctx.beginPath();
      ctx.moveTo(0, -50); ctx.lineTo(38, -6); ctx.lineTo(14, -6); ctx.lineTo(14, 46); ctx.lineTo(-14, 46); ctx.lineTo(-14, -6); ctx.lineTo(-38, -6);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }
}

// ======================================================================================= SCENE

const GAMES = [
  { key: 'poker', title: 'POKER NIGHT', sub: "Hold'em with your real cards", cls: Poker },
  { key: 'blackjack', title: 'BLACKJACK', sub: '1-6 players vs the dealer', cls: Blackjack },
  { key: 'ridebus', title: 'RIDE THE BUS', sub: '4 calls · miss = drink', cls: RideBus },
  { key: 'beatdealer', title: 'BEAT THE DEALER', sub: 'guess the rank in 2 tries', cls: BeatDealer },
];
const TILE = { w: 340, h: 400, gap: 40 };
const ICONS = {
  poker: [{ rank: 'A', suit: 'S' }, { rank: 'A', suit: 'H' }],
  blackjack: [{ rank: 'A', suit: 'S' }, { rank: 'K', suit: 'H' }],
  ridebus: [{ rank: '4', suit: 'D' }, { rank: '9', suit: 'C' }, { rank: 'Q', suit: 'H' }],
  beatdealer: [{ rank: '7', suit: 'S' }, null],
};

export default class CardTableScene {
  static id = 'cards';
  static touchFx = false; // touch FX layer (touchfx.js) off: precise UI / own touch feedback
  static title = 'Card Table';
  static kind = 'game';
  static backdrop = { image: 'bg-felt.jpg', fx: 'still', dim: 0.78, snow: 0.12, vignette: 0.4, veil: 0.3, atmos: [0.2, 0.13, 0.07], edgeFrost: 0.35 };

  constructor(app) {
    this.app = app;
    W = this.W = app.W;
    H = this.H = app.H;
    this.fx = new Sparkles();
    this.confetti = new Confetti();
    this.buttons = new TouchButtons(W, H);
    this.tl = new Timeline();
    this.time = 0;
    this.holds = new Map();
    this.games = {};
    this.mode = 'picker';
    this.reset(true);
  }

  reset(first = false) {
    if (!first) { try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* ignore */ } }
    this.games = {};
    for (const g of GAMES) this.games[g.key] = new g.cls(this);
    this.mode = 'picker';
    this.banner = null;
    this.flash = null;
    this.confirm = null;
    this.party = 0;
    this.tl.clear();
    this.buttons.reset();
    this.holds.clear();
  }

  // ---- shared services for the games
  cfg(key, defaults) {
    const c = this.app.config;
    if (!c.cardTable || typeof c.cardTable !== 'object') c.cardTable = {};
    c.cardTable[key] = { ...defaults, ...(c.cardTable[key] || {}) };
    return c.cardTable[key];
  }
  saveCfg() { this.app.saveConfig && this.app.saveConfig(); }
  name(i) {
    const n = this.app.config.cardTable?.names?.[i];
    return (n && String(n).trim()) || `PLAYER ${i + 1}`;
  }
  setName(i, v) {
    this.cfg('x', {});
    const c = this.app.config.cardTable;
    c.names = Array.isArray(c.names) ? c.names : [];
    c.names[i] = String(v).toUpperCase().slice(0, 12);
    this.saveCfg();
    sfx.play('chime');
  }
  rename(seat) {
    const ui = this.app.tableui;
    if (!ui) return;
    ui.openTextInput(seat.side, `Seat ${seat.i + 1}: your name`, this.name(seat.i).startsWith('PLAYER ') ? '' : this.name(seat.i), (v) => this.setName(seat.i, v));
  }
  seatsFor(g) { return g.seats; }
  get tableBusy() { return !!(this.app.tableui && this.app.tableui.panel); }
  holdK(id) { const h = this.holds.get(id); return h && !h.fired ? clamp((h.t - 0.25) / (HOLD_T - 0.25), 0, 1) : 0; }
  say(title, sub = '', rgb = GOLD, life = 2.2) { this.banner = { title, sub, rgb, t: 0, life }; }
  flashScreen(rgb) { this.flash = { rgb, t: 0 }; }
  burst(p, color) { this.fx.burst(p.x, p.y, { count: 36, color, speed: 300, size: 18 }); this.app.backdrop?.splash(p.x / W, p.y / H, 0.6, 1); }
  celebrate(title, at = { x: W / 2, y: H / 2 }) {
    if (title) this.say(title, 'well played!', GOLD, 4);
    this.party = 3.5;
    this.confetti.burst(at.x, at.y, 220, 1000);
    sfx.play('win');
    sfx.play('cheer', { vol: 0.7 });
    this.app.backdrop?.splash(at.x / W, at.y / H, 2, 3);
  }

  go(mode) {
    this.mode = mode;
    this.buttons.reset();
    this.holds.clear();
    this.confirm = null;
    this.banner = null;
    sfx.play('whoosh', { vol: 0.5 });
    if (mode !== 'picker') sfx.play('card');
  }

  get game() { return this.mode === 'picker' ? null : this.games[this.mode]; }

  // ---- buttons (declarative: games return specs every frame; ids are stable per seat/state)
  specs() {
    const g = this.game, out = [];
    if (!g) {
      GAMES.forEach((G, k) => {
        const x = W / 2 + (k - 1.5) * (TILE.w + TILE.gap);
        out.push({ id: `pick-${G.key}`, shape: 'rect', x0: x - TILE.w / 2, y0: H / 2 - TILE.h / 2, x1: x + TILE.w / 2, y1: H / 2 + TILE.h / 2, draw: false, press: () => this.go(G.key) });
      });
      return out;
    }
    out.push(...g.specs());
    const end = (id, x, y, label, rgb, press, confirm) => ({ id, x, y, r: 55, label, rot: 'both', rgb, press, confirm, px: 19 });
    out.push(end('gamesL', 72, H / 2 - 72, '◀ GAMES', BLUE, () => this.go('picker')));
    out.push(end('gamesR', W - 72, H / 2 + 72, '◀ GAMES', BLUE, () => this.go('picker')));
    if (g.inProgress) {
      out.push(end('restartL', 72, H / 2 + 72, 'RESTART', RED, () => this.restartGame(), true));
      out.push(end('restartR', W - 72, H / 2 - 72, 'RESTART', RED, () => this.restartGame(), true));
    }
    return out;
  }

  restartGame() {
    const g = this.game;
    if (!g) return;
    g.restart();
    this.banner = null;
    this.buttons.reset();
    sfx.play('whoosh');
  }

  update(dt, field) {
    this.time += dt;
    this.fx.update(dt);
    this.confetti.update(dt);
    this.tl.update(dt);
    if (this.banner && (this.banner.t += dt) > this.banner.life) this.banner = null;
    if (this.flash && (this.flash.t += dt) > 1.1) this.flash = null;
    if (this.confirm && (this.confirm.t -= dt) <= 0) this.confirm = null;
    if (this.party > 0) {
      this.party -= dt;
      if (Math.random() < dt * 4) {
        const x = rand(200, W - 200), y = rand(200, H - 200);
        this.confetti.burst(x, y, 60, 700);
        sfx.play('pop', { x: x / W, vol: 0.4, pitch: rand(0.8, 1.3) });
      }
    }
    const g = this.game;
    if (g) g.update(dt);

    const specs = this.specs();
    const live = specs.filter((s) => s.press && !s.disabled);
    const targets = live.map((s) => ({ id: s.id, hit: hitTest(s) }));
    const id = this.buttons.update(dt, field, targets, !this.tableBusy);
    // forget buttons that aren't showing, so one that re-appears under a resting hand stays disarmed
    const keep = new Set(targets.map((t) => t.id));
    for (const k of [...this.buttons.state.keys()]) if (!keep.has(k)) this.buttons.state.delete(k);
    if (id) {
      const s = live.find((q) => q.id === id);
      if (s.confirm && (!this.confirm || this.confirm.id !== id)) {
        this.confirm = { id, t: 3 };
        sfx.play('tick', { pitch: 0.8 });
      } else {
        this.confirm = null;
        sfx.play('click', { x: clamp((s.x ?? s.x0) / W, 0, 1) });
        s.press();
      }
    }
    this.updateHolds(dt, field, specs.filter((s) => s.hold));
  }

  updateHolds(dt, field, specs) {
    const pts = this.tableBusy ? [] : field.touches.map((b) => ({ x: b.x * W, y: b.y * H }));
    const seen = new Set();
    for (const s of specs) {
      seen.add(s.id);
      let h = this.holds.get(s.id);
      if (!h) this.holds.set(s.id, (h = { t: 0, gap: 0, fired: false }));
      const r = s.hold.rect, on = pts.some((p) => p.x > r.x0 && p.x < r.x1 && p.y > r.y0 && p.y < r.y1);
      if (on) { h.gap = 0; if (!h.fired) h.t += dt; }
      else if ((h.gap += dt) > 0.3) { h.t = 0; h.fired = false; }
      if (!h.fired && h.t >= HOLD_T) { h.fired = true; h.t = 0; s.hold.fn(); }
    }
    for (const k of [...this.holds.keys()]) if (!seen.has(k)) this.holds.delete(k);
  }

  onEvent(name) {
    if (name === 'bounce') this.fx.ring(W / 2, H / 2, { radius: 320, color: '255,220,140' });
  }

  // ---- drawing
  render(ctx) {
    const g = this.game;
    if (!g) this.renderPicker(ctx);
    else g.render(ctx);
    for (const s of this.specs()) if (s.draw !== false && !s.hold) this.drawButton(ctx, s);
    // hover: every live button / tile pre-glows under a hand held above it; only a touch presses
    for (const s of this.specs()) {
      if (!s.press || s.disabled) continue;
      const hv = this.buttons.hover(s.id);
      if (hv < 0.02) continue;
      if (s.shape === 'rect') hoverFrame(ctx, (s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2, s.x1 - s.x0, s.y1 - s.y0, hv, { rgb: s.rgb || GOLD, t: this.time, r: 24 });
      else hoverHalo(ctx, s.x, s.y, s.r, hv, { rgb: s.rgb || GOLD, t: this.time });
    }
    if (!(g && g.ranksOpen > 0)) this.renderBanner(ctx);
    this.fx.render(ctx);
    this.confetti.render(ctx);
    if (this.flash) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.pow(1 - this.flash.t / 1.1, 2) * 0.45;
      ctx.fillStyle = `rgb(${this.flash.rgb})`;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
  }

  // name plate at a seat: name, a big line, a status line; glows when it's that player's turn
  plate(ctx, seat, o) {
    const t = this.time, x = -PW / 2, y = -PH - 18;
    seat.f.enter(ctx);
    ctx.globalAlpha = o.dim ? 0.55 : 1;
    const rgb = o.rgb || (o.active ? GOLD : null), pulse = 0.5 + 0.5 * Math.sin(t * 5);
    if (o.active) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.35 + 0.2 * pulse;
      ctx.drawImage(glowSprite(GOLD), -PW, y - 80, PW * 2, PH + 160);
      ctx.restore();
    }
    roundRectPath(ctx, x, y, PW, PH, 18);
    ctx.fillStyle = 'rgba(8,13,11,0.82)';
    ctx.fill();
    ctx.save();
    if (rgb) {
      ctx.shadowColor = `rgb(${rgb})`;
      ctx.shadowBlur = 16 + (o.active ? 16 * pulse : 0);
      ctx.strokeStyle = `rgba(${rgb},${o.active ? 0.7 + 0.3 * pulse : 0.9})`;
      ctx.lineWidth = 5;
    } else {
      ctx.strokeStyle = 'rgba(255,220,150,0.35)';
      ctx.lineWidth = 2;
    }
    ctx.stroke();
    ctx.restore();
    text(ctx, o.name, 0, y + 28, { px: 30, maxW: PW - 34 });
    if (o.line2) text(ctx, o.line2, 0, y + 70, { px: o.line2px || 38, maxW: PW - 30, color: o.line2c || '#ffd977' });
    if (o.line3) text(ctx, o.line3, 0, y + 108, { px: 21, weight: 700, maxW: PW - 26, color: o.line3c || '#cfe8d4' });
    if (o.hold > 0) {
      ctx.fillStyle = 'rgba(255,255,255,0.2)';
      ctx.fillRect(x + 20, y + 47, PW - 40, 6);
      ctx.fillStyle = '#ffd257';
      ctx.fillRect(x + 20, y + 47, (PW - 40) * o.hold, 6);
      text(ctx, 'keep holding to rename', 0, y - 18, { px: 20, weight: 700, color: '#ffe7a8' });
    }
    ctx.restore();
  }

  drawButton(ctx, s) {
    const glow = this.buttons.glow(s.id), hover = this.buttons.hover(s.id), t = this.time;
    const rgb = s.rgb || GOLD, armed = this.confirm && this.confirm.id === s.id;
    const pulse = s.pulse && !s.disabled ? 0.5 + 0.5 * Math.sin(t * 3.5) : 0;
    const r = s.r * (1 + glow * 0.07 + hover * 0.03);
    ctx.save();
    ctx.globalAlpha = s.disabled ? 0.3 : 1;
    if (!s.disabled) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.28 + 0.2 * pulse + 0.45 * glow + (armed ? 0.4 : 0);
      const g = r * 3;
      ctx.drawImage(glowSprite(armed ? RED : rgb), s.x - g / 2, s.y - g / 2, g, g);
      ctx.restore();
    }
    ctx.fillStyle = 'rgba(6,10,8,0.82)';
    ctx.beginPath();
    ctx.arc(s.x, s.y, r, 0, PI * 2);
    ctx.fill();
    const grd = ctx.createRadialGradient(s.x, s.y - r * 0.3, r * 0.1, s.x, s.y, r);
    grd.addColorStop(0, `rgba(${rgb},${0.32 + 0.4 * glow + (s.on ? 0.3 : 0)})`);
    grd.addColorStop(1, `rgba(${rgb},${0.08 + 0.15 * hover})`);
    ctx.fillStyle = grd;
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = armed ? `rgba(${RED},1)` : `rgba(${rgb},${0.75 + 0.25 * pulse})`;
    ctx.shadowColor = `rgb(${armed ? RED : rgb})`;
    ctx.shadowBlur = 14 + 10 * pulse;
    ctx.stroke();
    ctx.shadowBlur = 0;
    if (s.ring != null) {
      ctx.strokeStyle = `rgba(${rgb},0.9)`;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(s.x, s.y, r + 12, -PI / 2, -PI / 2 + PI * 2 * s.ring);
      ctx.stroke();
    }
    const label = armed ? 'SURE?' : s.label;
    const rot = s.rot === 'both' ? 0 : s.rot || 0;
    if (s.icon) {
      text(ctx, s.icon, s.x, s.y + 2, { px: r * 1.1, weight: 900, rot, glow: `rgb(${rgb})`, blur: 10 });
    } else if (s.suit) {
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(rot);
      drawSuit(ctx, s.suit, 0, 0, r * 1.0, isRed(s.suit) ? '#ff4a52' : '#f2f2f2');
      ctx.restore();
    } else if (s.rot === 'both') {
      const px = s.px || r * 0.3;
      both(ctx, label, s.x, s.y, Math.max(px * 0.75, r * 0.27), { px, maxW: r * 1.6, glow: `rgb(${rgb})`, blur: 8 });
    } else if (s.sub && !armed) {
      const f = new Frame(s.x, s.y, rot !== 0);
      const a = f.pt(0, -r * 0.18), b = f.pt(0, r * 0.32);
      text(ctx, label, a.x, a.y, { px: s.px || r * 0.42, maxW: r * 1.62, rot, glow: `rgb(${rgb})`, blur: 8 });
      text(ctx, s.sub, b.x, b.y, { px: r * 0.3, weight: 700, maxW: r * 1.5, rot, color: '#f2f2f2' });
    } else {
      text(ctx, label, s.x, s.y + 1, { px: s.px || r * 0.4, maxW: r * 1.62, rot, glow: `rgb(${rgb})`, blur: 8 });
    }
    if (s.pips != null) {
      const f = new Frame(s.x, s.y, rot !== 0);
      for (let k = 0; k < 4; k++) {
        const p = f.pt((k - 1.5) * 12, r * 0.62);
        ctx.fillStyle = k < s.pips ? '#ffffff' : 'rgba(255,255,255,0.2)';
        ctx.beginPath();
        ctx.arc(p.x, p.y, 3.6, 0, PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  renderBanner(ctx) {
    const b = this.banner;
    if (!b) return;
    const a = clamp(b.t * 5, 0, 1) * clamp((b.life - b.t) * 3, 0, 1), pop = 1 + Math.max(0, 0.2 - b.t) * 1.5;
    ctx.save();
    ctx.globalAlpha = a;
    for (const flip of [false, true]) {
      const f = new Frame(W / 2, H / 2, flip);
      f.enter(ctx);
      ctx.scale(pop, pop);
      ctx.font = F(44, 900);
      const w = Math.min(820, Math.max(ctx.measureText(b.title).width, b.sub ? 380 : 0) + 80);
      pill(ctx, 0, 62, w, b.sub ? 104 : 70, 'rgba(6,10,8,0.88)', `rgba(${b.rgb},0.9)`);
      text(ctx, b.title, 0, b.sub ? 44 : 62, { px: 44, weight: 900, color: '#fff', glow: `rgb(${b.rgb})`, blur: 16, maxW: 760 });
      if (b.sub) text(ctx, b.sub, 0, 88, { px: 24, weight: 700, color: '#e8f4ea', maxW: 760 });
      ctx.restore();
    }
    ctx.restore();
  }

  renderPicker(ctx) {
    const t = this.time;
    shade(ctx, W / 2, H / 2, 1800, 760, 0.6);
    both(ctx, 'CARD TABLE', W / 2, H / 2, 268, { px: 60, color: '#ffd977', glow: 'rgba(255,170,40,0.75)', blur: 22 });
    both(ctx, 'tap a game to play', W / 2, H / 2, 318, { px: 26, weight: 600, color: '#cfe8d4' });
    GAMES.forEach((G, k) => {
      const x = W / 2 + (k - 1.5) * (TILE.w + TILE.gap), y = H / 2, id = `pick-${G.key}`;
      const glow = this.buttons.glow(id), hov = this.buttons.hover(id), pulse = 0.5 + 0.5 * Math.sin(t * 2 + k);
      const live = this.games[G.key].inProgress;
      ctx.save();
      roundRectPath(ctx, x - TILE.w / 2, y - TILE.h / 2, TILE.w, TILE.h, 30);
      ctx.fillStyle = 'rgba(6,14,10,0.78)';
      ctx.fill();
      ctx.fillStyle = `rgba(255,206,96,${0.06 + 0.1 * hov + 0.25 * glow})`;
      ctx.fill();
      ctx.shadowColor = 'rgba(255,206,96,0.9)';
      ctx.shadowBlur = 14 + 10 * pulse + 30 * glow;
      ctx.strokeStyle = `rgba(255,206,96,${0.55 + 0.3 * pulse + 0.3 * glow})`;
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.shadowBlur = 0;
      roundRectPath(ctx, x - TILE.w / 2 + 12, y - TILE.h / 2 + 12, TILE.w - 24, TILE.h - 24, 22);
      ctx.strokeStyle = 'rgba(255,220,140,0.3)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
      // icon: a little fan of cards (plus chips for poker)
      const icon = ICONS[G.key];
      icon.forEach((c, j) => {
        const o = j - (icon.length - 1) / 2;
        drawCard(ctx, c, x + o * 52, y + Math.abs(o) * 8, { scale: 0.3, rot: o * 0.22 + Math.sin(t * 1.5 + k) * 0.03, faceUp: !!c });
      });
      if (G.key === 'poker') { chipStack(ctx, x - 92, y + 50, 4, 16); chipStack(ctx, x + 92, y - 40, 3, 16); }
      if (G.key === 'beatdealer') { text(ctx, '?', x + 26, y + 4, { px: 64, color: '#ffd977', glow: 'rgba(0,0,0,0.9)' }); }
      both(ctx, G.title, x, y, 150, { px: 38, color: '#fff', glow: 'rgba(255,190,60,0.6)', blur: 14, maxW: TILE.w - 40 });
      both(ctx, live ? '▶ IN PROGRESS · tap to resume' : G.sub, x, y, 106, { px: 22, weight: 700, color: live ? '#8dffb5' : '#cfe8d4', maxW: TILE.w - 40 });
    });
  }
}

function hitTest(s) {
  if (s.shape === 'rect') { const p = s.pad ?? 10; return (x, y) => x > s.x0 - p && x < s.x1 + p && y > s.y0 - p && y < s.y1 + p; }
  const rr = (s.r + (s.pad ?? 12)) ** 2;
  return (x, y) => (x - s.x) ** 2 + (y - s.y) ** 2 < rr;
}
