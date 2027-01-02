import type { GroundBox } from '../vehicle/WorldColliders';

/**
 * Camera occlusion: how far along the segment from `from` to `to` the view is
 * first blocked by a building or parked car. Returns 1 when the path is clear,
 * otherwise the fraction (0 … 1) of the way to the first hit.
 *
 * Obstacles are axis-aligned boxes from y = 0 up to `top` (or unlimited when `top`
 * is omitted). A low parked car therefore does not block a camera that is high
 * enough to see over it. Uses the slab method, which is cheap enough to run every frame.
 */
export function occlusionFraction(
  from: { x: number; y: number; z: number },
  to: { x: number; y: number; z: number },
  boxes: readonly GroundBox[],
): number {
  const minX0 = Math.min(from.x, to.x);
  const maxX0 = Math.max(from.x, to.x);
  const minZ0 = Math.min(from.z, to.z);
  const maxZ0 = Math.max(from.z, to.z);
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;

  let nearest = 1;
  for (const b of boxes) {
    // Cheap reject: the segment's XZ bounds must overlap the box.
    if (b.maxX < minX0 || b.minX > maxX0 || b.maxZ < minZ0 || b.minZ > maxZ0) continue;
    const top = b.top ?? Number.POSITIVE_INFINITY;
    const t = slabEntry(from.x, dx, b.minX, b.maxX, from.y, dy, 0, top, from.z, dz, b.minZ, b.maxZ, nearest);
    if (t !== null && t < nearest) nearest = t;
  }
  return Math.max(0, nearest);
}

/**
 * Entry parameter of the segment into the box, or null when it misses or enters after `limit`.
 * Inputs are split per axis: (origin, delta, min, max) for x, y, z.
 */
function slabEntry(
  ox: number, dx: number, minX: number, maxX: number,
  oy: number, dy: number, minY: number, maxY: number,
  oz: number, dz: number, minZ: number, maxZ: number,
  limit: number,
): number | null {
  let tMin = 0;
  let tMax = limit;
  const axes: Array<[number, number, number, number]> = [
    [ox, dx, minX, maxX],
    [oy, dy, minY, maxY],
    [oz, dz, minZ, maxZ],
  ];
  for (const [o, d, lo, hi] of axes) {
    if (Math.abs(d) < 1e-9) {
      if (o < lo || o > hi) return null;
      continue;
    }
    let t1 = (lo - o) / d;
    let t2 = (hi - o) / d;
    if (t1 > t2) [t1, t2] = [t2, t1];
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return null;
  }
  return tMin;
}
