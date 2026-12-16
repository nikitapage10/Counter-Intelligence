// CARDS COMMON
// Shared helpers for the card-game scenes (kings.js, higherlower.js): crisp code-drawn playing
// cards (cached per card on offscreen canvases), the card back (card-back.png, or a code-drawn
// winter back until it loads), shuffled decks, a scale-x flip pose, a soft dark halo (shade) that
// lifts UI off the photo backdrop, fitted both-sides text, and TouchButtons - debounced, release-to-rearm touch targets.

import { loadImage, clamp, textBothSides } from '../fx.js';
export { hoverHalo, hoverFrame, aimLine, hoverReticle, easeHover } from './arcade-common.js';

export const CARD_W = 240, CARD_H = 340, CARD_R = 20;
const RES = 1.3; // faces are cached a bit larger than nominal so scaled-up cards stay crisp
const RED = '#d0192b', BLACK = '#15171d', GOLD = '#e7b94c';

// ------------------------------------------------------------------------------------ decks

export const SUITS = ['S', 'H', 'D', 'C'];
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const isRed = (suit) => suit === 'H' || suit === 'D';

// value: 2..10, J=11, Q=12, K=13, A=14 (ace high)
export function makeDeck() {
  return SUITS.flatMap((suit) => RANKS.map((rank, i) => ({ rank, suit, value: i === 0 ? 14 : i + 1 })));
}

export function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export const newDeck = () => shuffle(makeDeck());

// ----------------------------------------------------------------------------------- easing

export const easeOutCubic = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
export const easeInOutCubic = (t) => {
  t = clamp(t, 0, 1);
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
};
export const easeOutBack = (t) => {
  t = clamp(t, 0, 1);
  const c = 1.6;
  return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
};

// Flip from back (t=0) to face (t=1): horizontal squash through edge-on, lifted mid-flip.
export function flipPose(t) {
  t = clamp(t, 0, 1);
  return { sx: Math.max(0.001, Math.abs(Math.cos(Math.PI * t))), faceUp: t >= 0.5, lift: Math.sin(Math.PI * t) };
}

// ----------------------------------------------------------------------------- suit shapes

export function suitPath(g, suit, x, y, s) {
  g.beginPath();
  if (suit === 'H') {
    y += 0.03 * s;
    g.moveTo(x, y + 0.44 * s);
    g.bezierCurveTo(x - 0.12 * s, y + 0.3 * s, x - 0.5 * s, y + 0.08 * s, x - 0.5 * s, y - 0.18 * s);
    g.bezierCurveTo(x - 0.5 * s, y - 0.44 * s, x - 0.18 * s, y - 0.56 * s, x, y - 0.28 * s);
    g.bezierCurveTo(x + 0.18 * s, y - 0.56 * s, x + 0.5 * s, y - 0.44 * s, x + 0.5 * s, y - 0.18 * s);
    g.bezierCurveTo(x + 0.5 * s, y + 0.08 * s, x + 0.12 * s, y + 0.3 * s, x, y + 0.44 * s);
  } else if (suit === 'D') {
    g.moveTo(x, y - 0.52 * s);
    g.quadraticCurveTo(x + 0.14 * s, y - 0.2 * s, x + 0.4 * s, y);
    g.quadraticCurveTo(x + 0.14 * s, y + 0.2 * s, x, y + 0.52 * s);
    g.quadraticCurveTo(x - 0.14 * s, y + 0.2 * s, x - 0.4 * s, y);
    g.quadraticCurveTo(x - 0.14 * s, y - 0.2 * s, x, y - 0.52 * s);
  } else if (suit === 'S') {
    g.moveTo(x, y - 0.52 * s);
    g.bezierCurveTo(x + 0.14 * s, y - 0.36 * s, x + 0.5 * s, y - 0.16 * s, x + 0.5 * s, y + 0.1 * s);
    g.bezierCurveTo(x + 0.5 * s, y + 0.32 * s, x + 0.24 * s, y + 0.4 * s, x + 0.05 * s, y + 0.24 * s);
    g.quadraticCurveTo(x + 0.07 * s, y + 0.42 * s, x + 0.2 * s, y + 0.52 * s);
    g.lineTo(x - 0.2 * s, y + 0.52 * s);
    g.quadraticCurveTo(x - 0.07 * s, y + 0.42 * s, x - 0.05 * s, y + 0.24 * s);
    g.bezierCurveTo(x - 0.24 * s, y + 0.4 * s, x - 0.5 * s, y + 0.32 * s, x - 0.5 * s, y + 0.1 * s);
    g.bezierCurveTo(x - 0.5 * s, y - 0.16 * s, x - 0.14 * s, y - 0.36 * s, x, y - 0.52 * s);
  } else {
    const r = 0.23 * s;
    for (const [cx, cy] of [[0, -0.26], [-0.25, 0.06], [0.25, 0.06]]) {
      g.moveTo(x + cx * s + r, y + cy * s);
      g.arc(x + cx * s, y + cy * s, r, 0, Math.PI * 2);
    }
    g.moveTo(x - 0.12 * s, y - 0.05 * s);
    g.lineTo(x + 0.12 * s, y - 0.05 * s);
    g.lineTo(x + 0.12 * s, y + 0.12 * s);
    g.lineTo(x - 0.12 * s, y + 0.12 * s);
    g.closePath();
    g.moveTo(x - 0.04 * s, y + 0.1 * s);
    g.quadraticCurveTo(x - 0.05 * s, y + 0.4 * s, x - 0.2 * s, y + 0.52 * s);
    g.lineTo(x + 0.2 * s, y + 0.52 * s);
    g.quadraticCurveTo(x + 0.05 * s, y + 0.4 * s, x + 0.04 * s, y + 0.1 * s);
    g.closePath();
  }
}

