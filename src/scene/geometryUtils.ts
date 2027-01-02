import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Writes a flat vertex colour so many differently coloured parts can share one material. */
export function paintGeometry(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation): THREE.BufferGeometry {
  const c = new THREE.Color(color);
  const count = geo.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

/** Builds a transform matrix from position and Euler rotation (radians). */
export function matrixOf(
  pos: [number, number, number],
  rot: [number, number, number] = [0, 0, 0],
  scale: [number, number, number] = [1, 1, 1],
): THREE.Matrix4 {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(...pos),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)),
    new THREE.Vector3(...scale),
  );
}

/** Transforms and paints a geometry in one step. Consumes `geo`. */
export function part(
  geo: THREE.BufferGeometry,
  color: THREE.ColorRepresentation,
  matrix?: THREE.Matrix4,
): THREE.BufferGeometry {
  if (matrix) geo.applyMatrix4(matrix);
  return paintGeometry(geo, color);
}

/**
 * Merges painted parts into one BufferGeometry (one draw call). Input geometries
 * are disposed because their data now lives in the merged result.
 */
export function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  // mergeGeometries needs every input to be indexed or none of them; normalise to non-indexed if mixed.
  const mixed = parts.some((p) => p.index !== null) && parts.some((p) => p.index === null);
  const prepared = mixed ? parts.map((p) => (p.index ? p.toNonIndexed() : p)) : parts;
  const merged = mergeGeometries(prepared, false);
  for (const p of parts) p.dispose();
  if (mixed) for (const p of prepared) if (!parts.includes(p)) p.dispose();
  if (!merged) throw new Error('mergeParts: geometries have incompatible attributes');
  merged.computeBoundingSphere();
  merged.computeBoundingBox();
  return merged;
}

/** Multiplies UVs so one texture tile covers `su` × `sv` units of surface. */
export function scaleUV(geo: THREE.BufferGeometry, su: number, sv: number): THREE.BufferGeometry {
  const uv = geo.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  uv.needsUpdate = true;
  return geo;
}
