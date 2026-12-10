import * as THREE from "three";

export type BubbleStyle = "crisp" | "goo";

type Bubble = {
  x: number; y: number;     // px, canvas space (y down)
  vx: number; vy: number;   // px / s
  r: number;                // target radius, px
  born: number; life: number; // ms
};

/**
 * Particle mask: circles spawn along the cursor path, spring in, then shrink away.
 * Drawn into a small 2D canvas whose red channel replaces the fluid density.
 *
 *  - crisp: hard circles, union of discs (popping bubbles)
 *  - goo:   soft radial blobs added together → the 0.5 threshold in the
 *           composite turns them into merging metaballs
 */
export class BubbleField {
  readonly canvas = document.createElement("canvas");
  readonly texture: THREE.CanvasTexture;
  private ctx: CanvasRenderingContext2D;
  private parts: Bubble[] = [];
  private scale = 0.5;
  private w = 1;
  private h = 1;
  private travelled = 0;
  private lastSpawn = 0;
  private last: { x: number; y: number } | null = null;

  constructor(width: number, height: number) {
    this.ctx = this.canvas.getContext("2d")!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.NoColorSpace;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.generateMipmaps = false;
    this.resize(width, height);
  }

  get alive() { return this.parts.length > 0; }

  resize(width: number, height: number) {
    this.w = Math.max(1, width);
    this.h = Math.max(1, height);
    this.canvas.width = Math.max(8, Math.round(this.w * this.scale));
    this.canvas.height = Math.max(8, Math.round(this.h * this.scale));
  }

  clear() {
    this.parts.length = 0;
    this.last = null;
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.texture.needsUpdate = true;
  }

  private spawn(x: number, y: number, size: number, now: number, life: number, n: number) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = Math.random() * size * 0.7;
      this.parts.push({
        x: x + Math.cos(a) * d,
        y: y + Math.sin(a) * d,
        vx: (Math.random() - 0.5) * 30,
        vy: (Math.random() - 0.5) * 30,
        r: size * (0.3 + Math.random() * 0.75),
        born: now,
        life: life * (0.55 + Math.random() * 0.7),
      });
    }
    if (this.parts.length > 500) this.parts.splice(0, this.parts.length - 500);
  }

  /** point is in UV (y up) or null when the pointer is outside. */
  step(opts: {
    now: number; dt: number;
    point: { x: number; y: number } | null;
    size: number; returnDuration: number; style: BubbleStyle;
  }) {
    const { now, dt, size, style } = opts;
    const life = Math.max(0.3, opts.returnDuration) * 1000;

    if (opts.point) {
      const x = opts.point.x * this.w, y = (1 - opts.point.y) * this.h;
      if (!this.last) {
        this.spawn(x, y, size, now, life, 4);
        this.lastSpawn = now;
      } else {
        this.travelled += Math.hypot(x - this.last.x, y - this.last.y);
        const spacing = size * 0.35;
        while (this.travelled > spacing) {
          this.travelled -= spacing;
          this.spawn(x, y, size, now, life, 1 + (Math.random() < 0.4 ? 1 : 0));
          this.lastSpawn = now;
        }
        // keep the area under a resting cursor alive
        if (now - this.lastSpawn > 110) { this.spawn(x, y, size * 0.9, now, life, 1); this.lastSpawn = now; }
      }
      this.last = { x, y };
    } else {
      this.last = null;
    }

    const c = this.ctx, s = this.scale;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalCompositeOperation = "source-over";
    c.clearRect(0, 0, this.canvas.width, this.canvas.height);
    c.setTransform(s, 0, 0, s, 0, 0);
    if (style === "goo") c.globalCompositeOperation = "lighter";
    c.fillStyle = "#f00";

    for (let i = this.parts.length - 1; i >= 0; i--) {
      const b = this.parts[i];
      const age = now - b.born;
      if (age > b.life) { this.parts.splice(i, 1); continue; }
      b.x += (b.vx * dt); b.y += (b.vy * dt);
      // spring in (overshoot), hold, ease out over the last 35%
      const g = Math.min(1, age / 240);
      const grow = 1 + 2.2 * Math.pow(g - 1, 3) + 1.2 * Math.pow(g - 1, 2); // easeOutBack
      const k = age / b.life;
      const shrink = k < 0.65 ? 1 : 1 - Math.pow((k - 0.65) / 0.35, 2);
      const r = Math.max(0, b.r * grow * shrink);
      if (r < 0.5) continue;

      if (style === "goo") {
        // linear falloff peaking at 0.8: a lone blob crosses the 0.5 threshold at ~0.65r,
        // neighbours add up and melt together without ballooning
        const R = r * 1.7;
        const grad = c.createRadialGradient(b.x, b.y, 0, b.x, b.y, R);
        grad.addColorStop(0, "rgba(255,0,0,0.8)");
        grad.addColorStop(1, "rgba(255,0,0,0)");
        c.fillStyle = grad;
        c.beginPath(); c.arc(b.x, b.y, R, 0, Math.PI * 2); c.fill();
      } else {
        c.beginPath(); c.arc(b.x, b.y, r, 0, Math.PI * 2); c.fill();
      }
    }
    this.texture.needsUpdate = true;
  }

  dispose() {
    this.texture.dispose();
  }
}
