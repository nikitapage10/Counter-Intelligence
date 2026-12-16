// PARTY PROMPTS
// A prompt-card party game. Four mode tabs sit on the centre line (two each end of the island):
// Never Have I Ever, Most Likely To, Truth or Drink, and Categories. Tap the big glowing deck
// in the middle to draw; the card slides in and flips, with the prompt printed once for each
// side of the table. Tap the card for the next one. Categories adds a 10-second countdown ring
// (tap the card to pass to the next player and restart it); when it runs out, whoever is stuck drinks.
// Each mode's deck never repeats a prompt until it has been used up.
// Two states: a hand HOVERING over the deck makes the top card slide out toward it and lift (a
// peek); TOUCHING draws, and the card flies out from that hand. Hovering over a dealt card lifts
// its corner with "tap for next" / "tap to pass"; hovering a tab pre-lights it. Only touch acts.
// Hybrid look: photo-real walnut floor with gold ribbon and tree skirt under a warm veil; cards and tabs float on dark halos.
// New Year's Eve mode (config.theme !== 'christmas'): New Year's prompts and a champagne-bubbles backdrop (swapped in reset()).

import { sfx } from '../sfx.js';
import { Sparkles, glowSprite, clamp, rand, loadImage } from '../fx.js';
import {
  PressTarget, Deck, rectHit, circleHit, fitText, drawLines, bothSides, roundRect, snowflakePath,
  shade, Motes, easeOutBack, easeInCubic, ICE, GOLD, hoverFrame,
} from './party-common.js';
import { Hands } from './hands.js';

const NEVER = [
  'sent a text to the wrong person', 'pretended to know the words to a song', 're-gifted a present',
  'fallen asleep at a party', 'sung karaoke in front of strangers', 'burned a holiday dinner',
  'eaten a whole tray of cookies by myself', 'got lost even while using GPS', 'binge-watched an entire series in one weekend',
  'snooped for my presents before the holidays', 'laughed so hard a drink came out of my nose',
  "forgotten someone's name seconds after meeting them", "waved back at someone who wasn't waving at me",
  'stayed up all night to watch the sunrise', 'walked straight into a glass door', 'faked being sick to skip something',
  'cried at a TV commercial', 'hidden in the bathroom at a party', 'eaten food that fell on the floor',
  'tried to cut my own hair', 'kissed someone under the mistletoe', 'faked a phone call to escape a conversation',
  'broken something and let someone else take the blame', 'left a date early because it was that bad',
  'danced on a table', 'sent a voice note longer than three minutes', "accidentally liked someone's very old photo",
  'opened a present early and re-wrapped it', "forgotten a close friend's birthday",
  'said "you too" when a waiter said "enjoy your meal"', 'eaten cereal for dinner', 'gone skinny-dipping',
  'pretended to like a gift I secretly hated', 'gotten a song stuck in my head for a whole week',
  'locked myself out of my own home', 'worn pyjamas to the grocery store',
];

const LIKELY = [
  'become famous', 'survive a zombie apocalypse', 'cry during a holiday movie', 'forget where they parked',
  'win a reality TV show', 'start a dance-off tonight', 'still be at this party at 3 a.m.',
  'eat the last cookie without asking', 'get lost in their own neighbourhood', 'set off the smoke alarm while cooking',
  'talk their way into a VIP section', 'adopt ten cats', 'become a millionaire', 'fall asleep first tonight',
  'reply-all to the entire office by mistake', 'wear socks with sandals', 'show up late to their own wedding',
  'befriend a stranger in the bathroom line', 'go viral online', 'laugh at exactly the wrong moment',
  'have a secret talent nobody knows about', 'secretly still believe in Santa', 'move to another country on a whim',
  'flip the board when losing a board game', 'argue with a stranger online', 'buy themselves a gift while shopping for others',
  'lose their phone tonight', 'sing in the shower loud enough for the neighbours', 'know every word to every holiday song',
  'end up on the naughty list', 'be first on the dance floor', 'trip over absolutely nothing', 'host the next party',
  'take 200 selfies in one night', 'give the best gifts', 'get stuck in a chimney',
];

