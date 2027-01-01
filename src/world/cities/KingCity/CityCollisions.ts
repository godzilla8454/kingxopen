import { WorldColliders, type GroundBox, type GroundCircle } from '../../../vehicle/WorldColliders';
import type { Rect } from '../CityTypes';
import { CITY_BOUNDS, SITES, type CityPlan } from './CityLayout';

/** Thickness of the invisible-beyond-the-road perimeter wall, metres. */
const WALL_T = 2;
/** Height of the visible concrete barrier along the city edge. */
export const PERIMETER_WALL_H = 1.0;

/**
 * Outer barrier strips just outside the city rectangle. The roads end at the edge; these
 * walls close the map, so the car cannot drive into the open ground beyond the city.
 * The reserved highway connections (x = 0 and z = 0) end here as well, at the same line.
 */
export const PERIMETER_WALLS: readonly Rect[] = [
  { x0: -CITY_BOUNDS - WALL_T, x1: -CITY_BOUNDS, z0: -CITY_BOUNDS - WALL_T, z1: CITY_BOUNDS + WALL_T },
  { x0: CITY_BOUNDS, x1: CITY_BOUNDS + WALL_T, z0: -CITY_BOUNDS - WALL_T, z1: CITY_BOUNDS + WALL_T },
  { x0: -CITY_BOUNDS, x1: CITY_BOUNDS, z0: -CITY_BOUNDS - WALL_T, z1: -CITY_BOUNDS },
  { x0: -CITY_BOUNDS, x1: CITY_BOUNDS, z0: CITY_BOUNDS, z1: CITY_BOUNDS + WALL_T },
];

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
  const boxes: GroundBox[] = colliders.boxes as GroundBox[];
  const push = (r: Rect): void => {
    boxes.push({ minX: r.x0, maxX: r.x1, minZ: r.z0, maxZ: r.z1 });
  };
  for (const b of plan.blocks) push(b);
  for (const s of SITES) push(s.rect);
  for (const w of PERIMETER_WALLS) push(w);
  for (const i of islands) colliders.circles.push(i);
  return colliders;
}
