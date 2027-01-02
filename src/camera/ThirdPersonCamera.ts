import * as THREE from 'three';
import { clamp } from '../core/random';
import { MAX_FORWARD_KMH, type VehiclePose } from '../vehicle/VehiclePhysics';
import type { GroundBox } from '../vehicle/WorldColliders';
import { occlusionFraction } from './CameraCollision';
import type { CameraSettings } from './CameraSettings';

const TOP_SPEED = MAX_FORWARD_KMH / 3.6; // m/s
/** Extra distance at top speed, so the road ahead stays readable. */
const SPEED_PULLBACK = 3;
/** Spring rate (rad/s) for the smoothed speed used by the pull-back. */
const SPEED_SMOOTH_RATE = 2.5;
const BASE_FOV = 60;
/** Subtle widening at top speed (degrees). */
const SPEED_FOV = 5;
/** The view starts at roof height, so the car itself is never the obstacle. */
const HEAD_HEIGHT = 1.1;
const LOOK_HEIGHT = 1.0;
/** Look point ahead of the car: closer at parking speeds, further out at high speed. */
const LOOK_AHEAD_MIN = 2.5;
const LOOK_AHEAD_MAX = 12;
/** Never below this height, so the camera cannot dip into the road. */
const MIN_CAMERA_Y = 0.5;
/** When an obstacle blocks the view, the camera stays at least this far from the car. */
const MIN_OCCLUDED_DISTANCE = 2.2;
/** Gap kept between the camera and an obstacle. */
const OCCLUSION_MARGIN = 0.35;
/** Occlusion pull-in is fast (no sudden cut-away); recovery is slow and smooth. */
const OCCLUSION_CLOSE_RATE = 14;
const OCCLUSION_OPEN_RATE = 2.2;
const DRAG_YAW = 0.006;
const IDLE_BEFORE_RECENTRE = 2.5;
const ZOOM_MIN = 0.6;
const ZOOM_MAX = 2.2;

/** Shortest signed difference between two angles (radians). */
function angleDelta(a: number, b: number): number {
  return Math.atan2(Math.sin(a - b), Math.cos(a - b));
}

/** Integration sub-step for the springs (keeps them stable at any frame rate). */
const SPRING_STEP = 1 / 120;

/**
 * One critically damped spring step towards `target` (1-D, in place). Position and velocity both
 * stay continuous, so a sudden target change (a collision, a reset, a building coming into view)
 * turns into acceleration, never into a visible step. `omega` is the response rate in 1/s.
 */
function springTo(
  s: { x: number; v: number },
  target: number,
  velocityTarget: number,
  omega: number,
  dt: number,
): void {
  let left = dt;
  while (left > 1e-9) {
    const h = Math.min(SPRING_STEP, left);
    // Target is a ramp within the frame (matches the semi-implicit step below), so a
    // constant-velocity car is tracked with no steady-state offset.
    const tgt = target - velocityTarget * left;
    const acc = omega * omega * (tgt - s.x) + 2 * omega * (velocityTarget - s.v);
    s.v += acc * h;
    s.x += s.v * h;
    left -= h;
  }
}

/** Follow rate (1/s) from the 1–10 smoothness setting: 1 → 14, 10 → 3. */
function followRateFor(smoothness: number): number {
  return 14 - ((clamp(smoothness, 1, 10) - 1) * 11) / 9;
}

/**
 * Third-person driving camera. Sits behind the car at the chosen distance and height, and eases
 * to new headings. The anchor is carried rigidly with the car; only jumps (reset, collisions) are
 * eased out, so the camera does not lag behind at 350 km/h. Obstacles (buildings, parked cars)
 * pull the camera in along the view ray, and it eases back out afterwards. Drag to look around;
 * the view recentres behind the car after a pause.
 */
export class ThirdPersonCamera {
  readonly camera: THREE.PerspectiveCamera;
  private distance: number;
  private height: number;
  private followRate: number;
  private sensitivity: number;

  private occluders: readonly GroundBox[] = [];
  private initialised = false;
  private readonly anchorX = { x: 0, v: 0 };
  private readonly anchorZ = { x: 0, v: 0 };
  /** Smoothed speed (0–1) for the pull-back, so a collision speed drop cannot step the distance. */
  private readonly speedSm = { x: 0, v: 0 };
  private readonly occ = { x: 1, v: 0 };
  private yaw = 0;
  private userYaw = 0;
  private idle = 0;
  private zoomMul = 1;
  private readonly look = new THREE.Vector3();

  constructor(aspect: number, far: number, s: Pick<CameraSettings, 'cameraDistance' | 'cameraHeight' | 'cameraSmoothness' | 'cameraSensitivity'>) {
    this.camera = new THREE.PerspectiveCamera(BASE_FOV, aspect, 0.3, far);
    this.distance = s.cameraDistance;
    this.height = s.cameraHeight;
    this.followRate = followRateFor(s.cameraSmoothness);
    this.sensitivity = s.cameraSensitivity;
  }

