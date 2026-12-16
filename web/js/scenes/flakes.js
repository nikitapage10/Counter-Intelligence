// CATCH THE SNOWFLAKES
// 45-second rounds, LEFT half vs RIGHT half. Big glowing snowflakes drift down onto the island
// and melt away after a few seconds. Touch one to catch it: a point for the team whose half it
// landed in. Golden flakes are worth 3, lumps of coal cost 2. Losing team drinks!
// Hybrid: an aerial photo of a snowy pine forest and river (bg-forest.jpg) under a frosted
// window ('frost' effect, dimmed and deep blue so the glowing flakes pop); hands and caught
// flakes melt clear patches in the frost.
// Two states: a hand HOVERING over a flake locks a catch ring on it, the flake shivers and shows
// what it is worth (+1 / +3 / -2); TOUCHING catches it.

import { Sparkles, glowSprite, textBothSides, clamp, rand } from '../fx.js';
import { sfx } from '../sfx.js';
import { TEAMS, font, TouchButton, drawButton, drawTimerRing, popText, Confetti, dim, hoverHalo } from './games-common.js';
import { Hands } from './hands.js';

const ROUND = 45;
const SPRITE = 256; // flake sprite resolution
const KINDS = {
  snow: { pts: 1, rgb: '170,225,255' },
  gold: { pts: 3, rgb: '255,205,70' },
  coal: { pts: -2, rgb: '255,90,40' },
};

