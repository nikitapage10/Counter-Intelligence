// COLORADO TRIVIA
// A drinking trivia game about Denver & Colorado. LEFT half vs RIGHT half of the island.
// The question card in the middle (styled like the Colorado flag: blue, white, a red "C" around a
// gold disc - which doubles as the 15 s timer) is printed for both long sides. Each team has its
// own A / B / C answer pads on its half; the first pad a team touches locks in their answer.
// Reveal: right answer = a point; wrong or no answer = "DRINK!". First to 7 (and ahead) wins,
// the losing team finishes their drink, then touch REMATCH to play again.

import { Sparkles, glowSprite, clamp, rand } from '../fx.js';
import { PressTarget, rectHit, circleHit, Deck, fitText, drawLines, bothSides, roundRect, easeOutBack, hoverFrame, hoverHalo } from './party-common.js';
import { Confetti } from './games-common.js';
import { sfx } from '../sfx.js';

const FONT = 'system-ui, "Segoe UI", Arial, sans-serif';
const font = (px, w = 900) => `${w} ${Math.round(px)}px ${FONT}`;
const NAVY = '#0a2259';
const GOLD = '255,200,40';
const RED = '215,30,45';
const WIN_SCORE = 7;
const ANSWER_TIME = 15;
const TEAMS = [
  { name: 'LEFT TEAM', short: 'LEFT', rgb: '70,155,255', hex: '#469bff' },
  { name: 'RIGHT TEAM', short: 'RIGHT', rgb: '255,70,80', hex: '#ff4650' },
];
const CARD = { x: 590, y: 22, w: 740, h: 938 };
const COL_X = [40, 1380], COL_W = 500;
const PAD_H = 284, PAD_Y = [36, 349, 662];
const LETTERS = ['A', 'B', 'C'];

