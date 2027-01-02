import * as THREE from 'three';
import type { ResourceTracker } from '../../core/ResourceTracker';
import { mergeParts } from '../../scene/geometryUtils';
import type { Rect } from './CityTypes';

/**
 * Material families. Every city part is assigned one of these, so all parts of a chunk
 * merge into at most five meshes.
 */
export type PartKind = 'asphalt' | 'paint' | 'facade' | 'plain' | 'plainDouble';

/** Chunk edge length in metres. A city is split into a grid of these. */
export const CHUNK_M = 150;

export interface ChunkMesh {
  ix: number;
  iz: number;
  meshes: THREE.Mesh[];
}

/** Collects geometry by (material family, chunk) and merges it once at the end. */
export class PartBin {
  private readonly cells = new Map<string, { kind: PartKind; ix: number; iz: number; parts: THREE.BufferGeometry[] }>();
  readonly cols: number;
  readonly rows: number;

  constructor(readonly bounds: Rect) {
    this.cols = Math.ceil((bounds.x1 - bounds.x0) / CHUNK_M);
    this.rows = Math.ceil((bounds.z1 - bounds.z0) / CHUNK_M);
  }

  /** Chunk index for a world position (clamped to the city grid). */
  chunkOf(x: number, z: number): { ix: number; iz: number } {
    const ix = clampIndex(Math.floor((x - this.bounds.x0) / CHUNK_M), this.cols);
    const iz = clampIndex(Math.floor((z - this.bounds.z0) / CHUNK_M), this.rows);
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

  /** Merges all cells into meshes. Returns them grouped by chunk. */
  build(
    tracker: ResourceTracker,
    materials: Record<PartKind, THREE.Material>,
    shadows: boolean,
  ): Map<string, ChunkMesh> {
    const chunks = new Map<string, ChunkMesh>();
    for (const cell of this.cells.values()) {
      const geo = tracker.track(mergeParts(cell.parts));
      const mesh = new THREE.Mesh(geo, materials[cell.kind]);
      mesh.userData.kind = cell.kind;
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
  chunkCentre(ix: number, iz: number): { x: number; z: number } {
    return {
      x: this.bounds.x0 + (ix + 0.5) * CHUNK_M,
      z: this.bounds.z0 + (iz + 0.5) * CHUNK_M,
    };
  }
}

function clampIndex(i: number, count: number): number {
  return Math.min(count - 1, Math.max(0, i));
}