export default class FlakesScene {
  static id = 'flakes';
  static touchFx = 'touch'; // touch FX layer: trails + ripples, no cup glow (cups / table are game pieces)
  static title = 'Catch the Snowflakes';
  static kind = 'game';
  static backdrop = { image: 'bg-forest.jpg', fx: 'frost', frost: 0.8, dim: 0.6, tint: [0.75, 0.85, 1.1], snow: 0.25, veil: 0.25, atmos: [0.02, 0.04, 0.1], edgeFrost: 0.5 };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.bg = this._makeBg();
    this.sprites = {
      snow: Array.from({ length: 6 }, (_, i) => makeFlake('#eaf8ff', '120,200,255', i + 1)),
      gold: Array.from({ length: 3 }, (_, i) => makeFlake('#fff3c4', '255,190,40', i + 11)),
      coal: Array.from({ length: 3 }, () => makeCoal()),
    };
    this.fx = new Sparkles();
    this.confetti = new Confetti();
    this.halo = makeHalo();
    this.startBtn = new TouchButton(this.W / 2, this.H / 2, 150, { cooldown: 0.8 });
    this.againBtn = new TouchButton(this.W / 2, this.H / 2, 125, { cooldown: 0.8 });
    this.time = 0;
    this.reset();
  }

  reset() {
    this.state = 'idle'; // idle | countdown | play | end
    this.stateT = 0;
    this.score = [0, 0];
    this.flakes = [];
    this.floaters = [];
    this.spawnT = 0;
    this.side = Math.random() < 0.5 ? 0 : 1;
    this.halfFlash = [0, 0];
  }

  // Translucent overlay: team-tinted halves, a frame per half and the centre divider.
  _makeBg() {
    const { W, H } = this;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');
    TEAMS.forEach((team, i) => {
      const cx = i === 0 ? W * 0.25 : W * 0.75;
      const grd = g.createRadialGradient(cx, H / 2, 30, cx, H / 2, W * 0.4);
      grd.addColorStop(0, `rgba(${team.rgb},0.14)`);
      grd.addColorStop(1, `rgba(${team.rgb},0.05)`);
      g.fillStyle = grd;
      g.fillRect(i * W / 2, 0, W / 2, H);
    });
    // team-coloured frame per half (dark underlay so it reads on the photo)
    TEAMS.forEach((team, i) => {
      const x0 = i === 0 ? 16 : W / 2 + 14;
      g.save();
      g.strokeStyle = 'rgba(0,0,0,0.55)';
      g.lineWidth = 14;
      g.strokeRect(x0, 16, W / 2 - 30, H - 32);
      g.strokeStyle = `rgba(${team.rgb},0.85)`;
      g.shadowColor = team.hex;
      g.shadowBlur = 24;
      g.lineWidth = 6;
      g.strokeRect(x0, 16, W / 2 - 30, H - 32);
      g.restore();
    });
    // centre divider
    g.save();
    g.lineWidth = 14;
    g.strokeStyle = 'rgba(0,0,0,0.5)';
    g.setLineDash([26, 20]);
    g.beginPath();
    g.moveTo(W / 2, 0);
    g.lineTo(W / 2, H);
    g.stroke();
    g.strokeStyle = 'rgba(220,240,255,0.75)';
    g.lineWidth = 6;
    g.shadowColor = '#bfe6ff';
    g.shadowBlur = 18;
    g.stroke();
    g.restore();
    return c;
  }

  // ------------------------------------------------------------------------------ update

  update(dt, field) {
    const { W, H } = this;
    (this.hands ||= new Hands()).update(dt, field, W, H);
    this.time += dt;
    this.stateT += dt;
    for (const f of this.flakes) {
      // hover: is a hovering hand over this flake?
      const on = this._catchable(f) && this.hands.list.some((h) => h.state === 'hover' && Math.hypot(f.x - h.x, f.y - h.y) < f.size * 0.55 + 45);
      f.aim = (f.aim || 0) + ((on ? 1 : 0) - (f.aim || 0)) * Math.min(1, dt * 10);
    }
    this.fx.update(dt);
    this.confetti.update(dt);
    this.halfFlash = this.halfFlash.map((v) => Math.max(0, v - dt * 2.5));
    for (let i = this.floaters.length - 1; i >= 0; i--) {
      const f = this.floaters[i];
      f.t += dt;
      if (f.t > 1.2) this.floaters.splice(i, 1);
    }

    if (this.state === 'idle') {
      if (this.startBtn.update(dt, field, W, H)) this._go('countdown');
    } else if (this.state === 'countdown') {
      const n = Math.floor(this.stateT);
      if (n !== this._tickN) { this._tickN = n; if (n < 3) sfx.play('tick', { vol: 0.8, pitch: 1 + n * 0.1 }); }
      if (this.stateT >= 3) this._go('play');
    } else if (this.state === 'play') {
      this._spawn(dt, field);
      this._catch(field);
      if (this.stateT >= ROUND) this._end();
    } else if (this.state === 'end') {
      this.againBtn.enabled = this.stateT > 2.5;
      if (this.againBtn.update(dt, field, W, H)) { this.reset(); this._go('countdown'); }
      if (this.stateT < 6 && Math.random() < dt * 2.5) {
        const w = this.winner;
        const x = w < 0 ? rand(0.1, 0.9) * W : (w === 0 ? rand(0.05, 0.45) : rand(0.55, 0.95)) * W;
        this.confetti.burst(x, rand(0.15, 0.85) * H, 50, 600);
      }
    }

    // flake life: fall in, rest & wobble, melt
    for (let i = this.flakes.length - 1; i >= 0; i--) {
      const f = this.flakes[i];
      f.t += dt;
      f.rot += f.spin * dt * (f.t < 0.8 ? 3 : 1);
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.vx *= Math.exp(-1.5 * dt);
      f.vy *= Math.exp(-1.5 * dt);
      if (f.t > f.life + 0.8) this.flakes.splice(i, 1);
    }
  }

  _go(state) {
    this.state = state;
    this.stateT = 0;
    if (state === 'countdown') { this._tickN = -1; sfx.play('click'); }
    if (state === 'play') {
      sfx.play('horn', { vol: 0.8 });
      this.spawnT = 0.2;
      this.fx.ring(this.W / 2, this.H / 2, { radius: 700, color: '200,240,255', life: 1, width: 16 });
    }
  }

  _spawn(dt, field) {
    const { W, H } = this;
    this.spawnT -= dt;
    if (this.spawnT > 0) return;
    const k = this.stateT / ROUND;
    this.spawnT = 0.62 - 0.25 * k;
    const side = this.side;
    this.side = 1 - this.side; // alternate halves so both teams get the same flakes
    const r = Math.random();
    const kind = r < 0.07 ? 'gold' : r < 0.2 && this.stateT > 4 ? 'coal' : 'snow';
    const hands = field.touches.map((b) => ({ x: b.x * W, y: b.y * H }));
    for (let tries = 0; tries < 14; tries++) {
      const x = side === 0 ? rand(130, W / 2 - 140) : rand(W / 2 + 140, W - 130);
      const y = rand(130, H - 130);
      const clear = (p, d) => Math.hypot(p.x - x, p.y - y) > d;
      if (!this.flakes.every((f) => clear(f, 210)) || !hands.every((h) => clear(h, 230))) continue;
      const size = kind === 'gold' ? 130 : kind === 'coal' ? 105 : rand(90, 125);
      const set = this.sprites[kind];
      const a = rand(0, 6.28);
      this.flakes.push({
        x, y, kind, size, sprite: set[(Math.random() * set.length) | 0], t: 0,
        life: rand(3.2, 4.4) - k * 0.8, rot: rand(0, 6.28), spin: rand(-0.6, 0.6),
        vx: Math.cos(a) * 30, vy: Math.sin(a) * 30, wob: rand(0, 6.28),
      });
      return;
    }
  }

  _catchable(f) { return f.t > 0.35 && f.t < f.life + 0.4; }

  _catch(field) {
    const { W, H } = this;
    for (const b of field.touches) {
      const x = b.x * W, y = b.y * H;
      for (let i = this.flakes.length - 1; i >= 0; i--) {
        const f = this.flakes[i];
        if (!this._catchable(f)) continue;
        if (Math.hypot(f.x - x, f.y - y) > f.size * 0.55 + 45) continue;
        this.flakes.splice(i, 1);
        this._caught(f);
      }
    }
  }

  _caught(f) {
    const team = f.x < this.W / 2 ? 0 : 1;
    const k = KINDS[f.kind];
    this.score[team] = Math.max(0, this.score[team] + k.pts);
    const px = f.x / this.W;
    if (f.kind === 'coal') sfx.play('buzz', { x: px, vol: 0.7 });
    else if (f.kind === 'gold') { sfx.play('win', { x: px, vol: 0.6, pitch: 1.3 }); sfx.play('sparkle', { x: px }); }
    else sfx.play('chime', { x: px, vol: 0.6, pitch: 0.9 + Math.random() * 0.4 });
    if (f.kind === 'coal') {
      this.fx.burst(f.x, f.y, { count: 40, color: '255,80,30', speed: 420, life: 0.9, size: 26 });
      this.fx.burst(f.x, f.y, { count: 25, color: '90,90,100', speed: 260, life: 1.1, size: 40 });
      this.fx.ring(f.x, f.y, { radius: 200, color: '255,60,40', width: 14 });
      this.halfFlash[team] = 1;
    } else {
      const gold = f.kind === 'gold';
      this.fx.burst(f.x, f.y, { count: gold ? 80 : 40, color: k.rgb, speed: gold ? 600 : 420, life: 1, size: gold ? 30 : 24 });
      this.fx.burst(f.x, f.y, { count: 16, color: '255,255,255', speed: 260, life: 0.6, size: 18 });
      this.fx.ring(f.x, f.y, { radius: gold ? 260 : 170, color: k.rgb, width: gold ? 14 : 9 });
      if (gold) this.confetti.burst(f.x, f.y, 50, 500, ['255,215,80', '255,255,255', '255,180,40']);
    }
    this.app.backdrop?.splash(f.x / this.W, f.y / this.H, f.kind === 'gold' ? 2 : 1.2, f.kind === 'gold' ? 3 : 2);
    this.floaters.push({ x: f.x, y: f.y, t: 0, text: k.pts > 0 ? `+${k.pts}` : `${k.pts}`, rgb: k.rgb });
  }

  _end() {
    this._go('end');
    const [a, b] = this.score;
    this.winner = a === b ? -1 : a > b ? 0 : 1;
    this.app.stats && this.app.stats.event('game-end', { game: 'flakes', winner: this.winner < 0 ? 'tie' : TEAMS[this.winner].name, detail: `${a}-${b}` });
    for (const f of this.flakes) f.life = Math.min(f.life, f.t);
    this.confetti.burst(this.W / 2, this.H / 2, 250, 1300);
    this.app.backdrop?.splash(0.5, 0.5, 3, 8);
    sfx.play('win');
    sfx.play('cheer', { vol: 0.8 });
    this.fx.ring(this.W / 2, this.H / 2, { radius: 800, color: '255,240,200', life: 1.2, width: 20 });
  }

  // ------------------------------------------------------------------------------ render

  render(ctx) {
    const { W, H } = this;
    const t = this.time;
    ctx.drawImage(this.bg, 0, 0);
    // coal penalty flash on that half
    this.halfFlash.forEach((v, i) => {
      if (v <= 0) return;
      ctx.fillStyle = `rgba(255,40,30,${v * 0.3})`;
      ctx.fillRect(i * W / 2, 0, W / 2, H);
    });
    for (const f of this.flakes) this._drawFlake(ctx, f);
    this.fx.render(ctx);
    for (const f of this.floaters) {
      const k = f.t / 1.2;
      // text faces whichever long side it's nearer to
      const up = f.y > H / 2;
      ctx.save();
      ctx.globalAlpha = clamp((1 - k) * 2, 0, 1);
      ctx.translate(f.x, f.y + (up ? -1 : 1) * (40 + k * 70));
      if (!up) ctx.rotate(Math.PI);
      ctx.font = font(70 + 20 * Math.min(1, k * 5));
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 10;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(0,6,20,0.8)';
      ctx.strokeText(f.text, 0, 0);
      ctx.fillStyle = '#fff';
      ctx.shadowColor = `rgb(${f.rgb})`;
      ctx.shadowBlur = 24;
      ctx.fillText(f.text, 0, 0);
      ctx.restore();
    }
    this.confetti.render(ctx);

    if (this.state === 'idle') this._drawIdle(ctx);
    else {
      if (this.state !== 'end') this._drawScores(ctx);
      if (this.state === 'countdown') {
        const n = 3 - Math.floor(this.stateT);
        popText(ctx, String(n), W / 2, H / 2, 175, this.stateT % 1, 230, { color: '#fff', glow: '#7fd0ff' });
      } else if (this.state === 'play') {
        const left = ROUND - this.stateT;
        drawTimerRing(ctx, W / 2, H / 2, 110, left / ROUND, String(Math.ceil(left)), { warn: left < 10, t });
        if (this.stateT < 0.9) popText(ctx, 'GO!', W / 2, H / 2, 250, this.stateT / 0.9, 170, { color: '#fff', glow: '#7dffb0' });
      } else if (this.state === 'end') this._drawEnd(ctx);
    }
  }

  _drawFlake(ctx, f) {
    if ((f.aim || 0) > 0.02) {
      const k = KINDS[f.kind], a = f.aim;
      hoverHalo(ctx, f.x, f.y, f.size * 0.6, a, { rgb: k.rgb, t: this.time });
      const pts = k.pts > 0 ? `+${k.pts}` : String(k.pts);
      ctx.save();
      ctx.globalAlpha = a;
      textBothSides(ctx, pts, f.x, f.y, f.size * 0.62 + 40, { font: font(40), color: '#fff', glow: `rgb(${k.rgb})` });
      ctx.restore();
      // shiver
      const sx = f.x, sy = f.y;
      f.x += Math.sin(this.time * 40 + f.wob) * 4 * a;
      f.y += Math.cos(this.time * 37 + f.wob) * 4 * a;
      this._drawFlakeBody(ctx, f);
      f.x = sx; f.y = sy;
      return;
    }
    this._drawFlakeBody(ctx, f);
  }

  _drawFlakeBody(ctx, f) {
    const fallK = clamp(f.t / 0.8, 0, 1);
    const melt = clamp((f.t - f.life) / 0.8, 0, 1);
    const e = 1 - Math.pow(1 - fallK, 3);
    const scale = (2.3 - 1.3 * e) * (1 - melt * 0.45) * (1 + 0.05 * Math.sin(this.time * 3 + f.wob));
    const alpha = Math.min(1, fallK * 1.6) * (1 - melt);
    const s = f.size * scale;
    const k = KINDS[f.kind];
    ctx.save();
    ctx.globalAlpha = alpha * 0.85;
    ctx.drawImage(this.halo, f.x - s * 0.8, f.y - s * 0.8, s * 1.6, s * 1.6);
    ctx.globalAlpha = alpha;
    ctx.globalCompositeOperation = 'lighter';
    const g = s * (f.kind === 'gold' ? 2.6 : 2) * (0.9 + 0.1 * Math.sin(this.time * 5 + f.wob));
    ctx.globalAlpha = alpha * (f.kind === 'coal' ? 0.6 : 0.5);
    ctx.drawImage(glowSprite(k.rgb, 128), f.x - g / 2, f.y - g / 2, g, g);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = alpha;
    // melting warning: a shrinking ring shows the time left
    if (fallK >= 1 && f.kind !== 'coal') {
      const left = clamp(1 - (f.t - 0.8) / (f.life - 0.8), 0, 1);
      ctx.strokeStyle = `rgba(${k.rgb},0.55)`;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.size * 0.62, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * left);
      ctx.stroke();
    }
    if (f.kind === 'coal') {
      const p = 0.5 + 0.5 * Math.sin(this.time * 8 + f.wob);
      ctx.strokeStyle = `rgba(255,50,40,${0.6 + 0.4 * p})`;
      ctx.lineWidth = 7;
      ctx.shadowColor = '#ff3020';
      ctx.shadowBlur = 20;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.size * 0.66, 0, Math.PI * 2);
      ctx.stroke();
      ctx.shadowBlur = 0;
    }
    ctx.translate(f.x, f.y);
    ctx.rotate(f.rot + 0.15 * Math.sin(this.time * 2 + f.wob));
    ctx.drawImage(f.sprite, -s / 2, -s / 2, s, s);
    ctx.restore();
  }

  _drawScores(ctx, end = false) {
    const { W, H } = this;
    if (end) {
      TEAMS.forEach((team, i) => {
        const x = W / 2 + (i === 0 ? -760 : 760);
        textBothSides(ctx, String(this.score[i]), x, H / 2, 90, { font: font(140), color: team.hex, glow: team.hex });
      });
      return;
    }
    TEAMS.forEach((team, i) => {
      const x = W / 2 + (i === 0 ? -210 : 210);
      textBothSides(ctx, String(this.score[i]), x, H / 2, 0.36 * H, { font: font(120), color: team.hex, glow: team.hex });
      textBothSides(ctx, team.name, x, H / 2, 0.22 * H, { font: font(36, 800), color: `rgba(${team.rgb},0.8)` });
    });
  }

  _drawIdle(ctx) {
    const { W, H } = this;
    const t = this.time;
    // demo flakes orbiting the start button
    for (let i = 0; i < 6; i++) {
      const a = t * 0.4 + (i * Math.PI) / 3;
      const kind = i === 0 ? 'gold' : i === 3 ? 'coal' : 'snow';
      const spr = this.sprites[kind][i % this.sprites[kind].length];
      const x = W / 2 + Math.cos(a) * 520, y = H / 2 + Math.sin(a) * 300;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.5;
      ctx.drawImage(glowSprite(KINDS[kind].rgb, 128), x - 110, y - 110, 220, 220);
      ctx.restore();
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(t * 0.5 + i);
      ctx.drawImage(spr, -55, -55, 110, 110);
      ctx.restore();
    }
    drawButton(ctx, this.startBtn, 'TOUCH TO START', { rgb: '140,215,255', t, size: 0.19 });
    textBothSides(ctx, 'CATCH THE SNOWFLAKES', W / 2, H / 2, 380, { font: font(70), color: '#fff', glow: '#7fd0ff' });
    textBothSides(ctx, 'Catch flakes in your half  ·  gold = 3  ·  coal = −2', W / 2, H / 2, 300, { font: font(34, 700), color: '#ffe7a3', glow: '#ffb84d' });
  }

  _drawEnd(ctx) {
    const { W, H } = this;
    const t = this.time;
    dim(ctx, W, H, Math.min(0.5, this.stateT));
    this.confetti.render(ctx);
    this._drawScores(ctx, true);
    const w = this.winner;
    const title = w < 0 ? "IT'S A TIE!" : `${TEAMS[w].name} TEAM WINS!`;
    const glow = w < 0 ? '#ffd166' : TEAMS[w].hex;
    const s = 1 + 0.04 * Math.sin(t * 5);
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.scale(s, s);
    textBothSides(ctx, title, 0, 0, 330 / s, { font: font(96), color: '#fff', glow });
    ctx.restore();
    textBothSides(ctx, w < 0 ? 'Everybody drinks!' : 'Losing team drinks!', W / 2, H / 2, 225, { font: font(60), color: '#ffe7a3', glow: '#ff9f43' });
    if (this.stateT > 2.5) {
      this.againBtn.r = 125;
      drawButton(ctx, this.againBtn, 'PLAY AGAIN', { rgb: '140,215,255', t, size: 0.27, alpha: clamp((this.stateT - 2.5) * 2, 0, 1) });
    } else {
      textBothSides(ctx, `${this.score[0]} – ${this.score[1]}`, W / 2, H / 2, 70, { font: font(90), color: '#fff' });
    }
  }

  onEvent(name) {
    if (name === 'bounce' && this.state === 'play') this.spawnT = 0;
  }
}

