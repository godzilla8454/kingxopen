export type QualityId = 'low' | 'medium' | 'high';

/**
 * Every knob that changes cost lives here. Scene builders read these numbers;
 * nothing else in the codebase should hard-code quality decisions.
 */
export interface QualityPreset {
  id: QualityId;
  label: string;
  /** Upper bound on devicePixelRatio. The biggest single GPU-cost lever. */
  maxPixelRatio: number;
  shadows: boolean;
  shadowMapSize: number;
  /** Max gap (metres) between buildings; larger = sparser city. */
  buildingGap: number;
  /** Distant silhouette blocks visible through the fog. */
  farBlocks: number;
  treeCount: number;
  parkedCars: number;
  /** Metres between street lights on each side of the road. */
  lampSpacing: number;
  fogNear: number;
  fogFar: number;
  maxAnisotropy: number;
  /** Streaming: chunks closer than this keep full detail (metres). */
  lodMidM: number;
  /** Streaming: chunks beyond this drop paint and double-sided decoration (metres). */
  lodFarM: number;
  /** Facade window texture edge in pixels (lower on low-end presets). */
  facadeTexPx: number;
  /** Asphalt texture edge in pixels. */
  asphaltTexPx: number;
}

export const QUALITY_PRESETS: Record<QualityId, QualityPreset> = {
  low: {
    id: 'low',
    label: 'LOW',
    maxPixelRatio: 1,
    shadows: false,
    shadowMapSize: 512,
    buildingGap: 12,
    farBlocks: 14,
    treeCount: 70,
    parkedCars: 14,
    lampSpacing: 36,
    fogNear: 140,
    fogFar: 520,
    maxAnisotropy: 1,
    lodMidM: 170,
    lodFarM: 340,
    facadeTexPx: 64,
    asphaltTexPx: 128,
  },
  medium: {
    id: 'medium',
    label: 'MEDIUM',
    maxPixelRatio: 1.5,
    shadows: true,
    shadowMapSize: 1024,
    buildingGap: 6,
    farBlocks: 30,
    treeCount: 130,
    parkedCars: 30,
    lampSpacing: 30,
    fogNear: 170,
    fogFar: 760,
    maxAnisotropy: 4,
    lodMidM: 260,
    lodFarM: 480,
    facadeTexPx: 128,
    asphaltTexPx: 256,
  },
  high: {
    id: 'high',
    label: 'HIGH',
    maxPixelRatio: 2,
    shadows: true,
    shadowMapSize: 2048,
    buildingGap: 3,
    farBlocks: 60,
    treeCount: 220,
    parkedCars: 50,
    lampSpacing: 24,
    fogNear: 220,
    fogFar: 1000,
    maxAnisotropy: 8,
    lodMidM: 380,
    lodFarM: 680,
    facadeTexPx: 128,
    asphaltTexPx: 256,
  },
};

export function isQualityId(value: unknown): value is QualityId {
  return value === 'low' || value === 'medium' || value === 'high';
}

/** Camera far plane sits just beyond the fog so nothing pops in visibly. */
export function cameraFarFor(q: QualityPreset): number {
  return q.fogFar * 1.15;
}
