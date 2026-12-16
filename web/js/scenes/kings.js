// KINGS
// The classic drinking game on a photo-real green felt card table (hybrid backdrop, lantern-lit).
// A ring of face-down cards surrounds the
// King's Cup goblet. Touch the ring to draw: the card flies out, flips, and its rule appears
// (readable from both sides). Each King fills the cup a little more - the 4th King drinks it.
// When the game ends, touch the ring again for a NEW GAME.
// Two states: a hand HOVERING over the ring makes the card under it slide out, lift and peek its
// corner up at you; TOUCHING draws that card, and it lands turned to face whoever drew it.

import { sfx } from '../sfx.js';
import { Sparkles, glowSprite, textBothSides, clamp, lerp, rand } from '../fx.js';
import { CARD_W, CARD_H, newDeck, drawCard, flipPose, shade, fitBothSides, TouchButtons, roundRectPath, easeInOutCubic, easeOutCubic, hoverFrame } from './cards-common.js';
import { Hands } from './hands.js';

const RC = { x: 500, y: 491 };   // ring centre (goblet)
const RING_R = 370, RING_SCALE = 0.42;
const SPOT = { x: 1405, y: 491, scale: 1.1 };   // where the drawn card lands
const DISCARD = { x: 1795, y: 491, scale: 0.5 };
const COUNT_X = 1150;
const FLY = 0.6, FLIP = 0.5;

const RULES = {
  A: ['Waterfall', 'Everyone drinks - no stopping till the person before you does'],
  2: ['You', 'Pick someone to drink'],
  3: ['Me', 'You drink!'],
  4: ['Floor', 'Last to touch the floor drinks'],
  5: ['Guys', 'All the guys drink'],
  6: ['Girls', 'All the girls drink'],
  7: ['Heaven', 'Last to point up drinks'],
  8: ['Mate', 'Pick a drinking buddy - they drink when you do'],
  9: ['Rhyme', 'Say a word - go round rhyming. First to fail drinks'],
  10: ['Categories', 'Pick a category - go round. First to blank drinks'],
  J: ['Never Have I Ever', 'Go round - anyone who has, drinks'],
  Q: ['Questions', 'Ask questions only - first to answer drinks'],
};
const ORDINAL = ['1st', '2nd', '3rd', '4th'];

