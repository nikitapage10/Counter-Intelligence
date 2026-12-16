// On-table UI: everything a guest needs, drawn on the island and driven by touch (no laptop needed).
// - "Hold for menu" buttons in the middle of both long edges: hold ~0.7 s to open the menu facing you.
// - Menu: Scenes / Games (photo tiles, paged) and Music (style layers, random, intensity, colours), plus
//   sound, music and reset in the footer.
// - Team search (used by Mile High Pong): a big on-table keyboard with live results.
// While a panel is open it takes all touches (scenes don't see them). Cups keep working.

import { sfx } from './sfx.js';
import { loadImage } from './fx.js';
import { teams, popularTeams, drawLogo, brighten } from './teams.js';
import { BORDERS, TRANSITIONS, isNye, welcomeText } from './party.js';
import { PREVIEW } from './net.js';
import { rulesFor } from './rules.js';
import { STYLES } from './musicviz.js';

const HOLD = 0.7;
const PW = 1000, PH = 880; // panel size in its own (rotated) frame
const KEYS = ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'];
const GOLD = '255,206,84';
const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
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
    this.openT = 0;
    this.cool = 0.4;
    sfx.play('whoosh', { vol: 0.4 });
  }

  // ---------------------------------------------------------------- input
  // Returns true when the UI used this frame's touches (the app then hides them from the scene).
  update(dt, field) {
    this.time += dt;
    this.openT += dt;
    this.cool -= dt;
    if (this.flash) this.flash.t -= dt;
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
          this.flash = { id: hit.id || hit.label, t: 0.22 };
          this.cool = 0.12;
          sfx.play('click', { x: x / this.W });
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
    this.openT = 0;
    sfx.play('whoosh', { vol: 0.5 });
  }

  openTeamSearch(facing, title, onPick) {
    this.panel = { kind: 'search', facing, title, onPick, q: '' };
    this.openT = 0;
    sfx.play('whoosh', { vol: 0.5 });
  }

  // Free text (e.g. a player's name) with the same on-table keyboard.
  openTextInput(facing, title, initial, onDone) {
    this.panel = { kind: 'text', facing, title, onDone, q: (initial || '').toUpperCase() };
    this.openT = 0;
    sfx.play('whoosh', { vol: 0.5 });
  }

  // The host's phone remote: a big QR code (it controls the table, so it lives in the menu, not on the wall).
  openQr(facing) {
    this.panel = { kind: 'qr', facing, title: 'Your phone remote' };
  }

  close() {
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
      tabs.forEach(([k, label], i) => add({ type: 'tab', id: 'tab' + k, label, x: L + 6 + i * tw, y: T + 130, w: tw, h: 60, on: p.tab === k, press: () => { p.tab = k; p.page = 0; } }));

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
          add({ type: 'page', id: 'pgprev', label: '‹', x: L, y, w: 70, h: 52, dim: p.page === 0, press: () => (p.page = Math.max(0, p.page - 1)) });
          add({ type: 'page', id: 'pgnext', label: '›', x: R - 70, y, w: 70, h: 52, dim: p.page >= pages - 1, press: () => (p.page = Math.min(pages - 1, p.page + 1)) });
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
    row('AUTOPILOT · rotates scenes when nobody is touching · PHONE REMOTE', T + 222, [
      { id: 'ap', label: c.autopilot ? 'Autopilot on' : 'Autopilot off', on: !!c.autopilot, accent: !c.autopilot, press: () => app.toggleAutopilot() },
      ...[2, 4, 8].map((m) => ({ id: 'apm' + m, label: `Every ${m} min`, on: mins === m, press: () => { c.autopilotMin = m; app.saveConfig(); } })),
      { id: 'phone', label: 'Phone remote', accent: true, press: () => this.openQr(facing) },
    ]);
    row('BORDER', T + 330, Object.entries(BORDERS).map(([k, v]) => ({ id: 'bd' + k, label: v, on: (c.border || 'off') === k, press: () => app.cycleOption('border', BORDERS, k) })));
    row('SCENE TRANSITIONS', T + 438, Object.entries(TRANSITIONS).map(([k, v]) => ({ id: 'tr' + k, label: v, on: (c.transition || 'random') === k, press: () => app.cycleOption('transition', TRANSITIONS, k) })));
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
    if (!q) return popularTeams().filter((t) => /Colorado|Denver|Air Force|Fort Lewis|Mines|Mesa|Western Colorado|Adams/.test(t.name)).slice(0, 6);
    const all = teams();
    const starts = all.filter((t) => t.name.toLowerCase().startsWith(q) || (t.abbr || '').toLowerCase() === q);
    const words = all.filter((t) => !starts.includes(t) && t.name.toLowerCase().split(/[\s-]+/).some((w) => w.startsWith(q)));
    const any = all.filter((t) => !starts.includes(t) && !words.includes(t) && t.name.toLowerCase().includes(q));
    return [...starts, ...words, ...any].slice(0, 6);
  }

  // ---------------------------------------------------------------- drawing
  render(ctx) {
    const { W, H } = this;
    if (!this.panel) return this.renderMenuButtons(ctx);
    const p = this.panel, k = Math.min(1, this.openT / 0.18), ease = 1 - (1 - k) ** 3;

    ctx.save();
    ctx.fillStyle = `rgba(2,4,10,${0.6 * ease})`;
    ctx.fillRect(0, 0, W, H);
    const f = this.frame(p.facing);
    ctx.translate(f.cx, f.cy);
    ctx.rotate(f.rot);
    ctx.scale(f.s * (0.96 + 0.04 * ease), f.s * (0.96 + 0.04 * ease));
    ctx.globalAlpha = ease;

    // glass panel with a soft top highlight
    ctx.fillStyle = 'rgba(12,16,28,0.96)';
    rr(ctx, -PW / 2, -PH / 2, PW, PH, 40);
    ctx.fill();
    const hl = ctx.createLinearGradient(0, -PH / 2, 0, -PH / 2 + 200);
    hl.addColorStop(0, 'rgba(255,255,255,0.06)');
    hl.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = hl;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.10)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // header
    const L = -PW / 2 + 40, T = -PH / 2;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#fff';
    ctx.font = `800 40px ${FONT}`;
    ctx.fillText(p.kind === 'menu' ? 'Counter Intelligence' : p.title, L, T + 74);
    ctx.fillStyle = 'rgba(200,214,240,0.55)';
    ctx.font = `500 21px ${FONT}`;
    const sub = p.kind === 'qr' ? 'Scan with your phone camera. Keep it to yourself: it controls the table.' : p.kind === 'rules' ? p.rules.goal : p.kind === 'text' ? 'Type, then tap Done' : p.kind === 'search' ? 'Type a school · 1,200 NCAA teams'
      : p.tab === 'music' ? 'Make every scene react to the music'
        : p.tab === 'party' ? 'Keep the night running by itself'
        : `Now playing: ${this.app.scene.constructor.title}`;
    ctx.fillText(sub, L, T + 106);
    if (p.kind === 'menu') {
      // tab track
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      rr(ctx, L, T + 124, 812, 72, 36);
      ctx.fill();
    }

    if (p.kind === 'qr') this.drawQr(ctx, T);
    if (p.kind === 'rules') this.drawRules(ctx, p.rules.lines, L, T + 160, PW - 80);
    for (const b of this.buttons()) this.drawButton(ctx, b);
    ctx.restore();
  }

  drawQr(ctx, T) {
    const net = this.app.net, url = net && net.remoteUrl;
    ctx.textAlign = 'center';
    if (!url) {
      ctx.fillStyle = '#fff'; ctx.font = `600 30px ${FONT}`;
      ctx.fillText('Phone remote is not available', 0, 0);
      return;
    }
    if (!this._qr || this._qrUrl !== url) { this._qr = net.qr(url); this._qrUrl = url; }
    const S = 440, y = T + 150;
    ctx.fillStyle = '#fff';
    rr(ctx, -S / 2 - 24, y - 24, S + 48, S + 48, 28);
    ctx.fill();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this._qr, -S / 2, y, S, S);
    ctx.imageSmoothingEnabled = true;
    ctx.fillStyle = net.available ? 'rgba(140,240,170,0.9)' : 'rgba(255,190,120,0.9)';
    ctx.font = `600 22px ${FONT}`;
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
      ctx.font = `500 ${fs}px ${FONT}`;
      rows = lines.map(wrap);
      const h = rows.reduce((a, r) => a + r.length * fs * 1.3 + fs * 0.6, 0);
      if (h < PH / 2 - 130 - top) break;
    }
    let y = top + fs;
    ctx.textBaseline = 'alphabetic';
    rows.forEach((r, i) => {
      ctx.fillStyle = `rgba(${GOLD},1)`;
      ctx.beginPath(); ctx.arc(L + 18, y - fs * 0.35, fs * 0.62, 0, 6.283); ctx.fill();
      ctx.fillStyle = '#1a1406';
      ctx.font = `800 ${Math.round(fs * 0.7)}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText(String(i + 1), L + 18, y - fs * 0.1);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#eef2fb';
      ctx.font = `500 ${fs}px ${FONT}`;
      r.forEach((line) => { ctx.fillText(line, L + 60, y); y += fs * 1.3; });
      y += fs * 0.6;
    });
  }

  drawButton(ctx, b) {
    const pressed = this.flash && this.flash.t > 0 && this.flash.id === (b.id || b.label);
    const P = this.panel;
    ctx.save();
    ctx.textBaseline = 'middle';
    if (pressed) { ctx.translate(b.x + b.w / 2, b.y + b.h / 2); ctx.scale(0.96, 0.96); ctx.translate(-(b.x + b.w / 2), -(b.y + b.h / 2)); }
    switch (b.type) {
      case 'label':
        ctx.fillStyle = 'rgba(200,214,240,0.5)';
        ctx.font = `700 17px ${FONT}`;
        ctx.textAlign = 'left';
        ctx.fillText(b.label, b.x, b.y);
        break;
      case 'close': {
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        ctx.beginPath(); ctx.arc(b.x + b.w / 2, b.y + b.h / 2, b.w / 2, 0, 6.283); ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.8)';
        ctx.lineWidth = 4;
        ctx.lineCap = 'round';
        const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
        ctx.beginPath(); ctx.moveTo(cx - 11, cy - 11); ctx.lineTo(cx + 11, cy + 11); ctx.moveTo(cx + 11, cy - 11); ctx.lineTo(cx - 11, cy + 11); ctx.stroke();
        break;
      }
      case 'tab':
        if (b.on) { ctx.fillStyle = `rgb(${GOLD})`; rr(ctx, b.x, b.y, b.w, b.h, 30); ctx.fill(); }
        ctx.fillStyle = b.on ? '#14110a' : 'rgba(235,240,255,0.75)';
        ctx.font = `700 26px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2 + 1);
        break;
      case 'tile': this.drawTile(ctx, b); break;
      case 'page':
        ctx.globalAlpha *= b.dim ? 0.3 : 1;
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        rr(ctx, b.x, b.y, b.w, b.h, 26); ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.font = `700 40px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2 - 2);
        break;
      case 'dots':
        for (let i = 0; i < b.n; i++) {
          ctx.fillStyle = i === b.cur ? `rgb(${GOLD})` : 'rgba(255,255,255,0.25)';
          ctx.beginPath(); ctx.arc(b.x + (i - (b.n - 1) / 2) * 26, b.y, i === b.cur ? 7 : 5, 0, 6.283); ctx.fill();
        }
        break;
      case 'chip': {
        const on = b.on || pressed;
        ctx.fillStyle = b.accent ? `rgba(${GOLD},0.95)` : on ? `rgba(${GOLD},0.16)` : 'rgba(255,255,255,0.06)';
        rr(ctx, b.x, b.y, b.w, b.h, b.h / 2); ctx.fill();
        if (!b.accent) {
          ctx.strokeStyle = on ? `rgba(${GOLD},0.9)` : 'rgba(255,255,255,0.08)';
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        ctx.fillStyle = b.accent ? '#14110a' : on ? `rgb(${GOLD})` : 'rgba(235,240,255,0.88)';
        const txt = (b.icon ? b.icon + '  ' : '') + b.label;
        let fs = b.small || b.label.length > 13 ? 22 : 24;
        ctx.font = `700 ${fs}px ${FONT}`;
        while (fs > 15 && ctx.measureText(txt).width > b.w - 28) ctx.font = `700 ${--fs}px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.fillText(txt, b.x + b.w / 2, b.y + b.h / 2 + 1);
        break;
      }
      case 'field': {
        ctx.fillStyle = 'rgba(255,255,255,0.06)';
        rr(ctx, b.x, b.y, b.w, b.h, b.h / 2); ctx.fill();
        ctx.strokeStyle = `rgba(${GOLD},0.75)`;
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.strokeStyle = 'rgba(235,240,255,0.6)';
        ctx.lineWidth = 4;
        ctx.beginPath(); ctx.arc(b.x + 44, b.y + b.h / 2 - 3, 13, 0, 6.283); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(b.x + 53, b.y + b.h / 2 + 7); ctx.lineTo(b.x + 63, b.y + b.h / 2 + 17); ctx.stroke();
        const q = P.q, caret = Math.floor(this.time * 2) % 2 ? '|' : '';
        ctx.fillStyle = q ? '#fff' : 'rgba(235,240,255,0.35)';
        ctx.font = `700 36px ${FONT}`;
        ctx.textAlign = 'left';
        ctx.fillText(q ? q + caret : P.kind === 'text' ? 'Type a name…' : 'Search schools…', b.x + 84, b.y + b.h / 2 + 1);
        break;
      }
      case 'result': {
        const t = b.team;
        ctx.fillStyle = pressed ? `rgba(${GOLD},0.2)` : 'rgba(255,255,255,0.05)';
        rr(ctx, b.x, b.y, b.w, b.h, 20); ctx.fill();
        ctx.fillStyle = brighten(t.color, 0.35);
        rr(ctx, b.x + 10, b.y + 14, 6, b.h - 28, 3); ctx.fill();
        drawLogo(ctx, t, b.x + 58, b.y + b.h / 2, 56);
        ctx.fillStyle = '#eef3ff';
        ctx.textAlign = 'left';
        ctx.font = `700 ${t.name.length > 22 ? 22 : 26}px ${FONT}`;
        ctx.fillText(t.name.length > 30 ? t.name.slice(0, 29) + '…' : t.name, b.x + 98, b.y + b.h / 2 + 1);
        break;
      }
      case 'key': {
        ctx.fillStyle = b.accent ? `rgba(${GOLD},0.95)` : pressed ? `rgba(${GOLD},0.35)` : b.special ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.07)';
        rr(ctx, b.x, b.y, b.w, b.h, 16); ctx.fill();
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        rr(ctx, b.x, b.y + b.h - 4, b.w, 4, 2); ctx.fill();
        ctx.fillStyle = b.accent ? '#14110a' : '#f2f5ff';
        ctx.font = `${b.label.length === 1 ? 700 : 600} ${b.label.length === 1 ? 36 : 26}px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2 + 1);
        break;
      }
    }
    ctx.restore();
  }

  // Scene tile: the scene's own photo, a dark fade at the bottom, the title, and a NOW badge.
  drawTile(ctx, b) {
    const img = this.thumb(b.S), r = 18;
    ctx.save();
    rr(ctx, b.x, b.y, b.w, b.h, r);
    ctx.clip();
    if (img && img.ready) {
      const s = Math.max(b.w / img.width, b.h / img.height);
      ctx.drawImage(img, b.x + (b.w - img.width * s) / 2, b.y + (b.h - img.height * s) / 2, img.width * s, img.height * s);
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
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    let fs = 24;
    ctx.font = `750 ${fs}px ${FONT}`;
    while (fs > 16 && ctx.measureText(b.label).width > b.w - 26) ctx.font = `750 ${--fs}px ${FONT}`;
    ctx.fillText(b.label, b.x + 14, b.y + b.h - 16);
    ctx.restore();
    if (b.on) {
      ctx.strokeStyle = `rgb(${GOLD})`;
      ctx.lineWidth = 4;
      rr(ctx, b.x - 2, b.y - 2, b.w + 4, b.h + 4, r + 2);
      ctx.stroke();
      ctx.fillStyle = `rgb(${GOLD})`;
      rr(ctx, b.x + b.w - 70, b.y + 10, 58, 26, 13);
      ctx.fill();
      ctx.fillStyle = '#14110a';
      ctx.font = `800 15px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('NOW', b.x + b.w - 41, b.y + 24);
    }
  }

  renderMenuButtons(ctx) {
    for (const b of this.rulesButtons()) {
      ctx.save();
      ctx.translate(b.x, b.y);
      if (b.facing === 'top') ctx.rotate(Math.PI);
      ctx.globalAlpha = 0.75;
      ctx.fillStyle = 'rgba(10,14,24,0.78)';
      rr(ctx, -66, -30, 132, 60, 30);
      ctx.fill();
      ctx.strokeStyle = `rgba(${GOLD},0.55)`;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = `rgba(${GOLD},1)`;
      ctx.beginPath(); ctx.arc(-34, 0, 14, 0, 6.283); ctx.fill();
      ctx.fillStyle = '#1a1406';
      ctx.font = `800 19px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('?', -34, 1);
      ctx.fillStyle = '#fff';
      ctx.font = `700 21px ${FONT}`;
      ctx.textAlign = 'left';
      ctx.fillText('Rules', -12, 1);
      ctx.restore();
    }
    this.menuButtons().forEach((b, i) => {
      const k = this.hold[i] / HOLD;
      ctx.save();
      ctx.translate(b.x, b.y);
      if (b.facing === 'top') ctx.rotate(Math.PI);
      ctx.globalAlpha = 0.6 + k * 0.4;
      ctx.fillStyle = 'rgba(10,14,24,0.78)';
      rr(ctx, -112, -30, 224, 60, 30);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 2;
      ctx.stroke();
      if (k > 0) {
        ctx.save();
        rr(ctx, -112, -30, 224, 60, 30);
        ctx.clip();
        ctx.fillStyle = `rgba(${GOLD},0.35)`;
        ctx.fillRect(-112, -30, 224 * k, 60);
        ctx.restore();
      }
      ctx.fillStyle = '#fff';
      for (let j = -1; j <= 1; j++) ctx.fillRect(-84, j * 8 - 1.5, 22, 3);
      ctx.font = `700 21px ${FONT}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(k > 0 ? 'Keep holding…' : 'Hold for menu', -50, 1);
      ctx.restore();
    });
  }
}

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}
