// SNOW HOCKEY
// Air hockey on a glowing ice rink. LEFT team defends the goal at the left short end, RIGHT team
// the right one. Every hand is a round paddle; hand speed is estimated by matching blobs frame to
// frame, so a moving hand whacks the puck. First to 7 wins.
// Two states: a HOVERING hand is a ghost mallet held just above the ice - it hits softer
// (no power from the hand's swing) and shows an aim line: where the puck would go if you hit it
// from there. A TOUCHING hand is the real mallet: full-power hits and a slap shockwave.
// Hybrid look: a real scuffed hockey-ice photo (dimmed, faint ripple sheen, snowbank frost at the boards).

import { sfx } from '../sfx.js';
import { Sparkles, glowSprite, textBothSides, clamp, rand } from '../fx.js';
import { TEAMS, font, Confetti, TapAnywhere, popText, dim, shade, aimLine } from './games-common.js';

const WIN = 7;
const PUCK_R = 34;
const PADDLE_R = 70;
const MAX_SPEED = 1600;
const BORDER = 26; // rink boards thickness

export default class HockeyScene {
  static id = 'hockey';
  static touchFx = false; // touch FX layer (touchfx.js) off: precise UI / own touch feedback
  static title = 'Snow Hockey';
  static kind = 'game';
  static backdrop = { image: 'bg-rink.jpg', fx: 'ripple', refract: 0.3, dim: 0.55, snow: 0.2, vignette: 0.4, veil: 0.15, atmos: [0.05, 0.1, 0.2], edgeFrost: 0.75 };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.mouth = this.H * 0.4; // goal mouth height (40% of the table width)
    this.rink = this._makeRink();
    this.fx = new Sparkles();
    this.confetti = new Confetti();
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

