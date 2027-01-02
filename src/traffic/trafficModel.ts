/*
 * Pure traffic rules: vehicle categories, car following, signal timing and stop decisions,
 * lane-change safety and density presets. No three.js or DOM, so each rule is unit-tested.
 */

export type VehicleCategory = 'hatchback' | 'sedan' | 'suv' | 'luxury' | 'pickup' | 'van' | 'bus' | 'truck';

export interface CategorySpec {
  id: VehicleCategory;
  label: string;
  /** Overall size, metres. */
  length: number;
  width: number;
  height: number;
  /** Maximum comfortable acceleration, m/s². */
  aMax: number;
  /** Comfortable deceleration, m/s². */
  bComf: number;
  /** Desired time headway, seconds. */
  headway: number;
  /** Minimum standstill gap, metres. */
  minGap: number;
  /** Fraction of the posted speed this class drives at. */
  speedFactor: number;
  palette: readonly string[];
}

export const CATEGORIES: Record<VehicleCategory, CategorySpec> = {
  hatchback: { id: 'hatchback', label: 'Hatchback', length: 3.9, width: 1.7, height: 1.45, aMax: 2.6, bComf: 2.6, headway: 1.3, minGap: 2, speedFactor: 1.0, palette: ['#e8e8ea', '#c4302b', '#2b6cb0', '#f2c14e', '#3a3f47', '#7bc67b', '#ffffff', '#5b2e91'] },
  sedan: { id: 'sedan', label: 'Sedan', length: 4.7, width: 1.8, height: 1.45, aMax: 2.3, bComf: 2.4, headway: 1.4, minGap: 2, speedFactor: 1.0, palette: ['#b8bcc4', '#1b1d22', '#1e3a66', '#9b1c1c', '#f4f4f2', '#c9b79c'] },
  suv: { id: 'suv', label: 'SUV', length: 4.8, width: 1.9, height: 1.75, aMax: 2.0, bComf: 2.2, headway: 1.5, minGap: 2.2, speedFactor: 0.97, palette: ['#2f4f3a', '#111214', '#f2f2f0', '#6b6f76', '#7a4b2a'] },
  luxury: { id: 'luxury', label: 'Luxury', length: 5.1, width: 1.9, height: 1.45, aMax: 2.7, bComf: 2.6, headway: 1.6, minGap: 2.4, speedFactor: 1.05, palette: ['#0d0d10', '#f4f4f4', '#6a1420', '#c9b98c', '#1c2f52'] },
  pickup: { id: 'pickup', label: 'Pickup', length: 5.3, width: 1.9, height: 1.8, aMax: 1.9, bComf: 2.2, headway: 1.6, minGap: 2.4, speedFactor: 0.96, palette: ['#f3f3f3', '#b3161b', '#7d8289', '#141416'] },
  van: { id: 'van', label: 'Delivery van', length: 5.2, width: 2.0, height: 2.4, aMax: 1.7, bComf: 2.0, headway: 1.7, minGap: 2.5, speedFactor: 0.92, palette: ['#f5f5f5', '#1d4e89', '#8e9399', '#e07a1c'] },
  bus: { id: 'bus', label: 'City bus', length: 12, width: 2.5, height: 3.1, aMax: 1.2, bComf: 1.8, headway: 2.0, minGap: 3, speedFactor: 0.85, palette: ['#f0b400', '#1f6f43', '#c8322b'] },
  truck: { id: 'truck', label: 'Heavy truck', length: 14, width: 2.5, height: 3.6, aMax: 1.1, bComf: 1.8, headway: 2.2, minGap: 3, speedFactor: 0.8, palette: ['#1d4e89', '#c8322b', '#e8e8e8', '#5a5f66'] },
};

export const CATEGORY_IDS = Object.keys(CATEGORIES) as VehicleCategory[];

/** Traffic character of each city: relative weights of the vehicle categories. */
export const CITY_MIX: Record<string, Partial<Record<VehicleCategory, number>>> = {
  // Moderate traffic, mixed cars, SUVs and commercial vehicles.
  king: { hatchback: 18, sedan: 18, suv: 14, pickup: 12, van: 12, truck: 10, bus: 4, luxury: 4 },
  // Modern cars and luxury vehicles, organised flow.
  royal: { sedan: 26, luxury: 34, suv: 20, hatchback: 14, van: 6 },
  // Higher density: buses, taxis (yellow sedans), cars and trucks.
  metro: { hatchback: 20, sedan: 12, bus: 18, truck: 15, van: 15, pickup: 10, suv: 10 },
  // Moderate traffic, more tourist vehicles (SUVs, hatchbacks) and buses.
  coastal: { hatchback: 18, sedan: 14, suv: 18, bus: 14, pickup: 12, van: 10, luxury: 6, truck: 4 },
};
/** Highways between cities: cars, vans and trucks, no buses. */
export const HIGHWAY_MIX: Partial<Record<VehicleCategory, number>> = { sedan: 26, suv: 20, hatchback: 18, luxury: 10, van: 10, truck: 16 };

