import type { CityArea, DistrictId, Rect } from '../CityTypes';
import type { VehicleSpawn } from '../../../vehicle/VehicleController';
import { pointInRect, rectContains, rectOverlap, splitRoadsAndBlocks, subtractAll } from './CityBlocks';

/*
 * KING CITY project data. Everything the generators need is here, in metres:
 *   x runs east (+) / west (−), z runs south (+) / north (−). Origin: city centre.
 *
 * Road network: a 7 × 7 grid of lines every 150 m. Lines at x = 0 and z = 0 and the
 * outer ring at ±450 are wide avenues (20 m); the rest are streets (14 m). The two
 * centre lines continue past the ring to the city boundary as highway connections.
 * Two roundabouts sit on intersections; drivable lots attach to the roads.
 */

export const CITY_ID = 'king-city';
export const CITY_NAME = 'KING CITY';

/** Half-size of the city. Roads and blocks live inside ±CITY_BOUNDS. */
export const CITY_BOUNDS = 600;
export const CITY_RECT: Rect = { x0: -CITY_BOUNDS, x1: CITY_BOUNDS, z0: -CITY_BOUNDS, z1: CITY_BOUNDS };
/** Thickness of the perimeter wall that closes the city. */
export const PERIMETER_T = 6;

export const ROAD_Y = 0.02;
export const AVENUE_HW = 10;
export const STREET_HW = 7;
/** Sidewalk width around every block (the solid slab includes it). */
export const SIDEWALK_W = 2.5;
export const BLOCK_TOP = 0.16;

const GRID = [-450, -300, -150, 0, 150, 300, 450];
const RING = 450;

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

export type SiteKind = 'tower' | 'mall' | 'stadium' | 'park' | 'fuel';

/** Landmark footprint. Sits inside a block and is built by CityLandmarks. */
export interface Site {
  id: string;
  kind: SiteKind;
  name: string;
  rect: Rect;
}

const NS_NAMES: Record<number, string> = {
  '-450': 'Ring Road West',
  '-300': 'Crown Avenue',
  '-150': 'Mill Street',
  '0': 'King Avenue',
  '150': 'Market Street',
  '300': 'Liberty Avenue',
  '450': 'Ring Road East',
};
const EW_NAMES: Record<number, string> = {
  '-450': 'North Ring',
  '-300': 'Station Avenue',
  '-150': 'Bridge Street',
  '0': 'King Boulevard',
  '150': 'Foundry Road',
  '300': 'Dock Street',
  '450': 'South Ring',
};

function buildStrips(): RoadStrip[] {
  const strips: RoadStrip[] = [];
  for (const c of GRID) {
    const avenue = c % 300 === 0;
    const hw = avenue ? AVENUE_HW : STREET_HW;
    const centre = c === 0;
    strips.push({
      id: `ns-${c}`,
      name: NS_NAMES[c],
      axis: 'ns',
      c,
      hw,
      from: centre ? -CITY_BOUNDS : -RING,
      to: centre ? CITY_BOUNDS : RING,
      kind: centre ? 'highway' : avenue ? 'avenue' : 'street',
    });
  }
  for (const c of GRID) {
    const avenue = c % 300 === 0;
    const hw = avenue ? AVENUE_HW : STREET_HW;
    const centre = c === 0;
    strips.push({
      id: `ew-${c}`,
      name: EW_NAMES[c],
      axis: 'ew',
      c,
      hw,
      from: centre ? -CITY_BOUNDS : -RING,
      to: centre ? CITY_BOUNDS : RING,
      kind: centre ? 'highway' : avenue ? 'avenue' : 'street',
    });
  }
  return strips;
}

export function stripRect(s: RoadStrip): Rect {
  return s.axis === 'ns'
    ? { x0: s.c - s.hw, x1: s.c + s.hw, z0: s.from, z1: s.to }
    : { x0: s.from, x1: s.to, z0: s.c - s.hw, z1: s.c + s.hw };
}

export const STRIPS: readonly RoadStrip[] = buildStrips();

export const ROUNDABOUTS: readonly Roundabout[] = [
  { id: 'rb-market', name: 'Market Circus', x: 150, z: 150, islandR: 12, plazaHalf: 26 },
  { id: 'rb-crown', name: 'Crown Circle', x: -300, z: -150, islandR: 12, plazaHalf: 26 },
];

export function roundaboutRect(r: Roundabout): Rect {
  return { x0: r.x - r.plazaHalf, x1: r.x + r.plazaHalf, z0: r.z - r.plazaHalf, z1: r.z + r.plazaHalf };
}

/**
 * Drivable lots. Each one shares an edge with a road so the car can drive in and out.
 * Kept as road surface (with painted bays), not as solid block.
 */
export const LOTS: readonly Lot[] = [
  { id: 'lot-mall', name: 'Mall car park', rect: { x0: 170, x1: 280, z0: -196, z1: -157 } },
  { id: 'lot-fuel', name: 'Fuel forecourt', rect: { x0: -580, x1: -500, z0: -28, z1: -10 } },
];

export const SITES: readonly Site[] = [
  { id: 'site-tower', kind: 'tower', name: 'KING TOWER', rect: { x0: 30, x1: 120, z0: -120, z1: -30 } },
  { id: 'site-mall', kind: 'mall', name: 'KING MALL', rect: { x0: 170, x1: 280, z0: -285, z1: -200 } },
  { id: 'site-arena', kind: 'stadium', name: 'KING ARENA', rect: { x0: -430, x1: -320, z0: -425, z1: -325 } },
  { id: 'site-park', kind: 'park', name: 'KING PARK', rect: { x0: -135, x1: -20, z0: 165, z1: 285 } },
  { id: 'site-fuel', kind: 'fuel', name: 'KING FUEL', rect: { x0: -580, x1: -500, z0: -110, z1: -40 } },
];

