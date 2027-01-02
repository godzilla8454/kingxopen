import { WorldColliders, type GroundBox, type GroundCircle } from '../../vehicle/WorldColliders';
import type { Rect } from './CityTypes';
import type { CityPlan } from './CityPlan';

/** Thickness of the perimeter wall, metres. */
const WALL_T = 2;
/** Height of the visible concrete barrier along the city edge. */
export const PERIMETER_WALL_H = 1.0;

/**
 * Outer barrier strips just outside a city's bounds. The roads end at the edge; these walls
 * close the map, so the car cannot drive into the open ground beyond the city. Highway
 * exits are cut at the same line, so a future connection replaces a wall section.
 */
export function perimeterWalls(b: Rect): Rect[] {
  return [
    { x0: b.x0 - WALL_T, x1: b.x0, z0: b.z0 - WALL_T, z1: b.z1 + WALL_T },
    { x0: b.x1, x1: b.x1 + WALL_T, z0: b.z0 - WALL_T, z1: b.z1 + WALL_T },
    { x0: b.x0, x1: b.x1, z0: b.z0 - WALL_T, z1: b.z0 },
    { x0: b.x0, x1: b.x1, z0: b.z1, z1: b.z1 + WALL_T },
  ];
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
  for (const w of perimeterWalls(plan.bounds)) push(w);
  for (const i of islands) colliders.circles.push(i);
  return colliders;
}
