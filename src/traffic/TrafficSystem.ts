import { mulberry32, clamp } from '../core/random';
import type { GroundCircle } from '../vehicle/WorldColliders';
import { cellKey, limitAt, type GLane, type RoadGraph } from './roadGraph';
import {
  CATEGORIES,
  CITY_DENSITY,
  CITY_MIX,
  DEFAULT_TIMING,
  HIGHWAY_MIX,
  idmAccel,
  laneChangeSafe,
  mustStop,
  speedLimitAtDistance,
  pickCategory,
  signalState,
  type CategorySpec,
  type SignalTiming,
  type TrafficDensity,
  type VehicleCategory,
} from './trafficModel';

/*
 * AI traffic simulation on the real road graph. Pure logic: the renderer reads the poses.
 *
 * Each vehicle follows a lane with the Intelligent Driver Model, so it keeps a safe gap to
 * the car in front, brakes for red and yellow signals and for the player, and slows for
 * curves. Vehicles on different roads share the same network, so they meet at junctions and
 * follow the same connectors. Far vehicles update less often; the nearest ones update every
 * frame.
 */

/** Total active vehicles at each density setting (before per-city shares). */
export const GLOBAL_CAP: Record<TrafficDensity, number> = { low: 18, medium: 32, high: 48 };
export const PLAYER_LENGTH = 4.6;
const NEAR_M = 120;
const MID_M = 300;
const MID_STEP = 1 / 20;
const FAR_STEP = 1 / 6;
const SPAWN_MIN_M = 110;
const SPAWN_MAX_M = 260;
const DESPAWN_M = 330;
const VIEW_M = 230;
const VIEW_COS = Math.cos((55 * Math.PI) / 180);
const LANE_CHANGE_S = 2.5;
const MAX_WAIT_S = 45;
const DENSITY_WEIGHT_MAX = 1.3;
/** Lateral acceleration limit for traffic through curves (m/s²). */
const TRAFFIC_LATERAL = 4.5;
/** Comfortable braking used to plan for curves and junctions ahead (m/s²). */
const PLAN_DECEL = 2.5;
const HORIZON_M = 60;
const JUNCTION_WINDOW_M = 30;
const CONFLICT_M = 10;

export interface TrafficPlayer {
  x: number;
  z: number;
  heading: number;
  speed: number;
}

export interface TrafficVehicle {
  id: number;
  alive: boolean;
  spec: CategorySpec;
  cat: VehicleCategory;
  colour: string;
  /** Per-vehicle size variation, multiplies the category size. */
  sw: number;
  sh: number;
  sl: number;
  owner: string;
  lane: number;
  s: number;
  v: number;
  desired: number;
  nextLane: number;
  changeTo: number;
  changeT: number;
  indicator: 'left' | 'right' | 'none';
  /** True while the car is slowing noticeably (brake lamps). */
  braking: boolean;
  junctionIn: number;
  /** Seconds since the vehicle entered its junction (for right-of-way inside it). */
  junctionT: number;
  /** Lane id of a signal the vehicle committed to pass on yellow (-1 when none). */
  goLane: number;
  halted: boolean;
  wait: number;
  accum: number;
  laneCd: number;
  rnd: () => number;
  /** Pose in world metres and radians (heading: forward is (sin h, cos h)). */
  x: number;
  z: number;
  heading: number;
  /** Distance to the player at the last frame (for the update schedule). */
  dPlayer: number;
}

export interface TrafficStats {
  enabled: boolean;
  density: TrafficDensity;
  active: number;
  cap: number;
  byOwner: Record<string, number>;
  byCategory: Record<string, number>;
  spawned: number;
  despawned: number;
  stuckDespawned: number;
  uturns: number;
  laneChanges: number;
  signalStops: number;
  yields: number;
  playerBrakes: number;
  integrations: number;
  updateMs: number;
}

export interface TrafficOptions {
  seed: number;
  timing?: SignalTiming;
  /** True when a point is inside streamed-in area (or outside every city). */
  isLoaded: (x: number, z: number) => boolean;
}

