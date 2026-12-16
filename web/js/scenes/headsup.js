// HEADS UP
// Describe-the-word party game. One player is the guesser and stands on one long side. The word
// card faces AWAY from them: toward the opposite long side (the describers) and both ends; no
// copy faces the guesser. The describers act / describe / hum it and press CORRECT or PASS on
// their side. 60-second turns; the two teams alternate for 3 turns each; most words wins.
// Modes: Describe it, Act it out, Hum it (songs), Colorado. Words never repeat in a session.

import { Sparkles, glowSprite, clamp } from '../fx.js';
import { sfx } from '../sfx.js';
import { Confetti, TouchButton, drawButton, drawTimerRing, popText, shade, font } from './games-common.js';
import { face, label, panel, Btn, drawBtn, Shake, roundRect } from './arcade-common.js';
import { DECKS, MODES, modesFor } from './headsup-decks.js';

const TURN_S = 60;
const TURNS_EACH = 3;
const TEAMS = [
  { name: 'TEAM HOLLY', rgb: '255,80,100', hex: '#ff5064' },
  { name: 'TEAM IVY', rgb: '70,230,140', hex: '#46e68c' },
];
const TEAM_NAMES = { christmas: ['TEAM HOLLY', 'TEAM IVY'], newyear: ['TEAM POP', 'TEAM FIZZ'] };
const USED = new Set(); // words already shown this session (survives switching scenes)

// Text that shrinks to fit a width.
function fitLabel(g, text, x, y, maxW, size, opts = {}) {
  g.save();
  g.font = font(size, opts.weight || 900);
  const w = g.measureText(text).width;
  g.restore();
  const s = w > maxW ? Math.max(size * 0.45, (size * maxW) / w) : size;
  label(g, text, x, y, { ...opts, size: s });
}

// A rectangular chip whose label reads from both long sides; hit-tested as a circle.
class Chip {
  constructor(x, y, w, h) { this.w = w; this.h = h; this.btn = new TouchButton(x, y, Math.min(w, h) * 0.55, { cooldown: 0.5, pad: 20 }); }
  get x() { return this.btn.x; }
  get y() { return this.btn.y; }
  update(dt, field, W, H) { return this.btn.update(dt, field, W, H); }
  draw(ctx, text, { rgb = '255,255,255', on = false } = {}) {
    const { x, y, w, h } = this, b = this.btn;
    ctx.save();
    if (on) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.6;
      ctx.drawImage(glowSprite(rgb, 128), x - w, y - h * 1.5, w * 2, h * 3);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    }
    roundRect(ctx, x - w / 2, y - h / 2, w, h, 22);
    ctx.fillStyle = on ? `rgba(${rgb},0.45)` : `rgba(6,10,22,${0.78 - b.hot * 0.2})`;
    ctx.fill();
    ctx.lineWidth = on ? 6 : 3;
    ctx.strokeStyle = `rgba(${rgb},${on ? 1 : 0.6 + b.hot * 0.4})`;
    ctx.stroke();
    ctx.restore();
    for (const rot of [0, Math.PI]) face(ctx, x, y, rot, (g) => fitLabel(g, text, 0, h * 0.22, w - 20, 28, { color: '#fff', outline: 0.1 }));
  }
}

