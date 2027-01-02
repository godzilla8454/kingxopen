import { clamp } from '../core/random';
import type { VehiclePhysics } from './VehiclePhysics';

/** Axis-aligned box on the ground plane (metres). */
export interface GroundBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Height of the obstacle in metres. Omitted = full height (used by the camera occlusion test). */
  top?: number;
}

/** Solid vertical cylinder on the ground plane (roundabout islands, planters). */
export interface GroundCircle {
  cx: number;
  cz: number;
  r: number;
  top?: number;
}

/** Collision radius of each of the two body circles. */
export const BODY_RADIUS = 1.0;
/** Distance from the car centre to each body circle (front and rear). */
export const AXLE_OFFSET = 1.35;

const WALL_RESTITUTION = 0.05;
const BOX_RESTITUTION = 0.05;

/**
 * Static collision world for the vehicle: solid boxes (buildings, parked cars) plus
 * the road kerbs and the world limit. The car is modelled as two circles (front and
 * rear), which gives stable sliding along walls without a full physics engine.
 */
export class WorldColliders {
  readonly boxes: GroundBox[] = [];
  readonly circles: GroundCircle[] = [];
  /** Moving discs (traffic) near the car, refreshed every frame by the traffic system. */
  readonly dynamic: GroundCircle[] = [];
  /** Kerb line: the car's body circles may not cross |z| > curbZ (Infinity = no kerb wall). */
  readonly curbZ: number;
  readonly worldLimitX: number;

  /**
   * `roadHalfWidth` and `worldHalfLength` describe a single straight street with a kerb
   * wall and an end limit. Pass null for both in an open network (like KING CITY), where
   * the solid boxes and circles are the only obstacles.
   */
  constructor(roadHalfWidth: number | null = null, worldHalfLength: number | null = null) {
    this.curbZ = roadHalfWidth === null ? Infinity : roadHalfWidth - 0.3;
    this.worldLimitX = worldHalfLength === null ? Infinity : worldHalfLength - 5;
  }

  /** Pushes the vehicle out of every obstacle and removes velocity going into them. */
  resolve(p: VehiclePhysics): void {
    for (let pass = 0; pass < 2; pass++) {
      this.resolveCircle(p, AXLE_OFFSET);
      this.resolveCircle(p, -AXLE_OFFSET);
    }
  }

  private resolveCircle(p: VehiclePhysics, offset: number): void {
    const R = BODY_RADIUS;

    // Kerbs (both sides) and the world edge.
    const limZ = this.curbZ - R;
    const cz = p.z + p.forwardZ * offset;
    if (cz > limZ) {
      p.z -= cz - limZ;
      p.bounce(0, -1, WALL_RESTITUTION);
    } else if (cz < -limZ) {
      p.z += -limZ - cz;
      p.bounce(0, 1, WALL_RESTITUTION);
    }
    const cx = p.x + p.forwardX * offset;
    if (cx > this.worldLimitX) {
      p.x -= cx - this.worldLimitX;
      p.bounce(-1, 0, WALL_RESTITUTION);
    } else if (cx < -this.worldLimitX) {
      p.x += -this.worldLimitX - cx;
      p.bounce(1, 0, WALL_RESTITUTION);
    }

    // Solid boxes: circle vs AABB.
    for (const b of this.boxes) {
      const px = p.x + p.forwardX * offset;
      const pz = p.z + p.forwardZ * offset;
      if (px < b.minX - R || px > b.maxX + R || pz < b.minZ - R || pz > b.maxZ + R) continue;

      const qx = clamp(px, b.minX, b.maxX);
      const qz = clamp(pz, b.minZ, b.maxZ);
      const dx = px - qx;
      const dz = pz - qz;
      const d2 = dx * dx + dz * dz;

      let nx: number;
      let nz: number;
      let pen: number;
      if (d2 > 1e-10) {
        if (d2 >= R * R) continue;
        const d = Math.sqrt(d2);
        nx = dx / d;
        nz = dz / d;
        pen = R - d;
      } else {
        // Circle centre inside the box: push out through the nearest face.
        const left = px - b.minX;
        const right = b.maxX - px;
        const back = pz - b.minZ;
        const front = b.maxZ - pz;
        const m = Math.min(left, right, back, front);
        if (m === left) { nx = -1; nz = 0; }
        else if (m === right) { nx = 1; nz = 0; }
        else if (m === back) { nx = 0; nz = -1; }
        else { nx = 0; nz = 1; }
        pen = m + R;
      }
      p.x += nx * pen;
      p.z += nz * pen;
      p.bounce(nx, nz, BOX_RESTITUTION);
    }

    // Solid discs: circle vs circle.
    const px = p.x + p.forwardX * offset;
    const pz = p.z + p.forwardZ * offset;
    // Static discs, then the moving traffic discs near the car. The car is pushed out of both;
    // other vehicles are never moved by this (no teleporting after a collision).
    for (let pass = 0; pass < 2; pass++) {
      const list = pass === 0 ? this.circles : this.dynamic;
      for (const c of list) {
        const dx = px - c.cx;
        const dz = pz - c.cz;
        const min = R + c.r;
        const d2 = dx * dx + dz * dz;
        if (d2 >= min * min) continue;
        const d = Math.sqrt(d2);
        const nx = d > 1e-6 ? dx / d : 1;
        const nz = d > 1e-6 ? dz / d : 0;
        const pen = min - d;
        p.x += nx * pen;
        p.z += nz * pen;
        p.bounce(nx, nz, BOX_RESTITUTION);
      }
    }
  }
}
