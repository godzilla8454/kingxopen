import type { VehicleSpawn } from '../../../vehicle/VehicleController';
import { assemblePlan, type CityPlan, type Flyover, type Lot, type RoadStrip, type Roundabout, type Site } from '../CityPlan';
import type { CityArea, Rect } from '../CityTypes';

/*
 * METRO CITY project data. Layout is written in city-local metres (origin at the city centre,
 * x east, z south) and converted to world coordinates here, so the numbers can be checked
 * against the block grid directly. World centre: (−1400, 0). The city sits 300 m west of
 * KING CITY's west boundary, the same gap ROYAL CITY keeps to the east.
 *
 * Road network: a 9 × 9 grid every 100 m. Avenues (24 m, four lanes) sit at 0, ±200, ±400;
 * streets (16 m) at ±100, ±300. The east–west centre line is the Metro Expressway, a highway
 * that runs to both boundaries.
 */

export const CITY_ID = 'metro';
export const CITY_NAME = 'METRO CITY';
export const CENTRE = { x: -1400, z: 0 };
/** Half-size of the city, metres. */
const B = 500;
export const CITY_RECT: Rect = { x0: CENTRE.x - B, x1: CENTRE.x + B, z0: -B, z1: B };

const wx = (x: number): number => CENTRE.x + x;
const R = (x0: number, x1: number, z0: number, z1: number): Rect => ({ x0: wx(x0), x1: wx(x1), z0, z1 });

type Kind = 'avenue' | 'street' | 'highway';
const NS: [number, Kind, string][] = [
  [-400, 'avenue', 'Parkway Avenue'],
  [-300, 'street', 'Gold Street'],
  [-200, 'avenue', 'Metro Boulevard'],
  [-100, 'street', 'Mercer Street'],
  [0, 'avenue', 'Central Avenue'],
  [100, 'street', 'Union Street'],
  [200, 'avenue', 'Cross Avenue'],
  [300, 'street', 'Ferry Street'],
  [400, 'avenue', 'Ring Avenue'],
];
const EW: [number, Kind, string][] = [
  [-400, 'avenue', 'North Ring Road'],
  [-300, 'street', 'Bay Street'],
  [-200, 'avenue', 'Riverside Avenue'],
  [-100, 'street', 'Tower Street'],
  [0, 'highway', 'Metro Expressway'],
  [100, 'street', 'Market Street'],
  [200, 'avenue', 'Harbour Avenue'],
  [300, 'street', 'Depot Street'],
  [400, 'avenue', 'South Ring Road'],
];
const HW: Record<Kind, number> = { avenue: 12, street: 8, highway: 14 };

function buildStrips(): RoadStrip[] {
  const out: RoadStrip[] = [];
  for (const [c, kind, name] of NS) {
    out.push({ id: `ns-${c}`, name, axis: 'ns', c: wx(c), hw: HW[kind], from: -B, to: B, kind });
  }
  for (const [c, kind, name] of EW) {
    out.push({ id: `ew-${c}`, name, axis: 'ew', c, hw: HW[kind], from: wx(-B), to: wx(B), kind });
  }
  return out;
}

export const STRIPS: readonly RoadStrip[] = buildStrips();

export const ROUNDABOUTS: readonly Roundabout[] = [
  { id: 'rb-cross', name: 'Cross Circus', x: wx(200), z: 200, islandR: 14, plazaHalf: 30 },
];

/** Drivable lot: the petrol station's forecourt, touching Cross Avenue. */
export const LOTS: readonly Lot[] = [{ id: 'lot-petrol', name: 'Petrol forecourt', rect: R(212, 226, 28, 78) }];

/**
 * Landmarks. The two parks at ±x of the Central Avenue crossing hold the flyover's pillars.
 * Every site sits inside one block, clear of roads.
 */
export const SITES: readonly Site[] = [
  { id: 'site-sky', kind: 'tower', name: 'METRO SKY TOWER', rect: R(26, 78, -84, -22) },
  { id: 'site-mall', kind: 'mall', name: 'METRO MALL', rect: R(-82, -22, -84, -22) },
  { id: 'site-gold', kind: 'park', name: 'GOLD GARDENS', rect: R(-84, -20, 20, 84) },
  { id: 'site-union', kind: 'park', name: 'UNION GARDENS', rect: R(20, 84, 20, 84) },
  { id: 'site-central', kind: 'park', name: 'CENTRAL PARK', rect: R(-284, -220, 22, 84) },
  { id: 'site-petrol', kind: 'fuel', name: 'METRO PETROL', rect: R(226, 276, 28, 78) },
];

/** Elevated deck over Central Avenue, between Gold and Union Gardens. Visual only. */
export const FLYOVERS: readonly Flyover[] = [
  { id: 'fly-central', name: 'Central Flyover', rect: R(-60, 60, 46, 54), top: 7 },
];

/** Districts: first match wins, so the Outskirts fallback goes last. */
export const AREAS: readonly CityArea[] = [
  { id: 'financial', name: 'Financial District', district: 'downtown', rect: R(-120, 120, -120, 120) },
  { id: 'midtown', name: 'Midtown', district: 'commercial', rect: R(-260, 260, -260, 260) },
  { id: 'theatre', name: 'Theatre Row', district: 'entertainment', rect: R(200, 500, -500, -260) },
  { id: 'rail', name: 'Rail Yards', district: 'industrial', rect: R(-500, -260, 260, 500) },
  { id: 'westfield', name: 'Westfield Heights', district: 'residential', rect: R(-500, -260, -260, 260) },
  { id: 'eastgate', name: 'Eastgate', district: 'residential', rect: R(260, 500, -260, 260) },
  { id: 'southbank', name: 'Southbank', district: 'residential', rect: R(-260, 260, 260, 500) },
  { id: 'outskirts', name: 'Outskirts', district: 'outskirts', rect: CITY_RECT },
];

/** On the Metro Expressway, heading east, inside the highway's lanes. */
export const SPAWN: VehicleSpawn = { x: wx(-200), z: 3.6, heading: Math.PI / 2 };

export const METRO_PLAN_INPUT = {
  id: CITY_ID,
  name: CITY_NAME,
  bounds: CITY_RECT,
  strips: STRIPS,
  roundabouts: ROUNDABOUTS,
  lots: LOTS,
  sites: SITES,
  areas: AREAS,
  spawn: SPAWN,
  flyovers: FLYOVERS,
};

let cached: CityPlan | null = null;
/** The METRO CITY plan, computed once. */
export function planMetroCity(): CityPlan {
  cached ??= assemblePlan(METRO_PLAN_INPUT);
  return cached;
}