export function drawSuit(g, suit, x, y, s, color = isRed(suit) ? RED : BLACK) {
  suitPath(g, suit, x, y, s);
  if (s >= 24 && (color === RED || color === BLACK)) {
    // printed ink with a little depth: soft drop, top-lit gradient, tiny specular
    const red = color === RED;
    g.save();
    g.shadowColor = 'rgba(40,20,0,0.28)';
    g.shadowBlur = s * 0.06;
    g.shadowOffsetX = s * 0.02;
    g.shadowOffsetY = s * 0.03;
    const grd = g.createLinearGradient(x - s * 0.4, y - s * 0.5, x + s * 0.4, y + s * 0.5);
    grd.addColorStop(0, red ? '#ff4a52' : '#4a5160');
    grd.addColorStop(0.45, color);
    grd.addColorStop(1, red ? '#7e0614' : '#000000');
    g.fillStyle = grd;
    g.fill();
    g.restore();
    g.save();
    g.clip();
    g.fillStyle = 'rgba(255,255,255,0.22)';
    g.beginPath();
    g.ellipse(x - s * 0.16, y - s * 0.2, s * 0.18, s * 0.1, -0.7, 0, Math.PI * 2);
    g.fill();
    g.restore();
  } else {
    g.fillStyle = color;
    g.fill();
  }
}

