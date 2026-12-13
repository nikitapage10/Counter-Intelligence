// Counter Intelligence - app shell.
// Owns the table canvas, the input field, the scenes, and the keyboard controls.
// Scenes live in ./scenes/ and are registered in SCENES below - see README "Adding a scene".

import { loadConfig, saveConfig, TUNABLES } from './config.js';
import { InteractionField } from './input/field.js';
import { MouseSource } from './input/mouse.js';
import { KinectSource } from './input/kinect.js';
import { CupTracker } from './input/cups.js';
import { Warp } from './warp.js';
import { Backdrop } from './backdrop.js';
import { loadImage, rand } from './fx.js';
import { beat } from './scenes/audio-common.js';
import { sfx } from './sfx.js';
import SnowScene from './scenes/snow.js';
import PondScene from './scenes/pond.js';
import VillageScene from './scenes/village.js';
import MountainScene from './scenes/mountain.js';
import AuroraScene from './scenes/aurora.js';
import PresentsScene from './scenes/presents.js';
import KingsScene from './scenes/kings.js';
import HigherLowerScene from './scenes/higherlower.js';
import PartyCardsScene from './scenes/partycards.js';
import SpinnerScene from './scenes/spinner.js';
import DiceScene from './scenes/dice.js';
import HockeyScene from './scenes/hockey.js';
import FlakesScene from './scenes/flakes.js';
import FlipCupScene from './scenes/flipcup.js';
import RaveScene from './scenes/rave.js';
import RedRocksScene from './scenes/redrocks.js';
import LaunchpadScene from './scenes/launchpad.js';
import PongScene from './scenes/pong.js';
import UnionStationScene from './scenes/unionstation.js';
import TriviaScene from './scenes/trivia.js';

// ---- Scene registry: add new scenes here (number keys 1-9 pick the first nine).
const SCENES = [
  SnowScene, PondScene, VillageScene, MountainScene, AuroraScene,
  PresentsScene, KingsScene, HigherLowerScene, PartyCardsScene, SpinnerScene, DiceScene,
  PongScene, HockeyScene, FlakesScene, FlipCupScene, TriviaScene, UnionStationScene, RaveScene, RedRocksScene, LaunchpadScene,
];

class Events {
  constructor() { this.handlers = {}; }
  on(name, fn) { (this.handlers[name] ||= []).push(fn); }
  emit(name, data) { (this.handlers[name] || []).forEach((fn) => fn(data)); }
}

class App {
  async start() {
    this.config = await loadConfig();
    this.events = new Events();
    this.mode = 'run'; // 'run' | 'fit'
    this.debug = false;

    // Table canvas: drawn as if seen from straight above, sized to the island's proportions.
    this.W = 1920;
    this.H = Math.round(this.W * (this.config.tableWidthMm / this.config.tableLengthMm));
    this.canvas = document.getElementById('table');
    this.canvas.width = this.W;
    this.canvas.height = this.H;
    this.ctx = this.canvas.getContext('2d');
    // Hybrid backdrop (photo + GPU effects) on its own canvas underneath; scenes opt in.
    this.backdrop = new Backdrop(document.getElementById('bg'), this.W, this.H);

    const cols = 192;
    this.field = new InteractionField(cols, Math.round(cols * (this.H / this.W)));
    this.warp = new Warp(this, this.canvas, [this.backdrop.canvas]);
    this.warp.apply();

    this.mouse = new MouseSource(this);
    this.kinect = new KinectSource(this);
    this.cups = new CupTracker(this.events);

    // Developer testing: ?test=scenes/myscene.js loads that module as the only scene.
    const test = new URLSearchParams(location.search).get('test');
    if (test) {
      const mod = await import(`./${test}`);
      SCENES.length = 0;
      SCENES.push(mod.default);
    }
    this.sceneIndex = Math.max(0, SCENES.findIndex((S) => S.id === this.config.scene));
    this.startScene(SCENES[this.sceneIndex]);
    ['cupAdded', 'cupRemoved', 'bounce'].forEach((name) =>
      this.events.on(name, (e) => this.scene.onEvent && this.scene.onEvent(name, e)));
    // Default backdrop reactions; scenes can add their own with app.backdrop.splash().
    this.events.on('bounce', (e) => { this.backdrop.splash(e.x ?? 0.5, e.y ?? 0.5, 1.6, 2); sfx.play('plunk', { x: e.x ?? 0.5 }); });
    this.events.on('cupAdded', (e) => { this.backdrop.splash(e.x, e.y, 0.8, 1.4); if (!this.scene.ownSounds) sfx.play('clink', { x: e.x, vol: 0.5 }); });
    sfx.enabled = this.config.sound !== false;

    this.ui = new UI(this);
    window.addEventListener('keydown', (e) => this.onKey(e));
    this.last = performance.now();
    this.fps = 60;
    requestAnimationFrame((t) => this.frame(t));
    this.ui.toast(`${SCENES[this.sceneIndex].title} · press H for help`);
  }

