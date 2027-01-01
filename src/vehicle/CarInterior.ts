import * as THREE from 'three';
import type { ResourceTracker } from '../core/ResourceTracker';
import { matrixOf, mergeParts, part } from '../scene/geometryUtils';

/*
 * Basic driver's cabin, built inside the existing exterior body. It is not a separate model:
 * the exterior body, glass and wheels are unchanged. Local space matches the car:
 * +Z forward, +Y up, +X is the car's LEFT, which is the driver's side.
 *
 * The cabin floor is the body's top surface (y ≈ 0.9), and the glass cabin gives the windows.
 * Interior meshes are hidden in third person (they are inside the closed body).
 *   cabin mesh (floor, dash, seats, mirror)   1 draw
 *   centre screen (emissive)                   1 draw
 *   steering wheel (rim, spokes, hub)          1 draw
 *   steering column                            1 draw
 */

/** Driver's eye, relative to the body origin. ≈1.12 m above the road, seated behind the wheel. */
export const DRIVER_EYE = new THREE.Vector3(0.36, 1.12, -0.28);

const WHEEL_CENTRE = new THREE.Vector3(0.36, 1.06, 0.38);
/** Wheel tilt (rad) about X: the wheel's face points back and up, towards the driver. */
const WHEEL_TILT = 0.42;
const WHEEL_RADIUS = 0.17;
/**
 * Steering-wheel turns per radian of road-wheel angle. Visual only: the road wheels and the physics
 * use the real steer angle. A ratio of 3 keeps the rim readable at low speed without a full 15:1 spin.
 */
export const STEERING_VISUAL_RATIO = 3;

export interface Cockpit {
  /** Interior meshes. Parent: the car body, so they pitch and roll with it. */
  group: THREE.Group;
  /** Driver's eye. Parent: the car body. Its world transform is the first-person camera pose. */
  eyeAnchor: THREE.Object3D;
  /** Rotated about its own Z axis by the steering input. */
  steeringSpin: THREE.Object3D;
}

function box(w: number, h: number, d: number): THREE.BufferGeometry {
  return new THREE.BoxGeometry(w, h, d);
}

export function createCockpit(tracker: ResourceTracker): Cockpit {
  const group = new THREE.Group();

  // ---- Static cabin: floor carpet, dashboard, seats, rear-view mirror.
  const cabinGeo = mergeParts([
    part(box(1.46, 0.02, 2.0), '#1b1d21', matrixOf([0, 0.915, -0.4])), // floor carpet
    part(box(1.6, 0.08, 0.24), '#24272d', matrixOf([0, 0.94, 0.65])), // dashboard (top ≈ 0.98 m)
    part(box(0.5, 0.08, 0.5), '#2c2f36', matrixOf([0.36, 0.96, -0.42])), // driver seat cushion
    part(box(0.5, 0.5, 0.1), '#2c2f36', matrixOf([0.36, 1.18, -0.6])), // driver seat back
    part(box(0.5, 0.08, 0.5), '#2c2f36', matrixOf([-0.36, 0.96, -0.42])), // passenger seat cushion
    part(box(0.5, 0.5, 0.1), '#2c2f36', matrixOf([-0.36, 1.18, -0.6])), // passenger seat back
    part(box(0.26, 0.07, 0.04), '#0d0e10', matrixOf([0, 1.3, 0.2])), // rear-view mirror
    part(box(0.04, 0.1, 0.04), '#0d0e10', matrixOf([0, 1.36, 0.24])), // mirror stalk
  ]);
  const cabinMat = tracker.track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }));
  const cabin = new THREE.Mesh(tracker.track(cabinGeo), cabinMat);
  cabin.castShadow = false;
  cabin.receiveShadow = false;
  group.add(cabin);

  // ---- Centre screen: small emissive panel on the dashboard.
  const screenMat = tracker.track(
    new THREE.MeshStandardMaterial({ color: '#0b1724', emissive: '#1d4f7a', emissiveIntensity: 0.7, roughness: 0.3 }),
  );
  const screen = new THREE.Mesh(
    tracker.track(box(0.3, 0.01, 0.16).translate(-0.1, 1.0, 0.62)),
    screenMat,
  );
  group.add(screen);

  // ---- Steering: column, then wheel. The wheel spins inside the tilted column frame.
  const steering = new THREE.Group();
  steering.position.copy(WHEEL_CENTRE);
  steering.rotation.x = WHEEL_TILT;
  group.add(steering);

  const columnGeo = new THREE.CylinderGeometry(0.025, 0.025, 0.24, 8)
    .rotateX(Math.PI / 2)
    .translate(0, 0, 0.12);
  const columnMat = tracker.track(new THREE.MeshStandardMaterial({ color: '#2a2d33', roughness: 0.6 }));
  steering.add(new THREE.Mesh(tracker.track(columnGeo), columnMat));

  const spin = new THREE.Group();
  steering.add(spin);
  const spokes: THREE.BufferGeometry[] = [];
  for (const a of [Math.PI / 2, -Math.PI / 6, (7 * Math.PI) / 6]) {
    spokes.push(
      part(
        new THREE.BoxGeometry(WHEEL_RADIUS * 1.05, 0.03, 0.02),
        '#1a1c21',
        matrixOf([Math.cos(a) * 0.09, Math.sin(a) * 0.09, 0], [0, 0, a]),
      ),
    );
  }
  const wheelGeo = mergeParts([
    part(new THREE.TorusGeometry(WHEEL_RADIUS, 0.018, 10, 28), '#121419'),
    part(new THREE.CylinderGeometry(0.05, 0.05, 0.05, 12).rotateX(Math.PI / 2), '#0e0f12'),
    ...spokes,
  ]);
  const wheelMat = tracker.track(new THREE.MeshStandardMaterial({ color: '#121419', roughness: 0.55 }));
  spin.add(new THREE.Mesh(tracker.track(wheelGeo), wheelMat));

  // ---- Driver's eye anchor. Not rendered; it only carries the transform.
  const eyeAnchor = new THREE.Object3D();
  eyeAnchor.position.copy(DRIVER_EYE);
  return { group, eyeAnchor, steeringSpin: spin };
}
