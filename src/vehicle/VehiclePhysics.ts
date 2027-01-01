import { clamp } from '../core/random';

/** Normalised driver input. Produced by InputManager; consumed once per physics step. */
export interface DriveInput {
  /** -1 = full left, +1 = full right. Keyboard and touch both give -1, 0 or +1. */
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

const KMH_TO_MS = 1 / 3.6;

/** Top speed of the vehicle in km/h. */
export const MAX_FORWARD_KMH = 350;

/** All driving numbers in one place. Tune here, not inside the physics code. */
export const TUNING = {
  wheelbase: 2.6,
  maxForwardSpeed: MAX_FORWARD_KMH * KMH_TO_MS, // 97.2 m/s = 350 km/h
  maxReverseSpeed: 11, // m/s ≈ 40 km/h

  // Engine: traction-limited at low speed, power-limited above ~50 m/s.
  tractionAccel: 6, // m/s² — tyre-limited launch acceleration (≈0–100 km/h in ~5 s)
  powerOverMass: 330, // m²/s³ — engine accel = min(traction, this / speed)
  dragCoeff: 0.00024, // m/s² per (m/s)² — aerodynamic drag
  rollingResist: 0.3, // m/s² — constant rolling resistance

  // Pedals: inputs are smoothed so presses ramp in instead of jumping.
  throttleRate: 3, // 1/s
  brakeRate: 5, // 1/s
  brakeDecel: 9.5, // m/s² — firm road-car brakes (≈1 g peak)
  reverseAccel: 4, // m/s² — reverse from standstill
  handbrakeDecel: 8, // m/s² — separate from the service brake

  // Steering angle limit (rad) shrinks with speed: parking lock → highway lock.
  steerLowSpeedLimit: 0.45, // ≈26° at standstill
  steerHighSpeedLimit: 0.035, // ≈2° at high speed
  steerDecaySpeed: 22, // m/s — speed at which the limit has dropped by ~2/3
  // Steering command: ramps up with how long the key is held, centres on release.
  steerRampBase: 2.2, // 1/s at the first instant of a press
  steerRampMax: 4.2, // 1/s after steerHoldForRamp seconds
  steerHoldForRamp: 0.6, // s
  steerCentreBase: 3, // 1/s
  steerCentreSpeed: 0.03, // extra 1/s per m/s (centres faster at speed)
  steerAngleRate: 6, // 1/s — wheel angle follows the command smoothly

  // Rotation and grip.
  maxYawRate: 2.4, // rad/s
  maxLateralAccel: 9, // m/s² — tyre grip limit: caps yaw rate at speed
  maxLateralAccelHandbrake: 12, // m/s² — the handbrake lets the rear come round
  yawResponse: 9, // 1/s — yaw-rate smoothing
  yawResponseHandbrake: 5, // 1/s
  gripBase: 6, // 1/s — sideways velocity decay at standstill
  gripPerMps: 0.04, // extra 1/s per m/s: more grip at speed
  gripHandbrake: 1.1, // 1/s
  slideNormal: 0.05, // sideways velocity gained per radian of yaw
  slideHandbrake: 0.55,
  maxLateral: 14, // m/s
} as const;

/** Maximum front-wheel angle (rad) allowed at a given speed (m/s). */
export function maxSteerAt(absSpeed: number): number {
  const T = TUNING;
  return (
    T.steerHighSpeedLimit +
    (T.steerLowSpeedLimit - T.steerHighSpeedLimit) * Math.exp(-absSpeed / T.steerDecaySpeed)
  );
}

/**
 * Arcade vehicle model: a kinematic bicycle with
 *  - smoothed pedals and a steering command that ramps with hold time,
 *  - a speed-dependent steering lock,
 *  - engine, brake, drag and rolling forces up to 350 km/h,
 *  - a tyre-grip limit on lateral acceleration, which caps rotation at speed,
 *  - a sideways velocity term that gives controlled slides under the handbrake.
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
  /** Front-wheel angle in radians (positive = right). */
  steer = 0;
  yawRate = 0;
  longAccel = 0;
  latAccel = 0;

  /** Smoothed pedal positions (0…1). */
  throttleCmd = 0;
  brakeCmd = 0;
  /** Steering command (-1…1), ramped from the raw input. */
  steerCmd = 0;
  /** Seconds the steering key has been held in the current direction. */
  steerHold = 0;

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
    this.throttleCmd = 0;
    this.brakeCmd = 0;
    this.steerCmd = 0;
    this.steerHold = 0;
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
  /** Ground speed in km/h — the value the speedometer shows. */
  get speedKmh(): number {
    return this.planarSpeed * 3.6;
  }