  // Transparent overlay for the photo rink (which has its own red/blue lines): just the glowing
  // boards, team-coloured goal creases and dark goal mouths. Snow banks come from edgeFrost.
  _makeRink() {
    const { W, H } = this;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');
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
    // goal creases (team coloured half discs)
    TEAMS.forEach((team, i) => {
      const x = i === 0 ? BORDER : W - BORDER, dir = i === 0 ? 1 : -1;
      g.save();
      g.fillStyle = `rgba(${team.rgb},0.22)`;
      g.beginPath();
      g.arc(x, H / 2, this.mouth * 0.5, -Math.PI / 2, Math.PI / 2, dir < 0);
      g.fill();
      g.restore();
      glowLine(`rgba(${team.rgb},0.95)`, 7, 16, () => g.arc(x, H / 2, this.mouth * 0.5, -Math.PI / 2, Math.PI / 2, dir < 0));
    });
    // boards: dark outside the rink, then a glowing rail
    g.save();
    g.fillStyle = 'rgba(4,10,20,0.55)';
    g.beginPath();
    g.rect(0, 0, W, H);
    rr(g, BORDER, BORDER, W - BORDER * 2, H - BORDER * 2, 120);
    g.fill('evenodd');
    g.restore();
    g.save();
    rr(g, BORDER, BORDER, W - BORDER * 2, H - BORDER * 2, 120);
    g.strokeStyle = 'rgba(0,0,0,0.55)';
    g.lineWidth = 16;
    g.stroke();
    g.strokeStyle = 'rgba(190,230,255,1)';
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
      let vx = 0, vy = 0, px = x, py = y, age = 0, solid = touch ? 1 : 0, wasTouch = false;
      if (best) {
        wasTouch = best.touch;
        solid = best.solid + ((touch ? 1 : 0) - best.solid) * Math.min(1, dt * 14);
        used.add(best);
        const ivx = (x - best.x) / Math.max(dt, 1 / 120), ivy = (y - best.y) / Math.max(dt, 1 / 120);
        vx = best.vx + (ivx - best.vx) * 0.6;
        vy = best.vy + (ivy - best.vy) * 0.6;
        const sp = Math.hypot(vx, vy);
        if (sp > 3000) { vx *= 3000 / sp; vy *= 3000 / sp; }
        px = best.x; py = best.y;
        age = best.age + dt;
      }
      if (touch && !wasTouch && this.state === 'play') {
        // mallet comes down onto the ice: slap
        this.fx.ring(x, y, { radius: PADDLE_R * 2.2, color: TEAMS[x < W / 2 ? 0 : 1].rgb, life: 0.35, width: 8 });
        sfx.play('clink', { x: x / W, vol: 0.25, pitch: 0.4 });
      }
      next.push({ x, y, px, py, vx, vy, touch, age, solid });
    }
    this.paddles = next;
  }

  update(dt, field) {
    this.time += dt;
    this.stateT += dt;
    this._updatePaddles(dt, field);
    this.fx.update(dt);
    this.confetti.update(dt);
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
      if (this.stateT > 2.5 && tapped) { this.reset(); sfx.play('whoosh', { vol: 0.5 }); }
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
          // a hovering (ghost) mallet hits softer (hands lift a little when swiping fast on the Kinect)
          const pw = pd.touch ? 1 : 0.6, e = pd.touch ? 1.85 : 1.6;
          const rvx = p.vx - pd.vx * pw, rvy = p.vy - pd.vy * pw;
          const vn = rvx * nx + rvy * ny;
          if (vn < 0) {
            p.vx -= e * vn * nx;
            p.vy -= e * vn * ny;
            const hit = -vn;
            p.spin += (rvx * ny - rvy * nx) * 0.004;
            if (hit > 250) {
              this.fx.burst(p.x - nx * PUCK_R, p.y - ny * PUCK_R, { count: Math.min(30, hit / 50), color: '200,240,255', speed: hit * 0.35, life: 0.5, size: 22 });
              if (hit > 900) this.fx.ring(p.x, p.y, { radius: 110, life: 0.4, width: 6 });
              sfx.play('clink', { x: p.x / this.W, vol: Math.min(0.9, hit / 1400), pitch: 0.55 + Math.random() * 0.15 });
              if (hit > 600) this.app.backdrop?.splash(p.x / this.W, p.y / this.H, Math.min(1, hit / 1500), 0.6);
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
    sfx.play('ice', { x: x / this.W, vol: Math.min(0.6, speed / 2000), pitch: 1.2 });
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
    this.app.backdrop?.splash(gx / W, 0.5, 2, 4);
    sfx.play('horn', { x: gx / W });
    sfx.play('cheer', { x: gx / W, vol: 0.7 });
    if (this.score[team] >= WIN) {
      this.state = 'won';
      this.winner = team;
      this.app.stats && this.app.stats.event('game-end', { game: 'hockey', winner: TEAMS[team].name, detail: `${this.score[0]}-${this.score[1]}` });
      this.confetti.burst(W / 2, H / 2, 300, 1300);
      this.app.backdrop?.splash(0.5, 0.5, 2, 5);
      sfx.play('win');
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

    if (this.state === 'play') this._drawAim(ctx);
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
      for (const sy of [-1, 1]) shade(ctx, x, H / 2 + sy * H * 0.36, 230, 200, 0.6);
      ctx.save();
      ctx.globalAlpha = 0.95;
      textBothSides(ctx, String(this.score[i]), x, H / 2, H * 0.36, { font: font(130 + bump * 60), color: team.hex, glow: team.hex });
      ctx.restore();
    });
    textBothSides(ctx, `FIRST TO ${WIN}`, W / 2, H / 2, H * 0.36, { font: font(26, 700), color: 'rgba(225,242,255,0.9)', glow: 'rgba(0,0,0,0.9)' });
  }

  // Hovering mallets near the puck: dashed line of where a hit from here would send it (with
  // board bounces), ending in an arrow - green-lit when it heads into the other team's goal.
  _drawAim(ctx) {
    const p = this.puck, { W, H } = this;
    for (const pd of this.paddles) {
      const k = (1 - pd.solid) * clamp((420 - Math.hypot(p.x - pd.x, p.y - pd.y)) / 160, 0, 1);
      if (k < 0.03) continue;
      let dx = p.x - pd.x, dy = p.y - pd.y;
      const d = Math.hypot(dx, dy) || 1;
      dx /= d; dy /= d;
      const top = BORDER + PUCK_R, bot = H - BORDER - PUCK_R;
      const pts = [[p.x, p.y]];
      let x = p.x, y = p.y, left = 1100, goal = -1;
      for (let b = 0; b < 3 && left > 0; b++) {
        let tY = dy > 0 ? (bot - y) / dy : dy < 0 ? (top - y) / dy : Infinity;
        let tX = dx > 0 ? (W - BORDER - x) / dx : dx < 0 ? (BORDER - x) / dx : Infinity;
        const step = Math.min(tY, tX, left);
        x += dx * step; y += dy * step; left -= step;
        pts.push([x, y]);
        if (step === tX) {
          if (Math.abs(y - H / 2) < this.mouth / 2) goal = dx > 0 ? 0 : 1;
          break;
        }
        if (step === tY) dy = -dy;
      }
      const mine = pd.x < W / 2 ? 0 : 1;
      const rgb = goal === mine ? '120,255,160' : goal >= 0 ? '255,120,120' : '220,240,255';
      ctx.save();
      ctx.globalAlpha = k * 0.85;
      ctx.strokeStyle = `rgba(${rgb},0.9)`;
      ctx.lineWidth = 5;
      ctx.setLineDash([14, 12]);
      ctx.lineDashOffset = -this.time * 80;
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length - 1; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.stroke();
      ctx.restore();
      const a = pts[pts.length - 2], b = pts[pts.length - 1];
      aimLine(ctx, a[0], a[1], b[0], b[1], k, { rgb, t: this.time, width: 5, head: 30 });
    }
  }

  // Air-hockey mallets from above: soft shadow on the ice, glossy team-coloured plastic rim,
  // a recessed dish and a domed handle knob catching the arena lights.
  _drawPaddles(ctx) {
    ctx.save();
    for (const pd of this.paddles) {
      const team = TEAMS[pd.x < this.W / 2 ? 0 : 1];
      const sp = Math.hypot(pd.vx, pd.vy);
      const R = PADDLE_R * (1.08 - 0.08 * pd.solid), x = pd.x, y = pd.y;
      const so = pd.solid, lift = 1 - so; // hovering mallets float: bigger, fainter, shadow further off
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.25 + 0.2 * so;
      const g = R * 3 + Math.min(80, sp * 0.04);
      ctx.drawImage(glowSprite(team.rgb, 128), x - g / 2, y - g / 2, g, g);
      ctx.globalCompositeOperation = 'source-over';
      // shadow on the ice
      ctx.globalAlpha = 0.45 + 0.55 * so;
      ctx.fillStyle = `rgba(0,0,0,${0.45 - 0.2 * lift})`;
      ctx.beginPath();
      ctx.arc(x + 10 + 26 * lift, y + 14 + 32 * lift, R * (1.02 - 0.1 * lift), 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 0.55 + 0.45 * so;
      // outer rim
      const rim = ctx.createRadialGradient(x - R * 0.4, y - R * 0.45, R * 0.1, x, y, R);
      rim.addColorStop(0, '#ffffff');
      rim.addColorStop(0.25, team.hex);
      rim.addColorStop(0.85, team.hex);
      rim.addColorStop(1, `rgba(${team.rgb.split(',').map((v) => Math.round(v * 0.35)).join(',')},1)`);
      ctx.fillStyle = rim;
      ctx.beginPath();
      ctx.arc(x, y, R, 0, Math.PI * 2);
      ctx.fill();
      // recessed dish (darker, lit from the opposite side)
      const dish = ctx.createRadialGradient(x + R * 0.25, y + R * 0.3, R * 0.05, x, y, R * 0.72);
      dish.addColorStop(0, team.hex);
      dish.addColorStop(1, `rgba(${team.rgb.split(',').map((v) => Math.round(v * 0.45)).join(',')},1)`);
      ctx.fillStyle = dish;
      ctx.beginPath();
      ctx.arc(x, y, R * 0.72, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = 3;
      ctx.stroke();
      // handle knob
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.beginPath();
      ctx.arc(x + 6, y + 8, R * 0.4, 0, Math.PI * 2);
      ctx.fill();
      const knob = ctx.createRadialGradient(x - R * 0.15, y - R * 0.18, R * 0.03, x, y, R * 0.4);
      knob.addColorStop(0, '#ffffff');
      knob.addColorStop(0.35, team.hex);
      knob.addColorStop(1, `rgba(${team.rgb.split(',').map((v) => Math.round(v * 0.4)).join(',')},1)`);
      ctx.fillStyle = knob;
      ctx.beginPath();
      ctx.arc(x, y, R * 0.38, 0, Math.PI * 2);
      ctx.fill();
      // rim specular
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(x, y, R * 0.88, Math.PI * 1.05, Math.PI * 1.45);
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
    // shadow on the ice (unrotated offset)
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.beginPath();
    ctx.arc(6, 9, PUCK_R * 1.04, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // vulcanised rubber: near-black with a cool rim light so it reads on the dim ice
    const body = ctx.createRadialGradient(-PUCK_R * 0.35, -PUCK_R * 0.4, PUCK_R * 0.1, 0, 0, PUCK_R);
    body.addColorStop(0, '#3a4250');
    body.addColorStop(0.6, '#15181e');
    body.addColorStop(1, '#050608');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.arc(0, 0, PUCK_R, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#bff0ff';
    ctx.shadowColor = '#6fd6ff';
    ctx.shadowBlur = 16;
    ctx.stroke();
    ctx.shadowBlur = 0;
    // spinning bits: knurled edge ticks and a frosty snowflake logo (rotate with the puck)
    ctx.rotate(p.rot);
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      ctx.moveTo(Math.cos(a) * PUCK_R * 0.8, Math.sin(a) * PUCK_R * 0.8);
      ctx.lineTo(Math.cos(a) * PUCK_R * 0.94, Math.sin(a) * PUCK_R * 0.94);
    }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(200,240,255,0.85)';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * PUCK_R * 0.5, Math.sin(a) * PUCK_R * 0.5);
    }
    ctx.stroke();
    ctx.rotate(-p.rot);
    // specular crescent (fixed to the light)
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, PUCK_R * 0.82, Math.PI * 1.05, Math.PI * 1.5);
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
