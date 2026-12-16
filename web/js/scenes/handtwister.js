// HAND TWISTER
// Twister for hands on the island. Each long side owns a half of the table full of coloured dots
// (red, blue, yellow, green). A spinner calls one side at a time: "NICE SIDE: a HAND on GREEN!".
// That side has a few seconds to put something on a free dot of that colour and hold it for 0.5 s
// to claim it. Every claimed dot must STAY touched: a dot with no touch on it for 1.0 s is dropped
// (forgiving for Kinect blob flicker; hovering does not count) and the other side wins the round.
// Too slow to claim a call also loses. The calls come faster and faster; with music on, the
// spinner lands on the beat and the claim window is counted in beats.
// One player per side, or a team per side (more hands, more dots).
// Two states: while a call is open, a hand HOVERING over a dot of the called colour gets a
// "put it here" target lock (a wrong-colour dot shows a red cross instead); TOUCHING claims.

import { Sparkles, glowSprite, clamp, rand } from '../fx.js';
import { sfx } from '../sfx.js';
import { Confetti, TouchButton, drawButton, shade } from './games-common.js';
import { face, label, panel, Shake, beatBump, hoverHalo } from './arcade-common.js';
import { Hands } from './hands.js';

const COLORS = [
  { name: 'RED', rgb: '255,60,75', hex: '#ff3c4b' },
  { name: 'BLUE', rgb: '70,150,255', hex: '#4696ff' },
  { name: 'YELLOW', rgb: '255,215,50', hex: '#ffd732' },
  { name: 'GREEN', rgb: '60,225,110', hex: '#3ce16e' },
];
const SIDES = [
  { name: 'NICE', rgb: '150,225,255', hex: '#96e1ff', rot: 0 }, // bottom long side
  { name: 'NAUGHTY', rgb: '235,100,255', hex: '#eb64ff', rot: Math.PI }, // top long side
];
const PARTS = ['a HAND', 'a HAND', 'a HAND', 'the OTHER HAND', 'an ELBOW', 'a THUMB', 'a PINKY', 'your KNUCKLES', 'a FOREARM', 'ONE FINGER', 'a HAND', 'a WRIST'];
const FAILS = ['YOU LET GO!', 'BUTTERFINGERS!', 'SLIPPED!', 'DOT DROPPED!'];
const DOT_R = 52;
const TOUCH_PAD = 22; // a touch within DOT_R + pad of a dot's centre is "on" it
const CLAIM_T = 0.5;
const LOSE_T = 1.0;
const COLS = [150, 310, 470, 630, 1290, 1450, 1610, 1770];
const ROWS = [150, 300]; // offsets from the centre line toward the side's edge

