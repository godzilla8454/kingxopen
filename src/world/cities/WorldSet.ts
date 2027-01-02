import * as THREE from 'three';
import { ResourceTracker } from '../../core/ResourceTracker';
import { cameraFarFor } from '../../settings/QualityPresets';
import { SceneLighting } from '../../scene/Lighting';
import { SkyDome } from '../../scene/Sky';
import { createGrassTexture } from '../../scene/textures';
import { Vehicle } from '../../vehicle/Vehicle';
import { WorldColliders, type GroundBox } from '../../vehicle/WorldColliders';
import type { VehicleSpawn } from '../../vehicle/VehicleController';
import { FOG_HEX } from '../../scene/constants';
import { BuiltCity, type BuiltCityOptions, type CityDefinition } from './BuiltCity';
import type { CityArea, CityWorld, Rect } from './CityTypes';
import type { HighwayExit } from './CityPlan';
import { KING_CITY_DEFINITION } from './KingCity/KingCity';
import { ROYAL_CITY_DEFINITION } from './RoyalCity/RoyalCity';
import { METRO_CITY_DEFINITION } from './MetroCity/MetroCity';
import { COASTAL_CITY_DEFINITION } from './CoastalCity/CoastalCity';
import { buildConnectionGroup } from '../roads/ConnectionBuilder';
import { barrierBoxes, CITY_NAMES, CONNECTIONS, planOf, type CityId, type RoadConnection } from '../roads/connectionPlan';
import { WorldStreamer, type StreamChunkInput, type StreamStats } from '../streaming/WorldStreamer';
import { policyFor, type StreamMotion } from '../streaming/streamPolicy';
import { createSharedAssets } from './SharedAssets';
import { GLOBAL_CAP, TrafficSystem, type TrafficStats } from '../../traffic/TrafficSystem';
import { TrafficRenderer } from '../../traffic/TrafficRenderer';
import { worldRoadGraph } from '../../traffic/worldGraph';
import type { TrafficDensity } from '../../traffic/trafficModel';

/*
 * The whole driveable world: every city plus every intercity connection, in one scene with
 * one car. The car can drive from any city to any other over real roads without a loading
 * screen. Sky, lighting and the car are shared; each city keeps its own roads, buildings and
 * chunks. Colliders and camera occluders are merged so the one car sees the whole world.
 *
 * Streaming: the cities are built together at start (the existing loading screen). Each
 * city's chunks are already hidden by distance, so only nearby scenery is drawn each frame.
 */

const DEFINITIONS: Record<CityId, CityDefinition> = {
  king: KING_CITY_DEFINITION,
  royal: ROYAL_CITY_DEFINITION,
  metro: METRO_CITY_DEFINITION,
  coastal: COASTAL_CITY_DEFINITION,
};
const CITY_ORDER: CityId[] = ['king', 'royal', 'metro', 'coastal'];
/** Wide neutral ground under everything, so no city or road floats over the void. */
const BASE_GROUND = { cx: 0, cz: -900, sx: 5400, sz: 4600, y: -1.0 };
/** Distance from a connection's centreline at which the car counts as "on" it, metres. */
const ON_ROAD_M = 12;

export class WorldSet implements CityWorld {
  readonly id = 'world';
  readonly root = new THREE.Group();
  readonly vehicle: Vehicle;
  readonly colliders: WorldColliders;
  readonly occluders: GroundBox[] = [];
  readonly spawn: VehicleSpawn;
  readonly areas: readonly CityArea[] = [];
  readonly exits: readonly HighwayExit[] = [];

  private readonly tracker = new ResourceTracker();
  private readonly scene: THREE.Scene;
  private readonly cities: Record<CityId, BuiltCity>;
  private readonly connectionGroups: THREE.Group[] = [];
  private readonly sky: SkyDome;
  private readonly lighting: SceneLighting;
  private readonly streamer: WorldStreamer;
  private label = CITY_NAMES.king;
  private readonly traffic: TrafficSystem;
  private readonly trafficView: TrafficRenderer;
  /** Chunk bounds for the traffic streaming check (a point is loaded when its chunk is loaded). */
  private readonly chunkBounds: Array<{ id: string; b: { x0: number; x1: number; z0: number; z1: number } }>;
  private readonly streamingOff: boolean;
  private clock = 0;

