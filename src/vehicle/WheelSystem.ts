import * as THREE from 'three';
import { WHEEL_RADIUS } from './CarModel';

export interface WheelMount {
  position: THREE.Vector3;
  steerable: boolean;
}

/**
 * Four wheels: each is pivot (steering, front only) → spin group (rolling).
 * All wheels share one geometry and one material.
 */
export class WheelSystem {
  private readonly spinGroups: THREE.Object3D[] = [];
  private readonly steerPivots: THREE.Object3D[] = [];
  private spin = 0;

  constructor(
    parent: THREE.Object3D,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    mounts: readonly WheelMount[],
    castShadow: boolean,
  ) {
    for (const m of mounts) {
      const pivot = new THREE.Group();
      pivot.position.copy(m.position);
      const spin = new THREE.Group();
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = true;
      spin.add(mesh);
      pivot.add(spin);
      parent.add(pivot);
      this.spinGroups.push(spin);
      if (m.steerable) this.steerPivots.push(pivot);
    }
  }

  /** Accumulated roll angle in radians (exposed for tests and telemetry). */
  get spinAngle(): number {
    return this.spin;
  }

  /**
   * @param forwardSpeed signed speed in m/s — wheels stop when the car stops
   * @param steer        front-wheel steering angle (positive = right)
   */
  update(dt: number, forwardSpeed: number, steer: number): void {
    // Positive rotation around +X rolls the wheel forward (+Z).
    this.spin = (this.spin + (forwardSpeed / WHEEL_RADIUS) * dt) % (Math.PI * 2);
    for (const g of this.spinGroups) g.rotation.x = this.spin;
    // Car's right is local −X, so a right turn is a negative yaw on the pivot.
    for (const p of this.steerPivots) p.rotation.y = -steer;
  }
}
