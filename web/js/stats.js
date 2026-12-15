// PARTY STATS
// Quietly keeps score of the night: time in each scene, table taps, cups seen, music minutes,
// games played and won, player points, fun one-liners from the games, guest messages and photos.
// Shown by the Party Stats scene (scenes/partystats.js).
//
// Games report through:
//   app.stats && app.stats.event('game-start', { game })
//   app.stats && app.stats.event('game-end',   { game, winner, detail })
//   app.stats && app.stats.event('highlight',  { game, text })
//   app.stats && app.stats.event('score',      { game, who, n })
//   app.stats && app.stats.event('count',      { key, label, n })   // fun counters ("Hot Potato explosions")
//
// Saved in localStorage, so a refresh or a restart keeps the night. A "night" runs noon to noon, so
// a new party starts fresh by itself; Party tab -> "Reset stats" clears it by hand.
// Nothing is recorded during the rehearsal or the speed check.

const KEY = 'counter-intelligence-party-stats';
const SAVE_EVERY = 10;
const MAX_LIST = 60;

function nightOf(ms) {
  const d = new Date(ms - 12 * 3600e3); // noon to noon
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

function blank(now) {
  return {
    v: 1, night: nightOf(now), start: now, last: now,
    sceneSec: {}, sceneTitle: {}, gameStarts: {}, results: [], highlights: [], players: {}, counters: {},
    taps: 0, peakCups: 0, cupLifts: 0, musicSec: 0, partySec: 0, messages: 0, photos: 0, senders: {},
  };
}

export class Stats {
  constructor(app) {
    this.app = app;
    this.d = this.load();
    this._save = 0;
    this._prevTouches = 0;
    this._prevCups = 0;
    this._seen = new Set(); // guest feed ids already counted
    this._tapCool = 0;
  }

  load() {
    const now = Date.now();
    try {
      const d = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (d && d.v === 1 && d.night === nightOf(now)) return Object.assign(blank(now), d);
    } catch (e) { /* ignore */ }
    return blank(now);
  }

  save() {
    try { localStorage.setItem(KEY, JSON.stringify(this.d)); } catch (e) { /* full or private mode */ }
  }

  reset() {
    this.d = blank(Date.now());
    this._seen.clear();
    this.save();
  }

  // the rehearsal / speed check would fill the night with fake games
  get paused() {
    const a = this.app;
    return !!((a.rehearsal && a.rehearsal.active) || (a.party && a.party.bench) || (a.calib && a.calib.open));
  }

  sceneId(game) {
    return game || (this.app.scene && this.app.scene.constructor.id) || '?';
  }

  titleOf(id) {
    const S = (this.app.sceneList || []).find((s) => s.id === id);
    return (S && S.title) || this.d.sceneTitle[id] || id;
  }

  event(type, data = {}) {
    if (this.paused) return;
    try {
      const d = this.d, id = this.sceneId(data.game), t = Date.now();
      d.sceneTitle[id] = this.titleOf(id);
      if (type === 'game-start') d.gameStarts[id] = (d.gameStarts[id] || 0) + 1;
      else if (type === 'game-end') {
        d.results.push({ game: id, winner: String(data.winner == null ? '' : data.winner).slice(0, 40), detail: String(data.detail || '').slice(0, 80), t });
        if (d.results.length > MAX_LIST) d.results.shift();
      } else if (type === 'highlight') {
        if (!data.text) return;
        d.highlights.push({ game: id, text: String(data.text).slice(0, 140), t });
        if (d.highlights.length > MAX_LIST) d.highlights.shift();
      } else if (type === 'score') {
        if (data.who) this._player(data.who, Number(data.n) || 1, 0, id);
      } else if (type === 'count') {
        const k = data.key || 'misc';
        const c = d.counters[k] || (d.counters[k] = { label: data.label || k, n: 0 });
        c.n += Number(data.n) || 1;
        if (data.label) c.label = data.label;
      }
      this._save = SAVE_EVERY; // save soon
    } catch (e) { /* stats must never break a game */ }
  }

  _player(name, pts, wins, game) {
    const key = String(name).trim().slice(0, 30);
    if (!key) return;
    const p = this.d.players[key] || (this.d.players[key] = { pts: 0, wins: 0, games: {} });
    p.pts += pts;
    p.wins += wins;
    if (game) p.games[game] = (p.games[game] || 0) + pts;
  }

  update(dt) {
    if (this.paused || !this.app.scene) return;
    try {
      const d = this.d, a = this.app, now = Date.now();
      if (nightOf(now) !== d.night && now - d.last > 4 * 3600e3) this.reset(); // left running into the next party
      d.last = now;
      const id = a.scene.constructor.id;
      d.sceneSec[id] = (d.sceneSec[id] || 0) + dt;
      if (!d.sceneTitle[id]) d.sceneTitle[id] = a.scene.constructor.title || id;
      d.partySec += dt;
      if (a.music) d.musicSec += dt;
      // taps: a touch count that goes up is a new finger on the table
      const n = a.field ? a.field.touches.length : 0;
      if (n > this._prevTouches) d.taps += n - this._prevTouches;
      this._prevTouches = n;
      const cups = (a.cups && a.cups.cups) ? a.cups.cups.length : 0;
      d.peakCups = Math.max(d.peakCups, cups);
      if (cups < this._prevCups) d.cupLifts += this._prevCups - cups;
      this._prevCups = cups;
      // guest feed (counted once per item, also across reloads via the totals)
      const net = a.net;
      if (net) {
        for (const list of [net.messages, net.photos]) {
          for (const it of list || []) {
            if (this._seen.has(it.id)) continue;
            this._seen.add(it.id);
            if (it.t && it.t < d.start - 60e3) continue; // from before tonight
            if (!d.seenIds) d.seenIds = [];
            if (d.seenIds.includes(it.id)) continue;
            d.seenIds.push(it.id);
            if (d.seenIds.length > 400) d.seenIds.shift();
            if (it.type === 'photo') d.photos++; else d.messages++;
            const who = String(it.name || '').trim().slice(0, 30);
            if (who) d.senders[who] = (d.senders[who] || 0) + 1;
          }
        }
      }
      this._save -= dt;
      if (this._save <= 0) { this._save = SAVE_EVERY; this.save(); }
    } catch (e) { /* never break the frame */ }
  }

  // ------------------------------------------------------------------ summaries for the scene

  topScenes(n = 5) {
    const d = this.d, skip = new Set(['partystats']);
    return Object.entries(d.sceneSec).filter(([id, s]) => !skip.has(id) && s > 20)
      .sort((a, b) => b[1] - a[1]).slice(0, n)
      .map(([id, s]) => ({ id, title: this.titleOf(id), sec: s }));
  }

  topPlayers(n = 5) {
    // generic team colours are not people
    const teams = new Set(['RED', 'GREEN', 'BLUE', 'GOLD', 'LEFT', 'RIGHT', 'LEFT TEAM', 'RIGHT TEAM', 'YOU', 'tie']);
    return Object.entries(this.d.players).filter(([k]) => !teams.has(k.toUpperCase()) && !teams.has(k) && !/^PLAYER \d$/i.test(k))
      .map(([name, p]) => ({ name, pts: p.pts, wins: p.wins }))
      .filter((p) => p.pts + p.wins > 0)
      .sort((a, b) => (b.pts + b.wins * 3) - (a.pts + a.wins * 3)).slice(0, n);
  }

  topTeams(n = 4) {
    const w = {};
    for (const r of this.d.results) if (r.winner && r.winner !== 'tie') w[r.winner] = (w[r.winner] || 0) + 1;
    return Object.entries(w).sort((a, b) => b[1] - a[1]).slice(0, n).map(([name, wins]) => ({ name, wins }));
  }

  topSenders(n = 3) {
    return Object.entries(this.d.senders).sort((a, b) => b[1] - a[1]).slice(0, n).map(([name, k]) => ({ name, n: k }));
  }

  totals() {
    const d = this.d;
    const games = d.results.length;
    const played = Object.values(d.gameStarts).reduce((a, b) => a + b, 0);
    const cupsSunk = Object.values(d.players).reduce((a, p) => a + (p.games.pong || 0), 0);
    return {
      partySec: d.partySec, start: d.start, games: Math.max(games, played), finished: games,
      taps: d.taps, cupLifts: d.cupLifts, cupsSunk, peakCups: d.peakCups, musicSec: d.musicSec,
      messages: d.messages, photos: d.photos, scenesSeen: Object.keys(d.sceneSec).length,
    };
  }

  get empty() {
    const t = this.totals();
    return t.partySec < 60 && !t.games && !t.messages && !t.photos;
  }
}
