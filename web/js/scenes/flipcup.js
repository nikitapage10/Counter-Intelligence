// FLIP CUP RACE
// Classic relay flip cup. RED lines up along the near long side, GREEN along the far long side,
// facing each other. Every player has a station in front of them:
//   FLIP HERE  - a zone at the table edge where their cup sits to be flipped,
//   button     - "TAP IF FLIPPED": a manual backup,
//   PUT IT HERE - a spot further in. Once the cup is flipped, slide it onto the spot: when the
//                 sensor sees a cup sitting there for FLIP_HOLD seconds, the flip counts.
// Only the active player's station is live; when it registers, the next teammate's lights up.
// First team through all its players wins. 2-6 players per team, set with - / + before the start.
// The centre of the table shows a sled race between the teams.
// Hybrid look: a photo-real dark wood bar top under a warm smoky veil; UI sits on dark halos.

import { sfx } from '../sfx.js';
import { Sparkles, glowSprite, textBothSides, clamp, rand, lerp } from '../fx.js';
import { font, fmtTime, TouchButton, drawButton, drawRaceLights, popText, Confetti, dim, roundRect, shade } from './games-common.js';

const TEAMS = [
  { name: 'RED', rgb: '255,70,95', hex: '#ff465f' },
  { name: 'GREEN', rgb: '60,235,140', hex: '#3ceb8c' },
];
const FLIP_HOLD = 2.5;   // seconds a cup must sit on the spot
const SPOT_R = 62;
const BTN_R = 42;
const CENTRE_GAP = 270;  // keep stations clear of the menu / rules pills in the middle of each edge