// ---------------------------------------------------------------------------- sprites

// A 6-armed snowflake with seeded branch variations, drawn with a glow.
function makeFlake(color, glowRgb, seed) {
  const c = document.createElement('canvas');
  c.width = c.height = SPRITE;
  const g = c.getContext('2d');
  let s = seed * 7919;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const R = SPRITE * 0.42;
  const branches = Array.from({ length: 2 + Math.floor(rnd() * 2) }, () => ({ at: 0.3 + rnd() * 0.55, len: 0.18 + rnd() * 0.25, ang: 0.6 + rnd() * 0.5 }));
  const tip = rnd() < 0.5;
  const hex = rnd() < 0.5;
  g.translate(SPRITE / 2, SPRITE / 2);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const stroke = (w, col, blur) => {
    g.strokeStyle = col;
    g.lineWidth = w;
    g.shadowColor = `rgb(${glowRgb})`;
    g.shadowBlur = blur;
    for (let k = 0; k < 6; k++) {
      g.save();
      g.rotate((k * Math.PI) / 3);
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(0, -R);
      for (const b of branches) {
        const y = -R * b.at, L = R * b.len * (1.1 - b.at * 0.5);
        g.moveTo(0, y);
        g.lineTo(-Math.sin(b.ang) * L, y - Math.cos(b.ang) * L);
        g.moveTo(0, y);
        g.lineTo(Math.sin(b.ang) * L, y - Math.cos(b.ang) * L);
      }
      if (tip) {
        g.moveTo(-R * 0.08, -R * 0.9);
        g.lineTo(0, -R * 1.0);
        g.lineTo(R * 0.08, -R * 0.9);
      }
      g.stroke();
      g.restore();
    }
    if (hex) {
      g.beginPath();
      for (let k = 0; k <= 6; k++) {
        const a = (k * Math.PI) / 3 + Math.PI / 6;
        g.lineTo(Math.cos(a) * R * 0.22, Math.sin(a) * R * 0.22);
      }
      g.stroke();
    }
  };
  stroke(16, `rgba(${glowRgb},0.55)`, 26);
  stroke(8, color, 12);
  stroke(3, '#ffffff', 0);
  g.shadowBlur = 20;
  g.fillStyle = '#fff';
  g.beginPath();
  g.arc(0, 0, R * 0.09, 0, Math.PI * 2);
  g.fill();
  return c;
}

