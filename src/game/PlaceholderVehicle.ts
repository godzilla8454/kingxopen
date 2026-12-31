import * as THREE from 'three';
import type { ResourceTracker } from '../core/ResourceTracker';
import type { QualityPreset } from '../settings/QualityPresets';
import { matrixOf, mergeParts, part } from '../scene/geometryUtils';

/**
 * Placeholder car built from primitives (one draw call). It has NO physics yet:
 * Part 02 adds the vehicle controller that drives `root`.
 * The model faces +Z locally; root rotation turns it to face +X (along the road).
 */
export class PlaceholderVehicle {
  readonly root = new THREE.Group();

  constructor(tracker: ResourceTracker, q: QualityPreset) {
    const TIRE = '#15171a';
    const geo = mergeParts([
      part(new THREE.BoxGeometry(1.9, 0.6, 4.3).translate(0, 0.6, 0), '#f2b705'),         // body
      part(new THREE.BoxGeometry(1.8, 0.2, 4.0).translate(0, 0.3, 0), '#111316'),         // underbody
      part(new THREE.BoxGeometry(1.6, 0.55, 2.2).translate(0, 1.15, -0.2), '#1d232b'),    // cabin
      part(new THREE.BoxGeometry(0.42, 0.14, 0.06).translate(-0.62, 0.72, 2.18), '#fff6d6'), // headlights
      part(new THREE.BoxGeometry(0.42, 0.14, 0.06).translate(0.62, 0.72, 2.18), '#fff6d6'),
      part(new THREE.BoxGeometry(0.42, 0.14, 0.06).translate(-0.62, 0.72, -2.18), '#d62828'), // tail lights
      part(new THREE.BoxGeometry(0.42, 0.14, 0.06).translate(0.62, 0.72, -2.18), '#d62828'),
      part(new THREE.CylinderGeometry(0.34, 0.34, 0.26, 14), TIRE, matrixOf([-0.95, 0.34, 1.4], [0, 0, Math.PI / 2])),
      part(new THREE.CylinderGeometry(0.34, 0.34, 0.26, 14), TIRE, matrixOf([0.95, 0.34, 1.4], [0, 0, Math.PI / 2])),
      part(new THREE.CylinderGeometry(0.34, 0.34, 0.26, 14), TIRE, matrixOf([-0.95, 0.34, -1.4], [0, 0, Math.PI / 2])),
      part(new THREE.CylinderGeometry(0.34, 0.34, 0.26, 14), TIRE, matrixOf([0.95, 0.34, -1.4], [0, 0, Math.PI / 2])),
    ]);

    const mat = tracker.track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.15 }));
    const mesh = new THREE.Mesh(tracker.track(geo), mat);
    mesh.castShadow = q.shadows;
    mesh.receiveShadow = true;

    this.root.add(mesh);
    this.root.rotation.y = Math.PI / 2;
  }
}
