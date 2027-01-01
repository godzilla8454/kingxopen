import * as THREE from 'three';
import type { ResourceTracker } from '../core/ResourceTracker';
import type { QualityPreset } from '../settings/QualityPresets';
import { clamp } from '../core/random';
import type { VehiclePose } from './VehiclePhysics';
import { createCarModelParts, WHEEL_FRONT_Z, WHEEL_HALF_TRACK, WHEEL_RADIUS, WHEEL_REAR_Z } from './CarModel';
import { WheelSystem, type WheelMount } from './WheelSystem';

/** Height of the road surface the tyres rest on (road mesh sits at y = 0.02). */
export const ROAD_CONTACT_Y = 0.02;

/**
 * Visual player car. It owns no physics: it renders the VehiclePose produced by
 * VehicleController, adds wheel animation and a light body pitch/roll for suspension feel.
 */
export class Vehicle {
  readonly root = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly wheels: WheelSystem;
  private readonly tailMaterial: THREE.MeshStandardMaterial;
  private pitch = 0;
  private roll = 0;
  private tailIntensity = 0.35;

  constructor(tracker: ResourceTracker, q: QualityPreset) {
    const parts = createCarModelParts(tracker, q.shadows);

    this.root.add(this.body);
    this.body.add(parts.body, parts.glass, parts.headlights, parts.taillights);
    this.tailMaterial = parts.tailMaterial;
    parts.glass.renderOrder = 1; // draw glass after opaque body

    const mounts: WheelMount[] = [
      { position: new THREE.Vector3(-WHEEL_HALF_TRACK, WHEEL_RADIUS, WHEEL_FRONT_Z), steerable: true },
      { position: new THREE.Vector3(WHEEL_HALF_TRACK, WHEEL_RADIUS, WHEEL_FRONT_Z), steerable: true },
      { position: new THREE.Vector3(-WHEEL_HALF_TRACK, WHEEL_RADIUS, WHEEL_REAR_Z), steerable: false },
      { position: new THREE.Vector3(WHEEL_HALF_TRACK, WHEEL_RADIUS, WHEEL_REAR_Z), steerable: false },
    ];
    this.wheels = new WheelSystem(this.root, parts.wheelGeometry, parts.wheelMaterial, mounts, q.shadows);
  }

  /** Accumulated wheel roll in radians. */
  get wheelSpin(): number {
    return this.wheels.spinAngle;
  }

  /** Applies the pose to the scene. Call once per rendered frame, before the camera. */
  sync(pose: VehiclePose, dt: number, braking: boolean): void {
    this.root.position.set(pose.x, ROAD_CONTACT_Y, pose.z);
    this.root.rotation.y = pose.heading;

    this.wheels.update(dt, pose.speed, pose.steer);

    // Body pitch (nose dips under braking) and roll (leans away from the turn).
    const k = 1 - Math.exp(-dt * 10);
    const targetPitch = clamp(-pose.longAccel * 0.0022, -0.035, 0.035);
    const targetRoll = clamp(pose.latAccel * 0.0024, -0.04, 0.04);
    this.pitch += (targetPitch - this.pitch) * k;
    this.roll += (targetRoll - this.roll) * k;
    this.body.rotation.set(this.pitch, 0, this.roll);

    const tailTarget = braking ? 1.6 : 0.35;
    if (tailTarget !== this.tailIntensity) {
      this.tailIntensity = tailTarget;
      this.tailMaterial.emissiveIntensity = tailTarget;
    }
  }
}
