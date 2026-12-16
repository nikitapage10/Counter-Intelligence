// Settings + calibration. Saved by the bridge to %LOCALAPPDATA%\CounterIntelligence\config.json
// (so re-downloading the project keeps them) and mirrored to localStorage as a fallback.

const STORAGE_KEY = 'counter-intelligence-config';

export const DEFAULTS = {
  version: 1,
  // Physical island size (used to convert millimetres to pixels).
  tableLengthMm: 2134, // 7 ft - the long side, drawn left-to-right
  tableWidthMm: 1092, // 3 ft 7 in
  // Where the image lands on the screen/projector: four corners in screen-normalized
  // coordinates [TL, TR, BR, BL]. null = fit to the window.
  quad: null,
  // Homography mapping Kinect depth pixels -> table-normalized coordinates (0..1). null = not calibrated.
  depthToTable: null,
  // Empty-table depth image, base64 Uint16 millimetres, plus its size.
  background: null,
  backgroundWidth: 0,
  backgroundHeight: 0,
  // Sensing thresholds (millimetres above the table surface).
  touchMinMm: 10,
  touchMaxMm: 45,
  hoverMaxMm: 300,
  objectMinMm: 20,
  objectStillSec: 1.5,
  // Cup recognition (cups.js): blob mean height band and expected rim diameter. Set by the
  // setup wizard (calibrate.js, U key) from a real cup; these defaults match the old fixed values.
  cupMinMm: 50,
  cupMaxMm: 200,
  cupDiameterMm: 92,
  // Depth noise of the empty table (98th percentile, mm), measured by the wizard. Informational.
  depthNoiseMm: 0,
  // Setup wizard results/status per step (timestamps, measurements). null = never run.
  calib: null,
  // Mouse simulator.
  mouseBrushMm: 45,
  // Scenes.
  scene: 'snow',
  snowRefillSec: 12,
  // Touch FX layer over every scene (touchfx.js): finger trails, touch ripples, cup glow.
  touchFx: true,
};

// Settings shown in the tuning panel (press T).
export const TUNABLES = [
  { key: 'touchMinMm', label: 'Touch: min height (mm)', step: 1, min: 2, max: 60 },
  { key: 'touchMaxMm', label: 'Touch: max height (mm)', step: 1, min: 10, max: 120 },
  { key: 'hoverMaxMm', label: 'Hover: max height (mm)', step: 10, min: 60, max: 800 },
  { key: 'objectMinMm', label: 'Object: min height (mm)', step: 1, min: 5, max: 100 },
  { key: 'cupMinMm', label: 'Cup: min height (mm)', step: 5, min: 10, max: 200 },
  { key: 'cupMaxMm', label: 'Cup: max height (mm)', step: 5, min: 40, max: 400 },
  { key: 'cupDiameterMm', label: 'Cup: diameter (mm)', step: 2, min: 40, max: 160 },
  { key: 'objectStillSec', label: 'Object: still for (s)', step: 0.1, min: 0.3, max: 6 },
  { key: 'mouseBrushMm', label: 'Mouse brush radius (mm)', step: 5, min: 10, max: 200 },
  { key: 'snowRefillSec', label: 'Snow refill time (s)', step: 1, min: 2, max: 120 },
  { key: 'tableLengthMm', label: 'Island length (mm)', step: 10, min: 300, max: 5000 },
  { key: 'tableWidthMm', label: 'Island width (mm)', step: 10, min: 300, max: 3000 },
];

let saveTimer = null;
export let bridgeAvailable = false;

export async function loadConfig() {
  let stored = null;
  try {
    const res = await fetch('/api/config', { cache: 'no-store' });
    if (res.ok) {
      stored = await res.json();
      bridgeAvailable = true;
    }
  } catch (e) {
    /* no bridge (e.g. a static preview) */
  }
  if (!stored || Object.keys(stored).length === 0) {
    try {
      stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    } catch (e) {
      stored = null;
    }
  }
  return { ...DEFAULTS, ...(stored || {}) };
}

export function saveConfig(config, immediate = false) {
  clearTimeout(saveTimer);
  const doSave = () => {
    const json = JSON.stringify(config);
    try {
      localStorage.setItem(STORAGE_KEY, json);
    } catch (e) {
      /* quota: the background image can be large; the bridge copy still works */
    }
    if (bridgeAvailable) {
      fetch('/api/config', { method: 'PUT', body: json, headers: { 'Content-Type': 'application/json' } }).catch(() => {});
    }
  };
  if (immediate) doSave();
  else saveTimer = setTimeout(doSave, 400);
}

export function encodeUint16(arr) {
  const bytes = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
  let s = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  return btoa(s);
}

export function decodeUint16(b64) {
  const s = atob(b64);
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return new Uint16Array(bytes.buffer);
}
