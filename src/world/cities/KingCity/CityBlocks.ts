import type { Rect } from '../CityTypes';

export function rectOverlap(a: Rect, b: Rect, eps = 1e-6): boolean {
  return a.x0 < b.x1 - eps && a.x1 > b.x0 + eps && a.z0 < b.z1 - eps && a.z1 > b.z0 + eps;
}

export function rectContains(outer: Rect, inner: Rect, eps = 1e-6): boolean {
  return inner.x0 >= outer.x0 - eps && inner.x1 <= outer.x1 + eps && inner.z0 >= outer.z0 - eps && inner.z1 <= outer.z1 + eps;
}

export function pointInRect(r: Rect, x: number, z: number): boolean {
  return x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
}

export function rectArea(r: Rect): number {
  return (r.x1 - r.x0) * (r.z1 - r.z0);
}

/** Splits `a` into up to four rectangles that cover `a` minus `b`. */
export function subtractRect(a: Rect, b: Rect): Rect[] {
  if (!rectOverlap(a, b)) return [a];
  const out: Rect[] = [];
  const x0 = Math.max(a.x0, b.x0);
  const x1 = Math.min(a.x1, b.x1);
  const z0 = Math.max(a.z0, b.z0);
  const z1 = Math.min(a.z1, b.z1);
  if (z0 > a.z0) out.push({ x0: a.x0, x1: a.x1, z0: a.z0, z1: z0 });
  if (z1 < a.z1) out.push({ x0: a.x0, x1: a.x1, z0: z1, z1: a.z1 });
  if (x0 > a.x0) out.push({ x0: a.x0, x1: x0, z0, z1 });
  if (x1 < a.x1) out.push({ x0: x1, x1: a.x1, z0, z1 });
  return out;
}

export function subtractAll(a: Rect, cuts: readonly Rect[]): Rect[] {
  let parts: Rect[] = [a];
  for (const c of cuts) {
    const next: Rect[] = [];
    for (const p of parts) next.push(...subtractRect(p, c));
    parts = next;
  }
  return parts.filter((r) => r.x1 - r.x0 > 1e-3 && r.z1 - r.z0 > 1e-3);
}

/**
 * Turns a set of (possibly overlapping) road rectangles into the exact complement
 * structure: non-overlapping road rectangles, and non-overlapping solid block
 * rectangles that fill the rest of `bounds`.
 *
 * Works on a compressed grid whose lines are every road edge, so every edge in the
 * output is exact (no stair-steps), and the cell count stays in the hundreds.
 */
export function splitRoadsAndBlocks(
  roads: readonly Rect[],
  bounds: Rect,
): { roads: Rect[]; blocks: Rect[] } {
  const xsSet = new Set<number>([bounds.x0, bounds.x1]);
  const zsSet = new Set<number>([bounds.z0, bounds.z1]);
  for (const r of roads) {
    if (r.x0 > bounds.x0 && r.x0 < bounds.x1) xsSet.add(r.x0);
    if (r.x1 > bounds.x0 && r.x1 < bounds.x1) xsSet.add(r.x1);
    if (r.z0 > bounds.z0 && r.z0 < bounds.z1) zsSet.add(r.z0);
    if (r.z1 > bounds.z0 && r.z1 < bounds.z1) zsSet.add(r.z1);
  }
  const xs = [...xsSet].sort((a, b) => a - b);
  const zs = [...zsSet].sort((a, b) => a - b);
  const nx = xs.length - 1;
  const nz = zs.length - 1;

  const isRoad: boolean[][] = [];
  for (let i = 0; i < nx; i++) {
    isRoad.push([]);
    const cx = (xs[i] + xs[i + 1]) / 2;
    for (let j = 0; j < nz; j++) {
      const cz = (zs[j] + zs[j + 1]) / 2;
      isRoad[i].push(roads.some((r) => pointInRect(r, cx, cz)));
    }
  }

  return {
    roads: mergeCells(isRoad, xs, zs, true),
    blocks: mergeCells(isRoad, xs, zs, false),
  };
}

/** Greedy rectangle merge of the cells whose road flag equals `want`. */
function mergeCells(isRoad: boolean[][], xs: number[], zs: number[], want: boolean): Rect[] {
  const nx = xs.length - 1;
  const nz = zs.length - 1;
  const used: boolean[][] = isRoad.map((col) => col.map(() => false));
  const out: Rect[] = [];
  const hit = (i: number, j: number): boolean => isRoad[i][j] === want && !used[i][j];

  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz; j++) {
      if (!hit(i, j)) continue;
      let w = 1;
      while (i + w < nx && hit(i + w, j)) w++;
      let h = 1;
      grow: while (j + h < nz) {
        for (let k = 0; k < w; k++) if (!hit(i + k, j + h)) break grow;
        h++;
      }
      for (let a = 0; a < w; a++) for (let b = 0; b < h; b++) used[i + a][j + b] = true;
      out.push({ x0: xs[i], x1: xs[i + w], z0: zs[j], z1: zs[j + h] });
    }
  }
  return out;
}
