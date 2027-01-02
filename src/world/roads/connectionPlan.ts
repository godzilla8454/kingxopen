import type { CityPlan, RoadStrip } from '../cities/CityPlan';
import type { Rect } from '../cities/CityTypes';
import { planCity as planKing } from '../cities/KingCity/CityLayout';
import { planRoyalCity } from '../cities/RoyalCity/RoyalCityLayout';
import { planMetroCity } from '../cities/MetroCity/MetroCityLayout';
import { planCoastalCity } from '../cities/CoastalCity/CoastalCityLayout';

/*
 * Intercity road connections: the single source of truth for every highway between cities.
 * Each connection runs from a real road exit on one city's boundary to a real road exit on
 * another's. Its centreline, width taper, barriers and wall gaps are all derived here, and the
 * 3D builder, the colliders, the World Map and the minimap all read the same data.
 *
 * Nothing here is decorative: a connection exists only when it is listed below, and only
 * listed connections are drivable. Planned corridors that are not yet built are not listed.
 */

export type CityId = 'king' | 'royal' | 'metro' | 'coastal';
export type Side = 'n' | 's' | 'e' | 'w';

export const CITY_NAMES: Record<CityId, string> = {
  king: 'KING CITY',
  royal: 'ROYAL CITY',
  metro: 'METRO CITY',
  coastal: 'COASTAL CITY',
};

/** Two lanes each way, as in the real expressways. */
export const LANES_PER_DIRECTION = 2;
export const SHOULDER_M = 2.5;
export const SPEED_LIMIT_KMH = 120;
/** Sample spacing along the centreline, metres. */
const STEP_M = 2;
/** Minimum radius of any curve on a connection, metres. */
export const MIN_CURVE_RADIUS_M = 120;

export interface ConnectionEnd {
  city: CityId;
  exit: string;
  x: number;
  z: number;
  /** Outward direction from the city (unit vector). */
  dirX: number;
  dirZ: number;
  /** Carriageway half-width the city road has at this exit (metres). */
  halfWidth: number;
}

export interface CentreSample {
  x: number;
  z: number;
  /** Unit tangent, the direction of travel from the start end to the finish end. */
  tx: number;
  tz: number;
  /** Distance along the road from the start end, metres. */
  s: number;
  /** Carriageway half-width at this sample (tapers from one end to the other). */
  hw: number;
}

export interface RoadPiece {
  kind: 'line' | 'arc';
  /** First and last sample index of this piece (inclusive). */
  i0: number;
  i1: number;
}

export interface RoadConnection {
  id: string;
  name: string;
  /** Road type. Only highways are built in Part 07. */
  type: 'highway';
  status: 'open';
  from: ConnectionEnd;
  to: ConnectionEnd;
  lanesPerDirection: number;
  /** Lane width per direction, metres (average over the taper). */
  laneWidthM: number;
  shoulderM: number;
  speedLimitKmh: number;
  length: number;
  samples: CentreSample[];
  pieces: RoadPiece[];
  /** Closed outline of the carriageway (left edge forward, right edge back), for the maps. */
  outline: { x: number; z: number }[];
}

export interface ConnectionSpec {
  id: string;
  name: string;
  from: { city: CityId; exit: string };
  to: { city: CityId; exit: string };
  /** Intermediate corner points (world coordinates) between the two exits. */
  via?: { x: number; z: number; radius: number }[];
}

export const CONNECTION_SPECS: readonly ConnectionSpec[] = [
  {
    id: 'king-royal',
    name: 'KING–ROYAL Expressway',
    from: { city: 'king', exit: 'ew-0-e' },
    to: { city: 'royal', exit: 'ew-0-w' },
  },
  {
    id: 'king-metro',
    name: 'KING–METRO Expressway',
    from: { city: 'king', exit: 'ew-0-w' },
    to: { city: 'metro', exit: 'ew-0-e' },
  },
  {
    id: 'king-coastal',
    name: 'North Coast Road',
    from: { city: 'king', exit: 'ns-0-n' },
    to: { city: 'coastal', exit: 'ns-0-s' },
  },
  {
    // Leaves METRO northwards, turns east through a 150 m radius bend, and enters COASTAL from the west.
    id: 'metro-coastal',
    name: 'Bayline Highway',
    from: { city: 'metro', exit: 'ns-0-n' },
    to: { city: 'coastal', exit: 'ew--140-w' },
    via: [{ x: -1400, z: -1540, radius: 150 }],
  },
];