export default class HeadsUpScene {
  static id = 'headsup';
  static touchFx = 'touch'; // touch FX layer: trails + ripples, no cup glow (cups / table are game pieces)
  static title = 'Heads Up';
  static kind = 'game';
  static ownSounds = true;
  static backdrop = { image: 'bg-headsup.jpg', fx: 'still', dim: 0.7, snow: 0.08, veil: 0.32, atmos: [0.03, 0.08, 0.1], vignette: 0.45, edgeFrost: 0.2 };
  static rules = {
    goal: 'Get your guesser to say as many words as you can in 60 seconds.',
    lines: [
      'Pick a mode and a deck, then the guesser touches GUESSER HERE on their side',
      'The word shows on the far side and the ends only. Guesser: no peeking!',
      'Everyone else describes, acts or hums it, then taps CORRECT (green) or PASS (orange)',
      'Teams take turns, 3 turns each. Most words wins; the losing team drinks',
      'Say the word itself (or any part of it) and it\'s a pass',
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
    this.time = 0;
    this.modeChips = MODES.map((m, i) => new Chip(W / 2 + (i - 1.5) * 270, H / 2 - 82, 245, 120));
    this.deckChips = [];
    this.guessBtns = [new Btn(W / 2 + 620, H - 175, 88, { cooldown: 1 }), new Btn(W / 2 - 620, 175, 88, { cooldown: 1 })];
    this.goBtn = new TouchButton(W / 2, H / 2, 100, { cooldown: 1 });
    this.modes = modesFor(app.config.theme);
    this.mode = this.modes[0];
    this.deck = this.mode.decks[0];
    this.guesser = 0; // 0 = bottom long side, 1 = top
    this.layoutDecks();
    this.reset();
  }

  layoutDecks() {
    const { W, H } = this, n = this.mode.decks.length;
    this.deckChips = this.mode.decks.map((id, i) => new Chip(W / 2 + (i - (n - 1) / 2) * 255, H / 2 + 82, 235, 120));
  }

  reset() {
    // Theme is read here (it can change between games): NYE swaps the Holiday / Songs / Mix decks.
    const modes = modesFor(this.app.config.theme);
    const nye = (this.app.config.theme || 'newyear') !== 'christmas';
    TEAM_NAMES[nye ? 'newyear' : 'christmas'].forEach((n, i) => { TEAMS[i].name = n; });
    // NYE: a disco dance floor instead of the candy-cane backdrop
    if (nye !== this.nye) {
      this.nye = nye;
      const B = HeadsUpScene.backdrop;
      this.app.backdrop?.tweak?.(nye ? { image: 'bg-disco.jpg', dim: 0.6, veil: 0.32, atmos: [0.06, 0.03, 0.08] } : { image: B.image, dim: B.dim, veil: B.veil, atmos: B.atmos });
    }
    if (modes !== this.modes) {
      const mi = this.modes.indexOf(this.mode), di = this.mode.decks.indexOf(this.deck);
      this.modes = modes;
      this.mode = modes[Math.max(0, mi)];
      this.deck = this.mode.decks[Math.max(0, di)];
      this.layoutDecks();
    }
    this.state = 'setup'; // setup | ready | count | play | summary | final
    this.stateT = 0;
    this.scores = [0, 0];
    this.turn = 0; // turns played so far
    this.got = [];
    this.passed = [];
    this.word = null;
    this.flash = null;
  }

  go(s) { this.state = s; this.stateT = 0; }
  get team() { return this.turn % 2; }
  get dSide() { return 1 - this.guesser; } // describers' long side
  rotOf(side) { return side === 0 ? 0 : Math.PI; }

  draw() {
    const words = DECKS[this.deck].words;
    let pool = words.filter((w) => !USED.has(w) && w !== this.word);
    if (!pool.length) { for (const w of words) USED.delete(w); pool = words.filter((w) => w !== this.word); }
    this.word = pool[(Math.random() * pool.length) | 0];
    USED.add(this.word);
    this.wordT = 0;
  }

  startGame(side) {
    this.guesser = side;
    this.scores = [0, 0];
    this.turn = 0;
    this.app.stats && this.app.stats.event('game-start', { game: 'headsup' });
    sfx.play('chime');
    this.go('ready');
  }

  // describers' button frame: local (lx, ly) facing the describers -> canvas
  dPos(lx, ly) {
    const { W, H } = this;
    return this.dSide === 0 ? [W / 2 + lx, H / 2 + ly] : [W / 2 - lx, H / 2 - ly];
  }

  placePlayButtons() {
    const [cx, cy] = this.dPos(600, 300), [px, py] = this.dPos(-600, 300);
    this.okBtn = new Btn(cx, cy, 95, { cooldown: 0.8 });
    this.passBtn = new Btn(px, py, 85, { cooldown: 0.8 });
  }

  answer(ok) {
    const { W, H } = this;
    const b = ok ? this.okBtn : this.passBtn;
    (ok ? this.got : this.passed).push(this.word);
    if (ok) {
      this.scores[this.team]++;
      sfx.play('win', { vol: 0.7 });
      sfx.play('sparkle');
      this.confetti.burst(W / 2, H / 2, 90, 900);
      this.fx.ring(W / 2, H / 2, { color: '60,255,130', radius: 700, life: 0.7, width: 22 });
      this.app.backdrop.splash(0.5, 0.5, 1.8, 3);
      this.shake.kick(8);
    } else {
      sfx.play('whoosh', { pitch: 0.8 });
      this.fx.ring(b.x, b.y, { color: '255,160,40', radius: 300, life: 0.5, width: 14 });
    }
    this.fx.burst(b.x, b.y, { count: 40, color: ok ? '80,255,140' : '255,170,60', speed: 500, life: 0.7, size: 22 });
    this.flash = { ok, t: 0 };
    this.draw();
  }

  endTurn() {
    sfx.play('horn');
    const n = this.got.length, team = TEAMS[this.team].name;
    const st = this.app.stats;
    if (st) {
      st.event('score', { game: 'headsup', who: team, n });
      if (n >= 8) st.event('highlight', { game: 'headsup', text: `Heads Up: ${team} got ${n} words in 60 seconds (${this.mode.title.toLowerCase()})` });
    }
    this.turn++;
    this.go('summary');
  }

  finish() {
    const [a, b] = this.scores;
    const win = a === b ? -1 : a > b ? 0 : 1;
    this.winner = win;
    sfx.play('cheer');
    this.confetti.burst(this.W / 2, this.H / 2, 260, 1300);
    this.app.stats && this.app.stats.event('game-end', { game: 'headsup', winner: win < 0 ? 'tie' : TEAMS[win].name, detail: `${a}-${b} (${DECKS[this.deck].title})` });
    this.go('final');
  }

  update(dt, field) {
    const { W, H } = this;
    this.time += dt;
    this.stateT += dt;
    this.fx.update(dt);
    this.confetti.update(dt);
    this.shake.update(dt);
    if (this.flash) { this.flash.t += dt; if (this.flash.t > 0.9) this.flash = null; }
    // the centre button is updated every frame so its release/re-arm state stays current
    const goPressed = this.goBtn.update(dt, field, W, H);

    if (this.state === 'setup') {
      this.modeChips.forEach((c, i) => {
        if (c.update(dt, field, W, H) && this.mode !== this.modes[i]) {
          this.mode = this.modes[i];
          this.deck = this.mode.decks[0];
          this.layoutDecks();
          sfx.play('click');
        }
      });
      this.deckChips.forEach((c, i) => { if (c.update(dt, field, W, H)) { this.deck = this.mode.decks[i]; sfx.play('card'); } });
      for (let s = 0; s < 2; s++) if (this.guessBtns[s].update(dt, field, W, H)) { this.startGame(s); break; }
      return;
    }
    if (this.state === 'ready') {
      if (this.stateT > 0.8 && goPressed) { sfx.play('click'); this.go('count'); }
      return;
    }
    if (this.state === 'count') {
      const k = Math.floor(this.stateT);
      if (k !== this._lastCount) { this._lastCount = k; sfx.play(k < 3 ? 'tick' : 'horn', { pitch: 1 + k * 0.1 }); }
      if (this.stateT >= 3) {
        this.got = [];
        this.passed = [];
        this.placePlayButtons();
        this.draw();
        this.left = TURN_S;
        this.go('play');
      }
      return;
    }
    if (this.state === 'play') {
      this.wordT += dt;
      const before = Math.ceil(this.left);
      this.left -= dt;
      if (this.left <= 10 && Math.ceil(this.left) !== before) sfx.play('tick', { pitch: 1.3, vol: 0.8 });
      if (this.okBtn.update(dt, field, W, H)) this.answer(true);
      else if (this.passBtn.update(dt, field, W, H)) this.answer(false);
      if (this.left <= 0) this.endTurn();
      return;
    }
    if (this.state === 'summary') {
      if (this.stateT > 2 && goPressed) {
        sfx.play('click');
        if (this.turn >= TURNS_EACH * 2) this.finish(); else this.go('ready');
      }
      return;
    }
    if (this.state === 'final' && this.stateT > 3 && goPressed) { sfx.play('click'); this.reset(); }
  }

  onEvent() {}

  // ------------------------------------------------------------------ drawing
  render(ctx) {
    ctx.save();
    this.shake.apply(ctx);
    if (this.state === 'setup') this.drawSetup(ctx);
    else if (this.state === 'ready' || this.state === 'count') this.drawReady(ctx);
    else if (this.state === 'play') this.drawPlay(ctx);
    else if (this.state === 'summary') this.drawSummary(ctx);
    else if (this.state === 'final') this.drawFinal(ctx);
    this.fx.render(ctx);
    this.confetti.render(ctx);
    ctx.restore();
  }

  drawScoreTags(ctx) {
    const { W, H } = this;
    for (let s = 0; s < 2; s++) {
      const [x, y, rot] = s === 0 ? [330, H - 52, 0] : [W - 330, 52, Math.PI];
      face(ctx, x, y, rot, (g) => {
        panel(g, -250, -34, 500, 68, { rgb: '255,255,255', alpha: 0.75, r: 34, rim: 0.4 });
        label(g, `${TEAMS[0].name.slice(5)} ${this.scores[0]}`, -120, 1, { size: 32, color: TEAMS[0].hex });
        label(g, `${TEAMS[1].name.slice(5)} ${this.scores[1]}`, 120, 1, { size: 32, color: TEAMS[1].hex });
      });
    }
  }

  drawSetup(ctx) {
    const { W, H } = this, t = this.time;
    shade(ctx, W / 2, H / 2, 1500, 520, 0.7);
    for (const rot of [0, Math.PI]) {
      face(ctx, W / 2, H / 2, rot, (g) => {
        label(g, 'HEADS UP!', 0, 290, { size: 72, color: '#fff', glow: '#ffb040' });
        label(g, 'Pick a mode and a deck (top row: mode)', 0, 200, { size: 28, weight: 700, color: '#dff' });
      });
    }
    this.modeChips.forEach((c, i) => c.draw(ctx, this.modes[i].title, { rgb: '255,190,80', on: this.mode === this.modes[i] }));
    this.deckChips.forEach((c, i) => { const d = DECKS[this.mode.decks[i]]; c.draw(ctx, d.title, { rgb: d.rgb, on: this.deck === this.mode.decks[i] }); });
    for (let s = 0; s < 2; s++) {
      const b = this.guessBtns[s];
      drawBtn(ctx, b, ['GUESSER', 'HERE: GO'], { rgb: '120,220,255', rot: this.rotOf(s), t, size: 0.24 });
      face(ctx, b.x, b.y, this.rotOf(s), (g) => label(g, 'Guesser touches this', 0, -b.r - 40, { size: 28, weight: 800, color: '#bfefff' }));
    }
  }

  drawReady(ctx) {
    const { W, H } = this, t = this.time;
    const tm = TEAMS[this.team], round = Math.floor(this.turn / 2) + 1;
    this.drawScoreTags(ctx);
    for (let s = 0; s < 2; s++) {
      const guesser = s === this.guesser;
      face(ctx, W / 2, H / 2, this.rotOf(s), (g) => {
        shade(g, 0, 250, 1100, 260, 0.75);
        label(g, `${tm.name} · TURN ${round} of ${TURNS_EACH}`, 0, 175, { size: 46, color: tm.hex, glow: `rgb(${tm.rgb})` });
        label(g, guesser ? 'GUESSER: stand on THIS side. Don\'t look at the far side!' : `Guesser stands on the OTHER side. You: ${this.mode.how}`, 0, 240, { size: 30, weight: 800, color: '#fff' });
        label(g, `${this.mode.title} · ${DECKS[this.deck].title} · 60 seconds`, 0, 290, { size: 28, weight: 700, color: '#cde' });
      });
    }
    if (this.state === 'ready') drawButton(ctx, this.goBtn, 'GO!', { rgb: tm.rgb, t, size: 0.36 });
    else popText(ctx, String(3 - Math.floor(this.stateT)), W / 2, H / 2, 0, this.stateT % 1, 150, { glow: tm.hex });
  }

  drawPlay(ctx) {
    const { W, H } = this, t = this.time, tm = TEAMS[this.team];
    const d = DECKS[this.deck];
    const k = clamp(this.wordT * 5, 0, 1);
    this.drawScoreTags(ctx);
    // flash wash
    if (this.flash) {
      const a = (1 - this.flash.t / 0.9) * 0.35;
      ctx.fillStyle = this.flash.ok ? `rgba(40,255,120,${a})` : `rgba(255,150,30,${a * 0.7})`;
      ctx.fillRect(0, 0, W, H);
    }
    drawTimerRing(ctx, W / 2, H / 2, 82, this.left / TURN_S, String(Math.ceil(Math.max(0, this.left))), { warn: this.left < 10, t });
    // the card for the describers (far side) and both ends; nothing faces the guesser
    const dRot = this.rotOf(this.dSide);
    face(ctx, W / 2, H / 2, dRot, (g) => {
      g.save();
      g.translate(0, 270);
      g.scale(0.85 + 0.15 * k, 0.85 + 0.15 * k);
      shade(g, 0, 0, 1000, 330, 0.6);
      panel(g, -440, -105, 880, 210, { rgb: d.rgb, alpha: 0.9, r: 30, rim: 1 });
      label(g, d.title.toUpperCase(), 0, -72, { size: 26, weight: 800, color: `rgb(${d.rgb})`, outline: 0 });
      fitLabel(g, this.word, 0, 10, 820, 84, { color: '#fff', glow: `rgb(${d.rgb})` });
      label(g, this.mode.how, 0, 78, { size: 26, weight: 700, color: '#dde', outline: 0 });
      g.restore();
      label(g, `${this.got.length} correct`, 0, 120, { size: 32, color: '#9fffc0' });
    });
    for (const [x, rot] of [[165, Math.PI / 2], [W - 165, -Math.PI / 2]]) {
      face(ctx, x, H / 2, rot, (g) => {
        shade(g, 0, 0, 900, 260, 0.6);
        panel(g, -400, -80, 800, 160, { rgb: d.rgb, alpha: 0.88, r: 26, rim: 0.9 });
        fitLabel(g, this.word, 0, 0, 740, 64, { color: '#fff', glow: `rgb(${d.rgb})` });
      });
    }
    // describers' buttons
    drawBtn(ctx, this.okBtn, 'CORRECT', { rgb: '60,235,120', rot: dRot, t, size: 0.27 });
    drawBtn(ctx, this.passBtn, 'PASS', { rgb: '255,160,40', rot: dRot, t, size: 0.32 });
    // the guesser's view: timer, count, no word
    face(ctx, W / 2, H / 2, this.rotOf(this.guesser), (g) => {
      shade(g, 0, 250, 900, 260, 0.6);
      label(g, 'GUESS!', 0, 190, { size: 72, color: '#fff', glow: tm.hex });
      label(g, `${this.got.length} correct · ${this.passed.length} passed`, 0, 268, { size: 36, weight: 800, color: '#fff' });
      if (this.flash && this.flash.ok) label(g, 'CORRECT! +1', 0, 330, { size: 44, color: '#5cff98', glow: '#20ff70', alpha: 1 - this.flash.t / 0.9 });
    });
  }

  drawWordList(g, title, words, x, rgb) {
    label(g, `${title} (${words.length})`, x, 182, { size: 30, color: `rgb(${rgb})` });
    const per = 6, show = words.slice(0, per * 2);
    show.forEach((w, i) => {
      const col = Math.floor(i / per), row = i % per;
      fitLabel(g, w, x + (col - (show.length > per ? 0.5 : 0)) * 290, 215 + row * 28, 275, 25, { weight: 700, color: '#fff', outline: 0.12 });
    });
    if (words.length > show.length) label(g, `+${words.length - show.length} more`, x, 215 + per * 28, { size: 22, color: '#ccc' });
  }

  drawSummary(ctx) {
    const { W, H } = this, t = this.time;
    const tm = TEAMS[(this.turn - 1) % 2];
    this.drawScoreTags(ctx);
    for (let s = 0; s < 2; s++) {
      face(ctx, W / 2, H / 2, this.rotOf(s), (g) => {
        panel(g, -640, 112, 1280, 272, { rgb: tm.rgb, alpha: 0.82, r: 28 });
        label(g, `${tm.name}: ${this.got.length} correct`, 0, 142, { size: 34, color: tm.hex, glow: `rgb(${tm.rgb})` });
        this.drawWordList(g, 'GOT IT', this.got, -320, '90,255,150');
        this.drawWordList(g, 'PASSED', this.passed, 320, '255,170,70');
      });
    }
    if (this.stateT > 2) drawButton(ctx, this.goBtn, this.turn >= TURNS_EACH * 2 ? 'RESULTS' : 'NEXT', { rgb: '255,255,255', t, size: 0.27 });
  }

  drawFinal(ctx) {
    const { W, H } = this, t = this.time, w = this.winner;
    this.drawScoreTags(ctx);
    for (let s = 0; s < 2; s++) {
      face(ctx, W / 2, H / 2, this.rotOf(s), (g) => {
        shade(g, 0, 240, 1100, 300, 0.8);
        if (w < 0) label(g, 'IT\'S A TIE! Everyone drinks', 0, 200, { size: 64, color: '#fff', glow: '#ffd040' });
        else {
          label(g, `${TEAMS[w].name} WINS!`, 0, 190, { size: 78, color: TEAMS[w].hex, glow: `rgb(${TEAMS[w].rgb})` });
          label(g, `${this.scores[w]} to ${this.scores[1 - w]} · ${TEAMS[1 - w].name} drinks!`, 0, 270, { size: 36, weight: 800, color: '#fff' });
        }
      });
    }
    if (this.stateT > 3) drawButton(ctx, this.goBtn, 'AGAIN', { rgb: '255,200,80', t, size: 0.3 });
  }
}
