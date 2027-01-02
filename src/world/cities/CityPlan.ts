import type { VehicleSpawn } from '../../vehicle/VehicleController';
import { pointInRect, rectContains, rectOverlap, splitRoadsAndBlocks, subtractAll } from './CityBlocks';
import type { CityArea, DistrictId, Rect } from './CityTypes';

/*
 * Shared city plan: the data every city provides, and the checks that apply to all of them.
 * Coordinates are world metres: x runs east (+) / west (−), z runs south (+) / north (−).
 * Each city sits in its own part of the world, so cities never overlap.
 */

export const ROAD_Y = 0.02;
/** Sidewalk width around every block (the solid slab includes it). */
export const SIDEWALK_W = 2.5;
export const BLOCK_TOP = 0.16;

export type StripAxis = 'ns' | 'ew';

/** A straight road. 'ns' runs along z at x = c; 'ew' runs along x at z = c. */
export interface RoadStrip {
  id: string;
  name: string;
  axis: StripAxis;
  c: number;
  hw: number;
  from: number;
  to: number;
  kind: 'avenue' | 'street' | 'highway';
}

export interface Roundabout {
  id: string;
  name: string;
  x: number;
  z: number;
  /** Radius of the central island (solid). */
  islandR: number;
  /** Half-size of the square plaza that carries the circulating road. */
  plazaHalf: number;
}

export interface Lot {
  id: string;
  name: string;
  rect: Rect;
}

export type SiteKind =
  | 'tower'
  | 'mall'
  | 'stadium'
  | 'park'
  | 'fuel'
  | 'spire'
  | 'hotel'
  | 'complex';

/** Landmark footprint. Sits inside a block and is built by a site builder. */
export interface Site {
  id: string;
  kind: SiteKind;
  name: string;
  rect: Rect;
}

/** A road leaving the city. Future highway connections start here. */
export interface HighwayExit {
  id: string;
  name: string;
  x: number;
  z: number;
  /** Unit vector pointing out of the city. */
  dirX: number;
  dirZ: number;
}

/** Real water (the sea). Built into the 3D world and drawn on the map. */
export interface WaterArea {
  id: string;
  name: string;
  colour: string;
  rect: Rect;
}

/**
 * An elevated deck over a road. Visual only: it has no ramps, and vehicles pass beneath it,
 * because the vehicle model is ground-level. Its two ends stand in park sites, never on a road.
 */
export interface Flyover {
  id: string;
  name: string;
  rect: Rect;
  /** Underside height above the road surface, metres. */
  top: number;
}

export interface CityInput {
  id: string;
  name: string;
  bounds: Rect;
  strips: readonly RoadStrip[];
  roundabouts: readonly Roundabout[];
  lots: readonly Lot[];
  sites: readonly Site[];
  areas: readonly CityArea[];
  spawn: VehicleSpawn;
  water?: readonly WaterArea[];
  flyovers?: readonly Flyover[];
}

/** Everything a city builder needs, computed once from the input. */
export interface CityPlan extends CityInput {
  water: readonly WaterArea[];
  flyovers: readonly Flyover[];
  /** Raw road rectangles (overlapping): strips, plazas and lots. Used for markings and placement. */
  rawRoads: { rect: Rect; kind: 'strip' | 'plaza' | 'lot'; ref: string }[];
  /** Non-overlapping drivable surfaces, for the asphalt mesh and road tests. */
  roads: Rect[];
  /** Non-overlapping solid blocks (sidewalks and buildings live inside). */
  blocks: Rect[];
  exits: readonly HighwayExit[];
  districtOf(x: number, z: number): DistrictId;
  areaAt(x: number, z: number): CityArea | null;
}

export function stripRect(s: RoadStrip): Rect {
  return s.axis === 'ns'
    ? { x0: s.c - s.hw, x1: s.c + s.hw, z0: s.from, z1: s.to }
    : { x0: s.from, x1: s.to, z0: s.c - s.hw, z1: s.c + s.hw };
}

export function roundaboutRect(r: Roundabout): Rect {
  return { x0: r.x - r.plazaHalf, x1: r.x + r.plazaHalf, z0: r.z - r.plazaHalf, z1: r.z + r.plazaHalf };
}

/** Navigation area containing (x, z) from an ordered list (first match wins). */
export function areaIn(areas: readonly CityArea[], x: number, z: number): CityArea | null {
  for (const a of areas) if (pointInRect(a.rect, x, z)) return a;
  return null;
}