  constructor(spawnCity: CityId, opts: BuiltCityOptions) {
    const { scene, renderer, quality: q } = opts;
    this.scene = scene;
    const t = this.tracker;
    const aniso = Math.min(q.maxAnisotropy, renderer.capabilities.getMaxAnisotropy());
    scene.fog = new THREE.Fog(FOG_HEX, q.fogNear, q.fogFar);
    scene.background = null;
    scene.add(this.root);

    this.sky = new SkyDome(t, cameraFarFor(q) * 0.8);
    this.lighting = new SceneLighting(this.root, q);
    this.vehicle = new Vehicle(t, q);
    this.root.add(this.vehicle.root);

    // Wide base ground: covers the whole world, so gaps between cities are grass, not void.
    const grass = createGrassTexture(t, aniso);
    grass.wrapS = grass.wrapT = THREE.RepeatWrapping;
    grass.repeat.set(BASE_GROUND.sx / 20, BASE_GROUND.sz / 20);
    const baseGeo = t.track(new THREE.PlaneGeometry(BASE_GROUND.sx, BASE_GROUND.sz).rotateX(-Math.PI / 2).translate(BASE_GROUND.cx, BASE_GROUND.y, BASE_GROUND.cz));
    const base = new THREE.Mesh(baseGeo, t.track(new THREE.MeshStandardMaterial({ map: grass, color: '#c9d9ae', roughness: 1 })));
    base.receiveShadow = q.shadows;
    this.root.add(base);

    // Textures and materials shared by all four cities (one copy per world, not per city).
    const assets = createSharedAssets(t, aniso, q);
    const shared = { sky: this.sky, lighting: this.lighting, vehicle: this.vehicle, assets };
    this.cities = {} as Record<CityId, BuiltCity>;
    for (const id of CITY_ORDER) {
      this.cities[id] = new BuiltCity(DEFINITIONS[id], { ...opts, shared, parent: this.root, streamed: true });
      this.occluders.push(...this.cities[id].occluders);
    }

    // Streaming: every city chunk is one streamable asset. The streamer decides what is drawn.
    const chunks: StreamChunkInput[] = CITY_ORDER.flatMap((id) => this.cities[id].streamChunks());
    const cityRoots = CITY_ORDER.map((id) => ({ id, root: this.cities[id].root, bounds: planOf(id).bounds }));
    this.streamer = new WorldStreamer(policyFor(q, !!opts.streamingOff), chunks, cityRoots);
    this.streamingOff = !!opts.streamingOff;
    this.chunkBounds = chunks.map((c) => ({ id: c.id, b: c.bounds }));

    for (const c of CONNECTIONS) {
      const g = buildConnectionGroup(c, t, aniso, opts.seed + c.id.length);
      this.connectionGroups.push(g);
      this.root.add(g);
    }

    // AI traffic: the road graph is shared, the cars are instanced meshes, the chunks gate spawning.
    this.traffic = new TrafficSystem(worldRoadGraph(), { seed: opts.seed, isLoaded: (x, z) => this.isLoadedAt(x, z) });
    this.trafficView = new TrafficRenderer(t, GLOBAL_CAP.high, this.root, q.shadows);

    this.colliders = new WorldColliders(null, null);
    for (const id of CITY_ORDER) {
      const cc = this.cities[id].colliders;
      this.colliders.boxes.push(...cc.boxes);
      this.colliders.circles.push(...cc.circles);
    }
    for (const c of CONNECTIONS) this.colliders.boxes.push(...barrierBoxes(c));

    this.spawn = planOf(spawnCity).spawn;
    this.label = CITY_NAMES[spawnCity];
  }

  /** Name shown in the HUD: the city under the car, or the connection it is driving on. */
  get name(): string {
    return this.label;
  }

