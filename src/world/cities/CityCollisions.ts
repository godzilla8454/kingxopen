import { WorldColliders, type GroundBox, type GroundCircle } from '../../vehicle/WorldColliders';
import type { Rect } from './CityTypes';
import type { CityPlan } from './CityPlan';
import { cityIdOfPlan, wallGapsFor, type Side, type WallGap } from '../roads/connectionPlan';

/** Thickness of the perimeter wall, metres. */
const WALL_T = 2;
/** Height of the visible concrete barrier along the city edge. */
export const PERIMETER_WALL_H = 1.0;

/**
 * Outer barrier strips just outside a city's bounds. The roads end at the edge; these walls
 * close the map, so the car cannot drive into the open ground beyond the city. Highway
 * exits are cut at the same line, so a future connection replaces a wall section.
 */
export function perimeterWalls(b: Rect, gaps: readonly WallGap[] = []): Rect[] {
  const walls: { side: Side; rect: Rect }[] = [
    { side: 'w', rect: { x0: b.x0 - WALL_T, x1: b.x0, z0: b.z0 - WALL_T, z1: b.z1 + WALL_T } },
    { side: 'e', rect: { x0: b.x1, x1: b.x1 + WALL_T, z0: b.z0 - WALL_T, z1: b.z1 + WALL_T } },
    { side: 'n', rect: { x0: b.x0, x1: b.x1, z0: b.z0 - WALL_T, z1: b.z0 } },
    { side: 's', rect: { x0: b.x0, x1: b.x1, z0: b.z1, z1: b.z1 + WALL_T } },
  ];
  const out: Rect[] = [];
  for (const w of walls) {
    // Cut every gap that lies on this wall. The wall runs along x for n/s, along z for e/w.
    let pieces: { a0: number; a1: number }[] = [w.side === 'n' || w.side === 's'
      ? { a0: w.rect.x0, a1: w.rect.x1 }
      : { a0: w.rect.z0, a1: w.rect.z1 }];
    for (const g of gaps) {
      if (g.side !== w.side) continue;
      const next: { a0: number; a1: number }[] = [];
      for (const p of pieces) {
        const g0 = g.at - g.half;
        const g1 = g.at + g.half;
        if (g1 <= p.a0 || g0 >= p.a1) next.push(p);
        else {
          if (g0 > p.a0) next.push({ a0: p.a0, a1: g0 });
          if (g1 < p.a1) next.push({ a0: g1, a1: p.a1 });
        }
      }
      pieces = next;
    }
    for (const p of pieces) {
      if (w.side === 'n' || w.side === 's') out.push({ x0: p.a0, x1: p.a1, z0: w.rect.z0, z1: w.rect.z1 });
      else out.push({ x0: w.rect.x0, x1: w.rect.x1, z0: p.a0, z1: p.a1 });
    }
  }
  return out;
}

/**
 * Collision model for the open network. Solid blocks (sidewalks with buildings inside),
 * landmark footprints, the perimeter and roundabout islands are the only obstacles.
 * Roads are never obstacles, so every driveable road stays open.
 *
 * Each block is one solid box. The buildings and street furniture live inside the block,
 * so they never need their own collider; this keeps the per-frame cost flat.
 */
export function buildColliders(plan: CityPlan, islands: readonly GroundCircle[]): WorldColliders {
  const colliders = new WorldColliders(null, null);
  const push = (r: Rect): void => {
    colliders.boxes.push({ minX: r.x0, maxX: r.x1, minZ: r.z0, maxZ: r.z1 } satisfies GroundBox);
  };
  for (const b of plan.blocks) push(b);
  for (const s of plan.sites) push(s.rect);
  for (const w of perimeterWalls(plan.bounds, wallGapsFor(cityIdOfPlan(plan)))) push(w);
  for (const i of islands) colliders.circles.push(i);
  return colliders;
}