export default class FlipCupScene {
  static id = 'flipcup';
  static touchFx = 'touch'; // touch FX layer: trails + ripples, no cup glow (cups / table are game pieces)
  static title = 'Flip Cup Race';
  static kind = 'game';
  static ownSounds = true;
  static backdrop = { image: 'bg-bar.jpg', fx: 'still', dim: 0.75, snow: 0.2, vignette: 0.45, veil: 0.3, atmos: [0.22, 0.13, 0.06], edgeFrost: 0.4 };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    const { W, H } = this;
    this.teamSize = app.config.flipTeamSize || 4;
    this.startBtn = new TouchButton(W / 2, H / 2, 105, { cooldown: 0.8 });
    this.minusBtn = new TouchButton(W / 2 - 300, H / 2, 64, { cooldown: 0.3 });
    this.plusBtn = new TouchButton(W / 2 + 300, H / 2, 64, { cooldown: 0.3 });
    this.againBtn = new TouchButton(W / 2, H / 2, 105, { cooldown: 0.8 });
    this.track = { x0: 330, x1: W - 330, y: H / 2, lane: 40 };
    this.fx = new Sparkles();
    this.confetti = new Confetti();
    this.time = 0;
    this.layout();
    this.reset();
  }

  // Station positions for the current team size (team 0 along the bottom edge, team 1 mirrored along the top).
  layout() {
    const { W, H } = this, n = this.teamSize;
    const segA = [120, W / 2 - CENTRE_GAP], segB = [W / 2 + CENTRE_GAP, W - 120];
    const lenA = segA[1] - segA[0], total = lenA + (segB[1] - segB[0]);
    this.stations = [0, 1].map((team) => Array.from({ length: n }, (_, k) => {
      const s = ((k + 0.5) / n) * total;
      let x = s < lenA ? segA[0] + s : segB[0] + (s - lenA);
      // local (bottom-side) geometry
      const geo = { x, zoneY: H - 80, btnY: H - 205, spotY: H - 330 };
      if (team === 1) { x = W - x; geo.x = x; geo.zoneY = H - geo.zoneY; geo.btnY = H - geo.btnY; geo.spotY = H - geo.spotY; }
      return {
        team, k, ...geo, rot: team === 1 ? Math.PI : 0,
        btn: new TouchButton(geo.x, geo.btnY, BTN_R, { cooldown: 1, rearm: 0.15, pad: 12 }),
        hold: 0, armed: false, done: false, doneT: 0,
      };
    }));
    this.bg = this.makeBg();
  }

  reset() {
    this.state = 'setup'; // setup | countdown | race | done
    this.stateT = 0;
    this.active = [0, 0];
    this.shown = [0, 0];
    this.finish = [0, 0];
    this.raceT = 0;
    this.winner = -1;
    for (const team of this.stations) for (const s of team) Object.assign(s, { hold: 0, armed: false, done: false, doneT: 0 });
  }

  // ------------------------------------------------------------------------------ background
  makeBg() {
    const { W, H } = this, c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    shade(g, W / 2, H / 2, W * 0.8, 260, 0.7);
    for (const team of this.stations) for (const s of team) shade(g, s.x, (s.zoneY + s.spotY) / 2, 300, 520, 0.55);
    // centre track: two lanes
    const { x0, x1, y, lane } = this.track;
    g.save();
    roundRect(g, x0 - 30, y - lane * 2 - 10, x1 - x0 + 60, lane * 4 + 20, 30);
    g.fillStyle = 'rgba(4,8,16,0.6)';
    g.fill();
    g.strokeStyle = 'rgba(200,230,255,0.4)';
    g.lineWidth = 3;
    g.stroke();
    TEAMS.forEach((t, i) => {
      const ly = i === 0 ? y + lane : y - lane;
      g.fillStyle = `rgba(${t.rgb},0.14)`;
      g.fillRect(x0, ly - lane + 6, x1 - x0, lane * 2 - 12);
    });
    g.setLineDash([20, 16]);
    g.strokeStyle = 'rgba(255,255,255,0.3)';
    g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke();
    g.setLineDash([]);
    // checkered finish at both ends (each team races toward its own right)
    for (const [fx, top] of [[x1 + 4, y], [x0 - 34, y - lane * 2]]) {
      const sq = lane / 2;
      for (let r = 0; r < 4; r++) for (let cc = 0; cc < 2; cc++) {
        g.fillStyle = (r + cc) % 2 ? '#111' : '#fff';
        g.fillRect(fx + cc * sq, top + r * sq, sq, sq);
      }
    }
    g.restore();
    return c;
  }

  // ------------------------------------------------------------------------------ update
  update(dt, field) {
    const { W, H } = this;
    this.time += dt;
    this.stateT += dt;
    this.fx.update(dt);
    this.confetti.update(dt);
    for (let i = 0; i < 2; i++) {
      const done = this.stations[i].filter((s) => s.done).length;
      this.shown[i] += (done - this.shown[i]) * Math.min(1, dt * 5);
    }

    if (this.state === 'setup') {
      if (this.minusBtn.update(dt, field, W, H)) this.setSize(-1);
      if (this.plusBtn.update(dt, field, W, H)) this.setSize(1);
      if (this.startBtn.update(dt, field, W, H)) { sfx.play('click'); this.go('countdown'); }
    } else if (this.state === 'countdown') {
      const sec = Math.floor(this.stateT);
      if (sec !== this.lastSec && sec < 3) sfx.play('tick', { pitch: 0.9, vol: 0.8 });
      this.lastSec = sec;
      if (this.stateT >= 4) this.go('race');
    } else if (this.state === 'race') {
      this.raceT += dt;
      for (let i = 0; i < 2; i++) this.updateStation(dt, field, this.stations[i][this.active[i]]);
    } else if (this.state === 'done') {
      this.againBtn.enabled = this.stateT > 2;
      if (this.againBtn.update(dt, field, W, H)) { sfx.play('click'); this.reset(); this.go('countdown'); }
      if (this.stateT < 6 && Math.random() < dt * 2.5) {
        const w = this.winner;
        this.confetti.burst(rand(0.1, 0.9) * W, (w === 0 ? rand(0.6, 0.95) : rand(0.05, 0.4)) * H, 40, 600);
      }
    }
    for (const team of this.stations) for (const s of team) if (s.done) s.doneT += dt;
  }

  // The live station: a cup sitting on the spot for FLIP_HOLD seconds, or a tap on the button, counts.
  updateStation(dt, field, s) {
    if (!s) return;
    const { W, H } = this;
    const onSpot = this.app.cups.cups.some((c) => Math.hypot(c.x * W - s.x, c.y * H - s.spotY) < SPOT_R + 18);
    if (!onSpot) s.armed = true; // the spot has to be clear once after the turn starts (no leftover cup)
    if (onSpot && s.armed) {
      const before = s.hold;
      s.hold += dt;
      if (Math.floor(before * 2) !== Math.floor(s.hold * 2)) sfx.play('tick', { x: s.x / W, pitch: 1.2 + s.hold * 0.2, vol: 0.5 });
    } else s.hold = Math.max(0, s.hold - dt * 3);
    if (s.btn.update(dt, field, W, H) || s.hold >= FLIP_HOLD) this.flipped(s);
  }

  setSize(d) {
    const n = clamp(this.teamSize + d, 2, 6);
    if (n === this.teamSize) return;
    this.teamSize = n;
    this.app.config.flipTeamSize = n;
    this.app.saveConfig();
    sfx.play('click', { pitch: 0.8 + n * 0.06 });
    this.layout();
    this.reset();
  }

  go(state) {
    this.state = state;
    this.stateT = 0;
    this.lastSec = -1;
    if (state === 'race') {
      this.raceT = 0;
      this.fx.ring(this.W / 2, this.H / 2, { radius: 800, color: '60,255,120', life: 1, width: 20 });
      this.app.backdrop?.splash(0.5, 0.5, 1.5, 4);
      sfx.play('horn', { vol: 0.7 });
      for (let i = 0; i < 2; i++) this.activate(this.stations[i][0]);
    }
  }

  activate(s) {
    s.armed = false;
    s.hold = 0;
    s.btn.since = 0; // ignore a hand that's already resting on the button
    this.fx.ring(s.x, s.spotY, { radius: 160, color: TEAMS[s.team].rgb, life: 0.7, width: 10 });
  }

  flipped(s) {
    if (s.done) return;
    s.done = true;
    s.doneT = 0;
    const team = TEAMS[s.team], i = s.team;
    this.fx.burst(s.x, s.spotY, { count: 50, color: team.rgb, speed: 600, life: 0.9, size: 26 });
    this.fx.burst(s.x, s.spotY, { count: 20, color: '255,255,255', speed: 380, life: 0.6, size: 18 });
    this.fx.ring(s.x, s.spotY, { radius: 260, color: team.rgb, width: 14 });
    this.app.backdrop?.splash(s.x / this.W, s.spotY / this.H, 1.2, 1.6);
    sfx.play('pop', { x: s.x / this.W });
    sfx.play('chime', { x: s.x / this.W, pitch: 0.9 + s.k * 0.1 });
    this.active[i]++;
    const next = this.stations[i][this.active[i]];
    if (next) { this.activate(next); return; }
    this.finish[i] = this.raceT;
    if (this.winner < 0) {
      this.winner = i;
      this.state = 'done';
      this.app.stats && this.app.stats.event('game-end', { game: 'flipcup', winner: TEAMS[i].name, detail: `${this.raceT.toFixed(1)} s race` });
      this.stateT = 0;
      this.confetti.burst(this.W / 2, i === 0 ? this.H * 0.8 : this.H * 0.2, 220, 1400);
      this.fx.ring(this.W / 2, this.H / 2, { radius: 900, color: team.rgb, life: 1.3, width: 24 });
      this.app.backdrop?.splash(0.5, 0.5, 2, 5);
      sfx.play('win');
      sfx.play('cheer');
    }
  }

  // ------------------------------------------------------------------------------ render
  render(ctx) {
    const { W, H } = this, t = this.time;
    ctx.drawImage(this.bg, 0, 0);
    // sleds: RED races left to right along the near lane, GREEN right to left along the far lane
    const { x0, x1, y, lane } = this.track;
    for (let i = 0; i < 2; i++) {
      const k = this.shown[i] / this.teamSize, x = lerp(x0 + 50, x1 - 50, k);
      if (i === 0) drawSled(ctx, x, y + lane, 0, TEAMS[0], t, this.state === 'race');
      else drawSled(ctx, W - x, y - lane, Math.PI, TEAMS[1], t, this.state === 'race');
    }
    for (const team of this.stations) for (const s of team) this.drawStation(ctx, s);
    this.fx.render(ctx);
    this.confetti.render(ctx);
    if (this.state === 'setup') this.drawSetup(ctx);
    else if (this.state === 'countdown') this.drawCountdown(ctx);
    else if (this.state === 'race') this.drawTimer(ctx);
    else if (this.state === 'done') this.drawDone(ctx);
  }

  drawStation(ctx, s) {
    const team = TEAMS[s.team], t = this.time;
    const live = this.state === 'race' && this.stations[s.team][this.active[s.team]] === s;
    const a = this.state === 'setup' ? 0.75 : live ? 1 : s.done ? 0.9 : 0.4;
    ctx.save();
    // draw in the station's own frame: (0,0) = its x on the edge line, +y toward the player
    ctx.translate(s.x, s.team === 0 ? 0 : this.H);
    ctx.rotate(s.rot);
    const H = this.H, zy = H - 80, sy = H - 330;
    ctx.globalAlpha = a;
    // FLIP HERE zone at the edge
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    roundRect(ctx, -82, zy - 66, 164, 132, 22);
    ctx.fill();
    ctx.setLineDash([14, 10]);
    ctx.lineDashOffset = live ? -t * 30 : 0;
    ctx.strokeStyle = `rgba(${team.rgb},${live ? 0.95 : 0.6})`;
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = `rgba(${team.rgb},0.9)`;
    ctx.font = font(22, 900);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('FLIP HERE', 0, zy + 40);
    if (live) {
      ctx.fillStyle = team.hex;
      ctx.font = font(24 + 2 * Math.sin(t * 6), 900);
      ctx.fillText('YOUR TURN', 0, zy - 28);
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.font = font(26, 900);
      ctx.fillText(s.done ? `#${s.k + 1} ✓` : `#${s.k + 1}`, 0, zy - 30);
    }
    // arrow up to the spot
    ctx.strokeStyle = `rgba(255,255,255,${live ? 0.5 + 0.3 * Math.sin(t * 5) : 0.25})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-58, zy - 70); ctx.lineTo(-58, sy + SPOT_R + 6);
    ctx.moveTo(-66, sy + SPOT_R + 18); ctx.lineTo(-58, sy + SPOT_R + 6); ctx.lineTo(-50, sy + SPOT_R + 18);
    ctx.stroke();
    // PUT IT HERE spot with the hold progress ring
    const hold = Math.min(1, s.hold / FLIP_HOLD);
    if (live || s.done) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = a * (s.done ? 0.6 : 0.3 + 0.2 * Math.sin(t * 4) + hold * 0.4);
      ctx.drawImage(glowSprite(team.rgb, 64), -SPOT_R * 2.2, sy - SPOT_R * 2.2, SPOT_R * 4.4, SPOT_R * 4.4);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = a;
    }
    ctx.fillStyle = s.done ? `rgba(${team.rgb},0.5)` : 'rgba(0,0,0,0.45)';
    ctx.beginPath(); ctx.arc(0, sy, SPOT_R, 0, 6.283); ctx.fill();
    ctx.strokeStyle = `rgba(${team.rgb},0.9)`;
    ctx.lineWidth = 5;
    ctx.stroke();
    if (hold > 0 && !s.done) {
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 10;
      ctx.beginPath(); ctx.arc(0, sy, SPOT_R + 12, -Math.PI / 2, -Math.PI / 2 + hold * 6.283); ctx.stroke();
    }
    ctx.fillStyle = '#fff';
    if (s.done) {
      ctx.font = font(64, 900);
      ctx.fillText('✓', 0, sy + 2);
    } else {
      ctx.font = font(18, 900);
      ctx.fillText(hold > 0 ? 'HOLD IT…' : 'PUT IT', 0, sy - 10);
      ctx.fillText(hold > 0 ? '' : 'HERE', 0, sy + 12);
    }
    ctx.restore();
    // backup button (drawn in table coordinates; its label faces both sides)
    if (!s.done && this.state !== 'done') {
      drawButton(ctx, s.btn, '', { rgb: team.rgb, t, alpha: live ? 1 : 0.35 });
      ctx.save();
      ctx.translate(s.x, s.btnY);
      ctx.rotate(s.rot);
      ctx.globalAlpha = live ? 1 : 0.45;
      ctx.fillStyle = '#fff';
      ctx.font = font(15, 900);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('TAP IF', 0, -9);
      ctx.fillText('FLIPPED', 0, 10);
      ctx.restore();
    }
  }

  drawSetup(ctx) {
    const { W, H } = this, t = this.time;
    ctx.save();
    ctx.fillStyle = 'rgba(4,8,16,0.82)';
    roundRect(ctx, W / 2 - 420, H / 2 - 120, 840, 240, 40);
    ctx.fill();
    ctx.restore();
    drawButton(ctx, this.startBtn, 'START', { rgb: '255,215,90', t, size: 0.36 });
    drawButton(ctx, this.minusBtn, '−', { rgb: '150,210,255', t, icon: true, alpha: this.teamSize > 2 ? 1 : 0.4 });
    drawButton(ctx, this.plusBtn, '+', { rgb: '150,210,255', t, icon: true, alpha: this.teamSize < 6 ? 1 : 0.4 });
    textBothSides(ctx, `${this.teamSize} PER TEAM`, W / 2 - 300, H / 2, 92, { font: font(26, 800), color: '#cfe8ff' });
    textBothSides(ctx, 'FLIP CUP RACE', W / 2 + 300, H / 2, 92, { font: font(26, 900), color: '#fff', glow: '#ffcf5a' });
  }

  drawCountdown(ctx) {
    const { W, H } = this, k = this.stateT, lit = Math.min(3, Math.floor(k) + 1), go = k >= 3;
    ctx.save();
    ctx.translate(W / 2, H / 2);
    drawRaceLights(ctx, 0, 0, 3, lit, go, this.time);
    ctx.restore();
    popText(ctx, go ? 'GO!' : String(3 - Math.floor(k)), W / 2, H / 2, 105, k % 1, go ? 100 : 90, { color: '#fff', glow: go ? '#3cff78' : '#ff3030' });
  }

  drawTimer(ctx) {
    const { W, H } = this, { x0, x1 } = this.track;
    const time = fmtTime(this.raceT);
    for (const [x, rot] of [[x0 - 150, 0], [x1 + 150, Math.PI]]) {
      ctx.save();
      ctx.translate(x, H / 2);
      ctx.rotate(rot);
      ctx.fillStyle = 'rgba(0,6,16,0.8)';
      roundRect(ctx, -110, -46, 220, 92, 26);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = font(48, 900);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(time, 0, 2);
      ctx.restore();
    }
  }

  drawDone(ctx) {
    const { W, H } = this, t = this.time;
    dim(ctx, W, H, Math.min(0.5, this.stateT));
    this.confetti.render(ctx);
    const team = TEAMS[this.winner];
    textBothSides(ctx, `${team.name} WINS!`, W / 2, H / 2, 190, { font: font(92), color: '#fff', glow: team.hex });
    textBothSides(ctx, `Losers drink!   ⏱ ${fmtTime(this.finish[this.winner])}`, W / 2, H / 2, 120, { font: font(40), color: '#ffe7a3', glow: '#ff9f43' });
    if (this.stateT > 2) drawButton(ctx, this.againBtn, 'REMATCH', { rgb: '255,215,90', t, size: 0.28, alpha: clamp((this.stateT - 2) * 2, 0, 1) });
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
  ctx.drawImage(glowSprite(team.rgb, 64), -70, -50, 140, 100);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  if (moving) ctx.translate(0, Math.sin(t * 14) * 1.5);
  ctx.scale(0.8, 0.8);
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
  const coat = ctx.createRadialGradient(-11, -5, 2, -6, 0, 17);
  coat.addColorStop(0, '#ffffff');
  coat.addColorStop(1, '#a9b8cc');
  ctx.fillStyle = coat;
  ctx.beginPath(); ctx.arc(-6, 0, 16, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = team.hex;
  ctx.beginPath(); ctx.arc(-6, 0, 9, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#ffd25a';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(-14, 6);
  ctx.quadraticCurveTo(-34, 8 + Math.sin(t * 12) * 6, -48, 4 + Math.sin(t * 12 + 1) * 8);
  ctx.stroke();
  ctx.restore();
}
