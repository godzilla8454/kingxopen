import * as THREE from 'three';
import type { ResourceTracker } from '../core/ResourceTracker';
import { ROAD_CONTACT_Y } from '../vehicle/Vehicle';
import { CATEGORIES, CATEGORY_IDS, type VehicleCategory } from './trafficModel';
import type { TrafficVehicle } from './TrafficSystem';

/*
 * Draws AI traffic with instanced meshes: one mesh per vehicle part per category, so the
 * whole fleet costs about two dozen draw calls and no per-car objects are allocated. Cars
 * are drawn from the same simulation poses the collision system uses.
 */

const BLINK_HZ = 1.6;
const AMBER = '#ffa21a';
const BRAKE = '#ff2a2a';

interface Part {
  mesh: THREE.InstancedMesh;
  /** Offset from the car origin, in car-local units before the car's own scale. */
  pos: THREE.Vector3;
  size: THREE.Vector3;
  paint: boolean;
}

interface CategoryDraw {
  parts: Part[];
  /** Lamps: amber indicators (left, right) and brake lamps (left, right). */
  indL: THREE.InstancedMesh;
  indR: THREE.InstancedMesh;
  brL: THREE.InstancedMesh;
  brR: THREE.InstancedMesh;
}

const tmpM = new THREE.Matrix4();
const tmpCar = new THREE.Matrix4();
const tmpLocal = new THREE.Matrix4();
const tmpScale = new THREE.Matrix4();
const tmpPos = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();
const tmpScl = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class TrafficRenderer {
  private readonly draws = new Map<VehicleCategory, CategoryDraw>();
  private readonly group = new THREE.Group();
  private readonly paintMat: THREE.MeshStandardMaterial;
  private readonly glassMat: THREE.MeshStandardMaterial;
  private readonly lampAmber: THREE.MeshBasicMaterial;
  private readonly lampRed: THREE.MeshBasicMaterial;
  private readonly lampGeo: THREE.BoxGeometry;
  private readonly partGeo: Record<string, THREE.BoxGeometry> = {};

  constructor(
    tracker: ResourceTracker,
    private readonly capacity: number,
    parent: THREE.Object3D,
    shadows: boolean,
  ) {
    parent.add(this.group);
    this.paintMat = tracker.track(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.45, metalness: 0.15 }));
    this.glassMat = tracker.track(new THREE.MeshStandardMaterial({ color: '#1c2630', roughness: 0.25, metalness: 0.1 }));
    this.lampAmber = tracker.track(new THREE.MeshBasicMaterial({ color: AMBER }));
    this.lampRed = tracker.track(new THREE.MeshBasicMaterial({ color: BRAKE }));
    this.lampGeo = tracker.track(new THREE.BoxGeometry(0.2, 0.14, 0.06));

    for (const id of CATEGORY_IDS) {
      const spec = CATEGORIES[id];
      const parts = partsFor(id, spec.length, spec.width, spec.height);
      const list: Part[] = parts.map((p) => {
        const key = `${p.size.x.toFixed(2)}x${p.size.y.toFixed(2)}x${p.size.z.toFixed(2)}`;
        const geo = (this.partGeo[`${id}:${key}`] ??= tracker.track(new THREE.BoxGeometry(p.size.x, p.size.y, p.size.z)));
        const mat = p.paint ? this.paintMat : this.glassMat;
        const mesh = new THREE.InstancedMesh(geo, mat, capacity);
        mesh.count = 0;
        mesh.castShadow = shadows;
        mesh.receiveShadow = false;
        mesh.frustumCulled = false;
        this.group.add(mesh);
        return { mesh, pos: p.pos, size: p.size, paint: p.paint };
      });
      const lamp = (mat: THREE.Material, n: number) => {
        const m = new THREE.InstancedMesh(this.lampGeo, mat, n);
        m.count = 0;
        m.frustumCulled = false;
        this.group.add(m);
        return m;
      };
      this.draws.set(id, {
        parts: list,
        indL: lamp(this.lampAmber, capacity),
        indR: lamp(this.lampAmber, capacity),
        brL: lamp(this.lampRed, capacity),
        brR: lamp(this.lampRed, capacity),
      });
    }
  }

  /** Writes every vehicle's pose into the instance buffers. Call once per frame. */
  update(vehicles: readonly TrafficVehicle[], time: number): void {
    const blinkOn = Math.floor(time * BLINK_HZ * 2) % 2 === 0;
    const counts = new Map<VehicleCategory, number>();
    for (const id of CATEGORY_IDS) counts.set(id, 0);

    for (const v of vehicles) {
      const draw = this.draws.get(v.cat);
      if (!draw) continue;
      const i = counts.get(v.cat)!;
      counts.set(v.cat, i + 1);
      if (i >= this.capacity) break;

      // Car pose: rotation about Y by heading (forward is local +Z), scaled per vehicle.
      tmpPos.set(v.x, ROAD_CONTACT_Y, v.z);
      tmpQuat.setFromAxisAngle(UP, v.heading);
      tmpScl.set(v.sw, v.sh, v.sl);
      tmpCar.compose(tmpPos, tmpQuat, tmpScl);

      for (const part of draw.parts) {
        tmpLocal.makeTranslation(part.pos.x, part.pos.y, part.pos.z);
        tmpM.multiplyMatrices(tmpCar, tmpLocal);
        part.mesh.setMatrixAt(i, tmpM);
        if (part.paint) part.mesh.setColorAt(i, colourOf(v.colour));
      }

      // Lamps: rear corners. Indicators blink on the turning side; brake lamps glow while slowing.
      const rearZ = -(v.spec.length * v.sl) / 2 - 0.01;
      const lampX = (v.spec.width * v.sw) / 2 - 0.22;
      const lampY = 0.78 * v.sh;
      const indOn = blinkOn && v.indicator !== 'none';
      this.placeLamp(draw.indL, i, tmpCar, -lampX, lampY, rearZ, indOn && v.indicator === 'left');
      this.placeLamp(draw.indR, i, tmpCar, lampX, lampY, rearZ, indOn && v.indicator === 'right');
      this.placeLamp(draw.brL, i, tmpCar, -lampX, lampY, rearZ, v.braking);
      this.placeLamp(draw.brR, i, tmpCar, lampX, lampY, rearZ, v.braking);
    }

    for (const id of CATEGORY_IDS) {
      const draw = this.draws.get(id)!;
      const n = Math.min(counts.get(id)!, this.capacity);
      for (const part of draw.parts) {
        part.mesh.count = n;
        part.mesh.instanceMatrix.needsUpdate = true;
        if (part.mesh.instanceColor) part.mesh.instanceColor.needsUpdate = true;
      }
      for (const m of [draw.indL, draw.indR, draw.brL, draw.brR]) {
        m.count = n;
        m.instanceMatrix.needsUpdate = true;
      }
    }
  }

  private placeLamp(mesh: THREE.InstancedMesh, i: number, car: THREE.Matrix4, x: number, y: number, z: number, on: boolean): void {
    tmpLocal.makeTranslation(x, y, z);
    tmpScale.makeScale(1, 1, on ? 1 : 0.0001);
    tmpM.multiplyMatrices(car, tmpLocal).multiply(tmpScale);
    mesh.setMatrixAt(i, tmpM);
  }

  /** Hides every car (traffic turned off). */
  clear(): void {
    for (const draw of this.draws.values()) {
      for (const part of draw.parts) part.mesh.count = 0;
      for (const m of [draw.indL, draw.indR, draw.brL, draw.brR]) m.count = 0;
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const draw of this.draws.values()) {
      for (const part of draw.parts) part.mesh.dispose();
      for (const m of [draw.indL, draw.indR, draw.brL, draw.brR]) m.dispose();
    }
    this.draws.clear();
  }
}

