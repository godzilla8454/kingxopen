import * as THREE from 'three';
import { ResourceTracker } from '../../core/ResourceTracker';
import { mulberry32 } from '../../core/random';
import { cameraFarFor, type QualityPreset } from '../../settings/QualityPresets';
import { SceneLighting } from '../../scene/Lighting';
import { SkyDome } from '../../scene/Sky';
import { createGrassTexture } from '../../scene/textures';
import { createSharedAssets } from './SharedAssets';
import { Vehicle } from '../../vehicle/Vehicle';
import type { GroundBox, WorldColliders } from '../../vehicle/WorldColliders';
import type { VehicleSpawn } from '../../vehicle/VehicleController';
import type { CityArea, CityWorld } from './CityTypes';
import { pointInRect } from './CityBlocks';
import { buildParcels, type BuildingStyle } from './CityBuildings';
import { buildColliders, perimeterWalls, PERIMETER_WALL_H } from './CityCollisions';
import { buildEnvironment } from './CityEnvironment';
import { buildLandmarks, type SiteBuilder } from './CityLandmarks';
import { rectBox } from './CityGeometry';
import { buildRoads } from './CityRoads';
import { BLOCK_TOP, type CityPlan, type HighwayExit, type SiteKind } from './CityPlan';
import { CHUNK_M, PartBin, type ChunkMesh, type PartKind } from './PartBin';
import { buildFlyovers } from './CityFlyovers';
import { cityIdOfPlan, wallGapsFor } from '../roads/connectionPlan';
import type { StreamChunkInput } from '../streaming/WorldStreamer';
import type { SharedAssets } from './SharedAssets';


/** Sea surface height: just above the grass plane, so it reads as water, not ground. */
const WATER_Y = 0.04;

/** Everything that makes one city different from another. The systems are shared. */
export interface CityDefinition {
  plan: CityPlan;
  /** Fog colour: sets the haze over each city. */
  fogHex: number;
  /** Sidewalk and plaza paving colour. */
  paving: string;
  /** Colour of the perimeter barrier. */
  wall: string;
  /** Multiplier on the grass texture (1 = natural grass). */
  grassTint: string;
  buildings: BuildingStyle;
  sites: Partial<Record<SiteKind, SiteBuilder>>;
}

export interface BuiltCityOptions {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  quality: QualityPreset;
  seed: number;
  /** Shared parts when this city is one of several in one world. Absent = the city owns them. */
  shared?: SharedWorldParts;
  /** Parent group the city is added to. Defaults to the scene. */
  parent?: THREE.Object3D;
  /** True when WorldSet's streamer decides chunk visibility (the city no longer does). */
  streamed?: boolean;
  /** Developer option (?stream=off): the pre-Part 08 visibility rule. */
  streamingOff?: boolean;
}

/**
 * Ground plane margin beyond a city's edge. Kept short so that neighbouring cities' grounds
 * never overlap; the wide shared ground beneath every city is built by WorldSet.
 */
const GROUND_MARGIN = 60;

/** Sky, lighting and the player's car, shared by every city when several are loaded together. */
export interface SharedWorldParts {
  sky: SkyDome;
  lighting: SceneLighting;
  vehicle: Vehicle;
  /** Textures and materials every city uses identically. Created once per world. */
  assets?: SharedAssets;
}

/**
 * A city built from a CityDefinition: roads, blocks, buildings, landmarks and street
 * furniture are merged into chunks, and chunks far from the car are hidden. Each chunk is
 * one merged mesh per material family, so the draw-call count stays low on phones.
 */
export class BuiltCity implements CityWorld {
  readonly id: string;
  readonly name: string;
  readonly root = new THREE.Group();
  readonly vehicle: Vehicle;
  readonly colliders: WorldColliders;
  readonly occluders: readonly GroundBox[];
  readonly spawn: VehicleSpawn;
  readonly areas: readonly CityArea[];
  readonly exits: readonly HighwayExit[];

  private readonly tracker = new ResourceTracker();
  private readonly scene: THREE.Scene;
  private readonly plan: CityPlan;
  private readonly bin: PartBin;
  private readonly sky: SkyDome;
  private readonly lighting: SceneLighting;
  private readonly chunks: ChunkMesh[] = [];
  private readonly loadRadius: number;

  private readonly shared: boolean;
  private readonly streamed: boolean;