function emptyStats(): TrafficStats {
  return {
    enabled: false, density: 'medium', active: 0, cap: 0, byOwner: {}, byCategory: {},
    spawned: 0, despawned: 0, stuckDespawned: 0, uturns: 0, laneChanges: 0, signalStops: 0,
    yields: 0, playerBrakes: 0, integrations: 0, updateMs: 0,
  };
}

export class TrafficSystem {
  enabled = true;
  density: TrafficDensity = 'medium';
  readonly vehicles: TrafficVehicle[] = [];
  private readonly pool: TrafficVehicle[] = [];
  private readonly rnd: () => number;
  private readonly timing: SignalTiming;
  private readonly isLoaded: (x: number, z: number) => boolean;
  private time = 0;
  private spawnT = 0;
  private despawnT = 0;
  private nextId = 1;
  /** 1 for lanes a car may spawn on. */
  private readonly spawnOk: Uint8Array;
  private readonly stats: TrafficStats;
  private emaMs = 0;
  private counters = { spawned: 0, despawned: 0, stuck: 0, uturns: 0, laneChanges: 0, signalStops: 0, yields: 0, playerBrakes: 0, integrations: 0 };
  private readonly playerCache = new Map<number, { s: number; d: number } | null>();
  private player: TrafficPlayer = { x: 0, z: 0, heading: 0, speed: 0 };

  constructor(
    private readonly graph: RoadGraph,
    opts: TrafficOptions,
  ) {
    this.rnd = mulberry32(opts.seed);
    this.timing = opts.timing ?? DEFAULT_TIMING;
    this.isLoaded = opts.isLoaded;
    this.spawnOk = new Uint8Array(graph.lanes.length);
    for (const id of graph.spawnable) this.spawnOk[id] = 1;
    this.stats = emptyStats();
  }

  // ------------------------------------------------------------- public API

  /** Per frame: spawns, despawns and moves vehicles. Cheap when traffic is off. */
  update(dt: number, player: TrafficPlayer): void {
    this.player = player;
    if (!this.enabled) {
      if (this.vehicles.length > 0) this.clear();
      return;
    }
    const t0 = performance.now();
    this.time += dt;
    this.spawnT += dt;
    this.despawnT += dt;
    if (this.spawnT >= 0.4) {
      this.spawnT = 0;
      this.trySpawn();
    }
    if (this.despawnT >= 0.5) {
      this.despawnT = 0;
      this.despawnFar();
    }
    this.playerCache.clear();
    for (const v of this.vehicles) this.advance(v, dt);
    const ms = performance.now() - t0;
    this.emaMs = this.emaMs === 0 ? ms : this.emaMs * 0.95 + ms * 0.05;
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    if (!on) this.clear();
  }

  setDensity(d: TrafficDensity): void {
    this.density = d;
  }

  /** Total cap for the current density. */
  get cap(): number {
    return this.enabled ? GLOBAL_CAP[this.density] : 0;
  }

  /** Removes every vehicle and returns it to the pool. */
  clear(): void {
    for (const v of this.vehicles) {
      v.alive = false;
      this.pool.push(v);
    }
    this.vehicles.length = 0;
  }

  /**
   * Fills `out` with collision circles for vehicles within `radius` of the point (the player).
   * The car's existing collision resolution pushes the player out of them.
   */
  collisionCircles(out: GroundCircle[], x: number, z: number, radius: number): void {
    out.length = 0;
    for (const v of this.vehicles) {
      const dx = v.x - x;
      const dz = v.z - z;
      if (dx * dx + dz * dz > radius * radius) continue;
      const half = (v.spec.length * v.sl) / 2 - (v.spec.width * v.sw) / 2;
      const r = (v.spec.width * v.sw) / 2;
      const fx = Math.sin(v.heading);
      const fz = Math.cos(v.heading);
      out.push({ cx: v.x + fx * half, cz: v.z + fz * half, r });
      out.push({ cx: v.x - fx * half, cz: v.z - fz * half, r });
    }
  }