export function roundRectPath(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

export function drawSnowflake(g, x, y, r, color = '#fff', lw = 3) {
  g.save();
  g.translate(x, y);
  g.strokeStyle = color;
  g.lineWidth = lw;
  g.lineCap = 'round';
  g.beginPath();
  for (let i = 0; i < 6; i++) {
    g.rotate(Math.PI / 3);
    g.moveTo(0, 0);
    g.lineTo(0, -r);
    for (const k of [0.45, 0.7]) {
      const b = r * (k === 0.45 ? 0.32 : 0.22);
      g.moveTo(0, -r * k);
      g.lineTo(-b * 0.8, -r * k - b);
      g.moveTo(0, -r * k);
      g.lineTo(b * 0.8, -r * k - b);
    }
  }
  g.stroke();
  g.restore();
}

// ------------------------------------------------------------------------------ card faces

const PIPS = {
  2: [[0.5, 0.2], [0.5, 0.8]],
  3: [[0.5, 0.2], [0.5, 0.5], [0.5, 0.8]],
  4: [[0.3, 0.2], [0.7, 0.2], [0.3, 0.8], [0.7, 0.8]],
  5: [[0.3, 0.2], [0.7, 0.2], [0.5, 0.5], [0.3, 0.8], [0.7, 0.8]],
  6: [[0.3, 0.2], [0.7, 0.2], [0.3, 0.5], [0.7, 0.5], [0.3, 0.8], [0.7, 0.8]],
  7: [[0.3, 0.2], [0.7, 0.2], [0.5, 0.35], [0.3, 0.5], [0.7, 0.5], [0.3, 0.8], [0.7, 0.8]],
  8: [[0.3, 0.2], [0.7, 0.2], [0.5, 0.35], [0.3, 0.5], [0.7, 0.5], [0.5, 0.65], [0.3, 0.8], [0.7, 0.8]],
  9: [[0.3, 0.2], [0.7, 0.2], [0.3, 0.4], [0.7, 0.4], [0.5, 0.5], [0.3, 0.6], [0.7, 0.6], [0.3, 0.8], [0.7, 0.8]],
  10: [[0.3, 0.2], [0.7, 0.2], [0.5, 0.3], [0.3, 0.4], [0.7, 0.4], [0.3, 0.6], [0.7, 0.6], [0.5, 0.7], [0.3, 0.8], [0.7, 0.8]],
};

const faceCache = new Map();
function cardCanvas() {
  const c = document.createElement('canvas');
  c.width = Math.round(CARD_W * RES);
  c.height = Math.round(CARD_H * RES);
  const g = c.getContext('2d');
  g.scale(RES, RES);
  return { c, g };
}

function getFace(card) {
  const key = card.rank + card.suit;
  if (!faceCache.has(key)) faceCache.set(key, renderFace(card));
  return faceCache.get(key);
}

function renderFace(card) {
  const { c, g } = cardCanvas();
  const W = CARD_W, H = CARD_H;
  const col = isRed(card.suit) ? RED : BLACK;
  paperBase(g, W, H);

  // corner indices (top-left, and the same rotated in the bottom-right)
  const corner = () => {
    g.fillStyle = col;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `bold ${card.rank === '10' ? 34 : 40}px Georgia, 'Times New Roman', serif`;
    g.fillText(card.rank, 27, 34);
    drawSuit(g, card.suit, 27, 70, 28, col);
  };
  corner();
  g.save();
  g.translate(W, H);
  g.rotate(Math.PI);
  corner();
  g.restore();

  const n = +card.rank;
  if (n >= 2) {
    for (const [px, py] of PIPS[n]) {
      g.save();
      g.translate(px * W, py * H);
      if (py > 0.5) g.rotate(Math.PI);
      drawSuit(g, card.suit, 0, 0, 52, col);
      g.restore();
    }
  } else if (card.rank === 'A') {
    g.strokeStyle = GOLD;
    g.lineWidth = 4;
    g.beginPath();
    g.arc(W / 2, H / 2, 86, 0, Math.PI * 2);
    g.stroke();
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(W / 2, H / 2, 94, 0, Math.PI * 2);
    g.stroke();
    for (let i = 0; i < 4; i++) drawSnowflake(g, W / 2 + Math.cos(i * Math.PI / 2 + Math.PI / 4) * 90, H / 2 + Math.sin(i * Math.PI / 2 + Math.PI / 4) * 90, 11, '#7fb2e5', 2);
    drawSuit(g, card.suit, W / 2, H / 2, 120, col);
  } else {
    drawCourt(g, card, col);
  }
  paperFinish(g, W, H);
  return c;
}

// Card stock: warm ivory with a soft light falloff, fine linen grain and a bevelled edge.
let grainCanvas = null;
function grain() {
  if (grainCanvas) return grainCanvas;
  grainCanvas = document.createElement('canvas');
  grainCanvas.width = grainCanvas.height = 128;
  const g = grainCanvas.getContext('2d');
  const img = g.createImageData(128, 128);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
    const o = (y * 128 + x) * 4;
    const linen = (Math.sin(x * 1.7) + Math.sin(y * 1.9)) * 0.25;
    const v = 128 + (Math.random() - 0.5) * 70 + linen * 40;
    img.data[o] = img.data[o + 1] = img.data[o + 2] = v;
    img.data[o + 3] = 26;
  }
  g.putImageData(img, 0, 0);
  return grainCanvas;
}

function paperBase(g, W, H) {
  roundRectPath(g, 1, 1, W - 2, H - 2, CARD_R);
  const bg = g.createRadialGradient(W * 0.3, H * 0.22, 10, W * 0.5, H * 0.5, H * 0.8);
  bg.addColorStop(0, '#fffefb');
  bg.addColorStop(0.6, '#f8f3e8');
  bg.addColorStop(1, '#e9e1cf');
  g.fillStyle = bg;
  g.fill();
  g.save();
  g.clip();
  g.fillStyle = g.createPattern(grain(), 'repeat');
  g.fillRect(0, 0, W, H);
  g.restore();
}

