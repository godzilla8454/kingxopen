import * as THREE from 'three';
import type { QualityPreset } from '../settings/QualityPresets';
import { SUN_DIRECTION } from './constants';

/**
 * Hemisphere ambient + one directional sun. No point lights: they multiply
 * shader cost on mobile GPUs. The sun's shadow camera follows the player so
 * shadow resolution stays sharp around the car.
 */
export class SceneLighting {
  readonly hemi: THREE.HemisphereLight;
  readonly sun: THREE.DirectionalLight;

  constructor(root: THREE.Object3D, q: QualityPreset) {
    this.hemi = new THREE.HemisphereLight(0xcfe6ff, 0x5b5a4f, 1.15);
    this.sun = new THREE.DirectionalLight(0xfff0d8, 2.6);
    this.sun.castShadow = q.shadows;

    if (q.shadows) {
      this.sun.shadow.mapSize.set(q.shadowMapSize, q.shadowMapSize);
      const cam = this.sun.shadow.camera;
      cam.left = -70;
      cam.right = 70;
      cam.top = 70;
      cam.bottom = -70;
      cam.near = 1;
      cam.far = 320;
      cam.updateProjectionMatrix();
      this.sun.shadow.bias = -0.0006;
      this.sun.shadow.normalBias = 0.04;
    }

    root.add(this.hemi, this.sun, this.sun.target);
  }

  follow(target: THREE.Vector3): void {
    this.sun.target.position.copy(target);
    this.sun.position.copy(target).addScaledVector(SUN_DIRECTION, 150);
  }

  dispose(): void {
    this.sun.shadow.map?.dispose();
    this.sun.shadow.map = null;
  }
}
