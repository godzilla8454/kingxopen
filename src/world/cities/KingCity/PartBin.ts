import * as THREE from 'three';
import type { ResourceTracker } from '../../../core/ResourceTracker';
import { mergeParts } from '../../../scene/geometryUtils';
import { CITY_BOUNDS } from './CityLayout';

/**
 * Material families. Every city part is assigned one of these, so all parts of a chunk
 * merge into at most five meshes.
 */
export type PartKind = 'asphalt' | 'paint' | 'facade' | 'plain' | 'plainDouble';

/** Chunk edge length in metres. The city is split into a grid of these. */
export const CHUNK_M = 150;

export interface ChunkKey {
  ix: number;
  iz: number;
}

/** Collects geometry by (material family, chunk) and merges it once at the end. */
export class PartBin {
  private readonly cells = new Map<string, { kind: PartKind; ix: number; iz: number; parts: THREE.BufferGeometry[] }>();
  readonly chunkCount = Math.ceil((CITY_BOUNDS * 2) / CHUNK_M);

  /** Chunk index for a world position (clamped to the city grid). */
  chunkOf(x: number, z: number): ChunkKey {
    const ix = clampIndex(Math.floor((x + CITY_BOUNDS) / CHUNK_M), this.chunkCount);
    const iz = clampIndex(Math.floor((z + CITY_BOUNDS) / CHUNK_M), this.chunkCount);
    return { ix, iz };
  }

  add(kind: PartKind, x: number, z: number, geo: THREE.BufferGeometry): void {
    const { ix, iz } = this.chunkOf(x, z);
    const key = `${kind}:${ix}:${iz}`;
    let cell = this.cells.get(key);
    if (!cell) {
      cell = { kind, ix, iz, parts: [] };
      this.cells.set(key, cell);
    }
    cell.parts.push(geo);
  }

  /** Merges all cells into meshes. Returns them grouped by chunk index. */
  build(
    tracker: ResourceTracker,
    materials: Record<PartKind, THREE.Material>,
    shadows: boolean,
  ): Map<string, { ix: number; iz: number; meshes: THREE.Mesh[] }> {
    const chunks = new Map<string, { ix: number; iz: number; meshes: THREE.Mesh[] }>();
    for (const cell of this.cells.values()) {
      const geo = tracker.track(mergeParts(cell.parts));
      const mesh = new THREE.Mesh(geo, materials[cell.kind]);
      mesh.castShadow = shadows && cell.kind !== 'asphalt' && cell.kind !== 'paint';
      mesh.receiveShadow = cell.kind !== 'paint';
      const key = `${cell.ix}:${cell.iz}`;
      let chunk = chunks.get(key);
      if (!chunk) {
        chunk = { ix: cell.ix, iz: cell.iz, meshes: [] };
        chunks.set(key, chunk);
      }
      chunk.meshes.push(mesh);
    }
    this.cells.clear();
    return chunks;
  }

  /** World-space centre of a chunk. */
  static centreOf(ix: number, iz: number): { x: number; z: number } {
    return {
      x: -CITY_BOUNDS + (ix + 0.5) * CHUNK_M,
      z: -CITY_BOUNDS + (iz + 0.5) * CHUNK_M,
    };
  }
}

function clampIndex(i: number, count: number): number {
  return Math.min(count - 1, Math.max(0, i));
}
