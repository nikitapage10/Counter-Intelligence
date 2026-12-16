// DRINKING DICE
// Two big glossy red dice on a felt tray in the middle of the island. Touch the tray to roll:
// the dice tumble across it, bouncing off the rails and each other, spinning and flickering
// through faces, then settle. The total and the rule are announced to both sides:
//   doubles -> hand out the total in sips, 7 -> everyone drinks, 11 -> make a rule,
//   snake eyes -> you drink 2, total <= 4 -> you drink, otherwise pass the dice.
// Two states: a hand HOVERING over the tray makes the dice rattle in place (as if shaken in a
// cupped hand) with an arrow showing which way they will be thrown; TOUCHING throws them.
// Hybrid look: the felt tray sits on a photo-real dark wood bar top under a warm smoky veil.

import { sfx } from '../sfx.js';
import { Sparkles, glowSprite, clamp, rand } from '../fx.js';
import { PressTarget, rectHit, bothSides, roundRect, shade, Motes, easeOutBack, ICE, GOLD, aimLine } from './party-common.js';
import { Hands } from './hands.js';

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
  static touchFx = 'touch'; // touch FX layer: trails + ripples, no cup glow (cups / table are game pieces)
  static title = 'Drinking Dice';
  static kind = 'game';
  static backdrop = { image: 'bg-bar.jpg', fx: 'still', dim: 0.75, snow: 0.18, vignette: 0.45, veil: 0.3, atmos: [0.22, 0.13, 0.06], edgeFrost: 0.4 };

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
    this.motes = new Motes(this.W, this.H, 40);
    this.sprIce = glowSprite(ICE);
    this.sprGold = glowSprite(GOLD);
    this.target = new PressTarget(rectHit(this.tx - 20, this.ty - 20, TRAY.w + 40, TRAY.h + 40), 0.6);
    this.hands = new Hands();
    this.aimSide = 1;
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
    this.app.backdrop?.splash(this.dice[0].x / this.W, 0.5, 0.7, 1.2);
    sfx.play('dice', { x: this.dice[0].x / this.W });
  }

  update(dt, field) {
    this.time += dt;
    this.hands.update(dt, field, this.W, this.H);
    const hh = this.hands.list.find((h) => h.state === 'hover' && this.target.hit(h.x, h.y));
    if (hh) this.aimSide = hh.x > this.cx ? 1 : -1;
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
          sfx.play('dice', { x: d.x / this.W, vol: Math.min(0.8, Math.abs(d.vz) / 600), pitch: rand(0.9, 1.2) });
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
    if (Math.hypot(d.vx, d.vy) > 300) {
      this.fx.burst(d.x, d.y, { count: 5, color: GOLD, speed: 160, size: 12, life: 0.35 });
      this.app.backdrop?.splash(d.x / this.W, d.y / this.H, 0.3, 0.5);
      sfx.play('clink', { x: d.x / this.W, vol: 0.35, pitch: rand(0.7, 0.9) });
    }
  }

  _finish() {
    this.state = 'result';
    this.resultT = 0;
    this.rolls++;
    const [a, b] = this.dice.map((d) => d.face);
    this.result = { a, b, total: a + b, ...ruleFor(a, b) };
    for (const d of this.dice) this.fx.ring(d.x, d.y, { color: this.result.color, radius: 150, life: 0.6, width: 8 });
    this.app.backdrop?.splash(0.5, 0.5, this.result.big ? 1.8 : 0.8, this.result.big ? 4 : 2);
    sfx.play(this.result.big ? 'win' : 'chime', { vol: this.result.big ? 0.8 : 0.6 });
    if (this.result.text.startsWith('Snake')) sfx.play('buzz', { vol: 0.5 });
    else if (this.result.big) sfx.play('cheer', { vol: 0.6 });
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
    // transparent layer over the photo: dark pools for the tray and the text above/below it
    const c = document.createElement('canvas');
    c.width = this.W;
    c.height = this.H;
    const g = c.getContext('2d');
    shade(g, this.cx, this.cy, TRAY.w + 700, this.H * 1.25, 0.7);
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
    // wood grain + polished bevel on the rail
    g.save();
    roundRect(g, tx - 34, ty - 34, TRAY.w + 68, TRAY.h + 68, 50);
    g.clip();
    for (let k = 0; k < 160; k++) {
      const y = ty - 34 + Math.random() * (TRAY.h + 68);
      g.strokeStyle = `rgba(${Math.random() < 0.5 ? '30,12,2' : '190,120,60'},${rand(0.08, 0.22)})`;
      g.lineWidth = rand(1, 3);
      g.beginPath();
      g.moveTo(tx - 40, y);
      g.bezierCurveTo(tx + TRAY.w * 0.3, y + rand(-8, 8), tx + TRAY.w * 0.7, y + rand(-8, 8), tx + TRAY.w + 40, y + rand(-4, 4));
      g.stroke();
    }
    const bev = g.createLinearGradient(0, ty - 34, 0, ty + TRAY.h + 34);
    bev.addColorStop(0, 'rgba(255,220,170,0.35)');
    bev.addColorStop(0.12, 'rgba(255,220,170,0)');
    bev.addColorStop(0.88, 'rgba(0,0,0,0)');
    bev.addColorStop(1, 'rgba(0,0,0,0.4)');
    g.fillStyle = bev;
    g.fillRect(tx - 34, ty - 34, TRAY.w + 68, TRAY.h + 68);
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

  // A translucent red casino die seen from above: soft contact shadow (sharper as it lands),
  // bevelled rim catching the bar lamps, a glassy top with depth, recessed pips with inner shadow.
  renderDie(ctx, d) {
    const s = DIE * (1 + d.z / 600);
    const h = s / 2, r = s * 0.2;
    const lift = Math.min(1, d.z / 200);
    // contact shadow: blurred, offset more (and fainter) the higher the die is
    ctx.save();
    ctx.translate(d.x + 8 + d.z * 0.35, d.y + 12 + d.z * 0.5);
    ctx.rotate(d.rot);
    ctx.globalAlpha = 0.75 - lift * 0.35;
    const sc = (s * (1.25 + lift * 0.4)) / 128;
    ctx.scale(sc, sc);
    ctx.drawImage(dieShadow(), -64, -64);
    ctx.restore();

    ctx.save();
    ctx.translate(d.x, d.y);
    ctx.rotate(d.rot);
    // light comes from the upper left of the table; counter-rotate it so it stays fixed
    const lx = Math.cos(-d.rot - 2.36), ly = Math.sin(-d.rot - 2.36);
    // body / side bevel
    roundRect(ctx, -h, -h, s, s, r);
    const side = ctx.createLinearGradient(lx * h, ly * h, -lx * h, -ly * h);
    side.addColorStop(0, '#ff8a80');
    side.addColorStop(0.35, '#c4101d');
    side.addColorStop(1, '#3a0006');
    ctx.fillStyle = side;
    ctx.fill();
    // top face: deep translucent red with an inner glow where light passes through
    const inset = s * 0.075;
    roundRect(ctx, -h + inset, -h + inset, s - inset * 2, s - inset * 2, r * 0.7);
    const top = ctx.createRadialGradient(-lx * h * 0.45, -ly * h * 0.45, s * 0.02, 0, 0, s * 0.8);
    top.addColorStop(0, '#ff5a5a');
    top.addColorStop(0.45, '#d4111f');
    top.addColorStop(1, '#7a0410');
    ctx.fillStyle = top;
    ctx.fill();
    ctx.save();
    ctx.clip();
    // light refracted through the body pools on the far side
    const rg = ctx.createRadialGradient(-lx * h * 0.55, -ly * h * 0.55, 0, -lx * h * 0.55, -ly * h * 0.55, s * 0.5);
    rg.addColorStop(0, 'rgba(255,170,150,0.45)');
    rg.addColorStop(1, 'rgba(255,170,150,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(-h, -h, s, s);
    // glossy window reflection (two soft panes) near the light side
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = '#fff';
    ctx.translate(lx * h * 0.42, ly * h * 0.42);
    ctx.rotate(Math.atan2(ly, lx) + Math.PI / 2);
    roundRect(ctx, -s * 0.22, -s * 0.06, s * 0.2, s * 0.09, s * 0.03);
    ctx.fill();
    roundRect(ctx, s * 0.02, -s * 0.06, s * 0.2, s * 0.09, s * 0.03);
    ctx.fill();
    ctx.restore();
    // rim highlight on the lit edges
    roundRect(ctx, -h + 1.5, -h + 1.5, s - 3, s - 3, r);
    const rim = ctx.createLinearGradient(lx * h, ly * h, -lx * h, -ly * h);
    rim.addColorStop(0, 'rgba(255,240,230,0.95)');
    rim.addColorStop(0.4, 'rgba(255,200,190,0.1)');
    rim.addColorStop(1, 'rgba(0,0,0,0.4)');
    ctx.strokeStyle = rim;
    ctx.lineWidth = 2.5;
    ctx.stroke();
    // pips: drilled and painted - dark inner shadow on the lit side, white paint, soft gloss
    const pr = s * 0.085, off = s * 0.26;
    for (const [px, py] of PIPS[d.face]) {
      const x = px * off, y = py * off;
      ctx.fillStyle = 'rgba(50,0,4,0.75)';
      ctx.beginPath();
      ctx.arc(x, y, pr * 1.12, 0, Math.PI * 2);
      ctx.fill();
      const pg = ctx.createRadialGradient(x - lx * pr * 0.5, y - ly * pr * 0.5, pr * 0.1, x, y, pr * 1.05);
      pg.addColorStop(0, '#ffffff');
      pg.addColorStop(0.7, '#e9ecf2');
      pg.addColorStop(1, '#a9adb8');
      ctx.fillStyle = pg;
      ctx.beginPath();
      ctx.arc(x - lx * pr * 0.18, y - ly * pr * 0.18, pr * 0.92, 0, Math.PI * 2);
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
    this.motes.render(ctx, this.sprIce, this.sprGold, 0.5);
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
    // hover: the dice rattle and an arrow shows the throw (from the hand's end to the far end)
    const shake = ready ? this.target.hov : 0;
    if (shake > 0.02) {
      const side = this.aimSide, x0 = cx + side * (TRAY.w / 2 - 40), x1 = cx - side * (TRAY.w / 2 - 40);
      aimLine(ctx, x0, cy, x1, cy, shake * 0.8, { rgb: GOLD, t: this.time, width: 7, head: 34 });
    }
    const sorted = this.dice.slice().sort((a, b) => a.z - b.z);
    for (const d of sorted) {
      if (shake > 0.02) {
        const k = d === this.dice[0] ? 0 : 2.1, t = this.time;
        const save = [d.x, d.y, d.z, d.rot];
        d.x += Math.sin(t * 31 + k) * 7 * shake;
        d.y += Math.cos(t * 27 + k) * 6 * shake;
        d.z = (d.z || 0) + Math.abs(Math.sin(t * 15 + k)) * 16 * shake;
        d.rot += Math.sin(t * 23 + k) * 0.12 * shake;
        this.renderDie(ctx, d);
        [d.x, d.y, d.z, d.rot] = save;
      } else this.renderDie(ctx, d);
    }
    this.fx.render(ctx);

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

// Soft square contact shadow for the dice (pre-blurred once).
let shadowSprite = null;
function dieShadow() {
  if (shadowSprite) return shadowSprite;
  shadowSprite = document.createElement('canvas');
  shadowSprite.width = shadowSprite.height = 128;
  const g = shadowSprite.getContext('2d');
  g.filter = 'blur(9px)';
  g.fillStyle = 'rgba(0,0,0,0.9)';
  roundRect(g, 26, 26, 76, 76, 16);
  g.fill();
  return shadowSprite;
}