/**
 * Navigation areas. First match wins, so the fallback `Outskirts` goes last.
 * Each area's district picks the building palette and building types.
 */
export const AREAS: readonly CityArea[] = [
  { id: 'downtown', name: 'Downtown', district: 'downtown', rect: { x0: -150, x1: 150, z0: -150, z1: 150 } },
  { id: 'midtown', name: 'Midtown', district: 'commercial', rect: { x0: -225, x1: 225, z0: -225, z1: 225 } },
  { id: 'entertainment', name: 'Entertainment Quarter', district: 'entertainment', rect: { x0: 150, x1: 450, z0: -450, z1: -150 } },
  { id: 'docklands', name: 'Docklands', district: 'industrial', rect: { x0: 150, x1: 450, z0: 150, z1: 450 } },
  { id: 'northgate', name: 'Northgate', district: 'commercial', rect: { x0: -450, x1: -150, z0: -450, z1: -150 } },
  { id: 'westside', name: 'Westside', district: 'residential', rect: { x0: -450, x1: -150, z0: -150, z1: 450 } },
  { id: 'uptown', name: 'Uptown', district: 'commercial', rect: { x0: -150, x1: 150, z0: -450, z1: -225 } },
  { id: 'harbourside', name: 'Harbourside', district: 'residential', rect: { x0: -150, x1: 150, z0: 225, z1: 450 } },
  { id: 'outskirts', name: 'Outskirts', district: 'outskirts', rect: CITY_RECT },
];

export const SPAWN: VehicleSpawn = { x: -75, z: 3.6, heading: Math.PI / 2 };

/** Everything the city builder needs, computed once from the data above. */
export interface CityPlan {
  strips: readonly RoadStrip[];
  roundabouts: readonly Roundabout[];
  lots: readonly Lot[];
  sites: readonly Site[];
  /** Raw road rectangles (overlapping): strips, plazas and lots. Used for markings and placement. */
  rawRoads: { rect: Rect; kind: 'strip' | 'plaza' | 'lot'; ref: string }[];
  /** Non-overlapping drivable surfaces, for the asphalt mesh and road tests. */
  roads: Rect[];
  /** Non-overlapping solid blocks (sidewalks and buildings live inside). Sites are not subtracted. */
  blocks: Rect[];
}

export function planCity(): CityPlan {
  const rawRoads: CityPlan['rawRoads'] = [];
  for (const s of STRIPS) rawRoads.push({ rect: stripRect(s), kind: 'strip', ref: s.id });
  for (const r of ROUNDABOUTS) rawRoads.push({ rect: roundaboutRect(r), kind: 'plaza', ref: r.id });
  for (const l of LOTS) rawRoads.push({ rect: l.rect, kind: 'lot', ref: l.id });
  const { roads, blocks } = splitRoadsAndBlocks(
    rawRoads.map((r) => r.rect),
    CITY_RECT,
  );
  return { strips: STRIPS, roundabouts: ROUNDABOUTS, lots: LOTS, sites: SITES, rawRoads, roads, blocks };
}

/** Navigation area containing (x, z), or null outside the city. */
export function areaAt(x: number, z: number): CityArea | null {
  for (const a of AREAS) if (pointInRect(a.rect, x, z)) return a;
  return null;
}

/**
 * Structural checks used by the tests and by the build in development. Returns a list
 * of human-readable problems; an empty list means the layout is consistent.
 */
export function validateLayout(plan: CityPlan): string[] {
  const problems: string[] = [];

  // 1. Sites sit inside exactly one block and never on a road.
  for (const s of plan.sites) {
    const inBlock = plan.blocks.filter((b) => rectContains(b, s.rect));
    if (inBlock.length !== 1) problems.push(`site ${s.id} must sit inside one block (found ${inBlock.length})`);
    for (const r of plan.roads) if (rectOverlap(r, s.rect)) problems.push(`site ${s.id} overlaps a road`);
  }

  // 2. Every lot touches a road on at least one edge (so the car can enter it).
  for (const l of plan.lots) {
    const touches = plan.strips.some((s) => {
      const r = stripRect(s);
      return rectTouches(r, l.rect);
    });
    if (!touches) problems.push(`lot ${l.id} does not touch a road`);
  }

  // 3. The road network is one connected piece (all roads reachable from the spawn road).
  const rects = plan.rawRoads.map((r) => r.rect);
  const seen = new Set<number>();
  const start = rects.findIndex((r) => pointInRect(r, SPAWN.x, SPAWN.z));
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
  const area = (r: Rect): number => (r.x1 - r.x0) * (r.z1 - r.z0);
  const total = area(CITY_RECT);
  const covered = plan.roads.reduce((a, r) => a + area(r), 0) + plan.blocks.reduce((a, r) => a + area(r), 0);
  if (Math.abs(covered - total) > 1) problems.push(`roads + blocks cover ${covered.toFixed(0)} m², expected ${total}`);

  return problems;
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

export function districtAt(x: number, z: number): DistrictId {
  return areaAt(x, z)?.district ?? 'outskirts';
}