const colourCache = new Map<string, THREE.Color>();
function colourOf(hex: string): THREE.Color {
  let c = colourCache.get(hex);
  if (!c) {
    c = new THREE.Color(hex);
    colourCache.set(hex, c);
  }
  return c;
}

/** Body and cabin layout per category, in car-local units (forward is +Z, centred on the origin). */
function partsFor(id: VehicleCategory, L: number, W: number, H: number): Array<{ pos: THREE.Vector3; size: THREE.Vector3; paint: boolean }> {
  const part = (px: number, py: number, pz: number, sx: number, sy: number, sz: number, paint: boolean) => ({
    pos: new THREE.Vector3(px, py, pz),
    size: new THREE.Vector3(sx, sy, sz),
    paint,
  });
  const ground = 0.3; // underside clearance
  switch (id) {
    case 'bus':
      return [
        part(0, ground + (H - ground) / 2, 0, W, H - ground, L, true),
        part(0, 1.9, 0, W + 0.02, 0.7, L * 0.96, false), // window band
        part(0, 0.3, 0, W - 0.1, 0.5, L * 0.98, false), // skirt
      ];
    case 'truck':
      return [
        part(0, 1.35, 2.6, W, 2.3, 4.2, true), // cab
        part(0, 1.0, 2.6, W + 0.02, 0.9, 2.2, false), // windscreen band
        part(0, ground + 1.4, -3.2, W, 2.6, L - 5.0, true), // trailer box
        part(0, ground - 0.05, -3.2, W * 0.9, 0.3, L - 5.0, false), // chassis
      ];
    case 'van':
      return [
        part(0, ground + (H - ground) / 2, -0.4, W, H - ground, L * 0.72, true),
        part(0, 1.0, 1.9, W * 0.95, 0.8, 1.6, true),
        part(0, 1.1, 1.9, W + 0.02, 0.5, 1.2, false),
      ];
    case 'pickup':
      return [
        part(0, 0.9, 1.0, W, 0.9, 2.3, true),
        part(0, 1.35, 1.0, W * 0.9, 0.6, 1.9, false),
        part(0, 0.85, -1.9, W, 0.7, 1.5, true), // bed
      ];
    case 'suv':
      return [
        part(0, 0.9, 0, W, 0.95, L * 0.9, true),
        part(0, 1.6, -0.2, W * 0.88, 0.7, L * 0.5, false),
      ];
    default: // hatchback, sedan, luxury
      return [
        part(0, 0.9, 0, W, 0.7, L * 0.85, true),
        part(0, 1.3, -0.25, W * 0.88, 0.55, L * 0.5, false),
      ];
  }
}
