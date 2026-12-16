// On-table UI: everything a guest needs, drawn on the island and driven by touch (no laptop needed).
// - "Hold for menu" buttons in the middle of both long edges: hold ~0.7 s to open the menu facing you.
// - Menu: Scenes / Games (photo tiles, paged) and Music (style layers, random, intensity, colours), plus
//   sound, music and reset in the footer.
// - Team search (used by Mile High Pong): a big on-table keyboard with live results.
// While a panel is open it takes all touches (scenes don't see them). Cups keep working.

import { sfx } from './sfx.js';
import { loadImage } from './fx.js';
import { UI, font, rr, soft, glassPanel, chip, badge, qrPlate, toastAt, easeOut, openSpring, pressScale, clamp01 } from './ui-style.js';
import { teams, popularTeams, drawLogo, brighten } from './teams.js';
import { BORDERS, TRANSITIONS, isNye, welcomeText, transitionOf } from './party.js';
import { PREVIEW } from './net.js';
import { rulesFor } from './rules.js';
import { STYLES } from './musicviz.js';

const HOLD = 0.7;
const PW = 1000, PH = 880; // panel size in its own (rotated) frame
const KEYS = ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'];
const GOLD = UI.gold;
const CLOSE_TIME = 0.17;
const PER_PAGE = 12;
const PALETTES = { scene: 'Match scene', ice: 'Ice', aurora: 'Aurora', sunset: 'Sunset', party: 'Party', candle: 'Candle', white: 'White', random: 'Random' };

export class TableUI {
  constructor(app) {
    this.app = app;
    this.W = app.W;
    this.H = app.H;
    this.panel = null;   // { kind, facing, ... }
    this.prev = [];      // touch points last frame (canvas px), to detect new taps
    this.hold = [0, 0];  // hold timers for the two menu buttons
    this.cool = 0;
    this.time = 0;
    this.flash = null;
    this.thumbs = {};
    this.openT = 0;
    this.closing = null;   // { panel, t }: the panel that is animating away
    this.hoverPts = [];    // hands above the table (canvas px), for the hover lift
    this.hoverK = {};      // smoothed hover amount per button id
    this.pillPress = [-1, -1]; // time the menu pills last fired (spring)
    this.rulesPress = -1;
    this.tabX = null;      // animated position of the gold tab indicator
    this.tabT = 1;         // time since the tab changed (content fades in)
  }

  get open() { return !!this.panel; }

  // ---------------------------------------------------------------- frame & orientation
  // facing: 'bottom' | 'top' (long sides) | 'left' | 'right' (ends, for Pong players)
  frame(facing) {
    const { W, H } = this;
    if (facing === 'top') return { cx: W / 2, cy: H / 2, rot: Math.PI, s: H / (PH + 60) };
    if (facing === 'left') return { cx: W * 0.26, cy: H / 2, rot: Math.PI / 2, s: H / (PW + 40) };
    if (facing === 'right') return { cx: W * 0.74, cy: H / 2, rot: -Math.PI / 2, s: H / (PW + 40) };
    return { cx: W / 2, cy: H / 2, rot: 0, s: H / (PH + 60) };
  }

  toLocal(f, x, y) {
    const dx = x - f.cx, dy = y - f.cy, c = Math.cos(-f.rot), s = Math.sin(-f.rot);
    return [(dx * c - dy * s) / f.s, (dx * s + dy * c) / f.s];
  }

  menuButtons() {
    return [{ x: this.W / 2, y: this.H - 46, facing: 'bottom' }, { x: this.W / 2, y: 46, facing: 'top' }];
  }

  // "Rules" pills next to the menu pills, in games only. A tap opens the rules facing you.
  rulesButtons() {
    const S = this.app.scene.constructor;
    if ((S.kind || 'ambient') !== 'game' || !rulesFor(S)) return [];
    return [{ x: this.W / 2 + 196, y: this.H - 46, facing: 'bottom' }, { x: this.W / 2 - 196, y: 46, facing: 'top' }];
  }

  openRules(facing) {
    const S = this.app.scene.constructor;
    this.panel = { kind: 'rules', facing, title: `How to play ${S.title}`, rules: rulesFor(S) };
    this.opened();
    this.cool = 0.4;
    this.rulesPress = this.time;
    sfx.play('whoosh', { vol: 0.3 });
  }

  // ---------------------------------------------------------------- input
  // Returns true when the UI used this frame's touches (the app then hides them from the scene).
  update(dt, field) {
    this.time += dt;
    this.openT += dt;
    this.tabT += dt;
    this.cool -= dt;
    if (this.closing && (this.closing.t += dt) > CLOSE_TIME) this.closing = null;
    this.hoverPts = field.hovers.map((t) => [t.x * this.W, t.y * this.H]);
    const pts = field.touches.map((t) => [t.x * this.W, t.y * this.H]);
    const fresh = pts.filter(([x, y]) => !this.prev.some(([px, py]) => Math.hypot(px - x, py - y) < 70));
    this.prev = pts;

    if (!this.panel) {
      let holding = false;
      this.menuButtons().forEach((b, i) => {
        const on = pts.some(([x, y]) => Math.hypot(x - b.x, y - b.y) < 80);
        this.hold[i] = on ? this.hold[i] + dt : 0;
        holding ||= on;
        if (this.hold[i] >= HOLD) {
          this.hold[i] = 0;
          this.pillPress[i] = this.time;
          if (this.app.party.locked && !this.app.party.preview) this.app.ui.toast('The table is locked for the Ball Drop. Back after midnight!');
          else this.openMenu(b.facing);
        }
      });
      for (const b of this.rulesButtons()) {
        if (fresh.some(([x, y]) => Math.abs(x - b.x) < 70 && Math.abs(y - b.y) < 38)) { this.openRules(b.facing); return true; }
        holding ||= pts.some(([x, y]) => Math.abs(x - b.x) < 70 && Math.abs(y - b.y) < 38);
      }
      return holding;
    }

    const f = this.frame(this.panel.facing);
    if (this.cool <= 0) {
      for (const [x, y] of fresh) {
        const [lx, ly] = this.toLocal(f, x, y);
        const hit = this.buttons().find((b) => b.press && lx >= b.x && lx <= b.x + b.w && ly >= b.y && ly <= b.y + b.h);
        if (hit) {
          this.flash = { id: hit.id || hit.label, at: this.time };
          this.cool = 0.12;
          sfx.play('tap', { x: x / this.W, pitch: hit.accent ? 0.84 : hit.type === 'key' ? 1.12 : 1 });
          hit.press();
          break;
        }
        // tapping outside the panel closes it
        if (Math.abs(lx) > PW / 2 + 40 || Math.abs(ly) > PH / 2 + 40) { this.close(); break; }
      }
    }
    return true;
  }