/** City plans, computed once. Each is the same plan the 3D city is built from. */
const PLANS: Record<CityId, CityPlan> = {
  king: planKing(),
  royal: planRoyalCity(),
  metro: planMetroCity(),
  coastal: planCoastalCity(),
};

export function planOf(city: CityId): CityPlan {
  return PLANS[city];
}

/** The city ID a plan belongs to (plans carry their own ids, such as "king-city"). */
export function cityIdOfPlan(plan: CityPlan): CityId {
  const k = (Object.keys(PLANS) as CityId[]).find((c) => PLANS[c].id === plan.id);
  if (!k) throw new Error(`no connection city for plan ${plan.id}`);
  return k;
}

function resolveEnd(city: CityId, exitId: string): ConnectionEnd {
  const p = PLANS[city];
  const e = p.exits.find((x) => x.id === exitId);
  if (!e) throw new Error(`connection: unknown exit ${exitId} on ${city}`);
  // Exit ids are "<strip id>-<side>", so the strip is the id without its last two characters.
  const strip: RoadStrip | undefined = p.strips.find((s) => s.id === exitId.slice(0, -2));
  if (!strip) throw new Error(`connection: no road strip for exit ${exitId} on ${city}`);
  return { city, exit: exitId, x: e.x, z: e.z, dirX: e.dirX, dirZ: e.dirZ, halfWidth: strip.hw };
}

interface Pt {
  x: number;
  z: number;
}

/** Rounds one corner of a polyline with an arc of the given radius. */
function fillet(a: Pt, p: Pt, b: Pt, r: number): { t1: Pt; t2: Pt; c: Pt; a0: number; delta: number } {
  const ux = (p.x - a.x) / Math.hypot(p.x - a.x, p.z - a.z);
  const uz = (p.z - a.z) / Math.hypot(p.x - a.x, p.z - a.z);
  const vx = (b.x - p.x) / Math.hypot(b.x - p.x, b.z - p.z);
  const vz = (b.z - p.z) / Math.hypot(b.x - p.x, b.z - p.z);
  const cos = ux * vx + uz * vz;
  const alpha = Math.acos(Math.max(-1, Math.min(1, cos))); // turn angle
  const cross = ux * vz - uz * vx;
  const turn = Math.sign(cross); // +1 = turns toward +z (clockwise on screen)
  const d = r * Math.tan(alpha / 2);
  const t1 = { x: p.x - ux * d, z: p.z - uz * d };
  const t2 = { x: p.x + vx * d, z: p.z + vz * d };
  // Centre lies on the inside of the turn, at distance r from t1, perpendicular to u.
  const nx = -uz * turn;
  const nz = ux * turn;
  const c = { x: t1.x + nx * r, z: t1.z + nz * r };
  const a0 = Math.atan2(t1.z - c.z, t1.x - c.x);
  return { t1, t2, c, a0, delta: turn * alpha };
}

