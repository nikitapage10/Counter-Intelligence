// Fits the table canvas onto the island in the projector image.
// The canvas is drawn "flat" (as if seen from straight above) and then warped with a CSS
// perspective transform so its four corners land on the four corners of the island.
// Fit mode (press K): drag the corners with the mouse, or Tab to pick a corner + arrow keys.

import { solveHomography, invertH, applyH, cssMatrix3d, isConvexQuad } from './math/homography.js';

const CORNER_NAMES = ['top-left', 'top-right', 'bottom-right', 'bottom-left'];

export class Warp {
  constructor(app, canvas, layers = []) {
    this.app = app;
    this.canvas = canvas;
    this.layers = [canvas, ...layers]; // every layer gets the same warp
    this.selected = 0;
    this.dragging = -1;
    this.handles = [];
    this.H = null; // canvas px -> screen px
    this.Hinv = null;

    this.handleLayer = document.createElement('div');
    this.handleLayer.className = 'warp-handles hidden';
    document.body.appendChild(this.handleLayer);
    for (let k = 0; k < 4; k++) {
      const h = document.createElement('div');
      h.className = 'warp-handle';
      h.textContent = String(k + 1);
      h.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.selected = k;
        this.dragging = k;
        h.setPointerCapture(e.pointerId);
        this.refreshHandles();
      });
      h.addEventListener('pointermove', (e) => {
        if (this.dragging !== k) return;
        this.moveCorner(k, e.clientX / window.innerWidth, e.clientY / window.innerHeight);
      });
      h.addEventListener('pointerup', () => {
        this.dragging = -1;
        this.app.saveConfig();
      });
      this.handleLayer.appendChild(h);
      this.handles.push(h);
    }
    window.addEventListener('resize', () => this.apply());
  }

  defaultQuad() {
    const W = window.innerWidth, H = window.innerHeight;
    const aspect = this.canvas.width / this.canvas.height;
    let w = W * 0.96, h = w / aspect;
    if (h > H * 0.96) { h = H * 0.96; w = h * aspect; }
    const x0 = (W - w) / 2 / W, y0 = (H - h) / 2 / H, x1 = 1 - x0, y1 = 1 - y0;
    return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  }

  get quad() {
    return this.app.config.quad || this.defaultQuad();
  }

  moveCorner(k, nx, ny) {
    const q = this.quad.map((p) => [...p]);
    q[k] = [Math.max(-0.5, Math.min(1.5, nx)), Math.max(-0.5, Math.min(1.5, ny))];
    if (!isConvexQuad(q)) return;
    this.app.config.quad = q;
    this.apply();
  }

  nudge(dx, dy) {
    const [x, y] = this.quad[this.selected];
    this.moveCorner(this.selected, x + dx / window.innerWidth, y + dy / window.innerHeight);
    this.app.saveConfig();
  }

  reset() {
    this.app.config.quad = null;
    this.apply();
    this.app.saveConfig();
  }

  apply() {
    const W = window.innerWidth, Hs = window.innerHeight;
    const cw = this.canvas.width, ch = this.canvas.height;
    const dst = this.quad.map(([x, y]) => [x * W, y * Hs]);
    const H = solveHomography([[0, 0], [cw, 0], [cw, ch], [0, ch]], dst);
    if (!H) return;
    this.H = H;
    this.Hinv = invertH(H);
    for (const el of this.layers) {
      el.style.width = cw + 'px';
      el.style.height = ch + 'px';
      el.style.transform = cssMatrix3d(H);
    }
    this.refreshHandles();
  }

  refreshHandles() {
    const W = window.innerWidth, Hs = window.innerHeight;
    this.quad.forEach(([x, y], k) => {
      const h = this.handles[k];
      h.style.left = x * W + 'px';
      h.style.top = y * Hs + 'px';
      h.classList.toggle('selected', k === this.selected);
    });
  }

  setVisible(on) {
    this.handleLayer.classList.toggle('hidden', !on);
    this.refreshHandles();
  }

  // Screen (client) px -> table-normalized coords.
  screenToTable(cx, cy) {
    if (!this.Hinv) return { x: -1, y: -1 };
    const [x, y] = applyH(this.Hinv, cx, cy);
    return { x: x / this.canvas.width, y: y / this.canvas.height };
  }

  selectedName() {
    return CORNER_NAMES[this.selected];
  }

  // Draw an alignment grid on the table canvas.
  drawGrid(ctx, W, H) {
    ctx.save();
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(120,200,255,0.55)';
    ctx.lineWidth = 2;
    for (let k = 1; k < 10; k++) {
      ctx.beginPath();
      ctx.moveTo((W * k) / 10, 0);
      ctx.lineTo((W * k) / 10, H);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, (H * k) / 10);
      ctx.lineTo(W, (H * k) / 10);
      ctx.stroke();
    }
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, W - 10, H - 10);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 54px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('FIT TO ISLAND', W / 2, H / 2 - 60);
    ctx.font = '32px system-ui, sans-serif';
    ctx.fillText('Drag the numbered corners so the white border matches the island edges.', W / 2, H / 2 + 10);
    ctx.fillText(`Tab = next corner (now: ${this.selectedName()})  ·  arrows = nudge  ·  0 = reset  ·  K or Esc = done`, W / 2, H / 2 + 60);
    const labels = ['1', '2', '3', '4'];
    const pos = [[60, 60], [W - 60, 60], [W - 60, H - 60], [60, H - 60]];
    ctx.font = 'bold 64px system-ui, sans-serif';
    pos.forEach(([x, y], k) => {
      ctx.fillStyle = k === this.selected ? '#ffd54a' : '#fff';
      ctx.fillText(labels[k], x, y);
    });
    ctx.restore();
  }
}
