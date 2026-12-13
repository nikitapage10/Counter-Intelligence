// Mouse / touchscreen simulator - lets you try everything without a Kinect.
//   drag (left button / finger)  = touch the table
//   move without pressing        = hover
//   right-click (or long-press)  = put down / pick up a cup

export class MouseSource {
  constructor(app) {
    this.app = app;
    this.enabled = true;
    this.pointer = null; // {x, y} table-normalized, or null when off the table
    this.down = false;
    this.cups = [];
    this.cupTool = false; // when on, a tap/click places or removes a cup
    this._longPress = null;

    const el = window;
    el.addEventListener('pointerdown', (e) => this._onDown(e));
    el.addEventListener('pointermove', (e) => this._onMove(e));
    el.addEventListener('pointerup', (e) => this._onUp(e));
    el.addEventListener('pointercancel', (e) => this._onUp(e));
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  _blocked() {
    return !this.enabled || this.app.mode !== 'run';
  }

  _onDown(e) {
    if (this._blocked()) return;
    if (e.target && e.target.closest && e.target.closest('.ui, .panel')) return;
    this._onMove(e);
    if (!this.pointer) return;
    if (e.button === 2 || this.cupTool) {
      this.toggleCup(this.pointer.x, this.pointer.y);
      return;
    }
    this.down = true;
    if (e.pointerType === 'touch') {
      const p = { ...this.pointer };
      clearTimeout(this._longPress);
      this._longPress = setTimeout(() => {
        if (this.pointer && Math.hypot(this.pointer.x - p.x, this.pointer.y - p.y) < 0.02) {
          this.down = false;
          this.toggleCup(p.x, p.y);
        }
      }, 650);
    }
  }

  _onMove(e) {
    const p = this.app.screenToTable(e.clientX, e.clientY);
    this.pointer = p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1 ? p : null;
    if (e.pointerType === 'touch' && !this.down) this.pointer = this.pointer && e.buttons ? this.pointer : null;
  }

  _onUp(e) {
    this.down = false;
    clearTimeout(this._longPress);
    if (e.pointerType === 'touch') this.pointer = null;
  }

  toggleCup(x, y) {
    const cfg = this.app.config;
    const idx = this.cups.findIndex((c) => Math.hypot((c.x - x) * cfg.tableLengthMm, (c.y - y) * cfg.tableWidthMm) < 60);
    if (idx >= 0) this.cups.splice(idx, 1);
    else this.cups.push({ x, y });
  }

  update(dt, field) {
    if (!this.enabled) return;
    const cfg = this.app.config;
    const rNorm = (mm) => mm / cfg.tableLengthMm;
    for (const c of this.cups) {
      field.paintDisc(field.object, c.x, c.y, rNorm(45), 1);
      field.paintDisc(field.objHeight, c.x, c.y, rNorm(45), 120);
    }
    if (!this.pointer || this.app.mode !== 'run') return;
    const { x, y } = this.pointer;
    if (this.down) field.paintDisc(field.touch, x, y, rNorm(cfg.mouseBrushMm), 1);
    else field.paintDisc(field.hover, x, y, rNorm(cfg.mouseBrushMm * 1.6), 1);
  }
}
