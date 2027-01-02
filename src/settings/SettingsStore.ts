import { clamp } from '../core/random';
import type { TrafficDensity } from '../traffic/trafficModel';
import { DEFAULT_CAMERA_SETTINGS, sanitizeCameraSettings, type CameraSettings } from '../camera/CameraSettings';
import { defaultQualityFor, detectDevice, type DeviceInfo } from './device';
import { isQualityId, type QualityId } from './QualityPresets';

export interface GameSettings extends CameraSettings {
  version: 1;
  quality: QualityId;
  /** Fraction of the window's pixel count to render at (0.5 – 1). */
  resolutionScale: number;
  /** Master volume (0 – 1). */
  volume: number;
  showFps: boolean;
  /** Lower resolution automatically when frame time stays high. */
  adaptiveResolution: boolean;
  /** AI traffic on the roads. */
  trafficEnabled: boolean;
  /** Active traffic cap: low, medium or high. */
  trafficDensity: TrafficDensity;
}

const TRAFFIC_DENSITIES: readonly TrafficDensity[] = ['low', 'medium', 'high'];
function isTrafficDensity(v: unknown): v is TrafficDensity {
  return typeof v === 'string' && (TRAFFIC_DENSITIES as readonly string[]).includes(v);
}

export const RESOLUTION_SCALE_MIN = 0.5;
export const RESOLUTION_SCALE_MAX = 1;
const STORAGE_KEY = 'kingx-street:settings:v1';

export function defaultSettings(device: DeviceInfo = detectDevice()): GameSettings {
  return {
    version: 1,
    quality: defaultQualityFor(device),
    resolutionScale: device.mobile ? 0.85 : 1,
    volume: 0.7,
    showFps: true,
    adaptiveResolution: device.mobile,
    trafficEnabled: true,
    // Conservative on low-end devices: the lowest traffic density is the default there.
    trafficDensity: defaultQualityFor(device) === 'low' ? 'low' : 'medium',
    ...DEFAULT_CAMERA_SETTINGS,
  };
}

/** Accepts untrusted input (localStorage) and returns a fully valid settings object. */
export function sanitizeSettings(raw: unknown, base: GameSettings): GameSettings {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const num = (v: unknown, fallback: number): number =>
    typeof v === 'number' && Number.isFinite(v) ? v : fallback;

  return {
    version: 1,
    quality: isQualityId(r.quality) ? r.quality : base.quality,
    resolutionScale: Math.round(
      clamp(num(r.resolutionScale, base.resolutionScale), RESOLUTION_SCALE_MIN, RESOLUTION_SCALE_MAX) * 20,
    ) / 20,
    volume: clamp(num(r.volume, base.volume), 0, 1),
    showFps: typeof r.showFps === 'boolean' ? r.showFps : base.showFps,
    adaptiveResolution:
      typeof r.adaptiveResolution === 'boolean' ? r.adaptiveResolution : base.adaptiveResolution,
    trafficEnabled: typeof r.trafficEnabled === 'boolean' ? r.trafficEnabled : base.trafficEnabled,
    trafficDensity: isTrafficDensity(r.trafficDensity) ? r.trafficDensity : base.trafficDensity,
    ...sanitizeCameraSettings(r, base),
  };
}

function loadSettings(): GameSettings {
  const base = defaultSettings();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return sanitizeSettings(raw ? JSON.parse(raw) : null, base);
  } catch {
    return base;
  }
}

function persist(s: GameSettings): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    /* private mode or storage disabled — settings simply won't persist */
  }
}

type Listener = (s: GameSettings) => void;

/** Single source of truth for user settings. Persists to localStorage. */
export class SettingsStore {
  private current: GameSettings = loadSettings();
  private readonly listeners = new Set<Listener>();

  get(): GameSettings {
    return this.current;
  }

  update(patch: Partial<GameSettings>): void {
    const next = sanitizeSettings({ ...this.current, ...patch }, defaultSettings());
    if (JSON.stringify(next) === JSON.stringify(this.current)) return;
    this.current = next;
    persist(next);
    this.emit();
  }

  reset(): void {
    this.current = defaultSettings();
    persist(this.current);
    this.emit();
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    for (const l of this.listeners) l(this.current);
  }
}