  saveConfig(immediate) { saveConfig(this.config, immediate); }

  screenToTable(cx, cy) { return this.warp.screenToTable(cx, cy); }

  setScene(i) {
    this.sceneIndex = (i + SCENES.length) % SCENES.length;
    const S = SCENES[this.sceneIndex];
    this.startScene(S);
    this.config.scene = S.id;
    this.saveConfig();
    sfx.play('whoosh', { vol: 0.5 });
    this.ui.toast(S.title);
  }

  startScene(S) {
    if (this.scene && this.scene.destroy) this.scene.destroy();
    this.backdrop.set(S.backdrop || null);
    this.scene = new S(this);
  }

  frame(t) {
    const dt = Math.max(0, Math.min(0.05, (t - this.last) / 1000));
    this.last = t;
    this.fps += (1 / Math.max(dt, 0.001) - this.fps) * 0.05;

    const f = this.field;
    f.begin();
    this.kinect.update(dt, f);
    this.mouse.update(dt, f);
    f.finish();
    this.cups.update(dt, f, this.config);

    const ctx = this.ctx;
    if (this.mode === 'fit') {
      this.warp.drawGrid(ctx, this.W, this.H);
    } else {
      this.updateMusic(dt);
      this.scene.update(dt, f);
      this.backdrop.update(dt, f);
      this.backdrop.render();
      if (this.backdrop.active) ctx.clearRect(0, 0, this.W, this.H);
      this.scene.render(ctx);
      this.drawSimCups(ctx);
      if (this.music) this.drawMusic(ctx);
      if (this.debug) this.drawDebug(ctx);
    }
    this.ui.update();
    requestAnimationFrame((tt) => this.frame(tt));
  }

  // Music mode (L key / Music button): listens through the mic and makes every scene react.
  // Scenes can read app.music (the beat analyser: bass, level, onBeat, drop, phase) when it's on.
  // Demo only: draw the simulated cups as red cups, or hide them to see the projection alone.
  toggleCupOverlay() {
    this.config.showSimCups = this.config.showSimCups === false;
    this.saveConfig();
    this.ui.toast(this.config.showSimCups ? 'Cup overlay on' : 'Cup overlay off: projection only');
  }

  toggleSound() {
    this.config.sound = !(this.config.sound !== false);
    sfx.enabled = this.config.sound;
    this.saveConfig();
    this.ui.toast(sfx.enabled ? 'Sound effects on' : 'Sound effects off');
    if (sfx.enabled) sfx.play('chime');
  }

  setMusicSource(kind, file) {
    this.config.musicMode = kind !== 'off';
    if (kind !== 'off' && kind !== 'file') this.config.musicSource = kind;
    this.saveConfig();
    if (kind === 'off') { this.ui.toast('Music mode off'); return; }
    const names = { computer: 'computer audio', mic: 'the microphone', file: file && file.name, demo: 'the demo beat' };
    beat.listen(kind, file).then(
      () => this.ui.toast(`Music mode: reacting to ${names[kind]}`),
      (err) => { this.ui.toast(`Couldn't listen: ${err.message || err}. Using the demo beat.`); beat.listen('demo'); });
  }

