import * as THREE from 'three';
import { clamp } from '../core/random';

export type CameraMode = 'menu' | 'follow';

const DEFAULT_YAW = -Math.PI / 2; // camera sits behind the car (car faces +X)
const PITCH_MIN = 0.06;
const PITCH_MAX = 1.3;
const DIST_MIN = 3.5;
const DIST_MAX = 45;

/**
 * Orbit camera used for both the menu turntable and the test-track view.
 * Drag to orbit, wheel to zoom; it eases back behind the car when idle.
 */
export class OrbitCamera {
  readonly camera: THREE.PerspectiveCamera;
  readonly target = new THREE.Vector3();
  yaw = DEFAULT_YAW;
  pitch = 0.32;
  distance = 11;

  private idleSec = 0;
  private readonly tmp = new THREE.Vector3();

  constructor(aspect: number, far: number) {
    this.camera = new THREE.PerspectiveCamera(55, aspect, 0.3, far);
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  setFar(far: number): void {
    this.camera.far = far;
    this.camera.updateProjectionMatrix();
  }

  drag(dx: number, dy: number): void {
    this.yaw -= dx * 0.006;
    this.pitch = clamp(this.pitch + dy * 0.004, PITCH_MIN, PITCH_MAX);
    this.idleSec = 0;
  }

  zoom(deltaY: number): void {
    this.distance = clamp(this.distance * (1 + deltaY * 0.001), DIST_MIN, DIST_MAX);
    this.idleSec = 0;
  }

  update(dt: number, mode: CameraMode): void {
    if (mode === 'menu') {
      this.yaw += dt * 0.12; // slow turntable
    } else {
      this.idleSec += dt;
      if (this.idleSec > 2.5) {
        // Ease back behind the vehicle after the user stops orbiting.
        const diff = Math.atan2(Math.sin(this.yaw - DEFAULT_YAW), Math.cos(this.yaw - DEFAULT_YAW));
        this.yaw -= diff * (1 - Math.exp(-dt * 1.5));
      }
    }

    const cp = Math.cos(this.pitch);
    this.tmp.set(
      Math.sin(this.yaw) * cp * this.distance,
      Math.sin(this.pitch) * this.distance,
      Math.cos(this.yaw) * cp * this.distance,
    );
    this.camera.position.copy(this.target).add(this.tmp);
    this.camera.lookAt(this.target.x, this.target.y + 0.9, this.target.z);
  }
}
