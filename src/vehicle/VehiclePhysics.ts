import { clamp } from '../core/random';

/** Normalised driver input. Produced by InputManager; consumed once per physics step. */
export interface DriveInput {
  /** -1 = full left, +1 = full right. */
  steer: number;
  /** 0 … 1 */
  throttle: number;
  /** 0 … 1 — brakes when moving forward, reverses from standstill. */
  brake: number;
  handbrake: boolean;
}

export type Gear = 'R' | 'N' | 'D';

/** Render-facing snapshot of the vehicle. Positions are interpolated by the controller. */
export interface VehiclePose {
  x: number;
  z: number;
  /** Yaw in radians. Forward vector is (sin h, 0, cos h). */
  heading: number;
  /** Signed forward speed in m/s (negative = reversing). */
  speed: number;
  /** Sideways speed in m/s (positive = towards the car's right). */
  lateral: number;
  /** Front-wheel steering angle in radians (positive = right). */
  steer: number;
  /** Longitudinal acceleration in m/s² (used for nose dive). */
  longAccel: number;
  /** Lateral acceleration in m/s² (used for body roll). */
  latAccel: number;
}

/** All driving numbers in one place. Tune here, not inside the physics code. */
export const TUNING = {
  wheelbase: 2.6,
  maxForwardSpeed: 36, // m/s ≈ 130 km/h
  maxReverseSpeed: 11, // m/s ≈ 40 km/h
  engineAccel: 8.5, // m/s² at standstill with full throttle
  brakeDecel: 22, // m/s² service brake
  reverseAccel: 4.5, // m/s² when reversing from standstill
  handbrakeDecel: 9, // m/s² extra deceleration with handbrake
  rollingResist: 0.55, // m/s² constant coasting deceleration
  dragCoeff: 0.0016, // quadratic air drag (m/s² per m²/s²)
  maxSteer: 0.6, // rad at standstill
  minSteerAtSpeed: 0.2, // rad at high speed
  steerFadeSpeed: 30, // m/s at which the steering limit reaches minSteerAtSpeed
  steerRate: 7, // 1/s — wheel angle smoothing
  yawResponse: 9, // 1/s — yaw-rate smoothing with grip
  yawResponseHandbrake: 5, // 1/s — yaw-rate smoothing while sliding
  maxYawRate: 2.4, // rad/s
  gripNormal: 6, // 1/s — sideways velocity decay
  gripHandbrake: 1.1, // 1/s — sideways velocity decay while sliding
  slideNormal: 0.05, // sideways velocity gained per radian of yaw
  slideHandbrake: 0.55,
  maxLateral: 14, // m/s
} as const;

/**
 * Arcade vehicle model: a kinematic bicycle with speed-dependent steering, simple
 * longitudinal forces (engine, brakes, drag, rolling resistance) and a sideways
 * velocity term that gives controlled slides under the handbrake.
 *
 * Deliberately has no Three.js dependency, so it can be unit-tested and reused.
 * Coordinates: x/z on the ground plane, y is up.
 */
export class VehiclePhysics {
  x = 0;
  z = 0;
  heading = 0;
  speed = 0;
  lateral = 0;
  steer = 0;
  yawRate = 0;
  longAccel = 0;
  latAccel = 0;

  reset(x: number, z: number, heading: number): void {
    this.x = x;
    this.z = z;
    this.heading = heading;
    this.speed = 0;
    this.lateral = 0;
    this.steer = 0;
    this.yawRate = 0;
    this.longAccel = 0;
    this.latAccel = 0;
  }

  get forwardX(): number {
    return Math.sin(this.heading);
  }
  get forwardZ(): number {
    return Math.cos(this.heading);
  }
  /** Car's right-hand direction (forward × up). */
  get rightX(): number {
    return -Math.cos(this.heading);
  }
  get rightZ(): number {
    return Math.sin(this.heading);
  }
  /** Magnitude of the full ground velocity, in m/s. */
  get planarSpeed(): number {
    return Math.hypot(this.speed, this.lateral);
  }

