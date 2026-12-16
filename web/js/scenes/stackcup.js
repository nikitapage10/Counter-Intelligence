// STACK CUP
// A cup-stacking race with the REAL cups. RED stands at the left end, GREEN at the right end.
// Each team lines its cups up in its projected PASS LANE; on GO they pass them down and stack
// them all into ONE tower in their STACK RING. First team STACKED wins, the losers drink.
// SPEED STACK is the solo time trial: one player, one end, a local leaderboard (localStorage).
//
// How stacking is detected (the cup tracker sees a nested stack as ONE object, and a stack that
// is being touched / just changed height is not "still", so it blinks out of the tracker):
//   count = cups that left the team's half-table ("loose" cups, outside the ring) AND were then
//   delivered to the ring. A cup vanishing from the lane goes into an "in hand" queue; it is
//   credited to the stack when a hand visit to the ring ends (touch / hover / changing height or
//   occlusion inside the ring), or after a few seconds of ring activity. A cup reappearing loose
//   cancels an in-hand cup (or takes one off the stack). The count can never exceed
//   total - loose cups. STACKED needs: count = total, no loose cups, nothing in hand, the ring
//   quiet and something standing in it (a tracked cup, an object blob of any height, or tall
//   occlusion). The stack position is tracked inside the ring and the ring follows it a little.
//   On-table +1 / −1 buttons per team correct anything the sensor gets wrong.

import { Sparkles, glowSprite, clamp, rand } from '../fx.js';
import { sfx } from '../sfx.js';
import { Confetti, shade, fmtTime } from './games-common.js';
import { ROT, face, label, panel, Btn, drawBtn, toCanvas, beatBump, Shake, roundRect } from './arcade-common.js';

const TEAM = [
  { name: 'RED', rgb: '255,70,95', hex: '#ff465f' },
  { name: 'GREEN', rgb: '60,235,140', hex: '#3ceb8c' },
];
const SOLO = { name: 'YOU', rgb: '255,205,80', hex: '#ffcd50' };
const ZONE_R = 150; // stack ring radius (px) ~ 17 cm
const END_X = 210; // ring centre distance from the end
const LANE = { x0: 420, x1: 850, rowGap: 104 }; // pass lane, measured from the team's end
const MIN_CUPS = 3, MAX_CUPS = 10;
const LB_KEY = 'counter-intelligence-stackcup-v1';
const ADJ = ['Frosty', 'Jolly', 'Turbo', 'Sneaky', 'Mighty', 'Sparkly', 'Cosmic', 'Speedy', 'Fuzzy', 'Golden', 'Rowdy', 'Merry', 'Icy', 'Spicy', 'Zippy', 'Nifty'];
const NOUN = ['Falcon', 'Moose', 'Yeti', 'Reindeer', 'Penguin', 'Elf', 'Narwhal', 'Snowman', 'Otter', 'Bison', 'Walrus', 'Ferret', 'Llama', 'Gnome', 'Husky', 'Panda'];
// New Year's Eve mode (config.theme !== 'christmas'): no Christmas words, more party ones.
const ADJ_NYE = ['Frosty', 'Turbo', 'Sneaky', 'Mighty', 'Sparkly', 'Cosmic', 'Speedy', 'Golden', 'Rowdy', 'Midnight', 'Fizzy', 'Glitter', 'Bubbly', 'Dazzling', 'Icy', 'Zippy'];
const NOUN_NYE = ['Falcon', 'Moose', 'Yeti', 'Confetti', 'Penguin', 'Disco Ball', 'Narwhal', 'Firework', 'Otter', 'Bison', 'Party Hat', 'Noisemaker', 'Llama', 'Sparkler', 'Husky', 'Panda'];
const pick = (a) => a[(Math.random() * a.length) | 0];
const randomName = (app) => ((app?.config?.theme || 'newyear') !== 'christmas'
  ? `${pick(ADJ_NYE)} ${pick(NOUN_NYE)}`
  : `${pick(ADJ)} ${pick(NOUN)}`);

// ------------------------------------------------------------------------------ stack tracker
// Counts the cups one team has delivered into its stack ring. See the header for the idea.
class StackTracker {
  constructor(side, home) {
    this.side = side;
    this.home = home; // {x, y} px
    this.reset(6);
  }

  reset(total) {
    this.total = total;
    this.credited = 0;
    this.manual = 0;
    this.loose = 0;
    this.looseCand = 0;
    this.looseStable = 0;
    this.inHand = []; // timestamps of cups that left the lane and haven't been credited yet
    this.visitT = 0;
    this.quietT = 9;
    this.anchor = { ...this.home };
    this.presence = false;
    this.occSlow = 0;
    this.doneT = 0;
    this.time = 0;
    this.stackH = 0;
    this.started = false;
  }

  get count() {
    return clamp(Math.min(this.credited, this.total - this.loose) + this.manual, 0, this.total);
  }

  get done() { return this.doneT > 0.4; }

  inHalf(x, W) { return this.side === 0 ? x < W / 2 : x > W / 2; }

  // Call at GO: whatever is loose now is the starting lane; cups already in the ring count.
  start(cups, W) {
    this.started = true;
    const loose = cups.filter((c) => this.inHalf(c.x, W) && !this.inRing(c)).length;
    this.loose = this.looseCand = loose;
    this.credited = cups.filter((c) => this.inRing(c)).length;
    this.inHand = [];
    this.manual = 0;
    this.doneT = 0;
  }

  inRing(c) { return Math.hypot(c.x - this.anchor.x, c.y - this.anchor.y) < ZONE_R * 1.05; }

  // Seen loose cups in this half (outside the ring), for setup screens.
  seen(cups, W) { return cups.filter((c) => this.inHalf(c.x, W) && !this.inRing(c)).length; }

