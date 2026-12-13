// On-table UI: everything a guest needs, drawn on the island and driven by touch (no laptop needed).
// - "Hold for menu" buttons in the middle of both long edges: hold ~0.7 s to open the menu facing you.
// - Menu: switch scenes and games, sound on/off, music on/off, reset.
// - Team search (used by Mile High Pong): a big on-table keyboard with live results.
// While a panel is open it takes all touches (scenes don't see them). Cups keep working.

import { sfx } from './sfx.js';
import { teams, popularTeams, drawLogo, brighten } from './teams.js';

const HOLD = 0.7;
const PW = 940, PH = 860; // panel size in its own (rotated) frame
const KEYS = ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'];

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
  }

  get open() { return !!this.panel; }

  // ---------------------------------------------------------------- frame & orientation
  // facing: 'bottom' | 'top' (long sides) | 'left' | 'right' (ends, for Pong players)
  frame(facing) {
    const { W, H } = this;
    if (facing === 'top') return { cx: W / 2, cy: H / 2, rot: Math.PI, s: H / (PH + 80) };
    if (facing === 'left') return { cx: W * 0.26, cy: H / 2, rot: Math.PI / 2, s: H / (PW + 40) };
    if (facing === 'right') return { cx: W * 0.74, cy: H / 2, rot: -Math.PI / 2, s: H / (PW + 40) };
    return { cx: W / 2, cy: H / 2, rot: 0, s: H / (PH + 80) };
  }

  toLocal(f, x, y) {
    const dx = x - f.cx, dy = y - f.cy, c = Math.cos(-f.rot), s = Math.sin(-f.rot);
    return [(dx * c - dy * s) / f.s, (dx * s + dy * c) / f.s];
  }

  menuButtons() {
    return [{ x: this.W / 2, y: this.H - 46, facing: 'bottom' }, { x: this.W / 2, y: 46, facing: 'top' }];
  }

  // ---------------------------------------------------------------- input
  // Returns true when the UI used this frame's touches (the app then hides them from the scene).
  update(dt, field) {
    this.time += dt;
    this.cool -= dt;
    const pts = field.touches.map((t) => [t.x * this.W, t.y * this.H]);
    const fresh = pts.filter(([x, y]) => !this.prev.some(([px, py]) => Math.hypot(px - x, py - y) < 70));
    this.prev = pts;

    if (!this.panel) {
      let holding = false;
      this.menuButtons().forEach((b, i) => {
        const on = pts.some(([x, y]) => Math.hypot(x - b.x, y - b.y) < 70);
        this.hold[i] = on ? this.hold[i] + dt : 0;
        holding ||= on;
        if (this.hold[i] >= HOLD) { this.hold[i] = 0; this.openMenu(b.facing); }
      });
      return holding;
    }

    const f = this.frame(this.panel.facing);
    if (this.cool <= 0) {
      for (const [x, y] of fresh) {
        const [lx, ly] = this.toLocal(f, x, y);
        const hit = this.buttons().find((b) => b.w > 0 && lx >= b.x && lx <= b.x + b.w && ly >= b.y && ly <= b.y + b.h);
        if (hit) {
          this.flash = { b: hit, t: 0.25 };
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
    const cur = this.app.scene.constructor;
    this.panel = { kind: 'menu', facing, tab: (cur.kind || 'ambient') === 'game' ? 'game' : 'ambient' };
    sfx.play('whoosh', { vol: 0.5 });
  }

  openTeamSearch(facing, title, onPick) {
    this.panel = { kind: 'search', facing, title, onPick, q: '' };
    sfx.play('whoosh', { vol: 0.5 });
  }

  close() {
    this.panel = null;
    this.prev = [];
  }

  // Buttons of the open panel in panel-local coordinates (origin = centre).
  buttons() {
    const p = this.panel, out = [], L = -PW / 2, T = -PH / 2;
    const btn = (x, y, w, h, label, press, o = {}) => out.push({ x, y, w, h, label, press, ...o });
    btn(PW / 2 - 110, T + 20, 90, 70, '✕', () => this.close(), { kind: 'close' });

    if (p.kind === 'menu') {
      const app = this.app, scenes = app.sceneList;
      btn(L + 30, T + 110, 300, 76, 'Scenes', () => (p.tab = 'ambient'), { on: p.tab === 'ambient' });
      btn(L + 345, T + 110, 300, 76, 'Games', () => (p.tab = 'game'), { on: p.tab === 'game' });
      const list = scenes.map((S, i) => ({ S, i })).filter(({ S }) => (S.kind || 'ambient') === p.tab);
      list.forEach(({ S, i }, k) => {
        const col = k % 3, row = Math.floor(k / 3);
        btn(L + 30 + col * 297, T + 210 + row * 88, 285, 78, S.title, () => { app.setScene(i); this.close(); }, { on: i === app.sceneIndex });
      });
      const y = PH / 2 - 110, bw = 168, g = 9;
      const names = { scene: 'Match scene', ice: 'Ice', aurora: 'Aurora', sunset: 'Sunset', party: 'Party', candle: 'Candle', white: 'White', random: 'Random' };
      btn(L + 30, y, bw, 84, app.config.sound !== false ? '🔊 Sound' : '🔇 Muted', () => app.toggleSound(), { on: app.config.sound !== false });
      btn(L + 30 + (bw + g), y, bw, 84, '♪ Music', () => app.toggleMusic(), { on: !!app.config.musicMode });
      btn(L + 30 + 2 * (bw + g), y, bw, 84, '🎨 ' + (names[app.config.musicPalette || 'scene'] || 'Colours'), () => app.cycleMusicPalette(), { small: true });
      btn(L + 30 + 3 * (bw + g), y, bw, 84, '↺ Reset', () => { app.scene.reset && app.scene.reset(); this.close(); });
      btn(L + 30 + 4 * (bw + g), y, bw, 84, 'Close', () => this.close());
      out.push({ x: L + 30, y: y - 44, w: 0, h: 0, label: '', press() {}, caption: 'Sound · music mode · beat colours (tap to change)' });
    }

    if (p.kind === 'search') {
      // results: 2 columns x 3 rows
      this.results().forEach((t, k) => {
        btn(L + 20 + (k % 2) * 455, T + 205 + Math.floor(k / 2) * 92, 445, 82, t.name, () => { p.onPick(t); this.close(); sfx.play('chime'); }, { team: t });
      });
      // keyboard
      const kw = 86, kh = 88, gap = 8;
      KEYS.forEach((row, r) => {
        const rowW = row.length * (kw + gap) - gap + (r === 2 ? 2 * (kw + gap) : 0);
        let x = -rowW / 2;
        const y = T + 495 + r * (kh + gap);
        for (const ch of row) { btn(x, y, kw, kh, ch, () => (p.q += ch), { key: true }); x += kw + gap; }
        if (r === 2) btn(x, y, kw * 2 + gap, kh, '⌫', () => (p.q = p.q.slice(0, -1)), { key: true });
      });
      const y = T + 495 + 3 * (kh + gap);
      btn(-450, y, 260, kh, 'CLEAR', () => (p.q = ''), { key: true });
      btn(-180, y, 360, kh, 'SPACE', () => (p.q += ' '), { key: true });
      btn(190, y, 260, kh, 'DONE', () => this.close(), { key: true });
    }
    return out;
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
    if (this.flash) this.flash.t -= 1 / 60;
    if (!this.panel) return this.renderMenuButtons(ctx);

    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(0, 0, W, H);
    const f = this.frame(this.panel.facing);
    ctx.translate(f.cx, f.cy);
    ctx.rotate(f.rot);
    ctx.scale(f.s, f.s);
    // glass panel
    ctx.fillStyle = 'rgba(8,14,30,0.92)';
    ctx.strokeStyle = 'rgba(150,200,255,0.35)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(-PW / 2, -PH / 2, PW, PH, 34);
    ctx.fill();
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff';
    ctx.font = '800 44px system-ui, sans-serif';
    const p = this.panel;
    ctx.fillText(p.kind === 'menu' ? 'Counter Intelligence' : p.title, -PW / 2 + 32, -PH / 2 + 56);

    if (p.kind === 'search') {
      // query box
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.strokeStyle = 'rgba(255,213,74,0.8)';
      ctx.beginPath();
      ctx.roundRect(-PW / 2 + 20, -PH / 2 + 110, PW - 40, 80, 16);
      ctx.fill();
      ctx.stroke();
      ctx.font = '700 44px system-ui, sans-serif';
      ctx.fillStyle = p.q ? '#fff' : 'rgba(255,255,255,0.4)';
      const caret = Math.floor(this.time * 2) % 2 ? '|' : '';
      ctx.fillText(p.q ? p.q + caret : 'Type a school…', -PW / 2 + 44, -PH / 2 + 151);
    }

    for (const b of this.buttons()) this.drawButton(ctx, b);
    ctx.restore();
  }

  drawButton(ctx, b) {
    if (b.caption) {
      ctx.save(); ctx.fillStyle = 'rgba(200,220,255,0.6)'; ctx.font = '600 22px system-ui, sans-serif';
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(b.caption, b.x, b.y); ctx.restore();
      return;
    }
    const pressed = this.flash && this.flash.t > 0 && this.flash.b.label === b.label && this.flash.b.x === b.x && this.flash.b.y === b.y;
    ctx.save();
    ctx.fillStyle = pressed ? 'rgba(255,213,74,0.95)' : b.on ? 'rgba(255,213,74,0.85)' : b.kind === 'close' ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.09)';
    ctx.strokeStyle = b.on ? 'rgba(255,213,74,1)' : 'rgba(150,200,255,0.25)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(b.x, b.y, b.w, b.h, 14);
    ctx.fill();
    ctx.stroke();
    const dark = pressed || b.on;
    ctx.fillStyle = dark ? '#111' : '#e8f1ff';
    ctx.textBaseline = 'middle';
    if (b.team) {
      const t = b.team;
      ctx.fillStyle = brighten(t.color, 0.35);
      ctx.fillRect(b.x, b.y + 8, 8, b.h - 16);
      drawLogo(ctx, t, b.x + 50, b.y + b.h / 2, 62);
      ctx.fillStyle = '#e8f1ff';
      ctx.textAlign = 'left';
      ctx.font = `700 ${t.name.length > 24 ? 24 : 28}px system-ui, sans-serif`;
      ctx.fillText(t.name.length > 32 ? t.name.slice(0, 31) + '…' : t.name, b.x + 92, b.y + b.h / 2);
    } else {
      ctx.textAlign = 'center';
      ctx.font = `${b.key ? 800 : 700} ${b.key && b.label.length === 1 ? 40 : b.small || b.label.length > 11 ? 22 : 30}px system-ui, sans-serif`;
      ctx.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2);
    }
    ctx.restore();
  }

  renderMenuButtons(ctx) {
    this.menuButtons().forEach((b, i) => {
      const k = this.hold[i] / HOLD;
      ctx.save();
      ctx.translate(b.x, b.y);
      if (b.facing === 'top') ctx.rotate(Math.PI);
      ctx.globalAlpha = 0.55 + k * 0.45;
      ctx.fillStyle = 'rgba(6,12,26,0.75)';
      ctx.strokeStyle = 'rgba(200,225,255,0.5)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(-110, -32, 220, 64, 32);
      ctx.fill();
      ctx.stroke();
      if (k > 0) {
        ctx.strokeStyle = '#ffd54a';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.roundRect(-110, -32, 220 * k, 64, 32);
        ctx.stroke();
      }
      ctx.fillStyle = '#fff';
      ctx.font = '700 22px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(k > 0 ? 'KEEP HOLDING…' : '☰  HOLD FOR MENU', 0, 1);
      ctx.restore();
    });
  }
}
