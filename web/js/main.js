// Counter Intelligence - app shell.
// Owns the table canvas, the input field, the scenes, and the keyboard controls.
// Scenes live in ./scenes/ and are registered in SCENES below - see README "Adding a scene".

import { loadConfig, saveConfig, TUNABLES } from './config.js';
import { InteractionField } from './input/field.js';
import { MouseSource } from './input/mouse.js';
import { KinectSource } from './input/kinect.js';
import { CupTracker } from './input/cups.js';
import { Warp } from './warp.js';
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

// ---- Scene registry: add new scenes here (number keys 1-9 pick the first nine).
const SCENES = [
  SnowScene, PondScene, VillageScene, MountainScene, AuroraScene,
  PresentsScene, KingsScene, HigherLowerScene, PartyCardsScene, SpinnerScene, DiceScene,
  HockeyScene, FlakesScene, FlipCupScene,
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

    const cols = 192;
    this.field = new InteractionField(cols, Math.round(cols * (this.H / this.W)));
    this.warp = new Warp(this, this.canvas);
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
    this.scene = new SCENES[this.sceneIndex](this);
    ['cupAdded', 'cupRemoved', 'bounce'].forEach((name) =>
      this.events.on(name, (e) => this.scene.onEvent && this.scene.onEvent(name, e)));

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
    this.scene = new S(this);
    this.config.scene = S.id;
    this.saveConfig();
    this.ui.toast(S.title);
  }

  frame(t) {
    const dt = Math.min(0.05, (t - this.last) / 1000);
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
      this.scene.update(dt, f);
      this.scene.render(ctx);
      if (this.debug) this.drawDebug(ctx);
    }
    this.ui.update();
    requestAnimationFrame((tt) => this.frame(tt));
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
    const scenes = SCENES.map((S, i) => `<button data-scene="${i}">${S.title}</button>`).join('');
    this.bar.innerHTML = scenes + '<span class="sep"></span>' +
      '<button data-act="cup" title="Tap the table to place or remove cups">Cup</button>' +
      '<button data-act="bounce">Bounce</button>' +
      '<button data-act="reset">Reset</button>' +
      '<button data-act="full">Fullscreen</button>' +
      '<button data-act="help">Help</button>';
    this.bar.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.scene) a.setScene(+b.dataset.scene);
      const act = b.dataset.act;
      if (act === 'cup') { a.mouse.cupTool = !a.mouse.cupTool; this.toast(a.mouse.cupTool ? 'Cup tool: tap to place / remove cups' : 'Cup tool off: drag to draw'); }
      if (act === 'bounce') a.events.emit('bounce', { x: Math.random() * 0.6 + 0.2, y: Math.random() * 0.6 + 0.2 });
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
    this.bar.querySelectorAll('[data-scene]').forEach((b) => b.classList.toggle('on', +b.dataset.scene === this.app.sceneIndex));
    const cup = this.bar.querySelector('[data-act="cup"]');
    if (cup) cup.classList.toggle('on', this.app.mouse.cupTool);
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

new App().start();