  /** Advances the model by `dt` seconds. Call with a small fixed dt (see VehicleController). */
  step(dt: number, input: DriveInput): void {
    const T = TUNING;
    const throttle = clamp(input.throttle, 0, 1);
    const brake = clamp(input.brake, 0, 1);
    const handbrake = input.handbrake;
    const s = this.speed;
    const absSpeed = Math.abs(s);

    // 1. Steering: the wheel angle eases towards a target whose limit shrinks with speed.
    const steerLimit =
      T.maxSteer + (T.minSteerAtSpeed - T.maxSteer) * clamp(absSpeed / T.steerFadeSpeed, 0, 1);
    const steerTarget = clamp(input.steer, -1, 1) * steerLimit;
    this.steer += (steerTarget - this.steer) * (1 - Math.exp(-T.steerRate * dt));

    // 2. Longitudinal forces.
    const reversing = brake > 0 && s <= 0.3;
    let accel = 0;
    if (brake > 0) {
      if (!reversing) accel -= T.brakeDecel * brake;
      else accel -= T.reverseAccel * brake * clamp(1 + s / T.maxReverseSpeed, 0, 1);
    } else if (throttle > 0) {
      const ratio = clamp(s / T.maxForwardSpeed, -1, 1);
      accel += T.engineAccel * throttle * clamp(1 - ratio * ratio, 0, 1);
    }
    if (absSpeed > 1e-3) accel -= Math.sign(s) * (T.rollingResist + T.dragCoeff * s * s);
    const slidingBrake = handbrake && absSpeed > 0.05;
    if (slidingBrake) accel -= Math.sign(s) * T.handbrakeDecel;
    this.longAccel = accel;

    // Integrate speed. Resistance alone must not flip the car's direction.
    let next = s + accel * dt;
    if (((s > 0 && next < 0) || (s < 0 && next > 0)) && !reversing) next = 0;
    this.speed = clamp(next, -T.maxReverseSpeed, T.maxForwardSpeed);

    // 3. Yaw: bicycle-model turn rate, eased for smooth rotation.
    const sliding = handbrake && absSpeed > 1;
    const yawTarget = clamp(
      (-this.speed * Math.tan(this.steer)) / T.wheelbase,
      -T.maxYawRate,
      T.maxYawRate,
    );
    const yawResponse = sliding ? T.yawResponseHandbrake : T.yawResponse;
    this.yawRate += (yawTarget - this.yawRate) * (1 - Math.exp(-yawResponse * dt));
    const dh = this.yawRate * dt;
    this.heading += dh;
    if (this.heading > Math.PI) this.heading -= Math.PI * 2;
    else if (this.heading < -Math.PI) this.heading += Math.PI * 2;
    this.latAccel = this.speed * this.yawRate;

    // 4. Sideways velocity: gained while turning, decays with grip. Large under handbrake.
    this.lateral += this.speed * dh * (sliding ? T.slideHandbrake : T.slideNormal);
    this.lateral *= Math.exp(-(sliding ? T.gripHandbrake : T.gripNormal) * dt);
    this.lateral = clamp(this.lateral, -T.maxLateral, T.maxLateral);

    // 5. Integrate position along the full velocity vector.
    this.x += (this.forwardX * this.speed + this.rightX * this.lateral) * dt;
    this.z += (this.forwardZ * this.speed + this.rightZ * this.lateral) * dt;
  }

  /**
   * Reflects the ground velocity off a surface with unit normal (nx, nz).
   * Only the component moving into the surface is removed; the rest is kept,
   * so the car slides along walls instead of stopping dead.
   */
  bounce(nx: number, nz: number, restitution: number): void {
    const fx = this.forwardX;
    const fz = this.forwardZ;
    const rx = this.rightX;
    const rz = this.rightZ;
    const vx = fx * this.speed + rx * this.lateral;
    const vz = fz * this.speed + rz * this.lateral;
    const vn = vx * nx + vz * nz;
    if (vn >= 0) return;
    const j = -(1 + restitution) * vn;
    const ux = vx + nx * j;
    const uz = vz + nz * j;
    this.speed = ux * fx + uz * fz;
    this.lateral = ux * rx + uz * rz;
  }
}
