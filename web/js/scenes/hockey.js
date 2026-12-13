// SNOW HOCKEY
// Air hockey on a glowing ice rink. LEFT team defends the goal at the left short end, RIGHT team
// the right one. Every hand (touching OR hovering) is a round paddle; hand speed is estimated by
// matching blobs frame to frame, so a moving hand whacks the puck. First to 7 wins.

import { Sparkles, Snowfall, glowSprite, textBothSides, clamp, rand, makeNoise } from '../fx.js';
import { TEAMS, font, Confetti, TapAnywhere, popText, dim } from './games-common.js';

const WIN = 7;
const PUCK_R = 34;
const PADDLE_R = 70;
const MAX_SPEED = 1600;
const BORDER = 26; // rink boards thickness

export default class HockeyScene {
  static id = 'hockey';
  static title = 'Snow Hockey';
  static kind = 'game';

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.mouth = this.H * 0.4; // goal mouth height (40% of the table width)
    this.rink = this._makeRink();
    this.fx = new Sparkles();
    this.confetti = new Confetti();
    this.snow = new Snowfall(this.W, this.H, 50);
    this.tap = new TapAnywhere(0.6);
    this.time = 0;
    this.paddles = [];
    this.reset();
  }

  reset() {
    this.score = [0, 0];
    this.state = 'play'; // 'play' | 'goal' | 'won'
    this.stateT = 0;
    this.flash = null;
    this.winner = -1;
    this._resetPuck();
  }

  _resetPuck() {
    this.puck = { x: this.W / 2, y: this.H / 2, vx: 0, vy: 0, still: 0, spin: 0 };
    this.trail = [];
    this.appear = 0;
  }

  // ------------------------------------------------------------------------------ rink art

  _makeRink() {
    const { W, H } = this;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');
    // ice body
    const grd = g.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, W * 0.6);
    grd.addColorStop(0, '#3b6f9c');
    grd.addColorStop(0.6, '#24507a');
    grd.addColorStop(1, '#122c4b');
    g.fillStyle = grd;
    g.fillRect(0, 0, W, H);
    // quarter-res frosty texture + skate scratches
    const s = 4, w = W / s, h = Math.ceil(H / s);
    const t = document.createElement('canvas');
    t.width = w;
    t.height = h;
    const tg = t.getContext('2d');
    const img = tg.createImageData(w, h);
    const n = makeNoise(5);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = n(x / 40, y / 40, 4);
      const o = (y * w + x) * 4;
      img.data[o] = 200; img.data[o + 1] = 230; img.data[o + 2] = 255;
      img.data[o + 3] = clamp((v - 0.35) * 120, 0, 60);
    }
    tg.putImageData(img, 0, 0);
    g.drawImage(t, 0, 0, W, H);
    g.strokeStyle = 'rgba(220,240,255,0.12)';
    g.lineWidth = 1.5;
    for (let k = 0; k < 90; k++) {
      const x = rand(0, W), y = rand(0, H), a = rand(0, 6.28), L = rand(60, 260), bend = rand(-0.4, 0.4);
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + Math.cos(a + bend) * L / 2, y + Math.sin(a + bend) * L / 2, x + Math.cos(a) * L, y + Math.sin(a) * L);
      g.stroke();
    }

    const glowLine = (color, width, blur, fn) => {
      g.save();
      g.strokeStyle = color;
      g.lineWidth = width;
      g.shadowColor = color;
      g.shadowBlur = blur;
      g.beginPath();
      fn();
      g.stroke();
      g.restore();
    };
    const red = 'rgba(255,60,80,0.9)', blue = 'rgba(80,150,255,0.95)';
    // centre red line (dashed like a real rink's) and blue lines
    g.save();
    g.setLineDash([34, 14]);
    glowLine(red, 14, 20, () => { g.moveTo(W / 2, 0); g.lineTo(W / 2, H); });
    g.restore();
    for (const x of [W * 0.33, W * 0.67]) glowLine(blue, 18, 24, () => { g.moveTo(x, 0); g.lineTo(x, H); });
    // goal lines
    for (const x of [W * 0.06, W * 0.94]) glowLine(red, 5, 10, () => { g.moveTo(x, BORDER); g.lineTo(x, H - BORDER); });
    // face-off circles
    glowLine(blue, 7, 16, () => g.arc(W / 2, H / 2, 160, 0, Math.PI * 2));
    g.fillStyle = blue;
    g.beginPath(); g.arc(W / 2, H / 2, 14, 0, Math.PI * 2); g.fill();
    for (const x of [W * 0.17, W * 0.83]) for (const y of [H * 0.27, H * 0.73]) {
      glowLine(red, 6, 14, () => g.arc(x, y, 118, 0, Math.PI * 2));
      g.fillStyle = red;
      g.beginPath(); g.arc(x, y, 16, 0, Math.PI * 2); g.fill();
      // hash marks
      glowLine(red, 5, 0, () => {
        for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
          g.moveTo(x + sx * 30, y + sy * 118); g.lineTo(x + sx * 30, y + sy * 145);
        }
      });
    }
    for (const x of [W * 0.39, W * 0.61]) for (const y of [H * 0.27, H * 0.73]) {
      g.fillStyle = red;
      g.beginPath(); g.arc(x, y, 12, 0, Math.PI * 2); g.fill();
    }
    // goal creases (team coloured half discs)
    TEAMS.forEach((team, i) => {
      const x = i === 0 ? W * 0.06 : W * 0.94, dir = i === 0 ? 1 : -1;
      g.save();
      g.fillStyle = `rgba(${team.rgb},0.18)`;
      g.beginPath();
      g.arc(x, H / 2, this.mouth * 0.5, -Math.PI / 2, Math.PI / 2, dir < 0);
      g.fill();
      g.restore();
      glowLine(`rgba(${team.rgb},0.9)`, 6, 14, () => g.arc(x, H / 2, this.mouth * 0.5, -Math.PI / 2, Math.PI / 2, dir < 0));
    });
    // centre-ice snowflake logo
    g.save();
    g.translate(W / 2, H / 2);
    g.strokeStyle = 'rgba(200,235,255,0.35)';
    g.lineWidth = 8;
    g.lineCap = 'round';
    for (let k = 0; k < 6; k++) {
      g.rotate(Math.PI / 3);
      g.beginPath();
      g.moveTo(0, 0); g.lineTo(0, -110);
      g.moveTo(0, -60); g.lineTo(-26, -86); g.moveTo(0, -60); g.lineTo(26, -86);
      g.stroke();
    }
    g.restore();
    // boards: a rounded glowing border with snow banks outside
    g.save();
    g.fillStyle = '#b9cfe6';
    g.beginPath();
    g.rect(0, 0, W, H);
    rr(g, BORDER, BORDER, W - BORDER * 2, H - BORDER * 2, 120);
    g.fill('evenodd');
    g.restore();
    g.save();
    rr(g, BORDER, BORDER, W - BORDER * 2, H - BORDER * 2, 120);
    g.strokeStyle = 'rgba(170,220,255,1)';
    g.lineWidth = 6;
    g.shadowColor = '#9fd8ff';
    g.shadowBlur = 30;
    g.stroke();
    g.restore();
    // goal mouths: cut through the boards
    TEAMS.forEach((team, i) => {
      const x = i === 0 ? 0 : W - BORDER - 10;
      g.fillStyle = '#05070c';
      g.fillRect(x, H / 2 - this.mouth / 2, BORDER + 10, this.mouth);
    });
    return c;
  }

  // ------------------------------------------------------------------------------ update

  // Paddles: touches + hovers, matched to last frame's paddles to estimate hand velocity.
  _updatePaddles(dt, field) {
    const { W, H } = this;
    const blobs = [...field.touches.map((b) => ({ b, touch: true })), ...field.hovers.map((b) => ({ b, touch: false }))];
    const prev = this.paddles;
    const used = new Set();
    const next = [];
    for (const { b, touch } of blobs) {
      const x = b.x * W, y = b.y * H;
      // a hover blob that overlaps a touch blob is the same hand
      if (!touch && next.some((p) => p.touch && Math.hypot(p.x - x, p.y - y) < PADDLE_R * 1.5)) continue;
      let best = null, bd = 260;
      for (const p of prev) {
        if (used.has(p)) continue;
        const d = Math.hypot(p.x - x, p.y - y);
        if (d < bd) { bd = d; best = p; }
      }
      let vx = 0, vy = 0, px = x, py = y, age = 0;
      if (best) {
        used.add(best);
        const ivx = (x - best.x) / Math.max(dt, 1 / 120), ivy = (y - best.y) / Math.max(dt, 1 / 120);
        vx = best.vx + (ivx - best.vx) * 0.6;
        vy = best.vy + (ivy - best.vy) * 0.6;
        const sp = Math.hypot(vx, vy);
        if (sp > 3000) { vx *= 3000 / sp; vy *= 3000 / sp; }
        px = best.x; py = best.y;
        age = best.age + dt;
      }
      next.push({ x, y, px, py, vx, vy, touch, age });
    }
    this.paddles = next;
  }

  update(dt, field) {
    this.time += dt;
    this.stateT += dt;
    this._updatePaddles(dt, field);
    this.fx.update(dt);
    this.confetti.update(dt);
    this.snow.update(dt, this.time);
    const tapped = this.tap.update(dt, field);

    if (this.state === 'play') this._physics(dt);
    else if (this.state === 'goal') {
      this._physics(dt, true);
      if (this.stateT > 1.5) {
        this.state = 'play';
        this.stateT = 0;
        this._resetPuck();
        this.fx.ring(this.W / 2, this.H / 2, { radius: 200, color: '200,240,255' });
      }
    } else if (this.state === 'won') {
      if (this.stateT < 6 && Math.random() < dt * 2.5) this.confetti.burst(rand(0.1, 0.9) * this.W, rand(0.15, 0.85) * this.H, 40, 600);
      if (this.stateT > 2.5 && tapped) this.reset();
    }
    this.appear = Math.min(1, this.appear + dt * 2);
    if (this.flash) this.flash.t += dt;
  }

  _physics(dt, ghost = false) {
    const p = this.puck, { W, H } = this;
    const top = BORDER + PUCK_R, bot = H - BORDER - PUCK_R;
    const left = BORDER + PUCK_R, right = W - BORDER - PUCK_R;
    const my0 = H / 2 - this.mouth / 2, my1 = H / 2 + this.mouth / 2;
    const steps = 6, h = dt / steps;
    for (let s = 1; s <= steps; s++) {
      const f = s / steps;
      p.x += p.vx * h;
      p.y += p.vy * h;
      // paddles (positions interpolated across the frame so fast hands don't tunnel through)
      if (!ghost) for (const pd of this.paddles) {
        const x = pd.px + (pd.x - pd.px) * f, y = pd.py + (pd.y - pd.py) * f;
        const dx = p.x - x, dy = p.y - y, d = Math.hypot(dx, dy), min = PADDLE_R + PUCK_R;
        if (d < min) {
          // dead-centre hit (hand put straight down on the puck): pop it out sideways
          const nx = d > 0.001 ? dx / d : 0, ny = d > 0.001 ? dy / d : (p.y < this.H / 2 ? -1 : 1);
          p.x = x + nx * min;
          p.y = y + ny * min;
          const rvx = p.vx - pd.vx, rvy = p.vy - pd.vy;
          const vn = rvx * nx + rvy * ny;
          if (vn < 0) {
            p.vx -= 1.85 * vn * nx;
            p.vy -= 1.85 * vn * ny;
            const hit = -vn;
            p.spin += (rvx * ny - rvy * nx) * 0.004;
            if (hit > 250) {
              this.fx.burst(p.x - nx * PUCK_R, p.y - ny * PUCK_R, { count: Math.min(30, hit / 50), color: '200,240,255', speed: hit * 0.35, life: 0.5, size: 22 });
              if (hit > 900) this.fx.ring(p.x, p.y, { radius: 110, life: 0.4, width: 6 });
            }
          }
        }
      }
      // boards
      const inMouth = p.y > my0 + PUCK_R * 0.5 && p.y < my1 - PUCK_R * 0.5;
      if (p.y < top) { p.y = top; this._bounce('y', 1); }
      if (p.y > bot) { p.y = bot; this._bounce('y', -1); }
      if (!inMouth) {
        if (p.x < left) { p.x = left; this._bounce('x', 1); }
        if (p.x > right) { p.x = right; this._bounce('x', -1); }
      }
      // goal posts
      for (const gx of [BORDER, W - BORDER]) for (const gy of [my0, my1]) {
        const dx = p.x - gx, dy = p.y - gy, d = Math.hypot(dx, dy);
        if (d < PUCK_R && d > 0.001) {
          const nx = dx / d, ny = dy / d, vn = p.vx * nx + p.vy * ny;
          p.x = gx + nx * PUCK_R; p.y = gy + ny * PUCK_R;
          if (vn < 0) { p.vx -= 1.8 * vn * nx; p.vy -= 1.8 * vn * ny; this._sparkle(gx, gy, -vn); }
        }
      }
      if (!ghost && this.state === 'play') {
        if (p.x < -PUCK_R * 0.2) return this._goal(1);
        if (p.x > W + PUCK_R * 0.2) return this._goal(0);
      }
      if (ghost) { p.x = clamp(p.x, -PUCK_R * 3, W + PUCK_R * 3); }
    }
    // friction, speed cap, spin decay
    const fr = Math.exp(-0.45 * dt);
    p.vx *= fr; p.vy *= fr;
    p.spin *= Math.exp(-1.5 * dt);
    const sp = Math.hypot(p.vx, p.vy);
    if (sp > MAX_SPEED) { p.vx *= MAX_SPEED / sp; p.vy *= MAX_SPEED / sp; }
    // idle nudge
    if (!ghost) {
      p.still = sp < 40 ? p.still + dt : 0;
      if (p.still > 6) {
        p.still = 0;
        const dx = W / 2 - p.x, dy = H / 2 - p.y, d = Math.hypot(dx, dy);
        if (d > 60) { p.vx = (dx / d) * 380; p.vy = (dy / d) * 380; }
        else { const a = rand(0, 6.28); p.vx = Math.cos(a) * 300; p.vy = Math.sin(a) * 300; }
        this.fx.ring(p.x, p.y, { radius: 120, color: '255,240,180', life: 0.6, width: 6 });
      }
    }
    // trail
    this.trail.push({ x: p.x, y: p.y, s: sp });
    if (this.trail.length > 16) this.trail.shift();
  }

  _bounce(axis, dir) {
    const p = this.puck;
    const v = axis === 'x' ? p.vx : p.vy;
    if (v * dir >= 0) return;
    if (axis === 'x') p.vx = -p.vx * 0.88; else p.vy = -p.vy * 0.88;
    this._sparkle(p.x - (axis === 'x' ? dir * PUCK_R : 0), p.y - (axis === 'y' ? dir * PUCK_R : 0), Math.abs(v));
  }

  _sparkle(x, y, speed) {
    if (speed < 120) return;
    this.fx.burst(x, y, { count: Math.min(26, 4 + speed / 60), color: '210,240,255', speed: 120 + speed * 0.25, life: 0.6, size: 20 });
  }

  _goal(team) {
    this.score[team]++;
    this.state = 'goal';
    this.stateT = 0;
    const { W, H } = this;
    const gx = team === 1 ? 0 : W;
    this.flash = { team, t: 0 };
    const rgb = TEAMS[team].rgb;
    this.fx.burst(gx, H / 2, { count: 120, color: rgb, speed: 900, life: 1.4, size: 30 });
    this.fx.burst(gx, H / 2, { count: 60, color: '255,255,255', speed: 600, life: 1.1, size: 22 });
    this.fx.ring(gx, H / 2, { radius: 600, color: rgb, life: 1.1, width: 18 });
    this.fx.ring(gx, H / 2, { radius: 380, color: '255,255,255', life: 0.8, width: 10 });
    this.confetti.burst(gx, H / 2, 120, 1100);
    if (this.score[team] >= WIN) {
      this.state = 'won';
      this.winner = team;
      this.confetti.burst(W / 2, H / 2, 300, 1300);
    }
  }

  // ------------------------------------------------------------------------------ render

  render(ctx) {
    const { W, H } = this;
    const t = this.time;
    ctx.drawImage(this.rink, 0, 0);
    this._drawGoals(ctx);
    this._drawScores(ctx);

    // horn flash: pulsing team-coloured wash
    if (this.flash && this.flash.t < 1.6) {
      const k = this.flash.t;
      const a = Math.max(0, 1 - k / 1.6) * (0.35 + 0.25 * Math.sign(Math.sin(k * 22)));
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(${TEAMS[this.flash.team].rgb},${a * 0.6})`;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }

    this.snow.render(ctx, 0.5);
    this._drawPaddles(ctx);
    if (this.state === 'play' || (this.state === 'goal' && this.stateT < 0.25)) this._drawPuck(ctx);
    this.fx.render(ctx);
    this.confetti.render(ctx);

    if (this.state === 'goal') {
      const team = this.flash.team;
      popText(ctx, 'GOAL!', W / 2, H / 2, 200, clamp(this.stateT / 1.5, 0, 1), 200, { color: '#fff', glow: TEAMS[team].hex });
      popText(ctx, `${TEAMS[team].name} TEAM SCORES`, W / 2, H / 2, 70, clamp(this.stateT / 1.5, 0, 1), 54, { color: '#fff', glow: TEAMS[team].hex });
    } else if (this.state === 'won') {
      dim(ctx, W, H, Math.min(0.55, this.stateT));
      this.confetti.render(ctx);
      const team = TEAMS[this.winner];
      const s = 1 + 0.04 * Math.sin(t * 5);
      ctx.save();
      ctx.translate(W / 2, H / 2);
      ctx.scale(s, s);
      textBothSides(ctx, `${team.name} TEAM WINS!`, 0, 0, 190, { font: font(130), color: '#fff', glow: team.hex });
      ctx.restore();
      textBothSides(ctx, `${this.score[0]}  –  ${this.score[1]}`, W / 2, H / 2, 70, { font: font(80), color: '#ffe9a8', glow: '#ffb84d' });
      if (this.stateT > 2.5) {
        ctx.save();
        ctx.globalAlpha = 0.6 + 0.4 * Math.sin(t * 4);
        textBothSides(ctx, 'touch the ice for a new game', W / 2, H / 2, 380, { font: font(44, 700), color: '#cfeaff', glow: '#7fc8ff' });
        ctx.restore();
      }
    }
  }

  _drawGoals(ctx) {
    const { W, H } = this;
    const pulse = 0.6 + 0.4 * Math.sin(this.time * 3);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    TEAMS.forEach((team, i) => {
      const x = i === 0 ? 0 : W;
      const hit = this.flash && this.flash.team !== i && this.flash.t < 1.5 ? 1 - this.flash.t / 1.5 : 0;
      // glowing goal mouth: a soft stretched glow plus a bright bar
      ctx.globalAlpha = 0.6 * pulse + hit;
      const gw = 420 + hit * 400;
      ctx.drawImage(glowSprite(team.rgb, 128), x - gw / 2, H / 2 - this.mouth * 0.75, gw, this.mouth * 1.5);
      ctx.globalAlpha = 1;
      ctx.fillStyle = `rgba(${team.rgb},0.95)`;
      ctx.shadowColor = team.hex;
      ctx.shadowBlur = 30;
      ctx.fillRect(i === 0 ? 2 : W - 14, H / 2 - this.mouth / 2, 12, this.mouth);
      ctx.shadowBlur = 0;
      // posts
      for (const y of [H / 2 - this.mouth / 2, H / 2 + this.mouth / 2]) {
        ctx.drawImage(glowSprite('255,255,255', 64), (i === 0 ? BORDER : W - BORDER) - 30, y - 30, 60, 60);
      }
    });
    ctx.restore();
  }

  _drawScores(ctx) {
    const { W, H } = this;
    TEAMS.forEach((team, i) => {
      const x = W / 2 + (i === 0 ? -150 : 150);
      const bump = this.flash && this.flash.team === i ? Math.max(0, 1 - this.flash.t) : 0;
      ctx.save();
      ctx.globalAlpha = 0.85;
      textBothSides(ctx, String(this.score[i]), x, H / 2, H * 0.36, { font: font(130 + bump * 60), color: team.hex, glow: team.hex });
      ctx.restore();
    });
    textBothSides(ctx, `FIRST TO ${WIN}`, W / 2, H / 2, H * 0.36, { font: font(26, 700), color: 'rgba(220,240,255,0.7)' });
  }

  _drawPaddles(ctx) {
    ctx.save();
    for (const pd of this.paddles) {
      const team = TEAMS[pd.x < this.W / 2 ? 0 : 1];
      const sp = Math.hypot(pd.vx, pd.vy);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = pd.touch ? 0.55 : 0.3;
      const g = PADDLE_R * 3 + Math.min(80, sp * 0.04);
      ctx.drawImage(glowSprite(team.rgb, 128), pd.x - g / 2, pd.y - g / 2, g, g);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = pd.touch ? 1 : 0.7;
      ctx.fillStyle = `rgba(${team.rgb},0.28)`;
      ctx.beginPath();
      ctx.arc(pd.x, pd.y, PADDLE_R, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 9;
      ctx.strokeStyle = team.hex;
      ctx.stroke();
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.beginPath();
      ctx.arc(pd.x, pd.y, PADDLE_R * 0.42, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawPuck(ctx) {
    const p = this.puck;
    const a = this.state === 'goal' ? 1 - this.stateT / 0.25 : this.appear;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // soft trail
    const n = this.trail.length;
    for (let i = 0; i < n; i++) {
      const q = this.trail[i];
      const k = (i + 1) / n;
      const s = PUCK_R * 2.6 * k;
      ctx.globalAlpha = a * k * 0.35 * clamp(q.s / 500, 0, 1);
      ctx.drawImage(glowSprite('120,220,255', 64), q.x - s / 2, q.y - s / 2, s, s);
    }
    ctx.globalAlpha = a * (0.75 + 0.25 * Math.sin(this.time * 6));
    const g = PUCK_R * 6;
    ctx.drawImage(glowSprite('110,210,255', 128), p.x - g / 2, p.y - g / 2, g, g);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = a;
    const s = 0.5 + 0.5 * a;
    ctx.translate(p.x, p.y);
    ctx.scale(s, s);
    p.rot = (p.rot || 0) + p.spin * 0.016;
    ctx.rotate(p.rot);
    ctx.fillStyle = '#0b1830';
    ctx.beginPath();
    ctx.arc(0, 0, PUCK_R, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 7;
    ctx.strokeStyle = '#bff0ff';
    ctx.shadowColor = '#6fd6ff';
    ctx.shadowBlur = 20;
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#e8fbff';
    ctx.beginPath();
    ctx.arc(0, 0, PUCK_R * 0.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#6fd6ff';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-PUCK_R * 0.7, 0); ctx.lineTo(-PUCK_R * 0.5, 0);
    ctx.moveTo(PUCK_R * 0.5, 0); ctx.lineTo(PUCK_R * 0.7, 0);
    ctx.stroke();
    ctx.restore();
  }

  onEvent(name) {
    if (name === 'bounce' && this.state === 'play') {
      const a = rand(0, 6.28);
      this.puck.vx += Math.cos(a) * 700;
      this.puck.vy += Math.sin(a) * 700;
      this.fx.ring(this.puck.x, this.puck.y, { radius: 160, color: '255,240,180' });
    }
  }
}

function rr(g, x, y, w, h, r) {
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