const TRUTH = [
  "What's the most embarrassing thing on your phone right now?", "What's the worst gift you've ever received?",
  "What's a secret talent nobody here knows about?", "What's the most childish thing you still do?",
  'Who was your first celebrity crush?', "What's the biggest excuse you've made to get out of plans?",
  "What's the last thing you searched online?", 'Show everyone the last photo in your camera roll.',
  "What's your most irrational fear?", "What's the worst date you've ever been on?",
  "What's the cheesiest pickup line you've ever used?", 'Who here would survive longest in the wilderness?',
  "What's the pettiest thing you've ever done?", "What's a food you secretly hate but pretend to like?",
  "What's the most money you've wasted on something useless?", 'Read your last text message out loud.',
  "What's your guilty-pleasure song?", "What's something you've never told your parents?",
  "What's the weirdest dream you've had lately?", 'If you could swap lives with someone here for a day, who would it be?',
  "What's the most trouble you got into as a kid?", 'Have you ever re-gifted a present? Who got it?',
  "What's your worst habit?", "What's the most awkward thing that's happened to you at a party?",
  'Who here gives the best hugs?', "What's the strangest thing you believed as a child?",
  'Which app do you waste the most time on?', "What's the worst haircut you've ever had?",
  "What's your most-used emoji, and why?", "Which New Year's resolution did you break the fastest?",
  'Who was the last person you looked up on social media?', "What's the most embarrassing nickname you've had?",
  "What's something you do home alone that you'd never do in public?", "What's the nicest thing a stranger has done for you?",
  'Who in this room do you think knows you best?', "What's a holiday tradition you secretly can't stand?",
];

const CATS = [
  'Types of cheese', 'Christmas movies', 'Holiday songs', 'Things in a stocking', "Santa's reindeer",
  'Cocktails', 'Pizza toppings', 'Board games', 'Countries in Europe', 'Disney characters',
  'Breakfast cereals', 'Car brands', 'Things that are cold', 'Ice cream flavours', 'Pixar movies',
  'Dog breeds', 'Fast food chains', 'Things in a kitchen', 'Winter sports', 'Superheroes',
  'Types of pasta', 'Things that are red', 'Words that rhyme with "snow"', 'TV sitcoms', 'Holiday foods',
  'Cities in the USA', 'Card games', 'Things with wheels', 'Musical instruments', 'Arctic animals',
  'Social media apps', 'Things that sparkle', 'Types of shoes', 'Kinds of wine', 'Famous wizards',
  'Things you put on a tree',
];

// ---------------------------------------------------------------- New Year's Eve decks
// Used when config.theme is not 'christmas': the Christmas-only prompts are dropped and
// New Year's ones are added; everything general stays.
const XMAS_ONLY = new Set([
  're-gifted a present', 'burned a holiday dinner', 'snooped for my presents before the holidays',
  'kissed someone under the mistletoe', 'opened a present early and re-wrapped it', 'pretended to like a gift I secretly hated',
  'cry during a holiday movie', 'secretly still believe in Santa', 'buy themselves a gift while shopping for others',
  'know every word to every holiday song', 'end up on the naughty list', 'give the best gifts', 'get stuck in a chimney',
  "What's the worst gift you've ever received?", 'Have you ever re-gifted a present? Who got it?',
  "What's a holiday tradition you secretly can't stand?",
  'Christmas movies', 'Holiday songs', 'Things in a stocking', "Santa's reindeer", 'Holiday foods', 'Things you put on a tree',
]);
const NEVER_NYE = [
  'broken a New Year\'s resolution before January 2nd', 'fallen asleep before midnight on New Year\'s Eve',
  'kissed a stranger at midnight', 'missed the countdown because I was in the bathroom',
  'spent New Year\'s Day on the couch with a hangover', 'made the same resolution three years in a row',
  'joined a gym in January and quit by February', 'counted down to midnight at the wrong time',
  'texted an ex at 12:01', 'done a Dry January (and actually finished it)', 'popped a champagne cork into a ceiling',
  'stayed up to watch the first sunrise of the year', 'written the wrong year on something in January',
];
const LIKELY_NYE = [
  'fall asleep before midnight', 'break their resolution first', 'cry during "Auld Lang Syne"',
  'miss the midnight kiss', 'spill champagne at midnight', 'still be partying at 3 a.m. on New Year\'s Day',
  'start the countdown at the wrong time', 'text their ex at 12:01', 'make a resolution they keep all year',
  'pop the champagne cork into someone\'s face', 'be first on the dance floor after midnight',
  'post a "new year, new me" photo tonight', 'sleep until noon on New Year\'s Day', 'kiss the wrong person at midnight',
];
const TRUTH_NYE = [
  "What's your New Year's resolution, and how long will it last?", "What was your best moment of 2026?",
  "What's something from 2026 you'd like to forget?", 'Who do you want to kiss at midnight?',
  "What's your boldest prediction for 2027?", "What's the worst New Year's Eve you've ever had?",
  "What's one thing you want to do in 2027 that you've never done?", "What's the dumbest thing you bought in 2026?",
  'Who in this room had the best year?', "What's a habit you're leaving behind in 2026?",
];
const CATS_NYE = [
  "New Year's resolutions people break", 'Things you do at midnight', 'Things that go "pop"', 'Party songs',
  'Kinds of champagne and sparkling wine', 'Big news stories of 2026', 'Things you find at a New Year\'s party',
  'Hangover cures', 'Countries that ring in the new year before us', 'Things people toast to',
  'Party foods', 'Words that rhyme with "cheer"',
];
const nyeList = (base, extra) => base.filter((p) => !XMAS_ONLY.has(p)).concat(extra);
const ITEMS = {
  christmas: [NEVER, LIKELY, TRUTH, CATS],
  newyear: [nyeList(NEVER, NEVER_NYE), nyeList(LIKELY, LIKELY_NYE), nyeList(TRUTH, TRUTH_NYE), nyeList(CATS, CATS_NYE)],
};

