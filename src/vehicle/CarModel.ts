import * as THREE from 'three';
import type { ResourceTracker } from '../core/ResourceTracker';
import { matrixOf, mergeParts, part } from '../scene/geometryUtils';

/*
 * Procedural car built from a handful of merged meshes (≈8 draw calls in total):
 *   body (paint + trim, vertex-coloured)   1 draw
 *   glass cabin                            1 draw
 *   headlights / taillights                2 draws
 *   wheels (shared geometry, 4 meshes)     4 draws
 * Local space: +Z forward, +Y up, +X is the car's LEFT.
 */

export const WHEEL_RADIUS = 0.34;
export const WHEEL_HALF_TRACK = 0.92;
export const WHEEL_FRONT_Z = 1.35;
export const WHEEL_REAR_Z = -1.35;
export const BODY_PAINT = '#f2b705';
const TRIM = '#15171a';
const TIRE = '#14161a';

export interface CarModelParts {
  body: THREE.Mesh;
  glass: THREE.Mesh;
  headlights: THREE.Mesh;
  taillights: THREE.Mesh;
  tailMaterial: THREE.MeshStandardMaterial;
  wheelGeometry: THREE.BufferGeometry;
  bodyMaterial: THREE.MeshStandardMaterial;
  wheelMaterial: THREE.MeshStandardMaterial;
}

/**
 * Extrudes a side-view profile (x = length, y = height) across the car's width,
 * with a small bevel so the body catches light instead of looking like boxes.
 */
function extrudeProfile(points: ReadonlyArray<readonly [number, number]>, width: number, bevel: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) shape.lineTo(points[i][0], points[i][1]);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 1,
    steps: 1,
  });
  geo.translate(0, 0, -width / 2);
  // Shape x → car Z (length), extrusion → car X (width).
  geo.rotateY(-Math.PI / 2);
  return geo;
}

function box(w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry {
  return new THREE.BoxGeometry(w, h, d).translate(x, y, z);
}

/** Wheel with tyre, rim and five spokes. Axis along X; spins around it. */
export function createWheelGeometry(): THREE.BufferGeometry {
  const tire = part(new THREE.CylinderGeometry(WHEEL_RADIUS, WHEEL_RADIUS, 0.26, 18).rotateZ(Math.PI / 2), TIRE);
  const rim = part(new THREE.CylinderGeometry(0.22, 0.22, 0.28, 14).rotateZ(Math.PI / 2), '#9aa1aa');
  const spokes: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 5; i++) {
    spokes.push(
      part(new THREE.BoxGeometry(0.34, 0.06, 0.38), '#e4e7ec', matrixOf([0, 0, 0], [(i * Math.PI * 2) / 5, 0, 0])),
    );
  }
  return mergeParts([tire, rim, ...spokes]);
}

export function createCarModelParts(tracker: ResourceTracker, shadows: boolean): CarModelParts {
  // ---- Body: side profile extruded across the width, plus trim and details.
  const bodyGeo = mergeParts([
    part(extrudeProfile(
      [[-2.15, 0.3], [-2.15, 0.78], [-1.6, 0.9], [1.3, 0.9], [2.05, 0.8], [2.15, 0.62], [2.15, 0.3]],
      1.8,
      0.06,
    ), BODY_PAINT),
    part(box(1.52, 0.06, 1.1, 0, 1.39, -0.25), BODY_PAINT), // roof cap over the glass
    part(box(1.86, 0.22, 0.16, 0, 0.4, 2.2), TRIM), // front bumper
    part(box(1.86, 0.22, 0.16, 0, 0.4, -2.2), TRIM), // rear bumper
    part(box(0.08, 0.12, 3.2, -0.92, 0.24, 0), TRIM), // left sill
    part(box(0.08, 0.12, 3.2, 0.92, 0.24, 0), TRIM), // right sill
    part(box(1.0, 0.16, 0.04, 0, 0.6, 2.18), TRIM), // grille
    part(box(0.16, 0.1, 0.14, -1.0, 1.0, 0.5), TRIM), // mirrors
    part(box(0.16, 0.1, 0.14, 1.0, 1.0, 0.5), TRIM),
  ]);
  const bodyMaterial = tracker.track(
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.25 }),
  );
  const body = new THREE.Mesh(tracker.track(bodyGeo), bodyMaterial);
  body.castShadow = shadows;
  body.receiveShadow = true;

  // ---- Glass cabin: windscreen, side windows and rear glass in one tinted mesh.
  const glassGeo = extrudeProfile(
    [[-1.25, 0.86], [-0.8, 1.36], [0.3, 1.36], [0.95, 0.86]],
    1.5,
    0.03,
  );
  const glassMaterial = tracker.track(
    new THREE.MeshStandardMaterial({ color: '#22313f', roughness: 0.12, metalness: 0.35 }),
  );
  const glass = new THREE.Mesh(tracker.track(glassGeo), glassMaterial);
  glass.castShadow = false;
  glass.receiveShadow = false;

  // ---- Lights. Separate materials so the taillights can brighten under braking.
  const headMaterial = tracker.track(
    new THREE.MeshStandardMaterial({ color: '#fff6d6', emissive: '#fff0c8', emissiveIntensity: 1.2, roughness: 0.2 }),
  );
  const headlights = new THREE.Mesh(
    tracker.track(mergeParts([box(0.42, 0.12, 0.06, -0.6, 0.72, 2.13), box(0.42, 0.12, 0.06, 0.6, 0.72, 2.13)])),
    headMaterial,
  );
  const tailMaterial = tracker.track(
    new THREE.MeshStandardMaterial({ color: '#7a0000', emissive: '#ff1a1a', emissiveIntensity: 0.35, roughness: 0.3 }),
  );
  const taillights = new THREE.Mesh(
    tracker.track(mergeParts([box(0.5, 0.1, 0.06, -0.6, 0.76, -2.13), box(0.5, 0.1, 0.06, 0.6, 0.76, -2.13)])),
    tailMaterial,
  );

  const wheelMaterial = tracker.track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }));
  const wheelGeometry = tracker.track(createWheelGeometry());

  return {
    body,
    glass,
    headlights,
    taillights,
    tailMaterial,
    wheelGeometry,
    bodyMaterial,
    wheelMaterial,
  };
}
