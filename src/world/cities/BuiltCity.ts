import * as THREE from 'three';
import { ResourceTracker } from '../../core/ResourceTracker';
import { mulberry32 } from '../../core/random';
import { cameraFarFor, type QualityPreset } from '../../settings/QualityPresets';
import { SceneLighting } from '../../scene/Lighting';
import { SkyDome } from '../../scene/Sky';
import { createAsphaltTexture, createFacadeTexture, createGrassTexture } from '../../scene/textures';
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
}

/** Ground plane margin beyond a city's edge; keeps the horizon flat and empty. */
const GROUND_MARGIN = 800;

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

  constructor(def: CityDefinition, opts: BuiltCityOptions) {
    const { scene, renderer, quality: q } = opts;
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
    this.sky = new SkyDome(t, cameraFarFor(q) * 0.8);
    this.lighting = new SceneLighting(this.root, q);
    this.loadRadius = q.fogFar * 0.8;

    // Materials: one per family, shared by every chunk.
    const grass = createGrassTexture(t, aniso);
    grass.wrapS = grass.wrapT = THREE.RepeatWrapping;
    const b = plan.bounds;
    const half = Math.max(b.x1 - b.x0, b.z1 - b.z0) / 2 + GROUND_MARGIN;
    const cx = (b.x0 + b.x1) / 2;
    const cz = (b.z0 + b.z1) / 2;
    grass.repeat.set((half * 2) / 20, (half * 2) / 20);
    const asphalt = createAsphaltTexture(t, aniso);
    const facade = createFacadeTexture(t, aniso);
    const vertex = { vertexColors: true, roughness: 0.85, metalness: 0 };
    const materials: Record<PartKind, THREE.Material> = {
      asphalt: t.track(new THREE.MeshStandardMaterial({ map: asphalt, vertexColors: true, roughness: 0.95 })),
      paint: t.track(
        new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      ),
      facade: t.track(new THREE.MeshStandardMaterial({ ...vertex, map: facade })),
      plain: t.track(new THREE.MeshStandardMaterial(vertex)),
      plainDouble: t.track(new THREE.MeshStandardMaterial({ ...vertex, side: THREE.DoubleSide })),
    };

    // Ground: one grass plane that covers the city and its surroundings.
    const groundGeo = t.track(new THREE.PlaneGeometry(half * 2, half * 2).rotateX(-Math.PI / 2).translate(cx, 0, cz));
    const ground = new THREE.Mesh(
      groundGeo,
      t.track(new THREE.MeshStandardMaterial({ map: grass, color: def.grassTint, roughness: 1 })),
    );
    ground.receiveShadow = q.shadows;
    this.root.add(ground);

    // Every static part goes into the bin by family and chunk.
    const bin = new PartBin(plan.bounds);
    this.bin = bin;
    for (const blk of plan.blocks) {
      bin.add('plain', (blk.x0 + blk.x1) / 2, (blk.z0 + blk.z1) / 2, rectBox(blk, 0, BLOCK_TOP, def.paving));
    }
    for (const w of perimeterWalls(plan.bounds)) {
      bin.add('plain', (w.x0 + w.x1) / 2, (w.z0 + w.z1) / 2, rectBox(w, 0, PERIMETER_WALL_H, def.wall));
    }
    const roads = buildRoads(plan, bin, t, aniso);
    const occluders: GroundBox[] = [];
    const buildings = buildParcels(plan, bin, rnd, q.id !== 'low', occluders, def.buildings);
    const landmarks = buildLandmarks(plan.sites, bin, t, aniso, def.sites);
    occluders.push(...landmarks.occluders);
    this.occluders = occluders;
    const env = buildEnvironment(plan, bin, t, rnd, q, buildings);

    for (const c of bin.build(t, materials, q.shadows).values()) {
      this.chunks.push(c);
      for (const m of c.meshes) this.root.add(m);
    }
    for (const label of [...roads.labels, ...landmarks.labels]) this.root.add(label);
    for (const tree of env.trees) this.root.add(tree);

    this.colliders = buildColliders(plan, roads.islands);
    this.vehicle = new Vehicle(t, q);
    this.root.add(this.vehicle.root);
    scene.add(this.root);
  }

  areaAt(x: number, z: number): CityArea | null {
    return this.plan.areaAt(x, z);
  }

  isOnRoad(x: number, z: number): boolean {
    return this.plan.roads.some((r) => pointInRect(r, x, z));
  }

  /** Per frame: sky follows the camera, the shadow box follows the car, far chunks are hidden. */
  update(cameraPos: THREE.Vector3, carPos: THREE.Vector3): void {
    this.sky.follow(cameraPos);
    this.lighting.follow(carPos);
    const r2 = this.loadRadius * this.loadRadius;
    for (const c of this.chunks) {
      const { x, z } = this.bin.chunkCentre(c.ix, c.iz);
      const dx = x - carPos.x;
      const dz = z - carPos.z;
      const visible = dx * dx + dz * dz <= r2 + CHUNK_M * CHUNK_M;
      for (const m of c.meshes) m.visible = visible;
    }
  }

  /** GPU resources tracked by this world (used by leak checks). */
  get resourceCount(): number {
    return this.tracker.size;
  }

  dispose(): void {
    this.scene.remove(this.root);
    this.scene.fog = null;
    this.lighting.dispose();
    this.tracker.disposeAll();
    this.root.clear();
  }
}