/** Share of active traffic each city gets, applied to the density cap. */
export const CITY_DENSITY: Record<string, number> = { king: 1, royal: 0.75, metro: 1.3, coastal: 0.9 };

export type TrafficDensity = 'low' | 'medium' | 'high';
export const DENSITY_CAP: Record<TrafficDensity, number> = { low: 8, medium: 16, high: 28 };
export const DENSITY_LABEL: Record<TrafficDensity, string> = { low: 'LOW', medium: 'MEDIUM', high: 'HIGH' };

/** Picks a category from weights with a uniform random number u in [0, 1). */
export function pickCategory(weights: Partial<Record<VehicleCategory, number>>, u: number): VehicleCategory {
  let total = 0;
  for (const id of CATEGORY_IDS) total += weights[id] ?? 0;
  let r = u * total;
  for (const id of CATEGORY_IDS) {
    r -= weights[id] ?? 0;
    if (r < 0 && (weights[id] ?? 0) > 0) return id;
  }
  return 'sedan';
}

/** Intelligent Driver Model: acceleration (m/s²) for speed v, desired speed v0, gap and closing speed dv. */
export function idmAccel(v: number, v0: number, gap: number, dv: number, spec: Pick<CategorySpec, 'aMax' | 'bComf' | 'headway' | 'minGap'>): number {
  const safeV0 = Math.max(v0, 0.1);
  const sStar = spec.minGap + Math.max(0, v * spec.headway + (v * dv) / (2 * Math.sqrt(spec.aMax * spec.bComf)));
  const free = 1 - Math.pow(v / safeV0, 4);
  const interact = gap > 0 ? Math.pow(sStar / gap, 2) : 1e6;
  return spec.aMax * (free - interact);
}

/** Signal state for one approach group at a junction. */
export type SignalState = 'green' | 'yellow' | 'red';

export interface SignalTiming {
  greenS: number;
  yellowS: number;
  allRedS: number;
}

/** Default timing, in seconds. Configurable per world through `createWorld` options. */
export const DEFAULT_TIMING: SignalTiming = { greenS: 14, yellowS: 3, allRedS: 1.5 };

/** Deterministic offset so that signals do not all change together. */
export function signalOffset(junction: number, cycle: number): number {
  return ((junction * 7919) % 1000) / 1000 * cycle;
}

/** State of the approach group 'ns' or 'ew' at time t (seconds). The groups alternate. */
export function signalState(t: number, junction: number, group: 'ns' | 'ew', timing: SignalTiming = DEFAULT_TIMING): SignalState {
  const half = timing.greenS + timing.yellowS + timing.allRedS;
  const cycle = 2 * half;
  let p = (t + signalOffset(junction, cycle)) % cycle;
  if (group === 'ew') p = (p + half) % cycle;
  if (p < timing.greenS) return 'green';
  if (p < timing.greenS + timing.yellowS) return 'yellow';
  return 'red';
}

/**
 * Whether a vehicle approaching a signal must stop. `dist` is metres to the stop line, `v` is
 * its speed, `yellowS` the yellow duration, `slack` how far past the line a car may be on red
 * (covers the distance covered in one update). Red: stop unless already on the line. Yellow: go
 * only if the line can be reached while the light is still yellow; otherwise stop. A car
 * therefore never enters the junction on red.
 */
export function mustStop(state: SignalState, dist: number, v: number, yellowS: number, slack: number): boolean {
  if (state === 'green') return false;
  if (state === 'red') return dist > slack;
  return dist > Math.max(v, 0.5) * yellowS;
}

/** Speed that lets a car brake from speed `v` to `target` over distance `d` at decel `b`. */
export function speedLimitAtDistance(target: number, d: number, b: number): number {
  return Math.sqrt(target * target + 2 * b * Math.max(0, d));
}

/** Lateral acceleration limit on curves (m/s²) and the curve speed for a curvature (1/m). */
export function curveSpeed(kappa: number, lateralLimit: number): number {
  if (kappa < 1e-5) return Infinity;
  return Math.sqrt(lateralLimit / kappa);
}

/** Lane-change gap check: the adjacent lane must be clear ahead and behind. */
export function laneChangeSafe(gapAhead: number, gapBehind: number, vSelf: number, vBehind: number): boolean {
  const needAhead = 25 + vSelf * 1.2;
  const needBehind = 12 + Math.max(0, vBehind - vSelf) * 2;
  return gapAhead > needAhead && gapBehind > needBehind;
}
