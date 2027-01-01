import * as THREE from 'three';
import type { ResourceTracker } from '../core/ResourceTracker';
import type { QualityPreset } from '../settings/QualityPresets';
import { clamp } from '../core/random';
import type { VehiclePose } from './VehiclePhysics';
import { createCarModelParts, WHEEL_FRONT_Z, WHEEL_HALF_TRACK, WHEEL_RADIUS, WHEEL_REAR_Z } from './CarModel';
import { WheelSystem, type WheelMount } from './WheelSystem';
import { createCockpit, STEERING_VISUAL_RATIO, type Cockpit } from './CarInterior';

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
  private readonly cockpit: Cockpit;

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

    // Driver's cabin lives inside the body, so it pitches and rolls with it. Hidden in third person.
    this.cockpit = createCockpit(tracker);
    this.body.add(this.cockpit.group, this.cockpit.eyeAnchor);
    this.cockpit.group.visible = false;
  }

  /** Driver's eye anchor (first-person camera position and orientation). */
  get eyeAnchor(): THREE.Object3D {
    return this.cockpit.eyeAnchor;
  }

  /** Shows the cabin interior (first person) or hides it (third person). */
  setCockpitVisible(visible: boolean): void {
    this.cockpit.group.visible = visible;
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
    // Steering wheel follows the real front-wheel angle (visual ratio only).
    this.cockpit.steeringSpin.rotation.z = pose.steer * STEERING_VISUAL_RATIO;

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

    // Eye and mirror world transforms must be current before the camera reads them.
    this.root.updateMatrixWorld(true);
  }
}
