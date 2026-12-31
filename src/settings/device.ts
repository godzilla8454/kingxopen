import type { QualityId } from './QualityPresets';

export interface DeviceInfo {
  mobile: boolean;
  touch: boolean;
  /** navigator.deviceMemory (GB, coarse: 0.25–8). null when unsupported. */
  memoryGB: number | null;
}

export function detectDevice(): DeviceInfo {
  const nav = navigator as Navigator & { deviceMemory?: number };
  const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  const touch = coarse || navigator.maxTouchPoints > 0;
  const uaMobile = /Android|iPhone|iPad|iPod|Mobile|Silk/i.test(navigator.userAgent);
  const smallScreen = Math.min(window.screen.width, window.screen.height) < 820;
  return {
    mobile: uaMobile || (touch && smallScreen),
    touch,
    memoryGB: typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null,
  };
}

export function isMobileDevice(): boolean {
  return detectDevice().mobile;
}

/**
 * Phones with ≤6 GB RAM (as reported) start on LOW, other phones on MEDIUM.
 * Desktops start on HIGH with ≥8 GB, otherwise MEDIUM.
 */
export function defaultQualityFor(d: DeviceInfo): QualityId {
  const mem = d.memoryGB;
  if (d.mobile) return mem === null || mem <= 6 ? 'low' : 'medium';
  return mem !== null && mem >= 8 ? 'high' : 'medium';
}