/** Builds the sampled centreline and pieces through the given points, rounding the via corners. */
function buildCentreline(
  pts: Pt[],
  radii: number[],
  hwA: number,
  hwB: number,
): { samples: CentreSample[]; pieces: RoadPiece[]; length: number } {
  const samples: CentreSample[] = [];
  const pieces: RoadPiece[] = [];
  let s = 0;
  samples.push({ x: pts[0]!.x, z: pts[0]!.z, tx: 1, tz: 0, s: 0, hw: 0 });

  // Walk the polyline: straight runs between fillets, arcs at the fillets.
  const fillets: { idx: number; f: ReturnType<typeof fillet> }[] = [];
  for (let i = 1; i < pts.length - 1; i++) {
    const r = radii[i] ?? 0;
    if (r > 0) fillets.push({ idx: i, f: fillet(pts[i - 1]!, pts[i]!, pts[i + 1]!, r) });
  }

  let pos: Pt = pts[0]!;
  const addLine = (to: Pt): void => {
    const L = Math.hypot(to.x - pos.x, to.z - pos.z);
    if (L < 1e-6) return;
    const tx = (to.x - pos.x) / L;
    const tz = (to.z - pos.z) / L;
    const n = Math.max(1, Math.ceil(L / STEP_M));
    const i0 = samples.length - 1;
    for (let k = 1; k <= n; k++) {
      const f = k / n;
      const x = pos.x + (to.x - pos.x) * f;
      const z = pos.z + (to.z - pos.z) * f;
      s += L / n;
      samples.push({ x, z, tx, tz, s, hw: 0 });
    }
    // Tangent on the first sample of the run is the run's direction.
    samples[i0]!.tx = tx;
    samples[i0]!.tz = tz;
    pieces.push({ kind: 'line', i0, i1: samples.length - 1 });
    pos = to;
  };
  const addArc = (c: Pt, r: number, a0: number, delta: number): void => {
    const len = Math.abs(delta) * r;
    const n = Math.max(2, Math.ceil(len / STEP_M));
    const i0 = samples.length - 1;
    const dir = Math.sign(delta);
    for (let k = 1; k <= n; k++) {
      const a = a0 + (delta * k) / n;
      const x = c.x + r * Math.cos(a);
      const z = c.z + r * Math.sin(a);
      s += len / n;
      // Tangent: derivative of the arc, in the direction of travel.
      const tx = -Math.sin(a) * dir;
      const tz = Math.cos(a) * dir;
      samples.push({ x, z, tx, tz, s, hw: 0 });
    }
    pieces.push({ kind: 'arc', i0, i1: samples.length - 1 });
    pos = { x: c.x + r * Math.cos(a0 + delta), z: c.z + r * Math.sin(a0 + delta) };
  };

  for (let i = 1; i < pts.length; i++) {
    const f = fillets.find((g) => g.idx === i);
    if (f) {
      addLine(f.f.t1);
      addArc(f.f.c, radii[i]!, f.f.a0, f.f.delta);
    } else {
      addLine(pts[i]!);
    }
  }

  const length = s;
  for (const p of samples) {
    const t = length > 0 ? p.s / length : 0;
    p.hw = hwA + (hwB - hwA) * t;
  }
  return { samples, pieces, length };
}

/** Closed carriageway outline: left edge forward, right edge back. */
function outlineOf(samples: CentreSample[]): { x: number; z: number }[] {
  const left: { x: number; z: number }[] = [];
  const right: { x: number; z: number }[] = [];
  for (const p of samples) {
    const nx = -p.tz;
    const nz = p.tx;
    left.push({ x: p.x + nx * p.hw, z: p.z + nz * p.hw });
    right.push({ x: p.x - nx * p.hw, z: p.z - nz * p.hw });
  }
  return [...left, ...right.reverse()];
}

function buildConnection(spec: ConnectionSpec): RoadConnection {
  const from = resolveEnd(spec.from.city, spec.from.exit);
  const to = resolveEnd(spec.to.city, spec.to.exit);
  const pts: Pt[] = [{ x: from.x, z: from.z }, ...(spec.via ?? []).map((v) => ({ x: v.x, z: v.z })), { x: to.x, z: to.z }];
  const radii = [0, ...(spec.via ?? []).map((v) => v.radius), 0];
  const { samples, pieces, length } = buildCentreline(pts, radii, from.halfWidth, to.halfWidth);
  // Fix the two ends exactly on the exits.
  samples[0]!.x = from.x;
  samples[0]!.z = from.z;
  samples[samples.length - 1]!.x = to.x;
  samples[samples.length - 1]!.z = to.z;
  return {
    id: spec.id,
    name: spec.name,
    type: 'highway',
    status: 'open',
    from,
    to,
    lanesPerDirection: LANES_PER_DIRECTION,
    laneWidthM: Math.round(((from.halfWidth + to.halfWidth) / 2 / LANES_PER_DIRECTION) * 100) / 100,
    shoulderM: SHOULDER_M,
    speedLimitKmh: SPEED_LIMIT_KMH,
    length,
    samples,
    pieces,
    outline: outlineOf(samples),
  };
}

