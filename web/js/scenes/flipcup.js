// FLIP CUP RACE
// A relay helper for flip cup. LEFT team vs RIGHT team, each with a big glowing "FLIPPED!" pad at
// its end of the island. Every time a player lands their flip they slap their team's pad; the
// team's sled moves along the race tracks (one track facing each long side). First team through
// all its players wins. Team size 2-8 is set with the +/- targets on the start screen.
// Hybrid look: a photo-real dark wood bar top under a warm smoky veil; UI sits on dark halos.

import { sfx } from '../sfx.js';
import { Sparkles, glowSprite, textBothSides, clamp, rand, lerp } from '../fx.js';
import { TEAMS, font, fmtTime, TouchButton, drawButton, drawRaceLights, popText, Confetti, dim, roundRect, shade } from './games-common.js';

const PAD_R = 150;
const PAD_DEBOUNCE = 0.8;

export default class FlipCupScene {
  static id = 'flipcup';
  static title = 'Flip Cup Race';
  static kind = 'game';
  static backdrop = { image: 'bg-bar.jpg', fx: 'still', dim: 0.75, snow: 0.2, vignette: 0.45, veil: 0.3, atmos: [0.22, 0.13, 0.06], edgeFrost: 0.4 };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    const { W, H } = this;
    this.teamSize = 4;
    this.pads = [new TouchButton(250, H / 2, PAD_R, { cooldown: PAD_DEBOUNCE, rearm: 0.1 }),
      new TouchButton(W - 250, H / 2, PAD_R, { cooldown: PAD_DEBOUNCE, rearm: 0.1 })];
    this.startBtn = new TouchButton(W / 2, H / 2, 130, { cooldown: 0.8 });
    this.minusBtn = new TouchButton(W / 2 - 330, H / 2, 80, { cooldown: 0.3 });
    this.plusBtn = new TouchButton(W / 2 + 330, H / 2, 80, { cooldown: 0.3 });
    this.againBtn = new TouchButton(W / 2, H / 2, 125, { cooldown: 0.8 });
    // race tracks: one along the bottom edge (upright) and the same track rotated for the top edge
    this.track = { x0: 90, x1: W - 90, y: H - 125, laneH: 78 };
    this.bg = this._makeBg();
    this.fx = new Sparkles();
    this.confetti = new Confetti();
    this.time = 0;
    this.reset();
  }

  reset() {
    this.state = 'setup'; // setup | countdown | race | done
    this.stateT = 0;
    this.done = [0, 0];
    this.shown = [0, 0]; // animated progress (players)
    this.finish = [0, 0]; // finishing times
    this.raceT = 0;
    this.winner = -1;
  }

  // ------------------------------------------------------------------------------ background

  // Static translucent layer over the photo: dark pools under the pads and centre, and both tracks.
  _makeBg() {
    const { W, H } = this;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');
    for (const p of this.pads) shade(g, p.x, p.y, PAD_R * 4.6, PAD_R * 4.6, 0.7);
    shade(g, W / 2, H / 2, 1000, 640, 0.6);
    this._drawTrackBase(g, false);
    g.save();
    g.translate(W, H);
    g.rotate(Math.PI);
    this._drawTrackBase(g, true);
    g.restore();
    return c;
  }

  _drawTrackBase(g) {
    const { x0, x1, y, laneH } = this.track;
    const top = y - laneH, h = laneH * 2;
    // snowy track bed (dark base so it reads on the wood)
    g.save();
    g.save();
    g.shadowColor = 'rgba(0,0,0,0.8)';
    g.shadowBlur = 30;
    roundRect(g, x0 - 20, top - 14, x1 - x0 + 40, h + 28, 34);
    g.fillStyle = 'rgba(4,8,16,0.62)';
    g.fill();
    g.restore();
    roundRect(g, x0 - 20, top - 14, x1 - x0 + 40, h + 28, 34);
    g.fillStyle = 'rgba(220,235,255,0.1)';
    g.fill();
    g.lineWidth = 4;
    g.strokeStyle = 'rgba(200,230,255,0.45)';
    g.stroke();
    // lanes (LEFT team = upper lane from this side, RIGHT team = lower)
    TEAMS.forEach((team, i) => {
      const ly = top + i * laneH;
      g.fillStyle = `rgba(${team.rgb},0.12)`;
      g.fillRect(x0, ly + 6, x1 - x0, laneH - 12);
      g.fillStyle = `rgba(${team.rgb},0.9)`;
      g.font = font(30, 900);
      g.textBaseline = 'middle';
      g.textAlign = 'left';
      g.fillText(team.name, x0 + 14, ly + laneH / 2);
    });
    g.setLineDash([22, 18]);
    g.strokeStyle = 'rgba(255,255,255,0.3)';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(x0 + 130, y);
    g.lineTo(x1 - 60, y);
    g.stroke();
    g.setLineDash([]);
    // start line
    g.strokeStyle = 'rgba(255,255,255,0.7)';
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(this._trackX(0), top + 4);
    g.lineTo(this._trackX(0), top + h - 4);
    g.stroke();
    // checkered finish
    const fx = this._trackX(1) + 30, sq = h / 8;
    for (let r = 0; r < 8; r++) for (let c = 0; c < 2; c++) {
      g.fillStyle = (r + c) % 2 ? '#111' : '#fff';
      g.fillRect(fx + c * sq, top + r * sq, sq, sq);
    }
    g.restore();
  }

  _trackX(k) {
    const { x0, x1 } = this.track;
    return lerp(x0 + 190, x1 - 120, k);
  }

  // ------------------------------------------------------------------------------ update

  update(dt, field) {
    const { W, H } = this;
    this.time += dt;
    this.stateT += dt;
    this.fx.update(dt);
    this.confetti.update(dt);
    for (let i = 0; i < 2; i++) this.shown[i] += (this.done[i] - this.shown[i]) * Math.min(1, dt * 5);

    // pads are always polled so their glow reacts, but only count during the race
    const slapped = this.pads.map((p) => p.update(dt, field, W, H));

    if (this.state === 'setup') {
      if (this.minusBtn.update(dt, field, W, H)) this._setSize(-1);
      if (this.plusBtn.update(dt, field, W, H)) this._setSize(1);
      if (this.startBtn.update(dt, field, W, H)) { sfx.play('click'); this._go('countdown'); }
      slapped.forEach((s, i) => s && this.fx.ring(this.pads[i].x, this.pads[i].y, { radius: 220, color: TEAMS[i].rgb, life: 0.6 }));
    } else if (this.state === 'countdown') {
      const sec = Math.floor(this.stateT);
      if (sec !== this.lastSec && sec < 3) sfx.play('tick', { pitch: 0.9, vol: 0.8 });
      this.lastSec = sec;
      if (this.stateT >= 4) this._go('race');
    } else if (this.state === 'race') {
      this.raceT += dt;
      slapped.forEach((s, i) => s && this._flipped(i));
    } else if (this.state === 'done') {
      this.againBtn.enabled = this.stateT > 2;
      if (this.againBtn.update(dt, field, W, H)) { sfx.play('click'); this.reset(); this._go('countdown'); }
      if (this.stateT < 6 && Math.random() < dt * 2.5) {
        const w = this.winner;
        this.confetti.burst((w === 0 ? rand(0.05, 0.45) : rand(0.55, 0.95)) * W, rand(0.15, 0.85) * H, 40, 600);
      }
    }
  }

  _setSize(d) {
    const n = clamp(this.teamSize + d, 2, 8);
    if (n === this.teamSize) return;
    this.teamSize = n;
    sfx.play('click', { pitch: 0.8 + n * 0.06 });
    const b = d > 0 ? this.plusBtn : this.minusBtn;
    this.fx.burst(b.x, b.y, { count: 20, color: '200,230,255', speed: 300, life: 0.6 });
  }

  _go(state) {
    this.state = state;
    this.stateT = 0;
    this.lastSec = -1;
    if (state === 'race') {
      this.raceT = 0;
      this.fx.ring(this.W / 2, this.H / 2, { radius: 800, color: '60,255,120', life: 1, width: 20 });
      this.pads.forEach((p) => { p.since = PAD_DEBOUNCE; });
      this.app.backdrop?.splash(0.5, 0.5, 1.5, 4);
      sfx.play('horn', { vol: 0.7 });
    }
  }

  _flipped(i) {
    if (this.done[i] >= this.teamSize) return;
    this.done[i]++;
    const p = this.pads[i], team = TEAMS[i];
    this.fx.burst(p.x, p.y, { count: 50, color: team.rgb, speed: 650, life: 0.9, size: 28 });
    this.fx.burst(p.x, p.y, { count: 20, color: '255,255,255', speed: 400, life: 0.6, size: 20 });
    this.fx.ring(p.x, p.y, { radius: 300, color: team.rgb, width: 16 });
    this.app.backdrop?.splash(p.x / this.W, p.y / this.H, 1.2, 1.6);
    sfx.play('pop', { x: p.x / this.W });
    sfx.play('whoosh', { x: p.x / this.W, vol: 0.4 });
    // sled sparkles on both tracks
    for (const [x, y] of this._sledPositions(i, this.done[i] / this.teamSize)) {
      this.fx.burst(x, y, { count: 18, color: '220,240,255', speed: 260, life: 0.7, size: 18 });
    }
    if (this.done[i] >= this.teamSize) {
      this.finish[i] = this.raceT;
      if (this.winner < 0) {
        this.winner = i;
        this.state = 'done';
        this.stateT = 0;
        this.confetti.burst(p.x, p.y, 220, 1400);
        this.confetti.burst(this.W / 2, this.H / 2, 120, 1200);
        this.fx.ring(this.W / 2, this.H / 2, { radius: 900, color: team.rgb, life: 1.3, width: 24 });
        this.app.backdrop?.splash(0.5, 0.5, 2, 5);
        sfx.play('win');
        sfx.play('cheer', { x: p.x / this.W });
      }
    }
  }

  // Screen positions of team i's sled on both tracks at progress k (0..1).
  _sledPositions(i, k) {
    const { W, H } = this;
    const { y, laneH } = this.track;
    const x = this._trackX(k), ly = y - laneH + i * laneH + laneH / 2;
    return [[x, ly], [W - x, H - ly]];
  }

  // ------------------------------------------------------------------------------ render

  render(ctx) {
    const { W, H } = this;
    const t = this.time;
    ctx.drawImage(this.bg, 0, 0);
    // sleds on both tracks
    for (let i = 0; i < 2; i++) {
      const k = this.shown[i] / this.teamSize;
      const [[x1, y1], [x2, y2]] = this._sledPositions(i, k);
      drawSled(ctx, x1, y1, 0, TEAMS[i], t, this.state === 'race');
      drawSled(ctx, x2, y2, Math.PI, TEAMS[i], t, this.state === 'race');
    }
    this.pads.forEach((p, i) => this._drawPad(ctx, p, i));
    this.fx.render(ctx);
    this.confetti.render(ctx);

    if (this.state === 'setup') this._drawSetup(ctx);
    else if (this.state === 'countdown') this._drawCountdown(ctx);
    else if (this.state === 'race') this._drawTimer(ctx, this.raceT);
    else if (this.state === 'done') this._drawDone(ctx);
  }

  _drawPad(ctx, p, i) {
    const team = TEAMS[i];
    const live = this.state === 'race';
    const t = this.time;
    // progress pips: one per player, around the pad
    const n = this.teamSize;
    for (let k = 0; k < n; k++) {
      const a = -Math.PI / 2 + ((k + 0.5) / n) * Math.PI * 2;
      const x = p.x + Math.cos(a) * (PAD_R + 58), y = p.y + Math.sin(a) * (PAD_R + 58);
      const on = k < this.done[i];
      ctx.save();
      if (on) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.drawImage(glowSprite(team.rgb, 64), x - 45, y - 45, 90, 90);
        ctx.globalCompositeOperation = 'source-over';
      }
      ctx.fillStyle = on ? '#fff' : `rgba(${team.rgb},0.25)`;
      ctx.strokeStyle = `rgba(${team.rgb},0.9)`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(x, y, 17, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    drawButton(ctx, p, 'FLIPPED!', { rgb: team.rgb, t, size: 0.27, alpha: live ? 1 : 0.55 });
    // count beside the pad, facing both sides
    const cx = i === 0 ? p.x + PAD_R + 175 : p.x - PAD_R - 175;
    if (this.state !== 'setup') textBothSides(ctx, `${this.done[i]}/${n}`, cx, p.y, 60, { font: font(64), color: team.hex, glow: team.hex });
    // cooldown arc so players can see when the pad is ready again
    if (live && p.since < PAD_DEBOUNCE) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.arc(p.x, p.y, PAD_R - 18, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (p.since / PAD_DEBOUNCE));
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawSetup(ctx) {
    const { W, H } = this;
    const t = this.time;
    drawButton(ctx, this.startBtn, 'START', { rgb: '255,215,90', t, size: 0.36 });
    drawButton(ctx, this.minusBtn, '−', { rgb: '150,210,255', t, icon: true, alpha: this.teamSize > 2 ? 1 : 0.4 });
    drawButton(ctx, this.plusBtn, '+', { rgb: '150,210,255', t, icon: true, alpha: this.teamSize < 8 ? 1 : 0.4 });
    textBothSides(ctx, 'FLIP CUP RACE', W / 2, H / 2, 225, { font: font(78), color: '#fff', glow: '#ffcf5a' });
    textBothSides(ctx, `${this.teamSize} PLAYERS PER TEAM`, W / 2, H / 2, 155, { font: font(42, 800), color: '#cfe8ff', glow: '#6fb8ff' });
  }

  _drawCountdown(ctx) {
    const { W, H } = this;
    const k = this.stateT;
    const lit = Math.min(3, Math.floor(k) + 1);
    const go = k >= 3;
    ctx.save();
    ctx.translate(W / 2, H / 2);
    drawRaceLights(ctx, 0, 0, 3, lit, go, this.time);
    ctx.restore();
    const label = go ? 'GO!' : String(3 - Math.floor(k));
    popText(ctx, label, W / 2, H / 2, 175, k % 1, go ? 140 : 120, { color: '#fff', glow: go ? '#3cff78' : '#ff3030' });
  }

  _drawTimer(ctx, s) {
    const { W, H } = this;
    ctx.save();
    ctx.fillStyle = 'rgba(0,6,16,0.75)';
    roundRect(ctx, W / 2 - 170, H / 2 - 150, 340, 300, 40);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,215,90,0.6)';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.restore();
    textBothSides(ctx, fmtTime(s), W / 2, H / 2, 60, { font: font(84), color: '#fff', glow: '#ffcf5a' });
  }

  _drawDone(ctx) {
    const { W, H } = this;
    const t = this.time;
    dim(ctx, W, H, Math.min(0.45, this.stateT));
    this.confetti.render(ctx);
    const team = TEAMS[this.winner];
    const s = 1 + 0.05 * Math.sin(t * 5);
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.scale(s, s);
    textBothSides(ctx, `${team.name} TEAM WINS!`, 0, 0, 215 / s, { font: font(100), color: '#fff', glow: team.hex });
    ctx.restore();
    textBothSides(ctx, `Losers drink!   ⏱ ${fmtTime(this.finish[this.winner])}`, W / 2, H / 2, 140, { font: font(50), color: '#ffe7a3', glow: '#ff9f43' });
    if (this.stateT > 2) {
      drawButton(ctx, this.againBtn, 'REMATCH', { rgb: '255,215,90', t, size: 0.28, alpha: clamp((this.stateT - 2) * 2, 0, 1) });
    }
  }

  onEvent() {}
}

