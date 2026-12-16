// Team kits for Mile High: jersey / helmet colours that read on the dark turf, player sprites
// re-tinted once per team change, painted end zones and the midfield logo. All results are cached
// canvases: nothing here runs per frame.
import { brighten, drawLogo, logoReady } from '../teams.js';

export const hexRgb = (h) => { const n = parseInt((h || '#888888').slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const lum = ([r, g, b]) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
const sat = ([r, g, b]) => { const mx = Math.max(r, g, b), mn = Math.min(r, g, b); return mx ? (mx - mn) / mx : 0; };
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const css = (c) => c.map((v) => Math.round(v)).join(',');
const hex = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);

// Lift a colour to at least `min` luminance, keeping its hue (near-black / grey -> charcoal).
function lift(c, min) {
  const l = lum(c);
  if (l >= min) return c;
  if (l < 0.012 || sat(c) < 0.2) { const v = Math.round(min * 255); return [v, v, v + 8]; }
  const k = min / l;
  return c.map((v) => Math.min(255, v * k));
}

// Teams whose home jersey is their second colour (the Broncos play in orange).
const ALT_HOME = new Set(['nfl-den']);

function kitOf(team) {
  const p = hexRgb(team && team.color), a = hexRgb(team && team.alt);
  const altHome = team && ALT_HOME.has(team.id);
  const jersey = lift(altHome ? a : p, 0.12);
  const helmet = lift(altHome ? p : p, 0.08);
  return { jersey, helmet, trim: altHome ? p : a, paint: jersey };
}

function finish(k) {
  const rgb = brighten(hex(k.jersey), 0.42).match(/\d+/g).map(Number);
  k.rgb = css(rgb);                         // glows, rings, callouts
  k.text = css(mix(rgb, [255, 255, 255], 0.72)); // light tint for words
  k.paintCss = css(lift(k.paint, 0.14));
  const f = (c) => `rgb(${css(lift(c, 0.1))})`;
  k.fans = [f(k.jersey), f(k.jersey), f(k.jersey), f(k.trim), '#f4f4f4', f(mix(k.jersey, [255, 255, 255], 0.25))];
  return k;
}

// Home and away kits; the away team switches to its alternate (or white) when the colours clash.
export function kitPair(home, away) {
  const k0 = kitOf(home), k1 = kitOf(away);
  // (the end zones keep each team's own colour: they're at opposite ends)
  if (dist(k0.jersey, k1.jersey) < 75) {
    const alt = lift(hexRgb(away && away.alt), 0.12);
    k1.jersey = dist(alt, k0.jersey) >= 110 && dist(alt, [235, 235, 235]) > 40 ? alt : [232, 232, 236];
  }
  return [finish(k0), finish(k1)];
}

const rgbToHsl = (r, g, b) => {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1) + 1e-6);
  let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h *= 60; if (h < 0) h += 360;
  return [h, s, l];
};

// Re-colour a player photo: jersey (and the away kit's trousers) to the team colour, helmet shell to
// the helmet colour, keeping the photo's shading. base: 'O' (orange jersey, white trousers, white
// helmet) or 'D' (navy jersey + trousers, silver helmet). Returns a 320 px canvas.
export function tintBody(img, base, kit) {
  const S = 320, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, S, S);
  const id = g.getImageData(0, 0, S, S), d = id.data;
  const J = kit.jersey, Hm = kit.helmet;
  const hc = base === 'O' ? [160, 47, 34, 44] : [159, 53, 34, 42]; // helmet ellipse
  const wJ = new Float32Array(S * S);
  let sumL = 0, n = 0;
  for (let i = 0, p = 0; p < S * S; p++, i += 4) {
    if (d[i + 3] < 8) continue;
    const [h, s, l] = rgbToHsl(d[i], d[i + 1], d[i + 2]);
    let w = 0;
    if (base === 'O') { if (h < 42 && s > 0.5 && l > 0.14 && l < 0.86) w = Math.min(1, (s - 0.5) / 0.15) * Math.min(1, (42 - h) / 6); }
    else if (h > 190 && h < 258 && s > 0.12 && l < 0.62) w = Math.min(1, (s - 0.12) / 0.12) * Math.min(1, (h - 190) / 8, (258 - h) / 8);
    wJ[p] = w;
    if (w > 0.9) { sumL += lum([d[i], d[i + 1], d[i + 2]]); n++; }
  }
  const refL = n ? sumL / n : 0.4;
  const jl = lum(J), hl = lum(Hm);
  for (let i = 0, p = 0; p < S * S; p++, i += 4) {
    if (d[i + 3] < 8) continue;
    const r = d[i], gg = d[i + 1], b = d[i + 2], L = lum([r, gg, b]);
    const w = wJ[p];
    if (w > 0) {
      // the navy photo is dark with a wide range: compress its shading so the colour stays true
      const sh = base === 'O' ? Math.min(1.8, L / refL) : Math.min(1.3, Math.pow(L / refL, 0.6));
      const spec = sh > 1.05 ? (sh - 1.05) * (base === 'O' ? 140 : 90) * (1 - jl) : 0;
      d[i] = r + (Math.min(255, J[0] * sh + spec) - r) * w;
      d[i + 1] = gg + (Math.min(255, J[1] * sh + spec) - gg) * w;
      d[i + 2] = b + (Math.min(255, J[2] * sh + spec) - b) * w;
      continue;
    }
    const x = p % S, y = (p / S) | 0;
    const ex = (x - hc[0]) / hc[2], ey = (y - hc[1]) / hc[3];
    if (ex * ex + ey * ey < 1) {
      const [, s, l] = rgbToHsl(r, gg, b);
      if (s < 0.3 && l > 0.42) {
        const sh = Math.min(1.4, l / 0.78);
        const spec = sh > 0.95 ? (sh - 0.95) * 260 * (1 - hl) : 0;
        d[i] = Math.min(255, Hm[0] * sh + spec);
        d[i + 1] = Math.min(255, Hm[1] * sh + spec);
        d[i + 2] = Math.min(255, Hm[2] * sh + spec);
      }
    }
  }
  g.putImageData(id, 0, 0);
  return c;
}

