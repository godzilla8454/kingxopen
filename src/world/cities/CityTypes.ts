import type * as THREE from 'three';
import type { Vehicle } from '../../vehicle/Vehicle';
import type { VehicleSpawn } from '../../vehicle/VehicleController';
import type { GroundBox, WorldColliders } from '../../vehicle/WorldColliders';
import type { HighwayExit } from './CityPlan';
import type { StreamMotion } from '../streaming/streamPolicy';
import type { TrafficDensity } from '../../traffic/trafficModel';
import type { TrafficStats } from '../../traffic/TrafficSystem';
import type { StreamStats } from '../streaming/WorldStreamer';

/** Axis-aligned rectangle on the ground plane (metres). x runs east, z runs south. */
export interface Rect {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

export type DistrictId =
  | 'downtown'
  | 'commercial'
  | 'residential'
  | 'industrial'
  | 'entertainment'
  | 'outskirts';

/** Named area of a city, used by navigation and the future minimap. */
export interface CityArea {
  id: string;
  name: string;
  district: DistrictId;
  rect: Rect;
}

/**
 * What every city exposes to the game loop. The game only talks to this interface,
 * so another city can be added later without changing the frame loop.
 */
export interface CityWorld {
  readonly id: string;
  readonly name: string;
  readonly root: THREE.Group;
  readonly vehicle: Vehicle;
  /** Solid obstacles the car collides with: blocks, parked cars, perimeter, islands. */
  readonly colliders: WorldColliders;
  /** Buildings and large objects the third-person camera must not pass through. */
  readonly occluders: readonly GroundBox[];
  readonly spawn: VehicleSpawn;
  readonly areas: readonly CityArea[];
  /** Roads that leave the city: future highway connections start here. */
  readonly exits: readonly HighwayExit[];
  /** Area containing (x, z), or null outside the city. */
  areaAt(x: number, z: number): CityArea | null;
  /** True when (x, z) lies on a drivable road surface (roads, plazas, lots). */
  isOnRoad(x: number, z: number): boolean;
  /** Per frame: shows the chunks near the car and keeps the shadow box on the car. */
  update(cameraPos: THREE.Vector3, carPos: THREE.Vector3, motion?: StreamMotion): void;
  /** Streaming numbers for the HUD and tests. Absent when the world has no streamer. */
  streamStats?(): StreamStats;
  /** AI traffic on/off and density, applied without rebuilding the world. */
  setTraffic?(enabled: boolean, density: TrafficDensity): void;
  /** AI traffic counters for tests and the report. */
  trafficStats?(): TrafficStats;
  readonly resourceCount: number;
  dispose(): void;
}