// A top-down sled with a little rider (round head + scarf), facing +x (rotated by `rot`).
function drawSled(ctx, x, y, rot, team, t, moving) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = 0.55;
  ctx.drawImage(glowSprite(team.rgb, 64), -80, -60, 160, 120);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  if (moving) ctx.translate(0, Math.sin(t * 14) * 1.5);
  // runners
  ctx.strokeStyle = '#e8f4ff';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  for (const sy of [-22, 22]) {
    ctx.beginPath();
    ctx.moveTo(-42, sy);
    ctx.lineTo(34, sy);
    ctx.quadraticCurveTo(52, sy, 50, sy * 0.4);
    ctx.stroke();
  }
  // deck: lacquered slats with a top-lit gradient and a drop shadow
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  roundRect(ctx, -34, -12, 72, 36, 10);
  ctx.fill();
  const deck = ctx.createLinearGradient(0, -18, 0, 18);
  deck.addColorStop(0, '#ffffff');
  deck.addColorStop(0.18, team.hex);
  deck.addColorStop(1, `rgb(${team.rgb.split(',').map((v) => Math.round(v * 0.45)).join(',')})`);
  ctx.fillStyle = deck;
  roundRect(ctx, -38, -18, 72, 36, 10);
  ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  for (let k = -24; k < 30; k += 16) ctx.fillRect(k, -18, 2, 36);
  // rider: shaded white parka with a knitted team-coloured hat
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.arc(-2, 5, 16, 0, Math.PI * 2);
  ctx.fill();
  const coat = ctx.createRadialGradient(-11, -5, 2, -6, 0, 17);
  coat.addColorStop(0, '#ffffff');
  coat.addColorStop(1, '#a9b8cc');
  ctx.fillStyle = coat;
  ctx.beginPath();
  ctx.arc(-6, 0, 16, 0, Math.PI * 2);
  ctx.fill();
  const hat = ctx.createRadialGradient(-9, -3, 1, -6, 0, 10);
  hat.addColorStop(0, '#ffffff');
  hat.addColorStop(0.35, team.hex);
  hat.addColorStop(1, `rgb(${team.rgb.split(',').map((v) => Math.round(v * 0.5)).join(',')})`);
  ctx.fillStyle = hat;
  ctx.beginPath();
  ctx.arc(-6, 0, 9, 0, Math.PI * 2); // hat bobble from above
  ctx.fill();
  // scarf flapping behind
  ctx.strokeStyle = '#ffd25a';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(-14, 6);
  ctx.quadraticCurveTo(-34, 8 + Math.sin(t * 12) * 6, -48, 4 + Math.sin(t * 12 + 1) * 8);
  ctx.stroke();
  ctx.restore();
}