  /** Advances the model by `dt` seconds. Call with a small fixed dt (see VehicleController). */
  step(dt: number, input: DriveInput): void {
    const T = TUNING;
    const handbrake = input.handbrake;
    const absSpeed = Math.abs(this.speed);

    // 1. Pedals ramp towards the pressed amount.
    const throttleIn = clamp(input.throttle, 0, 1);
    const brakeIn = clamp(input.brake, 0, 1);
    // Presses ramp in smoothly; releases take effect at once, so lifting off never keeps pushing.
    this.throttleCmd = throttleIn > this.throttleCmd
      ? this.throttleCmd + (throttleIn - this.throttleCmd) * (1 - Math.exp(-T.throttleRate * dt))
      : throttleIn;
    this.brakeCmd = brakeIn > this.brakeCmd
      ? this.brakeCmd + (brakeIn - this.brakeCmd) * (1 - Math.exp(-T.brakeRate * dt))
      : brakeIn;

    // 2. Steering command: ramps faster the longer the key is held, centres on release.
    this.updateSteerCommand(dt, clamp(input.steer, -1, 1), absSpeed);
    const steerTarget = this.steerCmd * maxSteerAt(absSpeed);
    this.steer += (steerTarget - this.steer) * (1 - Math.exp(-T.steerAngleRate * dt));

    // 3. Longitudinal forces.
    const s = this.speed;
    const reversing = this.brakeCmd > 0.02 && s <= 0.3;
    let accel = 0;
    if (this.brakeCmd > 0.02) {
      if (!reversing) accel -= T.brakeDecel * this.brakeCmd;
      else accel -= T.reverseAccel * this.brakeCmd * clamp(1 + s / T.maxReverseSpeed, 0, 1);
    } else if (this.throttleCmd > 0.001 && s < T.maxForwardSpeed) {
      const engine = Math.min(T.tractionAccel, T.powerOverMass / Math.max(s, 3));
      accel += engine * this.throttleCmd;
    }
    if (absSpeed > 1e-3) accel -= Math.sign(s) * (T.rollingResist + T.dragCoeff * s * s);
    const slidingBrake = handbrake && absSpeed > 0.05;
    if (slidingBrake) accel -= Math.sign(s) * T.handbrakeDecel;
    this.longAccel = accel;

    // Integrate speed. Resistance alone must not flip the car's direction.
    let next = s + accel * dt;
    if (((s > 0 && next < 0) || (s < 0 && next > 0)) && !reversing) next = 0;
    this.speed = clamp(next, -T.maxReverseSpeed, T.maxForwardSpeed);

    // The wheel can never pass the speed-dependent lock, even while the car speeds up.
    const lock = maxSteerAt(Math.abs(this.speed));
    this.steer = clamp(this.steer, -lock, lock);

    // 4. Yaw: bicycle-model turn rate, capped by tyre grip so rotation stays controlled at speed.
    const sliding = handbrake && absSpeed > 1;
    const speedNow = Math.abs(this.speed);
    const gripLimit = (sliding ? T.maxLateralAccelHandbrake : T.maxLateralAccel) / Math.max(speedNow, 2);
    const yawLimit = Math.min(T.maxYawRate, gripLimit);
    const yawTarget = clamp((-this.speed * Math.tan(this.steer)) / T.wheelbase, -yawLimit, yawLimit);
    const yawResponse = sliding ? T.yawResponseHandbrake : T.yawResponse;
    this.yawRate += (yawTarget - this.yawRate) * (1 - Math.exp(-yawResponse * dt));
    this.yawRate = clamp(this.yawRate, -yawLimit, yawLimit);
    const dh = this.yawRate * dt;
    this.heading += dh;
    if (this.heading > Math.PI) this.heading -= Math.PI * 2;
    else if (this.heading < -Math.PI) this.heading += Math.PI * 2;
    this.latAccel = this.speed * this.yawRate;

    // 5. Sideways velocity: small while driving, large under handbrake. Grip rises with speed.
    this.lateral += this.speed * dh * (sliding ? T.slideHandbrake : T.slideNormal);
    const grip = sliding ? T.gripHandbrake : T.gripBase + T.gripPerMps * speedNow;
    this.lateral *= Math.exp(-grip * dt);
    this.lateral = clamp(this.lateral, -T.maxLateral, T.maxLateral);

    // Never exceed the top speed, including the sideways component.
    const planar = this.planarSpeed;
    if (planar > T.maxForwardSpeed) {
      const k = T.maxForwardSpeed / planar;
      this.speed *= k;
      this.lateral *= k;
    }

    // 6. Integrate position along the full velocity vector.
    this.x += (this.forwardX * this.speed + this.rightX * this.lateral) * dt;
    this.z += (this.forwardZ * this.speed + this.rightZ * this.lateral) * dt;
  }

  private updateSteerCommand(dt: number, steerIn: number, absSpeed: number): void {
    const T = TUNING;
    if (steerIn === 0) {
      // Released: return towards centre at a rate that grows slightly with speed.
      this.steerHold = 0;
      const rate = T.steerCentreBase + T.steerCentreSpeed * absSpeed;
      this.steerCmd = moveTowards(this.steerCmd, 0, rate * dt);
      return;
    }
    const sameDirection = this.steerCmd === 0 || Math.sign(this.steerCmd) === Math.sign(steerIn);
    this.steerHold = sameDirection ? this.steerHold + dt : 0;
    const ramp = T.steerRampBase + (T.steerRampMax - T.steerRampBase) * clamp(this.steerHold / T.steerHoldForRamp, 0, 1);
    this.steerCmd = moveTowards(this.steerCmd, steerIn, ramp * dt);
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

/** Moves `value` towards `target` by at most `maxStep`. */
function moveTowards(value: number, target: number, maxStep: number): number {
  const d = target - value;
  if (Math.abs(d) <= maxStep) return target;
  return value + Math.sign(d) * maxStep;
}
