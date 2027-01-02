import type { CityArea, Rect } from '../CityTypes';
import type { VehicleSpawn } from '../../../vehicle/VehicleController';
import { assemblePlan, type CityPlan, type Lot, type Roundabout, type RoadStrip, type Site } from '../CityPlan';

/*
 * ROYAL CITY project data, in world metres. Its centre is at x = ROYAL_OFFSET_X, so the
 * city sits east of KING CITY (whose east edge is x = 600) with a 300 m gap reserved for the
 * future bridge and highway link (Part 07). Cities never overlap.
 *
 * Road network: an irregular grid (lines at −400, −250, −120, 0, 120, 250, 400 from the
 * centre). Every line runs the full width of the city, so each one is an exit road at the
 * boundary. The z = 0 line (Royal Parkway) is the highway connection to KING CITY.
 */

export const ROYAL_CITY_ID = 'royal-city';
export const ROYAL_CITY_NAME = 'ROYAL CITY';
/** Centre of the city on the x axis. */
export const ROYAL_OFFSET_X = 1400;
/** Half-size of the city (metres). */
export const ROYAL_BOUNDS = 500;

const OX = ROYAL_OFFSET_X;
const B = ROYAL_BOUNDS;
const LINES = [-400, -250, -120, 0, 120, 250, 400];

const NS_NAMES: Record<number, string> = {
  '-400': 'Ring Boulevard West',
  '-250': 'Crown Avenue',
  '-120': 'Silk Street',
  '0': 'Central Parkway',
  '120': 'Opal Street',
  '250': 'Diamond Avenue',
  '400': 'Ring Boulevard East',
};
const EW_NAMES: Record<number, string> = {
  '-400': 'North Crescent',
  '-250': 'Sapphire Avenue',
  '-120': 'Garden Lane',
  '0': 'Royal Parkway',
  '120': 'Pearl Street',
  '250': 'Emerald Avenue',
  '400': 'South Crescent',
};

function halfWidth(c: number): number {
  if (c === 0 || Math.abs(c) === 250) return 12;
  if (Math.abs(c) === 400) return 10;
  return 7;
}

function kindOf(c: number): RoadStrip['kind'] {
  if (c === 0) return 'highway';
  return halfWidth(c) >= 10 ? 'avenue' : 'street';
}

function buildStrips(): RoadStrip[] {
  const strips: RoadStrip[] = [];
  for (const c of LINES) {
    strips.push({ id: `ns-${c}`, name: NS_NAMES[c], axis: 'ns', c: OX + c, hw: halfWidth(c), from: -B, to: B, kind: kindOf(c) });
  }
  for (const c of LINES) {
    strips.push({ id: `ew-${c}`, name: EW_NAMES[c], axis: 'ew', c, hw: halfWidth(c), from: OX - B, to: OX + B, kind: kindOf(c) });
  }
  return strips;
}

const ROUNDABOUTS: readonly Roundabout[] = [
  { id: 'rb-opal', name: 'Opal Circus', x: OX - 250, z: -250, islandR: 12, plazaHalf: 26 },
  { id: 'rb-diamond', name: 'Diamond Circus', x: OX + 250, z: 250, islandR: 12, plazaHalf: 26 },
];

const LOTS: readonly Lot[] = [];

/** Rect from x extents (relative to the city centre) and z extents. */
function rect(x0: number, x1: number, z0: number, z1: number): Rect {
  return { x0: OX + x0, x1: OX + x1, z0, z1 };
}

/** Landmarks. Each sits inside one block and never on a road (checked by validateLayout). */
const SITES: readonly Site[] = [
  { id: 'site-royal-tower', kind: 'spire', name: 'ROYAL TOWER', rect: rect(-105, -20, -105, -20) },
  { id: 'site-grand-mall', kind: 'mall', name: 'GRAND SHOPPING MALL', rect: rect(135, 225, -230, -135) },
  { id: 'site-stadium', kind: 'stadium', name: 'ROYAL CITY STADIUM', rect: rect(272, 380, -380, -272) },
  { id: 'site-central-park', kind: 'park', name: 'CENTRAL CITY PARK', rect: rect(-380, -280, -220, -135) },
  { id: 'site-luxury-hotel', kind: 'hotel', name: 'THE ROYAL HOTEL', rect: rect(-230, -135, 135, 230) },
  { id: 'site-entertainment', kind: 'complex', name: 'ROYAL ENTERTAINMENT', rect: rect(135, 215, 135, 215) },
  { id: 'site-petrol', kind: 'fuel', name: 'ROYAL PETROL', rect: rect(420, 490, -105, -20) },
];

/**
 * Navigation areas, first match wins. Each district has its own character: luxury
 * downtown, shopping, stadium and entertainment, hotels, industrial docks, residential.
 */
const AREAS: readonly CityArea[] = [
  { id: 'royal-downtown', name: 'Royal Downtown', district: 'downtown', rect: rect(-130, 130, -130, 130) },
  { id: 'grand-shopping', name: 'Grand Shopping Quarter', district: 'commercial', rect: rect(120, 260, -260, -120) },
  { id: 'stadium-quarter', name: 'Stadium Quarter', district: 'entertainment', rect: rect(260, 500, -500, -260) },
  { id: 'cultural', name: 'Cultural Quarter', district: 'entertainment', rect: rect(120, 260, 120, 260) },
  { id: 'hotel-row', name: 'Hotel Row', district: 'entertainment', rect: rect(-260, -120, 120, 260) },
  { id: 'port-works', name: 'Port Works', district: 'industrial', rect: rect(260, 500, -260, 500) },
  { id: 'garden-district', name: 'Garden District', district: 'residential', rect: rect(-500, -120, -500, -130) },
  { id: 'westgate', name: 'Westgate', district: 'residential', rect: rect(-500, -120, -120, 500) },
  { id: 'opal-gardens', name: 'Opal Gardens', district: 'residential', rect: rect(120, 260, -120, 120) },
  { id: 'outskirts', name: 'Outskirts', district: 'outskirts', rect: rect(-B, B, -B, B) },
];

/** Spawn on Royal Parkway (the z = 0 highway), heading along +x. */
export const ROYAL_SPAWN: VehicleSpawn = { x: OX - 300, z: 3.6, heading: Math.PI / 2 };

let cached: CityPlan | null = null;

/** The ROYAL CITY plan, computed once. */
export function planRoyalCity(): CityPlan {
  cached ??= assemblePlan({
    id: ROYAL_CITY_ID,
    name: ROYAL_CITY_NAME,
    bounds: { x0: OX - B, x1: OX + B, z0: -B, z1: B },
    strips: buildStrips(),
    roundabouts: ROUNDABOUTS,
    lots: LOTS,
    sites: SITES,
    areas: AREAS,
    spawn: ROYAL_SPAWN,
  });
  return cached;
}