  update(dt, cups, field, W, H) {
    this.time += dt;
    const { home } = this;
    // --- evidence inside the ring: tracked cups, object blobs (any height), grid cells
    let cand = null, cd = ZONE_R * 1.3;
    for (const c of cups) {
      const d = Math.hypot(c.x - home.x, c.y - home.y);
      if (d < cd) { cd = d; cand = c; }
    }
    let objH = 0;
    for (const o of field.objects) {
      const x = o.x * W, y = o.y * H, d = Math.hypot(x - home.x, y - home.y);
      if (d < ZONE_R * 1.3) { objH = Math.max(objH, o.height || 0); if (!cand || d < cd) { cd = d; cand = { x, y }; } }
    }
    const cols = field.cols, rows = field.rows;
    const cx = (this.anchor.x / W) * cols, cy = (this.anchor.y / H) * rows, rc = (ZONE_R / W) * cols;
    let hov = 0, occ = 0, obj = 0;
    for (let gy = Math.max(0, Math.floor(cy - rc)); gy <= Math.min(rows - 1, Math.ceil(cy + rc)); gy++) {
      for (let gx = Math.max(0, Math.floor(cx - rc)); gx <= Math.min(cols - 1, Math.ceil(cx + rc)); gx++) {
        if ((gx + 0.5 - cx) ** 2 + (gy + 0.5 - cy) ** 2 > rc * rc) continue;
        const i = gy * cols + gx;
        if (field.hover[i] > 0.5) hov++;
        if (field.occluded[i]) occ++;
        if (field.object[i] > 0.5) obj++;
      }
    }
    this.presence = !!cand || occ > 6 || obj > 6;
    this.stackH = objH;
    const target = cand || home;
    const k = Math.min(1, dt * (cand ? 4 : 0.6));
    this.anchor.x += (target.x - this.anchor.x) * k;
    this.anchor.y += (target.y - this.anchor.y) * k;
    const dx = this.anchor.x - home.x, dy = this.anchor.y - home.y, dl = Math.hypot(dx, dy);
    if (dl > 70) { this.anchor.x = home.x + (dx / dl) * 70; this.anchor.y = home.y + (dy / dl) * 70; }

    // --- activity: a hand at the ring, the stack itself moving (reads as hover), occlusion changing
    const near = (b) => Math.hypot(b.x * W - this.anchor.x, b.y * H - this.anchor.y) < ZONE_R + 30;
    const occChange = Math.abs(occ - this.occSlow) > 5;
    this.occSlow += (occ - this.occSlow) * Math.min(1, dt * 2);
    const active = field.touches.some(near) || field.hovers.some(near) || hov > 4 || occChange;
    this.active = active;
    if (!this.started) return;

    // --- loose cups in the half, debounced
    const looseRaw = this.seen(cups, W);
    if (looseRaw !== this.looseCand) { this.looseCand = looseRaw; this.looseStable = 0; } else this.looseStable += dt;
    if (this.looseStable > 0.4 && this.looseCand !== this.loose) {
      const d = this.looseCand - this.loose;
      this.loose = this.looseCand;
      for (let i = 0; i < -d; i++) this.inHand.push(this.time);
      for (let i = 0; i < d; i++) {
        if (this.inHand.length) this.inHand.pop(); // put back down
        else if (this.credited > 0) this.credited--; // came back off the stack
      }
    }

    // --- credit in-hand cups to the stack
    if (active) {
      this.visitT += dt;
      this.quietT = 0;
      while (this.inHand.length && this.time - this.inHand[0] > 3.5) this.credit(); // long busy visit
    } else {
      this.quietT += dt;
      if (this.visitT > 0.12 && this.quietT > 0.3) { if (this.inHand.length) this.credit(); this.visitT = 0; }
      if (this.quietT > 6 && this.presence) while (this.inHand.length && this.time - this.inHand[0] > 6) this.credit();
    }

    // --- finished?
    const manualDone = this.manual > 0 && this.count >= this.total;
    const autoDone = this.count >= this.total && this.loose === 0 && !this.inHand.length && this.quietT > 0.6 && this.presence;
    this.doneT = manualDone || autoDone ? this.doneT + dt : 0;
  }

  credit() {
    this.inHand.shift();
    this.credited = Math.min(this.total, this.credited + 1);
  }

  adjust(d) {
    const before = this.count;
    this.manual += d;
    // keep the manual offset within what can be shown
    const base = clamp(Math.min(this.credited, this.total - this.loose), 0, this.total);
    this.manual = clamp(this.manual, -base, this.total - base);
    if (this.count < this.total) this.doneT = 0;
    return this.count !== before;
  }
}

// ------------------------------------------------------------------------------ leaderboard
function loadBoard() {
  try { return JSON.parse(localStorage.getItem(LB_KEY)) || {}; } catch (e) { return {}; }
}
function saveBoard(b) {
  try { localStorage.setItem(LB_KEY, JSON.stringify(b)); } catch (e) { /* private mode */ }
}