  // ---------------------------------------------------------------- panels
  openMenu(facing) {
    const cur = this.app.scene.constructor, tab = (cur.kind || 'ambient') === 'game' ? 'game' : 'ambient';
    const list = this.sceneTiles(tab), idx = list.findIndex(({ i }) => i === this.app.sceneIndex);
    this.panel = { kind: 'menu', facing, tab, page: Math.max(0, Math.floor(idx / PER_PAGE)) };
    this.opened();
    sfx.play('whoosh', { vol: 0.4 });
  }

  // a new panel starts its open animation (and replaces any panel still animating away)
  opened() {
    this.openT = 0;
    this.closing = null;
    this.tabX = null;
    this.tabT = 1;
    this.flash = null;
  }

  // opts.pool(): the teams to search (default: every college team); opts.suggest(): shown before typing.
  openTeamSearch(facing, title, onPick, opts = {}) {
    this.panel = { kind: 'search', facing, title, onPick, q: '', pool: opts.pool, suggest: opts.suggest, hint: opts.hint };
    this.opened();
    sfx.play('whoosh', { vol: 0.4 });
  }

  // Free text (e.g. a player's name) with the same on-table keyboard.
  openTextInput(facing, title, initial, onDone) {
    this.panel = { kind: 'text', facing, title, onDone, q: (initial || '').toUpperCase() };
    this.opened();
    sfx.play('whoosh', { vol: 0.4 });
  }

  // The host's phone remote: a big QR code (it controls the table, so it lives in the menu, not on the wall).
  openQr(facing) {
    this.panel = { kind: 'qr', facing, title: 'Your phone remote' };
    this.opened();
  }

  close() {
    if (this.panel) this.closing = { panel: this.panel, t: 0, flash: this.flash };
    this.panel = null;
    this.prev = [];
  }

  sceneTiles(tab) {
    return this.app.sceneList.map((S, i) => ({ S, i })).filter(({ S }) => (S.kind || 'ambient') === tab);
  }

  thumb(S) {
    const name = S.backdrop && S.backdrop.image;
    if (!name) return null;
    return (this.thumbs[name] ||= loadImage(name));
  }

