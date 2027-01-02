import type { CityPlan, RoadStrip, Roundabout } from '../world/cities/CityPlan';
import type { CentreSample } from '../world/roads/connectionPlan';

/*
 * Traffic road graph, built from the same data the 3D roads are built from: city strips,
 * roundabout plazas and intercity connection centrelines. Pure data (no three.js), so the
 * graph can be checked in Node.
 *
 * A lane is a polyline with a direction of travel. Each road direction has two lanes:
 * index 0 is the outer (right-hand) lane, index 1 the inner (overtaking) lane. Lanes meet
 * at intersections through connector lanes. Roads that end (city edges, roundabout plazas)
 * turn back through a U-turn connector so that no vehicle ever leaves the network.
 */

/** Lane centre as a fraction of the road half-width from the centreline. Index 0 = outer. */
export const LANE_OFFSET: readonly number[] = [0.75, 0.25];
/** Lane index the straight-through and turn connectors use at junctions. */
export const TURN_LANE = 0;
/** Points closer than this are the same point when joining lanes, metres. */
export const JOIN_M = 4;
/** Curve-speed comfort limit, m/s². */
export const LATERAL_LIMIT = 2.5;

export const SPEED = {
  avenue: 13.9, // 50 km/h
  street: 11.1, // 40 km/h
  highway: 22.2, // 80 km/h (city expressway)
  connection: 33.3, // 120 km/h
  connectionNearExit: 22.2, // 80 km/h within 250 m of a connection end (exit and merge)
  junction: 8.3, // 30 km/h through a junction
} as const;

export type LaneSource = 'strip' | 'connection' | 'connector' | 'uturn';

export interface GLane {
  id: number;
  source: LaneSource;
  /** City id ('king', ...) or connection id ('king-royal', ...). */
  owner: string;
  /** Strip id, connection id, or junction id for connectors. */
  road: string;
  /** +1 travels with increasing coordinate (or start to finish), -1 the other way. */
  dir: 1 | -1;
  /** 0 = outer lane, 1 = inner lane. */
  index: number;
  /** 'ns' / 'ew' strips, 'conn' for intercity roads, 'junction' for connectors and U-turns. */
  axis: 'ns' | 'ew' | 'conn' | 'junction';
  speedLimit: number;
  xs: number[];
  zs: number[];
  /** Cumulative length at each vertex. */
  cum: number[];
  /** Curvature (1/m) at each vertex. */
  kappa: number[];
  length: number;
  /** Lanes a vehicle can enter at the end of this lane. */
  next: number[];
  /** The other lane of the same direction on the same road, or -1. */
  adjacent: number;
  /** Junction this lane is a connector through, or -1. */
  junction: number;
  /** Junction this lane arrives at (its end), or -1. */
  entry: number;
  /** Signal group that governs the end of this lane ('ns' | 'ew'), or null. */
  signalGroup: 'ns' | 'ew' | null;
  /** Stop-line distance along the lane, metres. */
  stopS: number;
}

export interface Junction {
  id: number;
  owner: string;
  x: number;
  z: number;
  signalled: boolean;
  /** Lanes arriving at this junction. */
  approaches: number[];
}

export interface RoadGraph {
  lanes: GLane[];
  junctions: Junction[];
  cell: number;
  /** Spatial index: lane ids per grid cell. */
  cells: Map<number, number[]>;
  /** Lanes a vehicle may be spawned on (roads, not junctions or U-turns). */
  spawnable: number[];
}

export interface ConnectionInput {
  id: string;
  samples: readonly CentreSample[];
  lanesPerDirection: number;
}

export interface CityInput {
  id: string;
  plan: CityPlan;
}

export const GRID_CELL_M = 50;

/** Builds the full lane graph from cities and connections. */
export function buildRoadGraph(cities: readonly CityInput[], connections: readonly ConnectionInput[]): RoadGraph {
  const lanes: GLane[] = [];
  const junctions: Junction[] = [];
  const b = new Builder(lanes, junctions);
  for (const c of cities) b.city(c.id, c.plan);
  for (const c of connections) b.connection(c);
  b.linkConnections();
  b.finish();
  const cells = buildGrid(lanes, GRID_CELL_M);
  const spawnable = lanes.filter((l) => l.source === 'strip' || l.source === 'connection').map((l) => l.id);
  return { lanes, junctions, cell: GRID_CELL_M, cells, spawnable };
}

