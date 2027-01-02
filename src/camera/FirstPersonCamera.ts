import * as THREE from 'three';
import { clamp } from '../core/random';

const FOV = 68;
const DRAG_LOOK = 0.0035;
const MAX_YAW = 1.6; // ≈ 92°: look out of the side windows, not behind the car
const MAX_PITCH = 0.5; // ≈ 29°
const IDLE_BEFORE_RECENTRE = 2;

const FLIP = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);

/**
 * Driver's-seat camera. The eye is an anchor inside the car body, so it moves with the
 * car's pose and its small body pitch and roll, with no extra smoothing or shake. The
 * camera looks along the car's forward axis. Drag turns the head; the view recentres
 * after a pause.
 */
export class FirstPersonCamera {
  readonly camera: THREE.PerspectiveCamera;
  private lookYaw = 0; // positive = turn right
  private lookPitch = 0; // positive = look up
  private idle = 0;
  private sensitivity = 1;
  private readonly eye = new THREE.Vector3();
  private readonly carQ = new THREE.Quaternion();
  private readonly headQ = new THREE.Quaternion();
  private readonly yawQ = new THREE.Quaternion();
  private readonly pitchQ = new THREE.Quaternion();
  private readonly axisY = new THREE.Vector3(0, 1, 0);
  private readonly axisX = new THREE.Vector3(1, 0, 0);

  constructor(aspect: number, far: number, sensitivity: number) {
    this.camera = new THREE.PerspectiveCamera(FOV, aspect, 0.2, far);
    this.sensitivity = sensitivity;
  }

  setSettings(sensitivity: number): void {
    this.sensitivity = sensitivity;
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  setFar(far: number): void {
    this.camera.far = far;
    this.camera.updateProjectionMatrix();
  }

  snap(): void {
    this.lookYaw = 0;
    this.lookPitch = 0;
    this.idle = 0;
  }

  drag(dx: number, dy: number): void {
    this.lookYaw = clamp(this.lookYaw + dx * DRAG_LOOK * this.sensitivity, -MAX_YAW, MAX_YAW);
    this.lookPitch = clamp(this.lookPitch - dy * DRAG_LOOK * this.sensitivity, -MAX_PITCH, MAX_PITCH);
    this.idle = 0;
  }

  /** @param eyeAnchor object whose world transform is the driver's eye (world matrices must be current). */
  update(dt: number, eyeAnchor: THREE.Object3D): void {
    this.idle += dt;
    if (this.idle > IDLE_BEFORE_RECENTRE) {
      const k = Math.exp(-dt * 2.5);
      this.lookYaw *= k;
      this.lookPitch *= k;
    }

    eyeAnchor.getWorldPosition(this.eye);
    eyeAnchor.getWorldQuaternion(this.carQ);

    // Car forward is +Z; the camera looks down its −Z, so flip it, then apply head turn and pitch.
    this.headQ.copy(this.carQ).multiply(FLIP);
    this.yawQ.setFromAxisAngle(this.axisY, -this.lookYaw);
    this.pitchQ.setFromAxisAngle(this.axisX, this.lookPitch);
    this.headQ.multiply(this.yawQ).multiply(this.pitchQ);

    this.camera.position.copy(this.eye);
    this.camera.quaternion.copy(this.headQ);
  }
}
