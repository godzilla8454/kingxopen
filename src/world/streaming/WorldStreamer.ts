import type * as THREE from 'three';
import type { PartKind } from '../cities/PartBin';
import {
  initialLod,
  nextLod,
  pointBoxDistance,
  segmentBoxDistance,
  type Box,
  type LodTier,
  type StreamMotion,
  type StreamPolicy,
} from './streamPolicy';

/*
 * Chunk streaming for the whole world. Each 150 m chunk of every city is one streamable
 * asset: it has an ID, world bounds, a loading state, an LOD tier and a memory figure.
 *
 * Unloading disposes the chunk's GPU buffers (WebGL re-uploads them when the chunk is
 * drawn again). The CPU geometry is kept, so a chunk that comes back is not rebuilt.
 * Shared materials and textures are never disposed here.
 *
 * Collision geometry, the ground plane and the cars are never streamed, so the car can
 * never fall through an unloaded area.
 */

export type ChunkState = 'unloaded' | 'loading' | 'loaded';

export interface StreamChunkInput {
  id: string;
  cityId: string;
  ix: number;
  iz: number;
  bounds: Box;
  meshes: THREE.Mesh[];
}

export interface StreamCityInput {
  id: string;
  root: THREE.Object3D;
  bounds: Box;
}

export interface StreamStats {
  mode: 'on' | 'legacy';
  chunks: number;
  loaded: number;
  loading: number;
  unloaded: number;
  pinned: number;
  lod: Record<LodTier, number>;
  cities: Record<string, boolean>;
  /** Geometry kept in memory (CPU copies of every chunk), MB. */
  cpuMB: number;
  /** Geometry currently held on the GPU (loaded chunks), MB. Estimate from buffer sizes. */
  gpuMB: number;
  unloads: number;
  reloads: number;
  visibleTris: number;
  /** Average CPU time of one streaming update, ms. */
  updateMs: number;
  /** True while nearby chunks in front of the car are still being prepared. */
  indicator: boolean;
  /** The chunk the car is over, and its state ('' outside every chunk). */
  carChunk: string;
  carChunkState: ChunkState | '';
}

interface ChunkRec {
  input: StreamChunkInput;
  centre: { x: number; z: number };
  bytes: number;
  state: ChunkState;
  lod: LodTier;
  d: number;
  pinned: boolean;
  idleS: number;
  everLoaded: boolean;
  /** Per mesh: still waiting for its first draw after a load. */
  pending: boolean[];
}

interface CityRec {
  input: StreamCityInput;
  active: boolean;
}

export class WorldStreamer {
  private readonly recs: ChunkRec[];
  private readonly cities: CityRec[];
  private readonly p: StreamPolicy;
  private now = 0;
  private emaMs = 0;
  private unloads = 0;
  private reloads = 0;
  private loadingSince: number | null = null;
  private clearSince: number | null = null;
  private indicatorOn = false;
  private readonly cpuBytes: number;
  private last: StreamStats;

  constructor(policy: StreamPolicy, chunks: StreamChunkInput[], cities: StreamCityInput[]) {
    this.p = policy;
    this.cities = cities.map((input) => ({ input, active: policy.legacy }));
    this.recs = chunks.map((input) => {
      const b = input.bounds;
      const rec: ChunkRec = {
        input,
        centre: { x: (b.x0 + b.x1) / 2, z: (b.z0 + b.z1) / 2 },
        bytes: input.meshes.reduce((n, m) => n + geometryBytes(m.geometry), 0),
        state: 'unloaded',
        lod: 'near',
        d: Infinity,
        pinned: false,
        idleS: 0,
        everLoaded: false,
        pending: input.meshes.map(() => false),
      };
      input.meshes.forEach((mesh, i) => {
        mesh.onAfterRender = () => this.onRendered(rec, i);
        mesh.visible = false;
      });
      return rec;
    });
    this.cpuBytes = this.recs.reduce((n, r) => n + r.bytes, 0);
    this.last = this.emptyStats();
  }