interface Cut {
  t: number;
  trimBefore: number;
  trimAfter: number;
  junction: number;
}

interface Segment {
  key: string;
  strip: RoadStrip;
  owner: string;
  t0: number;
  t1: number;
  /** Junction at the low-coordinate end and the high-coordinate end, or -1. */
  jLo: number;
  jHi: number;
  /** Lane id per (dir, index). */
  lanes: Map<string, number>;
}

const laneKey = (dir: 1 | -1, index: number): string => `${dir}|${index}`;

class Builder {
  private readonly segments: Segment[] = [];

  constructor(
    private readonly lanes: GLane[],
    private readonly junctions: Junction[],
  ) {}

  city(cityId: string, plan: CityPlan): void {
    const strips = plan.strips;
    const inPlaza = (x: number, z: number): boolean =>
      plan.roundabouts.some((r: Roundabout) => Math.abs(x - r.x) <= r.plazaHalf && Math.abs(z - r.z) <= r.plazaHalf);

    const cuts = new Map<string, Cut[]>();
    for (const s of strips) cuts.set(s.id, []);
    // Junctions: interior crossings of a ns strip with an ew strip, outside roundabout plazas.
    for (const a of strips) {
      if (a.axis !== 'ns') continue;
      for (const b of strips) {
        if (b.axis !== 'ew') continue;
        const x = a.c;
        const z = b.c;
        if (!(z > a.from + 1 && z < a.to - 1 && x > b.from + 1 && x < b.to - 1)) continue;
        if (inPlaza(x, z)) continue;
        const j = this.junctions.length;
        this.junctions.push({
          id: j,
          owner: cityId,
          x,
          z,
          signalled: a.kind === 'avenue' || b.kind === 'avenue',
          approaches: [],
        });
        cuts.get(a.id)!.push({ t: z, trimBefore: b.hw, trimAfter: b.hw, junction: j });
        cuts.get(b.id)!.push({ t: x, trimBefore: a.hw, trimAfter: a.hw, junction: j });
      }
    }
    // Roundabout plazas cut the strips that run through them. The cut ends are dead ends.
    for (const rb of plan.roundabouts) {
      for (const s of strips) {
        if (s.axis === 'ns' && Math.abs(s.c - rb.x) <= rb.plazaHalf) {
          cuts.get(s.id)!.push({ t: rb.z - rb.plazaHalf, trimBefore: 0, trimAfter: 0, junction: -1 });
          cuts.get(s.id)!.push({ t: rb.z + rb.plazaHalf, trimBefore: 0, trimAfter: 0, junction: -1 });
        }
        if (s.axis === 'ew' && Math.abs(s.c - rb.z) <= rb.plazaHalf) {
          cuts.get(s.id)!.push({ t: rb.x - rb.plazaHalf, trimBefore: 0, trimAfter: 0, junction: -1 });
          cuts.get(s.id)!.push({ t: rb.x + rb.plazaHalf, trimBefore: 0, trimAfter: 0, junction: -1 });
        }
      }
    }

    // Segments between consecutive cuts, with two lanes in each direction.
    for (const s of strips) {
      const list = cuts.get(s.id)!.slice().sort((p, q) => p.t - q.t);
      const all: Cut[] = [{ t: s.from, trimBefore: 0, trimAfter: 0, junction: -1 }, ...list, { t: s.to, trimBefore: 0, trimAfter: 0, junction: -1 }];
      for (let i = 0; i + 1 < all.length; i++) {
        const a = all[i]!;
        const c = all[i + 1]!;
        const t0 = a.t + a.trimAfter;
        const t1 = c.t - c.trimBefore;
        if (t1 - t0 < 1.0) continue;
        const seg: Segment = {
          key: `${cityId}:${s.id}:${i}`,
          strip: s,
          owner: cityId,
          t0,
          t1,
          jLo: a.junction,
          jHi: c.junction,
          lanes: new Map(),
        };
        for (const dir of [1, -1] as const) {
          for (let index = 0; index < LANE_OFFSET.length; index++) {
            seg.lanes.set(laneKey(dir, index), this.stripLane(seg, dir, index));
          }
        }
        for (const dir of [1, -1] as const) {
          const l0 = this.lanes[seg.lanes.get(laneKey(dir, 0))!]!;
          const l1 = this.lanes[seg.lanes.get(laneKey(dir, 1))!]!;
          l0.adjacent = l1.id;
          l1.adjacent = l0.id;
        }
        this.segments.push(seg);
      }
    }

    // Approach lanes arrive at a junction at their high end (dir +1) or low end (dir -1).
    for (const seg of this.segments) {
      if (seg.owner !== cityId) continue;
      for (const dir of [1, -1] as const) {
        const j = dir === 1 ? seg.jHi : seg.jLo;
        if (j < 0) continue;
        for (let index = 0; index < LANE_OFFSET.length; index++) {
          const lid = seg.lanes.get(laneKey(dir, index))!;
          this.lanes[lid]!.entry = j;
          this.junctions[j]!.approaches.push(lid);
        }
      }
    }
    // Junction connectors: each arriving lane to the lanes leaving that junction.
    for (const j of this.junctions) {
      if (j.owner !== cityId) continue;
      for (const lid of j.approaches) this.connectJunction(j.id, lid);
    }
  }

