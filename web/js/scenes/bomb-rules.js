// Bomb Defusal: bomb generation and the rule book the game checks answers against.
// The same rules are written out for humans in web/manual.html (tables there are generated from
// the data below and tools/test-bomb.js checks the two agree by solving bombs from the manual).
//
// A bomb is fully determined by its serial (e.g. "SNOW-4K7") and the difficulty.

export const WORDS = ['SNOW', 'HOLLY', 'FROST', 'TINSEL', 'ELF', 'STAR', 'PINE', 'COCOA', 'SLEIGH', 'NOEL', 'MINT', 'GLOW'];
export const RIBBONS = { RED: '#e8283c', GREEN: '#1fae4b', GOLD: '#f2b632', SILVER: '#c9d3dc' };

// Tinsel Wires
export const WIRE_COLORS = { RED: '#ff3344', GREEN: '#33dd66', GOLD: '#ffc933', BLUE: '#3d8bff', WHITE: '#f4f6ff', PURPLE: '#b25cff' };
export const WIRE_VALUES = { RED: 1, GREEN: 2, GOLD: 3, BLUE: 4, WHITE: 5, PURPLE: 6 };

// Ornament Keypad: 12 symbols drawn in a 100x100 box. value[0] = warm ribbon (RED/GOLD), value[1] = cool ribbon (GREEN/SILVER).
export const SYMBOLS = [
  { id: 'STAR', v: [7, 3], fill: 'M50 6 L61 38 L95 38 L67 58 L78 92 L50 71 L22 92 L33 58 L5 38 L39 38 Z' },
  { id: 'SNOWFLAKE', v: [2, 11], stroke: 'M50 8 V92 M14 29 L86 71 M14 71 L86 29 M40 14 L50 24 L60 14 M40 86 L50 76 L60 86 M18 44 L27 38 L22 27 M82 56 L73 62 L78 73 M18 56 L27 62 L22 73 M82 44 L73 38 L78 27' },
  { id: 'BELL', v: [10, 6], fill: 'M50 10 C62 10 70 20 70 34 L72 60 C74 68 82 72 86 76 L14 76 C18 72 26 68 28 60 L30 34 C30 20 38 10 50 10 Z M41 80 A9 9 0 0 0 59 80 Z' },
  { id: 'HOLLY', v: [4, 9], fill: 'M50 50 C40 28 20 24 6 32 C14 38 12 46 20 48 C14 54 20 60 28 58 C30 66 40 64 50 50 Z M50 50 C60 28 80 24 94 32 C86 38 88 46 80 48 C86 54 80 60 72 58 C70 66 60 64 50 50 Z M41 64 A9 9 0 1 0 59 64 A9 9 0 1 0 41 64 Z M29 78 A8 8 0 1 0 45 78 A8 8 0 1 0 29 78 Z M55 78 A8 8 0 1 0 71 78 A8 8 0 1 0 55 78 Z' },
  { id: 'CANDY CANE', v: [12, 1], stroke: 'M62 92 L62 34 C62 12 32 12 32 34 L32 42' },
  { id: 'TREE', v: [1, 8], fill: 'M50 6 L72 36 L62 36 L82 62 L68 62 L90 86 L10 86 L32 62 L18 62 L38 36 L28 36 Z M43 86 L57 86 L57 97 L43 97 Z' },
  { id: 'STOCKING', v: [9, 12], fill: 'M34 24 L64 24 L64 56 C64 60 66 62 70 64 L84 70 C94 74 92 92 80 92 L44 92 C34 92 30 84 30 76 L34 56 Z M28 6 L70 6 L70 20 L28 20 Z' },
  { id: 'MITTEN', v: [5, 2], fill: 'M32 78 L32 50 C32 22 44 10 58 10 C72 10 78 24 78 44 L78 78 Z M32 58 C20 54 12 44 16 36 C20 30 28 34 34 42 Z M28 82 L82 82 L82 96 L28 96 Z' },
  { id: 'PRESENT', v: [11, 4], fill: 'M14 42 L86 42 L86 92 L14 92 Z M10 28 L90 28 L90 38 L10 38 Z M48 26 C40 8 20 10 30 26 Z M52 26 C60 8 80 10 70 26 Z', evenodd: false },
  { id: 'CANDLE', v: [3, 10], fill: 'M38 38 L62 38 L62 94 L38 94 Z M50 6 C59 17 61 25 50 31 C39 25 41 17 50 6 Z' },
  { id: 'MOON', v: [8, 5], fill: 'M62 8 A42 42 0 1 0 94 68 A34 34 0 1 1 62 8 Z' },
  { id: 'SNOWMAN', v: [6, 7], fill: 'M36 30 A14 14 0 1 0 64 30 A14 14 0 1 0 36 30 Z M28 70 A22 22 0 1 0 72 70 A22 22 0 1 0 28 70 Z' },
];
export const symbolById = (id) => SYMBOLS.find((s) => s.id === id);

