import type { VehicleSpawn } from '../../vehicle/VehicleController';
import type { CityWorld, Rect } from './CityTypes';
import type { HighwayExit } from './CityPlan';
import { buildCityMap, unionRect, type CityMap, type MapPoint } from '../map/mapModel';
import { CONNECTIONS, type CityId } from '../roads/connectionPlan';
export type { CityId } from '../roads/connectionPlan';
import { createWorld as createWorldSet } from './WorldSet';
import type { BuiltCityOptions } from './BuiltCity';
import { planCity as planKingCity } from './KingCity/CityLayout';
import { planRoyalCity } from './RoyalCity/RoyalCityLayout';
import { planMetroCity } from './MetroCity/MetroCityLayout';
import { planCoastalCity } from './CoastalCity/CoastalCityLayout';

/*
 * City registry: one place that knows every city in the world, where it is, how it is
 * bounded, where the car spawns, and how cities connect. The World Map and route planning
 * read from here. Coordinates are the real world coordinates the cities are built at.
 *
 * Playable cities take their data from their own plans, so the registry cannot drift from
 * the 3D world. A city is listed here only once it is built; future cities are added here
 * when they are implemented in 3D, never before.
 */

/** Cities that can be built and driven in. */
export type CityKey = CityId;
export type CityStatus = 'playable' | 'reserved';

export interface WorldPoint {
  x: number;
  z: number;
}

/** A road that leaves a city. Future highway connections start from these points. */
export interface RoadPoint extends HighwayExit {}

export interface CityEntry {
  key: CityKey;
  name: string;
  status: CityStatus;
  /** One-line description for the map. */
  summary: string;
  centre: WorldPoint;
  bounds: Rect;
  /** Where the car appears when the city is loaded. Null for reserved cities. */
  spawn: VehicleSpawn | null;
  /** Road exits at the city boundary. */
  exits: RoadPoint[];
  /** Real map geometry (roads, blocks, landmarks, districts). Empty for reserved cities. */
  map: CityMap;
}

/**
 * A connection between two road exits. `open` means a drivable road exists and routes may
 * use it. `planned` means the corridor is reserved but no road is built yet; routes must
 * not use it.
 */
export interface CityLink {
  id: string;
  a: { city: CityKey; exit: string };
  b: { city: CityKey; exit: string };
  status: 'open' | 'planned';
  note: string;
  /** Drivable centre line, only for open links. Planned links never draw a road. */
  path?: MapPoint[];
  /** Closed carriageway outline (real width and taper), only for open links. */
  outline?: MapPoint[];
}

const KING = planKingCity();
const ROYAL = planRoyalCity();
const METRO = planMetroCity();
const COASTAL = planCoastalCity();

function centreOf(r: Rect): WorldPoint {
  return { x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2 };
}

export const CITY_ENTRIES: readonly CityEntry[] = [
  {
    key: 'king',
    name: 'KING CITY',
    status: 'playable',
    summary: 'Classic downtown: King Tower, KING MALL, the arena and KING PARK.',
    centre: { x: 0, z: 0 },
    bounds: KING.bounds,
    spawn: KING.spawn,
    exits: KING.exits.map((e) => ({ ...e })),
    map: buildCityMap(KING),
  },
  {
    key: 'royal',
    name: 'ROYAL CITY',
    status: 'playable',
    summary: 'Luxury downtown, Grand Shopping Mall, Royal City Stadium and hotels.',
    centre: { x: ROYAL.bounds.x0 + (ROYAL.bounds.x1 - ROYAL.bounds.x0) / 2, z: 0 },
    bounds: ROYAL.bounds,
    spawn: ROYAL.spawn,
    exits: ROYAL.exits.map((e) => ({ ...e })),
    map: buildCityMap(ROYAL),
  },
  {
    key: 'metro',
    name: 'METRO CITY',
    status: 'playable',
    summary: 'Steel-and-glass skyline: Sky Tower, Metro Mall, Central Flyover and the Metro Expressway.',
    centre: centreOf(METRO.bounds),
    bounds: METRO.bounds,
    spawn: METRO.spawn,
    exits: METRO.exits.map((e) => ({ ...e })),
    map: buildCityMap(METRO),
  },
  {
    key: 'coastal',
    name: 'COASTAL CITY',
    status: 'playable',
    summary: 'Seaside city on the northern shore: Point Light, Seabreeze Resort and Coast Highway.',
    centre: centreOf(COASTAL.bounds),
    bounds: COASTAL.bounds,
    spawn: COASTAL.spawn,
    exits: COASTAL.exits.map((e) => ({ ...e })),
    map: buildCityMap(COASTAL),
  },
];