  get activeCount(): number {
    return this.vehicles.length;
  }

  getStats(): TrafficStats {
    const byOwner: Record<string, number> = {};
    const byCategory: Record<string, number> = {};
    for (const v of this.vehicles) {
      byOwner[v.owner] = (byOwner[v.owner] ?? 0) + 1;
      byCategory[v.cat] = (byCategory[v.cat] ?? 0) + 1;
    }
    const c = this.counters;
    Object.assign(this.stats, {
      enabled: this.enabled,
      density: this.density,
      active: this.vehicles.length,
      cap: this.cap,
      byOwner,
      byCategory,
      spawned: c.spawned,
      despawned: c.despawned,
      stuckDespawned: c.stuck,
      uturns: c.uturns,
      laneChanges: c.laneChanges,
      signalStops: c.signalStops,
      yields: c.yields,
      playerBrakes: c.playerBrakes,
      integrations: c.integrations,
      updateMs: this.emaMs,
    });
    return this.stats;
  }

  /** Vehicles currently in front of the player, used by the view checks and by tests. */
  inView(x: number, z: number): boolean {
    const dx = x - this.player.x;
    const dz = z - this.player.z;
    const d = Math.hypot(dx, dz);
    if (d > VIEW_M) return false;
    if (d < 1e-6) return true;
    const fx = Math.sin(this.player.heading);
    const fz = Math.cos(this.player.heading);
    return (dx * fx + dz * fz) / d >= VIEW_COS;
  }

  // ------------------------------------------------------------ spawning