  /** Per frame. Decides what is loaded, unloaded, preloaded and at which detail. */
  update(m: StreamMotion): void {
    const t0 = performance.now();
    const p = this.p;
    this.now += m.dt;

    // Predicted path: a short stretch ahead of the car, so road chunks are ready before arrival.
    const fx = Math.sin(m.heading);
    const fz = Math.cos(m.heading);
    const sgn = m.speed < 0 ? -1 : 1;
    const reach = Math.abs(m.speed) > 2 ? Math.min(p.aheadMaxM, Math.abs(m.speed) * p.aheadS) : 0;
    const ex = m.x + fx * sgn * reach;
    const ez = m.z + fz * sgn * reach;

    for (const c of this.cities) {
      const d = pointBoxDistance(m.x, m.z, c.input.bounds);
      c.active = p.legacy ? true : c.active ? d <= p.cityActiveM + p.cityHystM : d <= p.cityActiveM;
      c.input.root.visible = c.active;
    }

    let loaded = 0;
    let loading = 0;
    let unloaded = 0;
    let pinned = 0;
    let visibleTris = 0;
    let gpuBytes = 0;
    const lod: Record<LodTier, number> = { near: 0, mid: 0, far: 0 };
    let loadingNear = false;
    let carChunk = '';
    let carChunkState: ChunkState | '' = '';

    for (const r of this.recs) {
      const b = r.input.bounds;
      const d = pointBoxDistance(m.x, m.z, b);
      r.d = d;

      if (p.legacy) {
        const vis = Math.hypot(r.centre.x - m.x, r.centre.z - m.z) <= p.legacyRadiusM;
        for (const mesh of r.input.meshes) mesh.visible = vis;
        r.state = vis ? 'loaded' : 'unloaded';
      } else {
        const ahead = reach > 0 && segmentBoxDistance(m.x, m.z, ex, ez, b) <= p.aheadRingM;
        r.pinned = d <= p.pinM;
        const needed = d <= p.loadM || ahead || r.pinned;
        if (r.state === 'unloaded') {
          if (needed) this.activate(r, d);
        } else if (!needed && d > p.unloadM) {
          // Leave the chunk loaded for a short while, so that re-entering it does not thrash.
          r.idleS += m.dt;
          if (r.idleS >= p.unloadDelayS) this.unload(r);
        } else {
          r.idleS = 0;
        }
        if (r.state !== 'unloaded') {
          r.lod = nextLod(r.lod, d, p);
          this.applyLod(r);
        }
      }

      if (r.pinned) pinned++;
      if (r.state === 'loaded') loaded++;
      else if (r.state === 'loading') loading++;
      else unloaded++;
      if (r.state !== 'unloaded') {
        gpuBytes += r.bytes;
        lod[r.lod]++;
        for (const mesh of r.input.meshes) if (mesh.visible) visibleTris += triangles(mesh.geometry);
      }
      if (r.state === 'loading' && d <= p.indicatorNearM && inFront(r.centre, m, fx, fz)) loadingNear = true;
      if (!carChunk && d === 0) {
        carChunk = r.input.id;
        carChunkState = r.state;
      }
    }

    this.updateIndicator(loadingNear);
    const dtMs = performance.now() - t0;
    this.emaMs = this.emaMs === 0 ? dtMs : this.emaMs * 0.95 + dtMs * 0.05;
    this.last = {
      mode: p.legacy ? 'legacy' : 'on',
      chunks: this.recs.length,
      loaded,
      loading,
      unloaded,
      pinned,
      lod,
      cities: Object.fromEntries(this.cities.map((c) => [c.input.id, c.active])),
      cpuMB: this.cpuBytes / 1048576,
      gpuMB: gpuBytes / 1048576,
      unloads: this.unloads,
      reloads: this.reloads,
      visibleTris,
      updateMs: this.emaMs,
      indicator: this.indicatorOn,
      carChunk,
      carChunkState,
    };
  }

  /** Latest numbers from update(). Cheap: no scan of the chunks. */
  stats(): StreamStats {
    return this.last;
  }

  /** Ids of every chunk in a given state (for tests and the report). */
  chunksIn(state: ChunkState): string[] {
    return this.recs.filter((r) => r.state === state).map((r) => r.input.id);
  }

  /** The record of one chunk, for tests. */
  chunk(id: string): { state: ChunkState; lod: LodTier; d: number; pinned: boolean; bytes: number } | null {
    const r = this.recs.find((c) => c.input.id === id);
    return r ? { state: r.state, lod: r.lod, d: r.d, pinned: r.pinned, bytes: r.bytes } : null;
  }

