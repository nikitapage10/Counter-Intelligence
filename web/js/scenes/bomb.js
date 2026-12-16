// BOMB DEFUSAL
// Co-op talk-it-through game. A festive "cracker bomb" lies across the island facing the
// DEFUSERS' long side. Only the defusers see it up close; the EXPERTS (the other side, or anyone)
// read the manual at http://<laptop>:8080/manual.html on their phones and talk them through it.
// Modules: Tinsel Wires, Ornament Keypad, Fairy Lights, Frosted Dial (Easy: 3 of them, 5 min;
// Normal: all 4, 4 min). Every answer depends on rules only in the manual plus things visible on
// the bomb: the serial number, the golden bells and the ribbon colour. 3 strikes = BOOM.
// Each bomb comes from its serial (rules in bomb-rules.js; tools/test-bomb.js solves bombs from
// the manual and checks the table accepts the answers).

import { Sparkles, glowSprite, clamp, rand } from '../fx.js';
import { sfx } from '../sfx.js';
import { Confetti, TouchButton, drawButton, shade, roundRect } from './games-common.js';
import { face, label, panel, Btn, drawBtn, Shake, hoverHalo } from './arcade-common.js';
import {
  generate, randomSerial, RIBBONS, WIRE_COLORS, symbolById, LIGHT_COLORS, LIGHT_STAGES, MODULE_NAMES,
  wireToCut, keypadOrder, lightAnswer, dialTarget,
} from './bomb-rules.js';

const PANEL_Y0 = 285, PANEL_Y1 = 775;
const BODY = { x0: 185, x1: 1735, y0: 150, y1: 805 };
const TIME = { easy: 300, normal: 240 };
const HOLD = { wire: 0.35, key: 0.22, light: 0.22, arrow: 0.22, set: 0.6 };
const symPaths = new Map();
const symPath = (s) => { if (!symPaths.has(s.id)) symPaths.set(s.id, new Path2D(s.fill || s.stroke)); return symPaths.get(s.id); };

function drawSymbol(ctx, id, x, y, size, color = '#f6efe0') {
  const s = symbolById(id);
  ctx.save();
  ctx.translate(x - size / 2, y - size / 2);
  ctx.scale(size / 100, size / 100);
  if (s.stroke) {
    ctx.strokeStyle = color; ctx.lineWidth = s.id === 'CANDY CANE' ? 13 : 7; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.stroke(symPath(s));
  } else { ctx.fillStyle = color; ctx.fill(symPath(s)); }
  ctx.restore();
}

function fitLabel(ctx, text, x, y, maxW, size, opts) {
  ctx.save();
  ctx.font = `900 ${size}px system-ui, "Segoe UI", Arial, sans-serif`;
  const w = ctx.measureText(text).width;
  ctx.restore();
  label(ctx, text, x, y, { ...opts, size: w > maxW ? (size * maxW) / w : size });
}

