import { roundaboutRect, stripRect, type CityPlan, type RoadStrip, type SiteKind } from '../cities/CityPlan';
import type { DistrictId, Rect } from '../cities/CityTypes';

/*
 * Map data for one city, derived from the city's own plan. Every shape here is a shape the
 * 3D world really has: a road strip, a roundabout plaza, a block, a landmark footprint.
 * Nothing is decorative. Adding a city means adding its plan; the map picks it up.
 */

export type MapRoadKind = 'highway' | 'avenue' | 'street' | 'plaza' | 'lot';

export interface MapRoad {
  rect: Rect;
  kind: MapRoadKind;
  name: string;
}

export interface MapSite {
  id: string;
  name: string;
  kind: SiteKind;
  rect: Rect;
}

export interface MapArea {
  id: string;
  name: string;
  district: DistrictId;
  rect: Rect;
}

export interface MapRoundabout {
  id: string;
  name: string;
  x: number;
  z: number;
  islandR: number;
}

export interface MapPoint {
  x: number;
  z: number;
}

export interface CityMap {
  bounds: Rect;
  /** Real water areas (the sea). Empty where a city has none. */
  water: MapWater[];
  /** Elevated decks (visual only). Drawn over the road they cross. */
  flyovers: Rect[];
  roads: MapRoad[];
  blocks: Rect[];
  sites: MapSite[];
  areas: MapArea[];
  roundabouts: MapRoundabout[];
  /** Where two straight roads cross (a real intersection). */
  junctions: MapPoint[];
  /** Road exits at the city boundary. */
  exits: MapPoint[];
}

export interface MapWater {
  id: string;
  name: string;
  colour: string;
  rect: Rect;
}

/** Map of a city that is not built yet: only its boundary is known. */
export function emptyCityMap(bounds: Rect): CityMap {
  return { bounds, water: [], flyovers: [], roads: [], blocks: [], sites: [], areas: [], roundabouts: [], junctions: [], exits: [] };
}

/** Points where a north-south strip crosses an east-west strip inside both their extents. */
export function junctionsOf(strips: readonly RoadStrip[]): MapPoint[] {
  const out: MapPoint[] = [];
  for (const a of strips) {
    if (a.axis !== 'ns') continue;
    for (const b of strips) {
      if (b.axis !== 'ew') continue;
      if (b.from <= a.c && a.c <= b.to && a.from <= b.c && b.c <= a.to) out.push({ x: a.c, z: b.c });
    }
  }
  return out;
}

export function buildCityMap(plan: CityPlan): CityMap {
  const roads: MapRoad[] = [];
  for (const s of plan.strips) roads.push({ rect: stripRect(s), kind: s.kind, name: s.name });
  for (const r of plan.roundabouts) roads.push({ rect: roundaboutRect(r), kind: 'plaza', name: r.name });
  for (const l of plan.lots) roads.push({ rect: l.rect, kind: 'lot', name: l.name });
  return {
    bounds: plan.bounds,
    water: plan.water.map((w) => ({ id: w.id, name: w.name, colour: w.colour, rect: w.rect })),
    flyovers: plan.flyovers.map((f) => ({ ...f.rect })),
    roads,
    blocks: plan.blocks.slice(),
    sites: plan.sites.map((s) => ({ id: s.id, name: s.name, kind: s.kind, rect: s.rect })),
    areas: plan.areas.map((a) => ({ id: a.id, name: a.name, district: a.district, rect: a.rect })),
    roundabouts: plan.roundabouts.map((r) => ({ id: r.id, name: r.name, x: r.x, z: r.z, islandR: r.islandR })),
    junctions: junctionsOf(plan.strips),
    exits: plan.exits.map((e) => ({ x: e.x, z: e.z })),
  };
}

// ------------------------------------------------------------ geometry ---

/** Screen transform: sx = ox + x·scale, sy = oy + z·scale (CSS pixels, metres in). */
export interface View {
  scale: number;
  ox: number;
  oy: number;
}

export function toScreen(v: View, x: number, z: number): MapPoint {
  return { x: v.ox + x * v.scale, z: v.oy + z * v.scale };
}

export function toWorld(v: View, sx: number, sy: number): MapPoint {
  return { x: (sx - v.ox) / v.scale, z: (sy - v.oy) / v.scale };
}

/** View that fits `r` inside a w×h area with `pad` pixels of margin, centred. */
export function fitView(r: Rect, w: number, h: number, pad: number): View {
  const rw = r.x1 - r.x0;
  const rh = r.z1 - r.z0;
  const scale = Math.max(0.01, Math.min((w - 2 * pad) / rw, (h - 2 * pad) / rh));
  const cx = (r.x0 + r.x1) / 2;
  const cz = (r.z0 + r.z1) / 2;
  return { scale, ox: w / 2 - cx * scale, oy: h / 2 - cz * scale };
}

/** Smallest rectangle containing every input rectangle. */
export function unionRect(rects: readonly Rect[]): Rect {
  return rects.reduce(
    (u, r) => ({ x0: Math.min(u.x0, r.x0), x1: Math.max(u.x1, r.x1), z0: Math.min(u.z0, r.z0), z1: Math.max(u.z1, r.z1) }),
    { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity },
  );
}

/** Forward direction of a vehicle with heading h (matches VehiclePhysics.forwardX/Z). */
export function forwardOf(heading: number): MapPoint {
  return { x: Math.sin(heading), z: Math.cos(heading) };
}

/**
 * Canvas rotation (radians, clockwise on screen) that turns an arrow drawn pointing up
 * (0, −1) to point along the vehicle's forward direction on a north-up map.
 * Check: rotating (0, −1) by π − h gives (sin h, cos h) = forwardOf(h).
 */
export function headingToArrowAngle(heading: number): number {
  return Math.PI - heading;
}
