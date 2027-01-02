import type { CityArea, DistrictId, Rect } from '../CityTypes';
import type { VehicleSpawn } from '../../../vehicle/VehicleController';
import {
  assemblePlan,
  type CityPlan,
  type Lot,
  type RoadStrip,
  type Roundabout,
  type Site,
} from '../CityPlan';

/*
 * KING CITY project data. Everything the generators need is here, in metres:
 *   x runs east (+) / west (−), z runs south (+) / north (−). Origin: city centre.
 *
 * Road network: a 7 × 7 grid of lines every 150 m. Lines at x = 0 and z = 0 and the
 * outer ring at ±450 are wide avenues (20 m); the rest are streets (14 m). The two
 * centre lines continue past the ring to the city boundary as highway connections.
 * Two roundabouts sit on intersections; drivable lots attach to the roads.
 */

export { ROAD_Y, SIDEWALK_W, BLOCK_TOP } from '../CityPlan';
export { validateLayout, parcelRects, rectTouches, roundaboutRect, stripRect } from '../CityPlan';
export type { CityPlan, Lot, Roundabout, RoadStrip, Site, SiteKind, StripAxis } from '../CityPlan';

export const CITY_ID = 'king-city';
export const CITY_NAME = 'KING CITY';

/** Half-size of the city. Roads and blocks live inside ±CITY_BOUNDS. */
export const CITY_BOUNDS = 600;
export const CITY_RECT: Rect = { x0: -CITY_BOUNDS, x1: CITY_BOUNDS, z0: -CITY_BOUNDS, z1: CITY_BOUNDS };

const GRID = [-450, -300, -150, 0, 150, 300, 450];
const RING = 450;
const AVENUE_HW = 10;
const STREET_HW = 7;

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
  for (const axis of ['ns', 'ew'] as const) {
    for (const c of GRID) {
      const avenue = c % 300 === 0;
      const centre = c === 0;
      strips.push({
        id: `${axis}-${c}`,
        name: (axis === 'ns' ? NS_NAMES : EW_NAMES)[c],
        axis,
        c,
        hw: avenue ? AVENUE_HW : STREET_HW,
        from: centre ? -CITY_BOUNDS : -RING,
        to: centre ? CITY_BOUNDS : RING,
        kind: centre ? 'highway' : avenue ? 'avenue' : 'street',
      });
    }
  }
  return strips;
}

export const STRIPS: readonly RoadStrip[] = buildStrips();

export const ROUNDABOUTS: readonly Roundabout[] = [
  { id: 'rb-market', name: 'Market Circus', x: 150, z: 150, islandR: 12, plazaHalf: 26 },
  { id: 'rb-crown', name: 'Crown Circle', x: -300, z: -150, islandR: 12, plazaHalf: 26 },
];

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

export const KING_PLAN_INPUT = {
  id: CITY_ID,
  name: CITY_NAME,
  bounds: CITY_RECT,
  strips: STRIPS,
  roundabouts: ROUNDABOUTS,
  lots: LOTS,
  sites: SITES,
  areas: AREAS,
  spawn: SPAWN,
};

let cached: CityPlan | null = null;
/** The KING CITY plan, computed once. */
export function planCity(): CityPlan {
  cached ??= assemblePlan(KING_PLAN_INPUT);
  return cached;
}

/** Navigation area containing (x, z), or null outside the city. */
export function areaAt(x: number, z: number): CityArea | null {
  return planCity().areaAt(x, z);
}

export function districtAt(x: number, z: number): DistrictId {
  return planCity().districtOf(x, z);
}