// q: question, a: [correct, wrong, wrong], f: short fact shown on reveal.
const QUESTIONS = [
  { q: "Denver is the \"Mile High City\". About how high is it above sea level?", a: ['5,280 feet', '4,280 feet', '6,280 feet'], f: 'One mile is exactly 5,280 feet.' },
  { q: 'Which step of the Colorado State Capitol\'s west steps is marked as exactly one mile high?', a: ['The 13th step', 'The 7th step', 'The 21st step'], f: 'Surveyors have re-measured and moved the mile marker over the years.' },
  { q: "What is Colorado's state flower?", a: ['Rocky Mountain columbine', 'Sunflower', 'Sagebrush'], f: 'The blue-and-white columbine became the state flower in 1899.' },
  { q: 'How many Colorado peaks rise above 14,000 feet (the "fourteeners")?', a: ['More than 50', 'About 25', 'About 10'], f: 'Colorado has more fourteeners than any other US state.' },
  { q: 'Red Rocks Amphitheatre, the famous concert venue carved into red sandstone, is in which town?', a: ['Morrison', 'Golden', 'Boulder'], f: 'Its stage sits between two giant sandstone monoliths.' },
  { q: 'The view from which peak inspired Katharine Lee Bates to write "America the Beautiful"?', a: ['Pikes Peak', 'Longs Peak', 'Mount Elbert'], f: 'She wrote the poem after a trip to the summit in 1893.' },
  { q: 'In what year did Colorado become a US state?', a: ['1876', '1861', '1912'], f: 'Exactly 100 years after the Declaration of Independence.' },
  { q: "What is Colorado's best-known nickname?", a: ['The Centennial State', 'The Golden State', 'The Treasure State'], f: 'It joined the Union in the nation\'s centennial year, 1876.' },
  { q: "Denver International Airport's white peaked roof is meant to evoke what?", a: ['Snow-capped Rocky Mountains', 'Ocean waves', 'Circus tents'], f: 'The tent-like fabric roof echoes the peaks to the west.' },
  { q: 'Denver International Airport covers more land than which of these?', a: ['Manhattan', 'Rhode Island', 'Los Angeles'], f: 'DIA is the largest airport in the US by land area.' },
  { q: 'At Coors Field, a single row of seats marks one mile above sea level. What colour is it?', a: ['Purple', 'Gold', 'Green'], f: 'Look for the purple row in the upper deck.' },
  { q: 'Which river begins in Rocky Mountain National Park and went on to carve the Grand Canyon?', a: ['The Colorado River', 'The Rio Grande', 'The Arkansas River'], f: 'Its headwaters are in the park\'s Never Summer Mountains area.' },
  { q: 'Mesa Verde National Park is famous for what?', a: ['Ancestral Puebloan cliff dwellings', 'Giant sequoia trees', 'Erupting geysers'], f: 'Hundreds of stone dwellings are built into the canyon walls.' },
  { q: 'What does Great Sand Dunes National Park have that no other place in North America can beat?', a: ['The tallest sand dunes', 'The largest salt flat', 'The deepest canyon'], f: 'The dunes rise against the Sangre de Cristo Mountains.' },
  { q: 'What is the highest peak in Colorado - and in the entire Rocky Mountains?', a: ['Mount Elbert', 'Pikes Peak', 'Longs Peak'], f: 'Mount Elbert tops out at 14,440 feet.' },
  { q: "What is Colorado's state animal?", a: ['Rocky Mountain bighorn sheep', 'Elk', 'Moose'], f: 'Bighorn rams clash horns in head-butting contests.' },
  { q: "What is Colorado's state bird?", a: ['Lark bunting', 'Mountain bluebird', 'Western meadowlark'], f: 'A small black-and-white songbird of the eastern plains.' },
  { q: "What is Colorado's state tree?", a: ['Colorado blue spruce', 'Quaking aspen', 'Ponderosa pine'], f: 'Its needles have a striking silvery-blue colour.' },
  { q: 'Coins made at the Denver Mint carry which mint mark?', a: ['D', 'M', 'C'], f: 'Look for the little "D" on coins in your pocket.' },
  { q: 'The name "Colorado" comes from Spanish. What does it mean?', a: ['Coloured red', 'Snowy mountain', 'Big river'], f: 'It refers to the reddish silt of the Colorado River.' },
  { q: 'At Four Corners, Colorado meets Utah, Arizona and which other state?', a: ['New Mexico', 'Nevada', 'Texas'], f: 'It is the only place where four US states meet at one point.' },
  { q: 'Which of these states does NOT border Colorado?', a: ['Idaho', 'Nebraska', 'Oklahoma'], f: 'Colorado touches seven states, counting Arizona at Four Corners.' },
  { q: 'Longs Peak is the tallest summit in which national park?', a: ['Rocky Mountain', 'Yellowstone', 'Grand Teton'], f: 'Longs Peak is a fourteener at 14,259 feet.' },
  { q: 'Trail Ridge Road in Rocky Mountain National Park climbs to about what elevation?', a: ['Over 12,000 feet', 'About 8,000 feet', 'About 10,000 feet'], f: 'It is the highest continuous paved road in the US.' },
  { q: 'The dome of the Colorado State Capitol is covered in what?', a: ['Real gold leaf', 'Copper', 'Brass paint'], f: 'The gold honours Colorado\'s gold-rush history.' },
  { q: 'The 1858 discovery of what led to the founding of Denver?', a: ['Gold', 'Silver', 'Oil'], f: 'It kicked off the Pike\'s Peak Gold Rush.' },
  { q: 'Denver was named after James W. Denver. Who was he?', a: ['A Kansas Territory governor', 'A Spanish explorer', 'A gold miner'], f: 'Colorado was part of Kansas Territory back in 1858.' },
  { q: 'Which Colorado city is home to the US Air Force Academy?', a: ['Colorado Springs', 'Pueblo', 'Fort Collins'], f: 'Its striking chapel has 17 aluminium spires.' },
  { q: 'The Royal Gorge Bridge, high above a canyon, spans which river?', a: ['The Arkansas River', 'The Colorado River', 'The South Platte'], f: 'The bridge is near Cañon City.' },
  { q: 'Downtown Denver grew up where Cherry Creek meets which river?', a: ['The South Platte', 'The Arkansas', 'The Colorado'], f: 'Confluence Park marks the spot today.' },
  { q: "In which decade did Denver's first Union Station open?", a: ['1880s', '1920s', '1950s'], f: 'The station was rebuilt after a fire and restored in 2014.' },
  { q: 'Denver Union Station\'s famous neon rooftop signs read "Union Station" and what?', a: ['Travel by Train', 'Gateway to the West', 'All Aboard'], f: 'The glowing signs are a LoDo landmark.' },
  { q: 'Garden of the Gods, with its towering red rock fins, is in which city?', a: ['Colorado Springs', 'Durango', 'Grand Junction'], f: 'It is a free public park and National Natural Landmark.' },
  { q: 'The Flatirons, giant slabs of tilted rock, loom over which city?', a: ['Boulder', 'Golden', 'Estes Park'], f: 'They are named for their resemblance to old clothes irons.' },
  { q: 'Rain falling just WEST of the Continental Divide flows toward which ocean?', a: ['The Pacific', 'The Atlantic', 'The Arctic'], f: 'Rain on the east side heads for the Gulf of Mexico.' },
  { q: 'The Stanley Hotel in Estes Park inspired which Stephen King novel?', a: ['The Shining', 'Misery', 'It'], f: 'King stayed there in 1974 - in room 217.' },
  { q: "What is Colorado's state gemstone?", a: ['Aquamarine', 'Turquoise', 'Topaz'], f: 'Some of the finest come from Mount Antero.' },
  { q: "What is Colorado's state fossil?", a: ['Stegosaurus', 'Tyrannosaurus rex', 'Triceratops'], f: 'A Stegosaurus was found near Morrison in 1877.' },
  { q: 'Which US state has the highest average elevation?', a: ['Colorado', 'Wyoming', 'Alaska'], f: 'Colorado averages roughly 6,800 feet.' },
  { q: 'Because of the altitude, water in Denver boils at about what temperature?', a: ['202°F', '212°F', '222°F'], f: 'Less air pressure means a lower boiling point - cook pasta longer!' },
  { q: 'On a Colorado menu, what are "Rocky Mountain oysters"?', a: ['Fried bull testicles', 'Freshwater mussels', 'Wild mushrooms'], f: 'Cheers to the brave!' },
  { q: 'Which Colorado town is the highest incorporated city in the United States?', a: ['Leadville', 'Aspen', 'Vail'], f: 'Leadville sits at about 10,150 feet.' },
  { q: 'What is the nickname of the giant blue horse with glowing red eyes at Denver\'s airport?', a: ['Blucifer', 'Big Blue', 'Mile High Mustang'], f: 'The 32-foot sculpture is officially called "Blue Mustang".' },
  { q: 'Coors beer has been brewed since 1873 in which Colorado town?', a: ['Golden', 'Boulder', 'Fort Collins'], f: 'Adolph Coors founded the brewery by Clear Creek.' },
  { q: 'On the Colorado flag, what sits inside the red "C"?', a: ['A gold disc', 'A white star', 'A blue mountain'], f: 'Blue for sky, white for snow, gold for sunshine, red for the earth.' },
  { q: 'The Maroon Bells, among the most photographed peaks in North America, are near which town?', a: ['Aspen', 'Telluride', 'Breckenridge'], f: 'Their maroon colour comes from mudstone.' },
  { q: 'Which Colorado town is famous for its green chile?', a: ['Pueblo', 'Vail', 'Steamboat Springs'], f: 'The Pueblo chile is a point of fierce local pride.' },
  { q: 'Which famous Titanic survivor\'s house is now a museum in Denver?', a: ['Margaret "Molly" Brown', 'Amelia Earhart', 'Annie Oakley'], f: 'She became known as "The Unsinkable Molly Brown".' },
  { q: 'Glenwood Springs is famous for what?', a: ['A huge hot springs pool', 'A geyser field', 'Salt flats'], f: 'The pool is fed by natural mineral springs.' },
];

