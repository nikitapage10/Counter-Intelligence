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
import { loadImage, rand, groove } from './fx.js';
import { beat } from './scenes/audio-common.js';
import { sfx } from './sfx.js';
import { TableUI } from './tableui.js';
import { MusicViz, STYLES, RANDOM_MODES } from './musicviz.js';
import { Party, TRANSITIONS, BORDERS, isNye, transitionOf } from './party.js';
import { Ambience } from './ambience.js';
import { Calibrator } from './calibrate.js';
import { Rehearsal } from './rehearsal.js';
import { Net } from './net.js';
import { Stats } from './stats.js';
import { TouchFX } from './touchfx.js';
import PhotoGlobeScene from './scenes/photoglobe.js';
import PartyStatsScene from './scenes/partystats.js';
import HandTwisterScene from './scenes/handtwister.js';
import HeadsUpScene from './scenes/headsup.js';
import BombScene from './scenes/bomb.js';
import CupShuffleScene from './scenes/cupshuffle.js';
import PictionaryScene from './scenes/pictionary.js';
import { drawGuestTicker } from './scenes/guestwall.js'; // the Guest Wall scene is now part of Memory Lane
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
import StackCupScene from './scenes/stackcup.js';
import PartyTriviaScene from './scenes/partytrivia.js';
import CardTableScene from './scenes/cards.js';
import RaveScene from './scenes/rave.js';
import RedRocksScene from './scenes/redrocks.js';
import LaunchpadScene from './scenes/launchpad.js';
import PongScene from './scenes/pong.js';
import UnionStationScene from './scenes/unionstation.js';
import TriviaScene from './scenes/trivia.js';
import HotSpringsScene from './scenes/hotsprings.js';
import FireworksScene from './scenes/fireworks.js';
import StargazeScene from './scenes/stargaze.js';
import ChampagneScene from './scenes/champagne.js';
import MidnightScene from './scenes/midnight.js';
import BallDropShowScene from './scenes/balldropshow.js';
import HitMidnightScene from './scenes/hitmidnight.js';
import BallDropScene from './scenes/balldrop.js';
import DiscoScene from './scenes/disco.js';
import CurlingScene from './scenes/curling.js';
import SlamScene from './scenes/slam.js';
import HotPotatoScene from './scenes/hotpotato.js';
import CoorsFieldScene from './scenes/coorsfield.js';
import MileHighScene from './scenes/milehigh.js';
import GingerbreadScene from './scenes/gingerbread.js';
import HearthScene from './scenes/hearth.js';
import SnowGlobeScene from './scenes/snowglobe.js';
import IceFishingScene from './scenes/icefishing.js';
import WorkshopScene from './scenes/workshop.js';
import SnowSandboxScene from './scenes/snowsandbox.js';

// ---- Scene registry: add new scenes here (number keys 1-9 pick the first nine).
const SCENES = [
  SnowScene, PondScene, VillageScene, MountainScene, AuroraScene,
  PresentsScene, KingsScene, CardTableScene, HigherLowerScene, PartyCardsScene, SpinnerScene, DiceScene,
  PongScene, HockeyScene, FlakesScene, FlipCupScene, StackCupScene, HitMidnightScene, TriviaScene, PartyTriviaScene, UnionStationScene, RaveScene, RedRocksScene, LaunchpadScene,
  GingerbreadScene, HearthScene, SnowGlobeScene, IceFishingScene, WorkshopScene, SnowSandboxScene,
  HotSpringsScene, FireworksScene, StargazeScene, ChampagneScene, BallDropScene, MidnightScene, BallDropShowScene, DiscoScene,
  CoorsFieldScene, MileHighScene,
  CurlingScene, SlamScene, HotPotatoScene, HandTwisterScene, HeadsUpScene, BombScene, CupShuffleScene, PictionaryScene,
  PhotoGlobeScene, PartyStatsScene,
];

