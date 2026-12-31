import * as THREE from 'three';
import { ResourceTracker } from '../core/ResourceTracker';
import { mulberry32 } from '../core/random';
import { cameraFarFor, type QualityPreset } from '../settings/QualityPresets';
import { FOG_HEX } from './constants';
import { createBuildings } from './Buildings';
import { createGround } from './Ground';
import { SceneLighting } from './Lighting';
import { createParkedCars, createStreetLights, createTrees } from './StreetProps';
import { SkyDome } from './Sky';
import { createAsphaltTexture, createFacadeTexture, createGrassTexture } from './textures';
import { PlaceholderVehicle } from '../game/PlaceholderVehicle';

export interface TestWorldOptions {
  scene: THREE.Scene;
  renderer: THREE.WebGLRenderer;
  quality: QualityPreset;
  seed: number;
}

/**
 * The Part 01 test environment: ground, roads, city blocks, street lights, trees,
 * parked cars, sky, lighting and the placeholder vehicle. Built once per quality
 * level and disposed as a unit, so Part 02+ can add streaming chunks beside it.
 */
export class TestWorld {
  readonly root = new THREE.Group();
  readonly vehicle: PlaceholderVehicle;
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
    this.root.add(createBuildings({ tracker: t, quality: q, rnd, facade: textures.facade, aniso }));
    this.root.add(createStreetLights(t, q));
    this.root.add(createTrees(t, q, rnd));
    this.root.add(createParkedCars(t, q, rnd));

    this.vehicle = new PlaceholderVehicle(t, q);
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
