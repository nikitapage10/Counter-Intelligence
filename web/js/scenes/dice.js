// DRINKING DICE
// Two big glossy red dice on a felt tray in the middle of the island. Touch the tray to roll:
// the dice tumble across it, bouncing off the rails and each other, spinning and flickering
// through faces, then settle. The total and the rule are announced to both sides:
//   doubles -> hand out the total in sips, 7 -> everyone drinks, 11 -> make a rule,
//   snake eyes -> you drink 2, total <= 4 -> you drink, otherwise pass the dice.

import { Sparkles, Snowfall, glowSprite, clamp, rand } from '../fx.js';
import { drawPine } from './pond.js';
import { PressTarget, rectHit, bothSides, roundRect, makeWinterBackdrop, Motes, easeOutBack, ICE, GOLD } from './party-common.js';

const TRAY = { w: 1000, h: 440 };
const DIE = 150; // die edge in px when resting on the table
const PIPS = {
  1: [[0, 0]],
  2: [[-1, -1], [1, 1]],
  3: [[-1, -1], [0, 0], [1, 1]],
  4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
  5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
  6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]],
};

function ruleFor(a, b) {
  const t = a + b;
  if (a === 1 && b === 1) return { text: 'Snake eyes: you drink 2', color: '255,110,90', big: true };
  if (a === b) return { text: `Doubles! Hand out ${t} sips`, color: GOLD, big: true };
  if (t === 7) return { text: 'Seven: everyone drinks!', color: '140,255,190', big: true };
  if (t === 11) return { text: 'Eleven: make a rule', color: '200,160,255', big: true };
  if (t <= 4) return { text: 'Low roll: roller drinks', color: '255,140,120', big: false };
  return { text: 'Pass the dice', color: ICE, big: false };
}

