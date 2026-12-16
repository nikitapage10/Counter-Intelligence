// HIT MIDNIGHT
// A timing game for 2-8 players standing around the island. Everyone claims a pad at the table edge
// (four along each long side, each facing its owner). A big countdown clock in the middle runs from 10;
// somewhere around 5 it glitches out and disappears, and everyone keeps counting in their head and taps
// their pad at the exact moment they think it hits 0:00. Midnight!
// Reveal: each player's error ("+0.31s", "-1.20s"). The closest scores a point and gets a gold MIDNIGHT!
// firework; the furthest off, and anyone more than a second out (or who never tapped), drinks.
// The clock hides earlier every round. First to 5 wins.
// Kinect noise: pads are debounced TouchButtons, a hand that is already on a pad when the countdown starts
// has to lift and tap again, and only the first tap of a round counts.

import { sfx } from '../sfx.js';
import { Sparkles, glowSprite, textBothSides, clamp, rand } from '../fx.js';
import { font, TouchButton, drawButton, Confetti, dim, shade } from './games-common.js';

const COUNT_FROM = 10;     // the clock starts here (seconds to midnight)
const LATE_LIMIT = 2.5;    // the round ends this long after midnight even if someone never tapped
const WIN = 5;             // first to this many points wins
const DRINK_OVER = 1;      // more than this many seconds off: drink
const INTRO = 2.4;         // "Round n, hands off the pads" before the clock starts
const PAD_R = 72;
const CLOCK_R = 205;
const GOLD = '255,205,90';

// Eight pad slots: four along the bottom edge (read from the bottom), four along the top (read from the top).
// x positions keep clear of the menu / rules pills in the middle of each long edge.
const SLOT_X = [185, 480, 1440, 1735];
const COLORS = [
  { rgb: '255,205,90', hex: '#ffcd5a' },   // gold
  { rgb: '255,120,175', hex: '#ff78af' },  // rose
  { rgb: '90,175,255', hex: '#5aafff' },   // electric blue
  { rgb: '215,225,240', hex: '#d7e1f0' },  // silver
  { rgb: '175,125,255', hex: '#af7dff' },  // violet
  { rgb: '245,225,165', hex: '#f5e1a5' },  // champagne
  { rgb: '90,230,190', hex: '#5ae6be' },   // mint
  { rgb: '255,145,100', hex: '#ff9164' },  // coral
];

const nextYear = () => { const d = new Date(); return d.getMonth() === 11 ? d.getFullYear() + 1 : d.getFullYear(); };
const fmtErr = (e) => (e == null ? 'MISSED' : `${e >= 0 ? '+' : '-'}${Math.abs(e).toFixed(2)}s`);

