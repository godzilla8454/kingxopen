import * as THREE from 'three';
import type { ResourceTracker } from '../core/ResourceTracker';
import { pick, range, type Random } from '../core/random';
import type { QualityPreset } from '../settings/QualityPresets';
import { LAMP_Z, PARKED_CAR_Z, TREE_Z, WORLD_HALF_LENGTH } from './constants';
import type { GroundBox } from '../vehicle/WorldColliders';
import { matrixOf, mergeParts, part } from './geometryUtils';

const LAMP_POLE = '#2f343b';
const CAR_PALETTE = ['#c62828', '#1e4e8c', '#eeeeee', '#2b2b2b', '#d9a400', '#4d7c52', '#8a8f96', '#f4f1ea'];
const FOLIAGE_PALETTE = ['#3f7a3a', '#4c8a3f', '#2f6b33', '#5e9747'];

/** Street lights: one InstancedMesh for every pole on both sidewalks. */
export function createStreetLights(tracker: ResourceTracker, q: QualityPreset): THREE.InstancedMesh {
  const lampGeo = mergeParts([
    part(new THREE.CylinderGeometry(0.09, 0.12, 7.6, 6).translate(0, 3.8, 0), LAMP_POLE),
    part(new THREE.BoxGeometry(2.4, 0.14, 0.16).translate(1.2, 7.5, 0), LAMP_POLE),
    part(new THREE.BoxGeometry(0.7, 0.16, 0.38).translate(2.35, 7.4, 0), '#fff3d1'),
  ]);
  const mat = tracker.track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.2 }));

  const positions: THREE.Matrix4[] = [];
  for (let x = -WORLD_HALF_LENGTH + 8; x < WORLD_HALF_LENGTH; x += q.lampSpacing) {
    for (const side of [-1, 1]) {
      // Arm points toward the road: +X rotated by ±90° about Y.
      positions.push(matrixOf([x, 0, side * LAMP_Z], [0, side > 0 ? Math.PI / 2 : -Math.PI / 2, 0]));
    }
  }

  const mesh = new THREE.InstancedMesh(tracker.track(lampGeo), mat, positions.length);
  positions.forEach((m, i) => mesh.setMatrixAt(i, m));
  mesh.instanceMatrix.needsUpdate = true;
  mesh.castShadow = q.shadows;
  return mesh;
}

/** Trees: trunk and foliage as two InstancedMeshes; foliage colour varies per tree. */
export function createTrees(tracker: ResourceTracker, q: QualityPreset, rnd: Random): THREE.Group {
  const group = new THREE.Group();
  const trunkMat = tracker.track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }));
  const foliageMat = tracker.track(
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true }),
  );

  const trunkGeo = tracker.track(
    part(new THREE.CylinderGeometry(0.14, 0.22, 2.4, 5).translate(0, 1.2, 0), '#5b4632'),
  );
  const foliageGeo = tracker.track(
    part(new THREE.IcosahedronGeometry(1.6, 0), '#ffffff', matrixOf([0, 3.5, 0], [0, 0, 0], [1, 1.25, 1])),
  );

  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, q.treeCount);
  const foliage = new THREE.InstancedMesh(foliageGeo, foliageMat, q.treeCount);
  for (let i = 0; i < q.treeCount; i++) {
    const side = rnd() < 0.5 ? -1 : 1;
    const x = (rnd() * 2 - 1) * (WORLD_HALF_LENGTH - 10);
    const z = side * (TREE_Z + rnd() * 0.4);
    const s = range(rnd, 0.8, 1.3);
    const m = matrixOf([x, 0, z], [0, rnd() * Math.PI * 2, 0], [s, s, s]);
    trunks.setMatrixAt(i, m);
    foliage.setMatrixAt(i, m);
    foliage.setColorAt(i, new THREE.Color(pick(rnd, FOLIAGE_PALETTE)));
  }
  trunks.castShadow = q.shadows;
  foliage.castShadow = q.shadows;
  group.add(trunks, foliage);
  return group;
}

/** Parked placeholder cars: one merged unit geometry tinted per instance. */
export function createParkedCars(
  tracker: ResourceTracker,
  q: QualityPreset,
  rnd: Random,
  colliders: GroundBox[],
): THREE.InstancedMesh {
  const unit = mergeParts([
    part(new THREE.BoxGeometry(1.85, 0.75, 4.3).translate(0, 0.5, 0), '#ffffff'),
    part(new THREE.BoxGeometry(1.6, 0.6, 2.3).translate(0, 1.1, -0.25), '#2a3038'),
  ]);
  const mat = tracker.track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.1 }));
  const mesh = new THREE.InstancedMesh(tracker.track(unit), mat, q.parkedCars);

  for (let i = 0; i < q.parkedCars; i++) {
    let x = range(rnd, -380, 380);
    if (Math.abs(x) < 16) x += Math.sign(x || 1) * 16; // keep spawn area clear
    const z = (rnd() < 0.5 ? -1 : 1) * PARKED_CAR_Z;
    const yaw = Math.PI / 2 + (rnd() - 0.5) * 0.05;
    mesh.setMatrixAt(i, matrixOf([x, 0, z], [0, yaw, 0]));
    colliders.push({ minX: x - 2.15, maxX: x + 2.15, minZ: z - 0.93, maxZ: z + 0.93, top: 1.45 });
    mesh.setColorAt(i, new THREE.Color(pick(rnd, CAR_PALETTE)));
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.castShadow = q.shadows;
  mesh.receiveShadow = true;
  return mesh;
}