  /** Every chunk id, for tests and the report. */
  ids(): string[] {
    return this.recs.map((r) => r.input.id);
  }

  private activate(r: ChunkRec, d: number): void {
    r.state = 'loading';
    if (r.everLoaded) this.reloads++;
    r.everLoaded = true;
    r.idleS = 0;
    r.lod = initialLod(d, this.p);
    r.pending.fill(true);
    this.applyLod(r);
    this.refresh(r);
  }

  private unload(r: ChunkRec): void {
    r.state = 'unloaded';
    r.idleS = 0;
    this.unloads++;
    r.input.meshes.forEach((mesh, i) => {
      mesh.visible = false;
      r.pending[i] = false;
      // Frees the GPU buffers. The CPU copy stays, so the chunk can come back without a rebuild.
      mesh.geometry.dispose();
    });
  }

  /** Visibility and shadow casting for a loaded chunk, from its LOD tier. */
  private applyLod(r: ChunkRec): void {
    const p = this.p;
    r.input.meshes.forEach((mesh, i) => {
      const kind = mesh.userData.kind as PartKind | undefined;
      const far = r.lod === 'far' && (kind === 'paint' || kind === 'plainDouble');
      const vis = r.state !== 'unloaded' && !far;
      mesh.visible = vis;
      if (!vis) r.pending[i] = false;
      const cast = p.shadows && r.lod === 'near';
      if (mesh.castShadow !== cast) mesh.castShadow = cast;
    });
  }

  private onRendered(r: ChunkRec, i: number): void {
    if (!r.pending[i]) return;
    r.pending[i] = false;
    this.refresh(r);
  }

  /** A chunk is loaded once every visible mesh has been drawn at least once. */
  private refresh(r: ChunkRec): void {
    if (r.state === 'loading' && !r.pending.some(Boolean)) r.state = 'loaded';
  }

  /** Shows the indicator only after 0.4 s of nearby loading, and hides it after 0.3 s of none. */
  private updateIndicator(loadingNear: boolean): void {
    if (loadingNear) {
      this.clearSince = null;
      if (this.loadingSince === null) this.loadingSince = this.now;
      if (!this.indicatorOn && this.now - this.loadingSince >= 0.4) this.indicatorOn = true;
    } else {
      this.loadingSince = null;
      if (this.indicatorOn) {
        if (this.clearSince === null) this.clearSince = this.now;
        if (this.now - this.clearSince >= 0.3) {
          this.indicatorOn = false;
          this.clearSince = null;
        }
      }
    }
  }

  private emptyStats(): StreamStats {
    return {
      mode: this.p.legacy ? 'legacy' : 'on',
      chunks: this.recs.length,
      loaded: 0,
      loading: 0,
      unloaded: this.recs.length,
      pinned: 0,
      lod: { near: 0, mid: 0, far: 0 },
      cities: {},
      cpuMB: this.cpuBytes / 1048576,
      gpuMB: 0,
      unloads: 0,
      reloads: 0,
      visibleTris: 0,
      updateMs: 0,
      indicator: false,
      carChunk: '',
      carChunkState: '',
    };
  }

  /** Releases the references. GPU buffers belong to the world's ResourceTracker. */
  dispose(): void {
    for (const r of this.recs) for (const mesh of r.input.meshes) mesh.onAfterRender = () => {};
  }
}

/**
 * True when a chunk centre is inside the forward cone the camera sees (about ±50°). Chunks
 * outside it are not drawn until the car turns, so they must not hold the loading note on.
 */
const VIEW_COS = Math.cos((50 * Math.PI) / 180);
function inFront(c: { x: number; z: number }, m: StreamMotion, fx: number, fz: number): boolean {
  const vx = c.x - m.x;
  const vz = c.z - m.z;
  const len = Math.hypot(vx, vz);
  if (len < 1e-6) return true;
  return (vx * fx + vz * fz) / len >= VIEW_COS;
}

function geometryBytes(geo: THREE.BufferGeometry): number {
  let n = 0;
  for (const name of Object.keys(geo.attributes)) n += geo.attributes[name]!.array.byteLength;
  if (geo.index) n += geo.index.array.byteLength;
  return n;
}

function triangles(geo: THREE.BufferGeometry): number {
  if (geo.index) return geo.index.count / 3;
  const pos = geo.attributes.position;
  return pos ? pos.count / 3 : 0;
}
