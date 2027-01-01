import { WorldColliders } from './WorldColliders';
import { VehiclePhysics, type DriveInput, type Gear, type VehiclePose } from './VehiclePhysics';

/** Physics always runs at this fixed step, regardless of render frame rate. */
export const FIXED_STEP = 1 / 120;
/** Upper bound on steps per rendered frame (avoids a spiral of death on slow devices). */
const MAX_STEPS = 12;

export interface VehicleSpawn {
  x: number;
  z: number;
  heading: number;
}

export interface VehicleSnapshot extends VehicleSpawn {
  speed: number;
  lateral: number;
  steer: number;
  yawRate: number;
}

/**
 * Owns the vehicle's physics state and drives it with a fixed-timestep accumulator.
 * Exposes an interpolated `pose` for rendering, so motion stays smooth even when the
 * display runs at a different rate from the physics.
 */
export class VehicleController {
  readonly physics = new VehiclePhysics();
  readonly pose: VehiclePose = {
    x: 0,
    z: 0,
    heading: 0,
    speed: 0,
    lateral: 0,
    steer: 0,
    longAccel: 0,
    latAccel: 0,
  };

  private prevX = 0;
  private prevZ = 0;
  private prevHeading = 0;
  private accumulator = 0;
  private braking = false;

  constructor(
    private readonly colliders: WorldColliders,
    private readonly spawn: VehicleSpawn,
  ) {
    this.reset();
  }

  /** Returns the car to the spawn point with zero velocity and a stable driving state. */
  reset(): void {
    const p = this.physics;
    p.reset(this.spawn.x, this.spawn.z, this.spawn.heading);
    this.accumulator = 0;
    this.braking = false;
    this.prevX = p.x;
    this.prevZ = p.z;
    this.prevHeading = p.heading;
    this.writePose(1);
  }

  /** Advances the simulation by the frame time `dt` (seconds) using the given input. */
  update(dt: number, input: DriveInput): void {
    this.accumulator += dt;
    let steps = 0;
    const p = this.physics;
    while (this.accumulator >= FIXED_STEP && steps < MAX_STEPS) {
      this.prevX = p.x;
      this.prevZ = p.z;
      this.prevHeading = p.heading;
      p.step(FIXED_STEP, input);
      this.colliders.resolve(p);
      this.accumulator -= FIXED_STEP;
      steps++;
    }
    if (steps === MAX_STEPS) this.accumulator = 0;
    this.braking = input.brake > 0 || input.handbrake;
    this.writePose(this.accumulator / FIXED_STEP);
  }

  /** Gear shown on the dashboard, derived from the real motion and pedals. */
  gear(input: DriveInput): Gear {
    const s = this.physics.speed;
    if (s > 0.4) return 'D';
    if (s < -0.4) return 'R';
    if (input.throttle > 0) return 'D';
    if (input.brake > 0) return 'R';
    return 'N';
  }

  /** True while the brake or handbrake is held (drives brake-light intensity). */
  get isBraking(): boolean {
    return this.braking;
  }

  snapshot(): VehicleSnapshot {
    const p = this.physics;
    return {
      x: p.x,
      z: p.z,
      heading: p.heading,
      speed: p.speed,
      lateral: p.lateral,
      steer: p.steer,
      yawRate: p.yawRate,
    };
  }

  /** Restores a snapshot (used when the world is rebuilt for a quality change). */
  restore(s: VehicleSnapshot): void {
    const p = this.physics;
    p.reset(s.x, s.z, s.heading);
    p.speed = s.speed;
    p.lateral = s.lateral;
    p.steer = s.steer;
    p.yawRate = s.yawRate;
    this.prevX = p.x;
    this.prevZ = p.z;
    this.prevHeading = p.heading;
    this.writePose(1);
  }

  private writePose(alpha: number): void {
    const p = this.physics;
    const a = Math.min(Math.max(alpha, 0), 1);
    this.pose.x = this.prevX + (p.x - this.prevX) * a;
    this.pose.z = this.prevZ + (p.z - this.prevZ) * a;
    const dh = Math.atan2(Math.sin(p.heading - this.prevHeading), Math.cos(p.heading - this.prevHeading));
    this.pose.heading = this.prevHeading + dh * a;
    this.pose.speed = p.speed;
    this.pose.lateral = p.lateral;
    this.pose.steer = p.steer;
    this.pose.longAccel = p.longAccel;
    this.pose.latAccel = p.latAccel;
  }
}