// A lump of coal: dark faceted rock with glowing ember cracks (visible on a projector).
function makeCoal() {
  const c = document.createElement('canvas');
  c.width = c.height = SPRITE;
  const g = c.getContext('2d');
  g.translate(SPRITE / 2, SPRITE / 2);
  const pts = [];
  const n = 11;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, r = SPRITE * rand(0.3, 0.4);
    pts.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  g.shadowColor = 'rgba(255,90,30,0.9)';
  g.shadowBlur = 30;
  g.fillStyle = '#2b2b33';
  g.beginPath();
  pts.forEach(([x, y]) => g.lineTo(x, y));
  g.closePath();
  g.fill();
  g.shadowBlur = 0;
  // facets
  for (let i = 0; i < n; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % n];
    const l = 40 + ((i * 37) % 50);
    g.fillStyle = `rgb(${l},${l},${l + 10})`;
    g.beginPath();
    g.moveTo(rand(-15, 15), rand(-15, 15));
    g.lineTo(x1, y1);
    g.lineTo(x2, y2);
    g.closePath();
    g.fill();
  }
  // ember cracks
  g.strokeStyle = '#ff7a2a';
  g.shadowColor = '#ff4010';
  g.shadowBlur = 14;
  g.lineWidth = 4;
  g.lineCap = 'round';
  for (let k = 0; k < 4; k++) {
    let x = rand(-20, 20), y = rand(-20, 20), a = rand(0, 6.28);
    g.beginPath();
    g.moveTo(x, y);
    for (let st = 0; st < 4; st++) {
      a += rand(-0.8, 0.8);
      x += Math.cos(a) * 18;
      y += Math.sin(a) * 18;
      g.lineTo(x, y);
    }
    g.stroke();
  }
  // outline
  g.shadowBlur = 0;
  g.strokeStyle = 'rgba(255,140,90,0.7)';
  g.lineWidth = 3;
  g.beginPath();
  pts.forEach(([x, y]) => g.lineTo(x, y));
  g.closePath();
  g.stroke();
  return c;
}

// A soft dark disc under each flake so it reads against the snowy photo.
function makeHalo() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(0,6,22,0.7)');
  grd.addColorStop(0.6, 'rgba(0,6,22,0.4)');
  grd.addColorStop(1, 'rgba(0,6,22,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  return c;
}