  // Buttons of the open panel in panel-local coordinates (origin = centre).
  buttons() {
    const p = this.panel, app = this.app, c = app.config, out = [], L = -PW / 2 + 40, T = -PH / 2, R = PW / 2 - 40;
    const add = (o) => (out.push(o), o);
    add({ type: 'close', id: 'close', x: R - 64, y: T + 34, w: 64, h: 64, press: () => this.close() });

    if (p.kind === 'menu') {
      // segmented tabs
      const tabs = [['ambient', 'Scenes'], ['game', 'Games'], ['music', 'Music'], ['party', 'Party']], tw = 200;
      tabs.forEach(([k, label], i) => add({ type: 'tab', id: 'tab' + k, label, x: L + 6 + i * tw, y: T + 130, w: tw, h: 60, on: p.tab === k, press: () => { if (p.tab !== k) this.tabT = 0; p.tab = k; p.page = 0; } }));

      if (p.tab === 'music') this.musicButtons(add, L, T, R);
      else if (p.tab === 'party') this.partyButtons(add, L, T, R);
      else {
        const list = this.sceneTiles(p.tab), pages = Math.max(1, Math.ceil(list.length / PER_PAGE));
        p.page = Math.min(p.page, pages - 1);
        const cols = 4, gap = 16, tw2 = (R - L - gap * (cols - 1)) / cols, th = 128;
        list.slice(p.page * PER_PAGE, (p.page + 1) * PER_PAGE).forEach(({ S, i }, k) => {
          add({ type: 'tile', id: 'scene' + i, label: S.title, S, x: L + (k % cols) * (tw2 + gap), y: T + 222 + Math.floor(k / cols) * (th + gap), w: tw2, h: th, on: i === app.sceneIndex, press: () => { app.setScene(i); this.close(); } });
        });
        if (pages > 1) {
          const y = T + 222 + 3 * (th + gap) + 4;
          add({ type: 'page', id: 'pgprev', label: '‹', x: L, y, w: 70, h: 52, dim: p.page === 0, press: () => { if (p.page > 0) this.tabT = 0; p.page = Math.max(0, p.page - 1); } });
          add({ type: 'page', id: 'pgnext', label: '›', x: R - 70, y, w: 70, h: 52, dim: p.page >= pages - 1, press: () => { if (p.page < pages - 1) this.tabT = 0; p.page = Math.min(pages - 1, p.page + 1); } });
          add({ type: 'dots', x: 0, y: y + 26, w: 0, h: 0, n: pages, cur: p.page });
        }
      }
      // footer chips
      const hasRules = (app.scene.constructor.kind || 'ambient') === 'game' && rulesFor(app.scene.constructor);
      const nF = hasRules ? 5 : 4, y = PH / 2 - 104, fw = (R - L - (nF - 1) * 14) / nF;
      add({ type: 'chip', id: 'fsound', icon: c.sound !== false ? '🔊' : '🔇', label: c.sound !== false ? 'Sound on' : 'Muted', x: L, y, w: fw, h: 70, on: c.sound !== false, press: () => app.toggleSound() });
      add({ type: 'chip', id: 'fmusic', icon: '♪', label: c.musicMode ? 'Music on' : 'Music off', x: L + (fw + 14), y, w: fw, h: 70, on: !!c.musicMode, press: () => app.toggleMusic() });
      add({ type: 'chip', id: 'freset', icon: '↺', label: 'Reset scene', x: L + 2 * (fw + 14), y, w: fw, h: 70, press: () => { app.scene.reset && app.scene.reset(); this.close(); } });
      if (hasRules) add({ type: 'chip', id: 'frules', icon: '?', label: 'Rules', x: L + 3 * (fw + 14), y, w: fw, h: 70, press: () => this.openRules(p.facing) });
      add({ type: 'chip', id: 'fclose', icon: '✓', label: 'Done', x: L + (nF - 1) * (fw + 14), y, w: fw, h: 70, accent: true, press: () => this.close() });
    }

    if (p.kind === 'qr') {
      add({ type: 'chip', id: 'qdone', icon: '✓', label: 'Done', x: R - 260, y: PH / 2 - 104, w: 260, h: 70, accent: true, press: () => this.close() });
    }

    if (p.kind === 'rules') {
      add({ type: 'chip', id: 'rdone', icon: '✓', label: 'Got it', x: R - 260, y: PH / 2 - 104, w: 260, h: 70, accent: true, press: () => this.close() });
    }

    if (p.kind === 'search' || p.kind === 'text') {
      add({ type: 'field', x: L, y: T + 120, w: R - L, h: 76 });
      if (p.kind === 'search') this.results().forEach((t, k) => {
        add({ type: 'result', id: 'res' + k, label: t.name, team: t, x: L + (k % 2) * ((R - L) / 2 + 8), y: T + 214 + Math.floor(k / 2) * 86, w: (R - L) / 2 - 8, h: 76, press: () => { p.onPick(t); this.close(); sfx.play('chime'); } });
      });
      const kw = 80, kh = 80, gap = 9, ky = T + 486;
      KEYS.forEach((row, r) => {
        const rowW = row.length * (kw + gap) - gap + (r === 2 ? 2 * (kw + gap) : 0);
        let x = -rowW / 2;
        const y = ky + r * (kh + gap);
        for (const ch of row) { add({ type: 'key', id: 'k' + ch, label: ch, x, y, w: kw, h: kh, press: () => (p.q += ch) }); x += kw + gap; }
        if (r === 2) add({ type: 'key', id: 'kbs', label: '⌫', x, y, w: kw * 2 + gap, h: kh, special: true, press: () => (p.q = p.q.slice(0, -1)) });
      });
      const y = ky + 3 * (kh + gap);
      add({ type: 'key', id: 'kclr', label: 'Clear', x: -460, y, w: 220, h: kh, special: true, press: () => (p.q = '') });
      add({ type: 'key', id: 'ksp', label: 'Space', x: -225, y, w: 450, h: kh, press: () => (p.q += ' ') });
      add({ type: 'key', id: 'kdone', label: 'Done', x: 240, y, w: 220, h: kh, accent: true, press: () => { if (p.kind === 'text' && p.q.trim()) p.onDone(p.q.trim()); this.close(); } });
    }
    return out;
  }

  // Music tab: style layers (tap to stack), random modes, intensity, colours, auto-switch.
  musicButtons(add, L, T, R) {
    const app = this.app, c = app.config, rnd = c.musicRandom || 'off', picks = c.musicStyles || ['glow'];
    const W2 = R - L;
    add({ type: 'label', label: 'LAYERS · tap to stack, tap again to remove', x: L, y: T + 222 });
    Object.entries(STYLES).forEach(([k, v], i) => {
      const w = (W2 - 3 * 12) / 4;
      add({ type: 'chip', id: 'sty' + k, label: v, x: L + (i % 4) * (w + 12), y: T + 244 + Math.floor(i / 4) * 74, w, h: 62, on: rnd === 'off' && picks.includes(k), press: () => app.viz.toggle(k) });
    });
    add({ type: 'label', label: 'MODE', x: L, y: T + 412 });
    [['off', 'My picks'], ['solo', 'Random solo'], ['mix', 'Random mix']].forEach(([k, v], i) => {
      const w = (W2 - 2 * 12) / 3;
      add({ type: 'chip', id: 'rnd' + k, label: v, x: L + i * (w + 12), y: T + 434, w, h: 62, on: rnd === k, press: () => app.setMusicOption('musicRandom', k) });
    });
    add({ type: 'label', label: 'INTENSITY', x: L, y: T + 530 });
    ['low', 'med', 'high'].forEach((k, i) => {
      add({ type: 'chip', id: 'int' + k, label: k === 'med' ? 'Medium' : k[0].toUpperCase() + k.slice(1), x: L + i * 148, y: T + 552, w: 136, h: 62, on: (c.musicIntensity || 'med') === k, press: () => app.setMusicOption('musicIntensity', k) });
    });
    add({ type: 'label', label: 'COLOURS', x: L + 470, y: T + 530 });
    add({ type: 'chip', id: 'pal', icon: '🎨', label: PALETTES[c.musicPalette || 'scene'] || 'Colours', x: L + 470, y: T + 552, w: 230, h: 62, press: () => app.cycleMusicPalette() });
    add({ type: 'chip', id: 'auto', label: 'Next scene on drops', x: L + 712, y: T + 552, w: W2 - 712, h: 62, on: !!c.musicAutoSwitch, small: true, press: () => app.setMusicOption('musicAutoSwitch', !c.musicAutoSwitch) });
  }