  toggleMusic() {
    this.setMusicSource(this.config.musicMode ? 'off' : this.config.musicSource || 'mic');
  }

  updateMusic(dt) {
    this.music = this.config.musicMode ? beat : null;
    if (!this.music) { this.backdrop.pulse = 0; return; }
    beat.update();
    this._pulse = Math.max((this._pulse || 0) * Math.pow(0.02, dt), beat.onBeat ? 0.5 + beat.bass * 0.5 : 0);
    this.backdrop.pulse = this._pulse * 0.8;
    this._hue = ((this._hue || 200) + dt * 12 + (beat.drop ? 120 : 0)) % 360;
    if (beat.onBeat) {
      this.backdrop.splash(rand(0.15, 0.85), rand(0.2, 0.8), 0.4 + beat.bass * 0.8, 1.6);
      for (const c of this.cups.cups) this.backdrop.splash(c.x, c.y, 0.5, 0.9);
    }
    if (beat.drop) for (let k = 0; k < 5; k++) this.backdrop.splash(rand(0.1, 0.9), rand(0.15, 0.85), 2, 3);
  }

  // Light pulsing in from the rim on every beat.
  drawMusic(ctx) {
    const p = this._pulse || 0;
    if (p < 0.02) return;
    const { W, H } = this, d = 160 + p * 120, col = `hsla(${this._hue | 0},90%,60%,`;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const [x0, y0, x1, y1, rx, ry, rw, rh] of [[0, 0, 0, d, 0, 0, W, d], [0, H, 0, H - d, 0, H - d, W, d], [0, 0, d, 0, 0, 0, d, H], [W, 0, W - d, 0, W - d, 0, d, H]]) {
      const g = ctx.createLinearGradient(x0, y0, x1, y1);
      g.addColorStop(0, col + (0.5 * p) + ')');
      g.addColorStop(1, col + '0)');
      ctx.fillStyle = g;
      ctx.fillRect(rx, ry, rw, rh);
    }
    ctx.restore();
  }

  // In the mouse simulator, show the pretend cups as real red cups (on the table they're real).
  drawSimCups(ctx) {
    const cups = this.mouse.enabled && this.config.showSimCups !== false ? this.mouse.cups : [];
    if (!cups.length) return;
    if (!this._cupImg) this._cupImg = loadImage('cup-red.png');
    const r = (47 / this.config.tableLengthMm) * this.W;
    for (const c of cups) {
      const x = c.x * this.W, y = c.y * this.H;
      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.beginPath();
      ctx.ellipse(x + r * 0.18, y + r * 0.22, r * 1.05, r * 1.05, 0, 0, 6.283);
      ctx.fill();
      if (this._cupImg.ready) ctx.drawImage(this._cupImg, x - r * 1.08, y - r * 1.08, r * 2.16, r * 2.16);
      else {
        ctx.fillStyle = '#c8202a'; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fill();
        ctx.fillStyle = '#f2f2f2'; ctx.beginPath(); ctx.arc(x, y, r * 0.8, 0, 6.283); ctx.fill();
      }
      ctx.restore();
    }
  }

  drawDebug(ctx) {
    const f = this.field;
    if (!this._dbg) {
      this._dbg = document.createElement('canvas');
      this._dbg.width = f.cols;
      this._dbg.height = f.rows;
    }
    const g = this._dbg.getContext('2d');
    const img = g.createImageData(f.cols, f.rows);
    for (let i = 0; i < f.cols * f.rows; i++) {
      const o = i * 4;
      if (f.touch[i] > 0.5) { img.data[o] = 255; img.data[o + 1] = 40; img.data[o + 2] = 40; img.data[o + 3] = 200; }
      else if (f.object[i] > 0.5) { img.data[o] = 40; img.data[o + 1] = 120; img.data[o + 2] = 255; img.data[o + 3] = 180; }
      else if (f.hover[i] > 0.5) { img.data[o] = 255; img.data[o + 1] = 210; img.data[o + 2] = 0; img.data[o + 3] = 120; }
      else if (f.occluded[i]) { img.data[o] = 120; img.data[o + 1] = 120; img.data[o + 2] = 120; img.data[o + 3] = 120; }
    }
    g.putImageData(img, 0, 0);
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this._dbg, 0, 0, this.W, this.H);
    ctx.font = '22px monospace';
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#ff0';
    ctx.lineWidth = 3;
    for (const c of this.cups.cups) {
      ctx.beginPath();
      ctx.arc(c.x * this.W, c.y * this.H, 50, 0, 6.28);
      ctx.stroke();
      ctx.fillText(`cup ${c.id}`, c.x * this.W + 55, c.y * this.H);
    }
    ctx.restore();
  }

  onKey(e) {
    if (this.ui.tuning && this.ui.onTuneKey(e)) return;
    const k = e.key;
    if (this.mode === 'fit') {
      const step = e.shiftKey ? 10 : 1;
      if (k === 'Tab') { e.preventDefault(); this.warp.selected = (this.warp.selected + 1) % 4; this.warp.refreshHandles(); }
      else if (k === 'ArrowLeft') this.warp.nudge(-step, 0);
      else if (k === 'ArrowRight') this.warp.nudge(step, 0);
      else if (k === 'ArrowUp') this.warp.nudge(0, -step);
      else if (k === 'ArrowDown') this.warp.nudge(0, step);
      else if (k === '0') this.warp.reset();
      else if (k === 'k' || k === 'K' || k === 'Escape') this.setMode('run');
      return;
    }
    if (k >= '1' && k <= '9') { const i = +k - 1; if (i < SCENES.length) this.setScene(i); return; }
    switch (k.toLowerCase()) {
      case 'n': case 'arrowright': this.setScene(this.sceneIndex + 1); break;
      case 'arrowleft': this.setScene(this.sceneIndex - 1); break;
      case 'r': this.scene.reset && this.scene.reset(); this.ui.toast('Reset'); break;
      case 'f': this.toggleFullscreen(); break;
      case 'k': this.setMode('fit'); break;
      case 'd': this.debug = !this.debug; this.ui.toast(`Debug view ${this.debug ? 'on' : 'off'}`); break;
      case 'm': this.mouse.enabled = !this.mouse.enabled; this.ui.toast(`Mouse simulator ${this.mouse.enabled ? 'on' : 'off'}`); break;
      case 'c': this.mouse.cups.length = 0; this.ui.toast('Cleared simulated cups'); break;
      case 'b': this.events.emit('bounce', { x: Math.random() * 0.6 + 0.2, y: Math.random() * 0.6 + 0.2 }); break;
      case 't': this.ui.toggleTuning(); break;
      case 'h': case '?': this.ui.toggleHelp(); break;
      case 'l': this.toggleMusic(); break;
      case 's': this.toggleSound(); break;
      case 'o': this.toggleCupOverlay(); break;
    }
  }

  setMode(mode) {
    this.mode = mode;
    this.warp.setVisible(mode === 'fit');
    if (mode === 'run') this.saveConfig();
    this.ui.toast(mode === 'fit' ? 'Fit mode: drag the corners onto the island' : 'Fit saved');
  }

  toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen().catch(() => {});
  }
}