export default class DiceScene {
  static id = 'dice';
  static title = 'Drinking Dice';
  static kind = 'game';

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.cx = this.W / 2;
    this.cy = this.H / 2;
    this.tx = this.cx - TRAY.w / 2;
    this.ty = this.cy - TRAY.h / 2;
    this.bg = this._makeBg();
    this.fx = new Sparkles();
    this.fall = new Snowfall(this.W, this.H, 60);
    this.motes = new Motes(this.W, this.H, 40);
    this.sprIce = glowSprite(ICE);
    this.sprGold = glowSprite(GOLD);
    this.target = new PressTarget(rectHit(this.tx - 20, this.ty - 20, TRAY.w + 40, TRAY.h + 40), 0.6);
    this.time = 0;
    this.reset();
  }

  reset() {
    this.dice = [
      this._die(this.cx - 130, this.cy, 3),
      this._die(this.cx + 130, this.cy, 4),
    ];
    this.dice[0].rot = -0.15;
    this.dice[1].rot = 0.2;
    this.state = 'idle'; // idle | rolling | result
    this.result = null;
    this.resultT = 0;
    this.rolls = 0;
  }

  _die(x, y, face) {
    return { x, y, z: 0, vx: 0, vy: 0, vz: 0, rot: 0, vr: 0, face, flick: 0, tumble: 0, settled: true };
  }

  // ---------------------------------------------------------------------------------- roll

  roll(from) {
    this.state = 'rolling';
    this.result = null;
    // Throw from the end of the tray nearest the touch, toward the other end.
    const side = from && from.x > this.cx ? 1 : -1;
    this.dice.forEach((d, i) => {
      d.x = this.cx + side * (TRAY.w / 2 - 110);
      d.y = this.cy + (i ? 70 : -70) + rand(-30, 30);
      d.vx = -side * rand(1300, 1900);
      d.vy = rand(-500, 500);
      d.z = rand(60, 110);
      d.vz = rand(250, 450);
      d.vr = rand(-14, 14);
      d.settled = false;
      d.flick = 0;
    });
    this.fx.burst(this.dice[0].x, this.cy, { count: 40, color: ICE, speed: 380, size: 22 });
  }

  update(dt, field) {
    this.time += dt;
    this.target.enabled = this.state === 'idle' || (this.state === 'result' && this.resultT > 0.9);
    if (this.target.update(dt, field, this.W, this.H)) this.roll(this.target.where);

    if (this.state === 'rolling') {
      const sub = 3, h = dt / sub;
      for (let s = 0; s < sub; s++) this._step(h);
      if (this.dice.every((d) => d.settled)) this._finish();
    }
    for (const d of this.dice) d.flick = Math.max(0, d.flick - dt * 6);
    if (this.state === 'result') this.resultT += dt;
    this.fx.update(dt);
    this.fall.update(dt, this.time);
    this.motes.update(dt);
  }

  _step(dt) {
    const L = this.tx + DIE * 0.6, R = this.tx + TRAY.w - DIE * 0.6;
    const T = this.ty + DIE * 0.6, B = this.ty + TRAY.h - DIE * 0.6;
    for (const d of this.dice) {
      if (d.settled) continue;
      // height: gravity and bounces on the felt
      d.vz -= 2600 * dt;
      d.z += d.vz * dt;
      if (d.z < 0) {
        d.z = 0;
        if (Math.abs(d.vz) > 140) {
          d.vz = -d.vz * 0.45;
          d.vr += rand(-6, 6);
          d.face = 1 + Math.floor(Math.random() * 6);
          d.flick = 1;
          this.fx.burst(d.x, d.y, { count: 6, color: '255,255,255', speed: 150, size: 12, life: 0.4 });
        } else d.vz = 0;
      }
      const onFelt = d.z < 1;
      const fr = onFelt ? 2.6 : 0.25;
      d.vx *= 1 - fr * dt;
      d.vy *= 1 - fr * dt;
      d.vr *= 1 - (onFelt ? 3.5 : 0.3) * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.rot += d.vr * dt;
      // rails
      if (d.x < L) { d.x = L; d.vx = Math.abs(d.vx) * 0.6; d.vr += d.vy * 0.004; this._thud(d); }
      if (d.x > R) { d.x = R; d.vx = -Math.abs(d.vx) * 0.6; d.vr -= d.vy * 0.004; this._thud(d); }
      if (d.y < T) { d.y = T; d.vy = Math.abs(d.vy) * 0.6; d.vr -= d.vx * 0.004; this._thud(d); }
      if (d.y > B) { d.y = B; d.vy = -Math.abs(d.vy) * 0.6; d.vr += d.vx * 0.004; this._thud(d); }
      // tumbling: faces flicker while it rolls fast along the felt
      const sp = Math.hypot(d.vx, d.vy);
      d.tumble += sp * dt;
      if (d.tumble > DIE * 0.9) { d.tumble = 0; d.face = 1 + Math.floor(Math.random() * 6); d.flick = 1; }
      if (sp < 25 && d.z === 0 && d.vz === 0 && Math.abs(d.vr) < 0.6) {
        d.settled = true;
        d.vx = d.vy = d.vr = 0;
        d.face = 1 + Math.floor(Math.random() * 6);
        d.flick = 1;
      }
    }
    // dice knock into each other
    const [a, b] = this.dice;
    const dx = b.x - a.x, dy = b.y - a.y, dist = Math.hypot(dx, dy), min = DIE * 1.15;
    if (dist < min && dist > 0.01) {
      const nx = dx / dist, ny = dy / dist, push = (min - dist) / 2;
      a.x -= nx * push; a.y -= ny * push;
      b.x += nx * push; b.y += ny * push;
      const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (rel < 0) {
        const j = -rel * 0.9;
        a.vx -= nx * j; a.vy -= ny * j;
        b.vx += nx * j; b.vy += ny * j;
        a.vr += rand(-4, 4); b.vr += rand(-4, 4);
        a.settled = b.settled = false;
      }
    }
  }

  _thud(d) {
    if (Math.hypot(d.vx, d.vy) > 300) this.fx.burst(d.x, d.y, { count: 5, color: GOLD, speed: 160, size: 12, life: 0.35 });
  }

  _finish() {
    this.state = 'result';
    this.resultT = 0;
    this.rolls++;
    const [a, b] = this.dice.map((d) => d.face);
    this.result = { a, b, total: a + b, ...ruleFor(a, b) };
    for (const d of this.dice) this.fx.ring(d.x, d.y, { color: this.result.color, radius: 150, life: 0.6, width: 8 });
    if (this.result.big) {
      this.fx.burst(this.cx, this.cy, { count: 120, color: this.result.color, speed: 650, size: 28, life: 1.4 });
      this.fx.burst(this.cx, this.cy, { count: 60, color: '255,255,255', speed: 450, size: 20 });
      this.fx.ring(this.cx, this.cy, { color: this.result.color, radius: 700, width: 16, life: 1.2 });
    } else {
      this.fx.burst(this.cx, this.cy, { count: 40, color: this.result.color, speed: 400, size: 20 });
    }
  }

  onEvent(name) {
    if (name === 'bounce' && this.state !== 'rolling') this.roll(null);
  }

  // ------------------------------------------------------------------------------ rendering

  _makeBg() {
    const c = makeWinterBackdrop(this.W, this.H, { hue: 'green', flakes: 18 });
    const g = c.getContext('2d');
    for (const [x, y, r] of [[170, 200, 85], [300, 760, 70], [1750, 230, 80], [1620, 780, 72], [120, 520, 50], [1820, 560, 55]]) drawPine(g, x, y, r);
    // tray: wooden rail + deep green felt
    const { tx, ty } = this;
    g.save();
    g.shadowColor = 'rgba(0,0,0,0.6)';
    g.shadowBlur = 40;
    roundRect(g, tx - 34, ty - 34, TRAY.w + 68, TRAY.h + 68, 50);
    const wood = g.createLinearGradient(0, ty - 34, 0, ty + TRAY.h + 34);
    wood.addColorStop(0, '#7a4a22');
    wood.addColorStop(0.5, '#4a2a10');
    wood.addColorStop(1, '#6b3d18');
    g.fillStyle = wood;
    g.fill();
    g.restore();
    g.strokeStyle = `rgba(${GOLD},0.9)`;
    g.lineWidth = 4;
    roundRect(g, tx - 34, ty - 34, TRAY.w + 68, TRAY.h + 68, 50);
    g.stroke();
    roundRect(g, tx, ty, TRAY.w, TRAY.h, 26);
    const felt = g.createRadialGradient(this.cx, this.cy, 40, this.cx, this.cy, TRAY.w * 0.6);
    felt.addColorStop(0, '#1d7a4c');
    felt.addColorStop(1, '#0a3a22');
    g.fillStyle = felt;
    g.fill();
    // felt texture and inner shadow
    g.save();
    g.clip();
    for (let k = 0; k < 2500; k++) {
      g.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},0.05)`;
      g.fillRect(tx + Math.random() * TRAY.w, ty + Math.random() * TRAY.h, 2, 2);
    }
    g.strokeStyle = 'rgba(0,0,0,0.5)';
    g.lineWidth = 30;
    g.shadowColor = 'rgba(0,0,0,0.8)';
    g.shadowBlur = 30;
    roundRect(g, tx - 15, ty - 15, TRAY.w + 30, TRAY.h + 30, 36);
    g.stroke();
    g.restore();
    // gold inlay line on the felt
    g.strokeStyle = 'rgba(255,215,140,0.35)';
    g.lineWidth = 3;
    g.setLineDash([16, 12]);
    roundRect(g, tx + 24, ty + 24, TRAY.w - 48, TRAY.h - 48, 18);
    g.stroke();
    g.setLineDash([]);
    return c;
  }

  renderDie(ctx, d) {
    const s = DIE * (1 + d.z / 600);
    const h = s / 2, r = s * 0.2;
    // shadow on the felt, offset more the higher the die is
    ctx.save();
    ctx.translate(d.x + 10 + d.z * 0.35, d.y + 14 + d.z * 0.5);
    ctx.rotate(d.rot);
    ctx.fillStyle = `rgba(0,0,0,${0.45 - Math.min(0.25, d.z / 600)})`;
    roundRect(ctx, -h, -h, s, s, r);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(d.x, d.y);
    ctx.rotate(d.rot);
    // body: side bevel (darker) then the top face
    roundRect(ctx, -h, -h, s, s, r);
    const side = ctx.createLinearGradient(-h, -h, h, h);
    side.addColorStop(0, '#ff5a5a');
    side.addColorStop(1, '#5a0008');
    ctx.fillStyle = side;
    ctx.fill();
    const inset = s * 0.07;
    roundRect(ctx, -h + inset, -h + inset, s - inset * 2, s - inset * 2, r * 0.75);
    const top = ctx.createRadialGradient(-h * 0.35, -h * 0.4, s * 0.05, 0, 0, s * 0.75);
    top.addColorStop(0, '#ff6b6b');
    top.addColorStop(0.55, '#d01a24');
    top.addColorStop(1, '#8a0612');
    ctx.fillStyle = top;
    ctx.fill();
    // glossy highlight
    ctx.save();
    ctx.clip();
    ctx.globalAlpha = 0.35;
    const gl = ctx.createLinearGradient(-h, -h, 0, 0);
    gl.addColorStop(0, '#ffffff');
    gl.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gl;
    ctx.beginPath();
    ctx.ellipse(-h * 0.3, -h * 0.45, s * 0.42, s * 0.2, -0.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // pips: inset (dark rim lower-right, white fill)
    const pr = s * 0.085, off = s * 0.26;
    for (const [px, py] of PIPS[d.face]) {
      const x = px * off, y = py * off;
      ctx.fillStyle = 'rgba(60,0,0,0.6)';
      ctx.beginPath();
      ctx.arc(x - 1.5, y - 1.5, pr * 1.08, 0, Math.PI * 2);
      ctx.fill();
      const pg = ctx.createRadialGradient(x + pr * 0.3, y + pr * 0.3, pr * 0.1, x, y, pr);
      pg.addColorStop(0, '#ffffff');
      pg.addColorStop(1, '#d9dde6');
      ctx.fillStyle = pg;
      ctx.beginPath();
      ctx.arc(x, y, pr, 0, Math.PI * 2);
      ctx.fill();
    }
    // flicker flash when a face changes
    if (d.flick > 0) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = d.flick * 0.25;
      ctx.fillStyle = '#fff';
      roundRect(ctx, -h, -h, s, s, r);
      ctx.fill();
    }
    ctx.restore();
  }

  render(ctx) {
    ctx.drawImage(this.bg, 0, 0);
    this.motes.render(ctx, this.sprIce, this.sprGold, 0.7);
    const { cx, cy } = this;
    const res = this.state === 'result' ? this.result : null;

    // tray glow when ready / touched
    const ready = this.state !== 'rolling';
    const p = 0.5 + 0.5 * Math.sin(this.time * 2.4);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const col = res ? res.color : ICE;
    ctx.strokeStyle = `rgba(${col},${ready ? 0.35 + p * 0.3 + this.target.hot * 0.35 : 0.15})`;
    ctx.shadowColor = `rgba(${col},1)`;
    ctx.shadowBlur = 30;
    ctx.lineWidth = 5;
    roundRect(ctx, this.tx - 44, this.ty - 44, TRAY.w + 88, TRAY.h + 88, 58);
    ctx.stroke();
    ctx.restore();

    if (res) {
      // halo on the felt under the settled dice
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.35 + p * 0.25;
      for (const d of this.dice) ctx.drawImage(glowSprite(res.color, 128), d.x - 170, d.y - 170, 340, 340);
      ctx.restore();
    }
    const sorted = this.dice.slice().sort((a, b) => a.z - b.z);
    for (const d of sorted) this.renderDie(ctx, d);
    this.fx.render(ctx);
    this.fall.render(ctx, 0.4);

    // Announcements, readable from both sides (above and below the tray).
    if (res) {
      const k = easeOutBack(clamp(this.resultT / 0.45, 0, 1));
      bothSides(ctx, cx, cy, 300, (g) => {
        g.scale(k, k);
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.font = "bold 46px Georgia, 'Times New Roman', serif";
        g.fillStyle = '#fff';
        g.shadowColor = 'rgba(0,0,0,0.9)';
        g.shadowBlur = 12;
        g.fillText(`${res.a} + ${res.b} = ${res.total}`, 0, -10);
        g.font = `bold ${res.big ? 62 : 54}px system-ui, sans-serif`;
        g.fillStyle = `rgb(${res.color})`;
        g.shadowColor = `rgba(${res.color},1)`;
        g.shadowBlur = 26;
        g.fillText(res.text, 0, 58);
      });
      if (this.resultT > 1.2) {
        ctx.save();
        ctx.globalAlpha = clamp((this.resultT - 1.2) * 2, 0, 1) * (0.55 + p * 0.45);
        bothSides(ctx, cx, cy, 418, (g) => {
          g.font = '600 26px system-ui, sans-serif';
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillStyle = `rgba(${ICE},0.95)`;
          g.fillText('touch the tray to roll again', 0, 0);
        });
        ctx.restore();
      }
    } else if (this.state === 'idle') {
      ctx.save();
      ctx.globalAlpha = 0.7 + p * 0.3;
      bothSides(ctx, cx, cy, 320, (g) => {
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.font = "bold 60px Georgia, 'Times New Roman', serif";
        g.fillStyle = `rgb(${GOLD})`;
        g.shadowColor = `rgba(${GOLD},0.9)`;
        g.shadowBlur = 24;
        g.fillText('Drinking Dice', 0, -16);
        g.shadowBlur = 0;
        g.font = '600 30px system-ui, sans-serif';
        g.fillStyle = '#e8f4ff';
        g.fillText('Touch the tray to roll', 0, 42);
      });
      ctx.restore();
    } else {
      bothSides(ctx, cx, cy, 310, (g) => {
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.font = "italic bold 52px Georgia, 'Times New Roman', serif";
        g.fillStyle = `rgba(${ICE},0.9)`;
        g.shadowColor = `rgba(${ICE},0.9)`;
        g.shadowBlur = 20;
        g.fillText('Rolling...', 0, 0);
      });
    }
  }
}
