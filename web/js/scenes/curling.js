// CUP CURLING
// Two teams at the two ends of the island (RED at the left end, GOLD at the right end).
// A curling "house" is projected at one end; players slide a real cup from the hack at the other
// end. When a cup comes to rest it becomes a stone of the team whose turn it is: the ring it sits
// in lights up in the team colour, and measure lines show who is "shot rock". After every stone is
// thrown the end is scored like real curling (closest team scores one per stone closer than the
// other team's best) and the other team drinks a sip per point. The house swaps ends each end.
// Cup tracking is defensive: a cup hidden by a hand keeps its stone (as a "ghost") for a few
// seconds and gets re-attached when it reappears nearby; cups resting in the hack are "ready".
// Hybrid look: photo-real night curling ice under a smoky blue veil.

import { Sparkles, glowSprite, clamp, rand } from '../fx.js';
import { sfx } from '../sfx.js';
import { Confetti, shade } from './games-common.js';
import { ROT, face, label, panel, Btn, drawBtn, toCanvas, beatBump } from './arcade-common.js';

const TEAM = [
  { name: 'RED', rgb: '255,74,96', hex: '#ff4a60' },
  { name: 'GOLD', rgb: '255,204,64', hex: '#ffcc40' },
];
const RINGS = [210, 140, 74, 26]; // 12-foot, 8-foot, 4-foot, button (px)
const RING_RGB = ['70,150,255', '235,244,255', '120,120,255', '255,255,255'];
const ENDS = 4;
const SETTLE = 1.0; // seconds a cup must sit still to count as stopped
const GHOST_KEEP = 5; // seconds a hidden stone is remembered
const HACK = 400; // depth of the delivery zone at the throwing end (px)

