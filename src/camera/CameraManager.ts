import * as THREE from 'three';
import type { Vehicle } from '../vehicle/Vehicle';
import type { VehiclePose } from '../vehicle/VehiclePhysics';
import type { GroundBox } from '../vehicle/WorldColliders';
import type { CameraMode, CameraSettings } from './CameraSettings';
import { FirstPersonCamera } from './FirstPersonCamera';
import { ThirdPersonCamera } from './ThirdPersonCamera';

/** Time to blend from one view to the other. Long enough to read as motion, short enough to feel responsive. */
const BLEND_SECONDS = 0.6;

/** A point in the car's frame: metres ahead (f), to the car's right (r), and height above the road (y). */
interface CarLocal {
  f: number;
  r: number;
  y: number;
}

interface Blend {
  t: number;
  /** Start of the blend, in car-local coordinates, so the camera rides with the car during the blend. */
  from: CarLocal;
  fromQuat: THREE.Quaternion;
  fromFov: number;
}

function toCarLocal(p: THREE.Vector3, pose: VehiclePose): CarLocal {
  const dx = p.x - pose.x;
  const dz = p.z - pose.z;
  const s = Math.sin(pose.heading);
  const c = Math.cos(pose.heading);
  return { f: dx * s + dz * c, r: -dx * c + dz * s, y: p.y };
}

function fromCarLocal(l: CarLocal, pose: VehiclePose, out: THREE.Vector3): THREE.Vector3 {
  const s = Math.sin(pose.heading);
  const c = Math.cos(pose.heading);
  out.set(pose.x + l.f * s - l.r * c, l.y, pose.z + l.f * c + l.r * s);
  return out;
}

/** Smoothstep easing: starts and ends with no velocity. */
function ease(t: number): number {
  const c = Math.min(Math.max(t, 0), 1);
  return c * c * (3 - 2 * c);
}

/**
 * The single camera used for rendering while driving. It owns the third- and first-person rigs and
 * copies their pose to the output camera. On a switch it blends from the pose currently on screen,
 * so the view never cuts or goes black.
 */
export class CameraManager {
  /** Output camera. Always valid, and always the one the renderer uses while driving. */
  readonly camera: THREE.PerspectiveCamera;
  private readonly third: ThirdPersonCamera;
  private readonly first: FirstPersonCamera;
  private mode: CameraMode = 'third';
  private blend: Blend | null = null;
  private lastPose: VehiclePose | null = null;

  constructor(aspect: number, far: number, s: CameraSettings) {
    this.camera = new THREE.PerspectiveCamera(60, aspect, 0.3, far);
    this.third = new ThirdPersonCamera(aspect, far, s);
    this.first = new FirstPersonCamera(aspect, far, s.cameraSensitivity);
  }

  get currentMode(): CameraMode {
    return this.mode;
  }

  get transitioning(): boolean {
    return this.blend !== null;
  }

  setSettings(s: CameraSettings): void {
    this.third.setSettings(s);
    this.first.setSettings(s.cameraSensitivity);
  }

  setOccluders(boxes: readonly GroundBox[]): void {
    this.third.setOccluders(boxes);
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.third.setAspect(aspect);
    this.first.setAspect(aspect);
  }

  setFar(far: number): void {
    this.camera.far = far;
    this.camera.updateProjectionMatrix();
    this.third.setFar(far);
    this.first.setFar(far);
  }

  /** Starts a drive: sets the view and places it immediately (no blend from the menu). */
  begin(mode: CameraMode): void {
    this.mode = mode;
    this.blend = null;
    this.third.snap();
    this.first.snap();
  }

  /** Recentres the view after a vehicle reset. Instant, so the camera does not sweep across the road. */
  snap(): void {
    this.blend = null;
    this.third.snap();
    this.first.snap();
  }

  /** Switches between third- and first-person, blending from the view on screen. */
  toggle(): void {
    this.setMode(this.mode === 'third' ? 'first' : 'third');
  }

  setMode(mode: CameraMode): void {
    if (mode === this.mode) return;
    const pose = this.lastPose;
    const from = pose
      ? toCarLocal(this.camera.position, pose)
      : { f: 0, r: 0, y: this.camera.position.y };
    this.mode = mode;
    if (mode === 'third') this.third.snap();
    else this.first.snap();
    this.blend = { t: 0, from, fromQuat: this.camera.quaternion.clone(), fromFov: this.camera.fov };
  }

  drag(dx: number, dy: number): void {
    if (this.mode === 'third') this.third.drag(dx, dy);
    else this.first.drag(dx, dy);
  }

  zoom(deltaY: number): void {
    // Zoom only applies to the third-person camera; first person has a fixed lens.
    if (this.mode === 'third') this.third.zoom(deltaY);
  }

  update(dt: number, pose: VehiclePose, vehicle: Vehicle): void {
    const rig = this.mode === 'third' ? this.third : this.first;
    if (this.mode === 'third') this.third.update(dt, pose);
    else this.first.update(dt, vehicle.eyeAnchor);
    this.lastPose = pose;

    const target = rig.camera;
    const out = this.camera;
    if (this.blend) {
      const b = this.blend;
      b.t += dt;
      const a = ease(b.t / BLEND_SECONDS);
      // Interpolate in the car's frame, so the camera moves with the car rather than sweeping past it.
      const to = toCarLocal(target.position, pose);
      const mid: CarLocal = {
        f: b.from.f + (to.f - b.from.f) * a,
        r: b.from.r + (to.r - b.from.r) * a,
        y: b.from.y + (to.y - b.from.y) * a,
      };
      fromCarLocal(mid, pose, out.position);
      out.quaternion.slerpQuaternions(b.fromQuat, target.quaternion, a);
      out.fov = b.fromFov + (target.fov - b.fromFov) * a;
      if (b.t >= BLEND_SECONDS) this.blend = null;
    } else {
      out.position.copy(target.position);
      out.quaternion.copy(target.quaternion);
      out.fov = target.fov;
    }
    out.updateProjectionMatrix();
  }
}