// ------------------------------------------------------------------------------------- UI

class UI {
  constructor(app) {
    this.app = app;
    this.toastEl = document.getElementById('toast');
    this.helpEl = document.getElementById('help');
    this.tuneEl = document.getElementById('tune');
    this.statusEl = document.getElementById('status');
    this.tuning = false;
    this.buildBar();
    this.tuneIndex = 0;
    this._statusTime = 0;
  }

  // On-screen buttons (for touchscreens / no keyboard). Fades out when idle.
  buildBar() {
    const a = this.app;
    this.bar = document.getElementById('bar');
    // Scenes live in a grouped pop-up menu so the bar stays one tidy row.
    const groups = { ambient: 'Scenes', game: 'Games' };
    const menu = Object.entries(groups).map(([kind, label]) => `<div class="grp"><h4>${label}</h4>` +
      SCENES.map((S, i) => ((S.kind || 'ambient') === kind ? `<button data-scene="${i}">${S.title}</button>` : '')).join('') + '</div>').join('');
    this.menu = document.createElement('div');
    this.menu.id = 'scenemenu';
    this.menu.className = 'panel ui hidden';
    this.menu.innerHTML = menu;
    document.body.appendChild(this.menu);
    // Music source picker
    this.musicMenu = document.createElement('div');
    this.musicMenu.id = 'musicmenu';
    this.musicMenu.className = 'panel ui hidden';
    this.musicMenu.innerHTML = '<h4>Music mode: react to…</h4>' +
      '<button data-src="computer">🖥 Computer audio</button>' +
      '<button data-src="mic">🎤 Microphone</button>' +
      '<button data-src="file">🎵 Music file…</button>' +
      '<button data-src="demo">✨ Demo beat</button>' +
      '<button data-src="off">Off</button>' +
      '<p>Computer audio: choose <b>Entire screen</b> and tick <b>Share system audio</b>.</p>' +
      '<input type="file" accept="audio/*" hidden>';
    document.body.appendChild(this.musicMenu);
    const fileIn = this.musicMenu.querySelector('input');
    fileIn.addEventListener('change', () => fileIn.files[0] && a.setMusicSource('file', fileIn.files[0]));
    this.musicMenu.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.src === 'file') fileIn.click();
      else a.setMusicSource(b.dataset.src);
      this.musicMenu.classList.add('hidden');
    });
    // tapping anywhere else closes the pop-up menus
    window.addEventListener('pointerdown', (e) => {
      for (const m of [this.menu, this.musicMenu]) if (!m.contains(e.target) && !this.bar.contains(e.target)) m.classList.add('hidden');
    }, true);
    this.menu.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (b) { a.setScene(+b.dataset.scene); this.menu.classList.add('hidden'); }
    });
    const scenes = '<button data-act="prev" aria-label="Previous scene">◀</button><button data-act="menu" class="cur"></button><button data-act="next" aria-label="Next scene">▶</button>';
    this.bar.innerHTML = scenes + '<span class="sep"></span>' +
      '<button data-act="cup" title="Tap the table to place or remove cups">Cup</button>' +
      '<button data-act="bounce">Bounce</button>' +
      '<button data-act="cups" title="Show / hide the pretend cups (O)">Cups 👁</button>' +
      '<button data-act="sound" title="Sound effects on/off (S)">Sound</button>' +
      '<button data-act="music" title="Listen to the music and pulse every scene (L)">♪ Music</button>' +
      '<button data-act="reset" title="Reset scene (R)">↺</button>' +
      '<button data-act="full" title="Fullscreen (F)">⛶</button>' +
      '<button data-act="help" title="Help (H)">?</button>';
    this.bar.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.scene) a.setScene(+b.dataset.scene);
      const act = b.dataset.act;
      if (act === 'cup') { a.mouse.cupTool = !a.mouse.cupTool; this.toast(a.mouse.cupTool ? 'Cup tool: tap to place / remove cups' : 'Cup tool off: drag to draw'); }
      if (act === 'bounce') a.events.emit('bounce', { x: Math.random() * 0.6 + 0.2, y: Math.random() * 0.6 + 0.2 });
      if (act === 'menu') { this.menu.classList.toggle('hidden'); this.musicMenu.classList.add('hidden'); }
      if (act === 'prev') a.setScene(a.sceneIndex - 1);
      if (act === 'next') a.setScene(a.sceneIndex + 1);
      if (act === 'music') { this.musicMenu.classList.toggle('hidden'); this.menu.classList.add('hidden'); }
      if (act === 'sound') a.toggleSound();
      if (act === 'cups') a.toggleCupOverlay();
      if (act === 'reset') { a.scene.reset && a.scene.reset(); a.mouse.cups.length = 0; }
      if (act === 'full') a.toggleFullscreen();
      if (act === 'help') this.toggleHelp();
      this.syncBar();
    });
    let idle;
    const wake = () => { this.bar.classList.remove('idle'); clearTimeout(idle); idle = setTimeout(() => this.bar.classList.add('idle'), 4000); };
    window.addEventListener('pointermove', wake);
    window.addEventListener('pointerdown', wake);
    wake();
  }

  syncBar() {
    if (!this.bar) return;
    this.menu.querySelectorAll('[data-scene]').forEach((b) => b.classList.toggle('on', +b.dataset.scene === this.app.sceneIndex));
    const cur = this.bar.querySelector('.cur');
    if (cur) cur.textContent = `${SCENES[this.app.sceneIndex].title} ▾`;
    const cup = this.bar.querySelector('[data-act="cup"]');
    if (cup) cup.classList.toggle('on', this.app.mouse.cupTool);
    const mus = this.bar.querySelector('[data-act="music"]');
    if (mus) mus.classList.toggle('on', !!this.app.config.musicMode);
    const ov = this.bar.querySelector('[data-act="cups"]');
    if (ov) ov.classList.toggle('on', this.app.config.showSimCups !== false);
    const snd = this.bar.querySelector('[data-act="sound"]');
    if (snd) snd.classList.toggle('on', this.app.config.sound !== false);
  }

  toast(text) {
    this.syncBar();
    this.toastEl.textContent = text;
    this.toastEl.classList.add('show');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => this.toastEl.classList.remove('show'), 2200);
  }

  toggleHelp() {
    this.helpEl.classList.toggle('hidden');
  }

  toggleTuning() {
    this.tuning = !this.tuning;
    this.tuneEl.classList.toggle('hidden', !this.tuning);
    this.renderTuning();
  }

  renderTuning() {
    const cfg = this.app.config;
    this.tuneEl.innerHTML = '<h3>Tuning <small>↑↓ select · ←→ change · T close</small></h3>' +
      TUNABLES.map((t, i) => `<div class="row ${i === this.tuneIndex ? 'sel' : ''}"><span>${t.label}</span><b>${+cfg[t.key].toFixed(2)}</b></div>`).join('');
  }

  onTuneKey(e) {
    const t = TUNABLES[this.tuneIndex];
    const cfg = this.app.config;
    if (e.key === 'ArrowUp') this.tuneIndex = (this.tuneIndex + TUNABLES.length - 1) % TUNABLES.length;
    else if (e.key === 'ArrowDown') this.tuneIndex = (this.tuneIndex + 1) % TUNABLES.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const dir = e.key === 'ArrowRight' ? 1 : -1;
      cfg[t.key] = Math.min(t.max, Math.max(t.min, +(cfg[t.key] + dir * t.step * (e.shiftKey ? 10 : 1)).toFixed(3)));
      this.app.saveConfig();
      if (t.key === 'tableLengthMm' || t.key === 'tableWidthMm') this.toast('Island size changes apply after reload');
    } else if (e.key === 't' || e.key === 'T' || e.key === 'Escape') {
      this.toggleTuning();
      return true;
    } else return false;
    e.preventDefault();
    this.renderTuning();
    return true;
  }

  update() {
    const now = performance.now();
    if (now - this._statusTime < 500) return;
    this._statusTime = now;
    const a = this.app, k = a.kinect;
    let kin;
    if (!k.connected) kin = 'no bridge (preview mode)';
    else if (!k.kinectCompiled) kin = 'Kinect SDK not found';
    else if (!k.kinect) kin = 'Kinect not detected';
    else kin = `Kinect ${k.fps.toFixed(0)} fps` + (k.calibrated ? '' : ' · not calibrated');
    this.statusEl.textContent = `${a.fps.toFixed(0)} fps · ${kin} · mouse ${a.mouse.enabled ? 'on' : 'off'}`;
  }
}

window.app = new App();
window.app.start();