export default class KingsScene {
  static id = 'kings';
  static touchFx = 'touch'; // touch FX layer: trails + ripples, no cup glow (cups / table are game pieces)
  static title = 'Kings';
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
    this.reset();
  }

  reset() {
    const deck = newDeck();
    this.slots = deck.map((card, i) => {
      const a = -Math.PI / 2 + (i / deck.length) * Math.PI * 2;
      const r = RING_R + rand(-6, 6);
      return { card, a, x: RC.x + Math.cos(a) * r, y: RC.y + Math.sin(a) * r, rot: a + Math.PI / 2 + rand(-0.07, 0.07), pop: 0, taken: false };
    });
    this.remaining = deck.length;
    this.kings = 0;
    this.fill = 0;
    this.current = null;
    this.rule = null;
    this.ruleT = 0;
    this.discards = [];
    this.anim = null;
    this.over = false;
    this.overT = 0;
    this.party = 0;
    this.flash = 0;
    this.buttons.reset();
  }

  // ------------------------------------------------------------------------------ game flow

  startDraw(at, faceRot = 0) {
    const left = this.slots.filter((s) => !s.taken);
    if (!left.length) return;
    let slot;
    if (at && Math.hypot(at.x - RC.x, at.y - RC.y) > RING_R - 110) {
      slot = left.reduce((b, s) => (Math.hypot(s.x - at.x, s.y - at.y) < Math.hypot(b.x - at.x, b.y - at.y) ? s : b));
    } else {
      slot = left[Math.floor(Math.random() * left.length)];
    }
    slot.taken = true;
    this.remaining--;
    if (this.current) {
      this.discards.push({ card: this.current, rot: rand(-0.35, 0.35), t: 0, dx: rand(-14, 14), dy: rand(-14, 14) });
      if (this.discards.length > 6) this.discards.shift();
    }
    this.current = null;
    // shortest-way rotation from the ring angle to (nearly) upright
    let r0 = slot.rot % (Math.PI * 2);
    if (r0 > Math.PI) r0 -= Math.PI * 2;
    // land facing the person who drew it (shortest turn there)
    let r1 = faceRot + rand(-0.05, 0.05);
    while (r1 - r0 > Math.PI) r1 -= Math.PI * 2;
    while (r1 - r0 < -Math.PI) r1 += Math.PI * 2;
    this.anim = { card: slot.card, x0: slot.x, y0: slot.y, r0, r1, t: 0 };
    this.splash(slot.x, slot.y, 0.4, 0.6);
    sfx.play('card', { x: slot.x / this.W });
    this.fx.burst(slot.x, slot.y, { count: 16, color: '255,225,150', speed: 220, size: 14, life: 0.6 });
  }

  reveal(card, rot) {
    this.current = card;
    this.currentRot = rot;
    this.ruleT = 0;
    const { x, y } = SPOT;
    this.splash(x, y, 0.7, 1.2);
    sfx.play('card', { x: x / this.W, pitch: 0.9 });
    if (card.rank === 'K') {
      this.kings++;
      if (this.kings >= 4) {
        this.rule = ["Drink the middle cup!", '4th King - bottoms up!'];
        this.party = 3;
        this.flash = 1;
        this.splash(RC.x, RC.y, 2, 4);
        sfx.play('horn', { x: RC.x / this.W });
        sfx.play('cheer', { vol: 0.8 });
        sfx.play('win', { vol: 0.7 });
        this.endGame();
      } else {
        this.rule = ["Kings", `${ORDINAL[this.kings - 1]} King - pour some into the middle cup`];
        this.fx.burst(RC.x, RC.y, { count: 60, color: '255,210,100', speed: 380, size: 22 });
        this.fx.ring(RC.x, RC.y, { color: '255,215,120', radius: 260 });
        this.splash(RC.x, RC.y, 1.4, 2.5);
        sfx.play('chime', { x: RC.x / this.W, pitch: 0.8 + this.kings * 0.12 });
        sfx.play('splash', { x: RC.x / this.W, vol: 0.4 });
      }
    } else {
      this.rule = RULES[card.rank];
      sfx.play('sparkle', { x: x / this.W, vol: 0.5 });
    }
    this.fx.burst(x, y, { count: 40, color: '255,240,200', speed: 320, size: 18, life: 0.9 });
    this.fx.ring(x, y, { color: '255,230,170', radius: 240, life: 0.7, width: 8 });
    if (!this.over && this.remaining === 0) this.endGame();
  }

  // light / ripple the photo backdrop at a canvas-px point
  splash(x, y, amount, size) {
    this.app.backdrop?.splash(x / this.W, y / this.H, amount, size);
  }

  endGame() {
    if (!this.over) this.app.stats && this.app.stats.event('count', { key: 'kings', label: 'Kings decks finished', n: 1 });
    this.over = true;
    this.overT = 0;
  }

  update(dt, field) {
    this.time += dt;
    this.hands.update(dt, field, this.W, this.H);
    this.fx.update(dt);
    this.fill += (this.kings / 4 - this.fill) * Math.min(1, dt * 1.5);
    this.ruleT += dt;
    this.flash = Math.max(0, this.flash - dt * 0.8);
    if (this.over) this.overT += dt;
    for (const d of this.discards) d.t += dt;

    const inRing = (x, y) => Math.hypot(x - RC.x, y - RC.y) < RING_R + 95;
    const id = this.over ? 'new' : 'draw';
    const ready = !this.anim && (!this.over || this.overT > 1.6);
    const pressed = this.buttons.update(dt, field, [{ id, hit: inRing }], ready);
    if (pressed === 'draw') {
      const at = this.buttons.pressPoint('draw');
      const h = at && this.hands.nearest(at.x, at.y, 200);
      this.startDraw(at, h ? h.edgeRot : 0);
    }
    else if (pressed === 'new') {
      this.reset();
      sfx.play('whoosh', { x: RC.x / this.W, vol: 0.6 });
      sfx.play('chime', { x: RC.x / this.W });
      this.fx.ring(RC.x, RC.y, { radius: 460, color: '255,220,140', width: 14 });
      this.fx.burst(RC.x, RC.y, { count: 80, color: '200,255,210', speed: 500, size: 22 });
    }

    if (this.anim) {
      this.anim.t += dt;
      if (this.anim.t >= FLY + FLIP) {
        const a = this.anim;
        this.anim = null;
        this.reveal(a.card, a.r1);
      }
    }

    // celebration bursts after the 4th King
    if (this.party > 0) {
      this.party -= dt;
      if (Math.random() < dt * 9) {
        const x = rand(80, this.W - 80), y = rand(80, this.H - 80);
        const col = ['255,210,90', '255,90,90', '120,255,150', '255,255,255'][Math.floor(rand(0, 4))];
        this.fx.burst(x, y, { count: 40, color: col, speed: 360, size: 20, life: 1.1 });
        this.splash(x, y, 0.8, 1.2);
        sfx.play('pop', { x: x / this.W, vol: 0.4, pitch: rand(0.8, 1.3) });
      }
    }

    // ring cards under a hovering hand slide out and peek (touching draws, see above)
    let near = null, nd = 120;
    if (!this.over && !this.anim) {
      for (const h of this.hands.list) {
        if (h.state !== 'hover') continue;
        for (const s of this.slots) {
          if (s.taken) continue;
          const d = Math.hypot(s.x - h.x, s.y - h.y);
          if (d < nd) { nd = d; near = s; }
        }
      }
    }
    for (const s of this.slots) s.pop += ((s === near ? 1 : 0) - s.pop) * Math.min(1, dt * 10);
    this.peekSlot = near;
  }

  onEvent(name, e) {
    if (name === 'bounce') this.fx.ring(RC.x, RC.y, { radius: 300, color: '255,220,140' });
  }

  // --------------------------------------------------------------------------------- render

  render(ctx) {
    const t = this.time;
    // dark pools under the play areas so the UI reads on the photo
    shade(ctx, RC.x, RC.y, RING_R * 2.7, RING_R * 2.7, 0.55);
    shade(ctx, SPOT.x, SPOT.y, 1000, 960, 0.6);
    shade(ctx, COUNT_X, this.H / 2, 260, 520, 0.45);

    // the ring of face-down cards
    const peeks = [];
    for (const s of this.slots) {
      if (s.taken) continue;
      if (s.pop > 0.03) { peeks.push(s); continue; }
      drawCard(ctx, null, s.x, s.y, { scale: RING_SCALE, rot: s.rot, faceUp: false });
    }
    for (const s of peeks) this.drawPeek(ctx, s);

    this.drawGoblet(ctx);
    this.drawCrowns(ctx);

    // label inside the ring
    if (this.over) {
      const p = 0.5 + 0.5 * Math.sin(t * 4);
      ctx.save();
      ctx.strokeStyle = `rgba(255,220,120,${0.35 + p * 0.5})`;
      ctx.lineWidth = 6 + p * 4;
      ctx.beginPath();
      ctx.arc(RC.x, RC.y, RING_R + 95 + p * 8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      textBothSides(ctx, 'NEW GAME', RC.x, RC.y, 214, { font: 'bold 56px system-ui, sans-serif', color: '#fff6c8', glow: 'rgba(255,200,80,0.95)' });
    } else {
      textBothSides(ctx, "KINGS", RC.x, RC.y, 210, { font: "bold 46px Georgia, 'Times New Roman', serif", color: '#ffd977', glow: 'rgba(255,190,60,0.7)' });
    }

    // cards left
    textBothSides(ctx, String(this.remaining), COUNT_X, this.H / 2, 52, { font: 'bold 84px system-ui, sans-serif', color: '#ffffff', glow: 'rgba(0,0,0,0.6)' });
    textBothSides(ctx, 'cards left', COUNT_X, this.H / 2, 118, { font: '32px system-ui, sans-serif', color: '#cfe8d4', glow: 'rgba(0,0,0,0.9)' });

    // discard pile
    for (const d of this.discards) {
      const k = easeOutCubic(d.t / 0.45);
      drawCard(ctx, d.card, lerp(SPOT.x, DISCARD.x + d.dx, k), lerp(SPOT.y, DISCARD.y + d.dy, k), { scale: lerp(SPOT.scale, DISCARD.scale, k), rot: lerp(0, d.rot, k) });
    }

    // the drawn card (empty slot before the first draw)
    if (this.anim) {
      const a = this.anim;
      const p = easeInOutCubic(a.t / FLY);
      const f = flipPose((a.t - FLY) / FLIP);
      const arc = Math.sin(Math.PI * clamp(a.t / FLY, 0, 1));
      drawCard(ctx, a.card, lerp(a.x0, SPOT.x, p), lerp(a.y0, SPOT.y, p) - arc * 40, {
        scale: lerp(RING_SCALE, SPOT.scale, p), rot: lerp(a.r0, a.r1, p), sx: f.sx, faceUp: f.faceUp, lift: Math.max(arc * 0.7, f.lift),
      });
    } else if (this.current) {
      const pulse = this.current.rank === 'K' ? 0.6 + 0.4 * Math.sin(t * 5) : Math.max(0, 1 - this.ruleT * 1.5);
      drawCard(ctx, this.current, SPOT.x, SPOT.y, { scale: SPOT.scale, rot: this.currentRot, glow: this.current.rank === 'K' ? '#ffd257' : '#fff3c4', glowAlpha: pulse });
    }
    if (!this.current && !this.anim && !this.discards.length) {
      ctx.save();
      ctx.setLineDash([18, 14]);
      ctx.strokeStyle = `rgba(255,220,130,${0.45 + 0.25 * Math.sin(t * 3)})`;
      ctx.lineWidth = 4;
      const w = CARD_W * SPOT.scale, h = CARD_H * SPOT.scale;
      roundRectPath(ctx, SPOT.x - w / 2, SPOT.y - h / 2, w, h, 22);
      ctx.stroke();
      ctx.restore();
      fitBothSides(ctx, 'Touch a card to draw', SPOT.x, SPOT.y, 258, 720, 66, { color: '#fff', glow: 'rgba(255,220,120,0.7)' });
      fitBothSides(ctx, 'Drink responsibly - water counts too!', SPOT.x, SPOT.y, 338, 700, 38, { color: '#cfe8d4', glow: 'rgba(0,0,0,0.9)' });
    }

    // the rule
    if (this.rule && !this.anim) {
      ctx.save();
      ctx.globalAlpha = clamp(this.ruleT * 4, 0, 1);
      const big = this.over && this.kings >= 4;
      const col = big ? '#ffd257' : '#ffffff';
      fitBothSides(ctx, this.rule[0], SPOT.x, SPOT.y, 262, 720, big ? 84 : 92, { color: col, glow: big ? 'rgba(255,180,40,0.95)' : 'rgba(255,220,140,0.8)' });
      fitBothSides(ctx, this.rule[1], SPOT.x, SPOT.y, 346, 640, 40, { weight: '600', color: '#e3f5e6', glow: 'rgba(0,0,0,0.9)' });
      ctx.restore();
    }

    this.fx.render(ctx);

    if (this.flash > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = this.flash * 0.35;
      ctx.fillStyle = '#ffcf5a';
      ctx.fillRect(0, 0, this.W, this.H);
      ctx.restore();
    }
  }

  // A hovered ring card: slides out of the ring, lifts with a wobble and curls its corner up to
  // show a sliver of its face.
  drawPeek(ctx, s) {
    const k = s.pop, t = this.time;
    const out = k * 46, x = s.x + Math.cos(s.a) * out, y = s.y + Math.sin(s.a) * out;
    const rot = s.rot + Math.sin(t * 7) * 0.04 * k, sc = RING_SCALE * (1 + 0.18 * k);
    const w = CARD_W * sc, h = CARD_H * sc;
    hoverFrame(ctx, x, y, w, h, k, { rgb: '255,215,120', t, rot, r: 10 });
    drawCard(ctx, null, x, y, { scale: sc, rot, faceUp: false, lift: k * 0.9, glow: '#ffd977', glowAlpha: 0.6 * k });
    const c = w * 0.42 * k, cy = -h / 2; // corner curl size; -y is the card's outer end (toward the players)
    if (c < 3) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    // the card's face showing under the lifted corner 
    ctx.beginPath();
    ctx.moveTo(w / 2, cy + c);
    ctx.lineTo(w / 2, cy);
    ctx.lineTo(w / 2 - c, cy);
    ctx.closePath();
    ctx.save();
    ctx.clip();
    ctx.rotate(-rot);
    ctx.translate(-x, -y);
    drawCard(ctx, s.card, x, y, { scale: sc, rot, shadow: false });
    ctx.restore();
    // the curled-back flap (card back colour) folded over the diagonal
    ctx.beginPath();
    ctx.moveTo(w / 2, cy + c);
    ctx.quadraticCurveTo(w / 2 - c * 0.55, cy + c * 0.55, w / 2 - c, cy);
    ctx.lineTo(w / 2 - c * 0.92, cy + c * 0.92);
    ctx.closePath();
    ctx.fillStyle = '#7d1420';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,225,160,0.9)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  // Top-down goblet: foot, jewelled gold rim, and a liquid pool that grows with every King.
  drawGoblet(ctx) {
    const { x, y } = RC, t = this.time;
    ctx.save();
    if (this.kings >= 4 || this.fill > 0.01) {
      const g = 0.4 + this.fill * 0.6 + (this.kings >= 4 ? 0.25 * Math.sin(t * 6) : 0);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = clamp(g, 0, 1) * 0.6;
      ctx.drawImage(glowSprite('255,190,80'), x - 260, y - 260, 520, 520);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    }
    // shadow + foot
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.arc(x + 14, y + 16, 156, 0, Math.PI * 2);
    ctx.fill();
    const foot = ctx.createRadialGradient(x - 50, y - 50, 20, x, y, 152);
    foot.addColorStop(0, '#d9a441');
    foot.addColorStop(1, '#6e4a12');
    ctx.fillStyle = foot;
    ctx.beginPath();
    ctx.arc(x, y, 150, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,230,160,0.5)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, 142, 0, Math.PI * 2);
    ctx.stroke();
    // bowl rim
    const rim = ctx.createRadialGradient(x - 60, y - 60, 10, x, y, 132);
    rim.addColorStop(0, '#fff2b8');
    rim.addColorStop(0.5, '#e6b445');
    rim.addColorStop(1, '#8a5c14');
    ctx.fillStyle = rim;
    ctx.beginPath();
    ctx.arc(x, y, 130, 0, Math.PI * 2);
    ctx.fill();
    // interior
    const inner = ctx.createRadialGradient(x + 20, y + 20, 10, x, y, 110);
    inner.addColorStop(0, '#3a1216');
    inner.addColorStop(1, '#100306');
    ctx.fillStyle = inner;
    ctx.beginPath();
    ctx.arc(x, y, 108, 0, Math.PI * 2);
    ctx.fill();
    // liquid
    const lr = 18 + 88 * clamp(this.fill, 0, 1);
    const liq = ctx.createRadialGradient(x - lr * 0.3, y - lr * 0.3, 2, x, y, lr);
    liq.addColorStop(0, '#ff6a5a');
    liq.addColorStop(0.6, '#b3122a');
    liq.addColorStop(1, '#5e0612');
    ctx.fillStyle = liq;
    ctx.beginPath();
    ctx.arc(x, y, lr, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,200,190,0.35)';
    ctx.lineWidth = 2;
    for (let k = 0; k < 3; k++) {
      const rr = ((t * 22 + k * (lr / 3)) % lr);
      ctx.globalAlpha = 1 - rr / lr;
      ctx.beginPath();
      ctx.arc(x, y, rr, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // gems on the rim
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const gx = x + Math.cos(a) * 119, gy = y + Math.sin(a) * 119;
      ctx.fillStyle = i % 2 ? '#1faa59' : '#d81b3c';
      ctx.beginPath();
      ctx.arc(gx, gy, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.beginPath();
      ctx.arc(gx - 2.5, gy - 2.5, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    // specular highlight
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(x, y, 126, Math.PI * 1.1, Math.PI * 1.45);
    ctx.stroke();
    ctx.restore();
  }

  // Four crowns around the goblet: lit for each King drawn (two face each side of the table).
  drawCrowns(ctx) {
    const spots = [[-180, 118, 0], [180, -118, Math.PI], [180, 118, 0], [-180, -118, Math.PI]];
    spots.forEach(([dx, dy, rot], i) => {
      const lit = i < this.kings;
      ctx.save();
      ctx.translate(RC.x + dx, RC.y + dy);
      ctx.rotate(rot);
      if (lit) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.7;
        ctx.drawImage(glowSprite('255,200,80'), -55, -55, 110, 110);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
      }
      ctx.beginPath();
      ctx.moveTo(-28, 16);
      ctx.lineTo(-32, -16);
      ctx.lineTo(-15, -2);
      ctx.lineTo(0, -24);
      ctx.lineTo(15, -2);
      ctx.lineTo(32, -16);
      ctx.lineTo(28, 16);
      ctx.closePath();
      ctx.fillStyle = lit ? '#ffd257' : 'rgba(255,255,255,0.06)';
      ctx.fill();
      ctx.strokeStyle = lit ? '#fff3c4' : 'rgba(255,220,140,0.45)';
      ctx.lineWidth = 3;
      ctx.lineJoin = 'round';
      ctx.stroke();
      if (lit) {
        ctx.fillStyle = '#d81b3c';
        ctx.beginPath();
        ctx.arc(0, 6, 5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    });
  }
}