// Fairy Lights: flashed colour -> colour to press, by number of bells (3 means 3 or more).
export const LIGHT_COLORS = { RED: '#ff3b3b', GREEN: '#2fe86a', BLUE: '#3f8cff', GOLD: '#ffcc33' };
export const LIGHT_MAP = [
  { RED: 'BLUE', GREEN: 'GOLD', BLUE: 'RED', GOLD: 'GREEN' },
  { RED: 'GREEN', GREEN: 'RED', BLUE: 'GOLD', GOLD: 'BLUE' },
  { RED: 'GOLD', GREEN: 'BLUE', BLUE: 'GREEN', GOLD: 'RED' },
  { RED: 'GREEN', GREEN: 'BLUE', BLUE: 'GOLD', GOLD: 'RED' },
];
export const LIGHT_STAGES = [2, 3, 4]; // flashes shown in stage 1, 2, 3

export const MODULES = ['wires', 'keypad', 'lights', 'dial'];
export const MODULE_NAMES = { wires: 'Tinsel Wires', keypad: 'Ornament Keypad', lights: 'Fairy Lights', dial: 'Frosted Dial' };

// ---------------------------------------------------------------------------- generation
function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const LETTERS = 'ABCDEFGHJKLMNPRSTVWXYZ'; // no I / O / Q / U: they read like digits or each other

export function randomSerial(r = Math.random) {
  const pick = (s) => s[Math.floor(r() * s.length)];
  return `${pick(WORDS)}-${Math.floor(r() * 10)}${pick(LETTERS)}${Math.floor(r() * 10)}`;
}

export function serialDigits(serial) {
  const d = serial.split('-')[1].match(/\d/g).map(Number);
  return { first: d[0], last: d[d.length - 1] };
}

export function generate(serial, difficulty = 'normal') {
  const r = rng(hashStr(serial + '|' + difficulty));
  const pick = (a) => a[Math.floor(r() * a.length)];
  const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const b = { serial, difficulty, bells: Math.floor(r() * 4), ribbon: pick(Object.keys(RIBBONS)) };
  const drop = pick(MODULES);
  b.modules = difficulty === 'easy' ? MODULES.filter((m) => m !== drop) : MODULES.slice();
  const n = 3 + Math.floor(r() * 4);
  b.wires = Array.from({ length: n }, () => pick(Object.keys(WIRE_COLORS)));
  b.keypad = shuffle(SYMBOLS.map((s) => s.id)).slice(0, 4);
  b.lights = { order: shuffle(Object.keys(LIGHT_COLORS)), seq: Array.from({ length: 4 }, () => pick(Object.keys(LIGHT_COLORS))) };
  let reading = 0;
  while (reading === 0) reading = Math.floor(r() * 46) - 20; // -20 .. 25
  b.dial = { reading, start: 1 + Math.floor(r() * 8) };
  if (b.dial.start === dialTarget(b)) b.dial.start = (b.dial.start % 8) + 1;
  return b;
}

// ---------------------------------------------------------------------------- answers
// Tinsel Wires: index (0-based) of the one wire to cut.
export function wireToCut(b) {
  const w = b.wires;
  for (let i = 1; i < w.length; i++) if (w[i] === w[i - 1]) return i;
  const sum = w.reduce((s, c) => s + WIRE_VALUES[c], 0) + serialDigits(b.serial).last;
  return sum % w.length;
}

// Ornament Keypad: the four symbols in the order to press them.
export function keypadOrder(b) {
  const col = b.ribbon === 'RED' || b.ribbon === 'GOLD' ? 0 : 1;
  return b.keypad.slice().sort((p, q) => symbolById(p).v[col] - symbolById(q).v[col]);
}

// Fairy Lights: colours to press for stage k (0-based).
export function lightAnswer(b, k) {
  const map = LIGHT_MAP[Math.min(3, b.bells)];
  return b.lights.seq.slice(0, LIGHT_STAGES[k]).map((c) => map[c]);
}

// Frosted Dial: the number (1..8) to set.
export function dialTarget(b) {
  const { first, last } = serialDigits(b.serial);
  let v = Math.abs(b.dial.reading) + 3 * b.bells;
  v += b.dial.reading < 0 ? first : -last;
  if (b.ribbon === 'SILVER') v += 4;
  while (v > 8) v -= 8;
  while (v < 1) v += 8;
  return v;
}