function fmt(s) {
  s = Math.max(0, Math.ceil(s));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export default class BombScene {
  static id = 'bomb';
  static touchFx = false; // touch FX layer (touchfx.js) off: precise UI / own touch feedback
  static title = 'Bomb Defusal';
  static kind = 'game';
  static ownSounds = true;
  static backdrop = { image: 'bg-bomb.jpg', fx: 'lantern', night: 0.2, dim: 0.8, snow: 0.04, veil: 0.2, atmos: [0.12, 0.07, 0.03], vignette: 0.5, glow: [1, 0.75, 0.45] };
  static rules = {
    goal: 'Defuse the cracker bomb together before the timer runs out.',
    lines: [
      'Defusers stand on the side the bomb faces; only they touch it',
      'Experts open the manual (scan the code, or manual.html on the laptop) and talk them through',
      'Rules depend on the serial number, the golden bells and the ribbon colour',
      'Hold a wire to cut it; hold buttons to press them. Each mistake is a strike',
      '3 strikes or time up = BOOM, everyone drinks. Solve every module to win',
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
    this.smoke = [];
    this.time = 0;
    this.difficulty = 'normal';
    this.diffChips = [new TouchButton(W / 2 - 520, H / 2, 70, { cooldown: 0.4 }), new TouchButton(W / 2 + 520, H / 2, 70, { cooldown: 0.4 })];
    this.sideBtns = [new Btn(W / 2 + 640, H - 165, 88, { cooldown: 1 }), new Btn(W / 2 - 640, 165, 88, { cooldown: 1 })];
    this.againBtn = new TouchButton(W / 2, H / 2, 100, { cooldown: 1 });
    this.side = 0;
    this.reset();
  }

  reset() {
    this.state = 'setup'; // setup | arm | live | boom | defused
    this.stateT = 0;
    this.bomb = null;
    this.flash = 0;
    this.redFlash = 0;
    this.smoke = [];
  }

  go(s) { this.state = s; this.stateT = 0; }

  manualUrl() {
    const n = this.app.net;
    return n && n.lanUrl ? n.lanUrl + 'manual.html' : null;
  }

  // ------------------------------------------------------------------ set up a bomb
  newBomb(serial) {
    const b = generate(serial || randomSerial(), this.difficulty);
    this.bomb = b;
    this.strikes = 0;
    this.left = TIME[this.difficulty];
    this.solved = {};
    this.cut = b.wires.map(() => false);
    this.keysDone = [];
    this.light = { stage: 0, input: [], cycleT: 0, pause: 0, lit: null, litT: 0 };
    this.dialPos = b.dial.start;
    this.lastSec = Math.ceil(this.left);
    this.layout();
    return b;
  }

  // Panels side by side on the cracker body; all coordinates in the bomb's LOCAL frame
  // (defusers' side at the bottom). toCanvas() turns them around when the defusers are on top.
  layout() {
    const b = this.bomb, gap = 28;
    const widths = b.modules.map((m) => (m === 'wires' ? 520 : 300));
    const total = widths.reduce((s, w) => s + w, 0) + gap * (widths.length - 1);
    let x = this.W / 2 - total / 2;
    this.panels = {};
    this.controls = [];
    b.modules.forEach((m, i) => {
      const w = widths[i], cx = x + w / 2;
      this.panels[m] = { x, w, cx };
      x += w + gap;
      if (m === 'wires') {
        const n = b.wires.length, sp = Math.min(100, (w - 100) / (n - 1));
        b.wires.forEach((c, k) => this.controls.push({ id: `wire:${k}`, kind: 'wire', mod: m, k, x: cx + (k - (n - 1) / 2) * sp, y: (PANEL_Y0 + PANEL_Y1) / 2, y0: PANEL_Y0 + 80, y1: PANEL_Y1 - 85, r: Math.min(40, sp * 0.48) }));
      } else if (m === 'keypad') {
        b.keypad.forEach((s, k) => this.controls.push({ id: `key:${s}`, kind: 'key', mod: m, sym: s, x: cx + (k % 2 ? 72 : -72), y: k < 2 ? 455 : 625, r: 64 }));
      } else if (m === 'lights') {
        b.lights.order.forEach((c, k) => this.controls.push({ id: `light:${c}`, kind: 'light', mod: m, color: c, x: cx + (k % 2 ? 75 : -75), y: k < 2 ? 445 : 610, r: 58 }));
      } else if (m === 'dial') {
        this.controls.push({ id: 'dial:left', kind: 'arrow', mod: m, d: -1, x: cx - 80, y: 705, r: 55 });
        this.controls.push({ id: 'dial:right', kind: 'arrow', mod: m, d: 1, x: cx + 80, y: 705, r: 55 });
        this.controls.push({ id: 'dial:set', kind: 'set', mod: m, x: cx, y: 525, r: 50 });
      }
    });
    for (const c of this.controls) Object.assign(c, { hold: 0, free: 1, flash: 0, hot: 0 });
  }

  toCanvas(x, y) { return this.side === 0 ? [x, y] : [this.W - x, this.H - y]; }
  toLocal(x, y) { return this.toCanvas(x, y); } // a half-turn is its own inverse

  // Canvas position of a control, for tests: id like 'wire:2', 'key:STAR', 'light:RED', 'dial:set'.
  controlPos(id) { const c = this.controls.find((q) => q.id === id); return c && this.toCanvas(c.x, c.y); }

  start(side) {
    this.side = side;
    this.newBomb();
    this.app.stats && this.app.stats.event('game-start', { game: 'bomb' });
    sfx.play('fire', { vol: 0.6 });
    sfx.play('horn', { vol: 0.5, pitch: 0.7 });
    this.go('arm');
  }

  // ------------------------------------------------------------------ actions
  strike(c) {
    this.strikes++;
    this.redFlash = 1;
    this.shake.kick(16);
    sfx.play('buzz', { vol: 1 });
    if (c) { const [x, y] = this.toCanvas(c.x, c.y); this.fx.burst(x, y, { count: 40, color: '255,60,40', speed: 500, life: 0.6, size: 20 }); }
    if (this.strikes >= 3) this.explode('3 STRIKES');
  }

  solve(m) {
    if (this.solved[m]) return;
    this.solved[m] = true;
    const p = this.panels[m];
    const [x, y] = this.toCanvas(p.cx, (PANEL_Y0 + PANEL_Y1) / 2);
    sfx.play('chime', { pitch: 1.2 });
    sfx.play('sparkle');
    this.fx.burst(x, y, { count: 70, color: '120,255,160', speed: 600, life: 0.9, size: 22 });
    this.fx.ring(x, y, { color: '120,255,160', radius: 380, life: 0.7, width: 14 });
    this.app.backdrop.splash(x / this.W, y / this.H, 1, 1.5);
    if (this.bomb.modules.every((q) => this.solved[q])) this.defuse();
  }

  // Apply a press of control `id` (touch handling calls this; tests may too).
  press(id) {
    if (this.state !== 'live') return;
    const c = this.controls.find((q) => q.id === id);
    if (!c || this.solved[c.mod]) return;
    const b = this.bomb;
    this.presses = (this.presses || 0) + 1;
    c.flash = 1;
    const [px, py] = this.toCanvas(c.x, c.y);
    if (c.kind === 'wire') {
      if (this.cut[c.k]) return;
      this.cut[c.k] = true;
      sfx.play('clink', { x: px / this.W, pitch: 1.5 });
      this.fx.burst(px, py, { count: 30, color: '255,230,140', speed: 380, life: 0.5, size: 14 });
      if (c.k === wireToCut(b)) this.solve('wires'); else this.strike(c);
    } else if (c.kind === 'key') {
      if (this.keysDone.includes(c.sym)) return;
      const want = keypadOrder(b)[this.keysDone.length];
      sfx.play('click', { x: px / this.W });
      if (c.sym === want) {
        this.keysDone.push(c.sym);
        sfx.play('pop', { x: px / this.W, pitch: 1 + this.keysDone.length * 0.12 });
        if (this.keysDone.length === 4) this.solve('keypad');
      } else this.strike(c);
    } else if (c.kind === 'light') {
      const L = this.light, want = lightAnswer(b, L.stage);
      L.lit = c.color; L.litT = 0.35; L.pause = 3.5;
      sfx.play('pop', { x: px / this.W, pitch: { RED: 0.8, GREEN: 1, BLUE: 1.2, GOLD: 1.4 }[c.color] });
      if (c.color === want[L.input.length]) {
        L.input.push(c.color);
        if (L.input.length === want.length) {
          L.input = [];
          L.stage++;
          L.pause = 1.5;
          L.cycleT = 0;
          if (L.stage >= LIGHT_STAGES.length) this.solve('lights');
          else sfx.play('chime', { pitch: 0.9 + L.stage * 0.15, vol: 0.6 });
        }
      } else { L.input = []; L.pause = 1.2; L.cycleT = 0; this.strike(c); }
    } else if (c.kind === 'arrow') {
      this.dialPos = ((this.dialPos - 1 + c.d + 8) % 8) + 1;
      sfx.play('tick', { x: px / this.W, pitch: 1.4 });
    } else if (c.kind === 'set') {
      if (this.dialPos === dialTarget(b)) this.solve('dial'); else this.strike(c);
    }
  }

  explode(why) {
    if (this.state !== 'live') return;
    this.why = why;
    this.go('boom');
    const { W, H } = this;
    sfx.play('boom', { vol: 1 });
    setTimeout(() => sfx.play('boom', { vol: 0.8, pitch: 0.6 }), 180);
    sfx.play('fire');
    this.shake.kick(46);
    this.flash = 1;
    for (const [col, n, sp, sz] of [['255,170,60', 220, 1500, 44], ['255,240,190', 120, 1000, 36], ['255,70,40', 80, 800, 30]]) {
      this.fx.burst(W / 2, H / 2, { count: n, color: col, speed: sp, life: 1.6, size: sz });
    }
    for (const r of [1100, 700, 400]) this.fx.ring(W / 2, H / 2, { color: '255,190,110', radius: r, life: 1.2, width: 30 });
    this.confetti.burst(W / 2, H / 2, 260, 1800, ['255,60,70', '40,200,90', '255,210,80', '255,255,255', '60,40,30']);
    for (let i = 0; i < 40; i++) this.smoke.push({ x: W / 2 + rand(-300, 300), y: H / 2 + rand(-160, 160), vx: rand(-140, 140), vy: rand(-90, 90), r: rand(50, 110), life: rand(2, 3.5), max: 3.5 });
    for (let k = 0; k < 8; k++) this.app.backdrop.splash(rand(0.2, 0.8), rand(0.25, 0.75), 3, 4);
    this.app.backdrop.tweak({ tint: [1.6, 1.0, 0.7] });
    this.tintBack = this.time + 0.9;
    const st = this.app.stats;
    if (st) {
      st.event('game-end', { game: 'bomb', winner: 'The bomb', detail: `${this.bomb.serial} ${why.toLowerCase()}` });
      st.event('highlight', { game: 'bomb', text: `Bomb ${this.bomb.serial} went BOOM (${why.toLowerCase()}). Everyone drank.` });
    }
  }

  defuse() {
    this.go('defused');
    const { W, H } = this;
    sfx.play('cheer');
    sfx.play('win');
    this.confetti.burst(W / 2, H / 2, 320, 1500);
    this.confetti.burst(W * 0.25, H / 2, 120, 900);
    this.confetti.burst(W * 0.75, H / 2, 120, 900);
    for (let k = 0; k < 6; k++) this.app.backdrop.splash(rand(0.1, 0.9), rand(0.2, 0.8), 1.5, 2.5);
    const st = this.app.stats;
    if (st) {
      st.event('game-end', { game: 'bomb', winner: 'Defusers', detail: `${this.bomb.serial} with ${fmt(this.left)} left, ${this.strikes} strike${this.strikes === 1 ? '' : 's'}` });
      st.event('score', { game: 'bomb', who: 'Defusers', n: 1 });
      if (this.left < 30 || this.strikes === 2) st.event('highlight', { game: 'bomb', text: `Defused ${this.bomb.serial} with ${fmt(this.left)} on the clock and ${this.strikes} strikes!` });
    }
  }

  // ------------------------------------------------------------------ update
  update(dt, field) {
    const { W, H } = this;
    this.time += dt;
    this.stateT += dt;
    this.fx.update(dt);
    this.confetti.update(dt);
    this.shake.update(dt);
    this.flash = Math.max(0, this.flash - dt * 1.8);
    this.redFlash = Math.max(0, this.redFlash - dt * 2.5);
    if (this.tintBack && this.time > this.tintBack) { this.tintBack = 0; this.app.backdrop.tweak({ tint: [1, 1, 1] }); }
    for (let i = this.smoke.length - 1; i >= 0; i--) {
      const s = this.smoke[i];
      s.life -= dt; s.x += s.vx * dt; s.y += s.vy * dt; s.r += dt * 35;
      if (s.life <= 0) this.smoke.splice(i, 1);
    }
    const again = this.againBtn.update(dt, field, W, H);

    if (this.state === 'setup') {
      this.diffChips.forEach((c, i) => { if (c.update(dt, field, W, H)) { this.difficulty = i ? 'normal' : 'easy'; sfx.play('click'); } });
      for (let s = 0; s < 2; s++) if (this.sideBtns[s].update(dt, field, W, H)) { sfx.play('click'); this.start(s); break; }
      return;
    }
    if (this.state === 'boom' || this.state === 'defused') {
      if (this.stateT > 3 && again) { sfx.play('click'); this.reset(); }
      return;
    }
    if (this.state === 'arm') {
      const k = Math.floor(this.stateT);
      if (k !== this._armK) { this._armK = k; sfx.play(k < 3 ? 'tick' : 'horn', { pitch: 0.8 + k * 0.1 }); }
      if (this.stateT >= 3) this.go('live');
      return;
    }

    // live: the clock
    this.left -= dt;
    const sec = Math.ceil(this.left);
    if (sec !== this.lastSec) {
      this.lastSec = sec;
      sfx.play('tick', { pitch: sec <= 30 ? 1.5 : 1, vol: sec <= 30 ? 0.9 : 0.5 });
      if (sec <= 10) setTimeout(() => sfx.play('tick', { pitch: 1.8, vol: 0.7 }), 250);
    }
    if (this.left <= 0) { this.left = 0; this.explode('TIME UP'); return; }

    // touches -> nearest control (local frame); hold to press; must be released before the next press
    const pts = field.touches.map((t) => { const [x, y] = this.toLocal(t.x * W, t.y * H); return { x, y }; });
    const hovPts = field.hovers.map((t) => { const [x, y] = this.toLocal(t.x * W, t.y * H); return { x, y }; });
    const hovOn = new Set();
    for (const p of hovPts) { const c = this.nearestControl(p); if (c) hovOn.add(c); }
    const on = new Set();
    for (const p of pts) {
      let best = null, bd = 1e9;
      for (const c of this.controls) {
        if (this.solved[c.mod]) continue;
        let d;
        if (c.kind === 'wire') d = p.y >= c.y0 - 20 && p.y <= c.y1 + 20 ? Math.abs(p.x - c.x) : 1e9;
        else d = Math.hypot(p.x - c.x, p.y - c.y);
        const reach = c.kind === 'wire' ? c.r : c.r + 18;
        if (d < reach && d < bd) { bd = d; best = c; }
      }
      if (best) on.add(best);
    }
    for (const c of this.controls) {
      c.flash = Math.max(0, c.flash - dt * 3);
      c.hot += ((on.has(c) ? 1 : 0) - c.hot) * Math.min(1, dt * 12);
      c.hov = (c.hov || 0) + ((hovOn.has(c) && !on.has(c) ? 1 : 0) - (c.hov || 0)) * Math.min(1, dt * 9);
      if (on.has(c)) {
        if (c.free >= 0.15) {
          c.hold += dt;
          if (c.hold >= HOLD[c.kind]) { c.hold = 0; c.free = 0; this.press(c.id); }
        }
      } else { c.free += dt; c.hold = 0; }
      if (this.state !== 'live') return;
    }

    // fairy lights: play the flashing sequence for the current stage
    const L = this.light;
    L.litT -= dt;
    if (L.litT <= 0) L.lit = null;
    if (this.bomb.modules.includes('lights') && !this.solved.lights) {
      if (L.pause > 0) L.pause -= dt;
      else {
        const n = LIGHT_STAGES[L.stage], period = n * 0.8 + 2.2;
        const prev = L.cycleT;
        L.cycleT = (L.cycleT + dt) % period;
        for (let i = 0; i < n; i++) {
          const t0 = 0.4 + i * 0.8;
          if (prev < t0 && L.cycleT >= t0) {
            L.lit = this.bomb.lights.seq[i]; L.litT = 0.5;
            const c = this.controls.find((q) => q.id === `light:${L.lit}`);
            sfx.play('sparkle', { x: c ? this.toCanvas(c.x, c.y)[0] / W : 0.5, vol: 0.35, pitch: { RED: 0.8, GREEN: 1, BLUE: 1.2, GOLD: 1.4 }[L.lit] });
          }
        }
      }
    }
  }

  onEvent() {}

  // ------------------------------------------------------------------ drawing
  // Nearest unsolved control within reach of a local-frame point (same rule as touches use).
  nearestControl(p) {
    let best = null, bd = 1e9;
    for (const c of this.controls) {
      if (this.solved[c.mod]) continue;
      const d = c.kind === 'wire' ? (p.y >= c.y0 - 20 && p.y <= c.y1 + 20 ? Math.abs(p.x - c.x) : 1e9) : Math.hypot(p.x - c.x, p.y - c.y);
      const reach = c.kind === 'wire' ? c.r : c.r + 18;
      if (d < reach && d < bd) { bd = d; best = c; }
    }
    return best;
  }

  // Hover over a control (local frame): a wire shows a dashed "cut here" mark, the rest pre-glow.
  drawHoverControls(ctx) {
    const t = this.time;
    for (const c of this.controls) {
      const k = c.hov || 0;
      if (k < 0.02 || this.solved[c.mod]) continue;
      if (c.kind === 'wire') {
        if (this.cut[c.k]) continue;
        const mid = (c.y0 + c.y1) / 2;
        ctx.save();
        ctx.globalAlpha = k;
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 4;
        ctx.setLineDash([10, 8]);
        ctx.lineDashOffset = -t * 40;
        ctx.beginPath(); ctx.moveTo(c.x - 46, mid); ctx.lineTo(c.x + 46, mid); ctx.stroke();
        ctx.setLineDash([]);
        // scissor blades closing on the wire
        const o = 10 + 8 * Math.abs(Math.sin(t * 6));
        ctx.lineWidth = 6;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(c.x - 64, mid - o); ctx.lineTo(c.x - 30, mid);
        ctx.moveTo(c.x - 64, mid + o); ctx.lineTo(c.x - 30, mid);
        ctx.stroke();
        ctx.restore();
      } else hoverHalo(ctx, c.x, c.y, c.r, k, { rgb: '255,200,90', t });
    }
  }

  render(ctx) {
    const { W, H } = this;
    ctx.save();
    this.shake.apply(ctx);
    if (this.state === 'setup') this.drawSetup(ctx);
    else {
      if (this.state !== 'boom') {
        ctx.save();
        if (this.side === 1) { ctx.translate(W, H); ctx.rotate(Math.PI); }
        this.drawBomb(ctx);
        if (this.state === 'live') this.drawHoverControls(ctx);
        ctx.restore();
      } else this.drawScorch(ctx);
      this.drawSmoke(ctx);
      if (this.state === 'arm') this.drawArm(ctx);
    }
    this.fx.render(ctx);
    this.confetti.render(ctx);
    if (this.state === 'boom') this.drawBoom(ctx);
    if (this.state === 'defused') this.drawDefused(ctx);
    ctx.restore();
    if (this.redFlash > 0) { ctx.fillStyle = `rgba(255,30,20,${this.redFlash * 0.35})`; ctx.fillRect(0, 0, W, H); }
    if (this.flash > 0) { ctx.fillStyle = `rgba(255,235,200,${this.flash * 0.85})`; ctx.fillRect(0, 0, W, H); }
  }

  // --- setup
  drawSetup(ctx) {
    const { W, H } = this, t = this.time;
    shade(ctx, W / 2, H / 2, 1600, 700, 0.7);
    for (const rot of [0, Math.PI]) {
      face(ctx, W / 2, H / 2, rot, (g) => {
        label(g, 'BOMB DEFUSAL', 0, 322, { size: 74, color: '#fff', glow: '#ff5a3a' });
        label(g, 'Defusers touch DEFUSE FROM HERE on their side. Experts read the manual.', 0, 252, { size: 28, weight: 700, color: '#ffe3c8' });
      });
    }
    this.drawManualCode(ctx, W / 2, H / 2, 230, [0, Math.PI]);
    const diffs = [['EASY', '3 modules · 5 min'], ['NORMAL', '4 modules · 4 min']];
    this.diffChips.forEach((c, i) => {
      const on = (i ? 'normal' : 'easy') === this.difficulty;
      drawButton(ctx, c, diffs[i][0], { rgb: on ? '255,200,80' : '150,150,170', t, size: 0.3, alpha: on ? 1 : 0.6 });
      for (const rot of [0, Math.PI]) face(ctx, c.x, c.y, rot, (g) => label(g, diffs[i][1], 0, 118, { size: 26, weight: 800, color: on ? '#ffe2a0' : '#bbb' }));
    });
    for (let s = 0; s < 2; s++) {
      const b = this.sideBtns[s];
      drawBtn(ctx, b, ['DEFUSE', 'FROM HERE'], { rgb: '255,90,60', rot: s ? Math.PI : 0, t, size: 0.24 });
    }
  }

  // QR code + URL for the manual (or a hint when phones can't connect).
  drawManualCode(ctx, x, y, size, rots) {
    const url = this.manualUrl();
    const qr = url && this.app.net.qr ? this.app.net.qr(url) : null;
    if (qr) {
      ctx.save();
      ctx.fillStyle = '#fff';
      roundRect(ctx, x - size / 2 - 10, y - size / 2 - 10, size + 20, size + 20, 14);
      ctx.fill();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(qr, x - size / 2, y - size / 2, size, size);
      ctx.restore();
    }
    const short = url ? url.replace(/^https?:\/\//, '') : null;
    for (const rot of rots) {
      face(ctx, x, y, rot, (g) => {
        if (qr) {
          label(g, 'MANUAL: scan me', 0, size / 2 + 36, { size: 28, color: '#ffd9a0' });
          label(g, short, 0, size / 2 + 72, { size: 24, weight: 700, color: '#fff' });
        } else {
          panel(g, -330, 40, 660, 110, { rgb: '255,200,120', alpha: 0.8 });
          label(g, 'EXPERTS: open manual.html on the laptop', 0, 76, { size: 28, color: '#ffd9a0' });
          label(g, 'http://localhost:8080/manual.html', 0, 118, { size: 24, weight: 700, color: '#fff' });
        }
      });
    }
  }

  drawArm(ctx) {
    const { W, H } = this, n = 3 - Math.floor(this.stateT);
    for (const rot of [0, Math.PI]) {
      face(ctx, W / 2, H / 2, rot, (g) => {
        shade(g, 0, 380, 900, 140, 0.85);
        label(g, `ARMING... ${n}   Serial ${this.bomb.serial}`, 0, 380, { size: 44, color: '#fff', glow: '#ff5a3a' });
      });
    }
  }

  // --- the bomb (local frame; defusers at the bottom)
  drawBomb(ctx) {
    const b = this.bomb, t = this.time;
    const { x0, x1, y0, y1 } = BODY, cy = (y0 + y1) / 2, rib = RIBBONS[b.ribbon];
    ctx.save();
    // shadow
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    roundRect(ctx, x0 + 18, y0 + 26, x1 - x0, y1 - y0, 90);
    ctx.fill();
    // twisted cracker ends
    for (const dir of [-1, 1]) {
      const nx = dir < 0 ? x0 : x1, ex = nx + dir * 140;
      ctx.beginPath();
      ctx.moveTo(nx, cy - 120);
      ctx.lineTo(nx + dir * 40, cy - 55);
      for (let k = 0; k <= 8; k++) ctx.lineTo(ex + (k % 2 ? -dir * 18 : 0), cy - 210 + k * 52.5);
      ctx.lineTo(nx + dir * 40, cy + 55);
      ctx.lineTo(nx, cy + 120);
      ctx.closePath();
      const g = ctx.createLinearGradient(nx, 0, ex, 0);
      g.addColorStop(0, '#7a0f1c'); g.addColorStop(1, '#c8243a');
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = '#f3c75a'; ctx.lineWidth = 4; ctx.stroke();
    }
    // body
    const g = ctx.createLinearGradient(0, y0, 0, y1);
    g.addColorStop(0, '#5a0a14'); g.addColorStop(0.18, '#b51d33'); g.addColorStop(0.5, '#8e1426'); g.addColorStop(0.85, '#b51d33'); g.addColorStop(1, '#4a0810');
    roundRect(ctx, x0, y0, x1 - x0, y1 - y0, 80);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.globalAlpha = 0.18;
    ctx.strokeStyle = '#ffd27a';
    ctx.lineWidth = 10;
    for (let x = x0 - 600; x < x1; x += 70) { ctx.beginPath(); ctx.moveTo(x, y1); ctx.lineTo(x + 600, y0); ctx.stroke(); }
    ctx.restore();
    ctx.lineWidth = 6; ctx.strokeStyle = '#f3c75a';
    roundRect(ctx, x0, y0, x1 - x0, y1 - y0, 80); ctx.stroke();
    // ribbon bows at both necks
    for (const nx of [x0 + 6, x1 - 6]) this.drawBow(ctx, nx, cy, rib);
    ctx.restore();
    this.drawStrip(ctx);
    for (const m of b.modules) this.drawPanel(ctx, m);
    this.drawManualCorner(ctx);
    void t;
  }

  drawBow(ctx, x, y, col) {
    ctx.save();
    ctx.fillStyle = col;
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.lineWidth = 3;
    ctx.fillRect(x - 16, y - 140, 32, 280);
    ctx.strokeRect(x - 16, y - 140, 32, 280);
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.bezierCurveTo(x + s * 90, y - 120, x + s * 130, y - 30, x, y);
      ctx.fill(); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + s * 55, y + 140); ctx.lineTo(x + s * 28, y + 128); ctx.lineTo(x + s * 10, y + 146);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(x, y, 18, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  drawStrip(ctx) {
    const b = this.bomb, t = this.time, y = 215;
    // serial tag
    ctx.save();
    ctx.fillStyle = '#f7f0dc';
    ctx.beginPath();
    ctx.moveTo(250, y - 42); ctx.lineTo(650, y - 42); ctx.lineTo(650, y + 42); ctx.lineTo(250, y + 42); ctx.lineTo(222, y); ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#5a0a14'; ctx.beginPath(); ctx.arc(244, y, 7, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    label(ctx, 'SERIAL', 312, y, { size: 22, weight: 800, color: '#7a2a2a', outline: 0 });
    fitLabel(ctx, b.serial, 512, y + 1, 270, 44, { color: '#1a1a1a', outline: 0 });
    // timer
    const warn = this.left < 30;
    ctx.save();
    ctx.fillStyle = '#0b0b0d';
    roundRect(ctx, 820, y - 50, 280, 100, 16); ctx.fill();
    ctx.strokeStyle = '#f3c75a'; ctx.lineWidth = 4; ctx.stroke();
    ctx.restore();
    const blink = warn && Math.sin(t * 12) > 0;
    label(ctx, fmt(this.left), 960, y + 2, { size: 72, color: blink ? '#ffb0a0' : '#ff3b2f', glow: '#ff2010', outline: 0, weight: 800 });
    // strikes
    label(ctx, 'STRIKES', 1255, y - 30, { size: 20, weight: 800, color: '#ffd9a0', outline: 0 });
    for (let i = 0; i < 3; i++) {
      const x = 1195 + i * 60, on = i < this.strikes;
      ctx.save();
      if (on) { ctx.globalCompositeOperation = 'lighter'; ctx.drawImage(glowSprite('255,40,30', 64), x - 40, y + 12 - 40, 80, 80); ctx.globalCompositeOperation = 'source-over'; }
      ctx.fillStyle = on ? '#ff3020' : '#2a1012';
      ctx.beginPath(); ctx.arc(x, y + 12, 20, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#f3c75a'; ctx.lineWidth = 3; ctx.stroke();
      ctx.restore();
      if (on) label(ctx, 'X', x, y + 13, { size: 24, color: '#fff', outline: 0 });
    }
    // golden bells (0-3) on a holly sprig
    ctx.save();
    ctx.fillStyle = '#1f7a35';
    for (const [dx, a] of [[-30, -0.5], [30, 0.5]]) { ctx.save(); ctx.translate(1520 + dx, y - 34); ctx.rotate(a); ctx.beginPath(); ctx.ellipse(0, 0, 34, 12, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore(); }
    for (let i = 0; i < b.bells; i++) {
      const x = 1520 + (i - (b.bells - 1) / 2) * 62;
      ctx.save();
      ctx.translate(x, y + 8);
      ctx.rotate(Math.sin(t * 3 + i) * 0.12);
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(glowSprite('255,200,80', 64), -40, -40, 80, 80);
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#ffcc3a';
      ctx.strokeStyle = '#7a5410'; ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, -28); ctx.bezierCurveTo(16, -28, 20, -14, 20, 0); ctx.lineTo(26, 16); ctx.lineTo(-26, 16); ctx.lineTo(-20, 0); ctx.bezierCurveTo(-20, -14, -16, -28, 0, -28);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#7a5410'; ctx.beginPath(); ctx.arc(0, 20, 7, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = '#e0202a';
    ctx.beginPath(); ctx.arc(1520, y - 36, 8, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  drawPanel(ctx, m) {
    const p = this.panels[m], done = this.solved[m], t = this.time;
    ctx.save();
    roundRect(ctx, p.x, PANEL_Y0, p.w, PANEL_Y1 - PANEL_Y0, 24);
    ctx.fillStyle = 'rgba(14,10,14,0.92)';
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = done ? '#5cff98' : '#f3c75a';
    ctx.stroke();
    ctx.restore();
    label(ctx, MODULE_NAMES[m].toUpperCase(), p.cx - 18, PANEL_Y0 + 30, { size: 24, weight: 900, color: '#ffe3a8', outline: 0 });
    // status LED
    const lx = p.x + p.w - 26, ly = PANEL_Y0 + 30;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(glowSprite(done ? '80,255,140' : '255,60,40', 64), lx - 30, ly - 30, 60, 60);
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = done ? '#5cff98' : (Math.sin(t * 4) > 0 ? '#ff4030' : '#6a1810');
    ctx.beginPath(); ctx.arc(lx, ly, 10, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.save();
    if (done) ctx.globalAlpha = 0.45;
    if (m === 'wires') this.drawWires(ctx, p);
    if (m === 'keypad') this.drawKeypad(ctx);
    if (m === 'lights') this.drawLights(ctx, p);
    if (m === 'dial') this.drawDial(ctx, p);
    ctx.restore();
    if (done) label(ctx, 'SAFE', p.cx, (PANEL_Y0 + PANEL_Y1) / 2, { size: 64, color: '#5cff98', glow: '#20ff70' });
  }

  holdRing(ctx, c, x, y, r) {
    if (c.hold <= 0) return;
    ctx.save();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 8; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp(c.hold / HOLD[c.kind], 0, 1)); ctx.stroke();
    ctx.restore();
  }

  drawWires(ctx) {
    const b = this.bomb;
    for (const c of this.controls.filter((q) => q.kind === 'wire')) {
      const col = WIRE_COLORS[b.wires[c.k]], cut = this.cut[c.k];
      // terminals
      ctx.fillStyle = '#8a8f99';
      ctx.fillRect(c.x - 16, c.y0 - 26, 32, 20);
      ctx.fillRect(c.x - 16, c.y1 + 6, 32, 20);
      const path = (a, z) => {
        ctx.beginPath();
        for (let y = a; y <= z; y += 8) ctx.lineTo(c.x + Math.sin((y + c.k * 37) * 0.035) * 10, y);
      };
      ctx.save();
      ctx.lineCap = 'round';
      if (c.hot > 0.05) { ctx.globalCompositeOperation = 'lighter'; ctx.drawImage(glowSprite('255,255,255', 64), c.x - 50, c.y0, 100, c.y1 - c.y0); ctx.globalCompositeOperation = 'source-over'; }
      const mid = (c.y0 + c.y1) / 2;
      for (const [a, z] of cut ? [[c.y0 - 6, mid - 30], [mid + 30, c.y1 + 6]] : [[c.y0 - 6, c.y1 + 6]]) {
        path(a, z);
        ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 20; ctx.stroke();
        ctx.strokeStyle = col; ctx.lineWidth = 13; ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 3; ctx.stroke();
      }
      if (cut) { ctx.fillStyle = '#ffcc80'; for (const yy of [mid - 30, mid + 30]) { ctx.beginPath(); ctx.arc(c.x + Math.sin((yy + c.k * 37) * 0.035) * 10, yy, 5, 0, Math.PI * 2); ctx.fill(); } }
      ctx.restore();
      this.holdRing(ctx, c, c.x, mid, 34);
      label(ctx, String(c.k + 1), c.x, c.y1 + 52, { size: 30, color: '#fff' });
    }
  }

  drawKeypad(ctx) {
    for (const c of this.controls.filter((q) => q.kind === 'key')) {
      const done = this.keysDone.includes(c.sym);
      ctx.save();
      roundRect(ctx, c.x - c.r, c.y - c.r, c.r * 2, c.r * 2, 18);
      ctx.fillStyle = done ? '#1d4a2a' : `rgba(${60 + 60 * c.hot},${40 + 30 * c.hot},${40},1)`;
      ctx.fill();
      ctx.lineWidth = 5;
      ctx.strokeStyle = done ? '#5cff98' : c.flash > 0 ? '#fff' : '#c8a050';
      ctx.stroke();
      ctx.restore();
      drawSymbol(ctx, c.sym, c.x, c.y, c.r * 1.35, done ? '#9fffc0' : '#f6efe0');
      this.holdRing(ctx, c, c.x, c.y, c.r + 10);
    }
  }

  drawLights(ctx, p) {
    const L = this.light, cs = this.controls.filter((q) => q.kind === 'light');
    // the string
    ctx.save();
    ctx.strokeStyle = '#2b5a2b'; ctx.lineWidth = 5;
    ctx.beginPath();
    const order = [cs[0], cs[1], cs[3], cs[2]];
    order.forEach((c, i) => (i ? ctx.quadraticCurveTo((order[i - 1].x + c.x) / 2 + 20, (order[i - 1].y + c.y) / 2 + 30, c.x, c.y - c.r) : ctx.moveTo(c.x, c.y - c.r)));
    ctx.stroke();
    ctx.restore();
    for (const c of cs) {
      const on = L.lit === c.color && !this.solved.lights, rgb = LIGHT_COLORS[c.color];
      ctx.save();
      if (on) { ctx.globalCompositeOperation = 'lighter'; ctx.drawImage(glowSprite(hexRgb(rgb), 128), c.x - 150, c.y - 150, 300, 300); ctx.globalCompositeOperation = 'source-over'; }
      ctx.fillStyle = '#555'; ctx.fillRect(c.x - 14, c.y - c.r - 10, 28, 18);
      ctx.beginPath(); ctx.ellipse(c.x, c.y + 4, c.r * 0.78, c.r * 0.95, 0, 0, Math.PI * 2);
      ctx.fillStyle = on ? '#fff' : rgb;
      ctx.globalAlpha *= on ? 1 : 0.55 + 0.25 * c.hot;
      ctx.fill();
      if (on) { ctx.fillStyle = rgb; ctx.globalAlpha = 0.6; ctx.fill(); }
      ctx.restore();
      this.holdRing(ctx, c, c.x, c.y + 4, c.r + 8);
    }
    // stage pips + what's entered so far
    for (let i = 0; i < LIGHT_STAGES.length; i++) {
      ctx.fillStyle = i < L.stage || this.solved.lights ? '#5cff98' : i === L.stage ? '#ffcc33' : '#333';
      ctx.beginPath(); ctx.arc(p.cx - 40 + i * 40, PANEL_Y1 - 52, 11, 0, Math.PI * 2); ctx.fill();
    }
    label(ctx, `STAGE ${Math.min(L.stage + 1, 3)} · ${L.input.length}/${LIGHT_STAGES[Math.min(L.stage, 2)]}`, p.cx, PANEL_Y1 - 22, { size: 22, weight: 800, color: '#ddd', outline: 0 });
  }

  drawDial(ctx, p) {
    const b = this.bomb, cx = p.cx, cy = 525;
    // frosted display
    ctx.save();
    roundRect(ctx, cx - 100, 340, 200, 62, 14);
    const g = ctx.createLinearGradient(0, 340, 0, 402);
    g.addColorStop(0, '#dff3ff'); g.addColorStop(1, '#9ccbe8');
    ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.stroke();
    ctx.restore();
    label(ctx, `${b.dial.reading}°`, cx, 372, { size: 44, color: '#0d2c4a', outline: 0 });
    // dial face
    ctx.save();
    ctx.fillStyle = '#20232c';
    ctx.beginPath(); ctx.arc(cx, cy, 78, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#c8d6e6'; ctx.lineWidth = 5; ctx.stroke();
    for (let n = 1; n <= 8; n++) {
      const a = -Math.PI / 2 + (n - 1) * (Math.PI / 4);
      label(ctx, String(n), cx + Math.cos(a) * 104, cy + Math.sin(a) * 104, { size: 28, color: n === this.dialPos ? '#fff' : '#9fb4c8', glow: n === this.dialPos ? '#7fd0ff' : null });
    }
    const a = -Math.PI / 2 + (this.dialPos - 1) * (Math.PI / 4);
    ctx.strokeStyle = '#7fd0ff'; ctx.lineWidth = 10; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * 70, cy + Math.sin(a) * 70); ctx.stroke();
    ctx.restore();
    const set = this.controls.find((q) => q.kind === 'set');
    ctx.save();
    ctx.fillStyle = set.hot > 0.1 ? '#b8e4ff' : '#dbe9f5';
    ctx.beginPath(); ctx.arc(cx, cy, 38, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    label(ctx, 'SET', cx, cy + 1, { size: 26, color: '#0d2c4a', outline: 0 });
    this.holdRing(ctx, set, cx, cy, 46);
    for (const c of this.controls.filter((q) => q.kind === 'arrow')) {
      ctx.save();
      ctx.fillStyle = `rgba(${90 + 80 * c.hot},${120 + 60 * c.hot},160,0.9)`;
      ctx.beginPath(); ctx.arc(c.x, c.y, c.r - 6, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#dbe9f5'; ctx.lineWidth = 4; ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.moveTo(c.x + c.d * 22, c.y); ctx.lineTo(c.x - c.d * 14, c.y - 20); ctx.lineTo(c.x - c.d * 14, c.y + 20); ctx.closePath(); ctx.fill();
      ctx.restore();
      this.holdRing(ctx, c, c.x, c.y, c.r + 4);
    }
  }

  // A small manual code in the experts' corner (the far side from the defusers).
  drawManualCorner(ctx) {
    const url = this.manualUrl();
    const qr = url && this.app.net.qr ? this.app.net.qr(url) : null;
    // local frame: experts are at the top (y = 0), so their text is turned half a turn
    face(ctx, 380, 70, Math.PI, (g) => {
      if (qr) {
        g.fillStyle = '#fff';
        g.fillRect(-250, -56, 112, 112);
        g.imageSmoothingEnabled = false;
        g.drawImage(qr, -246, -52, 104, 104);
        label(g, 'EXPERTS: manual', 30, -18, { size: 28, color: '#ffd9a0' });
        label(g, url.replace(/^https?:\/\//, ''), 30, 20, { size: 22, weight: 700, color: '#fff' });
      } else {
        label(g, 'EXPERTS: open manual.html', 0, -16, { size: 28, color: '#ffd9a0' });
        label(g, 'on the laptop (localhost:8080)', 0, 20, { size: 24, weight: 700, color: '#fff' });
      }
    });
  }

  drawScorch(ctx) {
    const { W, H } = this;
    ctx.save();
    shade(ctx, W / 2, H / 2, 1700, 800, 0.85);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.35 + 0.1 * Math.sin(this.time * 6);
    ctx.drawImage(glowSprite('255,90,30', 128), W / 2 - 600, H / 2 - 400, 1200, 800);
    ctx.restore();
  }

  drawSmoke(ctx) {
    const spr = glowSprite('60,50,45', 64);
    ctx.save();
    for (const s of this.smoke) { ctx.globalAlpha = 0.6 * (s.life / s.max); ctx.drawImage(spr, s.x - s.r, s.y - s.r, s.r * 2, s.r * 2); }
    ctx.restore();
  }

  drawBoom(ctx) {
    const { W, H } = this, t = this.time, k = clamp(this.stateT * 2, 0, 1);
    for (const rot of [0, Math.PI]) {
      face(ctx, W / 2, H / 2, rot, (g) => {
        g.save();
        g.translate(0, 210);
        g.scale(0.4 + 0.6 * k, 0.4 + 0.6 * k);
        label(g, 'BOOM!', 0, -40, { size: 120, color: '#ffd28a', glow: '#ff6a1a' });
        label(g, 'EVERYONE DRINKS!', 0, 60, { size: 60, color: '#fff', glow: '#ff3a1a' });
        g.restore();
        label(g, `${this.why === 'TIME UP' ? 'Out of time' : 'Three strikes'} · serial ${this.bomb.serial}`, 0, 345, { size: 28, weight: 800, color: '#ffd9c0' });
      });
    }
    if (this.stateT > 3) drawButton(ctx, this.againBtn, 'AGAIN', { rgb: '255,120,60', t, size: 0.3 });
  }

  drawDefused(ctx) {
    const { W, H } = this, t = this.time, k = clamp(this.stateT * 2, 0, 1);
    ctx.fillStyle = `rgba(4,10,6,${0.6 * k})`;
    ctx.fillRect(0, 0, W, H);
    for (const rot of [0, Math.PI]) {
      face(ctx, W / 2, H / 2, rot, (g) => {
        g.save();
        g.translate(0, 230);
        g.scale(0.4 + 0.6 * k, 0.4 + 0.6 * k);
        shade(g, 0, 0, 1000, 280, 0.8);
        label(g, 'DEFUSED!', 0, -40, { size: 110, color: '#7dffad', glow: '#20ff70' });
        label(g, `${fmt(this.left)} to spare · ${this.strikes} strike${this.strikes === 1 ? '' : 's'} · experts drink to celebrate`, 0, 50, { size: 34, weight: 800, color: '#fff' });
        g.restore();
      });
    }
    if (this.stateT > 3) drawButton(ctx, this.againBtn, 'AGAIN', { rgb: '80,255,140', t, size: 0.3 });
  }
}

function hexRgb(h) {
  const n = parseInt(h.slice(1), 16);
  return `${n >> 16},${(n >> 8) & 255},${n & 255}`;
}