  private stripLane(seg: Segment, dir: 1 | -1, index: number): number {
    const s = seg.strip;
    const ns = s.axis === 'ns';
    // Right-hand traffic: the lane sits to the right of the travel direction d, which is (-dz, dx).
    const dx = ns ? 0 : dir;
    const dz = ns ? dir : 0;
    const off = s.hw * LANE_OFFSET[index]!;
    const rx = -dz * off;
    const rz = dx * off;
    const ta = dir === 1 ? seg.t0 : seg.t1;
    const tb = dir === 1 ? seg.t1 : seg.t0;
    const speed = s.kind === 'avenue' ? SPEED.avenue : s.kind === 'highway' ? SPEED.highway : SPEED.street;
    return this.push({
      source: 'strip',
      owner: seg.owner,
      road: s.id,
      dir,
      index,
      axis: s.axis,
      speedLimit: speed,
      xs: ns ? [s.c + rx, s.c + rx] : [ta + rx, tb + rx],
      zs: ns ? [ta + rz, tb + rz] : [s.c + rz, s.c + rz],
    });
  }

  /** Connectors from an arriving lane to the lanes leaving its junction (no U-turns). */
  private connectJunction(j: number, lid: number): void {
    const jn = this.junctions[j]!;
    const L = this.lanes[lid]!;
    const end = { x: L.xs[L.xs.length - 1]!, z: L.zs[L.zs.length - 1]! };
    for (const O of this.lanes) {
      if (O.source !== 'strip' || O.owner !== L.owner) continue;
      if (Math.hypot(O.xs[0]! - jn.x, O.zs[0]! - jn.z) > 40) continue;
      const sameRoad = O.road === L.road;
      const straight = sameRoad && O.dir === L.dir && O.index === L.index;
      const turn = !sameRoad && O.index === TURN_LANE && L.index === TURN_LANE;
      if (!straight && !turn) continue;
      if (Math.hypot(end.x - jn.x, end.z - jn.z) > 40) continue;
      L.next.push(this.connector(j, L, O, straight));
    }
  }

  private connector(j: number, L: GLane, O: GLane, straight: boolean): number {
    const jn = this.junctions[j]!;
    const p0 = { x: L.xs[L.xs.length - 1]!, z: L.zs[L.zs.length - 1]! };
    const p2 = { x: O.xs[0]!, z: O.zs[0]! };
    const c = straight ? null : { x: jn.x, z: jn.z };
    const { xs, zs } = curveThrough(p0, c, p2);
    return this.push({
      source: 'connector',
      owner: L.owner,
      road: `junction-${j}`,
      dir: 1,
      index: L.index,
      axis: 'junction',
      speedLimit: straight ? SPEED.junction * 1.4 : SPEED.junction,
      xs,
      zs,
      junction: j,
      next: [O.id],
    });
  }