/** Roads that run to the city boundary become highway exits, one per end. */
function exitsOf(strips: readonly RoadStrip[], bounds: Rect): HighwayExit[] {
  const out: HighwayExit[] = [];
  for (const s of strips) {
    if (s.axis === 'ns') {
      if (s.from <= bounds.z0 + 1e-6) out.push({ id: `${s.id}-n`, name: s.name, x: s.c, z: bounds.z0, dirX: 0, dirZ: -1 });
      if (s.to >= bounds.z1 - 1e-6) out.push({ id: `${s.id}-s`, name: s.name, x: s.c, z: bounds.z1, dirX: 0, dirZ: 1 });
    } else {
      if (s.from <= bounds.x0 + 1e-6) out.push({ id: `${s.id}-w`, name: s.name, x: bounds.x0, z: s.c, dirX: -1, dirZ: 0 });
      if (s.to >= bounds.x1 - 1e-6) out.push({ id: `${s.id}-e`, name: s.name, x: bounds.x1, z: s.c, dirX: 1, dirZ: 0 });
    }
  }
  return out;
}

/** Turns city data into the derived geometry (road pieces, blocks, exits). */
export function assemblePlan(input: CityInput): CityPlan {
  const rawRoads: CityPlan['rawRoads'] = [];
  for (const s of input.strips) rawRoads.push({ rect: stripRect(s), kind: 'strip', ref: s.id });
  for (const r of input.roundabouts) rawRoads.push({ rect: roundaboutRect(r), kind: 'plaza', ref: r.id });
  for (const l of input.lots) rawRoads.push({ rect: l.rect, kind: 'lot', ref: l.id });
  const { roads, blocks } = splitRoadsAndBlocks(
    rawRoads.map((r) => r.rect),
    input.bounds,
  );
  const exits = exitsOf(input.strips, input.bounds);
  return {
    ...input,
    water: input.water ?? [],
    flyovers: input.flyovers ?? [],
    rawRoads,
    roads,
    blocks,
    exits,
    districtOf: (x, z) => areaIn(input.areas, x, z)?.district ?? 'outskirts',
    areaAt: (x, z) => areaIn(input.areas, x, z),
  };
}

/** Two rectangles share an edge or overlap (within a small tolerance). */
export function rectTouches(a: Rect, b: Rect, eps = 0.05): boolean {
  const xOverlap = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const zOverlap = Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0);
  return xOverlap >= -eps && zOverlap >= -eps;
}

/** Block rectangles with the landmark sites cut out: where ordinary buildings go. */
export function parcelRects(plan: CityPlan): { block: Rect; parts: Rect[] }[] {
  return plan.blocks.map((block) => ({
    block,
    parts: subtractAll(
      block,
      plan.sites.filter((s) => rectOverlap(block, s.rect)).map((s) => s.rect),
    ),
  }));
}

/**
 * Structural checks. Returns a list of human-readable problems; an empty list means the
 * layout is consistent. Used by the tests and logged at start-up when something is wrong.
 */
export function validateLayout(plan: CityPlan): string[] {
  const problems: string[] = [];
  const area = (r: Rect): number => (r.x1 - r.x0) * (r.z1 - r.z0);

  // 1. Sites sit inside exactly one block and never on a road.
  for (const s of plan.sites) {
    const inBlock = plan.blocks.filter((b) => rectContains(b, s.rect));
    if (inBlock.length !== 1) problems.push(`site ${s.id} must sit inside one block (found ${inBlock.length})`);
    for (const r of plan.roads) if (rectOverlap(r, s.rect)) problems.push(`site ${s.id} overlaps a road`);
  }

  // 2. Every lot touches a road (so the car can enter it).
  for (const l of plan.lots) {
    const touches = plan.rawRoads.some((r) => rectTouches(r.rect, l.rect));
    if (!touches) problems.push(`lot ${l.id} does not touch a road`);
  }

  // 3. The road network is one connected piece, reachable from the spawn.
  const rects = plan.rawRoads.map((r) => r.rect);
  const seen = new Set<number>();
  const start = rects.findIndex((r) => pointInRect(r, plan.spawn.x, plan.spawn.z));
  if (start < 0) problems.push('spawn point is not on a road');
  const stack = start >= 0 ? [start] : [];
  while (stack.length) {
    const i = stack.pop()!;
    if (seen.has(i)) continue;
    seen.add(i);
    rects.forEach((r, j) => {
      if (!seen.has(j) && rectTouches(rects[i], r)) stack.push(j);
    });
  }
  rects.forEach((_, j) => {
    if (!seen.has(j)) problems.push(`road piece ${plan.rawRoads[j].ref} is disconnected`);
  });

  // 4. Blocks and roads partition the city (no overlaps, full coverage).
  const total = area(plan.bounds);
  const covered = plan.roads.reduce((a, r) => a + area(r), 0) + plan.blocks.reduce((a, r) => a + area(r), 0);
  if (Math.abs(covered - total) > 1) problems.push(`roads + blocks cover ${covered.toFixed(0)} m², expected ${total}`);

  // 5. Every site lies inside the city, and the spawn is not inside a block.
  for (const s of plan.sites) {
    if (!rectContains(plan.bounds, s.rect)) problems.push(`site ${s.id} is outside the city bounds`);
  }
  if (plan.blocks.some((b) => pointInRect(b, plan.spawn.x, plan.spawn.z))) {
    problems.push('spawn point is inside a block');
  }

  return problems;
}