  // Party tab: autopilot, border, transitions, welcome screen, and the reliability tools.
  partyButtons(add, L, T, R) {
    const app = this.app, c = app.config, party = app.party, W2 = R - L, facing = this.panel.facing;
    const row = (label, y, items) => {
      add({ type: 'label', label, x: L, y });
      const w = (W2 - (items.length - 1) * 12) / items.length;
      items.forEach((it, i) => add({ type: 'chip', h: 62, small: items.length > 4, ...it, x: L + i * (w + 12), y: y + 22, w }));
    };
    const mins = c.autopilotMin || 4;
    // Clear wall: first tap asks, second (within 3 s) hides every photo and note; then Undo for a while
    const now = performance.now(), ask = now - (this._wallAsk || -1e9) < 3000, undo = now - (this._wallDone || -1e9) < 20000;
    row('AUTOPILOT · rotates scenes when nobody is touching · PHONE REMOTE · GUEST WALL', T + 222, [
      { id: 'ap', label: c.autopilot ? 'Autopilot on' : 'Autopilot off', on: !!c.autopilot, accent: !c.autopilot, press: () => app.toggleAutopilot() },
      ...[2, 4, 8].map((m) => ({ id: 'apm' + m, label: `Every ${m} min`, on: mins === m, press: () => { c.autopilotMin = m; app.saveConfig(); } })),
      { id: 'phone', label: 'Phone remote', accent: true, press: () => this.openQr(facing) },
      undo && !ask
        ? { id: 'wall', label: 'Undo clear', press: () => { this._wallDone = 0; app.remoteCommand('unclearwall'); } }
        : { id: 'wall', label: ask ? 'Sure? Clear' : 'Clear wall', on: ask, warn: ask, press: () => {
          if (ask) { this._wallAsk = 0; this._wallDone = performance.now(); app.remoteCommand('clearwall'); }
          else { this._wallAsk = performance.now(); app.ui.toast('Tap again to clear every photo and note from the wall'); }
        } },
    ]);
    row('BORDER', T + 330, Object.entries(BORDERS).map(([k, v]) => ({ id: 'bd' + k, label: v, on: (c.border || 'off') === k, press: () => app.cycleOption('border', BORDERS, k) })));
    row('SCENE TRANSITIONS', T + 438, Object.entries(TRANSITIONS).map(([k, v]) => ({ id: 'tr' + k, label: v, on: transitionOf(c) === k, press: () => app.cycleOption('transition', TRANSITIONS, k) })));
    row("WELCOME · THEME · BALL DROP (the table locks at 11:45 for the show)", T + 546, [
      { id: 'wshow', label: 'Show it now', press: () => { this.close(); party.showWelcome(); } },
      { id: 'theme', label: isNye(c) ? "New Year's" : 'Christmas', on: true, press: () => app.setTheme(isNye(c) ? 'christmas' : 'newyear') },
      { id: 'wtext', label: 'Edit message', press: () => this.openTextInput(facing, 'Welcome message', welcomeText(c), (v) => { c.welcomeText = v; app.saveConfig(); party.showWelcome(); }) },
      { id: 'wfrom', label: 'Edit "from"', press: () => this.openTextInput(facing, 'Signed', c.welcomeFrom || 'FROM NIKITA', (v) => { c.welcomeFrom = v; app.saveConfig(); party.showWelcome(); }) },
      { id: 'mid', label: c.midnightOn === false ? 'Midnight: off' : 'Midnight auto', on: c.midnightOn !== false, press: () => { c.midnightOn = c.midnightOn === false; app.saveConfig(); } },
      { id: 'prev1', label: app.party.preview ? 'End preview' : 'Preview', accent: !app.party.preview, press: () => app.party.startPreview(app.party.preview ? 'end' : 'lock') },
      { id: 'prev2', label: 'Last 90 s', press: () => app.party.startPreview('final') },
      { id: 'won', label: 'Show at start', on: c.welcomeOn !== false, press: () => { c.welcomeOn = c.welcomeOn === false; app.saveConfig(); } },
    ]);
    row('PARTY TOOLS', T + 654, [
      { id: 'calm', label: party.calm ? 'Calm: on' : 'Calm mode', on: !!party.calm, press: () => party.toggleCalm() },
      { id: 'amb', label: 'Ambience', on: c.ambience !== false, press: () => { c.ambience = c.ambience === false; app.saveConfig(); } },
      { id: 'bud', label: 'Cup buddies', on: c.cupBuddies !== false, press: () => { c.cupBuddies = c.cupBuddies === false; app.saveConfig(); } },
      { id: 'bench', label: 'Speed check', press: () => { this.close(); party.startBench(); } },
      { id: 'kin', label: 'Kinect setup', press: () => { this.close(); if (app.calib) app.calib.start(); } },
      { id: 'reh', label: 'Rehearsal', press: () => { this.close(); app.rehearsal.start(); } },
      { id: 'stats', label: 'Stats', press: () => { this.close(); app.remoteCommand('stats'); } },
      { id: 'rstats', label: 'Clear stats', press: () => {
        // two taps, so a stray finger can't wipe the night
        if (performance.now() - (this._clearAsk || -1e9) < 4000) { if (app.stats) app.stats.reset(); this._clearAsk = 0; app.ui.toast('Party stats cleared'); }
        else { this._clearAsk = performance.now(); app.ui.toast('Tap Clear stats again to wipe tonight\'s stats'); }
      } },
    ]);
  }

