import * as THREE from 'three';
import type { ResourceTracker } from '../../core/ResourceTracker';
import type { QualityPreset } from '../../settings/QualityPresets';
import { createAsphaltTexture, createFacadeTexture } from '../../scene/textures';
import type { PartKind } from './PartBin';

/** Materials used identically by every city, created once per world and shared. */
export interface SharedAssets {
  materials: Record<PartKind, THREE.Material>;
}

/** Builds the shared material set. Disposed by the world's tracker, never by a city or a chunk. */
export function createSharedAssets(t: ResourceTracker, aniso: number, q: QualityPreset): SharedAssets {
  const asphalt = createAsphaltTexture(t, aniso, q.asphaltTexPx);
  const facade = createFacadeTexture(t, aniso, q.facadeTexPx);
  const vertex = { vertexColors: true, roughness: 0.85, metalness: 0 };
  return {
    materials: {
      asphalt: t.track(new THREE.MeshStandardMaterial({ map: asphalt, vertexColors: true, roughness: 0.95 })),
      paint: t.track(
        new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      ),
      facade: t.track(new THREE.MeshStandardMaterial({ ...vertex, map: facade })),
      plain: t.track(new THREE.MeshStandardMaterial(vertex)),
      plainDouble: t.track(new THREE.MeshStandardMaterial({ ...vertex, side: THREE.DoubleSide })),
    },
  };
}