const MODES = [
  { name: 'Never Have I Ever', tab: ['Never Have', 'I Ever'], items: NEVER, color: ICE, header: 'Never have I ever…', footer: 'If you have, take a sip!', fmt: (p) => '…' + p },
  { name: 'Most Likely To', tab: ['Most', 'Likely To'], items: LIKELY, color: '255,140,170', header: "Who's most likely to…", footer: 'On three, everyone points. Most fingers drinks!', fmt: (p) => '…' + p + '?' },
  { name: 'Truth or Drink', tab: ['Truth', 'or Drink'], items: TRUTH, color: GOLD, header: 'Truth or Drink', footer: 'Answer honestly, or drink!', fmt: (p) => p },
  { name: 'Categories', tab: ['Categories'], items: CATS, color: '140,255,190', header: 'Categories', footer: 'Go around: name one each. Tap card to pass!', fmt: (p) => p },
];

const CARD_W = 840, CARD_H = 880;
const TAB_W = 215, TAB_H = 200;
const CAT_TIME = 10;

export default class PartyCardsScene {
  static id = 'partycards';
  static touchFx = 'touch'; // touch FX layer: trails + ripples, no cup glow (cups / table are game pieces)
  static title = 'Party Prompts';
  static kind = 'game';
  static backdrop = { image: 'bg-gifts.jpg', fx: 'still', dim: 0.75, snow: 0.2, vignette: 0.4, veil: 0.3, atmos: [0.22, 0.13, 0.06], edgeFrost: 0.3 };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.cx = this.W / 2;
    this.cy = this.H / 2;
    this.fx = new Sparkles();
    this.motes = new Motes(this.W, this.H, 50);
    this.sprIce = glowSprite(ICE);
    this.sprGold = glowSprite(GOLD);
    this.backImg = loadImage('card-back.png');
    // Tabs: two at each end of the centre line.
    const y = this.cy - TAB_H / 2;
    const xs = [55, 55 + TAB_W + 12, this.W - 55 - 2 * TAB_W - 12, this.W - 55 - TAB_W];
    this.tabs = MODES.map((m, i) => ({ x: xs[i], y, press: new PressTarget(rectHit(xs[i], y, TAB_W, TAB_H)) }));
    this.cardX = this.cx - CARD_W / 2;
    this.cardY = this.cy - CARD_H / 2;
    this.drawBtn = new PressTarget(circleHit(this.cx, this.cy, 260));
    this.cardBtn = new PressTarget(rectHit(this.cardX, this.cardY, CARD_W, CARD_H));
    this.mode = 0;
    this.time = 0;
    this.hands = new Hands();
    this.peek = { k: 0, x: this.cx, y: this.cy };
    this.reset();
  }

  reset() {
    // Theme is read here (it can change between rounds). NYE: New Year's prompts and a champagne backdrop.
    const nye = (this.app.config.theme || 'newyear') !== 'christmas';
    const lists = ITEMS[nye ? 'newyear' : 'christmas'];
    this.decks = MODES.map((m, i) => new Deck(lists[i]));
    if (nye !== this.nye) {
      this.nye = nye;
      this.app.backdrop?.tweak?.(nye
        ? { image: 'bg-champagne.jpg', dim: 0.6, veil: 0.42, atmos: [0.12, 0.08, 0.03] }
        : { image: PartyCardsScene.backdrop.image, dim: PartyCardsScene.backdrop.dim, veil: PartyCardsScene.backdrop.veil, atmos: PartyCardsScene.backdrop.atmos });
    }
    this.card = null; // {face, t, mode, timer, timeUp}
    this.leaving = []; // cards flying away
    this.busy = 0;
    this.tabBusy = 0;
  }

  // ----------------------------------------------------------------------------- game flow

  setMode(i) {
    if (i === this.mode && !this.card) return;
    this.mode = i;
    this.discard();
    const t = this.tabs[i];
    this.fx.burst(t.x + TAB_W / 2, this.cy, { count: 30, color: MODES[i].color, speed: 260, size: 20 });
    this.busy = 0.4;
    this.tabBusy = 0.5;
    this.splash(t.x + TAB_W / 2, this.cy, 0.6, 1);
    sfx.play('click', { x: (t.x + TAB_W / 2) / this.W });
    sfx.play('sparkle', { x: (t.x + TAB_W / 2) / this.W, vol: 0.4 });
  }

  discard() {
    if (this.card) this.leaving.push({ ...this.card, out: 0, dir: Math.random() < 0.5 ? -1 : 1 });
    this.card = null;
  }

  drawCard(from = null) {
    this.discard();
    const m = MODES[this.mode];
    const prompt = this.decks[this.mode].draw();
    this.card = { mode: this.mode, prompt, face: this.renderFace(m, m.fmt(prompt)), t: 0, timer: CAT_TIME, timeUp: false, from: Math.random() < 0.5 ? -1 : 1, src: from };
    this.busy = 0.75;
    this.splash(this.cx, this.cy, 0.8, 2);
    sfx.play('whoosh', { x: this.card.from < 0 ? 0.3 : 0.7, vol: 0.35 });
    sfx.play('card');
    this.revealSound = true;
  }

  splash(x, y, amount, size) {
    this.app.backdrop?.splash(x / this.W, y / this.H, amount, size);
  }

  timeUp() {
    const c = this.card;
    c.timeUp = true;
    c.face = this.renderFace(MODES[3], 'Whoever is stuck drinks!', { header: 'TIME!', footer: 'Tap for a new category', sub: c.prompt, alarm: true });
    this.fx.burst(this.cx, this.cy, { count: 120, color: '255,120,90', speed: 650, size: 30, life: 1.4 });
    this.fx.burst(this.cx, this.cy, { count: 60, color: GOLD, speed: 450, size: 24 });
    this.fx.ring(this.cx, this.cy, { color: '255,150,110', radius: 620, width: 18, life: 1.1 });
    this.busy = 0.8;
    this.splash(this.cx, this.cy, 2, 4);
    sfx.play('horn', { vol: 0.8 });
    sfx.play('buzz', { vol: 0.6 });
  }

  update(dt, field) {
    this.time += dt;
    this.busy = Math.max(0, this.busy - dt);
    this.tabBusy = Math.max(0, this.tabBusy - dt);
    const W = this.W, H = this.H;
    this.hands.update(dt, field, W, H);
    // hover peek target: the nearest hovering hand over the deck / the card
    const ph = this.hands.list.find((h) => h.state === 'hover' && (this.card ? this.cardBtn.hit(h.x, h.y) : Math.hypot(h.x - this.cx, h.y - this.cy) < 300));
    const pk = this.peek;
    pk.k += ((ph && this.busy <= 0 ? 1 : 0) - pk.k) * Math.min(1, dt * 8);
    if (ph) { pk.x = ph.x; pk.y = ph.y; pk.rot = ph.edgeRot; }

    this.tabs.forEach((t, i) => { t.press.enabled = this.tabBusy <= 0; if (t.press.update(dt, field, W, H)) this.setMode(i); });

    this.drawBtn.enabled = this.busy <= 0 && !this.card;
    this.cardBtn.enabled = this.busy <= 0 && !!this.card;
    if (this.drawBtn.update(dt, field, W, H)) {
      const at = this.drawBtn.where;
      this.drawCard(at ? { x: at.x, y: at.y } : null);
      this.fx.burst(this.cx, this.cy, { count: 50, color: MODES[this.mode].color, speed: 380, size: 22 });
      this.fx.ring(this.cx, this.cy, { color: MODES[this.mode].color, radius: 340 });
    }
    if (this.cardBtn.update(dt, field, W, H)) {
      const c = this.card;
      if (c.mode === 3 && !c.timeUp) {
        // Categories: tap passes to the next player and restarts the clock.
        c.timer = CAT_TIME;
        c.pulse = 1;
        sfx.play('click');
        sfx.play('chime', { pitch: 1.3, vol: 0.5 });
        this.fx.ring(this.cx, this.cy, { color: MODES[3].color, radius: 200, life: 0.6, width: 8 });
        this.busy = 0.5;
      } else {
        const at = this.cardBtn.where;
        this.drawCard(at ? { x: at.x, y: at.y } : null);
      }
    }

    const c = this.card;
    if (c) {
      c.t += dt;
      c.pulse = Math.max(0, (c.pulse || 0) - dt * 2);
      if (this.revealSound && c.t > 0.45) { this.revealSound = false; sfx.play('chime', { vol: 0.5 }); }
      if (c.mode === 3 && !c.timeUp && c.t > 0.75) {
        const sec = Math.ceil(c.timer);
        c.timer -= dt;
        if (Math.ceil(c.timer) < sec && sec <= 3) sfx.play('tick', { pitch: 1 + (3 - sec) * 0.15 });
        if (c.timer <= 0) { c.timer = 0; this.timeUp(); }
      }
    }
    for (let i = this.leaving.length - 1; i >= 0; i--) {
      this.leaving[i].out += dt / 0.5;
      if (this.leaving[i].out >= 1) this.leaving.splice(i, 1);
    }
    this.fx.update(dt);
    this.motes.update(dt);
  }

  onEvent(name, e) {
    if (name === 'bounce') this.fx.ring(this.cx, this.cy, { radius: 600, color: GOLD, life: 1, width: 12 });
  }

  // ------------------------------------------------------------------------------ rendering

  // Pre-render a card face: dark navy card, gold frame, prompt printed for both sides.
  renderFace(m, text, { header = m.header, footer = m.footer, sub = null, alarm = false } = {}) {
    const c = document.createElement('canvas');
    c.width = CARD_W;
    c.height = CARD_H;
    const g = c.getContext('2d');
    const col = alarm ? '255,120,90' : m.color;
    const grd = g.createRadialGradient(CARD_W / 2, CARD_H / 2, 40, CARD_W / 2, CARD_H / 2, CARD_W * 0.75);
    grd.addColorStop(0, alarm ? '#4a1420' : '#1c3768');
    grd.addColorStop(1, alarm ? '#1a0508' : '#081329');
    roundRect(g, 0, 0, CARD_W, CARD_H, 42);
    g.fillStyle = grd;
    g.fill();
    // faint snowflake watermark
    g.save();
    g.translate(CARD_W / 2, CARD_H / 2);
    g.strokeStyle = `rgba(${col},0.07)`;
    g.lineWidth = 16;
    g.lineCap = 'round';
    snowflakePath(g, 380, 1);
    g.stroke();
    g.restore();
    // linen grain + soft vignette for a printed-card feel
    g.save();
    roundRect(g, 0, 0, CARD_W, CARD_H, 42);
    g.clip();
    for (let k = 0; k < 2600; k++) {
      g.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},0.035)`;
      g.fillRect(Math.random() * CARD_W, Math.random() * CARD_H, 2, 2);
    }
    const vg = g.createRadialGradient(CARD_W * 0.35, CARD_H * 0.3, 60, CARD_W / 2, CARD_H / 2, CARD_W * 0.8);
    vg.addColorStop(0, 'rgba(255,255,255,0.08)');
    vg.addColorStop(1, 'rgba(0,0,0,0.35)');
    g.fillStyle = vg;
    g.fillRect(0, 0, CARD_W, CARD_H);
    g.restore();
    // gold-foil frame: metallic gradient with a dark keyline and a bright inner edge
    const foil = g.createLinearGradient(0, 0, CARD_W, CARD_H);
    foil.addColorStop(0, '#fff2b8');
    foil.addColorStop(0.22, '#c8902c');
    foil.addColorStop(0.45, '#ffe28a');
    foil.addColorStop(0.7, '#9a6a1c');
    foil.addColorStop(1, '#f6d77a');
    g.lineWidth = 10;
    g.strokeStyle = 'rgba(0,0,0,0.5)';
    roundRect(g, 14, 14, CARD_W - 28, CARD_H - 28, 32);
    g.stroke();
    g.lineWidth = 7;
    g.strokeStyle = foil;
    g.stroke();
    g.lineWidth = 1.5;
    g.strokeStyle = 'rgba(255,250,220,0.8)';
    roundRect(g, 18, 18, CARD_W - 36, CARD_H - 36, 29);
    g.stroke();
    g.lineWidth = 2.5;
    g.strokeStyle = `rgba(${col},0.8)`;
    roundRect(g, 30, 30, CARD_W - 60, CARD_H - 60, 24);
    g.stroke();
    // centre divider
    g.strokeStyle = `rgba(${GOLD},0.5)`;
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(70, CARD_H / 2);
    g.lineTo(CARD_W - 70, CARD_H / 2);
    g.stroke();

    const fit = fitText(g, text, CARD_W - 130, sub ? 135 : 220, { max: alarm ? 64 : 60, min: 30 });
    // Each half, measured from the centre line toward its reader: header, prompt, footer.
    for (const flip of [false, true]) {
      g.save();
      g.translate(CARD_W / 2, CARD_H / 2);
      if (flip) g.rotate(Math.PI);
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.save();
      g.font = `bold ${alarm ? 74 : 42}px Georgia, 'Times New Roman', serif`;
      g.fillStyle = alarm ? `rgb(${GOLD})` : `rgb(${col})`;
      g.shadowColor = `rgba(${col},0.9)`;
      g.shadowBlur = 18;
      g.fillText(header, 0, alarm ? 122 : 112);
      g.restore();
      g.save();
      g.translate(0, sub ? 262 : 255);
      drawLines(g, fit.lines, fit.lh, { font: fit.font, color: '#ffffff', glow: 'rgba(160,210,255,0.7)', blur: 12 });
      g.restore();
      if (sub) {
        g.font = 'italic 34px Georgia, serif';
        g.fillStyle = `rgba(${ICE},0.9)`;
        g.fillText(sub, 0, 345);
      }
      g.font = '600 28px system-ui, sans-serif';
      g.fillStyle = `rgba(${GOLD},0.92)`;
      g.fillText(footer, 0, 392);
      g.restore();
    }
    return c;
  }

  drawBack(ctx, w, h) {
    roundRect(ctx, -w / 2, -h / 2, w, h, 42);
    if (this.backImg.ready) {
      ctx.save();
      ctx.clip();
      const img = this.backImg;
      const s = Math.max(w / img.width, h / img.height);
      ctx.drawImage(img, -img.width * s / 2, -img.height * s / 2, img.width * s, img.height * s);
      ctx.restore();
    } else {
      const grd = ctx.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
      grd.addColorStop(0, '#8b1328');
      grd.addColorStop(1, '#3d0612');
      ctx.fillStyle = grd;
      ctx.fill();
      ctx.save();
      ctx.clip();
      ctx.strokeStyle = 'rgba(255,215,140,0.25)';
      ctx.lineWidth = 3;
      for (let k = -h; k < w + h; k += 46) {
        ctx.beginPath(); ctx.moveTo(-w / 2 + k, -h / 2); ctx.lineTo(-w / 2 + k - h, h / 2); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(-w / 2 + k - h, -h / 2); ctx.lineTo(-w / 2 + k, h / 2); ctx.stroke();
      }
      ctx.restore();
      ctx.strokeStyle = `rgba(${GOLD},0.95)`;
      ctx.lineWidth = Math.max(3, w * 0.012);
      ctx.lineCap = 'round';
      snowflakePath(ctx, Math.min(w, h) * 0.3, 1);
      ctx.stroke();
    }
    ctx.lineWidth = Math.max(3, w * 0.008);
    ctx.strokeStyle = `rgba(${GOLD},0.95)`;
    roundRect(ctx, -w / 2 + w * 0.02, -h / 2 + w * 0.02, w - w * 0.04, h - w * 0.04, 34);
    ctx.stroke();
  }

  render(ctx) {
    const { cx, cy } = this;
    // dark pools so tabs, deck and cards read on the photo
    shade(ctx, cx, cy, 1250, 1150, 0.6);
    shade(ctx, 55 + TAB_W + 6, cy, 2 * TAB_W + 220, TAB_H + 260, 0.55);
    shade(ctx, this.W - 55 - TAB_W - 6, cy, 2 * TAB_W + 220, TAB_H + 260, 0.55);
    this.motes.render(ctx, this.sprIce, this.sprGold, 0.6);
    this.renderTabs(ctx);

    if (!this.card) this.renderDeck(ctx);

    for (const l of this.leaving) {
      const k = easeInCubic(l.out);
      this.renderCard(ctx, l, cx + l.dir * k * 1300, cy + k * 60, l.dir * k * 0.6, 1, 1 - k * 0.5, true);
    }
    const c = this.card;
    if (c) {
      const k = clamp(c.t / 0.7, 0, 1);
      const e = easeOutBack(k);
      // flies out of the drawing hand (or in from an end when drawn some other way)
      let x = cx + c.from * (1 - e) * 1250, y = cy;
      if (c.src) { x = c.src.x + (cx - c.src.x) * e; y = c.src.y + (cy - c.src.y) * e; }
      const rot = c.from * (1 - e) * 0.5;
      const sc = c.src ? 0.35 + 0.65 * clamp(e, 0, 1.2) : 1;
      const lift = c.t > 0.7 ? this.peek.k : 0; // hovered: lifts toward the hand
      const flip = clamp((c.t - 0.25) / 0.4, 0, 1);
      const sx = Math.abs(Math.cos(flip * Math.PI));
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(sc * (1 + lift * 0.03), sc * (1 + lift * 0.03));
      ctx.translate(-x, -y);
      this.renderCard(ctx, c, x + (this.peek.x - cx) * 0.03 * lift, y + (this.peek.y - cy) * 0.03 * lift, rot + Math.sin(this.time * 5) * 0.01 * lift, sx, 1, flip >= 0.5);
      ctx.restore();
      if (c.mode === 3 && flip >= 0.5) this.renderTimer(ctx, c);
      if (c.t > 0.7) this.renderCardHalo(ctx, c);
      if (lift > 0.03) this.renderCardHover(ctx, c, lift);
    }
    this.fx.render(ctx);
  }

  // Hovering over a dealt card: corner brackets and what a tap will do, facing the hand's person.
  renderCardHover(ctx, c, k) {
    const col = c.timeUp ? '255,120,90' : MODES[c.mode].color;
    hoverFrame(ctx, this.cx, this.cy, CARD_W, CARD_H, k, { rgb: col, t: this.time, r: 42 });
    const msg = c.mode === 3 && !c.timeUp ? 'TAP TO PASS' : 'TAP FOR NEXT';
    // a tag just ahead of the fingertips (toward the card centre), upright for the hand's person
    const rot = this.peek.rot || 0, pk = this.peek;
    const dx = this.cx - pk.x, dy = this.cy - pk.y, d = Math.hypot(dx, dy) || 1, ahead = Math.min(120, d);
    ctx.save();
    ctx.globalAlpha = k;
    ctx.translate(pk.x + (dx / d) * ahead, pk.y + (dy / d) * ahead);
    ctx.rotate(rot);
    ctx.fillStyle = 'rgba(3,8,22,0.8)';
    roundRect(ctx, -150, -30, 300, 60, 30);
    ctx.fill();
    ctx.font = 'bold 34px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 8;
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.strokeText(msg, 0, 0);
    ctx.fillStyle = `rgb(${col})`;
    ctx.fillText(msg, 0, 0);
    ctx.restore();
  }

  renderCard(ctx, c, x, y, rot, sx, alpha, faceUp) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    ctx.rotate(rot);
    // shadow
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    roundRect(ctx, -CARD_W / 2 * sx + 18, -CARD_H / 2 + 22, CARD_W * sx, CARD_H, 42);
    ctx.fill();
    ctx.restore();
    ctx.scale(Math.max(0.001, sx), 1);
    if (faceUp) ctx.drawImage(c.face, -CARD_W / 2, -CARD_H / 2);
    else this.drawBack(ctx, CARD_W, CARD_H);
    ctx.restore();
  }

  renderCardHalo(ctx, c) {
    const col = c.timeUp ? '255,120,90' : MODES[c.mode].color;
    const p = 0.5 + 0.5 * Math.sin(this.time * 2.5);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.shadowColor = `rgba(${col},1)`;
    ctx.shadowBlur = 30 + p * 20 + this.cardBtn.hot * 30;
    ctx.strokeStyle = `rgba(${col},${0.35 + p * 0.25 + this.cardBtn.hot * 0.3})`;
    ctx.lineWidth = 4;
    roundRect(ctx, this.cardX - 6, this.cardY - 6, CARD_W + 12, CARD_H + 12, 46);
    ctx.stroke();
    ctx.restore();
  }

  renderTimer(ctx, c) {
    const { cx, cy } = this;
    const r = 64;
    const frac = c.timer / CAT_TIME;
    const col = c.timeUp ? '255,90,70' : frac > 0.5 ? '140,255,190' : frac > 0.25 ? GOLD : '255,110,80';
    const urgent = !c.timeUp && c.timer < 3.5;
    const pulse = 1 + (urgent ? 0.08 * Math.max(0, Math.sin(this.time * 12)) : 0) + (c.pulse || 0) * 0.25;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(pulse, pulse);
    ctx.fillStyle = 'rgba(5,12,30,0.92)';
    ctx.beginPath();
    ctx.arc(0, 0, r + 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 14;
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineCap = 'round';
    ctx.shadowColor = `rgba(${col},1)`;
    ctx.shadowBlur = 24;
    ctx.strokeStyle = `rgb(${col})`;
    ctx.beginPath();
    if (c.timeUp) ctx.arc(0, 0, r, 0, Math.PI * 2);
    else ctx.arc(0, 0, r, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2);
    ctx.stroke();
    ctx.shadowBlur = 0;
    const n = c.timeUp ? '0' : String(Math.ceil(c.timer));
    bothSides(ctx, 0, 0, 22, (g) => {
      g.font = 'bold 44px system-ui, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = '#fff';
      g.fillText(n, 0, -2);
      g.fillRect(-12, 19, 24, 3); // underline so 6 and 9 can't be confused
    });
    ctx.restore();
  }

  renderDeck(ctx) {
    const { cx, cy } = this;
    const m = MODES[this.mode];
    const p = 0.5 + 0.5 * Math.sin(this.time * 2.2);
    const hot = this.drawBtn.hot, pk = this.peek;
    // glow pool
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.35 + p * 0.25 + hot * 0.3;
    ctx.drawImage(glowSprite(m.color, 128), cx - 360, cy - 360, 720, 720);
    ctx.restore();
    // rotating rings of light
    ctx.save();
    ctx.translate(cx, cy);
    ctx.lineCap = 'round';
    for (let i = 0; i < 2; i++) {
      ctx.save();
      ctx.rotate(this.time * (i ? -0.4 : 0.6));
      ctx.rotate(this.time * pk.k * (i ? -1.2 : 1.6)); // spins up under a hovering hand
      ctx.strokeStyle = `rgba(${i ? GOLD : m.color},${0.6 + hot * 0.4})`;
      ctx.shadowColor = `rgba(${i ? GOLD : m.color},1)`;
      ctx.shadowBlur = 20;
      ctx.lineWidth = i ? 5 : 8;
      ctx.setLineDash(i ? [6, 22] : [80, 40]);
      ctx.beginPath();
      ctx.arc(0, 0, i ? 255 : 230, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    // a little stack of card backs (portrait, aligned with the island's short axis)
    const bob = Math.sin(this.time * 2) * 4;
    const pd = Math.hypot(pk.x - cx, pk.y - cy) || 1;
    for (let k = 3; k >= 0; k--) {
      ctx.save();
      ctx.translate(k * 5, k * 5 + bob * (k === 0 ? 1 : 0));
      if (k === 0 && pk.k > 0.02) {
        // hover: the top card slides out toward the hand and lifts off the stack
        const out = Math.min(90, pd * 0.5) * pk.k;
        ctx.translate(((pk.x - cx) / pd) * out, ((pk.y - cy) / pd) * out);
        ctx.scale(1 + 0.08 * pk.k, 1 + 0.08 * pk.k);
        ctx.rotate(Math.sin(this.time * 6) * 0.03 * pk.k);
      }
      ctx.rotate((k - 1.5) * 0.05 + Math.PI / 2);
      ctx.shadowColor = 'rgba(0,0,0,0.5)';
      ctx.shadowBlur = 16;
      this.drawBack(ctx, 190, 270);
      ctx.restore();
    }
    ctx.restore();
    // labels, both sides
    bothSides(ctx, cx, cy, 175, (g) => {
      g.font = "bold 46px Georgia, 'Times New Roman', serif";
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = '#fff';
      g.shadowColor = `rgba(${m.color},1)`;
      g.shadowBlur = 22;
      g.fillText('TAP TO DRAW', 0, 0);
    });
    bothSides(ctx, cx, cy, 345, (g) => {
      g.font = "bold 58px Georgia, 'Times New Roman', serif";
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = `rgb(${m.color})`;
      g.shadowColor = `rgba(${m.color},0.9)`;
      g.shadowBlur = 26;
      g.fillText(m.name, 0, 0);
      g.shadowBlur = 0;
      g.font = '600 26px system-ui, sans-serif';
      g.fillStyle = `rgba(${GOLD},0.85)`;
      g.fillText('choose a game at either end of the table', 0, 62);
    });
  }

  renderTabs(ctx) {
    this.tabs.forEach((t, i) => {
      const m = MODES[i];
      const on = i === this.mode;
      const hot = t.press.hot;
      if (t.press.hov > 0.02 && !on) hoverFrame(ctx, t.x + TAB_W / 2, t.y + TAB_H / 2, TAB_W, TAB_H, t.press.hov, { rgb: m.color, t: this.time, r: 28 });
      ctx.save();
      if (on) { ctx.shadowColor = `rgba(${m.color},1)`; ctx.shadowBlur = 34 + Math.sin(this.time * 3) * 8; }
      roundRect(ctx, t.x, t.y, TAB_W, TAB_H, 28);
      const grd = ctx.createLinearGradient(t.x, t.y, t.x, t.y + TAB_H);
      grd.addColorStop(0, on ? `rgba(${m.color},0.45)` : 'rgba(20,35,70,0.85)');
      grd.addColorStop(0.5, on ? `rgba(${m.color},0.25)` : 'rgba(10,20,45,0.85)');
      grd.addColorStop(1, on ? `rgba(${m.color},0.45)` : 'rgba(20,35,70,0.85)');
      ctx.fillStyle = grd;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = on ? 5 : 3;
      ctx.strokeStyle = on ? `rgb(${m.color})` : `rgba(${m.color},${0.5 + hot * 0.5})`;
      ctx.stroke();
      if (hot > 0.05) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = `rgba(${m.color},${hot * 0.25})`;
        ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
      }
      // small snowflake on the centre line
      ctx.save();
      ctx.translate(t.x + TAB_W / 2, this.cy);
      ctx.rotate(this.time * 0.3 * (on ? 2 : 0.5));
      ctx.strokeStyle = on ? `rgb(${GOLD})` : `rgba(${GOLD},0.6)`;
      ctx.lineWidth = 2.5;
      ctx.lineCap = 'round';
      snowflakePath(ctx, 16, 0);
      ctx.stroke();
      ctx.restore();
      bothSides(ctx, t.x + TAB_W / 2, this.cy, 55, (g) => {
        drawLines(g, m.tab, 34, { font: 'bold 31px system-ui, sans-serif', color: on ? '#fff' : `rgba(255,255,255,0.85)`, glow: on ? `rgba(${m.color},1)` : null, blur: 14 });
      });
      ctx.restore();
    });
  }
}