export default class StackCupScene {
  static id = 'stackcup';
  static touchFx = 'touch'; // touch FX layer: trails + ripples, no cup glow (cups / table are game pieces)
  static title = 'Stack Cup';
  static kind = 'game';
  static backdrop = { image: 'bg-stackcup.jpg', fx: 'still', dim: 0.75, snow: 0.08, veil: 0.32, atmos: [0.06, 0.04, 0.08], edgeFrost: 0.35, vignette: 0.4 };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.ownSounds = true;
    this.fx = new Sparkles();
    this.confetti = new Confetti();
    this.shake = new Shake();
    this.time = 0;
    this.perTeam = 6;
    this.trackers = [0, 1].map((s) => new StackTracker(s, { x: this.endX(s, END_X), y: this.H / 2 }));
    const B = (r, o) => [new Btn(0, 0, r, o), new Btn(0, 0, r, o)];
    this.btn = {
      race: B(88, { cooldown: 1 }),
      solo: B(88, { cooldown: 1 }),
      minus: B(56, { cooldown: 0.3 }),
      plus: B(56, { cooldown: 0.3 }),
      ready: B(78, { cooldown: 0.8 }),
      back: B(52, { cooldown: 1 }),
      name: B(66, { cooldown: 0.5 }),
      sub: B(56, { cooldown: 0.5 }), // −1 correction
      add: B(56, { cooldown: 0.5 }), // +1 correction
      stop: B(92, { cooldown: 1 }),
      quit: B(52, { hold: 1 }),
      again: B(80, { cooldown: 1 }),
      menu: B(56, { cooldown: 1 }),
      discard: B(52, { hold: 1 }),
    };
    this.name = randomName(this.app);
    this.nameTheme = this.app.config.theme || 'newyear';
    this.board = loadBoard();
    this.chase = 0;
    this.reset();
  }

  reset() {
    const theme = this.app.config.theme || 'newyear';
    if (theme !== this.nameTheme) { this.nameTheme = theme; this.name = randomName(this.app); } // theme switched: re-roll the name
    this.go('menu');
    this.mode = 'race';
    this.ready = [false, false];
    this.soloSide = 0;
    this.raceT = 0;
    this.winner = -1;
    this.finish = [null, null];
    this.prevCount = [0, 0];
    this.result = null;
    this.trackers.forEach((t) => t.reset(this.perTeam));
    this.app.backdrop?.tweak?.({ tint: [1, 1, 1] });
  }

  go(state) { this.state = state; this.stateT = 0; }

  // ------------------------------------------------------------------ geometry
  endX(side, inset) { return side === 0 ? inset : this.W - inset; }
  endRot(side) { return side === 0 ? ROT.left : ROT.right; }
  // a point in the reader frame of an end, frame centred on the ring home
  P(side, lx, ly) { return toCanvas(this.endX(side, END_X), this.H / 2, this.endRot(side), lx, ly); }
  playing(side) { return this.mode === 'race' || side === this.soloSide; }
  teamOf(side) { return this.mode === 'race' ? TEAM[side] : SOLO; }

  // Lane slot centres (px) for a team: two rows, from the far end of the lane toward the ring.
  slots(side) {
    const n = this.perTeam, perRow = Math.ceil(n / 2), out = [];
    const span = LANE.x1 - LANE.x0 - 96, step = Math.min(96, span / Math.max(1, perRow - 1));
    for (let i = 0; i < n; i++) {
      const row = i < perRow ? 0 : 1, k = row ? i - perRow : i;
      const d = LANE.x1 - 48 - k * step;
      out.push({ x: this.endX(side, d), y: this.H / 2 + (row ? 1 : -1) * LANE.rowGap / 2 });
    }
    return out;
  }

  cupsPx() { return this.app.cups.cups.map((c) => ({ id: c.id, x: c.x * this.W, y: c.y * this.H })); }

  // ------------------------------------------------------------------ flow
  startCountdown() {
    const cups = this.cupsPx();
    this.trackers.forEach((t) => t.reset(this.perTeam));
    this.finish = [null, null];
    this.winner = -1;
    this.result = null;
    this.go('countdown');
    this.lastTick = 4;
    this._cups = cups;
  }

  startRace() {
    const cups = this.cupsPx();
    for (const t of this.trackers) t.start(cups, this.W);
    this.prevCount = this.trackers.map((t) => t.count);
    this.raceT = 0;
    this.go('race');
    sfx.play('horn', { vol: 0.8 });
    for (const s of [0, 1]) if (this.playing(s)) {
      const h = this.trackers[s].home;
      this.fx.ring(h.x, h.y, { color: this.teamOf(s).rgb, radius: 420, life: 0.9, width: 16 });
      this.app.backdrop?.splash(h.x / this.W, 0.5, 1.6, 2.5);
    }
  }

  stacked(side) {
    const t = this.trackers[side], team = this.teamOf(side);
    this.finish[side] = this.raceT;
    const { x, y } = t.anchor;
    this.fx.burst(x, y, { count: 120, color: team.rgb, speed: 700, life: 1.3, size: 30 });
    this.fx.ring(x, y, { color: '255,255,255', radius: 520, life: 1.2, width: 22 });
    this.confetti.burst(x, y, 220, 1100, [team.rgb, '255,255,255', '255,215,80']);
    this.shake.kick(14);
    this.app.backdrop?.splash(x / this.W, y / this.H, 2.4, 3.5);
    sfx.play('cheer', { x: x / this.W, vol: 0.9 });
    sfx.play('win', { vol: 0.8 });
    if (this.mode === 'race') {
      this.winner = side;
      this.app.stats && this.app.stats.event('game-end', { game: 'stackcup', winner: team.name, detail: `${this.raceT.toFixed(1)} s` });
      const [r, g, b] = team.rgb.split(',').map((v) => 0.65 + (v / 255) * 0.45);
      this.app.backdrop?.tweak?.({ tint: [r, g, b] });
      this.go('result');
    } else {
      this.recordSolo(this.raceT);
      this.go('solodone');
    }
  }

  recordSolo(time) {
    const key = String(this.perTeam);
    const list = (this.board[key] ||= []);
    const entry = { name: this.name, time: Math.round(time * 100) / 100, date: new Date().toISOString().slice(0, 10), id: Date.now() };
    list.push(entry);
    list.sort((a, b) => a.time - b.time);
    list.splice(20);
    saveBoard(this.board);
    const rank = list.indexOf(entry);
    this.result = { entry, rank: rank < 0 ? null : rank + 1, record: rank === 0 };
    if (rank === 0) setTimeout(() => sfx.play('horn', { vol: 0.7 }), 600);
  }

  discardSolo() {
    const list = this.board[String(this.perTeam)] || [];
    const i = list.findIndex((e) => this.result && e.id === this.result.entry.id);
    if (i >= 0) list.splice(i, 1);
    saveBoard(this.board);
    this.result = null;
  }

  topTimes(n = 5) { return (this.board[String(this.perTeam)] || []).slice(0, n); }

  // ------------------------------------------------------------------ input
  onEvent(name, e) {
    if (name === 'bounce') { sfx.play('plunk', { x: e.x ?? 0.5 }); return; }
    if (name === 'cupAdded') {
      sfx.play('clink', { x: e.x, vol: 0.35, pitch: 1.2 });
      if (this.state === 'setup' || this.state === 'solosetup') this.fx.ring(e.x * this.W, e.y * this.H, { color: '255,255,255', radius: 90, life: 0.5, width: 6 });
    }
    if (name === 'cupRemoved' && this.state === 'race') sfx.play('whoosh', { x: e.x, vol: 0.25, pitch: 1.5 });
  }

  update(dt, field) {
    const { W, H } = this;
    this.time += dt;
    this._dt = dt;
    this.stateT += dt;
    this.fx.update(dt);
    this.confetti.update(dt);
    this.shake.update(dt);
    const m = this.app.music;
    if (m && m.onBeat) this.chase++;
    else if (!m) this.chase += dt * 3;
    if (m && m.drop) {
      for (const s of [0, 1]) {
        const h = this.trackers[s].anchor;
        this.fx.ring(h.x, h.y, { color: TEAM[s].rgb, radius: 380, life: 0.8, width: 14 });
        this.confetti.burst(h.x, h.y, 60, 700, [TEAM[s].rgb, '255,255,255']);
      }
      this.shake.kick(6);
    }

    const cups = this.cupsPx();
    for (const t of this.trackers) t.update(dt, cups, field, W, H);
    this.layout();
    const b = this.btn;
    // a hand still resting where a button of the previous screen was must not press a new one
    const up = (x) => x.update(dt, field, W, H) && this.stateT > 0.45;
    const click = (x, pitch = 1) => sfx.play('click', { x: x.x / W, pitch });

    if (this.state === 'menu') {
      for (const s of [0, 1]) {
        if (up(b.race[s])) { click(b.race[s]); this.mode = 'race'; this.ready = [false, false]; this.go('setup'); }
        if (up(b.solo[s])) { click(b.solo[s]); this.mode = 'solo'; this.go('solosetup'); }
      }
    } else if (this.state === 'setup') {
      for (const s of [0, 1]) {
        this.cupButtons(s, up, click);
        if (up(b.ready[s])) {
          click(b.ready[s], this.ready[s] ? 0.8 : 1.3);
          this.ready[s] = !this.ready[s];
          if (this.ready[s]) this.fx.ring(b.ready[s].x, b.ready[s].y, { color: TEAM[s].rgb, radius: 200, life: 0.6, width: 10 });
        }
        if (up(b.back[s])) { click(b.back[s]); this.go('menu'); }
      }
      if (this.ready[0] && this.ready[1] && this.stateT > 0.3) this.startCountdown();
    } else if (this.state === 'solosetup') {
      for (const s of [0, 1]) {
        this.cupButtons(s, up, click);
        if (up(b.name[s])) { click(b.name[s], 1.2); this.name = randomName(this.app); }
        if (up(b.ready[s])) { click(b.ready[s]); this.soloSide = s; this.startCountdown(); }
        if (up(b.back[s])) { click(b.back[s]); this.go('menu'); }
      }
    } else if (this.state === 'countdown') {
      const left = 3 - Math.floor(this.stateT / 0.9);
      if (left < this.lastTick && left >= 1) { this.lastTick = left; sfx.play('tick', { vol: 0.8, pitch: 1 + (3 - left) * 0.12 }); }
      if (this.stateT >= 2.7) this.startRace();
    } else if (this.state === 'race') {
      this.raceT += dt;
      for (const s of [0, 1]) {
        if (!this.playing(s)) continue;
        const t = this.trackers[s];
        if (up(b.add[s])) { click(b.add[s], 1.3); t.adjust(1); }
        if (up(b.sub[s])) { sfx.play('buzz', { x: b.sub[s].x / W, vol: 0.4, pitch: 1.4 }); t.adjust(-1); }
        if (this.mode === 'solo') {
          b.stop[s].enabled = this.raceT > 1.5;
          if (up(b.stop[s])) { this.stacked(s); return; }
        }
        this.countFx(s);
        if (t.done) { this.stacked(s); return; }
      }
      for (const s of [0, 1]) {
        if (!this.playing(s) || !up(b.quit[s])) continue;
        sfx.play('whoosh', { vol: 0.6 });
        this.ready = [false, false];
        this.go(this.mode === 'race' ? 'setup' : 'solosetup');
        return;
      }
    } else if (this.state === 'result') {
      const w = this.winner, t = this.trackers[w];
      // a false STACKED can be undone with −1 for a few seconds
      if (this.stateT < 8 && up(b.sub[w])) {
        t.adjust(-1);
        if (t.count < t.total) {
          sfx.play('buzz', { vol: 0.6 });
          this.finish[w] = null;
          this.winner = -1;
          this.app.backdrop?.tweak?.({ tint: [1, 1, 1] });
          this.go('race');
          this.stateT = 0;
          return;
        }
      }
      if (this.stateT < 5 && Math.random() < dt * 3) this.confetti.burst(rand(0.1, 0.9) * W, rand(0.15, 0.85) * H, 50, 700, [TEAM[w].rgb, '255,255,255']);
      for (const s of [0, 1]) {
        b.again[s].enabled = b.menu[s].enabled = this.stateT > 2.5;
        if (up(b.again[s])) { click(b.again[s]); this.app.backdrop?.tweak?.({ tint: [1, 1, 1] }); this.ready = [false, false]; this.go('setup'); }
        if (up(b.menu[s])) { click(b.menu[s]); this.reset(); }
      }
    } else if (this.state === 'solodone') {
      const s = this.soloSide;
      b.again[s].enabled = b.menu[s].enabled = this.stateT > 1.5;
      if (up(b.again[s])) { click(b.again[s]); this.startCountdown(); }
      if (up(b.menu[s])) { click(b.menu[s]); this.go('solosetup'); }
      if (this.result && up(b.discard[s])) { sfx.play('whoosh', { vol: 0.6 }); this.discardSolo(); }
      if (this.result?.record && this.stateT < 4 && Math.random() < dt * 3) this.confetti.burst(rand(0.1, 0.9) * W, rand(0.15, 0.85) * H, 40, 700, [SOLO.rgb, '255,255,255']);
    }
  }

  cupButtons(s, up, click) {
    const b = this.btn;
    let changed = false;
    if (up(b.minus[s]) && this.perTeam > MIN_CUPS) { click(b.minus[s], 0.9); this.perTeam--; changed = true; }
    if (up(b.plus[s]) && this.perTeam < MAX_CUPS) { click(b.plus[s], 1.1); this.perTeam++; changed = true; }
    if (changed) this.trackers.forEach((t) => t.reset(this.perTeam));
  }

  // Juice when a team's count changes.
  countFx(s) {
    const t = this.trackers[s], c = t.count, prev = this.prevCount[s];
    if (c === prev) return;
    this.prevCount[s] = c;
    const team = this.teamOf(s), { x, y } = t.anchor;
    if (c > prev) {
      sfx.play('pop', { x: x / this.W, pitch: 0.8 + (c / t.total) * 0.8 });
      sfx.play('clink', { x: x / this.W, vol: 0.5, pitch: 1 + c * 0.05 });
      this.fx.burst(x, y, { count: 30 + c * 4, color: team.rgb, speed: 420, life: 0.8, size: 22 });
      this.fx.ring(x, y, { color: team.rgb, radius: ZONE_R + 90, life: 0.6, width: 10 });
      this.app.backdrop?.splash(x / this.W, y / this.H, 0.9, 1.4);
      t.pop = 1;
    } else {
      this.fx.ring(x, y, { color: '255,90,90', radius: ZONE_R + 60, life: 0.5, width: 8 });
    }
  }

  layout() {
    const b = this.btn;
    for (const s of [0, 1]) {
      const P = (lx, ly) => this.P(s, lx, ly);
      b.race[s].at(...P(-190, 95));
      b.solo[s].at(...P(190, 95));
      b.minus[s].at(...P(-420, 120));
      b.plus[s].at(...P(-140, 120));
      b.ready[s].at(...P(this.state === 'solosetup' ? 230 : 140, 110));
      b.name[s].at(...P(20, 120));
      b.back[s].at(...P(this.state === 'race' ? 420 : 410, 130));
      b.sub[s].at(...P(-410, 120));
      b.add[s].at(...P(-260, 120));
      b.stop[s].at(...P(280, 10));
      b.quit[s].at(...P(430, 140));
      b.again[s].at(...P(-270, 60));
      b.menu[s].at(...P(240, 60));
      b.discard[s].at(...P(420, 140));
    }
  }

  // ------------------------------------------------------------------ drawing
  render(ctx) {
    ctx.save();
    this.shake.apply(ctx);
    const st = this.state;
    if (st === 'menu') this.drawMenu(ctx);
    else if (st === 'setup' || st === 'solosetup') this.drawSetup(ctx);
    else if (st === 'race' || st === 'countdown') {
      for (const s of [0, 1]) if (this.playing(s)) { this.drawLane(ctx, s); this.drawRing(ctx, s); }
      for (const s of [0, 1]) if (this.playing(s)) this.drawTeamHud(ctx, s);
      this.drawTimer(ctx);
      if (st === 'countdown') this.drawCountdown(ctx);
    } else for (const s of [0, 1]) if (this.playing(s)) this.drawRing(ctx, s);
    this.fx.render(ctx);
    this.confetti.render(ctx);
    if (st === 'result') this.drawResult(ctx);
    if (st === 'solodone') this.drawSoloDone(ctx);
    ctx.restore();
  }

  // Side view of a nested cup tower (a graphic, not a table object).
  drawTower(ctx, x, y, n, s, rgb = '214,43,58', bump = 0) {
    const w0 = 64 * s, w1 = 44 * s, h = 92 * s, step = 15 * s;
    ctx.save();
    ctx.translate(x, y);
    for (let i = 0; i < n; i++) {
      const yy = -i * step - (i === n - 1 ? bump * 18 * s : 0);
      ctx.beginPath();
      ctx.moveTo(-w0 / 2, yy);
      ctx.lineTo(w0 / 2, yy);
      ctx.lineTo(w1 / 2, yy - h);
      ctx.lineTo(-w1 / 2, yy - h);
      ctx.closePath();
      ctx.fillStyle = `rgb(${rgb})`;
      ctx.fill();
      ctx.lineWidth = 3 * s;
      ctx.strokeStyle = 'rgba(0,0,0,0.55)';
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.fillRect(-w0 / 2 - 1, yy - 7 * s, w0 + 2, 5 * s);
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.fillRect(-w0 * 0.28, yy - h * 0.92, w0 * 0.12, h * 0.8);
    }
    ctx.restore();
  }

  drawMenu(ctx) {
    const { W, H } = this, t = this.time, bump = beatBump(this.app.music);
    // centre: two cup towers and the best speed-stack time, readable from both long sides
    shade(ctx, W / 2, H / 2, 900, 760, 0.8);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.35 + bump * 0.4;
    const g = 700 * (1 + bump * 0.1);
    ctx.drawImage(glowSprite('255,120,140', 128), W / 2 - g / 2, H / 2 - g / 2, g, g);
    ctx.restore();
    for (const [rot, yy] of [[0, H / 2 + 30], [Math.PI, H / 2 - 30]]) {
      face(ctx, W / 2, yy, rot, (c) => {
        const n = 1 + (Math.floor(t * 1.6) % 7);
        this.drawTower(c, -340, 190, n, 0.85, TEAM[0].rgb, bump);
        this.drawTower(c, 340, 190, 1 + ((n + 3) % 7), 0.85, TEAM[1].rgb, bump);
        label(c, 'STACK CUP', 0, 60, { size: 84, color: '#fff', glow: '#ff6b81' });
        const best = this.bestOverall();
        label(c, best ? `SPEED STACK RECORD  ${best.time.toFixed(2)}s · ${best.name} (${best.cups} cups)` : 'pick a mode at your end of the table', 0, 130, { size: 28, weight: 800, color: '#ffe7a3' });
      });
    }
    for (const s of [0, 1]) {
      face(ctx, this.endX(s, END_X), H / 2, this.endRot(s), (c) => {
        shade(c, 0, -30, 1050, 420, 0.75);
        label(c, 'STACK CUP', 0, -120, { size: 64, color: '#fff', glow: TEAM[s].hex });
        label(c, 'Race to stack every cup into one tower', 0, -55, { size: 30, weight: 700, color: '#e8eef8' });
      });
      drawBtn(ctx, this.btn.race[s], ['TEAM', 'RACE'], { rgb: TEAM[s].rgb, rot: this.endRot(s), t, size: 0.27 });
      drawBtn(ctx, this.btn.solo[s], ['SPEED', 'STACK'], { rgb: SOLO.rgb, rot: this.endRot(s), t, size: 0.26 });
    }
  }

  bestOverall() {
    let best = null;
    for (const [cups, list] of Object.entries(this.board)) {
      for (const e of list || []) if (+cups >= 5 && (!best || e.time / +cups < best.time / best.cups)) best = { ...e, cups: +cups };
    }
    return best;
  }

  drawSetup(ctx) {
    const { H } = this, t = this.time, solo = this.state === 'solosetup';
    const cups = this.cupsPx();
    for (const s of [0, 1]) {
      const team = solo ? SOLO : TEAM[s], rot = this.endRot(s);
      this.drawLane(ctx, s, 0.8);
      const seen = this.trackers[s].seen(cups, this.W);
      face(ctx, this.endX(s, END_X), H / 2, rot, (c) => {
        shade(c, 0, -20, 1080, 430, 0.8);
        if (solo) {
          label(c, 'SPEED STACK', 0, -140, { size: 58, color: SOLO.hex, glow: SOLO.hex });
          label(c, `Stack ${this.perTeam} cups into one tower, as fast as you can`, 0, -84, { size: 28, weight: 700, color: '#e8eef8' });
          label(c, `Playing as  ${this.name.toUpperCase()}`, 0, -38, { size: 30, weight: 900, color: '#ffe7a3' });
        } else {
          label(c, `${team.name} TEAM`, 0, -145, { size: 58, color: team.hex, glow: team.hex });
          label(c, 'Line your cups up in the lane. On GO pass them down', 0, -92, { size: 28, weight: 700, color: '#e8eef8' });
          label(c, 'and stack them ALL into one tower in the ring.', 0, -56, { size: 28, weight: 700, color: '#e8eef8' });
          label(c, 'First team STACKED wins · losers drink!', 0, -16, { size: 28, weight: 800, color: '#ffe7a3' });
        }
        const ok = seen >= this.perTeam;
        label(c, `${this.perTeam} CUPS`, -280, 120, { size: 34, color: '#fff' });
        label(c, ok ? `✓ ${seen} cups in the lane` : `${seen} / ${this.perTeam} cups in the lane`, -280, 42, { size: 26, weight: 800, color: ok ? '#9cffc4' : '#ffb3a8' });
        if (!solo && this.ready[s] && !this.ready[1 - s]) label(c, `waiting for ${TEAM[1 - s].name}…`, 290, 40, { size: 26, weight: 800, color: '#cfe0ff' });
      });
      const B = this.btn;
      drawBtn(ctx, B.minus[s], '−', { rgb: '150,210,255', rot, t, size: 0.9, alpha: this.perTeam > MIN_CUPS ? 1 : 0.35 });
      drawBtn(ctx, B.plus[s], '+', { rgb: '150,210,255', rot, t, size: 0.9, alpha: this.perTeam < MAX_CUPS ? 1 : 0.35 });
      if (solo) {
        drawBtn(ctx, B.name[s], ['NEW', 'NAME'], { rgb: '200,160,255', rot, t, size: 0.28 });
        drawBtn(ctx, B.ready[s], 'START', { rgb: SOLO.rgb, rot, t, size: 0.28 });
      } else {
        drawBtn(ctx, B.ready[s], this.ready[s] ? ['READY', '✓'] : 'READY', { rgb: this.ready[s] ? '120,255,160' : team.rgb, rot, t, size: 0.27 });
      }
      drawBtn(ctx, B.back[s], 'BACK', { rgb: '170,180,200', rot, t, size: 0.3, alpha: 0.85 });
    }
    if (solo) this.drawBoard(ctx, [[this.W / 2, this.H - 225, 0], [this.W / 2, 225, Math.PI]], 4);
  }

  // Leaderboard for the current cup count, in the middle, readable from both long sides.
  // spots: [[x, y, rot]]; n rows.
  drawBoard(ctx, spots, n = 5) {
    const list = this.topTimes(n), hh = 70 + n * 50;
    for (const [x, yy, rot] of spots) {
      face(ctx, x, yy, rot, (c) => {
        panel(c, -290, -hh / 2, 580, hh, { rgb: SOLO.rgb, alpha: 0.8, rim: 0.7 });
        label(c, `FASTEST · ${this.perTeam} CUPS`, 0, -hh / 2 + 36, { size: 32, color: SOLO.hex, glow: SOLO.hex });
        if (!list.length) label(c, 'no times yet: be the first!', 0, 30, { size: 30, weight: 800, color: '#e8eef8' });
        list.forEach((e, i) => {
          const y = -hh / 2 + 92 + i * 50, hi = this.result && this.result.entry.id === e.id;
          label(c, `${i + 1}`, -250, y, { size: 32, color: i === 0 ? '#ffd75a' : '#cfe0ff' });
          label(c, e.name, -210, y, { size: 30, weight: 800, color: hi ? '#9cffc4' : '#fff', align: 'left' });
          label(c, `${e.time.toFixed(2)}s`, 260, y, { size: 32, color: hi ? '#9cffc4' : '#ffe7a3', align: 'right' });
        });
      });
    }
  }

  drawLane(ctx, s, alpha = 1) {
    const { H } = this, team = this.teamOf(s), t = this.time;
    const x0 = this.endX(s, LANE.x0), x1 = this.endX(s, LANE.x1);
    const xl = Math.min(x0, x1), w = Math.abs(x1 - x0), y0 = H / 2 - LANE.rowGap - 10, h = LANE.rowGap * 2 + 20;
    const cups = this.cupsPx();
    ctx.save();
    ctx.globalAlpha = alpha;
    roundRect(ctx, xl, y0, w, h, 48);
    ctx.fillStyle = 'rgba(6,6,14,0.62)';
    ctx.fill();
    ctx.fillStyle = `rgba(${team.rgb},0.08)`;
    ctx.fill();
    ctx.setLineDash([22, 14]);
    ctx.lineDashOffset = -t * 30;
    ctx.lineWidth = 4;
    ctx.strokeStyle = `rgba(${team.rgb},0.7)`;
    ctx.stroke();
    ctx.setLineDash([]);
    // chevrons chasing toward the ring (one step per beat in music mode)
    const dir = s === 0 ? -1 : 1, n = 6, step = w / n;
    for (let i = 0; i < n; i++) {
      const lit = (Math.floor(this.chase) - i + n * 100) % n === 0 ? 1 : 0;
      const k = s === 0 ? i : n - 1 - i;
      const cx = xl + step * (k + 0.5), cy = H / 2;
      ctx.lineWidth = 8;
      ctx.lineCap = 'round';
      ctx.strokeStyle = `rgba(${team.rgb},${0.18 + 0.6 * lit})`;
      ctx.beginPath();
      ctx.moveTo(cx - dir * 14, cy - 22);
      ctx.lineTo(cx + dir * 10, cy);
      ctx.lineTo(cx - dir * 14, cy + 22);
      ctx.stroke();
    }
    // cup slots
    for (const p of this.slots(s)) {
      const filled = cups.some((c) => Math.hypot(c.x - p.x, c.y - p.y) < 50);
      ctx.lineWidth = filled ? 6 : 4;
      ctx.strokeStyle = filled ? `rgba(${team.rgb},0.95)` : 'rgba(220,230,255,0.4)';
      ctx.fillStyle = filled ? `rgba(${team.rgb},0.22)` : 'rgba(255,255,255,0.04)';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 40, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
    if (this.state === 'setup' || this.state === 'solosetup') face(ctx, this.endX(s, LANE.x1 + 34), H / 2, this.endRot(s), (c) =>
      label(c, 'PASS LANE', 0, 0, { size: 28, weight: 900, color: team.hex }));
  }

  drawRing(ctx, s) {
    const tr = this.trackers[s], team = this.teamOf(s), t = this.time, m = this.app.music, bump = beatBump(m);
    const { x, y } = tr.anchor, n = tr.total, c = tr.count;
    tr.pop = Math.max(0, (tr.pop || 0) - (this._dt || 0.016) * 2.5);
    const live = this.state === 'race';
    shade(ctx, x, y, ZONE_R * 3.4, ZONE_R * 3.4, 0.8);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const g = ZONE_R * (3 + bump * 0.6 + tr.pop);
    ctx.globalAlpha = 0.28 + bump * 0.35 + tr.pop * 0.4 + (tr.active && live ? 0.15 : 0);
    ctx.drawImage(glowSprite(team.rgb, 128), x - g / 2, y - g / 2, g, g);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    // floor of the ring
    ctx.fillStyle = 'rgba(4,6,14,0.72)';
    ctx.beginPath();
    ctx.arc(x, y, ZONE_R, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 5 + bump * 4;
    ctx.strokeStyle = `rgba(${team.rgb},0.9)`;
    ctx.stroke();
    // rotating dashes inside
    ctx.setLineDash([18, 16]);
    ctx.lineDashOffset = -t * (40 + (m ? m.level * 140 : 0));
    ctx.lineWidth = 3;
    ctx.strokeStyle = `rgba(${team.rgb},0.5)`;
    ctx.beginPath();
    ctx.arc(x, y, ZONE_R - 22, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    // progress segments
    const R = ZONE_R + 26, gap = 0.07;
    for (let i = 0; i < n; i++) {
      const a0 = -Math.PI / 2 + (i / n) * Math.PI * 2 + gap, a1 = -Math.PI / 2 + ((i + 1) / n) * Math.PI * 2 - gap;
      const on = i < c;
      ctx.lineWidth = on ? 22 : 14;
      ctx.lineCap = 'round';
      ctx.strokeStyle = on ? `rgb(${team.rgb})` : 'rgba(255,255,255,0.16)';
      ctx.beginPath();
      ctx.arc(x, y, R, a0, a1);
      ctx.stroke();
    }
    // in-hand cups: small pulsing ticks just outside
    if (live && tr.inHand.length) {
      ctx.strokeStyle = `rgba(255,255,255,${0.4 + 0.4 * Math.sin(t * 10)})`;
      ctx.lineWidth = 6;
      for (let i = 0; i < Math.min(tr.inHand.length, n - c); i++) {
        const k = c + i;
        const a0 = -Math.PI / 2 + (k / n) * Math.PI * 2 + gap, a1 = -Math.PI / 2 + ((k + 1) / n) * Math.PI * 2 - gap;
        ctx.beginPath();
        ctx.arc(x, y, R + 22, a0, a1);
        ctx.stroke();
      }
    }
    // the stack itself (tracked object in the ring)
    if (tr.presence) {
      ctx.lineWidth = 6;
      ctx.strokeStyle = `rgba(255,255,255,${0.6 + 0.3 * Math.sin(t * 5)})`;
      ctx.beginPath();
      ctx.arc(x, y, 62 + bump * 8, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
    if (!tr.presence && c === 0) face(ctx, x, y, this.endRot(s), (cc) => {
      label(cc, 'STACK', 0, -20, { size: 34, color: team.hex });
      label(cc, 'HERE', 0, 20, { size: 34, color: team.hex });
    });
    if (this.app.debug) face(ctx, x, y + (s ? -1 : 1) * 0, this.endRot(s), (cc) =>
      label(cc, `loose ${tr.loose} · hand ${tr.inHand.length} · cred ${tr.credited} · man ${tr.manual} · h ${tr.stackH | 0}mm`, 0, ZONE_R + 70, { size: 20, weight: 700, color: '#fff' }));
  }

  drawTeamHud(ctx, s) {
    const tr = this.trackers[s], team = this.teamOf(s), rot = this.endRot(s), t = this.time, bump = beatBump(this.app.music);
    const live = this.state === 'race' || this.state === 'countdown';
    face(ctx, this.endX(s, END_X), this.H / 2, rot, (c) => {
      // count, left of the ring
      const pop = 1 + (tr.pop || 0) * 0.25 + bump * 0.06;
      c.save();
      c.translate(-300, -40);
      c.scale(pop, pop);
      label(c, String(tr.count), 0, 0, { size: 130, color: '#fff', glow: team.hex, align: 'right' });
      label(c, `/${tr.total}`, 8, 22, { size: 60, color: team.hex, align: 'left' });
      c.restore();
      label(c, this.mode === 'race' ? `${team.name} STACKED` : 'STACKED', -330, 40, { size: 26, weight: 900, color: team.hex });
      if (this.mode === 'race') label(c, team.name, 330, -60, { size: 50, color: team.hex, glow: team.hex });
      if (this.state === 'race' && this.stateT < 7 && this.stateT > 0.5) label(c, 'sensor wrong? fix the count with +1 / −1', 0, -186, { size: 26, weight: 800, color: '#cfe0ff', alpha: clamp(7 - this.stateT, 0, 1) });
    });
    if (live || this.state === 'result') {
      const B = this.btn;
      drawBtn(ctx, B.sub[s], '−1', { rgb: '255,140,140', rot, t, size: 0.55 });
      if (this.state !== 'result') drawBtn(ctx, B.add[s], '+1', { rgb: '150,255,190', rot, t, size: 0.55 });
      if (this.mode === 'solo' && this.state === 'race') drawBtn(ctx, B.stop[s], ['DONE!', 'stop clock'], { rgb: SOLO.rgb, rot, t, size: 0.24, alpha: B.stop[s].enabled ? 1 : 0.4 });
      if (this.state === 'race') drawBtn(ctx, B.quit[s], ['HOLD:', 'QUIT'], { rgb: '170,180,200', rot, t, size: 0.27, alpha: 0.8 });
    }
  }

  // Race clock in the middle, facing both ends (solo: big, in the empty half, facing the player).
  drawTimer(ctx) {
    const { W, H } = this, time = this.state === 'countdown' ? 0 : this.finishTime();
    const txt = fmtTime(time);
    if (this.mode === 'race') {
      for (const s of [0, 1]) face(ctx, W / 2 + (s ? 58 : -58), H / 2, this.endRot(s), (c) => {
        panel(c, -170, -50, 340, 100, { rgb: '255,255,255', alpha: 0.78, rim: 0.4, r: 50 });
        label(c, txt, 0, 2, { size: 64, color: '#fff' });
      });
    } else {
      const s = this.soloSide, o = 1 - s, best = this.topTimes(1)[0];
      face(ctx, this.endX(o, 470), H / 2, this.endRot(s), (c) => {
        shade(c, 0, 0, 900, 520, 0.8);
        label(c, txt, 0, -10, { size: 170, color: '#fff', glow: SOLO.hex });
        label(c, best ? `TO BEAT  ${best.time.toFixed(2)}s · ${best.name}` : 'first run on the board!', 0, 110, { size: 34, weight: 800, color: '#ffe7a3' });
        label(c, `${this.name.toUpperCase()} · ${this.perTeam} CUPS`, 0, -140, { size: 32, color: SOLO.hex });
      });
    }
  }

  finishTime() {
    if (this.state === 'result') return this.finish[this.winner] ?? this.raceT;
    if (this.state === 'solodone') return this.result?.entry.time ?? this.finish[this.soloSide] ?? this.raceT;
    return this.raceT;
  }

  drawCountdown(ctx) {
    const k = this.stateT / 0.9, n = 3 - Math.floor(k), f = k - Math.floor(k);
    const txt = n >= 1 ? String(n) : 'GO!';
    const s = 0.6 + 0.6 * Math.min(1, f * 4), a = clamp(1.4 - f * 1.2, 0, 1);
    for (const side of [0, 1]) {
      if (!this.playing(side)) continue;
      face(ctx, this.endX(side, LANE.x0 + 230), this.H / 2, this.endRot(side), (c) => {
        c.globalAlpha = a;
        c.scale(s, s);
        label(c, txt, 0, 0, { size: 200, color: '#fff', glow: this.teamOf(side).hex });
      });
    }
  }

  drawResult(ctx) {
    const w = this.winner, l = 1 - w, t = this.time, W = this.W, H = this.H;
    const tm = this.finish[w] ?? this.raceT;
    for (const s of [0, 1]) {
      const rot = this.endRot(s);
      face(ctx, this.endX(s, 630), H / 2, rot, (c) => {
        const pop = clamp(this.stateT * 4, 0, 1);
        panel(c, -440, -215, 880, 370, { rgb: TEAM[w].rgb, alpha: 0.86, rim: 0.9, r: 40 });
        c.save();
        c.scale(0.5 + 0.5 * pop, 0.5 + 0.5 * pop);
        label(c, 'STACKED!', 0, -135, { size: 108, color: '#fff', glow: TEAM[w].hex });
        c.restore();
        label(c, `${TEAM[w].name} WINS in ${fmtTime(tm)}`, 0, -45, { size: 50, color: TEAM[w].hex, glow: TEAM[w].hex });
        label(c, `${TEAM[l].name} DRINKS!`, 0, 35, { size: 66, color: '#ffe7a3', glow: '#ff9f43' });
        if (this.stateT < 8 && s === w) label(c, 'false alarm? hit −1 to keep racing', 0, 115, { size: 26, weight: 800, color: 'rgba(220,230,255,0.9)' });
      });
      const B = this.btn;
      if (s === w && this.stateT < 8) drawBtn(ctx, B.sub[s], '−1', { rgb: '255,140,140', rot, t, size: 0.55 });
      if (B.again[s].enabled) {
        drawBtn(ctx, B.again[s], ['RE-', 'MATCH'], { rgb: TEAM[s].rgb, rot, t, size: 0.27 });
        drawBtn(ctx, B.menu[s], 'MENU', { rgb: '170,180,200', rot, t, size: 0.28 });
      }
    }
    void W;
  }

  drawSoloDone(ctx) {
    const s = this.soloSide, rot = this.endRot(s), t = this.time, r = this.result;
    face(ctx, this.endX(1 - s, 770), this.H / 2, rot, (c) => {
      shade(c, 0, -20, 1000, 460, 0.85);
      const pop = clamp(this.stateT * 4, 0, 1);
      c.save();
      c.scale(0.5 + 0.5 * pop, 0.5 + 0.5 * pop);
      label(c, r?.record ? 'NEW RECORD!' : 'STACKED!', 0, -120, { size: 104, color: '#fff', glow: SOLO.hex });
      c.restore();
      label(c, `${(r ? r.entry.time : this.raceT).toFixed(2)} seconds`, 0, -20, { size: 64, color: SOLO.hex, glow: SOLO.hex });
      label(c, r ? (r.rank ? `#${r.rank} on the ${this.perTeam}-cup board · ${r.entry.name}` : 'not in the top 20 this time') : 'time discarded', 0, 55, { size: 32, weight: 800, color: '#ffe7a3' });
    });
    const B = this.btn;
    if (B.again[s].enabled) {
      drawBtn(ctx, B.again[s], ['GO', 'AGAIN'], { rgb: SOLO.rgb, rot, t, size: 0.27 });
      drawBtn(ctx, B.menu[s], 'DONE', { rgb: '170,180,200', rot, t, size: 0.28 });
      if (r) drawBtn(ctx, B.discard[s], ['HOLD:', 'DELETE'], { rgb: '255,120,120', rot, t, size: 0.24, alpha: 0.85 });
    }
    this.drawBoard(ctx, [[this.endX(1 - s, 300), this.H / 2, rot]], 5);
  }
}