export default class HitMidnightScene {
  static id = 'hitmidnight';
  static touchFx = false; // touch FX layer (touchfx.js) off: precise UI / own touch feedback
  static title = 'Hit Midnight';
  static kind = 'game';
  static ownSounds = true;
  static backdrop = { image: 'bg-fireworks.jpg', fx: 'still', night: 0.3, dim: 0.62, snow: 0.06, veil: 0.3, atmos: [0.03, 0.03, 0.08], vignette: 0.5, glow: [1.2, 1.0, 0.9] };
  static rules = {
    goal: 'Tap your pad at exactly midnight. The clock vanishes before it gets there!',
    lines: [
      'Up to 8 players: tap a pad at the table edge to join (tap again to leave), then tap START',
      'The clock counts down from 10. Around 5 it glitches out: keep counting in your head',
      'Tap your pad once when you think it hits 0:00. Only your first tap counts',
      'Closest to midnight scores a point. Furthest off, or more than 1 second out, drinks',
      'The clock hides earlier every round. First to 5 points wins',
    ],
  };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    const { W, H } = this;
    this.players = [];
    for (let side = 0; side < 2; side++) {
      for (let k = 0; k < 4; k++) {
        const lx = SLOT_X[k];
        const x = side === 0 ? lx : W - lx, y = side === 0 ? H - 120 : 120;
        const i = side * 4 + k;
        this.players.push({
          i, side, x, y, rot: side === 0 ? 0 : Math.PI, name: `PLAYER ${i + 1}`, ...COLORS[i],
          btn: new TouchButton(x, y, PAD_R, { cooldown: 0.6, rearm: 0.15, pad: 22 }),
          joined: false, score: 0, tap: null, err: null, flash: 0, result: null,
        });
      }
    }
    this.startBtn = new TouchButton(W / 2, H / 2, 105, { cooldown: 0.8 });
    this.nextBtn = new TouchButton(W / 2, H / 2, 100, { cooldown: 0.8 });
    this.fx = new Sparkles();
    this.confetti = new Confetti();
    this.rockets = [];
    this.time = 0;
    this.reset();
  }

  reset() {
    this.nye = (this.app.config.theme || 'newyear') !== 'christmas';
    this.year = nextYear();
    this.state = 'setup'; // setup | intro | count | reveal | over
    this.stateT = 0;
    this.round = 0;
    this.winner = null;
    for (const p of this.players) Object.assign(p, { score: 0, tap: null, err: null, result: null });
  }

  get active() { return this.players.filter((p) => p.joined); }

  go(state) {
    this.state = state;
    this.stateT = 0;
    this.lastTick = 99;
  }

  // ------------------------------------------------------------------------------ flow
  startGame() {
    for (const p of this.players) Object.assign(p, { score: 0 });
    this.round = 0;
    this.winner = null;
    this.app.stats && this.app.stats.event('game-start', { game: 'hitmidnight' });
    sfx.play('chime', { vol: 0.6 });
    this.startRound();
  }

  startRound() {
    // the clock hides somewhere between 3 and 6 seconds to go, earlier every round (up to 8.5)
    this.hideAt = Math.min(8.5, rand(3, 6) + this.round * 0.7);
    for (const p of this.players) Object.assign(p, { tap: null, err: null, result: null });
    this.go('intro');
  }

  // The countdown runs on the wall clock, not the frame dt (the app caps dt at 50 ms, so a slow frame
  // would otherwise stretch the clock while people count real seconds in their head).
  get countT() { return (performance.now() - this.countStart) / 1000; }

  beginCount() {
    this.go('count');
    this.countStart = performance.now();
    // hands already resting on a pad must lift and tap again; nothing from before the start counts
    for (const p of this.active) { p.btn.free = 0; p.btn.since = 0; }
  }

  endRound() {
    const ps = this.active;
    for (const p of ps) p.err = p.tap == null ? null : p.tap - COUNT_FROM;
    const tapped = ps.filter((p) => p.err != null);
    const best = tapped.length ? Math.min(...tapped.map((p) => Math.abs(p.err))) : null;
    const worst = tapped.length ? Math.max(...tapped.map((p) => Math.abs(p.err))) : null;
    for (const p of ps) {
      const a = p.err == null ? Infinity : Math.abs(p.err);
      const win = best != null && a <= best + 1e-6;
      const drink = !win && (a === Infinity || a > DRINK_OVER || (tapped.length > 1 && a >= worst - 1e-6));
      p.result = win ? 'win' : drink ? 'drink' : 'ok';
      if (win) {
        p.score++;
        this.app.stats && this.app.stats.event('score', { game: 'hitmidnight', who: p.name, n: 1 });
        if (a <= 0.05) this.app.stats && this.app.stats.event('highlight', { game: 'hitmidnight', text: `${p.name} hit midnight dead on: ${a.toFixed(2)}s` });
      }
    }
    this.go('reveal');
    // fireworks: a show over the middle, then the gold MIDNIGHT! burst over each winner
    sfx.play('horn', { vol: 0.7 });
    sfx.play('cheer', { vol: 0.6 });
    const { W, H } = this;
    for (let k = 0; k < 7; k++) this.rockets.push({ t: 0.15 + k * 0.22, x: rand(0.25, 0.75) * W, y: rand(0.25, 0.75) * H, rgb: COLORS[(Math.random() * COLORS.length) | 0].rgb, big: false });
    for (const p of ps) if (p.result === 'win') this.rockets.push({ t: 0.5, x: p.x, y: p.side === 0 ? p.y - 150 : p.y + 150, rgb: GOLD, big: true });
    this.confetti.burst(W / 2, H / 2, 220, 1100, ['255,205,90', '255,240,200', '215,225,240', '255,120,175', '90,175,255']);
    this.app.backdrop?.splash(0.5, 0.5, 2.5, 4);
    const champ = ps.find((p) => p.score >= WIN);
    if (champ) {
      const top = Math.max(...ps.map((p) => p.score));
      this.winner = ps.filter((p) => p.score === top);
    }
  }

  finishGame() {
    const w = this.winner;
    this.go('over');
    sfx.play('win', { vol: 0.8 });
    const names = w.map((p) => p.name).join(' & ');
    this.app.stats && this.app.stats.event('game-end', { game: 'hitmidnight', winner: names, detail: `first to ${WIN} after ${this.round + 1} rounds` });
    for (const p of w) for (let k = 0; k < 4; k++) this.rockets.push({ t: 0.2 + k * 0.4, x: p.x + rand(-80, 80), y: p.side === 0 ? p.y - rand(120, 260) : p.y + rand(120, 260), rgb: k % 2 ? GOLD : p.rgb, big: true });
  }

  // ------------------------------------------------------------------------------ update
  update(dt, field) {
    const { W, H } = this;
    this.time += dt;
    this.stateT += dt;
    this.fx.update(dt);
    this.confetti.update(dt);
    for (const p of this.players) p.flash = Math.max(0, p.flash - dt * 1.5);
    for (let k = this.rockets.length - 1; k >= 0; k--) {
      const r = this.rockets[k];
      r.t -= dt;
      if (r.t > 0) continue;
      this.rockets.splice(k, 1);
      this.fx.burst(r.x, r.y, { count: r.big ? 90 : 55, color: r.rgb, speed: r.big ? 520 : 380, size: r.big ? 30 : 24, life: 1.4, gravity: 60 });
      this.fx.ring(r.x, r.y, { color: r.rgb, radius: r.big ? 260 : 180, life: 0.8, width: r.big ? 12 : 8 });
      if (r.big) this.confetti.burst(r.x, r.y, 70, 700, ['255,205,90', '255,240,200', '255,225,150']);
      sfx.play('boom', { x: r.x / W, vol: r.big ? 0.6 : 0.35, pitch: rand(0.8, 1.3) });
    }

    const pads = this.players.map((p) => p.btn.update(dt, field, W, H));

    if (this.state === 'setup') {
      this.players.forEach((p, i) => {
        if (!pads[i]) return;
        p.joined = !p.joined;
        p.flash = 1;
        sfx.play(p.joined ? 'pop' : 'click', { x: p.x / W, pitch: p.joined ? 1.2 : 0.8 });
        if (p.joined) this.fx.ring(p.x, p.y, { color: p.rgb, radius: 160, life: 0.6, width: 8 });
      });
      this.startBtn.enabled = this.active.length >= 2;
      if (this.startBtn.update(dt, field, W, H)) this.startGame();
    } else if (this.state === 'intro') {
      if (this.stateT >= INTRO) this.beginCount();
    } else if (this.state === 'count') {
      const now = this.countT;
      const left = COUNT_FROM - now;
      // audible ticks only while the clock is visible (the silence is part of the game)
      const sec = Math.ceil(left);
      if (sec < this.lastTick && left > this.hideAt && sec >= 1) sfx.play('tick', { vol: 0.8, pitch: sec <= 5 ? 1.25 : 1 });
      this.lastTick = sec;
      if (!this.glitched && left <= this.hideAt) { this.glitched = true; sfx.play('whoosh', { vol: 0.5, pitch: 0.6 }); sfx.play('buzz', { vol: 0.25 }); }
      if (left > this.hideAt) this.glitched = false;
      this.players.forEach((p, i) => {
        if (!p.joined || !pads[i] || p.tap != null) return;
        p.tap = now;
        p.flash = 1;
      });
      const ps = this.active;
      // the round ends at midnight once everyone has tapped (keeps the suspense), or LATE_LIMIT after it
      if ((now >= COUNT_FROM && ps.every((p) => p.tap != null)) || now >= COUNT_FROM + LATE_LIMIT) this.endRound();
    } else if (this.state === 'reveal') {
      this.nextBtn.enabled = this.stateT > 2.5;
      if (this.nextBtn.update(dt, field, W, H)) {
        sfx.play('click');
        if (this.winner) this.finishGame();
        else { this.round++; this.startRound(); }
      }
    } else if (this.state === 'over') {
      this.nextBtn.enabled = this.stateT > 3;
      if (this.nextBtn.update(dt, field, W, H)) { sfx.play('click'); this.reset(); }
      if (this.stateT < 6 && Math.random() < dt * 2) this.rockets.push({ t: 0, x: rand(0.15, 0.85) * W, y: rand(0.2, 0.8) * H, rgb: Math.random() < 0.5 ? GOLD : '255,240,200', big: false });
    }
  }

  // ------------------------------------------------------------------------------ render
  render(ctx) {
    const { W, H } = this;
    // dark halos behind the clock and the pads so they read on the city photo
    shade(ctx, W / 2, H / 2, 760, 700, 0.75);
    for (const p of this.players) if (p.joined || this.state === 'setup') shade(ctx, p.x, p.side === 0 ? p.y - 90 : p.y + 90, 360, 420, 0.6);

    if (this.state === 'setup') this.drawSetup(ctx);
    else if (this.state === 'over') this.drawOver(ctx);
    else this.drawClock(ctx);

    for (const p of this.players) this.drawPad(ctx, p);
    this.confetti.render(ctx);
    this.fx.render(ctx);
  }

  // A pad and its owner's label, drawn in the owner's frame (pad at 0,0, the table centre is "up").
  drawPad(ctx, p) {
    const t = this.time, st = this.state;
    if (!p.joined && st !== 'setup') return;
    const tapped = p.tap != null && st === 'count';
    const alpha = p.joined ? 1 : 0.45 + 0.15 * Math.sin(t * 2 + p.i);
    let label = p.joined ? 'TAP' : 'JOIN';
    if (st === 'setup' && p.joined) label = '✓';
    if (st === 'intro') label = 'WAIT';
    if (tapped) label = '✓';
    if (st === 'reveal' || st === 'over') label = String(p.score);
    drawButton(ctx, p.btn, '', { rgb: p.rgb, t, alpha: tapped ? 0.6 : alpha });
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    // pad face
    txt(ctx, label, 0, 4, label.length > 2 ? 34 : 54, '#fff', p.hex);
    if (p.flash > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = p.flash;
      const g = PAD_R * 4 * (1.4 - p.flash * 0.4);
      ctx.drawImage(glowSprite(p.rgb, 128), -g / 2, -g / 2, g, g);
      ctx.restore();
    }
    // score pips
    if (p.joined && st !== 'setup') {
      for (let k = 0; k < WIN; k++) {
        const x = (k - (WIN - 1) / 2) * 26;
        ctx.beginPath();
        ctx.arc(x, -PAD_R - 30, 9, 0, 6.283);
        ctx.fillStyle = k < p.score ? `rgb(${GOLD})` : 'rgba(255,255,255,0.18)';
        if (k < p.score) { ctx.shadowColor = `rgb(${GOLD})`; ctx.shadowBlur = 12; }
        ctx.fill();
        ctx.shadowBlur = 0;
      }
    }
    txt(ctx, p.name, 0, -PAD_R - 70, 30, p.joined ? '#fff' : 'rgba(255,255,255,0.6)', p.joined ? p.hex : null);
    // round result
    if (st === 'reveal' && p.result) {
      const k = clamp(this.stateT / 0.4, 0, 1);
      ctx.globalAlpha = k;
      const col = p.result === 'win' ? '#ffe28a' : p.result === 'drink' ? '#ff9a7a' : '#ffffff';
      txt(ctx, fmtErr(p.err), 0, -PAD_R - 122, 48, col, p.result === 'win' ? '#ffb300' : p.hex);
      const tag = p.result === 'win' ? 'MIDNIGHT!' : p.result === 'drink' ? 'DRINK!' : '';
      if (tag) {
        const pulse = 1 + 0.06 * Math.sin(t * 8);
        ctx.save();
        ctx.translate(0, -PAD_R - 180);
        ctx.scale(pulse, pulse);
        txt(ctx, tag, 0, 0, p.result === 'win' ? 46 : 40, p.result === 'win' ? '#fff3c4' : '#ffd0c0', p.result === 'win' ? '#ffb300' : '#ff4a2a');
        ctx.restore();
      }
    }
    ctx.restore();
  }

  drawSetup(ctx) {
    const { W, H } = this, t = this.time, n = this.active.length;
    textBothSides(ctx, 'HIT MIDNIGHT', W / 2, H / 2, 215, { font: font(64), color: '#fff3c4', glow: '#ffb300' });
    textBothSides(ctx, n >= 2 ? `${n} players · first to ${WIN}` : 'Tap a pad at the edge to join', W / 2, H / 2, 150, { font: font(32, 800), color: '#ffe7a3' });
    drawButton(ctx, this.startBtn, 'START', { rgb: GOLD, t, size: 0.32, alpha: n >= 2 ? 1 : 0.3 });
  }

  // The big countdown clock in the middle: digits fade and glitch away at hideAt seconds to go.
  drawClock(ctx) {
    const { W, H } = this, t = this.time, st = this.state, cx = W / 2, cy = H / 2;
    const left = st === 'count' ? COUNT_FROM - this.countT : st === 'intro' ? COUNT_FROM : 0;
    const hideK = st === 'count' ? clamp((this.hideAt - left) / 0.7, 0, 1) : st === 'intro' ? 0 : 0; // 0 visible .. 1 gone
    const revealed = st === 'reveal';
    // clock face
    ctx.save();
    const face = ctx.createRadialGradient(cx, cy - 40, 20, cx, cy, CLOCK_R);
    face.addColorStop(0, revealed ? '#3a2a08' : '#1a2448');
    face.addColorStop(1, revealed ? '#120c02' : '#050915');
    ctx.fillStyle = face;
    ctx.beginPath(); ctx.arc(cx, cy, CLOCK_R, 0, 6.283); ctx.fill();
    ctx.lineWidth = 10;
    ctx.strokeStyle = `rgb(${GOLD})`;
    ctx.shadowColor = `rgb(${GOLD})`;
    ctx.shadowBlur = 26;
    ctx.stroke();
    ctx.shadowBlur = 0;
    // hour ticks
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * 6.283;
      ctx.strokeStyle = k % 3 === 0 ? 'rgba(255,225,150,0.9)' : 'rgba(255,225,150,0.4)';
      ctx.lineWidth = k % 3 === 0 ? 6 : 3;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (CLOCK_R - 14), cy + Math.sin(a) * (CLOCK_R - 14));
      ctx.lineTo(cx + Math.cos(a) * (CLOCK_R - (k % 3 === 0 ? 38 : 28)), cy + Math.sin(a) * (CLOCK_R - (k % 3 === 0 ? 38 : 28)));
      ctx.stroke();
    }
    // progress ring of the seconds left (hides with the digits)
    if (st !== 'reveal') {
      ctx.globalAlpha = 1 - hideK;
      ctx.strokeStyle = 'rgba(255,240,200,0.85)';
      ctx.lineWidth = 8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(cx, cy, CLOCK_R + 24, -Math.PI / 2, -Math.PI / 2 + 6.283 * clamp(left / COUNT_FROM, 0, 1));
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.restore();

    if (revealed) {
      const k = clamp(this.stateT / 0.35, 0, 1), s = 0.6 + 0.4 * k;
      ctx.save();
      ctx.globalAlpha = 1 - clamp((this.stateT - 2.3) * 2.5, 0, 1); // makes way for the NEXT button
      ctx.translate(cx, cy);
      ctx.scale(s, s);
      textBothSides(ctx, '0:00', 0, 0, 62, { font: font(104), color: '#fff3c4', glow: '#ffb300' });
      ctx.restore();
      textBothSides(ctx, this.nye ? `HAPPY ${this.year}!` : 'MIDNIGHT!', cx, cy, CLOCK_R + 70, { font: font(54), color: '#fff3c4', glow: '#ffb300' });
      const w = this.active.filter((p) => p.result === 'win');
      const line = w.length ? `Closest: ${w.map((p) => `${p.name} ${fmtErr(p.err)}`).join(' · ')}` : 'Nobody tapped! Everyone drinks';
      textBothSides(ctx, line, cx, cy, CLOCK_R + 128, { font: font(30, 800), color: '#ffe7a3' });
      if (this.stateT > 2.5) {
        drawButton(ctx, this.nextBtn, this.winner ? 'FINISH' : 'NEXT', { rgb: GOLD, t, size: 0.3, alpha: clamp((this.stateT - 2.5) * 2, 0, 1) });
      }
      return;
    }

    // digits (both sides)
    const shown = Math.max(0, Math.ceil(left));
    const digits = `0:${String(shown).padStart(2, '0')}`;
    if (hideK < 1) {
      ctx.save();
      ctx.globalAlpha = 1 - hideK;
      if (hideK > 0) {
        // glitch: jitter, colour split and junk characters while it fades out
        for (const [dx, col] of [[-8, 'rgba(255,60,120,0.8)'], [8, 'rgba(60,200,255,0.8)']]) {
          ctx.save();
          ctx.translate(dx * (1 + hideK * 3) + rand(-6, 6) * hideK * 4, rand(-4, 4) * hideK * 4);
          textBothSides(ctx, Math.random() < hideK ? junk() : digits, cx, cy, 62, { font: font(104), color: col });
          ctx.restore();
        }
      }
      textBothSides(ctx, digits, cx + (hideK ? rand(-10, 10) * hideK : 0), cy, 62, { font: font(104), color: '#ffffff', glow: '#ffcf5a' });
      ctx.restore();
    }
    if (hideK > 0) {
      ctx.save();
      ctx.globalAlpha = hideK * (0.55 + 0.2 * Math.sin(t * 3));
      textBothSides(ctx, '?:??', cx, cy, 62, { font: font(104), color: 'rgba(255,225,150,0.45)' });
      ctx.restore();
    }

    // instructions
    if (st === 'intro') {
      textBothSides(ctx, `ROUND ${this.round + 1}`, cx, cy, CLOCK_R + 70, { font: font(54), color: '#fff3c4', glow: '#ffb300' });
      textBothSides(ctx, 'Hands off the pads!', cx, cy, CLOCK_R + 128, { font: font(30, 800), color: '#ffe7a3' });
    } else {
      const msg = hideK > 0 ? 'TAP AT MIDNIGHT!' : 'Count along…';
      textBothSides(ctx, msg, cx, cy, CLOCK_R + 70, { font: font(46), color: '#fff', glow: hideK > 0 ? '#ff78af' : '#ffcf5a' });
      const waiting = this.active.filter((p) => p.tap == null).length;
      const sub = hideK > 0 ? (waiting ? `keep counting · ${waiting} still to tap` : 'everyone has tapped…') : 'the clock will vanish!';
      textBothSides(ctx, sub, cx, cy, CLOCK_R + 125, { font: font(28, 800), color: '#ffe7a3' });
    }
  }

  drawOver(ctx) {
    const { W, H } = this, t = this.time, cx = W / 2, cy = H / 2;
    dim(ctx, W, H, Math.min(0.35, this.stateT * 0.3));
    const w = this.winner || [];
    const head = w.length > 1 ? `${w.map((p) => p.name).join(' & ')} WIN!` : w.length ? `${w[0].name} WINS!` : 'GAME OVER';
    textBothSides(ctx, head, cx, cy, 225, { font: font(w.length > 1 ? 54 : 72), color: '#fff3c4', glow: '#ffb300' });
    textBothSides(ctx, 'Everyone else drinks!', cx, cy, 160, { font: font(32, 800), color: '#ffe7a3' });
    if (this.stateT > 3) drawButton(ctx, this.nextBtn, 'AGAIN', { rgb: GOLD, t, size: 0.32 });
    else textBothSides(ctx, this.nye ? String(this.year) : '★', cx, cy, 0, { font: font(90), color: '#fff3c4', glow: '#ffb300' });
  }
}

// ---------------------------------------------------------------------------------- helpers
function txt(ctx, s, x, y, px, color, glow = null) {
  ctx.save();
  ctx.font = font(px);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (glow) { ctx.shadowColor = glow; ctx.shadowBlur = 18; }
  ctx.fillStyle = color;
  ctx.fillText(s, x, y);
  ctx.restore();
}

function junk() {
  const c = '0123456789#%&?!';
  let s = '';
  for (let k = 0; k < 4; k++) s += k === 1 ? ':' : c[(Math.random() * c.length) | 0];
  return s;
}
