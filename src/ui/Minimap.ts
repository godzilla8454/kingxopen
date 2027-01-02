import { el } from './dom';
import { MAP_COLOURS, paintArrow, paintCity, paintConnection } from './mapPaint';
import type { CityEntry, CityLink } from '../world/cities/registry';
import { headingToArrowAngle, type View } from '../world/map/mapModel';

/*
 * Live minimap, bottom-left of the driving screen. The real geometry is painted once into
 * offscreen bitmaps (the "bakes"): one per playable city and one per open connection. Each
 * frame only moves those bitmaps so the player sits at the centre, and turns the arrow to the
 * vehicle's heading. The 3D world is never rendered again for the minimap, and nothing is
 * re-painted per frame.
 */

/** Bake resolution: canvas pixels per world metre. */
const BAKE_PX_PER_M = 0.75;
/** Metres across the minimap's diameter. */
const VIEW_M = 240;
/** Extra bake margin beyond a city boundary, metres. */
const MARGIN_M = 60;

export interface MinimapPose {
  x: number;
  z: number;
  heading: number;
}

interface Bake {
  /** World rectangle covered by the bitmap, metres. */
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  canvas: HTMLCanvasElement;
}

export class Minimap {
  readonly root: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private bakes: Bake[] = [];
  private cssSize = 0;
  private dpr = 1;
  private shown = false;
  private lastKey = '';

  constructor() {
    this.canvas = el('canvas', { class: 'minimap-canvas', 'aria-hidden': 'true' }) as HTMLCanvasElement;
    this.ctx = this.canvas.getContext('2d')!;
    this.root = el(
      'div',
      { class: 'minimap hidden', id: 'minimap', 'aria-label': 'Minimap', role: 'img' },
      this.canvas,
      el('span', { class: 'mm-north', text: 'N' }),
    );
    this.resize();
  }

  /** Bakes every playable city and every open connection. Built once; later calls are no-ops. */
  setWorld(entries: readonly CityEntry[], links: readonly CityLink[]): void {
    if (this.bakes.length) return;
    for (const e of entries) {
      if (e.status !== 'playable') continue;
      const b = e.bounds;
      this.bakes.push(
        this.bake(b.x0 - MARGIN_M, b.z0 - MARGIN_M, b.x1 + MARGIN_M, b.z1 + MARGIN_M, (ctx, v) => {
          paintCity(ctx, e.map, v, true, { labels: false, junctions: true, icons: true, exits: false });
        }, true),
      );
    }
    // Connections are painted after the cities, over their margins, and are transparent elsewhere.
    for (const l of links) {
      if (l.status !== 'open' || !l.outline) continue;
      const xs = l.outline.map((p) => p.x);
      const zs = l.outline.map((p) => p.z);
      const m = 12;
      this.bakes.push(
        this.bake(Math.min(...xs) - m, Math.min(...zs) - m, Math.max(...xs) + m, Math.max(...zs) + m, (ctx, v) => {
          paintConnection(ctx, l.outline!, v);
        }, false),
      );
    }
    this.lastKey = '';
  }

  private bake(x0: number, z0: number, x1: number, z1: number, paint: (ctx: CanvasRenderingContext2D, v: View) => void, fill: boolean): Bake {
    const w = Math.ceil((x1 - x0) * BAKE_PX_PER_M);
    const h = Math.ceil((z1 - z0) * BAKE_PX_PER_M);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    if (fill) {
      ctx.fillStyle = MAP_COLOURS.void;
      ctx.fillRect(0, 0, w, h);
    }
    const view: View = { scale: BAKE_PX_PER_M, ox: -x0 * BAKE_PX_PER_M, oy: -z0 * BAKE_PX_PER_M };
    paint(ctx, view);
    return { x0, z0, x1, z1, canvas };
  }

  show(): void {
    this.shown = true;
    this.root.classList.remove('hidden');
    this.resize();
    this.lastKey = '';
  }

  hide(): void {
    this.shown = false;
    this.root.classList.add('hidden');
  }

  /** Reads the rendered size (the CSS sets it, so phones and desktops differ). */
  private resize(): void {
    const r = this.root.getBoundingClientRect();
    const size = Math.round(r.width);
    if (!size || size === this.cssSize) return;
    this.cssSize = size;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(size * this.dpr);
    this.canvas.height = Math.round(size * this.dpr);
    this.lastKey = '';
  }

  /** Per frame: follows the vehicle. Cheap when the pose has not changed visibly. */
  update(pose: MinimapPose): void {
    if (!this.shown) return;
    const key = `${pose.x.toFixed(2)}|${pose.z.toFixed(2)}|${pose.heading.toFixed(3)}|${this.cssSize}`;
    if (key === this.lastKey) return;
    this.lastKey = key;

    const ctx = this.ctx;
    const S = this.cssSize;
    const r = S / 2;
    const pxPerM = S / VIEW_M;
    const half = VIEW_M / 2;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, S, S);

    ctx.save();
    ctx.beginPath();
    ctx.arc(r, r, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = MAP_COLOURS.void;
    ctx.fillRect(0, 0, S, S);
    // World point (x, z) is at minimap pixel r + (x − pose.x)·pxPerM. Each bake that overlaps the
    // view is drawn at its world position; the rest are skipped.
    ctx.imageSmoothingEnabled = true;
    const k = pxPerM / BAKE_PX_PER_M;
    for (const b of this.bakes) {
      if (b.x1 < pose.x - half || b.x0 > pose.x + half || b.z1 < pose.z - half || b.z0 > pose.z + half) continue;
      const dx = r - (pose.x - b.x0) * pxPerM;
      const dy = r - (pose.z - b.z0) * pxPerM;
      ctx.drawImage(b.canvas, dx, dy, b.canvas.width * k, b.canvas.height * k);
    }
    ctx.restore();

    paintArrow(ctx, r, r, headingToArrowAngle(pose.heading), S * 0.15);

    this.root.dataset.x = pose.x.toFixed(1);
    this.root.dataset.z = pose.z.toFixed(1);
    this.root.dataset.heading = ((pose.heading * 180) / Math.PI).toFixed(1);
  }
}