  setSettings(s: Pick<CameraSettings, 'cameraDistance' | 'cameraHeight' | 'cameraSmoothness' | 'cameraSensitivity'>): void {
    this.distance = s.cameraDistance;
    this.height = s.cameraHeight;
    this.followRate = followRateFor(s.cameraSmoothness);
    this.sensitivity = s.cameraSensitivity;
  }

  setOccluders(boxes: readonly GroundBox[]): void {
    this.occluders = boxes;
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
    this.occ.x = 1;
    this.occ.v = 0;
  }

  drag(dx: number, _dy: number): void {
    this.userYaw -= dx * DRAG_YAW * this.sensitivity;
    this.idle = 0;
  }

  zoom(deltaY: number): void {
    this.zoomMul = clamp(this.zoomMul * (1 + deltaY * 0.001), ZOOM_MIN, ZOOM_MAX);
  }

  update(dt: number, pose: VehiclePose): void {
    const speedRaw = clamp(Math.abs(pose.speed) / TOP_SPEED, 0, 1);

    this.idle += dt;
    if (this.idle > IDLE_BEFORE_RECENTRE) this.userYaw *= Math.exp(-dt * 1.2);

    // Camera sits on the far side of the car: yaw = heading + π.
    const targetYaw = pose.heading + Math.PI + this.userYaw;
    // Car velocity on the ground (forward × speed + right × lateral), used to feed the spring.
    const fx = Math.sin(pose.heading);
    const fz = Math.cos(pose.heading);
    const vx = fx * pose.speed - fz * pose.lateral;
    const vz = fz * pose.speed + fx * pose.lateral;

    if (!this.initialised) {
      this.anchorX.x = pose.x;
      this.anchorX.v = vx;
      this.anchorZ.x = pose.z;
      this.anchorZ.v = vz;
      this.yaw = targetYaw;
      this.occ.x = 1;
      this.occ.v = 0;
      this.speedSm.x = speedRaw;
      this.speedSm.v = 0;
      this.initialised = true;
    } else {
      // The anchor is a critically damped spring that follows the car, with the car's velocity as
      // feed-forward. Steady driving has no lag. A jump (collision, bounce) is absorbed smoothly.
      const omega = this.followRate;
      springTo(this.anchorX, pose.x, vx, omega, dt);
      springTo(this.anchorZ, pose.z, vz, omega, dt);
      springTo(this.speedSm, speedRaw, 0, SPEED_SMOOTH_RATE, dt);
      this.yaw += angleDelta(targetYaw, this.yaw) * (1 - Math.exp(-dt * this.followRate * 0.7));
    }

    // Desired spot: behind the anchor, at the chosen height, with a small pull-back at speed.
    const speedNorm = clamp(this.speedSm.x, 0, 1);
    const dist = (this.distance + SPEED_PULLBACK * speedNorm) * this.zoomMul;
    const height = this.height * Math.sqrt(this.zoomMul);
    const desired = {
      x: this.anchorX.x + Math.sin(this.yaw) * dist,
      y: Math.max(height, MIN_CAMERA_Y),
      z: this.anchorZ.x + Math.cos(this.yaw) * dist,
    };

    // Occlusion: shorten the view ray when a building or parked car is in the way.
    const head = { x: pose.x, y: HEAD_HEIGHT, z: pose.z };
    const fullLen = Math.hypot(desired.x - head.x, desired.y - head.y, desired.z - head.z);
    const clear = occlusionFraction(head, desired, this.occluders);
    let target = 1;
    if (clear < 1) {
      target = clamp((clear * fullLen - OCCLUSION_MARGIN) / fullLen, 0, 1);
    }
    target = Math.max(target, Math.min(1, MIN_OCCLUDED_DISTANCE / Math.max(fullLen, 1e-6)));
    // Pulling in is quick; recovering is slow. Both are springs, so the camera never cuts.
    const rate = target < this.occ.x ? OCCLUSION_CLOSE_RATE : OCCLUSION_OPEN_RATE;
    springTo(this.occ, target, 0, rate, dt);
    const s = clamp(this.occ.x, 0, 1);
    const px = head.x + (desired.x - head.x) * s;
    const py = Math.max(MIN_CAMERA_Y, head.y + (desired.y - head.y) * s);
    const pz = head.z + (desired.z - head.z) * s;
    this.camera.position.set(px, py, pz);

    // Look ahead of the car, further out at speed so the road ahead stays visible.
    const ahead = LOOK_AHEAD_MIN + (LOOK_AHEAD_MAX - LOOK_AHEAD_MIN) * speedNorm;
    this.look.set(pose.x + Math.sin(pose.heading) * ahead, LOOK_HEIGHT, pose.z + Math.cos(pose.heading) * ahead);
    this.camera.lookAt(this.look);

    const fov = BASE_FOV + SPEED_FOV * speedNorm;
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }
}
