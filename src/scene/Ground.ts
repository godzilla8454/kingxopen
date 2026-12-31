import * as THREE from 'three';
import type { ResourceTracker } from '../core/ResourceTracker';
import { LANE_EDGE_Z, ROAD_HALF_WIDTH, WORLD_HALF_LENGTH } from './constants';
import { matrixOf, mergeParts, paintGeometry, scaleUV } from './geometryUtils';

export interface GroundTextures {
  grass: THREE.Texture;
  asphalt: THREE.Texture;
}

/** Grass plane, asphalt road, sidewalks and road markings. */
export function createGround(tracker: ResourceTracker, tex: GroundTextures): THREE.Group {
  const group = new THREE.Group();
  const length = WORLD_HALF_LENGTH * 2;

  // Ground: huge plane, texture repeats every 16 m.
  const groundGeo = scaleUV(new THREE.PlaneGeometry(2400, 2400).rotateX(-Math.PI / 2), 150, 150);
  const grassMat = tracker.track(new THREE.MeshStandardMaterial({ map: tex.grass, roughness: 1, metalness: 0 }));
  const ground = new THREE.Mesh(tracker.track(groundGeo), grassMat);
  ground.receiveShadow = true;
  group.add(ground);

  // Road surface, slightly above the ground to avoid z-fighting.
  const roadGeo = scaleUV(
    new THREE.PlaneGeometry(length, ROAD_HALF_WIDTH * 2).rotateX(-Math.PI / 2),
    length / 10,
    (ROAD_HALF_WIDTH * 2) / 10,
  );
  const asphaltMat = tracker.track(new THREE.MeshStandardMaterial({ map: tex.asphalt, roughness: 0.92, metalness: 0 }));
  const road = new THREE.Mesh(tracker.track(roadGeo), asphaltMat);
  road.position.y = 0.02;
  road.receiveShadow = true;
  group.add(road);

  // Sidewalks: low boxes along both edges.
  const concreteMat = tracker.track(new THREE.MeshStandardMaterial({ color: 0xa8a6a0, roughness: 0.95 }));
  const sidewalkGeo = new THREE.BoxGeometry(length, 0.18, 3);
  for (const side of [-1, 1]) {
    const walk = new THREE.Mesh(tracker.track(sidewalkGeo.clone()), concreteMat);
    walk.position.set(0, 0.09, side * (ROAD_HALF_WIDTH + 1.5));
    walk.receiveShadow = true;
    group.add(walk);
  }
  tracker.track(sidewalkGeo);

  // Continuous road markings merged into ONE mesh using vertex colours.
  const solid = (z: number, width: number, color: string): THREE.BufferGeometry =>
    paintGeometry(new THREE.PlaneGeometry(length, width).rotateX(-Math.PI / 2).translate(0, 0.03, z), color);
  const markingGeos = [
    solid(-0.22, 0.14, '#f2c230'),
    solid(0.22, 0.14, '#f2c230'),
    solid(LANE_EDGE_Z, 0.16, '#f4f4f0'),
    solid(-LANE_EDGE_Z, 0.16, '#f4f4f0'),
    solid(ROAD_HALF_WIDTH - 0.3, 0.16, '#f4f4f0'),
    solid(-(ROAD_HALF_WIDTH - 0.3), 0.16, '#f4f4f0'),
  ];
  const markingMat = tracker.track(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.6,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  const markings = new THREE.Mesh(tracker.track(mergeParts(markingGeos)), markingMat);
  group.add(markings);

  // Dashed lane separators using one InstancedMesh (1 draw call for all dashes).
  const dashGeo = new THREE.PlaneGeometry(3.2, 0.16).rotateX(-Math.PI / 2);
  const dashSpacing = 9;
  const dashCount = Math.floor(length / dashSpacing);
  const dashes = new THREE.InstancedMesh(tracker.track(dashGeo), markingMat, dashCount * 2);
  let idx = 0;
  for (const z of [3.5, -3.5]) {
    for (let i = 0; i < dashCount; i++) {
      const x = -WORLD_HALF_LENGTH + dashSpacing / 2 + i * dashSpacing;
      dashes.setMatrixAt(idx++, matrixOf([x, 0.035, z]));
    }
  }
  dashes.instanceMatrix.needsUpdate = true;
  group.add(dashes);

  return group;
}