  results() {
    const q = this.panel.q.trim().toLowerCase();
    if (!q && this.panel.suggest) return this.panel.suggest().slice(0, 6);
    if (!q) return popularTeams().filter((t) => /Colorado|Denver|Air Force|Fort Lewis|Mines|Mesa|Western Colorado|Adams/.test(t.name)).slice(0, 6);
    const all = this.panel.pool ? this.panel.pool() : teams();
    const starts = all.filter((t) => t.name.toLowerCase().startsWith(q) || (t.abbr || '').toLowerCase() === q);
    const words = all.filter((t) => !starts.includes(t) && t.name.toLowerCase().split(/[\s-]+/).some((w) => w.startsWith(q)));
    const any = all.filter((t) => !starts.includes(t) && !words.includes(t) && t.name.toLowerCase().includes(q));
    return [...starts, ...words, ...any].slice(0, 6);
  }

  // ---------------------------------------------------------------- drawing
  render(ctx) {
    if (this.panel) this.renderPanel(ctx, this.panel, this.openT, 0);
    else {
      if (this.closing) {
        // draw the closing panel with its own buttons (buttons() reads this.panel)
        const keep = this.flash;
        this.panel = this.closing.panel;
        this.flash = this.closing.flash;
        try { this.renderPanel(ctx, this.panel, 1, this.closing.t / CLOSE_TIME); } finally { this.panel = null; this.flash = keep; }
      }
      this.renderMenuButtons(ctx);
    }
    this.renderToast(ctx);
  }

  // A panel: the backdrop dims, the glass panel springs up from the viewer's side (scale overshoot + fade +
  // slide); closing fades, shrinks a touch and slides back down.
  renderPanel(ctx, p, openT, closeK) {
    const { W, H } = this;
    const inK = easeOut(openT / 0.2), outK = easeOut(closeK);
    const vis = inK * (1 - outK);
    if (vis <= 0.001) return;
    const sc = closeK > 0 ? 1 - 0.05 * outK : 0.9 + 0.1 * openSpring(openT);
    const slide = closeK > 0 ? 26 * outK : 40 * (1 - easeOut(openT / 0.32));

    ctx.save();
    ctx.fillStyle = `rgba(3,3,8,${0.58 * vis})`;
    ctx.fillRect(0, 0, W, H);
    const f = this.frame(p.facing);
    ctx.translate(f.cx, f.cy);
    ctx.rotate(f.rot);
    ctx.scale(f.s * sc, f.s * sc);
    ctx.translate(0, slide);
    ctx.globalAlpha = vis;

    glassPanel(ctx, -PW / 2, -PH / 2, PW, PH, { r: UI.r.xl, alpha: 0.93, line: 0.45, shadow: 0.7 });

    // header
    const L = -PW / 2 + 40, T = -PH / 2;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = UI.text;
    ctx.font = font(40, 800);
    ctx.fillText(p.kind === 'menu' ? 'Counter Intelligence' : p.title, L, T + 74);
    ctx.fillStyle = UI.textDim;
    ctx.font = font(21, 500);
    const sub = p.kind === 'qr' ? 'Scan with your phone camera. Keep it to yourself: it controls the table.' : p.kind === 'rules' ? p.rules.goal : p.kind === 'text' ? 'Type, then tap Done' : p.kind === 'search' ? (p.hint || 'Type a school · 1,200 NCAA teams')
      : p.tab === 'music' ? 'Make every scene react to the music'
        : p.tab === 'party' ? 'Keep the night running by itself'
        : `Now playing: ${this.app.scene.constructor.title}`;
    ctx.fillText(sub, L, T + 106);

    const btns = this.buttons();
    if (p.kind === 'menu') {
      // tab track with a gold indicator that glides to the chosen tab
      rr(ctx, L, T + 124, 812, 72, 36);
      ctx.fillStyle = 'rgba(255,246,226,0.06)';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = `rgba(${GOLD},0.14)`;
      ctx.stroke();
      const on = btns.find((b) => b.type === 'tab' && b.on);
      if (on) {
        if (this.tabX == null || closeK > 0) this.tabX = on.x;
        this.tabX += (on.x - this.tabX) * Math.min(1, (this.app._dt || 0.016) * 16);
        if (Math.abs(on.x - this.tabX) < 0.5) this.tabX = on.x;
        const pr = this.flash && this.flash.id === on.id ? this.time - this.flash.at : -1;
        chip(ctx, this.tabX, on.y, on.w, on.h, { state: 'accent', press: pr });
      }
    }

    if (p.kind === 'qr') this.drawQr(ctx, T);
    if (p.kind === 'rules') this.drawRules(ctx, p.rules.lines, L, T + 160, PW - 80);
    // content below the tabs fades + slides in when the tab or page changes
    const ck = easeOut(this.tabT / 0.22);
    for (const b of btns) {
      const content = p.kind === 'menu' && b.y > T + 200 && b.y < PH / 2 - 110;
      if (content && ck < 1) {
        ctx.save();
        ctx.globalAlpha *= ck;
        ctx.translate(0, (1 - ck) * 18);
        this.drawButton(ctx, b, f);
        ctx.restore();
      } else this.drawButton(ctx, b, f);
    }
    ctx.restore();
  }