  constructor(def: CityDefinition, opts: BuiltCityOptions) {
    const { scene, renderer, quality: q } = opts;
    this.shared = !!opts.shared;
    this.streamed = !!opts.streamed;
    this.scene = scene;
    const t = this.tracker;
    const plan = def.plan;
    this.plan = plan;
    this.id = plan.id;
    this.name = plan.name;
    this.spawn = plan.spawn;
    this.areas = plan.areas;
    this.exits = plan.exits;
    const aniso = Math.min(q.maxAnisotropy, renderer.capabilities.getMaxAnisotropy());
    const rnd = mulberry32(opts.seed);

    scene.fog = new THREE.Fog(def.fogHex, q.fogNear, q.fogFar);
    scene.background = null;
    this.sky = opts.shared?.sky ?? new SkyDome(t, cameraFarFor(q) * 0.8);
    this.lighting = opts.shared?.lighting ?? new SceneLighting(this.root, q);
    this.loadRadius = q.fogFar * 0.8;

    // Materials: one per family, shared by every chunk.
    const grass = createGrassTexture(t, aniso);
    grass.wrapS = grass.wrapT = THREE.RepeatWrapping;
    const b = plan.bounds;
    const half = Math.max(b.x1 - b.x0, b.z1 - b.z0) / 2 + GROUND_MARGIN;
    const cx = (b.x0 + b.x1) / 2;
    const cz = (b.z0 + b.z1) / 2;
    grass.repeat.set((half * 2) / 20, (half * 2) / 20);
    // Shared by every city in a world: one set of textures and materials, not one per city.
    const materials: Record<PartKind, THREE.Material> = (opts.shared?.assets ?? createSharedAssets(t, aniso, q)).materials;

    // Ground: one grass plane that covers the city and its surroundings.
    const groundGeo = t.track(new THREE.PlaneGeometry(half * 2, half * 2).rotateX(-Math.PI / 2).translate(cx, 0, cz));
    const ground = new THREE.Mesh(
      groundGeo,
      t.track(new THREE.MeshStandardMaterial({ map: grass, color: def.grassTint, roughness: 1 })),
    );
    ground.receiveShadow = q.shadows;
    this.root.add(ground);

    // Real water (the sea), built only where the plan declares it.
    for (const w of plan.water) {
      const r = w.rect;
      const sea = new THREE.Mesh(
        t.track(
          new THREE.PlaneGeometry(r.x1 - r.x0, r.z1 - r.z0)
            .rotateX(-Math.PI / 2)
            .translate((r.x0 + r.x1) / 2, WATER_Y, (r.z0 + r.z1) / 2),
        ),
        t.track(new THREE.MeshStandardMaterial({ color: w.colour, roughness: 0.18, metalness: 0.05 })),
      );
      sea.receiveShadow = false;
      this.root.add(sea);
    }

    // Every static part goes into the bin by family and chunk.
    const bin = new PartBin(plan.bounds);
    this.bin = bin;
    for (const blk of plan.blocks) {
      bin.add('plain', (blk.x0 + blk.x1) / 2, (blk.z0 + blk.z1) / 2, rectBox(blk, 0, BLOCK_TOP, def.paving));
    }
    for (const w of perimeterWalls(plan.bounds, wallGapsFor(cityIdOfPlan(plan)))) {
      bin.add('plain', (w.x0 + w.x1) / 2, (w.z0 + w.z1) / 2, rectBox(w, 0, PERIMETER_WALL_H, def.wall));
    }
    const roads = buildRoads(plan, bin, t, aniso);
    const occluders: GroundBox[] = [];
    const buildings = buildParcels(plan, bin, rnd, q.id !== 'low', occluders, def.buildings);
    const landmarks = buildLandmarks(plan.sites, bin, t, aniso, def.sites);
    occluders.push(...landmarks.occluders);
    this.occluders = occluders;
    buildFlyovers(plan.flyovers, bin);
    const env = buildEnvironment(plan, bin, t, rnd, q, buildings);

    for (const c of bin.build(t, materials, q.shadows).values()) {
      this.chunks.push(c);
      for (const m of c.meshes) this.root.add(m);
    }
    for (const label of [...roads.labels, ...landmarks.labels]) this.root.add(label);
    for (const tree of env.trees) this.root.add(tree);

    this.colliders = buildColliders(plan, roads.islands);
    this.vehicle = opts.shared?.vehicle ?? new Vehicle(t, q);
    if (!opts.shared) this.root.add(this.vehicle.root);
    (opts.parent ?? scene).add(this.root);
  }

  areaAt(x: number, z: number): CityArea | null {
    return this.plan.areaAt(x, z);
  }

  isOnRoad(x: number, z: number): boolean {
    return this.plan.roads.some((r) => pointInRect(r, x, z));
  }

  /** Per frame: sky follows the camera, the shadow box follows the car, far chunks are hidden. */
  update(cameraPos: THREE.Vector3, carPos: THREE.Vector3): void {
    if (!this.shared) {
      this.sky.follow(cameraPos);
      this.lighting.follow(carPos);
    }
    if (this.streamed) return; // the world's streamer sets chunk visibility
    const r2 = this.loadRadius * this.loadRadius;
    for (const c of this.chunks) {
      const { x, z } = this.bin.chunkCentre(c.ix, c.iz);
      const dx = x - carPos.x;
      const dz = z - carPos.z;
      const visible = dx * dx + dz * dz <= r2 + CHUNK_M * CHUNK_M;
      for (const m of c.meshes) m.visible = visible;
    }
  }

  /** Every chunk of this city as a streamable asset: ID, bounds and its meshes. */
  streamChunks(): StreamChunkInput[] {
    const id = cityIdOfPlan(this.plan);
    const b = this.plan.bounds;
    return this.chunks.map((c) => {
      const x0 = this.bin.bounds.x0 + c.ix * CHUNK_M;
      const z0 = this.bin.bounds.z0 + c.iz * CHUNK_M;
      return {
        id: `${id}:${c.ix}:${c.iz}`,
        cityId: id,
        ix: c.ix,
        iz: c.iz,
        bounds: { x0, x1: Math.min(x0 + CHUNK_M, b.x1), z0, z1: Math.min(z0 + CHUNK_M, b.z1) },
        meshes: c.meshes,
      };
    });
  }

  /** GPU resources tracked by this world (used by leak checks). */
  get resourceCount(): number {
    return this.tracker.size;
  }

  dispose(): void {
    this.root.removeFromParent();
    if (!this.shared) {
      this.scene.fog = null;
      this.lighting.dispose();
    }
    this.tracker.disposeAll();
    this.root.clear();
  }
}