function paperFinish(g, W, H) {
  g.save();
  roundRectPath(g, 1, 1, W - 2, H - 2, CARD_R);
  g.clip();
  // glossy laminate sheen: a broad diagonal band of light
  const sh = g.createLinearGradient(0, 0, W, H);
  sh.addColorStop(0, 'rgba(255,255,255,0.35)');
  sh.addColorStop(0.28, 'rgba(255,255,255,0.0)');
  sh.addColorStop(0.62, 'rgba(255,255,255,0.0)');
  sh.addColorStop(0.72, 'rgba(255,255,255,0.12)');
  sh.addColorStop(0.8, 'rgba(255,255,255,0.0)');
  sh.addColorStop(1, 'rgba(60,40,10,0.12)');
  g.fillStyle = sh;
  g.fillRect(0, 0, W, H);
  // bevel: light top-left edge, shaded bottom-right edge
  roundRectPath(g, 2.5, 2.5, W - 5, H - 5, CARD_R - 1);
  const bev = g.createLinearGradient(0, 0, W, H);
  bev.addColorStop(0, 'rgba(255,255,255,0.95)');
  bev.addColorStop(0.5, 'rgba(255,255,255,0.15)');
  bev.addColorStop(1, 'rgba(120,95,60,0.55)');
  g.strokeStyle = bev;
  g.lineWidth = 3;
  g.stroke();
  g.restore();
  roundRectPath(g, 1, 1, W - 2, H - 2, CARD_R);
  g.strokeStyle = 'rgba(40,30,15,0.45)';
  g.lineWidth = 1.5;
  g.stroke();
}