  connection(c: ConnectionInput): void {
    const S = c.samples;
    const lanesPer = Math.min(c.lanesPerDirection, LANE_OFFSET.length);
    for (const dir of [1, -1] as const) {
      const pts = dir === 1 ? S.slice() : S.slice().reverse();
      const ids: number[] = [];
      for (let index = 0; index < lanesPer; index++) {
        const xs: number[] = [];
        const zs: number[] = [];
        for (const p of pts) {
          const tx = dir === 1 ? p.tx : -p.tx;
          const tz = dir === 1 ? p.tz : -p.tz;
          const off = p.hw * LANE_OFFSET[index]!;
          xs.push(p.x - tz * off);
          zs.push(p.z + tx * off);
        }
        ids.push(
          this.push({
            source: 'connection',
            owner: c.id,
            road: c.id,
            dir,
            index,
            axis: 'conn',
            // Base limit; the traffic model slows the ends (see connectionLimitAt).
            speedLimit: SPEED.connection,
            xs,
            zs,
          }),
        );
      }
      if (ids.length === 2) {
        this.lanes[ids[0]!]!.adjacent = ids[1]!;
        this.lanes[ids[1]!]!.adjacent = ids[0]!;
      }
    }
  }

  /**
   * Joins connection ends to the city lanes that meet them at the city exits. Joins need the
   * same lane index, endpoints within JOIN_M and matching directions.
   */
  linkConnections(): void {
    const connLanes = this.lanes.filter((l) => l.source === 'connection');
    const cityLanes = this.lanes.filter((l) => l.source === 'strip');
    for (const cl of connLanes) {
      const n = cl.xs.length - 1;
      const ex = cl.xs[n]!;
      const ez = cl.zs[n]!;
      const edx = ex - cl.xs[n - 1]!;
      const edz = ez - cl.zs[n - 1]!;
      for (const city of cityLanes) {
        const sx = city.xs[0]!;
        const sz = city.zs[0]!;
        if (Math.hypot(sx - ex, sz - ez) > JOIN_M) continue;
        if (alignment(edx, edz, city.xs[1]! - sx, city.zs[1]! - sz) <= 0.8) continue;
        cl.next.push(city.id);
      }
    }
    for (const cl of connLanes) {
      const sx = cl.xs[0]!;
      const sz = cl.zs[0]!;
      const sdx = cl.xs[1]! - sx;
      const sdz = cl.zs[1]! - sz;
      for (const city of cityLanes) {
        const m = city.xs.length - 1;
        const ex = city.xs[m]!;
        const ez = city.zs[m]!;
        if (Math.hypot(ex - sx, ez - sz) > JOIN_M) continue;
        if (alignment(ex - city.xs[m - 1]!, ez - city.zs[m - 1]!, sdx, sdz) <= 0.8) continue;
        city.next.push(cl.id);
      }
    }
  }

  /** Lengths, curvature and signal data; every lane without a successor gets a U-turn. */
  finish(): void {
    for (const l of this.lanes) {
      if ((l.source === 'strip' || l.source === 'connection') && l.next.length === 0) {
        const opp = this.oppositeOf(l);
        if (opp !== -1) l.next.push(this.uturn(l, this.lanes[opp]!));
      }
    }
    for (const l of this.lanes) {
      let cum = 0;
      l.cum = [0];
      for (let i = 1; i < l.xs.length; i++) {
        cum += Math.hypot(l.xs[i]! - l.xs[i - 1]!, l.zs[i]! - l.zs[i - 1]!);
        l.cum.push(cum);
      }
      l.length = cum;
      l.kappa = curvature(l.xs, l.zs);
      l.stopS = Math.max(0, l.length - 1.5);
      if (l.entry >= 0 && this.junctions[l.entry]!.signalled) {
        l.signalGroup = l.axis === 'ns' ? 'ns' : 'ew';
      }
    }
  }

  /** The lane running the other way, on the same road, starting where this lane ends. */
  private oppositeOf(l: GLane): number {
    const ex = l.xs[l.xs.length - 1]!;
    const ez = l.zs[l.zs.length - 1]!;
    for (const o of this.lanes) {
      if (o.index !== l.index || o.dir === l.dir) continue;
      if (o.source === 'strip' && l.source === 'strip' && o.road === l.road) {
        if (Math.hypot(o.xs[0]! - ex, o.zs[0]! - ez) < 30) return o.id;
      }
      if (o.source === 'connection' && l.source === 'connection' && o.owner === l.owner) {
        if (Math.hypot(o.xs[0]! - ex, o.zs[0]! - ez) < 30) return o.id;
      }
    }
    return -1;
  }