export default class CurlingScene {
  static id = 'curling';
  static touchFx = 'touch'; // touch FX layer: trails + ripples, no cup glow (cups / table are game pieces)
  static cupArt = true;
  static title = 'Cup Curling';
  static kind = 'game';
  static backdrop = { image: 'bg-curling.jpg', fx: 'ripple', dim: 0.9, refract: 0.35, snow: 0.12, veil: 0.28, atmos: [0.04, 0.07, 0.14], edgeFrost: 0.55 };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.ownSounds = true;
    this.fx = new Sparkles();
    this.confetti = new Confetti();
    this.time = 0;
    this.perTeam = 3;
    this.btn = {
      minus: [new Btn(0, 0, 52, { cooldown: 0.3 }), new Btn(0, 0, 52, { cooldown: 0.3 })],
      plus: [new Btn(0, 0, 52, { cooldown: 0.3 }), new Btn(0, 0, 52, { cooldown: 0.3 })],
      start: [new Btn(0, 0, 84, { cooldown: 1 }), new Btn(0, 0, 84, { cooldown: 1 })],
      next: [new Btn(0, 0, 80, { cooldown: 1 }), new Btn(0, 0, 80, { cooldown: 1 })],
      anyway: [new Btn(0, 0, 70, { cooldown: 1 }), new Btn(0, 0, 70, { cooldown: 1 })],
      skip: new Btn(0, 0, 60, { cooldown: 1.2 }),
      newGame: new Btn(0, 0, 56, { hold: 1.2 }),
    };
    this.reset();
  }

  reset() {
    this.state = 'setup'; // setup | clear | throw | tally | endover | final
    this.stateT = 0;
    this.score = [0, 0];
    this.endLog = []; // [{team, pts}]
    this.end = 1;
    this.hammer = 1; // team throwing last; RED throws first in end 1
    this.houseSide = 1; // house at the right end first
    this.stones = [];
    this.ignored = new Set();
    this.arrivals = new Map();
    this.thrown = 0;
    this.msg = null;
    this.announceAt = 0;
    this.tally = null;
    this.app.backdrop.tweak({ tint: [1, 1, 1] });
  }

  // ------------------------------------------------------------------ geometry
  get total() { return this.perTeam * 2; }
  get deliverySide() { return 1 - this.houseSide; }
  get hx() { return this.houseSide ? this.W - 255 : 255; }
  get hy() { return this.H / 2; }
  get hogX() { return this.houseSide ? this.W * 0.5 - 40 : this.W * 0.5 + 40; }
  get pxmm() { return this.W / this.app.config.tableLengthMm; }
  get cupR() { return 46 * this.pxmm; }
  turnTeam(k = this.thrown) { const first = 1 - this.hammer; return k % 2 === 0 ? first : this.hammer; }
  endRot(side) { return side === 0 ? ROT.left : ROT.right; }
  endX(side, inset) { return side === 0 ? inset : this.W - inset; }
  inHack(x) { return this.deliverySide === 0 ? x < HACK : x > this.W - HACK; }
  pastHog(x) { return this.houseSide ? x > this.hogX : x < this.hogX; }
  distBtn(s) { return Math.hypot(s.x - this.hx, s.y - this.hy); }
  inHouse(s) { return this.distBtn(s) <= RINGS[0] + this.cupR * 0.85; }
  ringOf(s) {
    const d = this.distBtn(s) - this.cupR * 0.85;
    let ring = -1;
    for (let i = 0; i < RINGS.length; i++) if (d <= RINGS[i]) ring = i;
    return ring;
  }
  cm(px) { return px / this.pxmm / 10; }

  // ------------------------------------------------------------------ flow
  go(state) {
    this.state = state;
    this.stateT = 0;
  }

  startEnd() {
    this.stones = [];
    this.thrown = 0;
    this.tally = null;
    this.arrivals.clear();
    this.ignored.clear();
    const busy = this.app.cups.cups.some((c) => !this.inHack(c.x * this.W));
    this.go(busy ? 'clear' : 'throw');
    if (!busy) this.announceThrow();
  }

  announceThrow() {
    const t = TEAM[this.turnTeam()];
    sfx.play('whoosh', { x: this.deliverySide ? 0.9 : 0.1, vol: 0.5 });
    this.say(`${t.name} THROWS`, `stone ${Math.floor(this.thrown / 2) + 1} of ${this.perTeam}`, t.rgb, 1.6);
  }

  say(text, sub, rgb, life = 2.6) {
    this.msg = { text, sub, rgb, t: 0, life };
  }

  // A new stone has stopped.
  addStone(cup) {
    const team = this.turnTeam();
    const s = { team, x: cup.x, y: cup.y, cupId: cup.id, missing: 0, ghost: false, bad: false, born: this.time, k: this.thrown };
    this.stones.push(s);
    this.thrown++;
    this.announceAt = 0;
    const nx = s.x / this.W, ny = s.y / this.H, rgb = TEAM[team].rgb;
    if (!this.pastHog(s.x)) {
      s.bad = true;
      sfx.play('buzz', { x: nx });
      this.say('HOGGED!', `didn't reach the hog line · ${TEAM[team].name} thrower drinks · take it off`, '255,90,90');
    } else {
      const ring = this.inHouse(s) ? this.ringOf(s) : -1;
      this.fx.burst(s.x, s.y, { count: 40 + ring * 15, color: rgb, speed: 380, life: 1, size: 22 });
      this.fx.ring(s.x, s.y, { color: rgb, radius: 160, life: 0.8, width: 10 });
      this.app.backdrop.splash(nx, ny, 1 + ring * 0.3, 1.4);
      if (ring === 3 && this.distBtn(s) < RINGS[3] + 14) {
        sfx.play('sparkle', { x: nx });
        sfx.play('chime', { x: nx, pitch: 1.5 });
        this.say('ON THE BUTTON!', `${TEAM[team].name}: hand out a drink`, rgb);
        this.fx.ring(this.hx, this.hy, { color: '255,255,255', radius: 420, life: 1.2, width: 18 });
      } else if (ring >= 0) {
        sfx.play('chime', { x: nx, pitch: 0.8 + ring * 0.2 });
        const shot = this.shotRock();
        this.say(shot === s ? 'SHOT ROCK!' : 'IN THE HOUSE', `${this.cm(this.distBtn(s)).toFixed(0)} cm from the button`, rgb, 2);
      } else {
        sfx.play('ice', { x: nx, vol: 0.6 });
        this.say(this.pastHog(s.x) && !this.pastHouseFront(s) ? 'GUARD' : 'NO SCORE', 'outside the house', rgb, 1.8);
      }
    }
    if (this.thrown >= this.total) this.lastStoneAt = this.time;
    else this.announceAt = this.time + 1.9;
  }

  pastHouseFront(s) { return this.houseSide ? s.x > this.hx - RINGS[0] : s.x < this.hx + RINGS[0]; }

  shotRock() {
    let best = null, bd = Infinity;
    for (const s of this.stones) {
      if (s.bad || !this.inHouse(s)) continue;
      const d = this.distBtn(s);
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }

  // Curling scoring: stones of the closest team closer than the other team's best.
  computeScore() {
    const live = this.stones.filter((s) => !s.bad && this.inHouse(s)).sort((a, b) => this.distBtn(a) - this.distBtn(b));
    if (!live.length) return { team: -1, pts: 0, counting: [], live };
    const team = live[0].team;
    const counting = [];
    for (const s of live) { if (s.team !== team) break; counting.push(s); }
    return { team, pts: counting.length, counting, live };
  }

  startTally() {
    this.hammerBefore = this.hammer;
    this.tally = { ...this.computeScore(), shown: 0, nextAt: 0.8 };
    this.go('tally');
  }

  finishEnd() {
    const { team, pts } = this.tally;
    this.endLog.push({ team, pts });
    if (team >= 0) {
      this.score[team] += pts;
      this.hammer = 1 - team; // the team that scored throws first next end
      const loser = TEAM[1 - team];
      this.say(`${TEAM[team].name} SCORES ${pts}`, `${loser.name} DRINKS ${pts} ${pts === 1 ? 'SIP' : 'SIPS'}`, TEAM[team].rgb, 99);
      sfx.play('horn', { x: this.houseSide ? 0.85 : 0.15, vol: 0.7 });
      sfx.play('cheer', { x: this.houseSide ? 0.85 : 0.15, vol: 0.6 });
      this.confetti.burst(this.hx, this.hy, 140, 900, [TEAM[team].rgb, '255,255,255']);
      this.app.backdrop.splash(this.hx / this.W, 0.5, 2, 3);
    } else {
      this.say('BLANK END', 'nobody in the house · everybody sips', '170,210,255', 99);
      sfx.play('ice');
    }
    const decided = this.end >= ENDS && this.score[0] !== this.score[1];
    if (decided) {
      const w = this.score[0] > this.score[1] ? 0 : 1;
      this.winner = w;
      this.go('final');
      this.app.stats && this.app.stats.event('game-end', { game: 'curling', winner: TEAM[w].name, detail: `${this.score[0]}-${this.score[1]}` });
      const [r, g, b] = TEAM[w].rgb.split(',').map((v) => 0.6 + (v / 255) * 0.5);
      this.app.backdrop.tweak({ tint: [r, g, b] });
      setTimeout(() => sfx.play('win'), 700);
      for (let k = 0; k < 4; k++) this.app.backdrop.splash(rand(0.2, 0.8), rand(0.2, 0.8), 2, 3);
    } else this.go('endover');
  }

  nextEnd() {
    this.end++;
    this.houseSide = 1 - this.houseSide;
    sfx.play('whoosh');
    this.app.backdrop.splash(this.hx / this.W, 0.5, 1.5, 3);
    this.fx.ring(this.hx, this.hy, { color: '160,210,255', radius: 400, life: 1, width: 14 });
    this.msg = null;
    this.startEnd();
  }

  newGame() {
    const keep = this.perTeam;
    this.reset();
    this.perTeam = keep;
    this.msg = null;
    this.startEnd();
    sfx.play('horn', { vol: 0.5 });
  }

  // ------------------------------------------------------------------ input
  onEvent(name, e) {
    if (name === 'bounce') { sfx.play('plunk', { x: e.x ?? 0.5 }); return; }
    if (name === 'cupAdded' && this.state !== 'setup') sfx.play('ice', { x: e.x, vol: 0.25, pitch: 1.4 });
  }

  update(dt, field) {
    const { W, H } = this;
    this.time += dt;
    this._dt = dt;
    this.stateT += dt;
    this.fx.update(dt);
    this.confetti.update(dt);
    if (this.msg && (this.msg.t += dt) > this.msg.life) this.msg = null;
    const m = this.app.music;
    if (m && m.drop) for (let i = 0; i < RINGS.length; i++) this.fx.ring(this.hx, this.hy, { color: RING_RGB[i], radius: RINGS[i] + 120, life: 0.6 + i * 0.15, width: 10 });

    this.track(dt);
    this.layoutButtons();
    const b = this.btn, up = (x) => x.update(dt, field, W, H);
    const click = (x) => sfx.play('click', { x: x.x / W });

    if (this.state === 'setup') {
      for (const s of [0, 1]) {
        if (up(b.minus[s])) { click(b.minus[s]); this.perTeam = clamp(this.perTeam - 1, 1, 4); }
        if (up(b.plus[s])) { click(b.plus[s]); this.perTeam = clamp(this.perTeam + 1, 1, 4); }
        if (up(b.start[s])) { click(b.start[s]); this.newGame(); }
      }
    } else if (this.state === 'clear') {
      const busy = this.app.cups.cups.some((c) => !this.inHack(c.x * W) && !this.ignored.has(c.id));
      if (!busy && this.stateT > 0.6) { this.go('throw'); this.announceThrow(); }
      for (const s of [0, 1]) if (up(b.anyway[s])) {
        click(b.anyway[s]);
        for (const c of this.app.cups.cups) this.ignored.add(c.id);
        this.go('throw');
        this.announceThrow();
      }
    } else if (this.state === 'throw') {
      if (this.announceAt && this.time > this.announceAt) { this.announceAt = 0; if (this.thrown < this.total) this.announceThrow(); }
      if (up(b.skip) && this.thrown < this.total) {
        click(b.skip);
        this.say('STONE SKIPPED', `${TEAM[this.turnTeam()].name} loses that stone`, '200,200,200', 1.6);
        this.thrown++;
        if (this.thrown >= this.total) this.lastStoneAt = this.time;
        else this.announceAt = this.time + 1.7;
      }
      if (up(b.newGame)) { this.newGame(); return; }
      if (this.thrown >= this.total && this.time - this.lastStoneAt > 1.6) this.startTally();
    } else if (this.state === 'tally') {
      const tl = this.tally;
      if (this.stateT > tl.nextAt) {
        if (tl.shown < tl.counting.length) {
          const s = tl.counting[tl.shown++];
          sfx.play('pop', { x: s.x / W, pitch: 1 + tl.shown * 0.15 });
          this.fx.burst(s.x, s.y, { count: 50, color: TEAM[s.team].rgb, speed: 450, life: 1, size: 26 });
          this.fx.ring(s.x, s.y, { color: TEAM[s.team].rgb, radius: 200, life: 0.8, width: 12 });
          this.app.backdrop.splash(s.x / W, s.y / H, 1.4, 1.5);
          tl.nextAt = this.stateT + 0.75;
        } else this.finishEnd();
      }
    } else if (this.state === 'endover') {
      for (const s of [0, 1]) {
        b.next[s].enabled = this.stateT > 1.5;
        if (up(b.next[s])) { click(b.next[s]); this.nextEnd(); }
      }
      this.tapToFix(field);
    } else if (this.state === 'final') {
      if (this.stateT < 6 && Math.random() < dt * 3) this.confetti.burst(rand(0.1, 0.9) * W, rand(0.15, 0.85) * H, 50, 700, [TEAM[this.winner].rgb, '255,255,255']);
      for (const s of [0, 1]) {
        b.next[s].enabled = this.stateT > 3;
        if (up(b.next[s])) { click(b.next[s]); this.newGame(); }
      }
    }
  }

  // After the tally a misattributed stone can be fixed: tap the ring around it to swap its colour.
  // The swap happens on release, and only if the cup is still there (picking a cup up never swaps).
  tapToFix(field) {
    this._taps ||= new Map(); // stone -> seconds touched
    const dt = this._dt || 1 / 60;
    const r = this.cupR;
    const now = new Set();
    for (const t of field.touches) {
      const x = t.x * this.W, y = t.y * this.H;
      let best = null, bd = r * 2.3;
      for (const s of this.stones) {
        if (s.bad || s.ghost) continue;
        const d = Math.hypot(s.x - x, s.y - y);
        if (d < bd) { bd = d; best = s; }
      }
      if (best && bd > r * 1.1) now.add(best);
    }
    for (const s of now) this._taps.set(s, (this._taps.get(s) || 0) + dt);
    for (const [s, held] of [...this._taps]) {
      if (now.has(s)) continue;
      this._taps.delete(s);
      if (held > 0.7 || s.ghost || this.stateT < 1.5 || !this.stones.includes(s)) continue;
      s.team = 1 - s.team;
      sfx.play('click', { x: s.x / this.W });
      this.fx.ring(s.x, s.y, { color: TEAM[s.team].rgb, radius: 120, life: 0.5, width: 8 });
      this.rescore();
    }
  }

  // Re-score the last end after a colour fix.
  rescore() {
    const last = this.endLog.pop();
    if (last && last.team >= 0) this.score[last.team] -= last.pts;
    this.hammer = this.hammerBefore;
    this.tally = { ...this.computeScore(), shown: 0, nextAt: 0 };
    this.tally.shown = this.tally.counting.length;
    this.finishEnd();
    this.stateT = 1.5;
  }

  // Map tracked cups to stones; tolerate cups vanishing under hands.
  track(dt) {
    const { W, H } = this;
    const cups = this.app.cups.cups.map((c) => ({ id: c.id, x: c.x * W, y: c.y * H }));
    const byId = new Map(cups.map((c) => [c.id, c]));
    const claimed = new Set();
    for (const s of this.stones) {
      const c = byId.get(s.cupId);
      if (c && !claimed.has(c.id)) {
        claimed.add(c.id);
        const k = Math.min(1, dt * 12);
        s.x += (c.x - s.x) * k;
        s.y += (c.y - s.y) * k;
        s.missing = 0;
        s.ghost = false;
      } else {
        s.ghost = true;
        s.missing += dt;
      }
    }
    // arrivals: how long each unclaimed cup has been still
    for (const id of [...this.arrivals.keys()]) if (!byId.has(id) || claimed.has(id)) this.arrivals.delete(id);
    for (const id of [...this.ignored]) if (!byId.has(id)) this.ignored.delete(id);
    for (const c of cups) {
      if (claimed.has(c.id) || this.ignored.has(c.id)) continue;
      let a = this.arrivals.get(c.id);
      if (!a) this.arrivals.set(c.id, (a = { x: c.x, y: c.y, still: 0 }));
      if (Math.hypot(c.x - a.x, c.y - a.y) > 9) { a.x = c.x; a.y = c.y; a.still = 0; } else a.still += dt;
      a.cx = c.x;
      a.cy = c.y;
    }
    // ghosts re-attach to a settled cup close to where they vanished (hand moved away, cup id changed)
    const ghosts = this.stones.filter((s) => s.ghost).sort((p, q) => p.missing - q.missing);
    for (const s of ghosts) {
      let best = null, bd = 230;
      for (const c of cups) {
        if (claimed.has(c.id) || this.ignored.has(c.id)) continue;
        const a = this.arrivals.get(c.id);
        if (!a || a.still < 0.35) continue;
        const d = Math.hypot(c.x - s.x, c.y - s.y);
        if (d < bd) { bd = d; best = c; }
      }
      if (best) {
        s.cupId = best.id;
        s.ghost = false;
        s.missing = 0;
        claimed.add(best.id);
        this.arrivals.delete(best.id);
      }
    }
    // forget stones that stayed hidden too long (knocked off the table / lifted)
    for (let i = this.stones.length - 1; i >= 0; i--) {
      const s = this.stones[i];
      const keep = s.bad ? 0.8 : this.state === 'endover' || this.state === 'final' ? 1e9 : GHOST_KEEP;
      if (s.missing > keep) {
        this.stones.splice(i, 1);
        if (!s.bad) {
          this.fx.burst(s.x, s.y, { count: 25, color: '200,220,255', speed: 300, life: 0.7, size: 18 });
          if (this.state === 'throw' || this.state === 'tally') sfx.play('whoosh', { x: s.x / W, vol: 0.4, pitch: 1.4 });
        }
      }
    }
    // a settled, unknown cup outside the hack is the stone just thrown
    if (this.state !== 'throw' || this.thrown >= this.total) return;
    for (const c of cups) {
      const a = this.arrivals.get(c.id);
      if (!a || a.still < SETTLE || this.inHack(c.x)) continue;
      if (this.time - (this._lastAdd || 0) < 0.5) break; // one stone at a time
      this.arrivals.delete(c.id);
      this._lastAdd = this.time;
      this.addStone(c);
      break;
    }
  }

  layoutButtons() {
    const { W, H } = this, b = this.btn;
    for (const s of [0, 1]) {
      const rot = this.endRot(s), fx = this.endX(s, 330);
      const P = (lx, ly) => toCanvas(fx, H / 2, rot, lx, ly);
      b.minus[s].at(...P(-390, 45));
      b.plus[s].at(...P(30, 45));
      b.start[s].at(...P(290, 45));
      const mx = s === 0 ? W / 2 - 210 : W / 2 + 210;
      b.next[s].at(...toCanvas(mx, H / 2, rot, 0, 130));
      b.anyway[s].at(...toCanvas(mx, H / 2, rot, 0, 130));
    }
    const ds = this.deliverySide, rot = this.endRot(ds), dx = this.endX(ds, 165);
    b.skip.at(...toCanvas(dx, H / 2, rot, 385, 0));
    b.newGame.at(...toCanvas(dx, H / 2, rot, -385, 0));
  }

  // ------------------------------------------------------------------ drawing
  render(ctx) {
    const t = this.time;
    if (this.state === 'setup') {
      this.drawHouse(ctx, this.W / 2, this.H / 2, 0.85, 0.7);
      this.drawSetup(ctx);
    } else {
      this.drawSheet(ctx);
      this.drawHouse(ctx, this.hx, this.hy, 1, 1);
      this.drawLive(ctx);
      this.drawStones(ctx);
      this.drawDelivery(ctx);
      this.drawHouseEnd(ctx);
    }
    this.fx.render(ctx);
    this.confetti.render(ctx);
    if (this.state === 'clear') this.drawClear(ctx);
    if (this.state === 'endover' || this.state === 'final') this.drawEndOver(ctx);
    else if (this.msg) this.drawMsg(ctx);
    void t;
  }

  // Hog line, centre line, hack zone.
  drawSheet(ctx) {
    const { W, H } = this, ds = this.deliverySide;
    ctx.save();
    // centre line
    ctx.strokeStyle = 'rgba(200,225,255,0.22)';
    ctx.lineWidth = 3;
    ctx.setLineDash([24, 18]);
    ctx.beginPath();
    ctx.moveTo(ds === 0 ? HACK : W - HACK, H / 2);
    ctx.lineTo(this.hx, H / 2);
    ctx.stroke();
    ctx.setLineDash([]);
    // hog line
    const hog = this.hogX;
    ctx.strokeStyle = 'rgba(255,90,110,0.75)';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(hog, 40);
    ctx.lineTo(hog, H - 40);
    ctx.stroke();
    // hack zone
    const x0 = ds === 0 ? 0 : W - HACK;
    const g = ctx.createLinearGradient(ds === 0 ? 0 : W, 0, ds === 0 ? HACK : W - HACK, 0);
    g.addColorStop(0, 'rgba(0,0,0,0.55)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x0, 0, HACK, H);
    ctx.strokeStyle = 'rgba(160,210,255,0.5)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(ds === 0 ? HACK : W - HACK, 30);
    ctx.lineTo(ds === 0 ? HACK : W - HACK, H - 30);
    ctx.stroke();
    ctx.restore();
    // hog line label facing the throwers
    const rot = this.endRot(ds);
    face(ctx, hog + (ds === 0 ? -34 : 34), 150, rot, (c) => label(c, 'HOG LINE', 0, 0, { size: 26, color: '#ff8fa0' }));
    face(ctx, hog + (ds === 0 ? -34 : 34), H - 150, rot, (c) => label(c, 'HOG LINE', 0, 0, { size: 26, color: '#ff8fa0' }));
  }

  drawHouse(ctx, x, y, scale, alpha) {
    const m = this.app.music, bump = beatBump(m), t = this.time;
    ctx.save();
    ctx.globalAlpha = alpha;
    shade(ctx, x, y, RINGS[0] * 3 * scale, RINGS[0] * 3 * scale, 0.75);
    ctx.globalCompositeOperation = 'lighter';
    const gs = RINGS[0] * 2.6 * scale * (1 + bump * 0.12);
    ctx.globalAlpha = alpha * (0.25 + bump * 0.35);
    ctx.drawImage(glowSprite('90,160,255', 128), x - gs / 2, y - gs / 2, gs, gs);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = alpha;
    for (let i = 0; i < RINGS.length; i++) {
      const r = RINGS[i] * scale;
      ctx.fillStyle = i === 1 ? 'rgba(8,14,26,0.85)' : `rgba(${RING_RGB[i]},${i === 3 ? 0.9 : 0.32})`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = (i === 3 ? 4 : 6) + bump * 4;
      ctx.strokeStyle = `rgba(${RING_RGB[i]},0.95)`;
      ctx.stroke();
    }
    // rotating sweep dashes on the 12-foot
    ctx.setLineDash([30, 26]);
    ctx.lineDashOffset = -t * (40 + (m ? m.level * 160 : 0));
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(200,230,255,0.6)';
    ctx.beginPath();
    ctx.arc(x, y, (RINGS[0] + 16) * scale, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    // tee line + centre line through the house
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x, y - RINGS[0] * scale - 30);
    ctx.lineTo(x, y + RINGS[0] * scale + 30);
    ctx.moveTo(x - RINGS[0] * scale - 30, y);
    ctx.lineTo(x + RINGS[0] * scale + 30, y);
    ctx.stroke();
    ctx.restore();
  }

  // Ring highlights under stones and measure lines to each team's best stone.
  drawLive(ctx) {
    const { hx, hy } = this, t = this.time;
    const bestOf = [null, null];
    ctx.save();
    for (const s of this.stones) {
      if (s.bad || !this.inHouse(s)) continue;
      const ring = this.ringOf(s);
      if (ring >= 0) {
        ctx.lineWidth = 12;
        ctx.strokeStyle = `rgba(${TEAM[s.team].rgb},${0.55 + 0.2 * Math.sin(t * 5 + s.k)})`;
        ctx.beginPath();
        ctx.arc(hx, hy, RINGS[ring], 0, Math.PI * 2);
        ctx.stroke();
      }
      const b = bestOf[s.team];
      if (!b || this.distBtn(s) < this.distBtn(b)) bestOf[s.team] = s;
    }
    ctx.restore();
    const shot = this.shotRock();
    const rot = this.endRot(this.deliverySide);
    for (const s of bestOf) {
      if (!s) continue;
      const d = this.distBtn(s), rgb = TEAM[s.team].rgb;
      ctx.save();
      ctx.strokeStyle = `rgba(${rgb},0.95)`;
      ctx.lineWidth = s === shot ? 6 : 3;
      ctx.setLineDash(s === shot ? [] : [12, 10]);
      ctx.beginPath();
      ctx.moveTo(hx, hy);
      ctx.lineTo(s.x, s.y);
      ctx.stroke();
      ctx.restore();
      if (d > 60) {
        const mx = hx + (s.x - hx) * 0.42, my = hy + (s.y - hy) * 0.42;
        face(ctx, mx, my, rot, (c) => label(c, `${this.cm(d).toFixed(0)} cm`, 0, 0, { size: 26, color: TEAM[s.team].hex }));
      }
    }
    if (shot && this.state !== 'tally') {
      const dir = this.deliverySide === 0 ? 1 : -1; // on the far side of the stone, away from the measure line
      face(ctx, shot.x + dir * (this.cupR + 42), shot.y, rot, (c) => label(c, 'SHOT', 0, 0, { size: 30, color: '#fff', glow: TEAM[shot.team].hex }));
    }
  }

  drawStones(ctx) {
    const r = this.cupR, t = this.time, bump = beatBump(this.app.music);
    const counting = this.tally ? new Set(this.tally.counting.slice(0, this.tally.shown)) : new Set();
    for (const s of this.stones) {
      const rgb = s.bad ? '255,80,80' : TEAM[s.team].rgb;
      const age = clamp((this.time - s.born) * 3, 0, 1);
      const rr = r * (1.38 + bump * 0.12) * (0.6 + 0.4 * age);
      ctx.save();
      if (s.ghost) {
        ctx.globalAlpha = clamp(1 - s.missing / GHOST_KEEP, 0.2, 0.8);
        ctx.setLineDash([10, 8]);
        ctx.lineDashOffset = -t * 30;
      } else {
        ctx.globalCompositeOperation = 'lighter';
        const g = rr * 3.2;
        ctx.globalAlpha = 0.55;
        ctx.drawImage(glowSprite(rgb, 96), s.x - g / 2, s.y - g / 2, g, g);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
      }
      ctx.lineWidth = 9;
      ctx.strokeStyle = `rgb(${rgb})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, rr, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      if (s.bad) {
        // strike-through that reaches outside the cup, so it shows around a real cup
        ctx.lineWidth = 12;
        ctx.lineCap = 'round';
        const a = rr * 1.25, b = rr * 0.72;
        ctx.beginPath();
        ctx.moveTo(s.x - a, s.y - a); ctx.lineTo(s.x - b, s.y - b);
        ctx.moveTo(s.x + b, s.y + b); ctx.lineTo(s.x + a, s.y + a);
        ctx.moveTo(s.x + a, s.y - a); ctx.lineTo(s.x + b, s.y - b);
        ctx.moveTo(s.x - b, s.y + b); ctx.lineTo(s.x - a, s.y + a);
        ctx.stroke();
      }
      ctx.restore();
      if (counting.has(s)) {
        const i = this.tally.counting.indexOf(s) + 1;
        const bx = s.x, by = s.y - rr - 34;
        ctx.save();
        ctx.fillStyle = `rgb(${rgb})`;
        ctx.beginPath(); ctx.arc(bx, by, 30, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        face(ctx, bx, by, this.endRot(this.houseSide), (c) => label(c, String(i), 0, 2, { size: 38, color: '#111', outline: 0 }));
      }
    }
    // cup waiting in the hack: aim line to the button
    if (this.state === 'throw') {
      for (const c of this.app.cups.cups) {
        const x = c.x * this.W, y = c.y * this.H;
        if (!this.inHack(x) || this.ignored.has(c.id)) continue;
        const rgb = TEAM[this.turnTeam()].rgb;
        ctx.save();
        ctx.strokeStyle = `rgba(${rgb},0.6)`;
        ctx.lineWidth = 4;
        ctx.setLineDash([18, 16]);
        ctx.lineDashOffset = -t * 60;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(this.hx, this.hy); ctx.stroke();
        ctx.setLineDash([]);
        ctx.lineWidth = 6;
        ctx.strokeStyle = `rgb(${rgb})`;
        ctx.beginPath(); ctx.arc(x, y, r * (1.4 + 0.1 * Math.sin(t * 6)), 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
    }
  }

  // The throwing end: whose turn, the score, the hack, skip / new game.
  drawDelivery(ctx) {
    const { H } = this, ds = this.deliverySide, rot = this.endRot(ds), t = this.time;
    const live = this.state === 'throw' && this.thrown < this.total;
    const team = TEAM[this.turnTeam(Math.min(this.thrown, this.total - 1))];
    const ex = this.endX(ds, 0);
    face(ctx, ex, H / 2, rot, (c) => {
      shade(c, 0, -150, 1000, 400, 0.65);
      // hack target ring on the centre line
      c.save();
      c.strokeStyle = live ? `rgba(${team.rgb},${0.6 + 0.3 * Math.sin(t * 4)})` : 'rgba(200,220,255,0.4)';
      c.lineWidth = 6;
      c.setLineDash([14, 10]);
      c.beginPath(); c.arc(0, -290, 62, 0, Math.PI * 2); c.stroke();
      c.restore();
      label(c, 'HACK', 0, -290, { size: 26, color: 'rgba(220,235,255,0.75)' });
      for (const k of [0, 1]) {
        const x = k === 0 ? -250 : 250;
        panel(c, x - 95, -320, 190, 60, { r: 30, rgb: TEAM[k].rgb, alpha: 0.75, rim: 0.9 });
        label(c, `${TEAM[k].name} ${this.score[k]}`, x, -289, { size: 32, color: TEAM[k].hex });
      }
      if (live) {
        label(c, `${team.name} THROWS`, -110, -170, { size: 54, color: team.hex, glow: team.hex });
        label(c, `stone ${Math.floor(this.thrown / 2) + 1}/${this.perTeam}`, 200, -170, { size: 34, color: '#fff' });
        label(c, 'set your cup in the HACK ring · slide it into the house', 0, -45, { size: 26, weight: 700, color: '#d8e8ff' });
      } else if (this.state === 'throw') {
        label(c, 'MEASURING…', 0, -160, { size: 50, color: '#fff', glow: '#7fb8ff' });
      }
      this.drawStonePips(c, -(this.total - 1) * 20 - 80, -105);
      label(c, `END ${this.end}/${ENDS}`, 210, -105, { size: 28, weight: 800, color: '#cfe0ff' });
    });
    if (this.state === 'throw') {
      drawBtn(ctx, this.btn.skip, ['SKIP', 'STONE'], { rgb: '170,190,220', rot, t, size: 0.3 });
      drawBtn(ctx, this.btn.newGame, ['NEW', 'GAME'], { rgb: '255,120,120', rot, t, size: 0.28, alpha: 0.85 });
    }
  }

  drawStonePips(c, x0, y) {
    for (let k = 0; k < this.total; k++) {
      const team = this.turnTeam(k), x = x0 + k * 40;
      const used = k < this.thrown;
      c.fillStyle = used ? 'rgba(255,255,255,0.15)' : TEAM[team].hex;
      c.strokeStyle = TEAM[team].hex;
      c.lineWidth = 3;
      c.beginPath(); c.arc(x, y, 13, 0, Math.PI * 2); c.fill(); c.stroke();
      if (k === this.thrown && this.state === 'throw') {
        c.strokeStyle = '#fff';
        c.lineWidth = 4;
        c.beginPath(); c.arc(x, y, 20, 0, Math.PI * 2); c.stroke();
      }
    }
  }

  // Score pills in the corners of the house end, facing that end.
  drawHouseEnd(ctx) {
    const hs = this.houseSide, rot = this.endRot(hs), x = this.endX(hs, 70);
    for (const [team, y] of [[0, 120], [1, this.H - 120]]) {
      // reader's left (top for the left end, bottom for the right end) gets RED
      const yy = hs === 0 ? y : this.H - y;
      face(ctx, x, yy, rot, (c) => {
        panel(c, -95, -30, 190, 60, { r: 30, rgb: TEAM[team].rgb, alpha: 0.75, rim: 0.9 });
        label(c, `${TEAM[team].name} ${this.score[team]}`, 0, 1, { size: 32, color: TEAM[team].hex });
      });
    }
  }

  drawSetup(ctx) {
    const t = this.time;
    for (const s of [0, 1]) {
      const rot = this.endRot(s), fx = this.endX(s, 330);
      face(ctx, fx, this.H / 2, rot, (c) => {
        shade(c, 0, -60, 1100, 560, 0.8);
        label(c, 'CUP CURLING', 0, -250, { size: 68, color: '#fff', glow: '#6fb8ff' });
        label(c, 'Slide a cup from the hack into the house.', 0, -175, { size: 30, weight: 700, color: '#e6f0ff' });
        label(c, 'Closest cup to the button scores, like real curling.', 0, -132, { size: 30, weight: 700, color: '#e6f0ff' });
        label(c, 'Each point = a sip for the other team. 4 ends.', 0, -89, { size: 30, weight: 700, color: '#ffe7a3' });
        label(c, `RED: left end · GOLD: right end`, 0, -40, { size: 28, weight: 800, color: '#cfe0ff' });
        label(c, `${this.perTeam} CUP${this.perTeam > 1 ? 'S' : ''} EACH`, -180, 45, { size: 30, color: '#fff' });
      });
      drawBtn(ctx, this.btn.minus[s], '−', { rgb: '150,210,255', rot, t, size: 0.9, alpha: this.perTeam > 1 ? 1 : 0.4 });
      drawBtn(ctx, this.btn.plus[s], '+', { rgb: '150,210,255', rot, t, size: 0.9, alpha: this.perTeam < 4 ? 1 : 0.4 });
      drawBtn(ctx, this.btn.start[s], 'START', { rgb: TEAM[s].rgb, rot, t, size: 0.3 });
    }
  }

  drawClear(ctx) {
    const t = this.time;
    for (const s of [0, 1]) {
      const rot = this.endRot(s), mx = s === 0 ? this.W / 2 - 210 : this.W / 2 + 210;
      face(ctx, mx, this.H / 2, rot, (c) => {
        shade(c, 0, 0, 760, 420, 0.8);
        label(c, 'CLEAR THE ICE', 0, -90, { size: 56, color: '#fff', glow: '#7fb8ff' });
        label(c, `take the cups off to start end ${this.end}`, 0, -30, { size: 28, weight: 700, color: '#d8e8ff' });
      });
      drawBtn(ctx, this.btn.anyway[s], ['START', 'ANYWAY'], { rgb: '150,210,255', rot, t, size: 0.27 });
    }
  }

  drawEndOver(ctx) {
    const t = this.time, fin = this.state === 'final';
    for (const s of [0, 1]) {
      const rot = this.endRot(s), mx = s === 0 ? this.W / 2 - 210 : this.W / 2 + 210;
      face(ctx, mx, this.H / 2, rot, (c) => {
        shade(c, 0, 0, 820, 560, 0.85);
        if (fin) {
          const w = TEAM[this.winner], l = TEAM[1 - this.winner];
          label(c, `${w.name} WINS!`, 0, -150, { size: 76, color: w.hex, glow: w.hex });
          label(c, `${this.score[this.winner]} – ${this.score[1 - this.winner]}`, 0, -85, { size: 44, color: '#fff' });
          label(c, `${l.name}: FINISH YOUR DRINKS`, 0, -25, { size: 36, color: '#ffe7a3', glow: '#ff9f43' });
        } else if (this.msg) {
          const pop = clamp(this.msg.t * 4, 0, 1);
          c.save();
          c.scale(0.6 + 0.4 * pop, 0.6 + 0.4 * pop);
          label(c, this.msg.text, 0, -150, { size: 64, color: '#fff', glow: `rgb(${this.msg.rgb})` });
          c.restore();
          label(c, this.msg.sub, 0, -85, { size: 34, color: '#ffe7a3', glow: '#ff9f43' });
          label(c, `${TEAM[0].name} ${this.score[0]}  ·  ${TEAM[1].name} ${this.score[1]}`, 0, -32, { size: 32, weight: 800, color: '#cfe0ff' });
          if (this.stateT > 1.5) label(c, 'wrong colour? tap the ring around a cup', 0, 14, { size: 26, weight: 700, color: 'rgba(210,225,255,0.8)' });
        }
      });
      const btn = this.btn.next[s];
      if (btn.enabled) drawBtn(ctx, btn, fin ? ['PLAY', 'AGAIN'] : this.end + 1 > ENDS ? ['EXTRA', 'END'] : ['NEXT', 'END'], { rgb: TEAM[s].rgb, rot, t, size: 0.28 });
    }
  }

  // Short call-outs (shot rock, hogged, ...) facing both ends.
  drawMsg(ctx) {
    const m = this.msg, k = m.t / m.life;
    const a = k > 0.85 ? (1 - k) / 0.15 : 1, pop = clamp(m.t * 5, 0, 1);
    for (const s of [0, 1]) {
      const rot = this.endRot(s), mx = s === 0 ? this.W / 2 - 230 : this.W / 2 + 230;
      face(ctx, mx, this.H / 2, rot, (c) => {
        c.globalAlpha = a;
        shade(c, 0, -10, 760, 260, 0.6);
        c.scale(0.7 + 0.3 * pop, 0.7 + 0.3 * pop);
        label(c, m.text, 0, -30, { size: 60, color: '#fff', glow: `rgb(${m.rgb})` });
        if (m.sub) label(c, m.sub, 0, 30, { size: 28, weight: 800, color: '#ffe7a3' });
      });
    }
  }
}
