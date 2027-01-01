import * as THREE from 'three';
import { ResourceTracker } from '../core/ResourceTracker';
import { mulberry32 } from '../core/random';
import { cameraFarFor, type QualityPreset } from '../settings/QualityPresets';
import { Vehicle } from '../vehicle/Vehicle';
import { WorldColliders } from '../vehicle/WorldColliders';
import { FOG_HEX, ROAD_HALF_WIDTH, WORLD_HALF_LENGTH } from './constants';
import { createBuildings } from './Buildings';
import { createGround } from './Ground';
import { SceneLighting } from './Lighting';
import { createParkedCars, createStreetLights, createTrees } from './StreetProps';
import { SkyDome } from './Sky';
import { createAsphaltTexture, createFacadeTexture, createGrassTexture } from './textures';

export interface TestWorldOptions {
  scene: THREE.Scene;
  renderer: THREE.WebGLRenderer;
  quality: QualityPreset;
  seed: number;
}

/**
 * The test environment: ground, roads, city blocks, street lights, trees, parked cars,
 * sky, lighting, the player's vehicle and the static collision world. Built once per
 * quality level and disposed as a unit.
 */
export class TestWorld {
  readonly root = new THREE.Group();
  readonly vehicle: Vehicle;
  /** Static obstacles and road limits the vehicle collides with. */
  readonly colliders: WorldColliders;
  private readonly tracker = new ResourceTracker();
  private readonly scene: THREE.Scene;
  private readonly sky: SkyDome;
  private readonly lighting: SceneLighting;

  constructor(opts: TestWorldOptions) {
    const { scene, renderer, quality: q } = opts;
    this.scene = scene;
    const rnd = mulberry32(opts.seed);
    const aniso = Math.min(q.maxAnisotropy, renderer.capabilities.getMaxAnisotropy());
    const t = this.tracker;
    this.colliders = new WorldColliders(ROAD_HALF_WIDTH, WORLD_HALF_LENGTH);

    scene.fog = new THREE.Fog(FOG_HEX, q.fogNear, q.fogFar);
    scene.background = null;

    this.sky = new SkyDome(t, cameraFarFor(q) * 0.8);
    this.lighting = new SceneLighting(this.root, q);

    const textures = {
      grass: createGrassTexture(t, aniso),
      asphalt: createAsphaltTexture(t, aniso),
      facade: createFacadeTexture(t, aniso),
    };

    this.root.add(this.sky.mesh);
    this.root.add(createGround(t, textures));
    this.root.add(
      createBuildings({ tracker: t, quality: q, rnd, facade: textures.facade, aniso, colliders: this.colliders.boxes }),
    );
    this.root.add(createStreetLights(t, q));
    this.root.add(createTrees(t, q, rnd));
    this.root.add(createParkedCars(t, q, rnd, this.colliders.boxes));

    this.vehicle = new Vehicle(t, q);
    this.root.add(this.vehicle.root);

    scene.add(this.root);
  }

  /** Per-frame hook: keeps the sky centred on the camera and the shadow box on the car. */
  update(cameraPos: THREE.Vector3): void {
    this.sky.follow(cameraPos);
    this.lighting.follow(this.vehicle.root.position);
  }

  /** Number of GPU resources tracked by this world (useful for leak checks). */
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