  // The toast (see UI.toast in main.js): along both long sides when nothing is open, or as a tab on the
  // top edge of the open panel, facing whoever is using it.
  renderToast(ctx) {
    const ui = this.app.ui, ts = ui && ui.toastState;
    if (!ts) return;
    const age = (performance.now() - ts.t0) / 1000, dur = ts.dur / 1000;
    if (age > dur + 0.3) return;
    const outK = age > dur ? (age - dur) / 0.3 : 0;
    const { W, H } = this;
    if (this.panel) {
      const f = this.frame(this.panel.facing);
      ctx.save();
      ctx.translate(f.cx, f.cy);
      ctx.rotate(f.rot);
      ctx.scale(f.s, f.s);
      toastAt(ctx, 0, -PH / 2 - 2, ts.text, age, outK, PW - 160);
      ctx.restore();
      return;
    }
    for (const top of [false, true]) {
      ctx.save();
      if (top) { ctx.translate(W, H); ctx.rotate(Math.PI); }
      toastAt(ctx, W / 2, H - 134, ts.text, age, outK, 1100);
      ctx.restore();
    }
  }

  drawQr(ctx, T) {
    const net = this.app.net, url = net && net.remoteUrl;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    if (!url) {
      ctx.fillStyle = UI.text; ctx.font = font(30, 600);
      ctx.fillText('Phone remote is not available', 0, 0);
      return;
    }
    if (!this._qr || this._qrUrl !== url) { this._qr = net.qr(url); this._qrUrl = url; }
    const S = 440, y = T + 150;
    const q = qrPlate(ctx, -S / 2 - 24, y - 24, S + 48, { r: UI.r.lg, pad: 24 });
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this._qr, q.x, q.y, q.s, q.s);
    ctx.imageSmoothingEnabled = true;
    ctx.fillStyle = net.available ? `rgba(${UI.green},0.95)` : 'rgba(255,196,130,0.95)';
    ctx.font = font(22, 600);
    ctx.fillText(net.available ? 'Connected · works on Wi-Fi or mobile data' : PREVIEW ? 'Preview: the remote works when the app runs on the laptop (start.bat)' : 'No internet on the laptop right now', 0, y + S + 62);
  }

  // numbered rule lines, wrapped to the panel width, shrinking the font if there are many
  drawRules(ctx, lines, L, top, width) {
    let fs = 30, rows;
    const wrap = (text) => {
      const words = text.split(' '), out = [];
      let line = '';
      for (const w of words) {
        const t = line ? line + ' ' + w : w;
        if (ctx.measureText(t).width > width - 70 && line) { out.push(line); line = w; } else line = t;
      }
      out.push(line);
      return out;
    };
    for (; fs >= 20; fs -= 2) {
      ctx.font = font(fs, 500);
      rows = lines.map(wrap);
      const h = rows.reduce((a, r) => a + r.length * fs * 1.3 + fs * 0.6, 0);
      if (h < PH / 2 - 130 - top) break;
    }
    let y = top + fs;
    rows.forEach((r, i) => {
      // each rule slides in a beat after the one before
      const k = easeOut((this.openT - 0.08 - i * 0.05) / 0.3);
      ctx.save();
      ctx.globalAlpha *= k;
      ctx.translate((1 - k) * 24, 0);
      badge(ctx, L + 18, y - fs * 0.35, fs * 0.62, String(i + 1));
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = UI.text;
      ctx.font = font(fs, 500);
      r.forEach((line) => { ctx.fillText(line, L + 60, y); y += fs * 1.3; });
      ctx.restore();
      y += fs * 0.6;
    });
  }

  // How much a hand hovers over button b (0..1, eased), from the hover points in panel-local coordinates.
  hoverOf(b, f) {
    const id = b.id || b.label;
    if (!id || !b.press) return 0;
    const over = this.hoverPts.some(([x, y]) => { const [lx, ly] = this.toLocal(f, x, y); return lx >= b.x && lx <= b.x + b.w && ly >= b.y && ly <= b.y + b.h; });
    const k = this.hoverK[id] || 0, nk = k + ((over ? 1 : 0) - k) * Math.min(1, (this.app._dt || 0.016) * 12);
    this.hoverK[id] = nk < 0.01 ? 0 : nk;
    return this.hoverK[id];
  }

  drawButton(ctx, b, f) {
    const pr = this.flash && this.flash.id === (b.id || b.label) ? this.time - this.flash.at : -1;
    const pressed = pr >= 0 && pr < 0.25;
    const hov = f ? this.hoverOf(b, f) : 0;
    const P = this.panel;
    ctx.save();
    ctx.textBaseline = 'middle';
    switch (b.type) {
      case 'label':
        ctx.fillStyle = `rgba(${GOLD},0.72)`;
        ctx.font = font(16, 700);
        ctx.textAlign = 'left';
        if ('letterSpacing' in ctx) ctx.letterSpacing = '0.6px';
        ctx.fillText(b.label, b.x, b.y);
        if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
        break;
      case 'close': {
        const cx = b.x + b.w / 2, cy = b.y + b.h / 2, s = pressScale(pr) * (1 + hov * 0.06);
        ctx.translate(cx, cy); ctx.scale(s, s); ctx.rotate(hov * 0.25);
        ctx.fillStyle = `rgba(255,246,226,${0.08 + hov * 0.08})`;
        ctx.beginPath(); ctx.arc(0, 0, b.w / 2, 0, 6.283); ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = `rgba(${GOLD},${0.3 + hov * 0.5})`;
        ctx.stroke();
        ctx.strokeStyle = UI.text;
        ctx.lineWidth = 4;
        ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(-11, -11); ctx.lineTo(11, 11); ctx.moveTo(11, -11); ctx.lineTo(-11, 11); ctx.stroke();
        break;
      }
      case 'tab': {
        // the gold indicator is drawn by renderPanel; here only the label (+ a hover sheen)
        if (hov > 0.01 && !b.on) { rr(ctx, b.x + 4, b.y + 4, b.w - 8, b.h - 8, 26); ctx.fillStyle = `rgba(255,246,226,${0.07 * hov})`; ctx.fill(); }
        const atTab = this.tabX != null && Math.abs(this.tabX - b.x) < b.w * 0.5;
        ctx.fillStyle = b.on && atTab ? UI.ink : `rgba(${UI.champagne},${0.72 + hov * 0.25})`;
        ctx.font = font(26, 700);
        ctx.textAlign = 'center';
        const s = pressScale(pr);
        ctx.translate(b.x + b.w / 2, b.y + b.h / 2 + 1); ctx.scale(s, s);
        ctx.fillText(b.label, 0, 0);
        break;
      }
      case 'tile': this.drawTile(ctx, b, pr, hov); break;
      case 'page':
        chip(ctx, b.x, b.y, b.w, b.h, { label: b.label, size: 40, press: pr, hover: hov, dim: b.dim });
        break;
      case 'dots':
        for (let i = 0; i < b.n; i++) {
          ctx.fillStyle = i === b.cur ? `rgb(${GOLD})` : 'rgba(255,246,226,0.25)';
          if (i === b.cur) { rr(ctx, b.x + (i - (b.n - 1) / 2) * 26 - 12, b.y - 6, 24, 12, 6); ctx.fill(); } else { ctx.beginPath(); ctx.arc(b.x + (i - (b.n - 1) / 2) * 26, b.y, 5, 0, 6.283); ctx.fill(); }
        }
        break;
      case 'chip':
        chip(ctx, b.x, b.y, b.w, b.h, { label: b.label, icon: b.icon, state: b.warn ? 'warn' : b.accent ? 'accent' : b.on ? 'on' : 'idle', press: pr, hover: hov, size: b.small || b.label.length > 13 ? 22 : 24 });
        break;
      case 'field': {
        rr(ctx, b.x, b.y, b.w, b.h, b.h / 2);
        ctx.fillStyle = 'rgba(255,246,226,0.06)';
        ctx.fill();
        ctx.strokeStyle = `rgba(${GOLD},${0.6 + 0.2 * Math.sin(this.time * 3)})`;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.strokeStyle = `rgba(${UI.champagne},0.6)`;
        ctx.lineWidth = 4;
        ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(b.x + 44, b.y + b.h / 2 - 3, 13, 0, 6.283); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(b.x + 53, b.y + b.h / 2 + 7); ctx.lineTo(b.x + 63, b.y + b.h / 2 + 17); ctx.stroke();
        const q = P.q;
        ctx.fillStyle = q ? UI.text : UI.textFaint;
        ctx.font = font(36, 700);
        ctx.textAlign = 'left';
        const tx = b.x + 84, label = q || (P.kind === 'text' ? 'Type a name…' : P.pool ? 'Search teams…' : 'Search schools…');
        ctx.fillText(label, tx, b.y + b.h / 2 + 1);
        // soft blinking caret
        const ca = 0.5 + 0.5 * Math.cos(this.time * 5);
        ctx.fillStyle = `rgba(${GOLD},${ca})`;
        ctx.fillRect(tx + (q ? ctx.measureText(q).width + 4 : -6), b.y + 20, 3, b.h - 40);
        break;
      }
      case 'result': {
        const t = b.team, s = pressScale(pr), lift = hov * 3;
        ctx.translate(b.x + b.w / 2, b.y + b.h / 2 - lift); ctx.scale(s, s); ctx.translate(-(b.x + b.w / 2), -(b.y + b.h / 2));
        rr(ctx, b.x, b.y, b.w, b.h, UI.r.md);
        ctx.fillStyle = pressed ? `rgba(${GOLD},0.2)` : `rgba(255,246,226,${0.05 + hov * 0.05})`;
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = `rgba(${GOLD},${0.12 + hov * 0.4})`;
        ctx.stroke();
        ctx.fillStyle = brighten(t.color, 0.35);
        rr(ctx, b.x + 10, b.y + 14, 6, b.h - 28, 3); ctx.fill();
        drawLogo(ctx, t, b.x + 58, b.y + b.h / 2, 56);
        ctx.fillStyle = UI.text;
        ctx.textAlign = 'left';
        ctx.font = font(t.name.length > 22 ? 22 : 26, 700);
        ctx.fillText(t.name.length > 30 ? t.name.slice(0, 29) + '…' : t.name, b.x + 98, b.y + b.h / 2 + 1);
        break;
      }
      case 'key':
        chip(ctx, b.x, b.y, b.w, b.h, { label: b.label, r: UI.r.sm, state: b.accent ? 'accent' : 'idle', press: pr, hover: hov, size: b.label.length === 1 ? 36 : 26, weight: b.label.length === 1 ? 700 : 600 });
        break;
    }
    ctx.restore();
  }

  // Scene tile: the scene's own photo, a dark fade at the bottom, the title, and a NOW badge.
  drawTile(ctx, b, pr = -1, hov = 0) {
    const img = this.thumb(b.S), r = UI.r.md;
    const s = pressScale(pr) * (1 + hov * 0.03);
    ctx.save();
    ctx.translate(b.x + b.w / 2, b.y + b.h / 2 - hov * 4);
    ctx.scale(s, s);
    ctx.translate(-(b.x + b.w / 2), -(b.y + b.h / 2));
    if (b.on || hov > 0.01) soft(ctx, b.x, b.y, b.w, b.h, { color: GOLD, r, blur: 14, alpha: (b.on ? 0.45 : 0) + hov * 0.4 });
    ctx.save();
    rr(ctx, b.x, b.y, b.w, b.h, r);
    ctx.clip();
    if (img && img.ready) {
      const k = Math.max(b.w / img.width, b.h / img.height);
      ctx.drawImage(img, b.x + (b.w - img.width * k) / 2, b.y + (b.h - img.height * k) / 2, img.width * k, img.height * k);
    } else {
      const g = ctx.createLinearGradient(b.x, b.y, b.x + b.w, b.y + b.h);
      const hue = [...b.S.id].reduce((a, ch) => a + ch.charCodeAt(0) * 7, 0) % 360;
      g.addColorStop(0, `hsl(${hue},45%,28%)`);
      g.addColorStop(1, `hsl(${(hue + 40) % 360},50%,14%)`);
      ctx.fillStyle = g;
      ctx.fillRect(b.x, b.y, b.w, b.h);
    }
    const fade = ctx.createLinearGradient(0, b.y + b.h * 0.3, 0, b.y + b.h);
    fade.addColorStop(0, 'rgba(0,0,0,0)');
    fade.addColorStop(1, 'rgba(0,0,0,0.85)');
    ctx.fillStyle = fade;
    ctx.fillRect(b.x, b.y, b.w, b.h);
    if (pr >= 0 && pr < 0.3) { ctx.fillStyle = `rgba(${UI.goldHi},${0.3 * (1 - pr / 0.3)})`; ctx.fillRect(b.x, b.y, b.w, b.h); }
    ctx.fillStyle = UI.text;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    let fs = 24;
    ctx.font = font(fs, 750);
    while (fs > 16 && ctx.measureText(b.label).width > b.w - 26) ctx.font = font(--fs, 750);
    ctx.fillText(b.label, b.x + 14, b.y + b.h - 16);
    ctx.restore();
    rr(ctx, b.x, b.y, b.w, b.h, r);
    ctx.lineWidth = b.on ? 3.5 : 1.5;
    ctx.strokeStyle = b.on ? `rgb(${GOLD})` : `rgba(${GOLD},${0.14 + hov * 0.5})`;
    ctx.stroke();
    if (b.on) chip(ctx, b.x + b.w - 70, b.y + 10, 58, 26, { label: 'NOW', state: 'accent', size: 15, weight: 800 });
    ctx.restore();
  }

  // "Hold for menu" pills (gold fill grows while held, springs when the menu opens) and "Rules" pills.
  renderMenuButtons(ctx) {
    const hov = (x, y, w, h) => this.hoverPts.some(([px, py]) => Math.abs(px - x) < w && Math.abs(py - y) < h);
    const dt = this.app._dt || 0.016, ease = (key, on) => (this.hoverK[key] = (this.hoverK[key] || 0) + ((on ? 1 : 0) - (this.hoverK[key] || 0)) * Math.min(1, dt * 10));
    for (const b of this.rulesButtons()) {
      const h = ease('rules' + b.facing, hov(b.x, b.y, 80, 44));
      ctx.save();
      ctx.translate(b.x, b.y);
      if (b.facing === 'top') ctx.rotate(Math.PI);
      ctx.globalAlpha = 0.8 + 0.2 * h;
      chip(ctx, -66, -30, 132, 60, { solid: true, hover: h, press: this.time - this.rulesPress });
      const lift = h * 3;
      badge(ctx, -34, -lift, 14, '?');
      ctx.fillStyle = UI.text;
      ctx.font = font(21, 700);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('Rules', -12, 1 - lift);
      ctx.restore();
    }
    this.menuButtons().forEach((b, i) => {
      const k = clamp01(this.hold[i] / HOLD), h = ease('menu' + i, hov(b.x, b.y, 130, 50) || k > 0);
      const pr = this.time - this.pillPress[i];
      ctx.save();
      ctx.translate(b.x, b.y);
      if (b.facing === 'top') ctx.rotate(Math.PI);
      ctx.globalAlpha = 0.72 + 0.28 * Math.max(h, k);
      // a breathing gold halo while idle, so people notice it
      const breathe = 0.5 + 0.5 * Math.sin(this.time * 1.6 + i * 2);
      soft(ctx, -112, -30, 224, 60, { color: GOLD, r: 30, blur: 14, alpha: 0.08 + 0.1 * breathe + 0.3 * k });
      chip(ctx, -112, -30, 224, 60, { solid: true, hover: h, press: pr });
      const lift = h * 3, s = pressScale(pr);
      ctx.translate(0, -lift);
      ctx.scale(s, s);
      if (k > 0) {
        ctx.save();
        rr(ctx, -112, -30, 224, 60, 30);
        ctx.clip();
        const g = ctx.createLinearGradient(-112, 0, -112 + 224 * k, 0);
        g.addColorStop(0, `rgba(${GOLD},0.2)`);
        g.addColorStop(1, `rgba(${GOLD},0.55)`);
        ctx.fillStyle = g;
        ctx.fillRect(-112, -30, 224 * k, 60);
        ctx.restore();
      }
      ctx.fillStyle = k > 0 ? `rgb(${UI.goldHi})` : UI.text;
      for (let j = -1; j <= 1; j++) { rr(ctx, -84, j * 8 - 1.5, 22, 3, 1.5); ctx.fill(); }
      ctx.font = font(21, 700);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(k > 0 ? 'Keep holding…' : 'Hold for menu', -50, 1);
      ctx.restore();
    });
  }
}
