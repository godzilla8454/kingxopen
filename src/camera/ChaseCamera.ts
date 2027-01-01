import * as THREE from 'three';
import { clamp } from '../core/random';
import type { VehiclePose } from '../vehicle/VehiclePhysics';

const BASE_DISTANCE = 8;
const EXTRA_DISTANCE_AT_TOP_SPEED = 3;
const TOP_SPEED_REF = 33; // m/s used to normalise the speed-based distance
const CAMERA_HEIGHT = 3;
const MIN_CAMERA_Y = 1.2; // never dip below this, so the camera stays above the road
const LOOK_AHEAD = 3;
const IDLE_BEFORE_RECENTRE = 2.5;

/** Shortest signed difference between two angles (radians). */
function angleDelta(a: number, b: number): number {
  return Math.atan2(Math.sin(a - b), Math.cos(a - b));
}

/**
 * Third-person follow camera for driving. It sits behind the car, eases its yaw
 * to the car's heading, pulls back slightly with speed, and never drops below the
 * road. Drag to look around; the view recentres behind the car after a pause.
 */
export class ChaseCamera {
  readonly camera: THREE.PerspectiveCamera;
  private yaw = 0;
  private userYaw = 0;
  private idle = 0;
  private zoomMul = 1;
  private initialised = false;
  private readonly pos = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly desired = new THREE.Vector3();
  private readonly lookTarget = new THREE.Vector3();

  constructor(aspect: number, far: number) {
    this.camera = new THREE.PerspectiveCamera(60, aspect, 0.3, far);
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  setFar(far: number): void {
    this.camera.far = far;
    this.camera.updateProjectionMatrix();
  }

  /** Next update places the camera immediately behind the car (used on PLAY and reset). */
  snap(): void {
    this.initialised = false;
    this.userYaw = 0;
    this.idle = 0;
  }

  drag(dx: number, _dy: number): void {
    this.userYaw -= dx * 0.006;
    this.idle = 0;
  }

  zoom(deltaY: number): void {
    this.zoomMul = clamp(this.zoomMul * (1 + deltaY * 0.001), 0.6, 2.2);
  }

  update(dt: number, pose: VehiclePose): void {
    this.idle += dt;
    if (this.idle > IDLE_BEFORE_RECENTRE) this.userYaw *= Math.exp(-dt * 1.2);

    // Camera sits on the far side of the car: yaw = heading + π.
    const targetYaw = pose.heading + Math.PI + this.userYaw;
    if (!this.initialised) this.yaw = targetYaw;
    else this.yaw += angleDelta(targetYaw, this.yaw) * (1 - Math.exp(-dt * 3.5));

    const speedNorm = clamp(Math.abs(pose.speed) / TOP_SPEED_REF, 0, 1);
    const distance = (BASE_DISTANCE + speedNorm * EXTRA_DISTANCE_AT_TOP_SPEED) * this.zoomMul;
    this.desired.set(
      pose.x + Math.sin(this.yaw) * distance,
      CAMERA_HEIGHT * Math.sqrt(this.zoomMul),
      pose.z + Math.cos(this.yaw) * distance,
    );
    this.desired.y = Math.max(this.desired.y, MIN_CAMERA_Y);
    this.lookTarget.set(
      pose.x + Math.sin(pose.heading) * LOOK_AHEAD,
      1.0,
      pose.z + Math.cos(pose.heading) * LOOK_AHEAD,
    );

    // Exponential smoothing keeps the motion fluid without frame-rate dependence.
    const k = this.initialised ? 1 - Math.exp(-dt * 9) : 1;
    this.pos.lerp(this.desired, k);
    this.look.lerp(this.lookTarget, k);
    this.initialised = true;

    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.look);
  }
}
