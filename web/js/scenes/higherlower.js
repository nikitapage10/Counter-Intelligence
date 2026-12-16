// HIGHER OR LOWER
// A drinking game on a photo-real green felt card table (hybrid backdrop). The current card lies face-up in the middle; touch HIGHER
// (left half) or LOWER (right half). The next card flies in from your side and flips:
// right = green glow, the streak grows, pass it on; wrong = red flash and drink the streak.
// Same rank = everyone drinks. Aces are high; the deck reshuffles itself when it runs out.
// Two states: HOVERING over a half previews the bet - chevrons stream up (or down), the odds left in
// the deck show, and the card on the table leans that way; TOUCHING commits the guess. The new card
// lands turned toward the player who guessed.

import { sfx } from '../sfx.js';
import { Sparkles, clamp, lerp, rand } from '../fx.js';
import { newDeck, shuffle, makeDeck, drawCard, flipPose, shade, fitBothSides, TouchButtons, roundRectPath, easeInOutCubic, hoverFrame } from './cards-common.js';
import { Hands } from './hands.js';

const CX = 960, CY = 491;
const FLY = 0.5, FLIP = 0.5;
const PANEL = { y: 170, h: 642, w: 650 };
const PANELS = [
  { id: 'higher', label: 'HIGHER', up: true, x: 90, rgb: '40,200,110' },
  { id: 'lower', label: 'LOWER', up: false, x: 1180, rgb: '235,70,80' },
];