// Court cards: a framed, mirrored half-figure (like a real deck) with crown/tiara/cap.
function drawCourt(g, card, col) {
  const W = CARD_W, H = CARD_H;
  const fx = 46, fy = 52, fw = W - 92, fh = H - 104, mid = H / 2;
  const red = isRed(card.suit);
  const robe = red ? '#c62032' : '#1f3f8f';
  const robe2 = red ? '#1f3f8f' : '#c62032';

  g.save();
  roundRectPath(g, fx, fy, fw, fh, 6);
  g.fillStyle = '#fff6df';
  g.fill();
  g.clip();

  const half = () => {
    g.save();
    g.beginPath();
    g.rect(fx, fy, fw, mid - fy);
    g.clip();
    const cx = W / 2;
    // robe / shoulders
    g.fillStyle = robe;
    g.beginPath();
    g.moveTo(fx - 4, mid + 2);
    g.lineTo(fx + 6, 146);
    g.quadraticCurveTo(cx, 116, fx + fw - 6, 146);
    g.lineTo(fx + fw + 4, mid + 2);
    g.closePath();
    g.fill();
    // second-colour sleeve panels
    g.fillStyle = robe2;
    g.beginPath();
    g.moveTo(fx - 4, mid + 2);
    g.lineTo(fx + 6, 146);
    g.lineTo(fx + 30, 140);
    g.lineTo(fx + 22, mid + 2);
    g.closePath();
    g.moveTo(fx + fw + 4, mid + 2);
    g.lineTo(fx + fw - 6, 146);
    g.lineTo(fx + fw - 30, 140);
    g.lineTo(fx + fw - 22, mid + 2);
    g.closePath();
    g.fill();
    // gold trim + white collar
    g.strokeStyle = GOLD;
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(cx - 34, 132);
    g.lineTo(cx, mid);
    g.lineTo(cx + 34, 132);
    g.stroke();
    g.fillStyle = '#fff';
    g.beginPath();
    g.moveTo(cx - 26, 128);
    g.lineTo(cx, 152);
    g.lineTo(cx + 26, 128);
    g.closePath();
    g.fill();
    g.fillStyle = GOLD;
    for (let i = 0; i < 5; i++) {
      g.beginPath();
      g.arc(fx + 20 + i * 27, 160, 2.6, 0, Math.PI * 2);
      g.fill();
    }
    // emblem on the robe
    drawSuit(g, card.suit, cx + 44, 150, 18, '#fff');

    // hair behind the head
    const hy = 100;
    if (card.rank === 'Q') {
      g.fillStyle = '#c98a2b';
      g.beginPath();
      g.ellipse(cx, hy + 14, 30, 34, 0, 0, Math.PI * 2);
      g.fill();
    } else if (card.rank === 'J') {
      g.fillStyle = '#7a4a22';
      g.beginPath();
      g.ellipse(cx, hy + 4, 25, 24, 0, 0, Math.PI * 2);
      g.fill();
    }
    // face
    g.fillStyle = '#f7d6b5';
    g.strokeStyle = '#6b3e1e';
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(cx, hy, 21, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    if (card.rank === 'K') {
      // white beard
      g.fillStyle = '#f1f1f1';
      g.beginPath();
      g.moveTo(cx - 20, hy + 2);
      g.quadraticCurveTo(cx - 18, hy + 38, cx, hy + 40);
      g.quadraticCurveTo(cx + 18, hy + 38, cx + 20, hy + 2);
      g.quadraticCurveTo(cx, hy + 14, cx - 20, hy + 2);
      g.fill();
      g.strokeStyle = '#9a9a9a';
      g.lineWidth = 1;
      g.stroke();
    }
    // eyes + smile + rosy cheeks
    g.fillStyle = '#2a1a10';
    g.beginPath();
    g.arc(cx - 7, hy - 3, 2.2, 0, Math.PI * 2);
    g.arc(cx + 7, hy - 3, 2.2, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(230,90,90,0.45)';
    g.beginPath();
    g.arc(cx - 12, hy + 5, 4, 0, Math.PI * 2);
    g.arc(cx + 12, hy + 5, 4, 0, Math.PI * 2);
    g.fill();
    if (card.rank !== 'K') {
      g.strokeStyle = '#8b2a2a';
      g.lineWidth = 1.8;
      g.beginPath();
      g.arc(cx, hy + 4, 7, 0.3, Math.PI - 0.3);
      g.stroke();
    }
    // headwear
    if (card.rank === 'K') {
      g.fillStyle = GOLD;
      g.strokeStyle = '#8a5a10';
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(cx - 24, hy - 14);
      g.lineTo(cx - 26, hy - 44);
      g.lineTo(cx - 13, hy - 30);
      g.lineTo(cx, hy - 50);
      g.lineTo(cx + 13, hy - 30);
      g.lineTo(cx + 26, hy - 44);
      g.lineTo(cx + 24, hy - 14);
      g.closePath();
      g.fill();
      g.stroke();
      g.fillStyle = robe2;
      g.beginPath();
      g.arc(cx, hy - 24, 4, 0, Math.PI * 2);
      g.fill();
    } else if (card.rank === 'Q') {
      g.fillStyle = GOLD;
      g.strokeStyle = '#8a5a10';
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(cx - 22, hy - 14);
      g.quadraticCurveTo(cx - 20, hy - 34, cx - 10, hy - 28);
      g.quadraticCurveTo(cx, hy - 46, cx + 10, hy - 28);
      g.quadraticCurveTo(cx + 20, hy - 34, cx + 22, hy - 14);
      g.closePath();
      g.fill();
      g.stroke();
      g.fillStyle = '#4fc3f7';
      g.beginPath();
      g.arc(cx, hy - 26, 4, 0, Math.PI * 2);
      g.fill();
    } else {
      g.fillStyle = robe2;
      g.beginPath();
      g.ellipse(cx, hy - 18, 28, 11, -0.12, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = GOLD;
      g.lineWidth = 2;
      g.stroke();
      g.strokeStyle = '#2e9e57';
      g.lineWidth = 3;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(cx + 18, hy - 22);
      g.quadraticCurveTo(cx + 40, hy - 42, cx + 46, hy - 26);
      g.stroke();
    }
    // suit pip in the frame corner
    drawSuit(g, card.suit, fx + 16, fy + 18, 20, col);
    g.restore();
  };
  half();
  g.save();
  g.translate(W, H);
  g.rotate(Math.PI);
  half();
  g.restore();
  // painterly light: soft top-left key light and gentle falloff toward the frame edges
  const key = g.createRadialGradient(fx + fw * 0.3, fy + fh * 0.2, 5, fx + fw / 2, mid, fh * 0.75);
  key.addColorStop(0, 'rgba(255,250,230,0.28)');
  key.addColorStop(0.5, 'rgba(255,255,255,0)');
  key.addColorStop(1, 'rgba(40,20,0,0.25)');
  g.fillStyle = key;
  g.fillRect(fx, fy, fw, fh);
  g.restore();

  // divider and frame
  g.strokeStyle = col;
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(fx, mid);
  g.lineTo(fx + fw, mid);
  g.stroke();
  roundRectPath(g, fx, fy, fw, fh, 6);
  g.strokeStyle = GOLD;
  g.lineWidth = 4;
  g.stroke();
  roundRectPath(g, fx + 4, fy + 4, fw - 8, fh - 8, 4);
  g.strokeStyle = col;
  g.lineWidth = 1.2;
  g.stroke();
}

// ------------------------------------------------------------------------------- card back

const backImg = loadImage('card-back.png');
let backCanvas = null, backFromImage = false;

function getBack() {
  if (!backCanvas || (backImg.ready && !backFromImage)) {
    backFromImage = backImg.ready;
    backCanvas = backFromImage ? renderImageBack() : renderFallbackBack();
  }
  return backCanvas;
}

function renderImageBack() {
  const { c, g } = cardCanvas();
  roundRectPath(g, 1, 1, CARD_W - 2, CARD_H - 2, CARD_R);
  g.save();
  g.clip();
  // cover-fit, slightly oversized so the image's own light corners stay outside the clip
  const k = Math.max(CARD_W / backImg.width, CARD_H / backImg.height) * 1.06;
  const w = backImg.width * k, h = backImg.height * k;
  g.drawImage(backImg, (CARD_W - w) / 2, (CARD_H - h) / 2, w, h);
  g.restore();
  g.strokeStyle = 'rgba(255,240,200,0.6)';
  g.lineWidth = 2;
  g.stroke();
  return c;
}

function renderFallbackBack() {
  const { c, g } = cardCanvas();
  const W = CARD_W, H = CARD_H;
  roundRectPath(g, 1, 1, W - 2, H - 2, CARD_R);
  g.fillStyle = '#fbf7ee';
  g.fill();
  roundRectPath(g, 12, 12, W - 24, H - 24, 12);
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#8e1426');
  bg.addColorStop(1, '#5c0b18');
  g.fillStyle = bg;
  g.fill();
  g.save();
  g.clip();
  g.strokeStyle = 'rgba(255,215,140,0.28)';
  g.lineWidth = 1.5;
  for (let k = -H; k < W + H; k += 22) {
    g.beginPath();
    g.moveTo(k, 0);
    g.lineTo(k + H, H);
    g.moveTo(k, 0);
    g.lineTo(k - H, H);
    g.stroke();
  }
  g.restore();
  roundRectPath(g, 20, 20, W - 40, H - 40, 8);
  g.strokeStyle = GOLD;
  g.lineWidth = 2.5;
  g.stroke();
  g.fillStyle = '#5c0b18';
  g.beginPath();
  g.arc(W / 2, H / 2, 62, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = GOLD;
  g.lineWidth = 4;
  g.stroke();
  drawSnowflake(g, W / 2, H / 2, 46, '#ffe7a8', 4);
  for (const [x, y] of [[44, 44], [W - 44, 44], [44, H - 44], [W - 44, H - 44]]) drawSnowflake(g, x, y, 13, '#ffe7a8', 2);
  return c;
}

// Pre-blurred soft shadow, shared by all cards.
let shadowCanvas = null;
function getShadow() {
  if (shadowCanvas) return shadowCanvas;
  const pad = 40;
  shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = CARD_W + pad * 2;
  shadowCanvas.height = CARD_H + pad * 2;
  const g = shadowCanvas.getContext('2d');
  g.filter = 'blur(12px)';
  roundRectPath(g, pad, pad, CARD_W, CARD_H, CARD_R);
  g.fillStyle = 'rgba(0,0,0,0.85)';
  g.fill();
  shadowCanvas.pad = pad;
  return shadowCanvas;
}

// Draw a card centred at (x, y). card may be null when faceUp is false.
//   sx: horizontal squash (for flips)   lift: 0..1 raises the card (bigger, farther shadow)
//   glow: CSS colour for a halo         glowAlpha: halo strength
export function drawCard(ctx, card, x, y, { scale = 1, rot = 0, sx = 1, faceUp = true, shadow = true, lift = 0, glow = null, glowAlpha = 1 } = {}) {
  const s = scale * (1 + lift * 0.12);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  if (shadow) {
    const sh = getShadow(), off = 6 + lift * 26, p = sh.pad;
    ctx.save();
    ctx.globalAlpha *= 0.6 - lift * 0.2;
    ctx.translate(off, off);
    ctx.scale(s * sx, s);
    ctx.drawImage(sh, -CARD_W / 2 - p, -CARD_H / 2 - p);
    ctx.restore();
  }
  ctx.scale(s * sx, s);
  if (glow && glowAlpha > 0.01) {
    ctx.save();
    ctx.globalAlpha *= clamp(glowAlpha, 0, 1);
    ctx.shadowColor = glow;
    ctx.shadowBlur = 50 * s;
    roundRectPath(ctx, -CARD_W / 2 - 6, -CARD_H / 2 - 6, CARD_W + 12, CARD_H + 12, CARD_R + 4);
    ctx.fillStyle = glow;
    ctx.fill();
    ctx.restore();
  }
  ctx.drawImage(faceUp && card ? getFace(card) : getBack(), -CARD_W / 2, -CARD_H / 2, CARD_W, CARD_H);
  ctx.restore();
}

// ------------------------------------------------------------------------------ dark halo

// Soft dark pool drawn under UI so cards, text and buttons read on the photo backdrop.
// Centred at (x, y), w x h px (elliptical falloff), alpha = darkness in the middle.
let shadeSprite = null;
export function shade(ctx, x, y, w, h, alpha = 0.6) {
  if (!shadeSprite) {
    shadeSprite = document.createElement('canvas');
    shadeSprite.width = shadeSprite.height = 128;
    const g = shadeSprite.getContext('2d');
    const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grd.addColorStop(0, 'rgba(0,0,0,1)');
    grd.addColorStop(0.45, 'rgba(0,0,0,0.85)');
    grd.addColorStop(0.75, 'rgba(0,0,0,0.4)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
  }
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha *= clamp(alpha, 0, 1);
  ctx.drawImage(shadeSprite, x - w / 2, y - h / 2, w, h);
  ctx.restore();
}

// ------------------------------------------------------------------------------ text helper

// textBothSides, shrinking the font so each copy fits in maxW pixels.
export function fitBothSides(ctx, text, cx, cy, gap, maxW, px, { weight = 'bold', family = 'system-ui, sans-serif', color = '#fff', glow = null } = {}) {
  ctx.save();
  ctx.font = `${weight} ${px}px ${family}`;
  const w = ctx.measureText(text).width;
  ctx.restore();
  const size = w > maxW ? Math.floor((px * maxW) / w) : px;
  textBothSides(ctx, text, cx, cy, gap, { font: `${weight} ${size}px ${family}`, color, glow });
}

// --------------------------------------------------------------------------- touch buttons

// Debounced touch targets. A press fires when a touch blob appears inside a target that has
// been free of touches for a moment; holding or dragging never repeats. While `enabled` is false
// (animations), touches still disarm targets, so a hand left down can't fire afterwards.
export class TouchButtons {
  constructor(W, H) {
    this.W = W;
    this.H = H;
    this.state = new Map();
    this.cool = 0;
  }

  // targets: [{id, hit(x, y) -> bool}] in canvas px. Returns the pressed id (or null).
  update(dt, field, targets, enabled = true) {
    this.cool -= dt;
    let pressed = null;
    const touches = field.touches.map((b) => ({ x: b.x * this.W, y: b.y * this.H }));
    const hovers = field.hovers.map((b) => ({ x: b.x * this.W, y: b.y * this.H }));
    for (const t of targets) {
      let st = this.state.get(t.id);
      if (!st) this.state.set(t.id, (st = { armed: false, free: 0, glow: 0, hover: 0, at: null }));
      const hit = touches.find((p) => t.hit(p.x, p.y));
      if (hit) {
        if (st.armed && enabled && this.cool <= 0 && !pressed) {
          pressed = t.id;
          st.at = hit;
        }
        st.armed = false;
        st.free = 0;
      } else {
        st.free += dt;
        if (st.free > 0.15) st.armed = true;
      }
      const hov = !hit && hovers.some((p) => t.hit(p.x, p.y));
      st.glow += ((hit ? 1 : 0) - st.glow) * Math.min(1, dt * 12);
      st.hover += ((hov ? 1 : 0) - st.hover) * Math.min(1, dt * 8);
    }
    if (pressed) this.cool = 0.6;
    return pressed;
  }

  glow(id) { return this.state.get(id)?.glow ?? 0; }
  hover(id) { return this.state.get(id)?.hover ?? 0; }
  pressPoint(id) { return this.state.get(id)?.at; }
  reset() { this.state.clear(); this.cool = 0.4; }
}

