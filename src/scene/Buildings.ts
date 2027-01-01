import * as THREE from 'three';
import type { ResourceTracker } from '../core/ResourceTracker';
import { pick, range, type Random } from '../core/random';
import type { QualityPreset } from '../settings/QualityPresets';
import { BUILDING_SETBACK_Z, WORLD_HALF_LENGTH } from './constants';
import type { GroundBox } from '../vehicle/WorldColliders';
import { mergeParts } from './geometryUtils';

const FACADE_TILE_M = 8;
const CHUNK_M = 100;
const WALL_COLORS = ['#d9d4cb', '#c9c3b8', '#b7b0a6', '#9aa6b2', '#a5a9ad', '#c8b9a0', '#8e9bab', '#e0dccf'];
const DISTANT_COLORS = ['#7d8794', '#8a909a', '#6f7a88', '#9aa0a8'];
const ROOF_COLOR = new THREE.Color('#5f5c58');

/**
 * One box with world-space UVs and per-vertex colours (walls vs roof).
 * Walls use world units for UVs so window size stays constant on every building.
 */
function buildingGeometry(x: number, z: number, w: number, h: number, d: number, wall: string): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(w, h, d);
  geo.translate(x, h / 2, z);

  const pos = geo.getAttribute('position');
  const nrm = geo.getAttribute('normal');
  const uv = geo.getAttribute('uv');
  const wallColor = new THREE.Color(wall);
  const colors = new Float32Array(pos.count * 3);

  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    const nx = Math.abs(nrm.getX(i));
    const ny = nrm.getY(i);
    const isRoofOrFloor = Math.abs(ny) > 0.5;

    if (isRoofOrFloor) uv.setXY(i, px / FACADE_TILE_M, pz / FACADE_TILE_M);
    else if (nx > 0.5) uv.setXY(i, pz / FACADE_TILE_M, py / FACADE_TILE_M);
    else uv.setXY(i, px / FACADE_TILE_M, py / FACADE_TILE_M);

    const c = isRoofOrFloor ? ROOF_COLOR : wallColor;
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

interface BuildingOptions {
  tracker: ResourceTracker;
  quality: QualityPreset;
  rnd: Random;
  facade: THREE.Texture;
  aniso: number;
  /** Receives one collision box per street-side building. */
  colliders: GroundBox[];
}

/**
 * City blocks along both sides of the road plus distant silhouettes.
 * Everything is merged into ~8 chunk meshes (100 m each) so the whole city costs
 * only a handful of draw calls and frustum culling still works.
 */
export function createBuildings(opts: BuildingOptions): THREE.Group {
  const { tracker, quality, rnd, facade } = opts;
  const group = new THREE.Group();
  const chunks = new Map<number, THREE.BufferGeometry[]>();

  const push = (x: number, geo: THREE.BufferGeometry): void => {
    const key = Math.floor((x + WORLD_HALF_LENGTH) / CHUNK_M);
    const list = chunks.get(key);
    if (list) list.push(geo);
    else chunks.set(key, [geo]);
  };

  // Street-side facades.
  for (const side of [-1, 1]) {
    let x = -WORLD_HALF_LENGTH;
    while (x < WORLD_HALF_LENGTH) {
      const w = range(rnd, 12, 22);
      const d = range(rnd, 14, 20);
      const gap = rnd() * quality.buildingGap;
      if (rnd() < 0.08) {
        x += w + gap; // empty lot
        continue;
      }
      const h = rnd() < 0.72 ? range(rnd, 9, 25) : range(rnd, 26, 66);
      const z = side * (BUILDING_SETBACK_Z + d / 2);
      push(x + w / 2, buildingGeometry(x + w / 2, z, w, h, d, pick(rnd, WALL_COLORS)));
      opts.colliders.push({ minX: x, maxX: x + w, minZ: z - d / 2, maxZ: z + d / 2, top: h });
      x += w + gap;
    }
  }

  // Distant silhouettes — mostly hidden by fog, but they sell the scale of the city.
  for (let i = 0; i < quality.farBlocks; i++) {
    const side = rnd() < 0.5 ? -1 : 1;
    const x = (rnd() * 2 - 1) * WORLD_HALF_LENGTH * 1.1;
    const z = side * range(rnd, 90, 480);
    const w = range(rnd, 30, 80);
    const d = range(rnd, 30, 70);
    const h = range(rnd, 30, 150);
    push(x, buildingGeometry(x, z, w, h, d, pick(rnd, DISTANT_COLORS)));
  }

  const wallMat = tracker.track(
    new THREE.MeshStandardMaterial({ map: facade, vertexColors: true, roughness: 0.85, metalness: 0 }),
  );

  for (const parts of chunks.values()) {
    const geo = tracker.track(mergeParts(parts));
    const mesh = new THREE.Mesh(geo, wallMat);
    mesh.castShadow = quality.shadows;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  return group;
}