  areaAt(x: number, z: number): CityArea | null {
    for (const id of CITY_ORDER) {
      const a = this.cities[id].areaAt(x, z);
      if (a) return a;
    }
    return null;
  }

  isOnRoad(x: number, z: number): boolean {
    if (CITY_ORDER.some((id) => this.cities[id].isOnRoad(x, z))) return true;
    return CONNECTIONS.some((c) => onConnection(c, x, z));
  }

  /** Per frame: sky and shadows follow the camera and car; the streamer loads, LODs and unloads chunks. */
  update(cameraPos: THREE.Vector3, carPos: THREE.Vector3, motion?: StreamMotion): void {
    this.sky.follow(cameraPos);
    this.lighting.follow(carPos);
    for (const id of CITY_ORDER) this.cities[id].update(cameraPos, carPos);
    if (motion) {
      this.streamer.update(motion);
      this.updateTraffic(motion);
    }
    this.label = this.labelAt(carPos.x, carPos.z);
  }

  /** Traffic on or off, and its density. Applied at once, without rebuilding the world. */
  setTraffic(enabled: boolean, density: TrafficDensity): void {
    this.traffic.setDensity(density);
    this.traffic.setEnabled(enabled);
  }

  /** Traffic counters for tests and the performance report. */
  trafficStats(): TrafficStats {
    return this.traffic.getStats();
  }

  private updateTraffic(motion: StreamMotion): void {
    this.clock += motion.dt;
    this.traffic.update(motion.dt, { x: motion.x, z: motion.z, heading: motion.heading, speed: motion.speed });
    // Collision discs for the cars near the player. The car's own contact code pushes the
    // player out of them; the traffic cars are never moved by it.
    this.traffic.collisionCircles(this.colliders.dynamic, motion.x, motion.z, 14);
    this.trafficView.update(this.traffic.vehicles, this.clock);
  }

  /** True when the chunk covering (x, z) is loaded. Points outside every chunk (intercity roads) are not streamed, so count as loaded. */
  private isLoadedAt(x: number, z: number): boolean {
    if (this.streamingOff) return true;
    for (const c of this.chunkBounds) {
      if (x >= c.b.x0 && x <= c.b.x1 && z >= c.b.z0 && z <= c.b.z1) return this.streamer.chunk(c.id)?.state === 'loaded';
    }
    return true;
  }

  /** Latest streaming numbers (chunk counts, LOD, memory, loading indicator). */
  streamStats(): StreamStats {
    return this.streamer.stats();
  }

  /** The streamer, for tests and the loading indicator. */
  get streaming(): WorldStreamer {
    return this.streamer;
  }

  private labelAt(x: number, z: number): string {
    for (const id of CITY_ORDER) {
      const b: Rect = planOf(id).bounds;
      if (x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1) return CITY_NAMES[id];
    }
    for (const c of CONNECTIONS) if (onConnection(c, x, z)) return c.name;
    return 'BETWEEN CITIES';
  }

  get resourceCount(): number {
    return this.tracker.size + CITY_ORDER.reduce((n, id) => n + this.cities[id].resourceCount, 0);
  }

  dispose(): void {
    this.traffic.clear();
    this.trafficView.dispose();
    this.colliders.dynamic.length = 0;
    this.streamer.dispose();
    for (const id of CITY_ORDER) this.cities[id].dispose();
    for (const g of this.connectionGroups) g.removeFromParent();
    this.root.removeFromParent();
    this.scene.fog = null;
    this.lighting.dispose();
    this.tracker.disposeAll();
    this.root.clear();
  }
}

/** True when (x, z) is on the carriageway or its shoulder of a connection. */
function onConnection(c: RoadConnection, x: number, z: number): boolean {
  for (let i = 0; i < c.samples.length; i += 5) {
    const p = c.samples[i]!;
    if (Math.hypot(p.x - x, p.z - z) <= p.hw + ON_ROAD_M) return true;
  }
  return false;
}

/** Builds the whole world for the chosen starting city. */
export function createWorld(spawnCity: CityId, opts: BuiltCityOptions): WorldSet {
  return new WorldSet(spawnCity, opts);
}