/**
 * Connections, derived from the intercity road network (connectionPlan). Every open link is a
 * real road built in 3D; a link is listed here only when its road exists.
 */
export const CITY_LINKS: readonly CityLink[] = CONNECTIONS.map((c) => ({
  id: c.id,
  a: { city: c.from.city, exit: c.from.exit },
  b: { city: c.to.city, exit: c.to.exit },
  status: c.status,
  note: `${c.name} · ${c.speedLimitKmh} km/h · ${c.lanesPerDirection} lanes each way`,
  path: c.samples.filter((_, i) => i % 10 === 0 || i === c.samples.length - 1).map((p) => ({ x: p.x, z: p.z })),
  outline: c.outline.map((p) => ({ x: p.x, z: p.z })),
}));

/** Area the world map must show: every city's bounds plus the real water beside them. */
export function worldExtent(): Rect {
  const rects: Rect[] = CITY_ENTRIES.map((c) => c.bounds);
  for (const c of CITY_ENTRIES) for (const w of c.map.water) rects.push(w.rect);
  return unionRect(rects);
}

export function cityEntry(key: CityKey): CityEntry {
  const e = CITY_ENTRIES.find((c) => c.key === key);
  if (!e) throw new Error(`unknown city ${key}`);
  return e;
}

/** City whose bounds contain (x, z), or null (open road between cities, or outside). */
export function cityAtPoint(x: number, z: number): CityEntry | null {
  return (
    CITY_ENTRIES.find((c) => x >= c.bounds.x0 && x <= c.bounds.x1 && z >= c.bounds.z0 && z <= c.bounds.z1) ?? null
  );
}

/** Straight-line distance between two road exits (the corridor the link would cover). */
export function linkLength(link: CityLink): number {
  const pa = exitPoint(link.a.city, link.a.exit);
  const pb = exitPoint(link.b.city, link.b.exit);
  return Math.hypot(pa.x - pb.x, pa.z - pb.z);
}

export function exitPoint(city: CityKey, exitId: string): RoadPoint {
  const e = cityEntry(city).exits.find((x) => x.id === exitId);
  if (!e) throw new Error(`unknown exit ${exitId} on ${city}`);
  return e;
}

/**
 * A driveable route from one city to another, using only open links. Returns the links in
 * order; an empty list when both ids are the same; null when no open route exists.
 */
export function findRoute(from: CityKey, to: CityKey): CityLink[] | null {
  if (from === to) return [];
  const open = CITY_LINKS.filter((l) => l.status === 'open');
  const prev = new Map<CityKey, CityLink>();
  const queue: CityKey[] = [from];
  const seen = new Set<CityKey>([from]);
  while (queue.length) {
    const c = queue.shift()!;
    for (const l of open) {
      const next = l.a.city === c ? l.b.city : l.b.city === c ? l.a.city : null;
      if (!next || seen.has(next)) continue;
      seen.add(next);
      prev.set(next, l);
      if (next === to) {
        const path: CityLink[] = [];
        let cur: CityKey = to;
        while (cur !== from) {
          const link = prev.get(cur)!;
          path.unshift(link);
          cur = link.a.city === cur ? link.b.city : link.a.city;
        }
        return path;
      }
      queue.push(next);
    }
  }
  return null;
}

/** Shared view of the default spawn, used before the player starts driving. */
export const DEFAULT_CITY: CityId = 'king';

/** Developer-only city selection from the URL (`?city=royal` etc.). Unknown values fall back to KING. */
export function cityIdFromUrl(search: string): CityId {
  const v = new URLSearchParams(search).get('city');
  return v === 'royal' || v === 'metro' || v === 'coastal' ? v : 'king';
}

/** Builds the whole driveable world (every city and connection), starting in the given city. */
export function createWorld(id: CityId, opts: BuiltCityOptions): CityWorld {
  return createWorldSet(id, opts);
}

/**
 * Developer-only start position from the URL (`?start=x,z,heading`), used to place the car
 * on a connection for testing. Returns null when absent or malformed.
 */
export function devStartFromUrl(search: string): VehicleSpawn | null {
  const v = new URLSearchParams(search).get('start');
  if (!v) return null;
  const parts = v.split(',').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  return { x: parts[0]!, z: parts[1]!, heading: parts[2]! };
}