export default class HigherLowerScene {
  static id = 'higherlower';
  static touchFx = 'touch'; // touch FX layer: trails + ripples, no cup glow (cups / table are game pieces)
  static title = 'Higher or Lower';
  static kind = 'game';
  static backdrop = { image: 'bg-felt.jpg', fx: 'still', dim: 0.78, snow: 0.12, vignette: 0.4, veil: 0.3, atmos: [0.2, 0.13, 0.07], edgeFrost: 0.35 };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.fx = new Sparkles();
    this.buttons = new TouchButtons(this.W, this.H);
    this.hands = new Hands();
    this.time = 0;
    this.best = 0;
    this.reset();
  }

  reset() {
    this.deck = newDeck();
    this.current = null;
    this.prev = null;
    this.streak = 0;
    this.streakPop = 0;
    this.msg = { title: 'Higher or Lower?', sub: '', color: '#ffffff', glow: 'rgba(255,220,140,0.8)', t: 0 };
    this.glow = null;
    this.glowT = 0;
    this.flash = null;
    this.flashT = 0;
    this.reshuffled = 0;
    this.resultT = 1;
    // deal the first card with a flip in the middle
    this.anim = { card: this.deck.pop(), x0: CX, y0: CY, r0: 0, r1: rand(-0.04, 0.04), t: FLY * 0.6, dir: null };
    this.buttons.reset();
  }

  // Chance (0..1) that the next card from the deck is strictly higher / lower than the current one.
  odds(dir) {
    if (!this.current || !this.deck.length) return null;
    const v = this.current.value;
    const n = this.deck.filter((c) => (dir === 'higher' ? c.value > v : c.value < v)).length;
    return n / this.deck.length;
  }

  guess(dir, faceRot = 0) {
    if (!this.deck.length) {
      const c = this.current;
      this.deck = shuffle(makeDeck().filter((d) => !(d.rank === c.rank && d.suit === c.suit)));
      this.reshuffled = 2.5;
      sfx.play('whoosh', { vol: 0.5 });
    }
    const p = PANELS.find((q) => q.id === dir);
    this.prev = this.current;
    this.prevRot = rand(-0.25, 0.25);
    this.anim = { card: this.deck.pop(), x0: p.x + PANEL.w / 2, y0: CY, r0: faceRot + (dir === 'higher' ? -0.5 : 0.5), r1: faceRot + rand(-0.05, 0.05), t: 0, dir };
    this.msg = null;
    this.app.backdrop?.splash(this.anim.x0 / this.W, 0.5, 0.5, 1);
    sfx.play('click', { x: this.anim.x0 / this.W });
    sfx.play('card', { x: this.anim.x0 / this.W });
  }

  resolve(a) {
    this.current = a.card;
    this.currentRot = a.r1;
    this.resultT = 0;
    if (!a.dir) return; // the opening deal
    const bd = this.app.backdrop;
    const prev = this.prev.value, next = a.card.value;
    if (next === prev) {
      this.msg = { title: 'Same! Everyone drinks', sub: 'Streak stays', color: '#ffd257', glow: 'rgba(255,190,60,0.9)', t: 0 };
      this.glow = '#ffd257';
      this.flash = '255,200,80';
      bd?.splash(0.5, 0.5, 1.4, 2.5);
      sfx.play('chime');
      sfx.play('cheer', { vol: 0.6 });
      this.fx.burst(CX, CY, { count: 70, color: '255,210,100', speed: 420, size: 22 });
    } else if ((next > prev) === (a.dir === 'higher')) {
      this.streak++;
      this.best = Math.max(this.best, this.streak);
      this.streakPop = 1;
      this.msg = { title: 'Pass it on!', sub: `Correct - streak ${this.streak}`, color: '#7dffa8', glow: 'rgba(60,255,130,0.9)', t: 0 };
      this.glow = '#3dff86';
      this.flash = null;
      bd?.splash(0.5, 0.5, 1, 1.8);
      sfx.play('chime', { pitch: 1 + Math.min(this.streak, 8) * 0.06 });
      sfx.play('sparkle', { vol: 0.6 });
      this.fx.burst(CX, CY, { count: 60, color: '120,255,160', speed: 380, size: 20 });
      this.fx.ring(CX, CY, { color: '120,255,170', radius: 300 });
    } else {
      const n = Math.max(1, this.streak);
      this.msg = { title: `Drink ${n}!`, sub: this.streak > 1 ? `Streak of ${this.streak} lost` : 'Wrong!', color: '#ff6b6b', glow: 'rgba(255,40,40,0.95)', t: 0 };
      this.streak = 0;
      this.glow = '#ff2b3a';
      this.flash = '255,30,40';
      bd?.splash(0.5, 0.5, 0.6, 3);
      sfx.play('buzz');
      this.fx.ring(CX, CY, { color: '255,80,80', radius: 420, width: 16 });
    }
    this.glowT = 0;
    this.flashT = 0;
  }

  update(dt, field) {
    this.time += dt;
    this.hands.update(dt, field, this.W, this.H);
    this.fx.update(dt);
    this.glowT += dt;
    this.flashT += dt;
    this.resultT += dt;
    this.streakPop = Math.max(0, this.streakPop - dt * 2.5);
    this.reshuffled = Math.max(0, this.reshuffled - dt);
    if (this.msg) this.msg.t += dt;

    const ready = !this.anim && this.resultT > 0.35;
    const targets = PANELS.map((p) => ({ id: p.id, hit: (x, y) => x > p.x - 30 && x < p.x + PANEL.w + 30 && y > PANEL.y - 40 && y < PANEL.y + PANEL.h + 40 }));
    const pressed = this.buttons.update(dt, field, targets, ready);
    if (pressed) {
      const at = this.buttons.pressPoint(pressed);
      const h = at && this.hands.nearest(at.x, at.y, 220);
      // face the guesser: top / bottom only (a sideways card would run off the middle strip)
      this.guess(pressed, h && h.side === 'top' ? Math.PI : 0);
    }

    if (this.anim) {
      this.anim.t += dt;
      if (this.anim.t >= FLY + FLIP) {
        const a = this.anim;
        this.anim = null;
        this.resolve(a);
      }
    }
  }

  onEvent(name) {
    if (name === 'bounce') this.fx.ring(CX, CY, { radius: 360, color: '255,220,140' });
  }

  // --------------------------------------------------------------------------------- render

  render(ctx) {
    shade(ctx, CX, CY, 760, 1100, 0.6);
    const ready = !this.anim && this.resultT > 0.35;
    for (const p of PANELS) this.drawPanel(ctx, p, ready);

    // cards: previous (under), then current or the incoming one
    if (this.prev) drawCard(ctx, this.prev, CX + 6, CY + 4, { rot: this.prevRot });
    if (this.anim) {
      const a = this.anim;
      const p = easeInOutCubic(a.t / FLY);
      const f = flipPose((a.t - FLY) / FLIP);
      const arc = Math.sin(Math.PI * clamp(a.t / FLY, 0, 1));
      drawCard(ctx, a.card, lerp(a.x0, CX, p), lerp(a.y0, CY, p), { scale: lerp(0.8, 1, p), rot: lerp(a.r0, a.r1, p), sx: f.sx, faceUp: f.faceUp, lift: Math.max(arc * 0.8, f.lift) });
    } else if (this.current) {
      const ga = this.glow ? Math.max(0.3, 1 - this.glowT * 0.5) * (0.85 + 0.15 * Math.sin(this.time * 6)) : 0;
      // leans toward the half a hand hovers over (higher = left, lower = right)
      const lean = ready ? this.buttons.hover('higher') * -1 + this.buttons.hover('lower') : 0;
      drawCard(ctx, this.current, CX + lean * 26, CY, { rot: this.currentRot + lean * 0.07, glow: this.glow, glowAlpha: ga, lift: Math.abs(lean) * 0.6 });
    }

    // streak / best / deck
    const sp = 1 + this.streakPop * 0.35;
    fitBothSides(ctx, `Streak ${this.streak}`, CX, CY, 222, 380, Math.round(46 * sp), { color: this.streakPop > 0 ? '#9dffbf' : '#ffffff', glow: 'rgba(0,0,0,0.7)' });
    fitBothSides(ctx, `Best ${this.best}`, CX, CY, 274, 380, 34, { weight: '600', color: '#ffd977', glow: 'rgba(0,0,0,0.9)' });
    const deckText = this.reshuffled > 0 ? 'Reshuffled!' : `${this.deck.length} cards left`;
    fitBothSides(ctx, deckText, CX, CY, 318, 380, 26, { weight: '500', color: this.reshuffled > 0 ? '#ffd977' : '#bfe0c6', glow: 'rgba(0,0,0,0.9)' });

    // result message, along both long edges
    if (this.msg) {
      const m = this.msg;
      ctx.save();
      ctx.globalAlpha = clamp(m.t * 5, 0, 1);
      const pop = 1 + Math.max(0, 0.25 - m.t) * 1.2;
      fitBothSides(ctx, m.title, CX, CY, 400, 1100, Math.round(80 * pop), { color: m.color, glow: m.glow });
      ctx.restore();
    }

    this.fx.render(ctx);

    if (this.flash && this.flashT < 1.2) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.pow(1 - this.flashT / 1.2, 2) * 0.55;
      ctx.fillStyle = `rgb(${this.flash})`;
      ctx.fillRect(0, 0, this.W, this.H);
      ctx.restore();
    }
  }

  // Hover preview: corner brackets, chevrons streaming the way of the bet, and the odds.
  drawPreview(ctx, p, h, cx) {
    const t = this.time;
    hoverFrame(ctx, cx, PANEL.y + PANEL.h / 2, PANEL.w, PANEL.h, h, { rgb: p.rgb, t, r: 40 });
    ctx.save();
    ctx.beginPath();
    ctx.rect(p.x + 20, PANEL.y + 20, PANEL.w - 40, PANEL.h - 40);
    ctx.clip();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = `rgb(${p.rgb})`;
    ctx.lineWidth = 16;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // chevrons point "up" for HIGHER in each reader's own frame (toward the table's middle line),
    // "down" for LOWER (out toward each reader), and stream that way
    const toMid = p.up ? 1 : -1;
    for (let i = 0; i < 4; i++) {
      const ph = ((t * 0.6 + i / 4) % 1);
      const off = p.up ? 290 - ph * 230 : 60 + ph * 230;
      ctx.globalAlpha = h * Math.sin(ph * Math.PI) * 0.45;
      for (const side of [1, -1]) { // 1 = bottom reader's half, -1 = top reader's half
        const y = CY + side * off, tip = -side * toMid * 34;
        ctx.beginPath();
        ctx.moveTo(cx - 70, y - tip);
        ctx.lineTo(cx, y + tip);
        ctx.lineTo(cx + 70, y - tip);
        ctx.stroke();
      }
    }
    ctx.restore();
    const o = this.odds(p.id);
    if (o != null) {
      ctx.save();
      ctx.globalAlpha = h;
      fitBothSides(ctx, `${Math.round(o * 100)}% chance`, cx, CY, 36, PANEL.w - 80, 40, { color: '#fff', glow: `rgba(${p.rgb},0.95)` });
      ctx.restore();
    }
  }

  drawPanel(ctx, p, ready) {
    const g = this.buttons.glow(p.id), h = this.buttons.hover(p.id);
    const chosen = this.anim && this.anim.dir === p.id;
    const k = ready ? 1 : chosen ? 1 : 0.45;
    const pulse = ready ? 0.5 + 0.5 * Math.sin(this.time * 2.5 + (p.up ? 0 : Math.PI)) : 0;
    ctx.save();
    roundRectPath(ctx, p.x, PANEL.y, PANEL.w, PANEL.h, 40);
    ctx.fillStyle = 'rgba(0,0,0,0.38)';
    ctx.fill();
    ctx.fillStyle = `rgba(${p.rgb},${(0.12 + 0.1 * h + 0.25 * g + (chosen ? 0.2 : 0)) * k})`;
    ctx.fill();
    ctx.shadowColor = `rgba(${p.rgb},0.9)`;
    ctx.shadowBlur = 20 + 30 * g + 10 * pulse;
    ctx.strokeStyle = `rgba(${p.rgb},${(0.55 + 0.3 * pulse + 0.3 * g) * k})`;
    ctx.lineWidth = 6 + 4 * g;
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = `rgba(255,220,140,${0.5 * k})`;
    ctx.lineWidth = 2;
    roundRectPath(ctx, p.x + 14, PANEL.y + 14, PANEL.w - 28, PANEL.h - 28, 30);
    ctx.stroke();
    ctx.restore();

    const cx = p.x + PANEL.w / 2;
    if (ready && h > 0.02) this.drawPreview(ctx, p, h, cx);

    // label + arrow, once for each side of the table
    for (const rot of [0, Math.PI]) {
      ctx.save();
      ctx.translate(cx, CY);
      ctx.rotate(rot);
      ctx.globalAlpha = k;
      ctx.font = 'bold 108px system-ui, sans-serif';
      const tw = ctx.measureText(p.label).width;
      const aw = 90, total = aw + 28 + tw;
      const y = 118, ax = -total / 2 + aw / 2;
      ctx.shadowColor = `rgba(${p.rgb},1)`;
      ctx.shadowBlur = 28;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      const d = p.up ? -1 : 1; // arrow tip direction in this reader's frame
      ctx.moveTo(ax, y + d * 50);
      ctx.lineTo(ax + 45, y);
      ctx.lineTo(ax + 18, y);
      ctx.lineTo(ax + 18, y - d * 46);
      ctx.lineTo(ax - 18, y - d * 46);
      ctx.lineTo(ax - 18, y);
      ctx.lineTo(ax - 45, y);
      ctx.closePath();
      ctx.fill();
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(p.label, -total / 2 + aw + 28, y + 4);
      ctx.restore();
    }
  }
}