class Events {
  constructor() { this.handlers = {}; }
  on(name, fn) { (this.handlers[name] ||= []).push(fn); }
  emit(name, data) { (this.handlers[name] || []).forEach((fn) => fn(data)); }
}

// Beat-glow palettes (RGB). Soft, related colours rather than a full rainbow.
const PALETTES = {
  ice: [[120, 190, 255], [185, 225, 255], [95, 140, 245]],
  aurora: [[80, 240, 170], [90, 200, 255], [165, 120, 255]],
  sunset: [[255, 150, 90], [255, 105, 140], [255, 200, 120]],
  party: [[255, 80, 170], [70, 200, 255], [255, 210, 80], [150, 100, 255]],
  candle: [[255, 185, 110], [255, 215, 160], [240, 140, 80]],
  white: [[225, 235, 255]],
};
const PALETTE_NAMES = { scene: 'Match scene', ice: 'Ice', aurora: 'Aurora', sunset: 'Sunset', party: 'Party', candle: 'Candlelight', white: 'Soft white', random: 'Random' };

// After a scene throws mid-draw, undo any half-finished save()/transform so the next frame draws cleanly.
function resetCtx(ctx) {
  if (ctx.reset) ctx.reset();
  else { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.filter = 'none'; ctx.shadowBlur = 0; }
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
    this.tableui = new TableUI(this);
    this.viz = new MusicViz(this);
    this.party = new Party(this);
    this.ambience = new Ambience(this);
    this.calib = new Calibrator(this);
    this.rehearsal = new Rehearsal(this);
    // Guests' phones and the phone remote talk to the table over the internet (ntfy.sh, app.net).
    this.net = new Net(this);
    this.stats = new Stats(this);
    this.touchfx = new TouchFX(this); // trails, ripples and cup glow in every scene (config.touchFx)
    this.guestPending = 0; // new messages the guest wall hasn't shown yet
    this.photoPending = 0;
    this.guestTicker = 0; // seconds left for the slim "latest message" ribbon
    const boot = Date.now() - 5000;
    this.net.on('item', (it) => {
      if (!it || (it.t && it.t < boot)) return; // old posts loaded at startup aren't news
      if (it.type === 'photo') this.photoPending++;
      else { this.guestPending++; this.guestTicker = 25; }
    });
    this.applyLite();
    // A lost graphics context (driver hiccup) would freeze the photo layer: drop to the plain canvas.
    this.backdrop.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.ui.toast('Graphics hiccup: recovering');
      setTimeout(() => location.reload(), 1500);
    });
    window.addEventListener('keydown', (e) => this.onKey(e));
    this.last = performance.now();
    this.fps = 60;
    requestAnimationFrame((t) => this.frame(t));
    this.ui.toast(`${SCENES[this.sceneIndex].title} · press H for help`);
  }

  saveConfig(immediate) { saveConfig(this.config, immediate); }

  toggleAutopilot() {
    this.config.autopilot = !this.config.autopilot;
    this.saveConfig();
    this.party.sceneTime = 0;
    this.ui.toast(this.config.autopilot ? `Autopilot on: new scene every ${this.config.autopilotMin || 4} min when nobody's touching` : 'Autopilot off');
  }

  toggleWelcome() {
    if (this.party.welcome) this.party.hideWelcome(); else this.party.showWelcome();
  }

  // Step through a config option's choices (border, transition...) and say which one is on.
  cycleOption(key, choices, value) {
    const keys = Object.keys(choices), def = key === 'transition' ? transitionOf(this.config) : 'off';
    const cur = this.config[key] || def;
    this.config[key] = value || keys[(keys.indexOf(cur) + 1) % keys.length];
    this.saveConfig();
    this.ui.toast(`${key === 'border' ? 'Border' : 'Transition'}: ${choices[this.config[key]]}`);
  }

  get sceneList() { return SCENES; }

  sceneIndexOf(id) { return SCENES.findIndex((S) => S.id === id); }

  // Commands from the host's phone remote (docs/remote.html via ntfy.sh, through net.js).
  remoteCommand(cmd, arg) {
    const go = (id) => { const i = this.sceneIndexOf(id); if (i >= 0) { this.party.lastAmbient = this.sceneIndex; this.setScene(i); } else this.ui.toast('Not available yet'); };
    if (this.party.welcome && cmd !== 'welcome') this.party.hideWelcome();
    // during the Ball Drop lock only the host's unlock / preview controls change scenes
    if (this.party.locked && ['scene', 'next', 'prev', 'guestwall', 'photos', 'stats', 'reset', 'rehearsal', 'midnight'].includes(cmd)) {
      this.ui.toast('Locked for the Ball Drop (unlock it from the remote)');
      return;
    }
    switch (cmd) {
      case 'scene': {
        const i = Number.isFinite(+arg) && String(arg).trim() !== '' ? +arg : this.sceneIndexOf(arg);
        if (i >= 0 && i < SCENES.length) this.setScene(i);
        break;
      }
      case 'next': this.setScene(this.sceneIndex + 1); break;
      case 'prev': this.setScene(this.sceneIndex - 1); break;
      case 'music': this.toggleMusic(); break;
      case 'autopilot': this.toggleAutopilot(); break;
      case 'calm': this.party.toggleCalm(); break;
      case 'sound': this.toggleSound(); break;
      case 'welcome': this.toggleWelcome(); break;
      case 'guestwall': go('photoglobe'); break; // the wall is part of Memory Lane now
      case 'photos': go('photoglobe'); break;
      case 'stats': go('partystats'); break;
      case 'reset': this.scene.reset && this.scene.reset(); this.ui.toast('Reset'); break;
      case 'border': this.cycleOption('border', BORDERS, BORDERS[arg] ? arg : undefined); break;
      case 'transition': this.cycleOption('transition', TRANSITIONS, TRANSITIONS[arg] ? arg : undefined); break;
      case 'rehearsal': this.tableui.close(); this.rehearsal.start(); break;
      case 'midnight': this.party.startMidnight(); break;
      case 'unlock': this.party.unlock(); break;
      case 'clearwall': { const n = this.net.clearWall(); this.ui.toast(n ? `Cleared ${n} photos and notes from the wall` : 'The wall is already empty'); break; }
      case 'unclearwall': this.net.unhideAll(); this.ui.toast('Brought back every photo and note'); break;
      case 'preview': this.party.startPreview(arg === 'final' || arg === 'end' ? arg : 'lock'); break;
      case 'theme': this.setTheme(arg === 'christmas' || arg === 'newyear' ? arg : isNye(this.config) ? 'christmas' : 'newyear'); break;
      default: break;
    }
  }

  // New Year's Eve (default) or Christmas: changes the welcome, the border lights, game content and which
  // scenes the autopilot rotates through. Games read it when a round starts, so the current scene restarts.
  setTheme(theme) {
    this.config.theme = theme;
    this.saveConfig();
    this.ui.toast(theme === 'christmas' ? 'Theme: Christmas' : "Theme: New Year's Eve");
    if (this.scene && this.scene.reset) try { this.scene.reset(); } catch (e) { /* ignore */ }
  }

  // Extra state for the phone remote (net.js adds scene, scenes, music, autopilot, sound...).
  remoteState() {
    const c = this.config, b = this.party.bench;
    return {
      calm: !!this.party.calm,
      locked: !!this.party.locked,
      theme: isNye(c) ? 'newyear' : 'christmas',
      border: BORDERS[c.border || 'off'] || c.border,
      transition: TRANSITIONS[transitionOf(c)] || c.transition,
      status: this.rehearsal.active ? 'Rehearsal running' : b ? 'Speed check running' : `${Math.round(this.fps)} fps`,
    };
  }

  screenToTable(cx, cy) { return this.warp.screenToTable(cx, cy); }

  // Scene changes wait for the end of the frame so the transition can snapshot the old scene.
  setScene(i) {
    if (!this.party || this.mode === 'fit' || transitionOf(this.config) === 'off') return this._applyScene(i, true);
    this._pendingScene = i;
  }

  _applyScene(i, announce) {
    this._pendingScene = null;
    this.sceneIndex = (i + SCENES.length) % SCENES.length;
    const S = SCENES[this.sceneIndex];
    this.startScene(S);
    this.config.scene = S.id;
    this.saveConfig();
    if (this.party) this.party.onSceneStart();
    this.applyLite();
    if (announce) {
      sfx.play('whoosh', { vol: 0.5 });
      this.ui.toast(S.title);
    }
  }

  // Lite mode (from the speed check or the slow-frame watchdog): lower-resolution photo layer.
  // Scenes can also read app.lite to draw fewer particles.
  get lite() { return !!(this.config.lite && this.scene && this.config.lite[this.scene.constructor.id]); }
  applyLite() { this.backdrop.setLite(this.lite); }

  startScene(S) {
    if (this.scene && this.scene.destroy) this.scene.destroy();
    this.backdrop.set(S.backdrop || null);
    this.scene = new S(this);
  }

  frame(t) {
    try { this.frameInner(t); } catch (err) { console.error(err); }
    finally { requestAnimationFrame((tt) => this.frame(tt)); }
  }

  frameInner(t) {
    this._rawDt = Math.max(0.001, (t - this.last) / 1000);
    const dt = Math.max(0, Math.min(0.05, (t - this.last) / 1000));
    this.last = t;
    this._dt = dt;
    this.fps += (1 / Math.max(dt, 0.001) - this.fps) * 0.05;

    const f = this.field;
    f.begin();
    this.kinect.update(dt, f);
    this.mouse.update(dt, f);
    f.finish();
    this.cups.update(dt, f, this.config);
    // On-table menu / keyboard: while it's in use it takes the touches, so the scene doesn't react.
    if (this.mode !== 'fit' && this.tableui.update(dt, f)) { f.touches = []; f.touch.fill(0); }
    // Kinect setup wizard: while it's open it owns the whole table (scene paused underneath).
    if (this.mode !== 'fit' && this.calib && this.calib.open) {
      this.calib.update(dt, f);
      this.calib.render(this.ctx);
      this.ui.update();
      return;
    }
    if (this.mode !== 'fit') {
      this.rehearsal.inject(f, dt);
      this.rehearsal.update(dt);
      this.party.update(dt, f);
      this.ambience.update(dt);
      try { this.net.update(dt); } catch (e) { /* the party goes on without phones */ }
      this.stats.update(dt);
      const sid = this.scene.constructor.id;
      if (sid === 'photoglobe') { this.photoPending = 0; this.guestPending = 0; this.guestTicker = 0; }
      if (this.guestTicker > 0) this.guestTicker -= dt;
      const p = this.party;
      if (p.bench && p.bench.done && f.touches.length && p.time - p.bench.shownAt > 1.5) p.closeBench();
      if (p.welcome || p.bench) { f.touches = []; f.touch.fill(0); }
    }

    const ctx = this.ctx;
    if (this.mode === 'fit') {
      this.warp.drawGrid(ctx, this.W, this.H);
    } else {
      this.updateMusic(dt);
      try { this.scene.update(dt, f); } catch (err) { this.party.sceneError(err); }
      try { this.touchfx.update(dt, f); } catch (err) { console.error(err); }
      this.backdrop.update(dt, f);
      this.backdrop.render();
      if (this.backdrop.active) ctx.clearRect(0, 0, this.W, this.H);
      try { this.scene.render(ctx); } catch (err) { resetCtx(ctx); this.party.sceneError(err); }
      try { this.touchfx.render(ctx); } catch (err) { resetCtx(ctx); console.error(err); }
      this.drawSimCups(ctx);
      const p = this.party;
      p.renderBuddies(ctx);
      // party mode: a new guest message slides along the edge for a moment (the wall itself comes up between games)
      if (this.guestTicker > 0 && this.config.autopilot && !p.welcome && !p.bench && this.scene.constructor.id !== 'photoglobe') {
        try { drawGuestTicker(ctx, this, performance.now() / 1000); } catch (e) { /* ignore */ }
      }
      if (this.music) this.drawMusic(ctx);
      p.renderBorder(ctx);
      p.renderMidnightClock(ctx);
      p.renderTransition(ctx);
      p.renderWelcome(ctx);
      p.renderBench(ctx);
      this.rehearsal.afterRender();
      this.tableui.render(ctx);
      this.rehearsal.render(ctx);
      if (this.debug) this.drawDebug(ctx);
      // a scene change asked for this frame: snapshot what's on screen now, then switch
      if (this._pendingScene != null) { p.capture(); this._applyScene(this._pendingScene, true); }
    }
    this.ui.update();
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
      (err) => { this.ui.toast(`Couldn't listen: ${err.message || err}. Using the demo beat for now.`, 7000); beat.listen('demo'); });
  }

  toggleMusic() {
    this.setMusicSource(this.config.musicMode ? 'off' : this.config.musicSource || 'mic');
  }

  updateMusic(dt) {
    this.music = this.config.musicMode ? beat : null;
    groove.on = !!this.music;
    if (this.music) Object.assign(groove, { bass: beat.bass, phase: beat.phase, count: beat.count, level: beat.level });
    if (!this.music) {
      this.backdrop.pulse = 0;
      if (this.viz._sx) { this.viz._sx = ''; for (const c of [this.canvas, this.backdrop.canvas]) c.style.translate = ''; }
      return;
    }
    beat.update();
    this.viz.update(dt, beat);
    this._pulse = Math.max((this._pulse || 0) * Math.pow(0.02, dt), beat.onBeat ? 0.5 + beat.bass * 0.5 : 0);
    this.backdrop.pulse = this._pulse * 0.8;
    this.updateGlowColour(dt);
    if (beat.onBeat) {
      this.backdrop.splash(rand(0.15, 0.85), rand(0.2, 0.8), 0.4 + beat.bass * 0.8, 1.6);
      for (const c of this.cups.cups) this.backdrop.splash(c.x, c.y, 0.5, 0.9);
    }
    if (beat.drop) for (let k = 0; k < 5; k++) this.backdrop.splash(rand(0.1, 0.9), rand(0.15, 0.85), 2, 3);
  }

  // Beat glow colours. A palette glides between a few related colours (one step every 4 beats);
  // 'scene' follows the current backdrop's own atmosphere, 'random' picks a new palette every 32 beats or on a drop.
  setMusicPalette(name) {
    this.config.musicPalette = name;
    this.saveConfig();
    this._palRandom = null;
    this.ui.toast(`Beat colours: ${PALETTE_NAMES[name] || name}`);
  }

  cycleMusicPalette() {
    const keys = Object.keys(PALETTE_NAMES), i = keys.indexOf(this.config.musicPalette || 'scene');
    this.setMusicPalette(keys[(i + 1) % keys.length]);
  }

  currentPalette() {
    if (this._palFrame === this.last && this._palCache) return this._palCache;
    this._palFrame = this.last;
    return (this._palCache = this._currentPalette());
  }

  _currentPalette() {
    let name = this.config.musicPalette || 'scene';
    if (name === 'random') {
      if (!this._palRandom || (beat.onBeat && ++this._palBeats >= 32) || beat.drop) {
        const pool = Object.keys(PALETTES).filter((k) => k !== this._palRandom);
        this._palRandom = pool[Math.floor(Math.random() * pool.length)];
        this._palBeats = 0;
      }
      name = this._palRandom;
    }
    if (name !== 'scene' && PALETTES[name]) return PALETTES[name];
    // scene: the backdrop's atmosphere colour, lifted to full brightness, plus a paler and a deeper shade
    const a = (this.backdrop.spec && this.backdrop.spec.atmos) || [0.55, 0.66, 0.8], m = Math.max(...a, 0.01);
    const base = a.map((v) => (v / m) * 235);
    return [base, base.map((v) => v * 0.6 + 100), base.map((v, i) => v * (i === 2 ? 1 : 0.75))];
  }

  updateGlowColour(dt) {
    const pal = this.currentPalette();
    if (beat.onBeat) this._palStep = (this._palStep || 0) + 1;
    const target = pal[Math.floor((this._palStep || 0) / 4) % pal.length];
    this._glow ||= target.slice();
    const k = 1 - Math.exp(-dt * 1.8); // glide, never jump
    for (let i = 0; i < 3; i++) this._glow[i] += (target[i] - this._glow[i]) * k;
  }

  // Music styles (lasers, EQ, ...) over the scene; see musicviz.js.
  drawMusic(ctx) {
    if (!this._glow) return;
    this.viz.render(ctx, beat, this.currentPalette(), this._glow, this._pulse || 0);
  }

  setMusicOption(key, value) {
    this.config[key] = value;
    this.saveConfig();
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
    if (this.calib && this.calib.open && this.calib.onKey(e)) return;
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
    if (this.party.bench && this.party.bench.done) { this.party.closeBench(); return; }
    if (this.party.welcome && k.toLowerCase() !== 'w' && !e.ctrlKey) this.party.hideWelcome();
    if (k === 'U' && e.shiftKey) { this.party.unlock(); return; } // Shift+U: unlock the Ball Drop lock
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
      case 'a': this.toggleAutopilot(); break;
      case 'p': this.party.toggleCalm(); break;
      case 'w': this.toggleWelcome(); break;
      case 'g': this.cycleOption('border', BORDERS); break;
      case 'x': this.cycleOption('transition', TRANSITIONS); break;
      case 'v': this.party.startBench(); break;
      case 'u': this.tableui.close(); this.calib.start(); break;
      case 'y': this.rehearsal.start(); break;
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
    const tile = (S, i) => {
      const img = S.backdrop && S.backdrop.image ? ` style="background-image:url('assets/${S.backdrop.image}')"` : '';
      return `<button class="tile" data-scene="${i}"${img}><span>${S.title}</span></button>`;
    };
    const menu = '<div class="head"><b>Choose a scene</b><button class="x" data-close aria-label="Close">✕</button></div>' +
      Object.entries(groups).map(([kind, label]) => `<h4>${label}</h4><div class="grid">` +
        SCENES.map((S, i) => ((S.kind || 'ambient') === kind ? tile(S, i) : '')).join('') + '</div>').join('');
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
      '<h4>Styles (stack as many as you like)</h4><div class="pal sty">' +
      Object.entries(STYLES).map(([k, v]) => `<button data-sty="${k}">${v}</button>`).join('') + '</div>' +
      '<div class="pal">' + Object.entries(RANDOM_MODES).map(([k, v]) => `<button data-rnd="${k}">${v}</button>`).join('') + '</div>' +
      '<h4>Intensity</h4><div class="pal tri">' + ['low', 'med', 'high'].map((k) => `<button data-int="${k}">${k[0].toUpperCase() + k.slice(1)}</button>`).join('') + '</div>' +
      '<button data-auto="1">Next scene on drops</button>' +
      '<h4>Beat colours</h4><div class="pal">' +
      Object.entries(PALETTE_NAMES).map(([k, v]) => `<button data-pal="${k}">${v}</button>`).join('') + '</div>' +
      '<p class="mstat"></p>' +
      '<p>Computer audio: Windows: choose <b>Entire screen</b> and tick <b>Share system audio</b>. Mac: share the Chrome <b>tab</b> playing the music and tick <b>Share tab audio</b>.</p>' +
      '<input type="file" accept="audio/*" hidden>';
    document.body.appendChild(this.musicMenu);
    const fileIn = this.musicMenu.querySelector('input');
    fileIn.addEventListener('change', () => fileIn.files[0] && a.setMusicSource('file', fileIn.files[0]));
    this.musicMenu.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.pal) { a.setMusicPalette(b.dataset.pal); this.syncBar(); return; }
      if (b.dataset.sty) { a.viz.toggle(b.dataset.sty); this.syncBar(); return; }
      if (b.dataset.rnd) { a.setMusicOption('musicRandom', b.dataset.rnd); this.syncBar(); return; }
      if (b.dataset.int) { a.setMusicOption('musicIntensity', b.dataset.int); this.syncBar(); return; }
      if (b.dataset.auto) { a.setMusicOption('musicAutoSwitch', !a.config.musicAutoSwitch); this.syncBar(); return; }
      if (b.dataset.src === 'file') fileIn.click();
      else a.setMusicSource(b.dataset.src);
      this.musicMenu.classList.add('hidden');
    });
    // tapping anywhere else closes the pop-up menus
    window.addEventListener('pointerdown', (e) => {
      for (const m of [this.menu, this.musicMenu]) if (!m.contains(e.target) && !this.bar.contains(e.target)) m.classList.add('hidden');
    }, true);
    this.menu.addEventListener('click', (e) => {
      const b = e.target.closest('[data-scene]');
      if (b) { a.setScene(+b.dataset.scene); this.menu.classList.add('hidden'); }
      if (e.target.closest('[data-close]')) this.menu.classList.add('hidden');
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
      if (act === 'menu') {
        this.menu.classList.toggle('hidden');
        this.musicMenu.classList.add('hidden');
        const cur = this.menu.querySelector('.tile.on');
        if (cur && !this.menu.classList.contains('hidden')) cur.scrollIntoView({ block: 'center' });
      }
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
    const c = this.app.config, rnd = c.musicRandom || 'off';
    this.musicMenu.querySelectorAll('[data-sty]').forEach((b) => b.classList.toggle('on', rnd === 'off' && (c.musicStyles || ['glow']).includes(b.dataset.sty)));
    this.musicMenu.querySelectorAll('[data-rnd]').forEach((b) => b.classList.toggle('on', b.dataset.rnd === rnd));
    this.musicMenu.querySelectorAll('[data-int]').forEach((b) => b.classList.toggle('on', b.dataset.int === (c.musicIntensity || 'med')));
    this.musicMenu.querySelector('[data-auto]').classList.toggle('on', !!c.musicAutoSwitch);
    this.musicMenu.querySelectorAll('[data-pal]').forEach((b) => b.classList.toggle('on', b.dataset.pal === (this.app.config.musicPalette || 'scene')));
    const snd = this.bar.querySelector('[data-act="sound"]');
    if (snd) snd.classList.toggle('on', this.app.config.sound !== false);
  }

  // Toasts are drawn on the table by TableUI.renderToast (both long sides, shared banner style). The DOM
  // toast only shows while the table canvas isn't drawing them (fit mode, Kinect setup).
  toast(text, ms) {
    this.syncBar();
    const dur = ms || Math.min(6000, 2000 + String(text).length * 30);
    this.toastState = { text: String(text), t0: performance.now(), dur };
    this.toastEl.textContent = text;
    const onTable = this.app.mode !== 'fit' && !(this.app.calib && this.app.calib.open);
    this.toastEl.classList.toggle('show', !onTable);
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => this.toastEl.classList.remove('show'), dur);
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
    const ms = this.musicMenu && !this.musicMenu.classList.contains('hidden') && this.musicMenu.querySelector('.mstat');
    if (ms) ms.textContent = this.app.config.musicMode ? beat.status() : 'Music mode is off';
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
