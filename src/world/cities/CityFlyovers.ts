
import { rectBox } from './CityGeometry';
import { pointInRect, rectOverlap } from './CityBlocks';
import type { PartBin } from './PartBin';
import type { CityPlan, Flyover } from './CityPlan';
import type { Rect } from './CityTypes';

/*
 * Elevated decks. A deck crosses over a real road at `top` metres, with pillars at both ends.
 * Cars drive beneath it. There are no ramps: the vehicle model is ground-level, so a deck is
 * scenery, not a driveable road. Each pillar stands inside a park site, never on a road.
 */

const DECK_DEPTH = 8; // deck thickness, m
const PIER = 2.6; // pillar width, m
const RAIL_H = 1.1;
const DECK_COLOUR = '#7d8590';
const PIER_COLOUR = '#a7aeb6';
const RAIL_COLOUR = '#dfe4ea';

/** Ends of a deck running along x (the deck is a thin strip at the rect's centre line). */
function ends(f: Flyover): { x: number; z: number }[] {
  const r = f.rect;
  const long = r.x1 - r.x0 >= r.z1 - r.z0;
  const zc = (r.z0 + r.z1) / 2;
  const xc = (r.x0 + r.x1) / 2;
  if (long) return [{ x: r.x0 + PIER, z: zc }, { x: r.x1 - PIER, z: zc }];
  return [{ x: xc, z: r.z0 + PIER }, { x: xc, z: r.z1 - PIER }];
}

/** Adds a deck, its railings and its pillars to the part bin (merged per chunk). */
export function buildFlyovers(plans: readonly Flyover[], bin: PartBin): void {
  for (const f of plans) {
    const r = f.rect;
    const cx = (r.x0 + r.x1) / 2;
    const cz = (r.z0 + r.z1) / 2;
    const top = f.top;
    // Deck.
    bin.add('plain', cx, cz, rectBox(r, top - DECK_DEPTH / 2, top, DECK_COLOUR));
    // Railings along both long edges (or short edges for a north-south deck).
    const long = r.x1 - r.x0 >= r.z1 - r.z0;
    const rail = 0.6;
    if (long) {
      bin.add('plain', cx, r.z0, rectBox({ x0: r.x0, x1: r.x1, z0: r.z0, z1: r.z0 + rail }, top, top + RAIL_H, RAIL_COLOUR));
      bin.add('plain', cx, r.z1, rectBox({ x0: r.x0, x1: r.x1, z0: r.z1 - rail, z1: r.z1 }, top, top + RAIL_H, RAIL_COLOUR));
    } else {
      bin.add('plain', r.x0, cz, rectBox({ x0: r.x0, x1: r.x0 + rail, z0: r.z0, z1: r.z1 }, top, top + RAIL_H, RAIL_COLOUR));
      bin.add('plain', r.x1, cz, rectBox({ x0: r.x1 - rail, x1: r.x1, z0: r.z0, z1: r.z1 }, top, top + RAIL_H, RAIL_COLOUR));
    }
    // Pillars at both ends, from the ground up to the deck.
    for (const e of ends(f)) {
      const pr = { x0: e.x - PIER / 2, x1: e.x + PIER / 2, z0: e.z - PIER / 2, z1: e.z + PIER / 2 };
      bin.add('plain', e.x, e.z, rectBox(pr, 0, top - DECK_DEPTH / 2, PIER_COLOUR));
    }
  }
}

/** Problems with a city's decks. Empty when every deck is valid. */
export function validateFlyovers(plan: CityPlan): string[] {
  const problems: string[] = [];
  for (const f of plan.flyovers) {
    const r: Rect = f.rect;
    if (f.top < 5.5) problems.push(`${f.id}: deck is lower than 5.5 m, too low for a car beneath`);
    if (!(r.x0 >= plan.bounds.x0 && r.x1 <= plan.bounds.x1 && r.z0 >= plan.bounds.z0 && r.z1 <= plan.bounds.z1)) {
      problems.push(`${f.id}: deck leaves the city bounds`);
    }
    // The deck must cross at least one road, or it is not an overpass.
    const overRoad = plan.roads.some((road) => rectOverlap(road, r));
    if (!overRoad) problems.push(`${f.id}: deck crosses no road`);
    // Pillars must stand in park sites (not on a road, not on a building).
    for (const e of ends(f)) {
      const site = plan.sites.find((s) => s.kind === 'park' && pointInRect(s.rect, e.x, e.z));
      if (!site) problems.push(`${f.id}: pillar at (${e.x.toFixed(0)}, ${e.z.toFixed(0)}) is not in a park site`);
      for (const road of plan.roads) {
        if (pointInRect(road, e.x, e.z)) problems.push(`${f.id}: pillar stands on a road`);
      }
    }
  }
  return problems;
}