  private uturn(from: GLane, to: GLane): number {
    const p0 = { x: from.xs[from.xs.length - 1]!, z: from.zs[from.zs.length - 1]! };
    const p2 = { x: to.xs[0]!, z: to.zs[0]! };
    const mid = { x: (p0.x + p2.x) / 2, z: (p0.z + p2.z) / 2 };
    const { xs, zs } = curveThrough(p0, mid, p2);
    return this.push({
      source: 'uturn',
      owner: from.owner,
      road: from.road,
      dir: 1,
      index: from.index,
      axis: 'junction',
      speedLimit: SPEED.junction,
      xs,
      zs,
      next: [to.id],
    });
  }

  private push(p: Omit<GLane, 'id' | 'cum' | 'kappa' | 'length' | 'next' | 'adjacent' | 'junction' | 'entry' | 'signalGroup' | 'stopS'> & { junction?: number; next?: number[] }): number {
    const id = this.lanes.length;
    this.lanes.push({
      ...p,
      id,
      cum: [],
      kappa: [],
      length: 0,
      next: p.next ?? [],
      adjacent: -1,
      junction: p.junction ?? -1,
      entry: -1,
      signalGroup: null,
      stopS: 0,
    });
    return id;
  }
}

/** Speed limit at a distance along a lane: intercity ends are slower (exit and merge). */
export function limitAt(lane: GLane, s: number): number {
  if (lane.source !== 'connection') return lane.speedLimit;
  const fromEnd = Math.min(s, lane.length - s);
  return fromEnd < 250 ? SPEED.connectionNearExit : lane.speedLimit;
}

/** Points along a quadratic curve from p0 to p2 through control c (or a straight line when c is null). */
function curveThrough(p0: { x: number; z: number }, c: { x: number; z: number } | null, p2: { x: number; z: number }): { xs: number[]; zs: number[] } {
  if (c === null) return { xs: [p0.x, p2.x], zs: [p0.z, p2.z] };
  const xs: number[] = [];
  const zs: number[] = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    const a = (1 - t) * (1 - t);
    const b = 2 * (1 - t) * t;
    const d = t * t;
    xs.push(a * p0.x + b * c.x + d * p2.x);
    zs.push(a * p0.z + b * c.z + d * p2.z);
  }
  return { xs, zs };
}

function alignment(ax: number, az: number, bx: number, bz: number): number {
  const la = Math.hypot(ax, az);
  const lb = Math.hypot(bx, bz);
  if (la < 1e-9 || lb < 1e-9) return 0;
  return (ax * bx + az * bz) / (la * lb);
}

/** Curvature (1/m) at each vertex, from the turning angle over the neighbouring segments. */
export function curvature(xs: readonly number[], zs: readonly number[]): number[] {
  const n = xs.length;
  const k = new Array<number>(n).fill(0);
  for (let i = 1; i < n - 1; i++) {
    const a1 = Math.atan2(xs[i]! - xs[i - 1]!, zs[i]! - zs[i - 1]!);
    const a2 = Math.atan2(xs[i + 1]! - xs[i]!, zs[i + 1]! - zs[i]!);
    let d = a2 - a1;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    const ds = (Math.hypot(xs[i + 1]! - xs[i]!, zs[i + 1]! - zs[i]!) + Math.hypot(xs[i]! - xs[i - 1]!, zs[i]! - zs[i - 1]!)) / 2;
    k[i] = ds > 1e-6 ? Math.abs(d) / ds : 0;
  }
  if (n > 1) {
    k[0] = k[1]!;
    k[n - 1] = k[n - 2]!;
  }
  return k;
}

function buildGrid(lanes: readonly GLane[], cell: number): Map<number, number[]> {
  const cells = new Map<number, number[]>();
  for (const l of lanes) {
    const seen = new Set<number>();
    for (let i = 0; i < l.xs.length; i++) {
      const key = cellKey(Math.floor(l.xs[i]! / cell), Math.floor(l.zs[i]! / cell));
      if (seen.has(key)) continue;
      seen.add(key);
      let arr = cells.get(key);
      if (!arr) {
        arr = [];
        cells.set(key, arr);
      }
      arr.push(l.id);
    }
  }
  return cells;
}

export function cellKey(ix: number, iz: number): number {
  return (ix + 20000) * 40000 + (iz + 20000);
}
