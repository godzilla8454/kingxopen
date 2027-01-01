import * as THREE from 'three';
import { ResourceTracker } from '../../../core/ResourceTracker';
import { mulberry32 } from '../../../core/random';
import { cameraFarFor, type QualityPreset } from '../../../settings/QualityPresets';
import { SceneLighting } from '../../../scene/Lighting';
import { FOG_HEX } from '../../../scene/constants';
import { SkyDome } from '../../../scene/Sky';
import { createAsphaltTexture, createFacadeTexture, createGrassTexture } from '../../../scene/textures';
import { Vehicle } from '../../../vehicle/Vehicle';
import type { GroundBox, WorldColliders } from '../../../vehicle/WorldColliders';
import type { VehicleSpawn } from '../../../vehicle/VehicleController';
import type { CityArea, CityWorld } from '../CityTypes';
import { pointInRect } from './CityBlocks';
import { buildParcels } from './CityBuildings';
import { buildColliders, PERIMETER_WALLS, PERIMETER_WALL_H } from './CityCollisions';
import { buildEnvironment } from './CityEnvironment';
import { buildLandmarks } from './CityLandmarks';
import { buildRoads } from './CityRoads';
import {
  AREAS,
  BLOCK_TOP,
  CITY_BOUNDS,
  CITY_ID,
  CITY_NAME,
  SPAWN,
  areaAt,
  planCity,
  validateLayout,
  type CityPlan,
} from './CityLayout';
import { CHUNK_M, PartBin, type PartKind } from './PartBin';
import { rectBox } from './CityGeometry';

export interface KingCityOptions {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  quality: QualityPreset;
  seed: number;
}

/** Ground colour beyond the city (grass plane under everything). */
const GROUND_HALF = 1500;
const CONCRETE = '#a8a6a0';
const WALL = '#9b9d9f';

/**
 * KING CITY: the first city. Builds the road network, blocks, buildings, landmarks and
 * street furniture from the layout data, merges them into chunks, and hands the game a
 * single CityWorld. Chunks far from the car are hidden; each chunk is one merged mesh per
 * material family, so the draw-call count stays low on phones.
 */
export class KingCity implements CityWorld {
  readonly id = CITY_ID;
  readonly name = CITY_NAME;
  readonly root = new THREE.Group();
  readonly vehicle: Vehicle;
  readonly colliders: WorldColliders;
  readonly occluders: readonly GroundBox[];
  readonly spawn: VehicleSpawn = SPAWN;
  readonly areas: readonly CityArea[] = AREAS;

  private readonly tracker = new ResourceTracker();
  private readonly scene: THREE.Scene;
  private readonly plan: CityPlan;
  private readonly sky: SkyDome;
  private readonly lighting: SceneLighting;
  private readonly chunks: { ix: number; iz: number; meshes: THREE.Mesh[] }[] = [];
  private readonly loadRadius: number;

  constructor(opts: KingCityOptions) {
    const { scene, renderer, quality: q } = opts;
    this.scene = scene;
    const t = this.tracker;
    const aniso = Math.min(q.maxAnisotropy, renderer.capabilities.getMaxAnisotropy());
    const rnd = mulberry32(opts.seed);
    this.plan = planCity();
    const problems = validateLayout(this.plan);
    if (problems.length > 0) console.error('[KX] city layout problems:', problems);

    scene.fog = new THREE.Fog(FOG_HEX, q.fogNear, q.fogFar);
    scene.background = null;
    this.sky = new SkyDome(t, cameraFarFor(q) * 0.8);
    this.lighting = new SceneLighting(this.root, q);
    this.loadRadius = q.fogFar * 0.8;

    // Materials: one per family, shared by every chunk.
    const grass = createGrassTexture(t, aniso);
    grass.wrapS = grass.wrapT = THREE.RepeatWrapping;
    grass.repeat.set(GROUND_HALF / 20, GROUND_HALF / 20);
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

    // Ground: a grass plane covering the city and its surroundings.
    const groundGeo = t.track(new THREE.PlaneGeometry(GROUND_HALF * 2, GROUND_HALF * 2).rotateX(-Math.PI / 2));
    const ground = new THREE.Mesh(groundGeo, t.track(new THREE.MeshStandardMaterial({ map: grass, roughness: 1 })));
    ground.receiveShadow = q.shadows;
    this.root.add(ground);

    // Bin every static part by family and chunk. Roads, blocks, walls, buildings, landmarks
    // and street furniture all go through the same bin.
    const bin = new PartBin();
    for (const b of this.plan.blocks) {
      bin.add('plain', (b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2, rectBox(b, 0, BLOCK_TOP, CONCRETE));
    }
    for (const w of PERIMETER_WALLS) {
      bin.add('plain', (w.x0 + w.x1) / 2, (w.z0 + w.z1) / 2, rectBox(w, 0, PERIMETER_WALL_H, WALL));
    }
    const roads = buildRoads(this.plan, bin, t, aniso);
    const occluders: GroundBox[] = [];
    const buildings = buildParcels(this.plan, bin, rnd, q.id !== 'low', occluders);
    const landmarks = buildLandmarks(bin, t, aniso);
    occluders.push(...landmarks.occluders);
    this.occluders = occluders;
    const env = buildEnvironment(this.plan, bin, t, rnd, q, buildings);

    for (const c of bin.build(t, materials, q.shadows).values()) {
      this.chunks.push(c);
      for (const m of c.meshes) this.root.add(m);
    }
    for (const label of [...roads.labels, ...landmarks.labels]) this.root.add(label);
    for (const tree of env.trees) this.root.add(tree);

    this.colliders = buildColliders(this.plan, roads.islands);
    this.vehicle = new Vehicle(t, q);
    this.root.add(this.vehicle.root);
    scene.add(this.root);
  }

  areaAt(x: number, z: number): CityArea | null {
    return areaAt(x, z);
  }

  isOnRoad(x: number, z: number): boolean {
    return this.plan.roads.some((r) => pointInRect(r, x, z));
  }

  /** Per frame: follows the camera with the sky, the shadow box with the car, and shows chunks near the car. */
  update(cameraPos: THREE.Vector3, carPos: THREE.Vector3): void {
    this.sky.follow(cameraPos);
    this.lighting.follow(carPos);
    const r2 = this.loadRadius * this.loadRadius;
    for (const c of this.chunks) {
      const cx = -CITY_BOUNDS + (c.ix + 0.5) * CHUNK_M;
      const cz = -CITY_BOUNDS + (c.iz + 0.5) * CHUNK_M;
      const dx = cx - carPos.x;
      const dz = cz - carPos.z;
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
