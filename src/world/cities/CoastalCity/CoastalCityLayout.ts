import type { VehicleSpawn } from '../../../vehicle/VehicleController';
import { assemblePlan, type CityPlan, type Lot, type RoadStrip, type Roundabout, type Site, type WaterArea } from '../CityPlan';
import type { CityArea, Rect } from '../CityTypes';

/*
 * COASTAL CITY project data. Layout is written in city-local metres (origin at the city
 * centre, x east, z south) and converted to world coordinates here. World centre: (0, −1400).
 * The city sits 300 m north of KING CITY's north boundary, the same gap the other links use.
 * The sea lies beyond the city's north boundary: Marine Parade runs along the waterfront.
 *
 * Road network: Coast Highway runs north–south through the middle from Marine Parade to
 * the south boundary, where it meets KING CITY's connection point. Avenues and streets form
 * a looser grid so the waterfront blocks read as seaside streets, not a city square.
 */

export const CITY_ID = 'coastal';
export const CITY_NAME = 'COASTAL CITY';
export const CENTRE = { x: 0, z: -1400 };
const B = 500;
export const CITY_RECT: Rect = { x0: CENTRE.x - B, x1: CENTRE.x + B, z0: CENTRE.z - B, z1: CENTRE.z + B };

const wz = (z: number): number => CENTRE.z + z;
const R = (x0: number, x1: number, z0: number, z1: number): Rect => ({ x0, x1, z0: wz(z0), z1: wz(z1) });

type Kind = 'avenue' | 'street' | 'highway';
const NS: [number, Kind, string, number, number][] = [
  // c, kind, name, from (local z), to (local z)
  [-400, 'street', 'Pier Street', -B, B],
  [-200, 'avenue', 'Bayview Avenue', -B, B],
  [0, 'highway', 'Coast Highway', -420, B],
  [200, 'avenue', 'Harbour Avenue', -B, B],
  [400, 'street', 'Palm Street', -B, B],
];
const EW: [number, Kind, string][] = [
  [-420, 'avenue', 'Marine Parade'],
  [-280, 'street', 'Sandbar Road'],
  [-140, 'avenue', 'Lighthouse Road'],
  [60, 'street', 'Palm Walk'],
  [200, 'avenue', 'Sunset Boulevard'],
  [340, 'street', 'Ridge Road'],
];
const HW: Record<Kind, number> = { avenue: 10, street: 8, highway: 14 };

function buildStrips(): RoadStrip[] {
  const out: RoadStrip[] = [];
  for (const [c, kind, name, from, to] of NS) {
    out.push({ id: `ns-${c}`, name, axis: 'ns', c, hw: HW[kind], from: from, to: to, kind });
  }
  for (const [c, kind, name] of EW) {
    // Marine Parade is the seafront: wider, and it runs the full width of the city.
    const hw = name === 'Marine Parade' ? 12 : HW[kind];
    out.push({ id: `ew-${c}`, name, axis: 'ew', c: wz(c), hw, from: -B, to: B, kind });
  }
  // World-space strips: convert the ns from/to (local z) and the ew centre lines above.
  return out.map((s) =>
    s.axis === 'ns'
      ? { ...s, from: wz(s.from), to: wz(s.to) }
      : { ...s, from: s.from, to: s.to },
  );
}

export const STRIPS: readonly RoadStrip[] = buildStrips();

export const ROUNDABOUTS: readonly Roundabout[] = [
  { id: 'rb-bayview', name: 'Bayview Circus', x: -200, z: wz(200), islandR: 12, plazaHalf: 26 },
];

/** Seaview car park: between Marine Parade and the sea wall, looking out over the water. */
export const LOTS: readonly Lot[] = [{ id: 'lot-seaview', name: 'Seaview car park', rect: R(-120, -60, -498, -432) }];

/** Sites: each sits inside one block, clear of roads. */
export const SITES: readonly Site[] = [
  { id: 'site-light', kind: 'tower', name: 'POINT LIGHT', rect: R(110, 160, -398, -300) },
  { id: 'site-resort', kind: 'hotel', name: 'SEABREEZE RESORT', rect: R(-370, -240, -398, -300) },
  { id: 'site-seamall', kind: 'mall', name: 'SEAFRONT MALL', rect: R(40, 160, -262, -160) },
  { id: 'site-palm', kind: 'park', name: 'PALM GARDENS', rect: R(-370, -240, -262, -160) },
  { id: 'site-petrol', kind: 'fuel', name: 'COAST PETROL', rect: R(-370, -240, -110, -20) },
];

export const AREAS: readonly CityArea[] = [
  { id: 'seafront', name: 'Seafront Strip', district: 'entertainment', rect: R(-392, 400, -B, -288) },
  { id: 'palmwalk', name: 'Palm Walk', district: 'commercial', rect: R(-250, 250, -288, 60) },
  { id: 'palmheights', name: 'Palm Heights', district: 'residential', rect: R(-B, -200, -288, B) },
  { id: 'harbour', name: 'Harbour Quarter', district: 'industrial', rect: R(200, B, -288, 60) },
  { id: 'sunset', name: 'Sunset Residential', district: 'residential', rect: R(-200, B, 60, B) },
  { id: 'outskirts', name: 'Outskirts', district: 'outskirts', rect: CITY_RECT },
];

/** Sea beyond the north boundary. Only the sea is water: the city itself is land. */
export const WATER: readonly WaterArea[] = [
  { id: 'sea-north', name: 'The Sea', colour: '#1f6f9a', rect: { x0: -1200, x1: 1200, z0: -2400, z1: CITY_RECT.z0 } },
];

/** On Coast Highway, heading south (toward KING CITY), inside the highway's lanes. */
export const SPAWN: VehicleSpawn = { x: 3.6, z: wz(-200), heading: 0 };

export const COASTAL_PLAN_INPUT = {
  id: CITY_ID,
  name: CITY_NAME,
  bounds: CITY_RECT,
  strips: STRIPS,
  roundabouts: ROUNDABOUTS,
  lots: LOTS,
  sites: SITES,
  areas: AREAS,
  spawn: SPAWN,
  water: WATER,
};

let cached: CityPlan | null = null;
/** The COASTAL CITY plan, computed once. */
export function planCoastalCity(): CityPlan {
  cached ??= assemblePlan(COASTAL_PLAN_INPUT);
  return cached;
}