export default class HandTwisterScene {
  static id = 'handtwister';
  static touchFx = 'touch'; // touch FX layer: trails + ripples, no cup glow (cups / table are game pieces)
  static title = 'Hand Twister';
  static kind = 'game';
  static ownSounds = true;
  static backdrop = { image: 'bg-gameshow.jpg', fx: 'still', dim: 0.5, snow: 0.05, veil: 0.45, atmos: [0.05, 0.03, 0.12], vignette: 0.5, edgeFrost: 0.2 };
  static rules = {
    goal: 'Twister for hands: keep a hand on every dot you claim. First side to let go loses.',
    lines: [
      'One player or team per long side; your dots are on your half',
      'The spinner calls a side, a body part and a colour: put it on a free dot of that colour',
      'Hold it there half a second to claim it, then KEEP it there',
      'A dot left untouched for a second is dropped: the other side wins the round',
      'Too slow to claim a call also loses. Calls get faster. Losers drink!',
    ],
  };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    const { W, H } = this;
    this.fx = new Sparkles();
    this.confetti = new Confetti();
    this.shake = new Shake();
    this.time = 0;
    this.startBtn = new TouchButton(W / 2, H / 2, 105, { cooldown: 1 });
    // dots: side 0 on the bottom half; side 1 is the same layout turned 180 degrees
    this.dots = [];
    for (let s = 0; s < 2; s++) {
      ROWS.forEach((dy, r) => COLS.forEach((cx, c) => {
        const x = s === 0 ? cx : W - cx, y = s === 0 ? H / 2 + dy : H / 2 - dy;
        this.dots.push({ side: s, x, y, color: (c + r * 2) % 4, claimed: false, hold: 0, lost: 0, claimT: 0 });
      }));
    }
    this.wins = [0, 0];
    this.reset();
  }

  reset() {
    this.state = 'setup'; // setup | spin | claim | over
    this.stateT = 0;
    this.calls = 0;
    this.turn = Math.random() < 0.5 ? 0 : 1;
    this.call = null;
    this.loser = -1;
    this.spinA = 0;
    for (const d of this.dots) Object.assign(d, { claimed: false, hold: 0, lost: 0, claimT: 0 });
  }

  go(s) { this.state = s; this.stateT = 0; }

  start() {
    this.reset();
    this.app.stats && this.app.stats.event('game-start', { game: 'handtwister' });
    sfx.play('horn', { vol: 0.6 });
    this.nextCall();
  }

  beatLen() { const m = this.app.music; return m && m.bpm ? 60 / clamp(m.bpm, 70, 180) : 0.5; }

  // Pick the next call for the side whose turn it is and start the spinner.
  nextCall() {
    const s = this.turn;
    const free = this.dots.filter((d) => d.side === s && !d.claimed);
    const avail = [0, 1, 2, 3].filter((c) => free.some((d) => d.color === c));
    if (!avail.length) { this.fail(s, 'OUT OF DOTS!'); return; }
    const color = avail[(Math.random() * avail.length) | 0];
    const n = this.calls;
    const m = this.app.music;
    let spin = Math.max(0.7, 1.8 - 0.09 * n);
    let win = Math.max(3.5, 9 - 0.45 * n);
    if (m) { const b = this.beatLen(); spin = 2 * b; win = Math.ceil(win / b) * b; }
    this.call = { side: s, color, part: PARTS[(Math.random() * PARTS.length) | 0], spin, win, waitBeat: !!m };
    this.spinFrom = this.spinA;
    this.spinTo = this.spinA + Math.PI * 2 * (3 + Math.min(3, n * 0.3)) + this.colorAngle(color) - (this.spinA % (Math.PI * 2)) + rand(-0.5, 0.5);
    this.lastTick = 0;
    this.go('spin');
  }

  // Spinner quadrant c is centred on this angle (0 = pointing right, clockwise).
  colorAngle(c) { return -Math.PI / 4 + c * (Math.PI / 2) + Math.PI / 4; }

  fail(side, why) {
    if (this.state === 'over') return;
    this.loser = side;
    this.failWhy = why || FAILS[(Math.random() * FAILS.length) | 0];
    const win = 1 - side;
    this.wins[win]++;
    const held = this.dots.filter((d) => d.claimed && d.side === side).length;
    const heldW = this.dots.filter((d) => d.claimed && d.side === win).length;
    this.go('over');
    sfx.play('buzz', { vol: 0.9 });
    sfx.play('boom', { vol: 0.5, pitch: 1.4 });
    setTimeout(() => sfx.play('cheer', { vol: 0.8 }), 450);
    this.shake.kick(18);
    const { W, H } = this;
    this.confetti.burst(W / 2, win === 0 ? H * 0.75 : H * 0.25, 180, 1100);
    this.app.backdrop.splash(0.5, side === 0 ? 0.75 : 0.25, 2, 3);
    const st = this.app.stats;
    if (st) {
      st.event('game-end', { game: 'handtwister', winner: SIDES[win].name, detail: `${this.calls} calls, ${heldW} vs ${held} dots` });
      st.event('score', { game: 'handtwister', who: SIDES[win].name, n: 1 });
      if (this.calls >= 8) st.event('highlight', { game: 'handtwister', text: `Hand Twister: ${SIDES[win].name} side out-twisted ${SIDES[side].name} after ${this.calls} calls` });
    }
  }

  touchOn(d, pts) {
    const rr = (DOT_R + TOUCH_PAD) ** 2;
    return pts.some((p) => (p.x - d.x) ** 2 + (p.y - d.y) ** 2 < rr);
  }

  update(dt, field) {
    const { W, H } = this, m = this.app.music;
    this.time += dt;
    this.stateT += dt;
    this.fx.update(dt);
    this.confetti.update(dt);
    this.shake.update(dt);
    const pts = field.touches.map((t) => ({ x: t.x * W, y: t.y * H }));
    (this.hands ||= new Hands()).update(dt, field, W, H);
    for (const d of this.dots) {
      const on = !d.claimed && this.hands.list.some((h) => h.state === 'hover' && (h.x - d.x) ** 2 + (h.y - d.y) ** 2 < (DOT_R + TOUCH_PAD) ** 2);
      d.hov = (d.hov || 0) + ((on ? 1 : 0) - (d.hov || 0)) * Math.min(1, dt * 10);
    }

    const startPressed = this.startBtn.update(dt, field, W, H); // every frame, so its re-arm state stays current
    if (this.state === 'setup' || (this.state === 'over' && this.stateT > 2.5)) {
      if (startPressed) { sfx.play('click'); this.start(); }
      return;
    }
    if (this.state === 'over') return;

    // every claimed dot must stay touched
    for (const d of this.dots) {
      if (!d.claimed) continue;
      if (this.touchOn(d, pts)) d.lost = 0;
      else {
        const before = d.lost;
        d.lost += dt;
        if (before < 0.35 && d.lost >= 0.35) sfx.play('tick', { x: d.x / W, pitch: 1.6, vol: 0.7 });
        if (d.lost >= LOSE_T) { d.dropped = true; this.fail(d.side); return; }
      }
    }

    const c = this.call;
    if (this.state === 'spin') {
      // music: the spinner starts on a beat (so it lands on one two beats later)
      if (c.waitBeat) {
        c.waited = (c.waited || 0) + dt;
        if (m && !m.onBeat && c.waited < 1.2) { this.stateT = 0; return; }
        c.waitBeat = false;
        this.stateT = 0;
      }
      const k = clamp(this.stateT / c.spin, 0, 1);
      const e = 1 - Math.pow(1 - k, 3);
      const a = this.spinFrom + (this.spinTo - this.spinFrom) * e;
      // a click each time the arrow passes a quadrant edge
      const q = Math.floor((a + Math.PI / 4) / (Math.PI / 2));
      if (q !== this.lastTick) { this.lastTick = q; sfx.play('tick', { pitch: 1.2 + k * 0.5, vol: 0.5 }); }
      this.spinA = a;
      if (k >= 1) {
        this.calls++;
        sfx.play('chime', { pitch: 1 + (this.calls % 4) * 0.12 });
        sfx.play('whoosh', { vol: 0.5 });
        this.fx.ring(W / 2, H / 2, { color: COLORS[c.color].rgb, radius: 420, life: 0.7, width: 14 });
        this.go('claim');
      }
      return;
    }

    if (this.state === 'claim') {
      let claimed = null;
      for (const d of this.dots) {
        if (d.claimed || d.side !== c.side || d.color !== c.color) { d.hold = 0; continue; }
        if (this.touchOn(d, pts)) d.hold += dt;
        else d.hold = Math.max(0, d.hold - dt * 2);
        if (d.hold >= CLAIM_T && !claimed) claimed = d;
      }
      if (claimed) {
        claimed.claimed = true;
        claimed.lost = 0;
        claimed.claimT = this.time;
        claimed.hold = 0;
        for (const d of this.dots) d.hold = 0;
        sfx.play('pop', { x: claimed.x / W, pitch: 1.2 });
        sfx.play('sparkle', { x: claimed.x / W, vol: 0.6 });
        this.fx.burst(claimed.x, claimed.y, { count: 36, color: COLORS[c.color].rgb, speed: 420, life: 0.7, size: 20 });
        this.fx.ring(claimed.x, claimed.y, { color: SIDES[c.side].rgb, radius: 160, life: 0.5, width: 10 });
        this.app.backdrop.splash(claimed.x / W, claimed.y / H, 0.8, 1.2);
        this.turn = 1 - this.turn;
        this.nextCall();
        return;
      }
      const left = c.win - this.stateT;
      if (left < 3 && Math.floor(left * 2) !== this._lastWarn) { this._lastWarn = Math.floor(left * 2); sfx.play('tick', { pitch: 0.8, vol: 0.6 }); }
      if (left <= 0) this.fail(c.side, 'TOO SLOW!');
    }
  }

  onEvent() {}

  // ------------------------------------------------------------------ drawing
  render(ctx) {
    const { W, H } = this;
    ctx.save();
    this.shake.apply(ctx);
    this.drawHalves(ctx);
    for (const d of this.dots) this.drawDot(ctx, d);
    for (const d of this.dots) if ((d.hov || 0) > 0.02 && this.state === 'claim') this.drawDotHover(ctx, d);
    if (this.state !== 'setup' && !(this.state === 'over' && this.stateT > 2.5)) this.drawSpinner(ctx);
    if (this.state === 'spin' || this.state === 'claim') this.drawCall(ctx);
    this.drawScores(ctx);
    this.fx.render(ctx);
    this.confetti.render(ctx);
    if (this.state === 'setup') this.drawSetup(ctx);
    if (this.state === 'over') this.drawOver(ctx);
    ctx.restore();
    void W;
  }

  drawHalves(ctx) {
    const { W, H } = this;
    const bump = beatBump(this.app.music);
    for (let s = 0; s < 2; s++) {
      const active = (this.state === 'claim' || this.state === 'spin') && this.call && this.call.side === s;
      const y0 = s === 0 ? H / 2 : 0;
      const g = ctx.createLinearGradient(0, s === 0 ? H : 0, 0, H / 2);
      const a = 0.12 + (active ? 0.14 + 0.06 * Math.sin(this.time * 6) : 0) + bump * 0.08;
      g.addColorStop(0, `rgba(${SIDES[s].rgb},${a})`);
      g.addColorStop(1, `rgba(${SIDES[s].rgb},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(0, y0, W, H / 2);
    }
    // the centre line
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.setLineDash([24, 18]);
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(40, H / 2); ctx.lineTo(W / 2 - 200, H / 2); ctx.moveTo(W / 2 + 200, H / 2); ctx.lineTo(W - 40, H / 2); ctx.stroke();
    ctx.restore();
  }

  // Hover over a dot during a call: target lock on the right colour, a red cross on a wrong one.
  drawDotHover(ctx, d) {
    const c = this.call, k = d.hov, t = this.time;
    const right = c && c.side === d.side && c.color === d.color;
    if (right) {
      hoverHalo(ctx, d.x, d.y, DOT_R, k, { rgb: COLORS[d.color].rgb, t });
      return;
    }
    ctx.save();
    ctx.globalAlpha = k * 0.85;
    ctx.strokeStyle = 'rgb(255,70,70)';
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    const a = DOT_R * 0.55;
    ctx.beginPath();
    ctx.moveTo(d.x - a, d.y - a); ctx.lineTo(d.x + a, d.y + a);
    ctx.moveTo(d.x + a, d.y - a); ctx.lineTo(d.x - a, d.y + a);
    ctx.stroke();
    ctx.restore();
  }

  drawDot(ctx, d) {
    const col = COLORS[d.color], t = this.time;
    const c = this.call;
    const live = this.state === 'claim' && c && c.side === d.side && c.color === d.color && !d.claimed;
    const bump = beatBump(this.app.music);
    let r = DOT_R * (1 + (live ? 0.08 + 0.06 * Math.sin(t * 9) : 0) + bump * 0.05);
    ctx.save();
    shade(ctx, d.x, d.y, r * 3, r * 3, 0.45);
    // glow
    ctx.globalCompositeOperation = 'lighter';
    const ga = d.claimed ? 0.9 : live ? 0.75 : 0.25;
    const g = r * (d.claimed ? 4 : live ? 3.6 : 2.6);
    ctx.globalAlpha = ga;
    ctx.drawImage(glowSprite(col.rgb, 128), d.x - g / 2, d.y - g / 2, g, g);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    // disc
    const grd = ctx.createRadialGradient(d.x - r * 0.3, d.y - r * 0.35, r * 0.1, d.x, d.y, r);
    const dimA = d.claimed || live ? 1 : this.state === 'claim' ? 0.45 : 0.7;
    grd.addColorStop(0, `rgba(255,255,255,${0.75 * dimA})`);
    grd.addColorStop(0.3, `rgba(${col.rgb},${dimA})`);
    grd.addColorStop(1, `rgba(${col.rgb},${0.75 * dimA})`);
    ctx.fillStyle = grd;
    ctx.beginPath(); ctx.arc(d.x, d.y, r, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = `rgba(255,255,255,${0.35 * dimA})`;
    ctx.stroke();
    // claim progress ring
    if (live) {
      ctx.setLineDash([14, 12]);
      ctx.lineDashOffset = -t * 50;
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
      ctx.beginPath(); ctx.arc(d.x, d.y, r + 16, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      if (d.hold > 0) {
        ctx.lineWidth = 12;
        ctx.lineCap = 'round';
        ctx.strokeStyle = '#fff';
        ctx.beginPath(); ctx.arc(d.x, d.y, r + 16, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp(d.hold / CLAIM_T, 0, 1)); ctx.stroke();
      }
    }
    // claimed: side-coloured ring; red warning while nothing is on it
    if (d.claimed) {
      const warn = d.lost > 0.15 && this.state !== 'over';
      ctx.lineWidth = 9;
      ctx.strokeStyle = warn ? `rgba(255,${Math.round(60 + 60 * Math.sin(t * 25))},60,1)` : `rgb(${SIDES[d.side].rgb})`;
      ctx.shadowColor = ctx.strokeStyle;
      ctx.shadowBlur = 20;
      ctx.beginPath(); ctx.arc(d.x, d.y, r + 12, 0, Math.PI * 2); ctx.stroke();
      if (warn) {
        ctx.lineWidth = 12;
        ctx.strokeStyle = '#ff3030';
        ctx.beginPath(); ctx.arc(d.x, d.y, r + 28, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - clamp(d.lost / LOSE_T, 0, 1))); ctx.stroke();
      }
      ctx.shadowBlur = 0;
      if (d.dropped && this.state === 'over') {
        ctx.strokeStyle = '#ff3030';
        ctx.lineWidth = 12;
        ctx.beginPath(); ctx.moveTo(d.x - r, d.y - r); ctx.lineTo(d.x + r, d.y + r); ctx.moveTo(d.x + r, d.y - r); ctx.lineTo(d.x - r, d.y + r); ctx.stroke();
      }
    }
    ctx.restore();
    if (d.claimed && d.lost > 0.15 && this.state !== 'over') {
      const rot = SIDES[d.side].rot;
      face(ctx, d.x, d.y, rot, (g) => label(g, 'HOLD IT!', 0, -r - 52, { size: 34, color: '#fff', glow: '#ff3030' }));
    }
  }

  drawSpinner(ctx) {
    const { W, H } = this, R = 128, cx = W / 2, cy = H / 2;
    const bump = beatBump(this.app.music);
    ctx.save();
    shade(ctx, cx, cy, R * 3.4, R * 3.4, 0.8);
    ctx.translate(cx, cy);
    ctx.scale(1 + bump * 0.04, 1 + bump * 0.04);
    for (let c = 0; c < 4; c++) {
      const a0 = this.colorAngle(c) - Math.PI / 4, a1 = a0 + Math.PI / 2;
      ctx.fillStyle = COLORS[c].hex;
      ctx.globalAlpha = this.state === 'claim' && this.call && this.call.color !== c ? 0.35 : 0.95;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, R, a0, a1); ctx.closePath(); ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.stroke();
    for (let c = 0; c < 4; c++) {
      const a = this.colorAngle(c) - Math.PI / 4;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * R, Math.sin(a) * R); ctx.stroke();
    }
    // arrow
    ctx.rotate(this.spinA);
    ctx.fillStyle = '#fff';
    ctx.shadowColor = 'rgba(0,0,0,0.8)';
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.moveTo(R * 0.95, 0); ctx.lineTo(R * 0.15, -20); ctx.lineTo(-R * 0.35, -10); ctx.lineTo(-R * 0.35, 10); ctx.lineTo(R * 0.15, 20); ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#222';
    ctx.beginPath(); ctx.arc(0, 0, 14, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  drawCall(ctx) {
    const { W, H } = this, c = this.call;
    const landed = this.state === 'claim';
    const col = COLORS[c.color], side = SIDES[c.side];
    const k = landed ? clamp(this.stateT * 4, 0, 1) : 0;
    const left = landed ? Math.max(0, c.win - this.stateT) : c.win;
    for (const rot of [0, Math.PI]) {
      const own = rot === side.rot;
      face(ctx, W / 2, H / 2, rot, (g) => {
        g.translate(0, 0);
        const y0 = 205;
        shade(g, 0, y0 + 75, 620, 250, 0.7);
        label(g, `${side.name} SIDE${own ? ' (YOU)' : ''}`, 0, y0, { size: 40, color: side.hex, glow: `rgb(${side.rgb})` });
        if (!landed) {
          label(g, 'spinning...', 0, y0 + 70, { size: 44, weight: 800, color: '#fff' });
        } else {
          const s = 0.6 + 0.4 * k;
          g.save();
          g.translate(0, y0 + 58);
          g.scale(s, s);
          label(g, `${c.part} on`, 0, 0, { size: 46, color: '#fff' });
          label(g, `${col.name}!`, 0, 62, { size: 76, color: col.hex, glow: `rgb(${col.rgb})` });
          g.restore();
          // time left bar
          const w = 420, f = clamp(left / c.win, 0, 1);
          g.fillStyle = 'rgba(255,255,255,0.15)';
          g.fillRect(-w / 2, y0 + 160, w, 12);
          g.fillStyle = f < 0.3 ? '#ff4040' : '#fff';
          g.fillRect(-w / 2, y0 + 160, w * f, 12);
        }
      });
    }
  }

  drawScores(ctx) {
    const { W, H } = this;
    if (this.state === 'setup') return;
    for (let s = 0; s < 2; s++) {
      const sd = SIDES[s];
      const held = this.dots.filter((d) => d.claimed && d.side === s).length;
      const [x, y] = s === 0 ? [330, H - 52] : [W - 330, 52];
      face(ctx, x, y, sd.rot, (g) => {
        panel(g, -230, -34, 460, 68, { rgb: sd.rgb, alpha: 0.75, r: 34 });
        label(g, `${sd.name} · ${held} held · ${this.wins[s]} won`, 0, 1, { size: 30, color: '#fff' });
      });
    }
  }

  drawSetup(ctx) {
    const { W, H } = this, t = this.time;
    for (const rot of [0, Math.PI]) {
      face(ctx, W / 2, H / 2, rot, (g) => {
        shade(g, 0, 230, 900, 260, 0.75);
        label(g, 'HAND TWISTER', 0, 190, { size: 72, color: '#fff', glow: '#eb64ff' });
        label(g, 'Claim dots when called. Keep a hand on ALL of them.', 0, 258, { size: 30, weight: 700, color: '#e8f4ff' });
        label(g, 'Let go for a second and your side loses!', 0, 300, { size: 30, weight: 700, color: '#ffd0f8' });
      });
    }
    drawButton(ctx, this.startBtn, 'START', { rgb: '235,100,255', t, size: 0.3 });
  }

  drawOver(ctx) {
    const { W, H } = this, t = this.time;
    const lose = this.loser, win = 1 - lose;
    const k = clamp(this.stateT * 3, 0, 1);
    for (let s = 0; s < 2; s++) {
      const sd = SIDES[s];
      face(ctx, W / 2, H / 2, sd.rot, (g) => {
        g.save();
        g.translate(0, 230);
        g.scale(0.5 + 0.5 * k, 0.5 + 0.5 * k);
        shade(g, 0, 0, 900, 300, 0.85);
        if (s === lose) {
          label(g, this.failWhy, 0, -40, { size: 84, color: '#ff5a5a', glow: '#ff2020' });
          label(g, 'DRINK!', 0, 50, { size: 64, color: '#fff', glow: '#ff8a3a' });
        } else {
          label(g, `${SIDES[win].name} WINS!`, 0, -40, { size: 84, color: SIDES[win].hex, glow: `rgb(${SIDES[win].rgb})` });
          label(g, `${SIDES[lose].name} let go. Watch them drink.`, 0, 40, { size: 34, weight: 800, color: '#fff' });
        }
        g.restore();
      });
    }
    if (this.stateT > 2.5) drawButton(ctx, this.startBtn, 'AGAIN', { rgb: '235,100,255', t, size: 0.3 });
  }
}