/** Every intercity connection, built from the city plans. Built once, read everywhere. */
export const CONNECTIONS: readonly RoadConnection[] = CONNECTION_SPECS.map(buildConnection);

export function connectionById(id: string): RoadConnection {
  const c = CONNECTIONS.find((x) => x.id === id);
  if (!c) throw new Error(`unknown connection ${id}`);
  return c;
}

/** Which wall of a city a connection end passes through, and where. */
export interface WallGap {
  side: Side;
  /** World coordinate along the wall: x for north/south walls, z for east/west walls. */
  at: number;
  /** Half the gap width, metres (carriageway half-width plus shoulder). */
  half: number;
}

/** Gaps cut into a city's perimeter wall where connections leave it. */
export function wallGapsFor(city: CityId): WallGap[] {
  const out: WallGap[] = [];
  for (const c of CONNECTIONS) {
    for (const end of [c.from, c.to]) {
      if (end.city !== city) continue;
      const side: Side = end.dirX > 0 ? 'e' : end.dirX < 0 ? 'w' : end.dirZ > 0 ? 's' : 'n';
      const at = side === 'e' || side === 'w' ? end.z : end.x;
      out.push({ side, at, half: end.halfWidth + SHOULDER_M });
    }
  }
  return out;
}

/** Barrier centre offset from the road centreline at a sample. */
export function barrierOffset(p: CentreSample): number {
  return p.hw + SHOULDER_M;
}

/** The lateral unit normal at a sample (left of the direction of travel). */
export function normalOf(p: CentreSample): { x: number; z: number } {
  return { x: -p.tz, z: p.tx };
}

/** Point on a connection at a distance from its start, for signs and checks. */
export function pointAt(c: RoadConnection, s: number): CentreSample {
  const smp = c.samples;
  let lo = 0;
  let hi = smp.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (smp[mid]!.s < s) lo = mid;
    else hi = mid;
  }
  const a = smp[lo]!;
  const b = smp[hi]!;
  const t = b.s - a.s > 0 ? (s - a.s) / (b.s - a.s) : 0;
  return {
    x: a.x + (b.x - a.x) * t,
    z: a.z + (b.z - a.z) * t,
    tx: a.tx,
    tz: a.tz,
    s,
    hw: a.hw + (b.hw - a.hw) * t,
  };
}

/** Bounds of a connection (centreline plus half-width plus barrier), for the maps. */
export function connectionBounds(c: RoadConnection): Rect {
  let x0 = Infinity;
  let x1 = -Infinity;
  let z0 = Infinity;
  let z1 = -Infinity;
  for (const p of c.outline) {
    x0 = Math.min(x0, p.x);
    x1 = Math.max(x1, p.x);
    z0 = Math.min(z0, p.z);
    z1 = Math.max(z1, p.z);
  }
  const m = SHOULDER_M + 1;
  return { x0: x0 - m, x1: x1 + m, z0: z0 - m, z1: z1 + m };
}