const shuffle = (a) => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0;
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

export default class TriviaScene {
  static id = 'trivia';
  static touchFx = false; // touch FX layer (touchfx.js) off: precise UI / own touch feedback
  static title = 'Colorado Trivia';
  static kind = 'game';
  static backdrop = { image: 'bg-denver.jpg', fx: 'still', dim: 0.5, snow: 0.3, veil: 0.4, atmos: [0.03, 0.06, 0.16], vignette: 0.45, edgeFrost: 0.5 };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.deck = new Deck(QUESTIONS);
    this.pads = [];
    for (let team = 0; team < 2; team++) {
      for (let k = 0; k < 3; k++) {
        const x = COL_X[team], y = PAD_Y[k];
        this.pads.push({ team, k, x, y, w: COL_W, h: PAD_H, target: new PressTarget(rectHit(x - 10, y - 10, COL_W + 20, PAD_H + 20), 0.6), flash: 0 });
      }
    }
    this.startBtn = new PressTarget(circleHit(960, 491, 130), 0.8);
    this.bg = this._makeBackground();
    this.cardBg = this._makeCard();
    this.fx = new Sparkles();
    this.confetti = new Confetti();
    this.time = 0;
    this.textCache = new Map();
    this.reset();
  }

  reset() {
    this.state = 'title'; // title | intro | ask | reveal | win
    this.stateT = 0;
    this.score = [0, 0];
    this.qNum = 0;
    this.lock = [-1, -1];
    this.result = [null, null];
    this.winner = -1;
    this.textCache.clear();
  }

  _go(state) {
    this.state = state;
    this.stateT = 0;
  }

  _nextQuestion() {
    const src = this.deck.draw();
    const order = shuffle([0, 1, 2]);
    this.q = src;
    this.opts = order.map((i) => src.a[i]);
    this.correct = order.indexOf(0);
    this.qNum++;
    this.lock = [-1, -1];
    this.result = [null, null];
    this.textCache.clear();
    this._go('intro');
    sfx.play('card', { vol: 0.8 });
    this.lastTick = 99;
  }

  _reveal() {
    for (let t = 0; t < 2; t++) {
      const ok = this.lock[t] === this.correct;
      this.result[t] = ok ? 'point' : 'drink';
      if (ok) {
        this.score[t]++;
        const p = this.pads[t * 3 + this.correct];
        this.fx.burst(p.x + p.w / 2, p.y + p.h / 2, { count: 60, color: GOLD, speed: 520, size: 26 });
        this.fx.ring(p.x + p.w / 2, p.y + p.h / 2, { color: TEAMS[t].rgb, radius: 320, width: 14 });
        this.confetti.burst(COL_X[t] + COL_W / 2, 491, 90, 700, [TEAMS[t].rgb, GOLD, '255,255,255']);
        this._splash(p.x + p.w / 2, p.y + p.h / 2, 1.2, 2);
      }
    }
    this._go('reveal');
    sfx.play('chime', { vol: 0.7 });
    for (let t = 0; t < 2; t++) setTimeout(() => {
      if (this.state !== 'reveal') return;
      if (this.result[t] === 'point') { sfx.play('sparkle', { x: t ? 0.85 : 0.15, vol: 0.8 }); sfx.play('cheer', { x: t ? 0.85 : 0.15, vol: 0.45 }); }
      else sfx.play('buzz', { x: t ? 0.85 : 0.15, vol: 0.6, pitch: t ? 1.1 : 0.95 });
    }, 1100 + t * 150);
  }

  _splash(x, y, amount, size) { this.app.backdrop?.splash(x / this.W, y / this.H, amount, size); }

  onEvent() {}

  // ------------------------------------------------------------------------------ update

  update(dt, field) {
    const { W, H } = this;
    this.time += dt;
    this.stateT += dt;
    this.fx.update(dt);
    this.confetti.update(dt);

    const asking = this.state === 'ask';
    for (const p of this.pads) {
      p.target.enabled = asking && this.lock[p.team] < 0;
      p.flash = Math.max(0, p.flash - dt * 2);
      if (p.target.update(dt, field, W, H)) {
        this.lock[p.team] = p.k;
        this._splash(p.x + p.w / 2, p.y + p.h / 2, 0.5, 1);
        sfx.play('pop', { x: (p.x + p.w / 2) / W, vol: 0.7, pitch: 1 + p.k * 0.12 });
        p.flash = 1;
        this.fx.burst(p.x + p.w / 2, p.y + p.h / 2, { count: 26, color: TEAMS[p.team].rgb, speed: 300, size: 20 });
      }
    }
    this.startBtn.enabled = this.state === 'title' || (this.state === 'win' && this.stateT > 3);
    if (this.startBtn.update(dt, field, W, H)) {
      this.score = [0, 0];
      this.qNum = 0;
      this.winner = -1;
      this.fx.ring(960, 491, { color: GOLD, radius: 420, width: 16 });
      sfx.play('click', { vol: 0.8 });
      this._nextQuestion();
    }

    if (this.state === 'intro' && this.stateT > 1.4) this._go('ask');
    else if (this.state === 'ask') {
      if (this.lock[0] >= 0 && this.lock[1] >= 0) this.bothT = (this.bothT || 0) + dt;
      else this.bothT = 0;
      const left = Math.ceil(ANSWER_TIME - this.stateT);
      if (left <= 5 && left >= 1 && left < this.lastTick) { this.lastTick = left; sfx.play('tick', { vol: 0.6, pitch: left === 1 ? 1.3 : 1 }); }
      if (this.stateT >= ANSWER_TIME || this.bothT > 0.8) this._reveal();
    } else if (this.state === 'reveal' && this.stateT > 6) {
      const [a, b] = this.score;
      if (Math.max(a, b) >= WIN_SCORE && a !== b) {
        this.winner = a > b ? 0 : 1;
        this._go('win');
        this.app.stats && this.app.stats.event('game-end', { game: 'trivia', winner: TEAMS[this.winner].short, detail: `${a}-${b}` });
        this._splash(COL_X[this.winner] + COL_W / 2, 491, 1.8, 3);
        sfx.play('win', { vol: 0.9 });
        sfx.play('cheer', { x: this.winner ? 0.85 : 0.15, vol: 0.8 });
        setTimeout(() => sfx.play('horn', { x: this.winner ? 0.85 : 0.15, vol: 0.6 }), 500);
      } else this._nextQuestion();
    } else if (this.state === 'win') {
      this.winT = (this.winT || 0) - dt;
      if (this.winT <= 0) {
        this.winT = 0.7;
        const x = COL_X[this.winner] + COL_W / 2;
        this.confetti.burst(x + rand(-150, 150), rand(150, 830), 70, 800, [TEAMS[this.winner].rgb, GOLD, '255,255,255']);
        this.fx.burst(x + rand(-180, 180), rand(120, 860), { count: 40, color: pick([GOLD, TEAMS[this.winner].rgb, '255,255,255']), speed: 420, size: 24 });
      }
    }
  }

  // ------------------------------------------------------------------------------ static art

  _makeBackground() {
    const { W, H } = this;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');
    // team-coloured washes over the photo, one per half
    for (let tm = 0; tm < 2; tm++) {
      const grd = g.createLinearGradient(tm ? W : 0, 0, W / 2, 0);
      grd.addColorStop(0, `rgba(${TEAMS[tm].rgb},0.22)`);
      grd.addColorStop(1, `rgba(${TEAMS[tm].rgb},0)`);
      g.fillStyle = grd;
      g.fillRect(tm ? W / 2 : 0, 0, W / 2, H);
    }
    // mountain ranges rising from both long edges
    mountains(g, W, H, 0, 150, 1);
    g.save();
    g.translate(W, H);
    g.rotate(Math.PI);
    mountains(g, W, H, 0, 150, 2);
    g.restore();
    return c;
  }

  _makeCard() {
    const { w, h } = CARD;
    const c = document.createElement('canvas');
    c.width = w + 80;
    c.height = h + 80;
    const g = c.getContext('2d');
    g.translate(40, 40);
    // soft gold glow
    g.save();
    g.shadowColor = `rgba(${GOLD},0.7)`;
    g.shadowBlur = 40;
    roundRect(g, 0, 0, w, h, 40);
    g.fillStyle = NAVY;
    g.fill();
    g.restore();
    g.save();
    roundRect(g, 0, 0, w, h, 40);
    g.clip();
    const grd = g.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, '#0d2e78');
    grd.addColorStop(0.5, '#071b4a');
    grd.addColorStop(1, '#0d2e78');
    g.fillStyle = grd;
    g.fillRect(0, 0, w, h);
    // snowy mountains rising from both ends of the card
    const mt = (seed) => {
      const pts = [];
      let s = seed;
      const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
      for (let x = -20; x <= w + 40; x += 60 + rnd() * 50) pts.push([x, 26 + rnd() * 62]);
      g.beginPath();
      g.moveTo(-20, 0);
      pts.forEach(([x, y], i) => { g.lineTo(x - 30, i % 2 ? y * 0.5 : y); });
      g.lineTo(w + 40, 0);
      g.closePath();
      g.fillStyle = '#1f4a9e';
      g.fill();
      // snow caps
      g.fillStyle = 'rgba(240,246,255,0.85)';
      pts.forEach(([x, y], i) => {
        const py = i % 2 ? y * 0.5 : y;
        if (py < 40) return;
        g.beginPath();
        g.moveTo(x - 30, py);
        g.lineTo(x - 30 - 16, py - 20);
        g.lineTo(x - 30 + 16, py - 20);
        g.closePath();
        g.fill();
      });
    };
    g.save();
    g.translate(0, h);
    g.scale(1, -1);
    mt(11);
    g.restore();
    g.save();
    g.translate(w, 0);
    g.scale(-1, 1);
    mt(23);
    g.restore();
    // the white stripe through the middle (Colorado flag)
    g.fillStyle = '#eef3fb';
    g.fillRect(0, h / 2 - 62, w, 124);
    g.restore();
    // gold frame
    roundRect(g, 0, 0, w, h, 40);
    g.lineWidth = 8;
    g.strokeStyle = `rgb(${GOLD})`;
    g.stroke();
    roundRect(g, 14, 14, w - 28, h - 28, 30);
    g.lineWidth = 2;
    g.strokeStyle = `rgba(${GOLD},0.6)`;
    g.stroke();
    return c;
  }

  // ------------------------------------------------------------------------------ drawing helpers

  // Cached fitted text block: returns {lines, font, lh}.
  _fit(ctx, key, text, w, h, max, min = 22, weight = 'bold') {
    let f = this.textCache.get(key);
    if (!f || f.text !== text) {
      ctx.save();
      f = fitText(ctx, text, w, h, { max, min, weight, family: FONT });
      f.text = text;
      ctx.restore();
      this.textCache.set(key, f);
    }
    return f;
  }

  _textBlock(ctx, key, text, cx, cy, gap, w, h, max, { color = '#fff', glow = null, weight = 'bold', min } = {}) {
    const f = this._fit(ctx, key, text, w, h, max, min, weight);
    bothSides(ctx, cx, cy, gap, (c) => drawLines(c, f.lines, f.lh, { font: f.font, color, glow, blur: 16 }));
  }

  // The Colorado "C": a red ring with an opening on the right, around a gold disc.
  // When `frac` is given, the red ring shows the time remaining.
  _drawC(ctx, x, y, r, frac = 1, label = null, warn = false) {
    const t = this.time;
    ctx.save();
    const gap = 0.42; // opening of the C (radians, each side)
    const a0 = gap, a1 = Math.PI * 2 - gap;
    ctx.lineCap = 'butt';
    ctx.lineWidth = r * 0.55;
    ctx.strokeStyle = 'rgba(120,20,30,0.35)';
    ctx.beginPath();
    ctx.arc(x, y, r, a0, a1);
    ctx.stroke();
    const col = warn && Math.sin(t * 14) > 0 ? '255,90,90' : RED;
    ctx.strokeStyle = `rgb(${col})`;
    ctx.shadowColor = `rgb(${col})`;
    ctx.shadowBlur = 18;
    ctx.beginPath();
    ctx.arc(x, y, r, a0, a0 + (a1 - a0) * clamp(frac, 0, 1));
    ctx.stroke();
    ctx.shadowColor = `rgb(${GOLD})`;
    ctx.shadowBlur = 24;
    ctx.fillStyle = `rgb(${GOLD})`;
    ctx.beginPath();
    ctx.arc(x, y, r * 0.62, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    if (label != null) {
      ctx.save();
      ctx.font = font(r * 0.62);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = NAVY;
      // digits read from both sides: one upright half, one rotated half
      ctx.fillText(label, x, y + r * 0.02);
      ctx.restore();
    }
  }

  _drawPips(ctx, team, cx, cy) {
    const n = Math.max(WIN_SCORE, this.score[team]);
    const sp = Math.min(34, 240 / n);
    for (let i = 0; i < n; i++) {
      const x = cx + (i - (n - 1) / 2) * sp;
      const on = i < this.score[team];
      ctx.beginPath();
      ctx.arc(x, cy, 12, 0, Math.PI * 2);
      ctx.fillStyle = on ? TEAMS[team].hex : 'rgba(10,34,89,0.15)';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = on ? NAVY : 'rgba(10,34,89,0.35)';
      ctx.stroke();
    }
  }

  _drawPad(ctx, p) {
    const t = this.time;
    const team = TEAMS[p.team];
    const st = this.state;
    const locked = this.lock[p.team] === p.k;
    const teamLocked = this.lock[p.team] >= 0;
    const reveal = st === 'reveal';
    const isCorrect = p.k === this.correct;
    let alpha = 1;
    if ((st === 'ask' && teamLocked && !locked) || (reveal && !isCorrect && !locked)) alpha = 0.3;
    if (st === 'win' || st === 'title') alpha = 0.55;
    if (st === 'intro') alpha = clamp(this.stateT / 0.5, 0.3, 1);
    const { x, y, w, h } = p;
    // hover over an answer you can still pick: it lifts and corner brackets close in (touch locks it)
    const hv = st === 'ask' && !teamLocked ? p.target.hov : 0;
    if (hv > 0.02) hoverFrame(ctx, x + w / 2, y + h / 2, w, h, hv, { rgb: '255,215,110', t: this.time, r: 18 });
    const s = 1 + p.flash * 0.04 + p.target.hot * 0.02 + hv * 0.04;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x + w / 2, y + h / 2);
    ctx.scale(s, s);
    ctx.translate(-w / 2, -h / 2);
    let edge = team.rgb;
    if (reveal && isCorrect) edge = Math.sin(t * 10) > 0 ? '120,255,150' : GOLD;
    else if (reveal && locked) edge = '255,60,60';
    // glow
    ctx.globalCompositeOperation = 'lighter';
    const ga = (locked ? 0.55 : 0.25) + p.target.hot * 0.2 + p.flash * 0.5 + (reveal && isCorrect ? 0.5 : 0);
    ctx.globalAlpha = alpha * Math.min(1, ga);
    ctx.drawImage(glowSprite(edge, 128), -w * 0.25, -h * 0.4, w * 1.5, h * 1.8);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = alpha;
    // body
    roundRect(ctx, 0, 0, w, h, 34);
    const grd = ctx.createLinearGradient(0, 0, w, 0);
    const strong = locked || (reveal && isCorrect);
    grd.addColorStop(p.team ? 1 : 0, `rgba(${team.rgb},${strong ? 0.85 : 0.35})`);
    grd.addColorStop(p.team ? 0 : 1, `rgba(${team.rgb},${strong ? 0.55 : 0.12})`);
    ctx.fillStyle = '#081633';
    ctx.fill();
    ctx.fillStyle = grd;
    ctx.fill();
    ctx.lineWidth = locked ? 12 : 7;
    ctx.strokeStyle = locked && !reveal ? '#fff' : `rgb(${edge})`;
    ctx.shadowColor = `rgb(${edge})`;
    ctx.shadowBlur = 20;
    ctx.stroke();
    ctx.shadowBlur = 0;
    // letter badge (gold disc) on the outer side
    const bx = p.team ? w - 82 : 82, by = h / 2;
    ctx.fillStyle = `rgb(${GOLD})`;
    ctx.beginPath();
    ctx.arc(bx, by, 62, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = NAVY;
    ctx.stroke();
    ctx.restore();
    // letters + answer text (both orientations) - drawn in canvas space
    const cx = x + w / 2, cy = y + h / 2;
    const bcx = x + bx, ox = (cx - x - w / 2) * (s - 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    bothSides(ctx, bcx + ox, cy, 22, (c) => {
      c.font = font(46);
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillStyle = NAVY;
      c.fillText(LETTERS[p.k], 0, 0);
    });
    const text = st === 'title' ? 'Answer here' : st === 'win' ? '' : this.opts ? this.opts[p.k] : '';
    if (text) {
      const tx = p.team ? x + (w - 164) / 2 + 10 : x + 154 + (w - 164) / 2 - 10;
      this._textBlock(ctx, `pad${p.k}`, text, tx, cy, h * 0.24, w - 190, h * 0.38, 50, { color: '#fff', glow: 'rgba(0,0,0,0.9)', min: 22 });
    }
    ctx.restore();
    // marks
    if (reveal && (isCorrect || locked)) {
      const mx = p.team ? x + 60 : x + w - 60, my = y + 50;
      ctx.save();
      ctx.lineWidth = 12;
      ctx.lineCap = 'round';
      ctx.strokeStyle = isCorrect ? '#7dff9a' : '#ff4b4b';
      ctx.shadowColor = ctx.strokeStyle;
      ctx.shadowBlur = 16;
      ctx.beginPath();
      if (isCorrect) { ctx.moveTo(mx - 22, my); ctx.lineTo(mx - 6, my + 18); ctx.lineTo(mx + 24, my - 20); }
      else { ctx.moveTo(mx - 18, my - 18); ctx.lineTo(mx + 18, my + 18); ctx.moveTo(mx + 18, my - 18); ctx.lineTo(mx - 18, my + 18); }
      ctx.stroke();
      ctx.restore();
    }
    if (locked && st === 'ask') {
      ctx.save();
      const lx = p.team ? x + 70 : x + w - 70;
      ctx.translate(lx, y + h / 2);
      ctx.fillStyle = '#fff';
      roundRect(ctx, -46, -60, 92, 120, 20);
      ctx.fill();
      bothSides(ctx, 0, 0, 30, (c) => {
        c.font = font(24);
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillStyle = team.hex;
        c.fillText('LOCKED', 0, 0);
      });
      ctx.restore();
    }
  }

  // Top-down party cup (reads the same from every side).
  _drawCup(ctx, x, y, r) {
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.beginPath(); ctx.arc(x + 6, y + 8, r, 0, 6.28); ctx.fill();
    ctx.fillStyle = '#d62b3a';
    ctx.beginPath(); ctx.arc(x, y, r, 0, 6.28); ctx.fill();
    ctx.lineWidth = r * 0.14;
    ctx.strokeStyle = '#f4f6fa';
    ctx.stroke();
    ctx.fillStyle = '#e6a52c';
    ctx.beginPath(); ctx.arc(x, y, r * 0.72, 0, 6.28); ctx.fill();
    ctx.fillStyle = 'rgba(255,250,220,0.85)';
    for (let i = 0; i < 6; i++) {
      const a = i + this.time * 0.6;
      ctx.beginPath(); ctx.arc(x + Math.cos(a) * r * 0.4, y + Math.sin(a * 1.3) * r * 0.4, r * 0.07, 0, 6.28); ctx.fill();
    }
    ctx.restore();
  }

  _teamBanner(ctx, team, kind, k) {
    const cx = COL_X[team] + COL_W / 2, cy = 491;
    const pop = easeOutBack(clamp(k / 0.35, 0, 1));
    ctx.save();
    ctx.globalAlpha = clamp(k / 0.15, 0, 1);
    ctx.fillStyle = 'rgba(2,8,24,0.6)';
    ctx.fillRect(COL_X[team] - 30, 0, COL_W + 60, this.H);
    ctx.translate(cx, cy);
    ctx.scale(pop, pop);
    const T = TEAMS[team];
    if (kind === 'point') {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.6;
      ctx.drawImage(glowSprite(GOLD, 128), -320, -320, 640, 640);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      bothSides(ctx, 0, 0, 120, (c) => {
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.font = font(150);
        c.fillStyle = `rgb(${GOLD})`;
        c.shadowColor = `rgb(${GOLD})`;
        c.shadowBlur = 30;
        c.fillText('+1', 0, 30);
        c.shadowBlur = 0;
        c.font = font(48);
        c.fillStyle = '#fff';
        c.fillText('CORRECT!', 0, 135);
      });
      this._drawC(ctx, 0, 0, 52);
    } else {
      const wob = Math.sin(this.time * 8) * 0.05;
      ctx.rotate(wob);
      bothSides(ctx, 0, 0, 130, (c) => {
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.font = font(118);
        c.fillStyle = '#fff';
        c.shadowColor = `rgb(${T.rgb})`;
        c.shadowBlur = 34;
        c.fillText('DRINK!', 0, 30);
        c.shadowBlur = 0;
        c.font = font(40);
        c.fillStyle = `rgb(${GOLD})`;
        c.fillText(this.lock[team] < 0 ? 'Too slow!' : 'Wrong answer', 0, 125);
      });
      this._drawCup(ctx, 0, 0, 60);
    }
    ctx.restore();
  }

  // ------------------------------------------------------------------------------ render

  render(ctx) {
    const { W, H } = this;
    const t = this.time;
    const st = this.state;
    ctx.drawImage(this.bg, 0, 0);
    for (const p of this.pads) this._drawPad(ctx, p);

    // the card
    const cx = 960, cy = 491;
    let cardS = 1;
    if (st === 'intro') cardS = 0.85 + 0.15 * easeOutBack(clamp(this.stateT / 0.5, 0, 1));
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(cardS, cardS);
    ctx.translate(-cx, -cy);
    ctx.drawImage(this.cardBg, CARD.x - 40, CARD.y - 40);
    const half = 250; // distance from centre to the middle of each half's text
    if (st === 'title') {
      bothSides(ctx, cx, cy, 300, (c) => {
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.font = font(30);
        c.fillStyle = `rgb(${GOLD})`;
        c.fillText('DENVER  ·  MILE HIGH  ·  COLORADO', 0, -70);
        c.font = font(84);
        c.fillStyle = '#fff';
        c.shadowColor = 'rgba(80,150,255,0.9)';
        c.shadowBlur = 24;
        c.fillText('COLORADO', 0, 10);
        c.fillStyle = `rgb(${GOLD})`;
        c.fillText('TRIVIA', 0, 95);
      });
      this._textBlock(ctx, 'rules', 'LEFT half vs RIGHT half. Touch an answer on YOUR side. Wrong or too slow = DRINK! First to 7 wins.', cx, cy, 168, 620, 84, 30, { color: '#fff', min: 20 });
      const pulse = 1 + 0.05 * Math.sin(t * 4);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(pulse, pulse);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.5 + this.startBtn.hot * 0.4;
      ctx.drawImage(glowSprite(GOLD, 128), -230, -230, 460, 460);
      ctx.restore();
      hoverHalo(ctx, cx, cy, 130, this.startBtn.hov, { rgb: GOLD, t });
      this._drawC(ctx, cx, cy, 96 * pulse);
      bothSides(ctx, cx, cy, 20, (c) => {
        c.font = font(34);
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillStyle = NAVY;
        c.fillText('START', 0, 0);
      });
    } else if (st === 'win') {
      const T = TEAMS[this.winner];
      bothSides(ctx, cx, cy, 250, (c) => {
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.font = font(80);
        c.fillStyle = T.hex;
        c.shadowColor = T.hex;
        c.shadowBlur = 30;
        c.fillText(T.name, 0, -50);
        c.fillStyle = `rgb(${GOLD})`;
        c.shadowColor = `rgb(${GOLD})`;
        c.fillText('WINS!', 0, 40);
        c.shadowBlur = 0;
        c.font = font(38);
        c.fillStyle = '#fff';
        c.fillText(`${this.score[this.winner]} – ${this.score[1 - this.winner]}`, 0, 120);
      });
      this._drawMiddle(ctx);
      if (this.stateT > 3) {
        const pulse = 1 + 0.05 * Math.sin(t * 4);
        ctx.save();
        ctx.translate(cx, cy);
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.5;
        ctx.drawImage(glowSprite(GOLD, 128), -220, -220, 440, 440);
        ctx.restore();
        this._drawC(ctx, cx, cy, 92 * pulse);
        bothSides(ctx, cx, cy, 18, (c) => {
          c.font = font(26);
          c.textAlign = 'center';
          c.textBaseline = 'middle';
          c.fillStyle = NAVY;
          c.fillText('REMATCH', 0, 0);
        });
      }
    } else {
      const reveal = st === 'reveal';
      const label = reveal ? 'THE ANSWER IS' : `QUESTION ${this.qNum}` + (Math.min(...this.score) >= WIN_SCORE - 1 && this.score[0] === this.score[1] && this.score[0] >= WIN_SCORE ? '  ·  SUDDEN DEATH' : '');
      bothSides(ctx, cx, cy, 412, (c) => {
        c.font = font(30);
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillStyle = `rgb(${GOLD})`;
        c.fillText(label, 0, 0);
      });
      if (reveal) {
        const k = easeOutBack(clamp(this.stateT / 0.4, 0, 1));
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(k, k);
        ctx.translate(-cx, -cy);
        this._textBlock(ctx, 'ans', `${LETTERS[this.correct]}: ${this.opts[this.correct]}`, cx, cy, 300, 640, 130, 66, { color: `rgb(${GOLD})`, glow: `rgba(${GOLD},0.6)`, weight: '900' });
        ctx.restore();
        this._textBlock(ctx, 'fact', this.q.f, cx, cy, 150, 620, 130, 36, { color: '#e6efff', weight: '600', min: 22 });
      } else {
        this._textBlock(ctx, 'q', this.q.q, cx, cy, half, 650, 300, 54, { color: '#fff', min: 26 });
      }
      this._drawMiddle(ctx);
    }
    ctx.restore();

    // reveal banners & win overlay
    if (st === 'reveal' && this.stateT > 1.1) for (let tm = 0; tm < 2; tm++) this._teamBanner(ctx, tm, this.result[tm], this.stateT - 1.1);
    if (st === 'win') this._winOverlay(ctx);

    this.confetti.render(ctx);
    this.fx.render(ctx);
  }

  // White middle stripe: team pips + names on the outside, the "C" timer in the centre.
  _drawMiddle(ctx) {
    const cx = 960, cy = 491;
    for (let tm = 0; tm < 2; tm++) {
      const px = tm ? cx + 200 : cx - 200;
      this._drawPips(ctx, tm, px, cy);
      const status = this.state === 'ask' ? (this.lock[tm] >= 0 ? 'LOCKED IN ✓' : 'THINKING…') : `${TEAMS[tm].short}  ${this.score[tm]}`;
      bothSides(ctx, px, cy, 36, (c) => {
        c.font = font(24);
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillStyle = TEAMS[tm].hex;
        c.fillText(status, 0, 0);
      });
    }
    if (this.state === 'ask' || this.state === 'intro') {
      const left = this.state === 'intro' ? ANSWER_TIME : Math.max(0, ANSWER_TIME - this.stateT);
      this._drawC(ctx, cx, cy, 50, left / ANSWER_TIME, String(Math.ceil(left)), left < 5);
    } else if (this.state === 'reveal') this._drawC(ctx, cx, cy, 50);
  }

  _winOverlay(ctx) {
    const loser = 1 - this.winner;
    const k = clamp(this.stateT / 0.5, 0, 1);
    const cx = COL_X[loser] + COL_W / 2;
    ctx.save();
    ctx.globalAlpha = k;
    ctx.fillStyle = 'rgba(2,8,24,0.7)';
    ctx.fillRect(COL_X[loser] - 30, 0, COL_W + 60, this.H);
    const s = 1 + 0.06 * Math.sin(this.time * 6);
    ctx.translate(cx, 491);
    ctx.scale(s, s);
    bothSides(ctx, 0, 0, 150, (c) => {
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.font = font(64);
      c.fillStyle = '#fff';
      c.shadowColor = TEAMS[loser].hex;
      c.shadowBlur = 30;
      c.fillText('FINISH', 0, 0);
      c.fillText('YOUR DRINK!', 0, 70);
      c.shadowBlur = 0;
      c.font = font(30);
      c.fillStyle = `rgb(${GOLD})`;
      c.fillText(`${TEAMS[loser].name} - bottoms up!`, 0, 145);
    });
    this._drawCup(ctx, 0, 0, 70);
    ctx.restore();
    // winners' column: champions badge
    const wx = COL_X[this.winner] + COL_W / 2;
    ctx.save();
    ctx.globalAlpha = k;
    ctx.fillStyle = 'rgba(2,8,24,0.45)';
    ctx.fillRect(COL_X[this.winner] - 30, 0, COL_W + 60, this.H);
    bothSides(ctx, wx, 491, 160, (c) => {
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.font = font(66);
      c.fillStyle = `rgb(${GOLD})`;
      c.shadowColor = `rgb(${GOLD})`;
      c.shadowBlur = 30;
      c.fillText('CHAMPIONS', 0, 0);
    });
    this._drawC(ctx, wx, 491, 80 + 6 * Math.sin(this.time * 3));
    ctx.restore();
  }
}

const pick = (a) => a[(Math.random() * a.length) | 0];

// A row of snow-capped mountains rising from the bottom edge (y = H) of the current transform.
function mountains(g, W, H, seed, height, layer) {
  let s = 1234 + layer * 77;
  const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const peaks = [];
  for (let x = -60; x < W + 120; x += 110 + rnd() * 120) peaks.push([x, H - height * (0.45 + rnd() * 0.55)]);
  g.beginPath();
  g.moveTo(-60, H);
  for (let i = 0; i < peaks.length; i++) {
    const [x, y] = peaks[i];
    g.lineTo(x, y);
    if (i < peaks.length - 1) g.lineTo((x + peaks[i + 1][0]) / 2, H - height * 0.25 - rnd() * 30);
  }
  g.lineTo(W + 120, H);
  g.closePath();
  const grd = g.createLinearGradient(0, H - height, 0, H);
  grd.addColorStop(0, '#1d3f8f');
  grd.addColorStop(1, '#0a1838');
  g.fillStyle = grd;
  g.fill();
  g.fillStyle = 'rgba(240,246,255,0.9)';
  for (const [x, y] of peaks) {
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x - 26, y + 30);
    g.lineTo(x - 8, y + 24);
    g.lineTo(x + 4, y + 34);
    g.lineTo(x + 26, y + 30);
    g.closePath();
    g.fill();
  }
}