  private trySpawn(): void {
    if (!this.enabled) return;
    for (let attempt = 0; attempt < 10 && this.vehicles.length < this.cap; attempt++) {
      // A random point in the spawn ring around the player, then a spawnable lane near it.
      const ang = this.rnd() * Math.PI * 2;
      const rad = SPAWN_MIN_M + this.rnd() * (SPAWN_MAX_M - SPAWN_MIN_M);
      const lid = this.laneNear(this.player.x + Math.cos(ang) * rad, this.player.z + Math.sin(ang) * rad);
      if (lid < 0) continue;
      const lane = this.graph.lanes[lid]!;
      const owner = lane.owner;
      // City density is a spawn weight: busier cities accept more of their lanes.
      const weight = owner === 'connection' ? 0.5 : CITY_DENSITY[owner] ?? 1;
      if (this.rnd() * DENSITY_WEIGHT_MAX > weight) continue;
      const s = this.rnd() * lane.length;
      const p = poseOn(lane, s);
      const d = Math.hypot(p.x - this.player.x, p.z - this.player.z);
      if (d < SPAWN_MIN_M || d > SPAWN_MAX_M) continue;
      // Never pop a car into view.
      if (this.inView(p.x, p.z) && d < VIEW_M) continue;
      if (!this.isLoaded(p.x, p.z)) continue;
      if (this.vehicles.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < 18)) continue;
      const mix = owner === 'connection' ? HIGHWAY_MIX : CITY_MIX[owner] ?? HIGHWAY_MIX;
      const cat = pickCategory(mix, this.rnd());
      const v = this.acquire(cat, owner, lid, s);
      v.v = lane.speedLimit * v.desired * v.spec.speedFactor * (0.75 + this.rnd() * 0.2);
      this.vehicles.push(v);
      this.counters.spawned++;
    }
  }

  /** A random spawnable lane passing through the grid cell at (x, z), or -1. */
  private laneNear(x: number, z: number): number {
    const cell = this.graph.cell;
    const lanes = this.graph.cells.get(cellKey(Math.floor(x / cell), Math.floor(z / cell)));
    if (!lanes || lanes.length === 0) return -1;
    const id = lanes[Math.floor(this.rnd() * lanes.length)]!;
    return this.spawnOk[id] ? id : -1;
  }

  private acquire(cat: VehicleCategory, owner: string, lane: number, s: number): TrafficVehicle {
    const spec = CATEGORIES[cat];
    const v = this.pool.pop() ?? this.blank();
    v.id = this.nextId++;
    v.alive = true;
    v.spec = spec;
    v.cat = cat;
    v.colour = spec.palette[Math.floor(this.rnd() * spec.palette.length)]!;
    if (owner === 'metro' && cat === 'sedan' && this.rnd() < 0.5) v.colour = '#f7c600'; // taxi
    v.sw = 0.96 + this.rnd() * 0.08;
    v.sh = 0.96 + this.rnd() * 0.08;
    v.sl = 0.97 + this.rnd() * 0.06;
    v.owner = owner;
    v.lane = lane;
    v.s = s;
    v.v = 0;
    v.desired = 0.9 + this.rnd() * 0.18;
    v.nextLane = -1;
    v.changeTo = -1;
    v.changeT = 0;
    v.indicator = 'none';
    v.braking = false;
    v.junctionIn = -1;
    v.junctionT = 0;
    v.goLane = -1;
    v.halted = false;
    v.wait = 0;
    v.accum = 0;
    v.laneCd = this.rnd() * 0.6;
    v.rnd = mulberry32(Math.floor(this.rnd() * 1e9));
    v.dPlayer = 999;
    const p = poseOn(this.graph.lanes[lane]!, s);
    v.x = p.x;
    v.z = p.z;
    v.heading = p.heading;
    return v;
  }

  private blank(): TrafficVehicle {
    return {
      id: 0,
      alive: false,
      spec: CATEGORIES.sedan,
      cat: 'sedan',
      colour: '#ffffff',
      sw: 1,
      sh: 1,
      sl: 1,
      owner: 'king',
      lane: 0,
      s: 0,
      v: 0,
      desired: 1,
      nextLane: -1,
      changeTo: -1,
      changeT: 0,
      indicator: 'none',
      braking: false,
      junctionIn: -1,
      junctionT: 0,
      goLane: -1,
      halted: false,
      wait: 0,
      accum: 0,
      laneCd: 0,
      rnd: () => 0.5,
      x: 0,
      z: 0,
      heading: 0,
      dPlayer: 999,
    };
  }

  /** Removes vehicles that are far away, stuck, or on an unloaded area, never one in view. */
  private despawnFar(): void {
    // Over the cap (density lowered): remove the farthest vehicles that are out of view.
    if (this.vehicles.length > this.cap) {
      const victims = this.vehicles
        .map((v) => ({ v, d: Math.hypot(v.x - this.player.x, v.z - this.player.z) }))
        .sort((a, b) => b.d - a.d);
      for (const { v } of victims) {
        if (this.vehicles.length <= this.cap) break;
        if (this.inView(v.x, v.z)) continue;
        this.remove(this.vehicles.indexOf(v)); // by identity: remove() swaps the last car into the slot
      }
    }
    for (let i = this.vehicles.length - 1; i >= 0; i--) {
      const v = this.vehicles[i]!;
      const d = Math.hypot(v.x - this.player.x, v.z - this.player.z);
      if (this.inView(v.x, v.z)) continue;
      const far = d > DESPAWN_M;
      const unloaded = d > 150 && !this.isLoaded(v.x, v.z);
      const stuck = v.wait > MAX_WAIT_S;
      if (far || unloaded || stuck) {
        if (stuck) this.counters.stuck++;
        this.remove(i);
      }
    }
  }

  private remove(i: number): void {
    const v = this.vehicles[i]!;
    v.alive = false;
    this.vehicles[i] = this.vehicles[this.vehicles.length - 1]!;
    this.vehicles.pop();
    this.pool.push(v);
    this.counters.despawned++;
  }

  // ------------------------------------------------------------- movement

  /** Moves one vehicle, on the schedule its distance from the player allows. */
  private advance(v: TrafficVehicle, dt: number): void {
    v.accum += dt;
    v.dPlayer = Math.hypot(v.x - this.player.x, v.z - this.player.z);
    const step = v.dPlayer < NEAR_M ? 0 : v.dPlayer < MID_M ? MID_STEP : FAR_STEP;
    if (v.accum < step) return;
    const h = v.accum;
    v.accum = 0;
    this.integrate(v, h);
    this.counters.integrations++;
  }

  private integrate(v: TrafficVehicle, dt: number): void {
    const lanes = this.graph.lanes;
    let lane = lanes[v.lane]!;

    // Route: choose the next lane once, from the lane's successors (junction connectors, U-turns, joins).
    if (v.nextLane < 0) v.nextLane = this.chooseNext(v, lane);

    v.laneCd -= dt;
    if (v.laneCd <= 0) {
      v.laneCd = 0.6;
      this.considerLaneChange(v, lane);
    }

    const lead = this.leader(v, lane);
    let gap = lead.gap;
    let dv = lead.dv;
    if (lead.player) {
      if (lead.gap < 15) this.counters.playerBrakes++;
    }

    const v0 = this.desiredSpeed(v, lane);

    // Junctions: signals, then yielding to traffic already inside the junction.
    const j = lane.entry;
    const stopLine = lane.stopS - v.s;
    const halfLen = (v.spec.length * v.sl) / 2;
    if (j >= 0 && stopLine > -0.5 && stopLine < 80) {
      let mustHalt = false;
      if (lane.signalGroup !== null) {
        const state = signalState(this.time, j, lane.signalGroup, this.timing);
        if (state === 'yellow') {
          // Decide once, on the first yellow frame, then keep the decision: no braking back and forth.
          if (v.goLane === lane.id) mustHalt = false;
          else {
            mustHalt = mustStop(state, stopLine, v.v, this.timing.yellowS, 0);
            if (!mustHalt) v.goLane = lane.id;
          }
        } else {
          // Red: stop unless already on the line. The slack covers the distance moved in this update.
          mustHalt = mustStop(state, stopLine, v.v, this.timing.yellowS, 0.5 + 2 * v.v * dt);
        }
      }
      if (!mustHalt && stopLine > 0.5 && stopLine < JUNCTION_WINDOW_M && this.junctionOccupied(j, v)) {
        this.counters.yields++;
        mustHalt = true;
      }
      if (!mustHalt && stopLine > 0.5 && stopLine < JUNCTION_WINDOW_M && this.downstreamBlocked(v)) mustHalt = true;
      if (mustHalt && stopLine > 0.5) {
        const g = stopLine - halfLen;
        if (g < gap) {
          gap = Math.max(g, -0.5);
          dv = v.v;
        }
        if (!v.halted) this.counters.signalStops++;
        v.halted = true;
      } else {
        v.halted = false;
      }
    } else {
      v.halted = false;
    }

    const acc = clamp(idmAccel(v.v, Math.max(v0, 0.5), gap, dv, v.spec), -8, v.spec.aMax);
    v.v = Math.max(0, v.v + acc * dt);
    v.braking = acc < -1.0 || v.halted;
    v.wait = v.v < 0.3 ? v.wait + dt : 0;
    const prevS = v.s;
    v.s += v.v * dt;
    // Safety guard: never advance into another car. If the new spot overlaps a car, the car
    // holds its place and brakes at most at the emergency limit. It is not moved or teleported.
    if (v.s <= lane.length && this.overlapsAt(v, lane, v.s)) {
      v.s = prevS;
      v.v = Math.max(0, v.v - 8 * dt);
      this.counters.yields++;
    }

    // Cross into the next lane when the front of the lane is passed.
    while (v.s > lane.length && v.nextLane >= 0) {
      const over = v.s - lane.length;
      const nl = lanes[v.nextLane]!;
      if (nl.source === 'uturn') this.counters.uturns++;
      v.lane = nl.id;
      v.s = over;
      v.nextLane = -1;
      const wasIn = v.junctionIn;
      v.junctionIn = nl.source === 'connector' ? nl.junction : -1;
      if (v.junctionIn !== wasIn || v.junctionIn < 0) v.junctionT = 0;
      if (v.changeTo >= 0) {
        // A lane change that is still running when the lane ends completes now.
        v.changeTo = -1;
        v.changeT = 0;
        v.indicator = 'none';
      }
      lane = nl;
    }
    if (v.s > lane.length) v.s = lane.length;

    if (v.junctionIn >= 0) v.junctionT += dt;
    this.updateChange(v, dt);
    const p = this.poseNow(v);
    v.x = p.x;
    v.z = p.z;
    v.heading = p.heading;
  }

  /** Chooses the successor lane at random. U-turn lanes are used only when there is no other way on. */
  private chooseNext(v: TrafficVehicle, lane: GLane): number {
    if (lane.next.length === 0) return -1;
    if (lane.next.length === 1) return lane.next[0]!;
    const lanes = this.graph.lanes;
    const normal = lane.next.filter((id) => lanes[id]!.source !== 'uturn');
    const pick = normal.length > 0 ? normal : lane.next;
    return pick[Math.floor(v.rnd() * pick.length)]!;
  }

  /**
   * Target speed for this moment: the lower of the speed limit and the curve limit, looking
   * ahead along the lanes the car will travel. Each look-ahead point is reached at a speed
   * that can be braked to comfortably, so the car slows gradually before a bend or junction.
   */
  private desiredSpeed(v: TrafficVehicle, lane: GLane): number {
    const scale = v.desired * v.spec.speedFactor;
    const horizon = Math.max(HORIZON_M, (v.v * v.v) / (2 * PLAN_DECEL) + 20);
    let best = limitAt(lane, v.s) * scale;
    let walked = 0;
    let cur = lane;
    let from = v.s;
    let next = v.nextLane;
    for (let hops = 0; hops < 12 && walked < horizon; hops++) {
      const cum = cur.cum;
      for (let i = 0; i < cum.length; i++) {
        const sAt = cum[i]!;
        if (sAt < from) continue;
        const d = walked + (sAt - from);
        if (d > horizon) break;
        const k = cur.kappa[i] ?? 0;
        const curve = k > 1e-5 ? Math.sqrt(TRAFFIC_LATERAL / k) : Infinity;
        const lim = Math.min(curve, limitAt(cur, sAt) * scale);
        const allowed = speedLimitAtDistance(lim, d, PLAN_DECEL);
        if (allowed < best) best = allowed;
      }
      walked += cur.length - from;
      if (next < 0) break;
      cur = this.graph.lanes[next]!;
      from = 0;
      next = cur.next.length > 0 ? cur.next[0]! : -1;
    }
    return best;
  }

  /** Nearest vehicle or player ahead, in the same lane or its successor. */
  private leader(v: TrafficVehicle, lane: GLane): { gap: number; dv: number; player: boolean } {
    let best = Infinity;
    let bestV = v.v;
    let player = false;
    const len = (v.spec.length * v.sl) / 2;
    const nextId = v.nextLane;
    for (const o of this.vehicles) {
      if (o === v) continue;
      const olen = (o.spec.length * o.sl) / 2;
      let gap = Infinity;
      if (o.lane === v.lane || (v.changeTo >= 0 && o.lane === v.changeTo) || (o.changeTo === v.lane)) {
        if (o.s > v.s) gap = o.s - v.s - olen - len;
      }
      if (nextId >= 0 && o.lane === nextId && lane.length - v.s < 100) {
        gap = Math.min(gap, lane.length - v.s + o.s - olen - len);
      }
      if (gap < best) {
        best = gap;
        bestV = o.v;
        player = false;
      }
    }
    // Inside a junction, cross traffic: a car that entered the junction earlier has right of
    // way, so a later car keeps a gap to any such car within a few metres, from either side.
    // Only earlier cars count, so the rule cannot deadlock.
    if (v.junctionIn >= 0) {
      for (const o of this.vehicles) {
        if (o === v || o.junctionIn !== v.junctionIn) continue;
        const earlier = o.junctionT > v.junctionT || (o.junctionT === v.junctionT && o.id < v.id);
        if (!earlier) continue;
        const d = Math.hypot(o.x - v.x, o.z - v.z);
        if (d > CONFLICT_M) continue;
        // Centre distance minus the two car half-widths (cars are about 1.8 m wide).
        const g = d - 2.6;
        if (g < best) {
          best = g;
          bestV = o.v;
          player = false;
        }
      }
    }
    // The player, when its projection onto this lane lies ahead.
    const dx = this.player.x - v.x;
    const dz = this.player.z - v.z;
    if (dx * dx + dz * dz < 80 * 80) {
      const pr = this.projectPlayer(v.lane, lane);
      if (pr && pr.d < 2.6 && pr.s > v.s) {
        const g = pr.s - v.s - PLAYER_LENGTH / 2 - len;
        if (g < best) {
          best = g;
          bestV = this.player.speed;
          player = true;
        }
      }
    }
    return { gap: best, dv: v.v - bestV, player };
  }

  /** Projection of the player onto a lane, cached for this frame. */
  private projectPlayer(laneId: number, lane: GLane): { s: number; d: number } | null {
    if (this.playerCache.has(laneId)) return this.playerCache.get(laneId)!;
    const r = project(lane, this.player.x, this.player.z);
    this.playerCache.set(laneId, r);
    return r;
  }

  /** True when the car at distance s on its lane would overlap another car (centre distance under 2.2 m). */
  private overlapsAt(v: TrafficVehicle, lane: GLane, s: number): boolean {
    const p = poseOn(lane, s);
    for (const o of this.vehicles) {
      if (o === v) continue;
      if (Math.hypot(o.x - p.x, o.z - p.z) < 2.2) return true;
    }
    return false;
  }

  /** True when another vehicle is already inside junction j. */
  private junctionOccupied(j: number, self: TrafficVehicle): boolean {
    for (const o of this.vehicles) {
      if (o !== self && o.junctionIn === j) return true;
    }
    return false;
  }

  /** True when the lane after the connector the vehicle is about to enter is still occupied. */
  private downstreamBlocked(v: TrafficVehicle): boolean {
    if (v.nextLane < 0) return false;
    const c = this.graph.lanes[v.nextLane]!;
    if (c.source !== 'connector' || c.next.length === 0) return false;
    const out = c.next[0]!;
    for (const o of this.vehicles) {
      if (o === v) continue;
      if (o.lane === out && o.s < 9) return true;
    }
    return false;
  }

  // ------------------------------------------------------------ lane change

  private considerLaneChange(v: TrafficVehicle, lane: GLane): void {
    if (v.changeTo >= 0 || v.junctionIn >= 0) return;
    if (lane.adjacent < 0 || lane.source === 'connector' || lane.source === 'uturn') return;
    if (lane.length - v.s < 80) return; // no lane changes near a junction
    const lead = this.leader(v, lane);
    const leaderV = v.v - lead.dv;
    const slow = lead.gap < 35 && leaderV < lane.speedLimit * v.desired * v.spec.speedFactor * 0.85;
    const target = this.graph.lanes[lane.adjacent]!;
    if (slow && lane.index === 0) {
      if (this.laneGaps(v, target)) this.startChange(v, target);
      return;
    }
    // Back to the outer lane once the overtake is done and it is clear ahead.
    if (!slow && lane.index === 1 && lead.gap > 60) {
      const outer = this.graph.lanes[lane.adjacent]!;
      if (this.laneGaps(v, outer)) this.startChange(v, outer);
    }
  }

  /** True when the target lane is clear ahead and behind, and the player is not in the gap. */
  private laneGaps(v: TrafficVehicle, target: GLane): boolean {
    let ahead = Infinity;
    let behind = Infinity;
    let behindV = 0;
    const len = (v.spec.length * v.sl) / 2;
    for (const o of this.vehicles) {
      if (o === v || (o.lane !== target.id && o.changeTo !== target.id)) continue;
      const olen = (o.spec.length * o.sl) / 2;
      const d = o.s - v.s;
      if (d >= 0) ahead = Math.min(ahead, d - olen - len);
      else if (-d - olen - len < behind) {
        behind = -d - olen - len;
        behindV = o.v;
      }
    }
    const pr = project(target, this.player.x, this.player.z);
    if (pr && pr.d < 4) {
      const d = pr.s - v.s;
      if (d >= 0) ahead = Math.min(ahead, d - PLAYER_LENGTH / 2 - len);
      else behind = Math.min(behind, -d - PLAYER_LENGTH / 2 - len);
    }
    return laneChangeSafe(ahead, behind, v.v, behindV);
  }

  private startChange(v: TrafficVehicle, target: GLane): void {
    v.changeTo = target.id;
    v.changeT = 0;
    v.indicator = target.index < this.graph.lanes[v.lane]!.index ? 'left' : 'right';
    this.counters.laneChanges++;
  }

  private updateChange(v: TrafficVehicle, dt: number): void {
    if (v.changeTo < 0) return;
    v.changeT += dt;
    if (v.changeT >= LANE_CHANGE_S) {
      v.lane = v.changeTo;
      v.changeTo = -1;
      v.changeT = 0;
      v.indicator = 'none';
      // The exit connector belongs to the lane the car left; choose one from the new lane.
      v.nextLane = this.chooseNext(v, this.graph.lanes[v.lane]!);
    }
  }

  // --------------------------------------------------------------- pose

  /** Pose at the current position, blended towards the target lane during a change. */
  private poseNow(v: TrafficVehicle): { x: number; z: number; heading: number } {
    const a = poseOn(this.graph.lanes[v.lane]!, v.s);
    if (v.changeTo < 0) return a;
    const b = poseOn(this.graph.lanes[v.changeTo]!, Math.min(v.s, this.graph.lanes[v.changeTo]!.length));
    const u = clamp(v.changeT / LANE_CHANGE_S, 0, 1);
    const w = u * u * (3 - 2 * u);
    return { x: a.x + (b.x - a.x) * w, z: a.z + (b.z - a.z) * w, heading: a.heading };
  }
}

