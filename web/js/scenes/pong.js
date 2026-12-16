// Mile High Pong: beer pong on arena ice. Each half of the island takes the colours and logo
// of a college team (pick on the table with the arrows, or search all D1 teams with the Teams button).
// Rack 10 cups at each end; when a cup is lifted out (a sunk shot) the shooter scores.
// Two hits in a row: HEATING UP. Three: ON FIRE. Last cup: the winner's colours take over the ice.
// Two-state hands: hovering over a cup in a rack locks a target reticle on it (lining up the shot);
// touching it next to the cup CALLS it (a target ring stays on that cup for a while). Every on-table
// button pre-glows under a hovering hand and only acts on touch.

import { Sparkles, textBothSides, glowSprite, loadImage, rand } from '../fx.js';
import { sfx } from '../sfx.js';
import { Hands } from './hands.js';
import { hoverHalo, hoverFrame, easeHover } from './arcade-common.js';
import { loadTeams, popularTeams, teamById, teamByName, teams, drawLogo, logoCss, brighten } from '../teams.js';

const CUP_MM = 92; // spacing between cup centres in a rack
const DEFAULT_TEAMS = ['Colorado Buffaloes', 'Colorado State Rams'];

// House-rule call buttons, three in each corner at a team's end, facing that player.
const RULES = [
  { id: 'island', label: ['ISLAND'], row: 0 },
  { id: 'fire', label: ['ON', 'FIRE'], row: 0 },
  { id: 'rerack', label: ['RE-', 'RACK'], row: 0 },
  { id: 'balls', label: ['BALLS', 'BACK'], row: 1 },
  { id: 'bounce', label: ['BOUNCE'], row: 1 },
  { id: 'redemption', label: ['REDEMP-', 'TION'], row: 1 },
];
const RERACKS = 2; // per team per game

const rgbOf = (css) => css.match(/\d+/g).slice(0, 3).join(',');