// An end zone of the photo as a grey turf texture (its grain and shadows, without the paint).
const turfs = new Map();
function turfTexture(bg, rect) {
  const key = rect.join(',');
  if (turfs.has(key)) return turfs.get(key);
  const [x0, y0, x1, y1] = rect;
  const k = bg.naturalWidth / 1920;
  const w = Math.round((x1 - x0) * k), h = Math.round((y1 - y0) * k);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(bg, x0 * k, y0 * k, w, h, 0, 0, w, h);
  const id = g.getImageData(0, 0, w, h), d = id.data;
  let sum = 0;
  const L = new Float32Array(w * h);
  for (let i = 0, p = 0; p < w * h; p++, i += 4) { L[p] = d[i] * 0.5 + d[i + 1] * 0.35 + d[i + 2] * 0.15; sum += L[p]; }
  const turf = { w, h, L, mean: sum / (w * h) };
  turfs.set(key, turf);
  return turf;
}

// A painted end zone: the team colour on the turf grain, the team name in big letters (reading
// from the field toward the end line, like the real paint), a thin trim border.
export function endZoneArt(bg, rect, side, team, kit) {
  const T = turfTexture(bg, rect);
  const c = document.createElement('canvas');
  c.width = T.w; c.height = T.h;
  const g = c.getContext('2d');
  const id = g.createImageData(T.w, T.h), d = id.data;
  const col = kit.paintCss.split(',').map(Number);
  for (let p = 0, i = 0; p < T.w * T.h; p++, i += 4) {
    const sh = 0.7 * (1 + 0.85 * (T.L[p] / T.mean - 1)); // the photo's floodlit level, with its grain
    d[i] = Math.min(255, col[0] * sh); d[i + 1] = Math.min(255, col[1] * sh); d[i + 2] = Math.min(255, col[2] * sh); d[i + 3] = 255;
  }
  g.putImageData(id, 0, 0);
  // soft edge so it sits in the photo's lines
  const ed = g.createLinearGradient(0, 0, T.w, 0);
  ed.addColorStop(0, 'rgba(0,0,0,0.22)'); ed.addColorStop(0.08, 'rgba(0,0,0,0)'); ed.addColorStop(0.92, 'rgba(0,0,0,0)'); ed.addColorStop(1, 'rgba(0,0,0,0.22)');
  g.fillStyle = ed;
  g.fillRect(0, 0, T.w, T.h);
  const name = endZoneWord(team);
  g.save();
  g.translate(T.w / 2, T.h / 2);
  g.rotate(side ? Math.PI / 2 : -Math.PI / 2);
  let px = Math.round(T.w * 0.62);
  g.font = `900 ${px}px system-ui, "Segoe UI", Arial, sans-serif`;
  const maxW = T.h * 0.84, mw = g.measureText(name).width;
  if (mw > maxW) { px = Math.floor((px * maxW) / mw); g.font = `900 ${px}px system-ui, "Segoe UI", Arial, sans-serif`; }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.globalAlpha = 0.7;
  g.lineWidth = Math.max(4, px * 0.1);
  g.strokeStyle = `rgb(${css(lift(kit.trim, 0.04).map((v) => v * 0.8))})`;
  g.strokeText(name, 0, 0);
  g.globalAlpha = 0.5;
  g.fillStyle = '#ffffff';
  g.fillText(name, 0, 0);
  g.restore();
  return c;
}

export function endZoneWord(team) {
  if (!team) return '';
  const w = (team.mascot || team.school || team.name || '').toUpperCase();
  return w.length > 14 ? (team.abbr || w).toUpperCase() : w;
}

// The home logo, painted at midfield: drawn once into a canvas (null until the logo sheet loads).
export function logoPaint(team, size = 256) {
  if (!logoReady(team)) return null;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  drawLogo(g, team, size / 2, size / 2, size * 0.94);
  return c;
}