/** Position and heading on a lane at distance s. */
export function poseOn(lane: GLane, s: number): { x: number; z: number; heading: number } {
  const cum = lane.cum;
  const sc = clamp(s, 0, lane.length);
  let lo = 0;
  let hi = cum.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid]! < sc) lo = mid + 1;
    else hi = mid;
  }
  const i = Math.max(1, lo);
  const a = i - 1;
  const seg = cum[i]! - cum[a]!;
  const t = seg > 1e-9 ? (sc - cum[a]!) / seg : 0;
  const x = lane.xs[a]! + (lane.xs[i]! - lane.xs[a]!) * t;
  const z = lane.zs[a]! + (lane.zs[i]! - lane.zs[a]!) * t;
  const heading = Math.atan2(lane.xs[i]! - lane.xs[a]!, lane.zs[i]! - lane.zs[a]!);
  return { x, z, heading };
}

/** Nearest point of a lane to (x, z): distance along the lane and lateral distance. */
export function project(lane: GLane, x: number, z: number): { s: number; d: number } | null {
  let best = Infinity;
  let bs = 0;
  for (let i = 1; i < lane.xs.length; i++) {
    const ax = lane.xs[i - 1]!;
    const az = lane.zs[i - 1]!;
    const bx = lane.xs[i]!;
    const bz = lane.zs[i]!;
    const dx = bx - ax;
    const dz = bz - az;
    const len2 = dx * dx + dz * dz;
    const t = len2 > 1e-9 ? clamp(((x - ax) * dx + (z - az) * dz) / len2, 0, 1) : 0;
    const px = ax + dx * t;
    const pz = az + dz * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < best) {
      best = d;
      bs = lane.cum[i - 1]! + Math.hypot(px - ax, pz - az);
    }
  }
  return best === Infinity ? null : { s: bs, d: best };
}