/** Problems with the connection network. Empty when every connection is valid. */
export function validateConnections(): string[] {
  const problems: string[] = [];
  const inside = (r: Rect, x: number, z: number): boolean => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1;
  for (const c of CONNECTIONS) {
    const a = c.samples[0]!;
    const b = c.samples[c.samples.length - 1]!;
    if (Math.hypot(a.x - c.from.x, a.z - c.from.z) > 1e-6) problems.push(`${c.id}: start is not on the exit`);
    if (Math.hypot(b.x - c.to.x, b.z - c.to.z) > 1e-6) problems.push(`${c.id}: finish is not on the exit`);
    const outA = c.from.dirX * a.tx + c.from.dirZ * a.tz;
    if (outA < 0.99) problems.push(`${c.id}: start does not head away from ${c.from.city}`);
    const inB = c.to.dirX * b.tx + c.to.dirZ * b.tz;
    if (inB > -0.99) problems.push(`${c.id}: finish does not head into ${c.to.city}`);
    // Curves must not be tighter than the minimum radius.
    for (const v of CONNECTION_SPECS.find((x) => x.id === c.id)?.via ?? []) {
      if (v.radius < MIN_CURVE_RADIUS_M) problems.push(`${c.id}: curve radius ${v.radius} m is below ${MIN_CURVE_RADIUS_M} m`);
    }
    // The carriageway must stay outside every city's bounds, except at its two ends.
    for (let i = 1; i < c.samples.length - 1; i++) {
      const p = c.samples[i]!;
      for (const city of Object.keys(PLANS) as CityId[]) {
        if (inside(PLANS[city].bounds, p.x, p.z)) {
          problems.push(`${c.id}: centreline enters ${city} at sample ${i}`);
          break;
        }
      }
      if (problems.length > 20) return problems;
    }
    // Barriers must leave the carriageway clear: offsets never come inside the road.
    for (const p of c.samples) {
      if (barrierOffset(p) <= p.hw) problems.push(`${c.id}: barrier inside the carriageway`);
    }
    // Each end must have a wall gap wide enough for the barriers.
    for (const end of [c.from, c.to]) {
      const gap = wallGapsFor(end.city).find((g) => Math.abs(g.at - (g.side === 'e' || g.side === 'w' ? end.z : end.x)) < 1e-6);
      if (!gap) problems.push(`${c.id}: no wall gap at ${end.city}.${end.exit}`);
      else if (gap.half < end.halfWidth + SHOULDER_M - 1e-6) problems.push(`${c.id}: wall gap too narrow at ${end.exit}`);
    }
  }
  // Connections must not overlap one another's corridors at the midpoints.
  for (const c of CONNECTIONS) {
    for (const d of CONNECTIONS) {
      if (c === d) continue;
      for (let i = 0; i < c.samples.length; i += 20) {
        const p = c.samples[i]!;
        for (let j = 0; j < d.samples.length; j += 20) {
          const q = d.samples[j]!;
          if (Math.hypot(p.x - q.x, p.z - q.z) < 2 * SHOULDER_M + 2 * 14) {
            problems.push(`${c.id} passes within 2 lanes of ${d.id} near (${p.x.toFixed(0)}, ${p.z.toFixed(0)})`);
            return problems;
          }
        }
      }
    }
  }
  return problems;
}

/** Barrier colliders for one connection: axis-aligned boxes beside the carriageway. */
export function barrierBoxes(c: RoadConnection): { minX: number; maxX: number; minZ: number; maxZ: number }[] {
  const out: { minX: number; maxX: number; minZ: number; maxZ: number }[] = [];
  const BARRIER_HALF = 0.3;
  for (const piece of c.pieces) {
    // Straight pieces take one box per side; curves take one box per sample step.
    const chunks: [number, number][] =
      piece.kind === 'line' ? [[piece.i0, piece.i1]] : Array.from({ length: piece.i1 - piece.i0 }, (_, k) => [piece.i0 + k, piece.i0 + k + 1] as [number, number]);
    for (const side of [1, -1]) {
      for (const [a, b] of chunks) {
        let minX = Infinity;
        let maxX = -Infinity;
        let minZ = Infinity;
        let maxZ = -Infinity;
        for (const i of [a, b]) {
          const p = c.samples[i]!;
          const n = normalOf(p);
          const off = barrierOffset(p) * side;
          for (const o of [off - BARRIER_HALF * side, off + BARRIER_HALF * side]) {
            const x = p.x + n.x * o;
            const z = p.z + n.z * o;
            minX = Math.min(minX, x);
            maxX = Math.max(maxX, x);
            minZ = Math.min(minZ, z);
            maxZ = Math.max(maxZ, z);
          }
        }
        out.push({ minX, maxX, minZ, maxZ });
      }
    }
  }
  return out;
}
