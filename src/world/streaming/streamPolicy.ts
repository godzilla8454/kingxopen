import type { QualityPreset } from '../../settings/QualityPresets';
import { CHUNK_M } from '../cities/PartBin';

/*
 * Pure streaming rules: distances, LOD tiers with hysteresis, and the numbers for each
 * graphics preset. No three.js objects here, so these rules can be unit-tested in Node.
 */

export type LodTier = 'near' | 'mid' | 'far';

/** Axis-aligned box on the ground plane (metres). */
export interface Box {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

/** What the streamer needs from the vehicle each frame. */
export interface StreamMotion {
  x: number;
  z: number;
  /** Heading in radians: forward is (sin h, cos h) on x/z. */
  heading: number;
  /** Signed forward speed in m/s. */
  speed: number;
  /** Frame time in seconds. */
  dt: number;
}

export interface StreamPolicy {
  /** Chunk loads when its nearest edge is within this distance. Equal to the fog end, so new chunks appear fully fogged. */
  loadM: number;
  /** Chunk unloads only beyond this distance (hysteresis). */
  unloadM: number;
  /** Seconds the chunk must stay out of range before it unloads. */
  unloadDelayS: number;
  lodMidM: number;
  lodFarM: number;
  /** Width of the LOD hysteresis band, metres. */
  lodHystM: number;
  /** Chunks within this distance of the car are never unloaded. */
  pinM: number;
  /** Preload: seconds of travel predicted ahead of the car. */
  aheadS: number;
  aheadMaxM: number;
  /** Chunks this close to the predicted path are preloaded. */
  aheadRingM: number;
  /** A city's detail (ground, trees, landmarks) is shown within this distance of its bounds. */
  cityActiveM: number;
  cityHystM: number;
  /** Loading indicator: only chunks this close, and in front of the car, count. */
  indicatorNearM: number;
  shadows: boolean;
  /** Legacy mode (?stream=off): the pre-Part 08 visibility rule, no LOD, no unloading. */
  legacy: boolean;
  legacyRadiusM: number;
}

export function policyFor(q: QualityPreset, legacy: boolean): StreamPolicy {
  return {
    loadM: q.fogFar,
    unloadM: q.fogFar + 80,
    unloadDelayS: 2,
    lodMidM: q.lodMidM,
    lodFarM: q.lodFarM,
    lodHystM: 20,
    pinM: 160,
    aheadS: 6,
    aheadMaxM: 400,
    aheadRingM: 150,
    cityActiveM: 1100,
    cityHystM: 150,
    indicatorNearM: 120,
    shadows: q.shadows,
    legacy,
    // Pre-Part 08 rule: a chunk is shown when its centre is within this distance of the car.
    legacyRadiusM: Math.hypot(q.fogFar * 0.8, CHUNK_M),
  };
}

/** Nearest distance from a point to a box (0 when inside). */
export function pointBoxDistance(x: number, z: number, b: Box): number {
  const dx = Math.max(b.x0 - x, 0, x - b.x1);
  const dz = Math.max(b.z0 - z, 0, z - b.z1);
  return Math.hypot(dx, dz);
}

/** Nearest distance from a segment to a box, sampled every 25 m. */
export function segmentBoxDistance(ax: number, az: number, bx: number, bz: number, b: Box): number {
  const len = Math.hypot(bx - ax, bz - az);
  const n = Math.max(1, Math.ceil(len / 25));
  let best = Infinity;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const d = pointBoxDistance(ax + (bx - ax) * t, az + (bz - az) * t, b);
    if (d < best) best = d;
  }
  return best;
}

const RANK: Record<LodTier, number> = { near: 0, mid: 1, far: 2 };
const TIER: LodTier[] = ['near', 'mid', 'far'];

/** LOD tier for a distance, moving between tiers only after crossing the hysteresis band. */
export function nextLod(prev: LodTier, d: number, p: StreamPolicy): LodTier {
  let r = RANK[prev];
  const h = p.lodHystM;
  // Boundary between tier i and tier i+1.
  const edge = (i: number): number => (i === 0 ? p.lodMidM : p.lodFarM);
  while (r < 2 && d > edge(r) + h) r++;
  while (r > 0 && d < edge(r - 1) - h) r--;
  return TIER[r]!;
}

/** Tier for a chunk that has just loaded (no hysteresis history). */
export function initialLod(d: number, p: StreamPolicy): LodTier {
  return nextLod('near', d, p);
}
