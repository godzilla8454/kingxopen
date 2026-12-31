import * as THREE from 'three';
import type { ResourceTracker } from '../core/ResourceTracker';
import { mulberry32, type Random } from '../core/random';

/*
 * All textures are generated on canvas at startup: no image downloads, tiny memory
 * footprint, and they work offline. Swap for real photo textures later via the asset
 * pipeline without touching scene code.
 */

function makeCanvas(size: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  return c;
}

function speckle(
  ctx: CanvasRenderingContext2D,
  size: number,
  rnd: Random,
  colors: readonly string[],
  count: number,
  minPx: number,
  maxPx: number,
): void {
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = colors[Math.floor(rnd() * colors.length)];
    const s = minPx + rnd() * (maxPx - minPx);
    ctx.fillRect(rnd() * size, rnd() * size, s, s);
  }
}

function toTexture(canvas: HTMLCanvasElement, aniso: number, tracker: ResourceTracker): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = aniso;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  return tracker.track(tex);
}

export function createAsphaltTexture(tracker: ResourceTracker, aniso: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = makeCanvas(size);
  const ctx = canvas.getContext('2d')!;
  const rnd = mulberry32(7);
  ctx.fillStyle = '#4a4d52';
  ctx.fillRect(0, 0, size, size);
  speckle(ctx, size, rnd, ['#3a3c40', '#55585d', '#5f6267', '#43464b'], 2600, 1, 2.5);
  return toTexture(canvas, aniso, tracker);
}

export function createGrassTexture(tracker: ResourceTracker, aniso: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = makeCanvas(size);
  const ctx = canvas.getContext('2d')!;
  const rnd = mulberry32(11);
  ctx.fillStyle = '#4f7a3a';
  ctx.fillRect(0, 0, size, size);
  speckle(ctx, size, rnd, ['#5d8c44', '#3f6a30', '#6b9a4f', '#587d3a', '#7a8f48'], 4500, 1, 3);
  return toTexture(canvas, aniso, tracker);
}

/**
 * Facade texture: one tile = 8 m × 8 m with 4 window columns and 4 storeys.
 * Buildings map UVs in world units, so windows keep a real-world size regardless
 * of building dimensions.
 */
export function createFacadeTexture(tracker: ResourceTracker, aniso: number): THREE.CanvasTexture {
  const size = 128;
  const canvas = makeCanvas(size);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f2efe9';
  ctx.fillRect(0, 0, size, size);
  const cell = size / 4;
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) {
      const x = col * cell + 7;
      const y = row * cell + 6;
      ctx.fillStyle = '#2a3847';
      ctx.fillRect(x, y, cell - 14, cell - 12);
      ctx.fillStyle = '#58697a';
      ctx.fillRect(x, y, cell - 14, 3);
      ctx.fillStyle = '#d8d3ca';
      ctx.fillRect(x - 2, y + cell - 12, cell - 10, 2);
    }
  }
  return toTexture(canvas, aniso, tracker);
}
