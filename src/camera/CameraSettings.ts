import { clamp } from '../core/random';

/** The two driving views. */
export type CameraMode = 'third' | 'first';

/** Player-facing camera options. They live in SettingsStore, so they persist with the other settings. */
export interface CameraSettings {
  /** View used when a drive starts (PLAY). Switching with C does not change this setting. */
  defaultCamera: CameraMode;
  /** Third-person distance behind the car, in metres (before speed pull-back). */
  cameraDistance: number;
  /** Third-person camera height above the road, in metres. */
  cameraHeight: number;
  /** 1 = tight and responsive, 10 = very smooth. Sets how quickly the camera eases to new headings and corrections. */
  cameraSmoothness: number;
  /** Multiplier on drag-to-look speed for both cameras (0.3 – 2). */
  cameraSensitivity: number;
}

/** Ranges shared by the sanitiser and the settings sliders. */
export const CAMERA_LIMITS = {
  distance: { min: 4.5, max: 14, step: 0.5 },
  height: { min: 1.6, max: 5, step: 0.1 },
  smoothness: { min: 1, max: 10, step: 1 },
  sensitivity: { min: 0.3, max: 2, step: 0.05 },
} as const;

export const DEFAULT_CAMERA_SETTINGS: CameraSettings = {
  defaultCamera: 'third',
  cameraDistance: 8,
  cameraHeight: 3,
  cameraSmoothness: 5,
  cameraSensitivity: 1,
};

/** Accepts untrusted values (from localStorage) and returns valid camera settings. */
export function sanitizeCameraSettings(raw: Record<string, unknown>, base: CameraSettings): CameraSettings {
  const num = (v: unknown, fallback: number): number =>
    typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  const snap = (v: number, lim: { min: number; max: number; step: number }): number =>
    Math.round(clamp(v, lim.min, lim.max) / lim.step) * lim.step;

  return {
    defaultCamera: raw.defaultCamera === 'first' || raw.defaultCamera === 'third' ? raw.defaultCamera : base.defaultCamera,
    cameraDistance: snap(num(raw.cameraDistance, base.cameraDistance), CAMERA_LIMITS.distance),
    cameraHeight: snap(num(raw.cameraHeight, base.cameraHeight), CAMERA_LIMITS.height),
    cameraSmoothness: snap(num(raw.cameraSmoothness, base.cameraSmoothness), CAMERA_LIMITS.smoothness),
    cameraSensitivity: snap(num(raw.cameraSensitivity, base.cameraSensitivity), CAMERA_LIMITS.sensitivity),
  };
}