export default class PongScene {
  static id = 'pong';
  static touchFx = 'touch'; // touch FX layer: trails + ripples, no cup glow (cups / table are game pieces)
  static cupArt = true;
  static title = 'Mile High Pong';
  static kind = 'game';
  static backdrop = { image: 'bg-rink.jpg', fx: 'ripple', dim: 0.5, refract: 0.6, snow: 0.12, veil: 0.4, atmos: [0.05, 0.08, 0.15], edgeFrost: 0.55 };

  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.fx = new Sparkles();
    this.logo = loadImage('arena-logo.png');
    this.time = 0;
    this.team = [null, null];
    this.buttons = [];
    this.btnState = {};
    this.banners = [];
    this.hands = new Hands();
    this.calls = new Map(); // cup id -> {t}: cups called by a shooter
    this.reset();
    loadTeams().then(() => {
      const saved = app.config.pongTeams || [];
      this.team = [0, 1].map((s) => teamById(saved[s]) || teamByName(DEFAULT_TEAMS[s]) || popularTeams()[s] || null);
      this.applyColours();
    });
    this.buildDom();
  }

  reset() {
    this.state = 'setup'; // setup -> play -> won
    this.counts = [0, 0];
    this.peak = [0, 0];
    this.stable = 0;
    this.streak = { side: -1, n: 0 };
    this.winner = -1;
    this.wonAt = 0;
    this.banners = [];
    this.stats = [0, 1].map(() => ({ island: 0, rerack: 0 }));
    this.marks = []; // timed overlays: islands, re-rack guides, redemption
    this.resetPlayerStats();
    this.hitPops = [];   // team logo pops where a cup was hit
    this.lastCup = [false, false];
    this.lastSinker = null;
  }

  // ------------------------------------------------------------------ players
  // Two shooters per team. The lit name pad is the shooter: a hit is credited to them and the turn
  // passes to their partner. Tap your own pad before you shoot (misses can't be seen); hold it to rename.
  get players() {
    const p = this.app.config.pongPlayers;
    return Array.isArray(p) && p.length === 2 ? p : [['PLAYER 1', 'PLAYER 2'], ['PLAYER 1', 'PLAYER 2']];
  }

  renamePlayer(side, i, name) {
    const p = this.players.map((a) => a.slice());
    p[side][i] = name.slice(0, 14);
    this.app.config.pongPlayers = p;
    this.app.saveConfig();
  }

  resetPlayerStats() {
    this.shooter = [0, 0];
    this.pstats = [0, 1].map(() => [0, 1].map(() => ({ hits: 0, run: 0, best: 0 })));
  }

  padButtons() {
    const out = [];
    for (const side of [0, 1]) {
      for (const i of [0, 1]) {
        // the player's own left/right: for the left end, "left" is the top edge
        const y = this.H / 2 + (i === 0 ? -1 : 1) * (side === 0 ? 1 : -1) * 125;
        out.push({ key: `${side}pad${i}`, side, pad: i, x: side === 0 ? 432 : this.W - 432, y, w: 230, h: 78, r: 70 });
      }
    }
    return out;
  }

  destroy() {
    this.dom.remove();
    this.app.backdrop.tweak({ tint: [1, 1, 1] });
  }

  // ------------------------------------------------------------------ geometry
  // Rack positions for a side: 4-3-2-1 triangle, apex pointing at the centre line.
  slots(side) {
    const px = (CUP_MM / this.app.config.tableLengthMm) * this.W;
    const out = [];
    for (let r = 0; r < 4; r++) {
      const n = 4 - r;
      const x = 95 + r * px * 0.866;
      for (let i = 0; i < n; i++) {
        const y = this.H / 2 + (i - (n - 1) / 2) * px;
        out.push([side === 0 ? x : this.W - x, y]);
      }
    }
    return out;
  }

  colour(side) {
    const t = this.team[side];
    return t ? brighten(t.color, 0.42) : side === 0 ? 'rgb(230,70,70)' : 'rgb(70,200,120)';
  }

  name(side) {
    const t = this.team[side];
    return t ? t.school : side === 0 ? 'Left' : 'Right';
  }

  applyColours() {
    this.rgb = [rgbOf(this.colour(0)), rgbOf(this.colour(1))];
  }

  setTeam(side, team) {
    if (!team) return;
    this.team[side] = team;
    this.app.config.pongTeams = this.team.map((t) => (t ? t.id : null));
    this.app.saveConfig();
    this.applyColours();
    const x = side === 0 ? 0.25 : 0.75;
    this.app.backdrop.splash(x, 0.5, 1.2, 2.5);
    sfx.play('whoosh', { x });
    this.fx.ring(x * this.W, this.H / 2, { color: this.rgb[side], radius: 420, life: 1, width: 14 });
    this.refreshDom();
  }

  // On-table keyboard search over every NCAA school, facing that player.
  openSearch(side) {
    const ui = this.app.tableui;
    if (!ui) return;
    ui.openTeamSearch(side === 0 ? 'left' : 'right', `Pick a team · ${side === 0 ? 'left' : 'right'} end`, (t) => this.setTeam(side, t));
  }

  cycle(side, dir) {
    const list = popularTeams();
    if (!list.length) return;
    const i = list.indexOf(this.team[side]);
    this.setTeam(side, list[(i + dir + list.length) % list.length]);
  }

  // ------------------------------------------------------------------ input + rules
  onEvent(name, e) {
    if (name === 'bounce') {
      const x = (e.x ?? 0.5) * this.W, y = (e.y ?? 0.5) * this.H;
      this.fx.ring(x, y, { color: '200,235,255', radius: 220, life: 0.7, width: 8 });
      sfx.play('plunk', { x: e.x ?? 0.5 });
      return;
    }
    if (name !== 'cupRemoved' || this.state !== 'play') return;
    const side = e.x < 0.5 ? 0 : 1, shooter = 1 - side;
    const x = e.x * this.W, y = e.y * this.H;
    // credit the lit shooter, then pass the turn to their partner
    const who = this.shooter[shooter], ps = this.pstats[shooter][who];
    ps.hits++; ps.run++; ps.best = Math.max(ps.best, ps.run);
    this.pstats[shooter][1 - who].run = 0;
    for (const q of this.pstats[side]) q.run = 0;
    const shooterName = this.players[shooter][who];
    this.shooter[shooter] = 1 - who;
    if (this.counts[side] <= 1) this.lastSinker = { side: shooter, name: shooterName };
    this.app.stats && this.app.stats.event('score', { game: 'pong', who: shooterName, n: 1 });
    // the cup-hit moment: team logo pops out of the cup, geyser of team colour, double ring
    this.hitPops.push({ x, y, side: shooter, t: 0 });
    this.fx.burst(x, y, { count: 40, color: '255,255,255', speed: 260, life: 0.8, size: 14 });
    this.fx.ring(x, y, { color: this.rgb[shooter], radius: 520, life: 1.4, width: 8 });
    sfx.play('pop', { x: e.x, pitch: 0.8 });
    sfx.play('cheer', { x: e.x, vol: 0.35 });
    this.fx.burst(x, y, { count: 70, color: this.rgb[shooter], speed: 520, life: 1.3, size: 26 });
    this.fx.ring(x, y, { color: this.rgb[shooter], radius: 300, life: 1, width: 16 });
    this.app.backdrop.splash(e.x, e.y, 2, 2.2);
    sfx.play('splash', { x: e.x });
    this.streak = this.streak.side === shooter ? { side: shooter, n: this.streak.n + 1 } : { side: shooter, n: 1 };
    const n = this.streak.n;
    this.stats[shooter].best = Math.max(this.stats[shooter].best || 0, n);
    this.streakPop = 0;
    if (n === 2) sfx.play('whoosh', { x: e.x, pitch: 0.8 });
    if (n >= 3) sfx.play('fire', { x: e.x });
    if (n === 3) this.app.stats && this.app.stats.event('highlight', { game: 'pong', text: `${this.name(shooter)} went ON FIRE: 3 cups in a row` });
    if (n < 2) {
      const text = ['SPLASH!', 'SUNK IT!', 'DRINK!', 'CASH!'][Math.floor(Math.random() * 4)];
      // shown on the half that was hit, facing the shooter at the far end
      this.banners = [{ text, sub: shooterName, side: shooter, x: side === 0 ? this.W * 0.3 : this.W * 0.7, y: this.H / 2, t: 0 }];
    } else this.banners = [];
  }

  update(dt, field) {
    this.time += dt;
    this._dt = dt;
    this.hands.update(dt, field, this.W, this.H);
    this.fx.update(dt);
    this.banners = this.banners.filter((b) => (b.t += dt) < 2.2);
    this.streakPop = (this.streakPop || 0) + dt;

    const counts = [0, 0];
    for (const c of this.app.cups.cups) counts[c.x < 0.5 ? 0 : 1]++;
    this.counts = counts;

    if (this.state === 'setup') {
      this.stable = counts[0] > 0 && counts[1] > 0 ? this.stable + dt : 0;
      if (this.stable > 1.5) this.startGame();
    } else if (this.state === 'play') {
      for (const s of [0, 1]) this.peak[s] = Math.max(this.peak[s], counts[s]);
      if (counts[0] === 0 && counts[1] === 0) this.state = 'setup';
      else for (const s of [0, 1]) if (counts[s] === 0 && this.peak[s] > 0) this.win(1 - s);
    } else if (this.state === 'won') {
      if (this.time - this.wonAt < 6 && Math.random() < dt * 6) {
        this.fx.burst(rand(0.1, 0.9) * this.W, rand(0.15, 0.85) * this.H, { count: 50, color: this.rgb[this.winner], speed: 600, life: 1.6, size: 24, gravity: 120 });
      }
      this.stable = counts[0] > 0 && counts[1] > 0 && this.time - this.wonAt > 4 ? this.stable + dt : 0;
      if (this.stable > 2) this.startGame();
      if (counts[0] === 0 && counts[1] === 0 && this.time - this.wonAt > 4) { this.state = 'setup'; this.app.backdrop.tweak({ tint: [1, 1, 1] }); }
    }

    // On-table team arrows (setup and after a win). A press = a touch blob entering the button.
    // Rule buttons are always there; team arrows only between games.
    const celebrating = this.state === 'won' && this.time - this.wonAt < 4;
    this.buttons = celebrating ? [] : [...(this.state !== 'play' ? this.layoutButtons() : []), ...this.ruleButtons()];
    for (const b of this.buttons) {
      const hit = field.touches.some((t) => Math.hypot(t.x * this.W - b.x, t.y * this.H - b.y) < b.r + 20);
      b.state = this.btnState[b.key] ||= { held: false, cool: 0 };
      b.state.cool -= dt;
      b.state.hov = easeHover(b.state.hov || 0, !hit && this.hoverNear(b.x, b.y, b.r + 20), dt);
      if (hit && !b.state.held && b.state.cool <= 0) {
        sfx.play('click', { x: b.x / this.W });
        if (b.rule) this.call(b.side, b.rule.id);
        else if (b.search) this.openSearch(b.side);
        else this.cycle(b.side, b.dir);
        b.state.cool = b.rule ? 1 : 0.5;
      }
      b.state.held = hit;
    }
    this.marks = this.marks.filter((m) => (m.t += dt) < m.life);
    this.hitPops = this.hitPops.filter((h) => (h.t += dt) < 1.4);
    this.updatePads(dt, field);
    this.updateLastCup(dt);
    this.updateAim(dt);
  }

  hoverNear(x, y, r) {
    return this.hands.list.some((h) => h.state === 'hover' && (h.x - x) ** 2 + (h.y - y) ** 2 < r * r);
  }

  // Hover over a racked cup = target lock; touch beside it = call that cup.
  updateAim(dt) {
    const px = (CUP_MM / this.app.config.tableLengthMm) * this.W;
    const cups = this.app.cups.cups;
    const ids = new Set(cups.map((c) => c.id));
    for (const [id, c] of this.calls) if (!ids.has(id) || (c.t += dt) > 9) this.calls.delete(id);
    for (const h of this.hands.list) {
      let best = null, bd = px * 1.3;
      if (this.state === 'play') for (const c of cups) {
        const d = Math.hypot(c.x * this.W - h.x, c.y * this.H - h.y);
        if (d < bd) { bd = d; best = c; }
      }
      if (best && best.id !== h.cupId) { h.cupId = best.id; h.lock = 0; }
      if (!best) h.cupId = null;
      h.lock = best ? Math.min(1, (h.lock || 0) + dt * 2.5) : 0;
      if (best && h.tapped && !this.calls.has(best.id)) {
        this.calls.set(best.id, { t: 0, side: best.x < 0.5 ? 0 : 1 });
        sfx.play('tick', { x: best.x, pitch: 1.3 });
        this.fx.ring(best.x * this.W, best.y * this.H, { color: '255,213,74', radius: px * 1.4, life: 0.5, width: 6 });
      }
    }
  }

  drawAim(ctx) {
    const px = (CUP_MM / this.app.config.tableLengthMm) * this.W, r = px * 0.56, t = this.time;
    const byId = new Map(this.app.cups.cups.map((c) => [c.id, c]));
    for (const [id, c] of this.calls) {
      const cup = byId.get(id);
      if (!cup) continue;
      const x = cup.x * this.W, y = cup.y * this.H, a = Math.min(1, (9 - c.t) * 1.5);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.strokeStyle = '#ffd54a';
      ctx.lineWidth = 5;
      for (const rr of [r * 1.55, r * 2.05]) { ctx.beginPath(); ctx.arc(x, y, rr + Math.sin(t * 5) * 3, 0, 6.283); ctx.stroke(); }
      ctx.restore();
      this.facingText(ctx, 'CALLED', 1 - c.side, x + (c.side === 0 ? 1 : -1) * r * 2.7, y, '900 24px system-ui, sans-serif', '#ffd54a', a);
    }
    for (const h of [...this.hands.list, ...this.hands.fading]) {
      const cup = h.cupId != null && byId.get(h.cupId);
      const k = h.hover * (h.lock || 0);
      if (!cup || k < 0.03) continue;
      const x = cup.x * this.W, y = cup.y * this.H, side = cup.x < 0.5 ? 0 : 1;
      const rgb = this.rgb[1 - side]; // the shooter's colour (they aim at the other end)
      const close = 1 - (h.lock || 0);
      const rr = r * (1.45 + close * 1.2);
      ctx.save();
      ctx.globalAlpha = k;
      ctx.strokeStyle = `rgb(${rgb})`;
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.translate(x, y);
      ctx.rotate(t * 1.2 + close * 2);
      for (let i = 0; i < 4; i++) {
        ctx.rotate(Math.PI / 2);
        ctx.beginPath(); ctx.arc(0, 0, rr, -0.45, 0.45); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(rr + 6, 0); ctx.lineTo(rr + 22, 0); ctx.stroke();
      }
      ctx.restore();
      if (h.lock > 0.95 && !this.calls.has(h.cupId)) this.facingText(ctx, 'TAP TO CALL IT', 1 - side, x + (side === 0 ? 1 : -1) * r * 2.9, y, '800 20px system-ui, sans-serif', `rgb(${rgb})`, h.hover);
    }
  }

  updatePads(dt, field) {
    this.pads = this.state === 'play' ? this.padButtons() : [];
    for (const b of this.pads) {
      const hit = field.touches.some((t) => Math.abs(t.x * this.W - b.x) < b.h / 2 + 15 && Math.abs(t.y * this.H - b.y) < b.w / 2 + 10);
      const st = this.btnState[b.key] ||= { held: false, cool: 0, hold: 0 };
      st.cool -= dt;
      st.hov = easeHover(st.hov || 0, !hit && this.hands.list.some((h) => h.state === 'hover' && Math.abs(h.x - b.x) < b.h / 2 + 15 && Math.abs(h.y - b.y) < b.w / 2 + 10), dt);
      st.hold = hit ? st.hold + dt : 0;
      if (hit && !st.held && st.cool <= 0) {
        this.shooter[b.side] = b.pad;
        sfx.play('tick', { x: b.x / this.W });
        st.cool = 0.4;
      }
      if (st.hold > 1.1 && this.app.tableui) {
        st.hold = -99; // once per hold
        this.app.tableui.openTextInput(b.side === 0 ? 'left' : 'right', 'Shooter name', this.players[b.side][b.pad], (name) => this.renamePlayer(b.side, b.pad, name.toUpperCase()));
      }
      st.held = hit;
      b.state = st;
    }
  }

  // Last cup on a side: spotlight it, a heartbeat, and a banner for the shooters.
  updateLastCup(dt) {
    for (const side of [0, 1]) {
      const on = this.state === 'play' && this.counts[side] === 1 && this.peak[side] > 1;
      if (on && !this.lastCup[side]) {
        this.banners = [{ text: 'LAST CUP', sub: 'NO PRESSURE', side: 1 - side, x: side === 0 ? this.W * 0.3 : this.W * 0.7, y: this.H / 2, t: 0 }];
        sfx.play('horn', { vol: 0.5, pitch: 0.7 });
        this.beatT = 0;
      }
      this.lastCup[side] = on;
    }
    if (this.lastCup[0] || this.lastCup[1]) {
      this.beatT = (this.beatT || 0) + dt;
      if (this.beatT > 0.95) {
        this.beatT = 0;
        sfx.play('boom', { vol: 0.22, pitch: 0.45 });
        setTimeout(() => sfx.play('boom', { vol: 0.16, pitch: 0.42 }), 180);
      }
    }
  }

  ruleButtons() {
    const out = [], r = 64, step = 150;
    for (const side of [0, 1]) {
      for (const rule of RULES) {
        const i = RULES.filter((q) => q.row === rule.row).indexOf(rule);
        const xIn = 85 + i * step; // from the player's end inward
        const x = side === 0 ? xIn : this.W - xIn;
        // left player's left hand is the top edge; right player's left hand is the bottom edge
        const top = (rule.row === 0) === (side === 0);
        out.push({ key: side + rule.id, side, rule, x, y: top ? 84 : this.H - 84, r });
      }
    }
    return out;
  }

  // A team taps a rule button.
  call(side, id) {
    const opp = 1 - side, rgb = this.rgb[side];
    const say = (text, onSide = opp) => { this.banners = [{ text, side, x: onSide === 0 ? this.W * 0.3 : this.W * 0.7, y: this.H / 2, t: 0 }]; };
    const oppCups = this.app.cups.cups.filter((c) => (c.x < 0.5 ? 0 : 1) === opp);
    if (id === 'island') {
      // isolated cups on the other side: no neighbour within ~1.3 cup spacings
      const mm = (a, b) => Math.hypot((a.x - b.x) * this.app.config.tableLengthMm, (a.y - b.y) * this.app.config.tableWidthMm);
      const islands = oppCups.filter((c) => !oppCups.some((d) => d !== c && mm(c, d) < CUP_MM * 1.3));
      this.stats[side].island++;
      say(islands.length ? 'ISLAND!' : 'ISLAND CALLED');
      sfx.play('chime', { x: opp === 0 ? 0.2 : 0.8, pitch: 1.2 });
      for (const c of islands) this.marks.push({ kind: 'island', side, x: c.x * this.W, y: c.y * this.H, t: 0, life: 10 });
      this.app.backdrop.splash(opp === 0 ? 0.2 : 0.8, 0.5, 1, 2);
    } else if (id === 'fire') {
      const lit = this.streak.side === side && this.streak.n >= 3;
      this.streak = lit ? { side: -1, n: 0 } : { side, n: 3 };
      this.streakPop = 0;
      if (lit) { say('FIRE\'S OUT', side); sfx.play('splash', { pitch: 0.7 }); }
      else {
        sfx.play('fire', { x: side === 0 ? 0.1 : 0.9 });
        this.fx.burst(side === 0 ? 120 : this.W - 120, this.H / 2, { count: 80, color: '255,150,50', speed: 500, life: 1.2, size: 26 });
      }
    } else if (id === 'rerack') {
      const used = this.stats[side].rerack;
      if (used >= RERACKS) { say('NO RE-RACKS LEFT', side); sfx.play('buzz'); return; }
      sfx.play('clink', { x: opp === 0 ? 0.2 : 0.8 });
      this.stats[side].rerack++;
      say(`RE-RACK · ${RERACKS - used - 1} LEFT`);
      this.marks.push({ kind: 'rerack', side: opp, t: 0, life: 12, n: oppCups.length });
    } else if (id === 'balls') {
      say('BALLS BACK!', side);
      sfx.play('sparkle', { x: side === 0 ? 0.1 : 0.9 });
      sfx.play('whoosh', { x: side === 0 ? 0.1 : 0.9, pitch: 1.3 });
      this.fx.ring(side === 0 ? 200 : this.W - 200, this.H / 2, { color: rgb, radius: 500, life: 1.1, width: 18 });
      this.fx.burst(side === 0 ? 200 : this.W - 200, this.H / 2, { count: 60, color: rgb, speed: 600, life: 1, size: 22 });
    } else if (id === 'bounce') {
      say('BOUNCE SHOT · 2 CUPS');
      sfx.play('plunk'); setTimeout(() => sfx.play('plunk', { pitch: 1.1 }), 180);
      this.fx.ring(this.W / 2, this.H / 2, { color: '220,240,255', radius: 600, life: 1, width: 12 });
      this.app.backdrop.splash(0.5, 0.5, 2, 3);
    } else if (id === 'redemption') {
      say('REDEMPTION!', side);
      sfx.play('boom');
      this.marks.push({ kind: 'redemption', side, t: 0, life: 8 });
      this.app.backdrop.splash(side === 0 ? 0.15 : 0.85, 0.5, 2.5, 3);
    }
  }

  startGame() {
    // a rematch starts clean; calls made while racking up carry into the game
    if (this.state === 'won') { this.stats = [0, 1].map(() => ({ island: 0, rerack: 0 })); this.resetPlayerStats(); this.lastSinker = null; }
    this.shooter = [0, 0];
    this.state = 'play';
    this.slotState = null;
    this.peak = [...this.counts];
    this.winner = -1;
    this.stable = 0;
    this.app.backdrop.tweak({ tint: [1, 1, 1] });
    sfx.play('horn', { vol: 0.6 });
    this.playAt = this.time;
    this.banners.push({ text: 'GAME ON', side: -1, x: this.W / 2, y: this.H / 2, t: 0, big: true });
  }

  win(side) {
    this.state = 'won';
    this.streak = { side: -1, n: 0 };
    this.banners = [];
    this.winner = side;
    this.wonAt = this.time;
    this.app.stats && this.app.stats.event('game-end', { game: 'pong', winner: this.name(side), detail: `${this.counts[side]} cups left` });
    if (this.lastSinker) this.app.stats && this.app.stats.event('highlight', { game: 'pong', text: `${this.lastSinker.name} sank the last cup for ${this.name(this.lastSinker.side)}` });
    this.stable = 0;
    const [r, g, b] = this.rgb[side].split(',').map((v) => 0.55 + (v / 255) * 0.6);
    this.app.backdrop.tweak({ tint: [r, g, b] });
    for (let k = 0; k < 5; k++) this.app.backdrop.splash(rand(0.2, 0.8), rand(0.2, 0.8), 2, 3);
    sfx.play('horn');
    sfx.play('cheer');
    setTimeout(() => sfx.play('win'), 500);
  }

  layoutButtons() {
    const out = [], xL = this.W * 0.3, gap = 175;
    for (const side of [0, 1]) {
      const x = side === 0 ? xL : this.W - xL;
      // "Next" sits on the player's right-hand side: for the left end that's toward the bottom edge.
      const nextY = side === 0 ? this.H / 2 + gap : this.H / 2 - gap;
      const prevY = side === 0 ? this.H / 2 - gap : this.H / 2 + gap;
      out.push({ key: side + 'n', side, dir: 1, x, y: nextY, r: 62 });
      out.push({ key: side + 'p', side, dir: -1, x, y: prevY, r: 62 });
      out.push({ key: side + 's', side, search: true, x: side === 0 ? x + 150 : x - 150, y: this.H / 2, r: 58 });
    }
    return out;
  }

  // ------------------------------------------------------------------ drawing
  render(ctx) {
    const { W, H } = this;
    if (!this.rgb) this.applyColours();

    // Team-coloured light washing in from each end, and the logo watermark facing that end.
    for (const side of [0, 1]) {
      const g = side === 0 ? ctx.createLinearGradient(0, 0, W / 2, 0) : ctx.createLinearGradient(W, 0, W / 2, 0);
      g.addColorStop(0, `rgba(${this.rgb[side]},0.42)`);
      g.addColorStop(0.55, `rgba(${this.rgb[side]},0.14)`);
      g.addColorStop(1, `rgba(${this.rgb[side]},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(side === 0 ? 0 : W / 2, 0, W / 2, H);

      const team = this.team[side];
      if (team) {
        ctx.save();
        ctx.translate(side === 0 ? W * 0.3 : W * 0.7, H / 2);
        ctx.rotate(side === 0 ? Math.PI / 2 : -Math.PI / 2);
        ctx.globalAlpha = this.state === 'play' ? 0.22 : 0.5;
        drawLogo(ctx, team, 0, 0, 300);
        ctx.restore();
      }
    }

    // Centre line + arena crest.
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const cl = ctx.createLinearGradient(W / 2 - 14, 0, W / 2 + 14, 0);
    cl.addColorStop(0, 'rgba(255,255,255,0)');
    cl.addColorStop(0.5, 'rgba(200,230,255,0.5)');
    cl.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = cl;
    ctx.fillRect(W / 2 - 14, 0, 28, H);
    ctx.restore();
    const celebrating = this.state === 'won' && this.time - this.wonAt < 4;
    if (this.logo.ready && this.state !== 'won') {
      ctx.save();
      ctx.globalAlpha = 0.85;
      ctx.drawImage(this.logo, W / 2 - 110, H / 2 - 110, 220, 220);
      ctx.restore();
    }

    this.drawLastCup(ctx);
    this.drawRacks(ctx);
    this.drawAim(ctx);
    if (this.state === 'won' && !celebrating) this.drawStats(ctx);
    else if (!celebrating) this.drawScores(ctx);
    this.drawPads(ctx);
    this.drawHitPops(ctx);
    this.drawStreak(ctx);
    this.drawMarks(ctx);
    for (const b of this.buttons) (b.rule ? this.drawRuleButton(ctx, b) : this.drawButton(ctx, b));
    this.fx.render(ctx);
    this.drawBanners(ctx);
    if (celebrating) this.drawWin(ctx);

  }

  // Rack template: every slot shows while racking up; a slot fills when a cup lines up on it and
  // disappears for good once its cup is taken away during the game.
  updateSlots(dt) {
    const px = (CUP_MM / this.app.config.tableLengthMm) * this.W;
    this.slotState ||= [0, 1].map(() => Array.from({ length: 10 }, () => ({ s: 'empty', fade: 1 })));
    for (const side of [0, 1]) {
      const cups = this.app.cups.cups.map((c) => [c.x * this.W, c.y * this.H]);
      this.slots(side).forEach(([x, y], i) => {
        const st = this.slotState[side][i];
        const near = cups.some(([cx, cy]) => Math.hypot(cx - x, cy - y) < px * 0.55);
        if (this.state === 'play') {
          if (st.s === 'filled' && !near) st.s = 'gone';
          else if (near) st.s = 'filled';
        } else st.s = near ? 'filled' : 'empty';
        st.fade = st.s === 'gone' ? Math.max(0, st.fade - dt * 1.6) : 1;
      });
    }
  }

  drawRacks(ctx) {
    const px = (CUP_MM / this.app.config.tableLengthMm) * this.W, r = px * 0.56;
    this.updateSlots(this._dt || 0.016);
    for (const side of [0, 1]) {
      const rgb = this.rgb[side];
      ctx.save();
      this.slots(side).forEach(([x, y], i) => {
        const st = this.slotState[side][i];
        if (st.s === 'empty' && this.state !== 'play') {
          ctx.setLineDash([10, 9]);
          ctx.lineWidth = 3;
          ctx.fillStyle = 'rgba(0,0,0,0.25)';
          ctx.strokeStyle = 'rgba(230,240,255,0.6)';
          ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fill(); ctx.stroke();
        } else if (st.s === 'filled' || (st.s === 'gone' && st.fade > 0)) {
          ctx.setLineDash([]);
          ctx.globalAlpha = st.s === 'gone' ? st.fade : 1;
          ctx.lineWidth = st.s === 'gone' ? 3 + (1 - st.fade) * 10 : 3;
          ctx.strokeStyle = `rgba(${rgb},0.9)`;
          ctx.beginPath(); ctx.arc(x, y, r * (st.s === 'gone' ? 1.3 + (1 - st.fade) * 0.8 : 1.3), 0, 6.283); ctx.stroke();
          ctx.globalAlpha = 1;
        }
      });
      ctx.restore();
      // Glow under every real cup on this side.
      const glow = glowSprite(rgb, 96);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const c of this.app.cups.cups) {
        if ((c.x < 0.5 ? 0 : 1) !== side) continue;
        const x = c.x * this.W, y = c.y * this.H, pulse = 1 + Math.sin(this.time * 3 + x) * 0.05;
        ctx.globalAlpha = 0.7;
        ctx.drawImage(glow, x - r * 2.2 * pulse, y - r * 2.2 * pulse, r * 4.4 * pulse, r * 4.4 * pulse);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = `rgba(${rgb},0.95)`;
        ctx.lineWidth = 4;
        ctx.beginPath(); ctx.arc(x, y, r * 1.08, 0, 6.283); ctx.stroke();
      }
      ctx.restore();
    }
  }


  drawScores(ctx) {
    const { W, H } = this;
    for (const side of [0, 1]) {
      const x = side === 0 ? W / 2 - 185 : W / 2 + 185;
      const t = this.team[side];
      // dark glass plate behind the numbers so they read on the ice
      ctx.save();
      ctx.fillStyle = 'rgba(4,8,18,0.55)';
      for (const yy of [H / 2 - 175, H / 2 + 175]) {
        ctx.beginPath(); ctx.roundRect(x - 120, yy - 95, 240, 190, 28); ctx.fill();
      }
      ctx.restore();
      const n = this.state === 'setup' && !this.counts[side] ? '–' : String(this.counts[side]);
      textBothSides(ctx, n, x, H / 2, 150, { font: '800 120px system-ui, sans-serif', color: '#fff', glow: `rgba(${this.rgb[side]},0.9)` });
      textBothSides(ctx, t ? t.abbr : side ? 'R' : 'L', x, H / 2, 225, { font: '700 34px system-ui, sans-serif', color: this.colour(side) });
    }
    const label = this.state === 'setup' ? 'RACK 10 CUPS EACH END' : this.state === 'play' ? 'CUPS LEFT' : 'RE-RACK FOR A REMATCH';
    textBothSides(ctx, label, W / 2, H / 2, 300, { font: '700 30px system-ui, sans-serif', color: 'rgba(230,240,255,0.9)' });
    textBothSides(ctx, 'MILE HIGH RULES · 5,280 FT', W / 2, H / 2, 345, { font: '600 22px system-ui, sans-serif', color: 'rgba(200,220,255,0.7)' });
  }

  drawPads(ctx) {
    for (const b of this.pads || []) {
      const on = this.shooter[b.side] === b.pad, rgb = this.rgb[b.side], name = this.players[b.side][b.pad];
      const k = b.state && b.state.hold > 0.25 ? Math.min(1, (b.state.hold - 0.25) / 0.85) : 0;
      if (b.state && b.state.hov > 0.02) hoverFrame(ctx, b.x, b.y, b.w, b.h, b.state.hov, { rgb, t: this.time, rot: b.side === 0 ? Math.PI / 2 : -Math.PI / 2, r: b.h / 2 });
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(b.side === 0 ? Math.PI / 2 : -Math.PI / 2);
      if (on) {
        ctx.drawImage(glowSprite(rgb, 96), -b.w * 0.75, -b.h * 1.2, b.w * 1.5, b.h * 2.4);
      }
      ctx.fillStyle = on ? `rgba(${rgb},0.9)` : 'rgba(6,12,26,0.72)';
      ctx.strokeStyle = `rgba(${rgb},${on ? 1 : 0.6})`;
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.roundRect(-b.w / 2, -b.h / 2, b.w, b.h, b.h / 2); ctx.fill(); ctx.stroke();
      if (k > 0) {
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 6;
        ctx.beginPath(); ctx.roundRect(-b.w / 2 - 6, -b.h / 2 - 6, (b.w + 12) * k, b.h + 12, b.h / 2 + 6); ctx.stroke();
      }
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = on ? '#0b0f1c' : '#fff';
      let fs = 30;
      ctx.font = `800 ${fs}px system-ui, sans-serif`;
      while (fs > 18 && ctx.measureText(name).width > b.w - 30) ctx.font = `800 ${--fs}px system-ui, sans-serif`;
      ctx.fillText(name, 0, on ? -8 : 0);
      if (on) { ctx.font = '700 15px system-ui, sans-serif'; ctx.fillText('SHOOTING · ' + this.pstats[b.side][b.pad].hits + ' CUPS', 0, 20); }
      ctx.restore();
    }
    if (this.state === 'play' && this.time - (this.playAt || 0) < 12 && !this.banners.length) {
      for (const side of [0, 1]) this.facingText(ctx, 'TAP YOUR NAME BEFORE YOU SHOOT · HOLD TO RENAME', side, side === 0 ? 545 : this.W - 545, this.H / 2, '700 18px system-ui, sans-serif', 'rgba(230,240,255,0.85)');
    }
  }

  drawHitPops(ctx) {
    for (const h of this.hitPops) {
      const k = h.t / 1.4, team = this.team[h.side];
      ctx.save();
      // geyser: a column of light shooting "up" out of the cup
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = (1 - k) * 0.9;
      const s = 90 + k * 260;
      ctx.drawImage(glowSprite(this.rgb[h.side], 128), h.x - s, h.y - s, s * 2, s * 2);
      ctx.globalCompositeOperation = 'source-over';
      if (team) {
        ctx.globalAlpha = Math.min(1, (1 - k) * 2);
        ctx.translate(h.x, h.y);
        ctx.rotate(h.side === 0 ? Math.PI / 2 : -Math.PI / 2);
        drawLogo(ctx, team, 0, 0, 70 + Math.sin(Math.min(1, k * 3) * Math.PI / 2) * 120);
      }
      ctx.restore();
    }
  }

  drawLastCup(ctx) {
    for (const side of [0, 1]) {
      if (!this.lastCup[side]) continue;
      const c = this.app.cups.cups.find((q) => (q.x < 0.5 ? 0 : 1) === side);
      if (!c) continue;
      const x = c.x * this.W, y = c.y * this.H, beat = Math.max(0, 1 - (this.beatT || 0) * 4);
      // darken this half except a spotlight on the cup
      ctx.save();
      const g = ctx.createRadialGradient(x, y, 60, x, y, 520);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, 'rgba(0,0,0,0.55)');
      ctx.fillStyle = g;
      ctx.fillRect(side === 0 ? 0 : this.W / 2, 0, this.W / 2, this.H);
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = `rgba(255,90,90,${0.5 + beat * 0.5})`;
      ctx.lineWidth = 6 + beat * 6;
      ctx.beginPath(); ctx.arc(x, y, 70 + beat * 18, 0, 6.283); ctx.stroke();
      ctx.restore();
    }
  }

  // After the win celebration: per-team stat cards (facing each end) and the MVP across the middle.
  drawStats(ctx) {
    const { W, H } = this;
    let mvp = null;
    for (const side of [0, 1]) {
      this.pstats[side].forEach((st, i) => { if (!mvp || st.hits > mvp.hits) mvp = { side, i, hits: st.hits, best: st.best }; });
      const x = side === 0 ? W / 2 - 100 : W / 2 + 100;
      ctx.save();
      ctx.translate(x, H / 2);
      ctx.rotate(side === 0 ? Math.PI / 2 : -Math.PI / 2);
      ctx.fillStyle = 'rgba(4,8,18,0.72)';
      ctx.strokeStyle = `rgba(${this.rgb[side]},0.8)`;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.roundRect(-240, -80, 480, 160, 24); ctx.fill(); ctx.stroke();
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.fillStyle = this.colour(side);
      ctx.font = '800 22px system-ui, sans-serif';
      ctx.fillText(`${(this.team[side] ? this.team[side].abbr : this.name(side)).toUpperCase()} · ${side === this.winner ? 'WINNERS' : 'DRINK UP'}`, -215, -52);
      this.pstats[side].forEach((st, i) => {
        ctx.fillStyle = '#fff';
        const tag = this.lastSinker && this.lastSinker.side === side && this.lastSinker.name === this.players[side][i] ? '  🏆' : '';
        ctx.font = '800 28px system-ui, sans-serif';
        ctx.fillText(this.players[side][i] + tag, -215, -14 + i * 38);
        ctx.textAlign = 'right';
        ctx.font = '700 26px system-ui, sans-serif';
        ctx.fillStyle = 'rgba(220,232,255,0.9)';
        ctx.fillText(`${st.hits} cup${st.hits === 1 ? '' : 's'}`, 215, -14 + i * 38);
        ctx.textAlign = 'left';
      });
      ctx.fillStyle = 'rgba(200,214,240,0.7)';
      ctx.font = '600 18px system-ui, sans-serif';
      ctx.fillText(`Best streak ${this.stats[side].best || 0} · Islands ${this.stats[side].island} · Re-racks ${this.stats[side].rerack}`, -215, 58);
      ctx.restore();
    }
    if (mvp && mvp.hits > 0) {
      const sink = this.lastSinker ? ` · LAST CUP: ${this.lastSinker.name}` : '';
      textBothSides(ctx, `MVP ${this.players[mvp.side][mvp.i]} (${this.team[mvp.side] ? this.team[mvp.side].abbr : ''}) · ${mvp.hits} CUPS${sink}`, W / 2, H / 2, 300, { font: '800 28px system-ui, sans-serif', color: '#ffd54a' });
    }
    textBothSides(ctx, 'RE-RACK FOR A REMATCH', W / 2, H / 2, 345, { font: '700 24px system-ui, sans-serif', color: 'rgba(230,240,255,0.85)' });
  }

  drawStreak(ctx) {
    const { side, n } = this.streak;
    if (side < 0 || n < 2 || this.state !== 'play') return;
    const { W, H } = this, fire = n >= 3;
    // Flames licking along the shooter's end of the table.
    const x0 = side === 0 ? 0 : W;
    const glow = glowSprite(fire ? '255,140,40' : '255,200,80', 96);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let k = 0; k < 26; k++) {
      const y = (k + 0.5) * (H / 26), f = Math.sin(this.time * 9 + k * 1.7) * 0.5 + 0.5;
      const len = (fire ? 120 : 60) * (0.6 + f * 0.6);
      ctx.globalAlpha = 0.5 + f * 0.4;
      ctx.drawImage(glow, side === 0 ? x0 - len * 0.4 : x0 - len * 0.6, y - len / 2, len, len);
    }
    ctx.restore();
    if (fire && Math.random() < 0.5) this.fx.burst(side === 0 ? rand(0, 60) : W - rand(0, 60), rand(0, H), { count: 2, color: '255,150,50', speed: 140, life: 0.8, size: 22 });
    // label sits between the shooter's rack and the centre, facing the shooter
    const pop = 1 + Math.max(0, 0.35 - this.streakPop) * 1.5;
    this.facingText(ctx, fire ? 'ON FIRE' : 'HEATING UP', side, side === 0 ? 610 : W - 610, H / 2, `900 ${Math.round((fire ? 72 : 56) * pop)}px system-ui, sans-serif`, fire ? '#ffb24a' : '#ffd77a');
  }

  drawRuleButton(ctx, b) {
    if (b.state && b.state.hov > 0.02) hoverHalo(ctx, b.x, b.y, b.r, b.state.hov, { rgb: this.rgb[b.side], t: this.time });
    const pressed = b.state && b.state.held, id = b.rule.id;
    const active = (id === 'fire' && this.streak.side === b.side && this.streak.n >= 3) ||
      this.marks.some((m) => m.kind === id && m.side === (id === 'rerack' ? 1 - b.side : b.side));
    const spent = id === 'rerack' && this.stats[b.side].rerack >= RERACKS;
    const rgb = id === 'fire' || id === 'redemption' ? '255,150,60' : this.rgb[b.side];
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.side === 0 ? Math.PI / 2 : -Math.PI / 2);
    if (active) {
      ctx.globalCompositeOperation = 'lighter';
      const g = glowSprite(rgb, 96), s = b.r * (3 + Math.sin(this.time * 6) * 0.3);
      ctx.drawImage(g, -s / 2, -s / 2, s, s);
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.globalAlpha = spent ? 0.4 : 1;
    ctx.fillStyle = pressed || active ? `rgba(${rgb},0.85)` : 'rgba(6,12,26,0.72)';
    ctx.strokeStyle = `rgba(${rgb},0.95)`;
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(0, 0, b.r, 0, 6.283); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = '800 23px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const L = b.rule.label;
    L.forEach((line, i) => ctx.fillText(line, 0, (i - (L.length - 1) / 2) * 25));
    // small counter under the button
    let note = '';
    if (id === 'rerack') note = `${RERACKS - this.stats[b.side].rerack} left`;
    if (id === 'island' && this.stats[b.side].island) note = `×${this.stats[b.side].island}`;
    if (note) {
      ctx.font = '800 21px system-ui, sans-serif';
      ctx.fillStyle = `rgba(${rgb},1)`;
      ctx.fillText(note, 0, b.r + 17);
    }
    ctx.restore();
  }

  drawMarks(ctx) {
    for (const m of this.marks) {
      const fade = Math.min(1, (m.life - m.t) * 1.5);
      ctx.save();
      ctx.globalAlpha = fade;
      if (m.kind === 'island') {
        const r = 60 + Math.sin(this.time * 6) * 6;
        ctx.strokeStyle = '#ffd54a'; ctx.lineWidth = 6; ctx.setLineDash([14, 10]);
        ctx.beginPath(); ctx.arc(m.x, m.y, r, 0, 6.283); ctx.stroke();
        ctx.setLineDash([]);
        this.facingText(ctx, 'ISLAND', m.side, m.x + (m.side === 0 ? -1 : 1) * 95, m.y, '900 30px system-ui, sans-serif', '#ffd54a');
      } else if (m.kind === 'rerack') {
        // guide circles for a tight re-rack (diamond / triangle from the end)
        const r = (CUP_MM / this.app.config.tableLengthMm) * this.W * 0.56;
        ctx.strokeStyle = 'rgba(255,213,74,0.85)'; ctx.lineWidth = 4; ctx.setLineDash([10, 8]);
        for (const [x, y] of this.slots(m.side).slice(-Math.max(1, m.n)).reverse()) { ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.stroke(); }
      } else if (m.kind === 'redemption') {
        const x0 = m.side === 0 ? 0 : this.W, p = 0.5 + 0.5 * Math.sin(this.time * 8);
        const g = ctx.createLinearGradient(x0, 0, this.W / 2, 0);
        g.addColorStop(0, `rgba(255,90,40,${0.35 + p * 0.25})`); g.addColorStop(1, 'rgba(255,90,40,0)');
        ctx.fillStyle = g;
        ctx.fillRect(m.side === 0 ? 0 : this.W / 2, 0, this.W / 2, this.H);
      }
      ctx.restore();
    }
  }

  drawButton(ctx, b) {
    if (b.state && b.state.hov > 0.02) hoverHalo(ctx, b.x, b.y, b.r, b.state.hov, { rgb: this.rgb[b.side], t: this.time });
    if (b.search) return this.drawSearchButton(ctx, b);
    const pressed = b.state && b.state.held;
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.side === 0 ? Math.PI / 2 : -Math.PI / 2);
    ctx.fillStyle = pressed ? `rgba(${this.rgb[b.side]},0.9)` : 'rgba(6,12,26,0.7)';
    ctx.strokeStyle = `rgba(${this.rgb[b.side]},0.95)`;
    ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(0, 0, b.r, 0, 6.283); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    const d = b.dir;
    ctx.moveTo(22 * d, 0); ctx.lineTo(-14 * d, -24); ctx.lineTo(-14 * d, 24); ctx.closePath();
    ctx.fill();
    ctx.restore();
    // team name between the two arrows (drawn once per side, by its "next" button)
    if (b.dir === 1) this.facingText(ctx, this.name(b.side).toUpperCase(), b.side, b.x - (b.side === 0 ? 150 : -150), this.H / 2, '800 40px system-ui, sans-serif', '#fff', 0.9);
  }

  drawSearchButton(ctx, b) {
    const pressed = b.state && b.state.held;
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.side === 0 ? Math.PI / 2 : -Math.PI / 2);
    ctx.fillStyle = pressed ? `rgba(${this.rgb[b.side]},0.9)` : 'rgba(6,12,26,0.7)';
    ctx.strokeStyle = `rgba(${this.rgb[b.side]},0.95)`;
    ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(0, 0, b.r, 0, 6.283); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 7;
    ctx.beginPath(); ctx.arc(-4, -10, 17, 0, 6.283); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(8, 2); ctx.lineTo(20, 14); ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = '800 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('SEARCH', 0, 38);
    ctx.restore();
  }

  // Text that faces the player standing at that end of the table.
  facingText(ctx, text, side, x, y, font, color, alpha = 1) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(side === 0 ? Math.PI / 2 : -Math.PI / 2);
    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 8;
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.strokeText(text, 0, 0);
    ctx.globalAlpha = alpha || 1;
    ctx.fillStyle = color;
    ctx.fillText(text, 0, 0);
    ctx.restore();
  }

  drawBanners(ctx) {
    for (const b of this.banners) {
      const k = b.t / 2.2, a = Math.min(1, (1 - k) * 3), s = 1 + Math.min(1, b.t * 6) * 0.2 - 0.2;
      ctx.save();
      ctx.globalAlpha = a;
      if (b.side < 0) {
        textBothSides(ctx, b.text, b.x, b.y, 110 + k * 20, { font: `900 ${Math.round(90 * s)}px system-ui, sans-serif`, color: '#fff', glow: 'rgba(150,200,255,0.9)' });
      } else {
        this.facingText(ctx, b.text, b.side, b.x, b.y, `900 ${Math.round(84 * s)}px system-ui, sans-serif`, this.colour(b.side));
        if (b.sub) this.facingText(ctx, b.sub, b.side, b.x + (b.side === 0 ? -78 : 78), b.y, '800 34px system-ui, sans-serif', '#fff', 0.95);
      }
      ctx.restore();
    }
  }

  drawWin(ctx) {
    const { W, H } = this, s = this.winner, t = this.time - this.wonAt;
    const a = Math.min(1, t * 2);
    ctx.save();
    const band = ctx.createLinearGradient(0, 0, W, 0);
    band.addColorStop(0, 'rgba(0,0,0,0)'); band.addColorStop(0.25, 'rgba(0,0,0,0.6)');
    band.addColorStop(0.75, 'rgba(0,0,0,0.6)'); band.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = a;
    ctx.fillStyle = band;
    ctx.fillRect(0, H / 2 - 270, W, 540);
    ctx.restore();
    ctx.save();
    ctx.globalAlpha = a;
    const team = this.team[s];
    if (team) drawLogo(ctx, team, W / 2, H / 2, 230 + Math.sin(t * 3) * 10);
    textBothSides(ctx, `${this.name(s).toUpperCase()} WINS`, W / 2, H / 2, 185, { font: '900 82px system-ui, sans-serif', color: this.colour(s), glow: `rgba(${this.rgb[s]},1)` });
    ctx.restore();
  }

  // ------------------------------------------------------------------ DOM team picker
  buildDom() {
    const d = document.createElement('div');
    d.className = 'ui';
    d.style.cssText = 'position:fixed;right:14px;top:14px;z-index:24;display:flex;gap:6px;font:14px system-ui,sans-serif';
    d.innerHTML = `
      <button data-a="teams">Teams</button><button data-a="rack">Rack cups</button>
      <div class="panel hidden" style="right:0;top:52px;width:min(420px,92vw);max-height:70vh;display:flex;flex-direction:column;gap:8px">
        <div style="display:flex;gap:6px"><button data-side="0">Left end</button><button data-side="1">Right end</button></div>
        <input type="search" placeholder="Search all schools…" style="font:inherit;padding:8px 10px;border-radius:8px;border:1px solid #3a4a70;background:#0b1428;color:#fff">
        <div class="list" style="overflow:auto;display:grid;grid-template-columns:1fr 1fr;gap:4px"></div>
      </div>`;
    const style = 'color:#e8f1ff;background:rgba(8,16,34,.85);border:1px solid rgba(150,200,255,.3);border-radius:9px;min-height:40px;padding:0 12px;cursor:pointer;font:inherit';
    d.querySelectorAll('button').forEach((b) => (b.style.cssText = style));
    document.body.appendChild(d);
    this.dom = d;
    this.pickSide = 0;
    const panel = d.querySelector('.panel'), input = d.querySelector('input');
    input.addEventListener('keydown', (e) => e.stopPropagation());
    input.addEventListener('input', () => this.refreshDom());
    d.addEventListener('pointerdown', (e) => e.stopPropagation());
    d.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.a === 'teams') { panel.classList.toggle('hidden'); this.refreshDom(); if (!panel.classList.contains('hidden')) input.focus(); }
      if (b.dataset.a === 'rack') this.rackSimCups();
      if (b.dataset.side) { this.pickSide = +b.dataset.side; this.refreshDom(); }
      if (b.dataset.id) this.setTeam(this.pickSide, teamById(b.dataset.id));
    });
  }

  refreshDom() {
    const d = this.dom;
    if (!d) return;
    d.querySelectorAll('[data-side]').forEach((b) => {
      const s = +b.dataset.side, t = this.team[s];
      b.textContent = `${s ? 'Right' : 'Left'}: ${t ? t.school : '—'}`;
      b.style.outline = s === this.pickSide ? '2px solid #ffd54a' : 'none';
    });
    const q = d.querySelector('input').value.trim().toLowerCase();
    // every school, A-Z (search narrows it)
    const list = teams().filter((t) => !q || (t.name + ' ' + t.abbr).toLowerCase().includes(q)).sort((a, b) => a.name.localeCompare(b.name));
    d.querySelector('.list').innerHTML = list.map((t) =>
      `<button data-id="${t.id}" style="display:flex;align-items:center;gap:8px;text-align:left;color:#e8f1ff;background:${this.team[this.pickSide] === t ? 'rgba(255,213,74,.25)' : 'rgba(255,255,255,.05)'};border:1px solid rgba(150,200,255,.15);border-radius:8px;padding:4px 6px;cursor:pointer;font:13px system-ui">
        <span style="flex:none;width:34px;height:34px;${logoCss(t, 34)}"></span><span>${t.name}</span></button>`).join('');
  }

  // Demo helper: put (or clear) two full racks of simulated cups.
  rackSimCups() {
    const m = this.app.mouse;
    if (m.cups.length) { m.cups.length = 0; return; }
    for (const side of [0, 1]) for (const [x, y] of this.slots(side)) m.cups.push({ x: x / this.W, y: y / this.H });
  }
}
