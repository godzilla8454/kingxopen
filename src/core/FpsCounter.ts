import type * as THREE from 'three';

export interface PerfSnapshot {
  /** Frames per second averaged over the sample window. */
  fps: number;
  /** Mean frame time in milliseconds over the sample window. */
  frameMs: number;
  /** FPS at the 99th percentile frame time (the "1% low"). */
  onePercentLowFps: number;
  /** Draw calls issued by the last rendered frame. */
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  /** Seconds covered by this sample window. */
  windowSec: number;
}

const WINDOW_MS = 500;
const RING_SIZE = 120;

/**
 * Lightweight performance sampler. It reads renderer.info, which is free,
 * and publishes a snapshot every WINDOW_MS so the DOM is touched only ~2×/s.
 */
export class FpsCounter {
  private readonly ring = new Float32Array(RING_SIZE);
  private ringCount = 0;
  private ringIndex = 0;
  private lastTime = 0;
  private windowStart = 0;
  private windowFrames = 0;

  /** Call once per rendered frame, AFTER rendering so renderer.info is current. */
  tick(now: number, renderer: THREE.WebGLRenderer): PerfSnapshot | null {
    if (this.lastTime === 0) {
      this.lastTime = now;
      this.windowStart = now;
      return null;
    }

    const delta = now - this.lastTime;
    this.lastTime = now;
    this.ring[this.ringIndex] = delta;
    this.ringIndex = (this.ringIndex + 1) % RING_SIZE;
    this.ringCount = Math.min(this.ringCount + 1, RING_SIZE);
    this.windowFrames++;

    const elapsed = now - this.windowStart;
    if (elapsed < WINDOW_MS) return null;

    const frameMs = elapsed / this.windowFrames;
    const sorted = Array.from(this.ring.subarray(0, this.ringCount)).sort((a, b) => b - a);
    const worst = sorted[Math.floor(sorted.length * 0.01)] || frameMs;
    const info = renderer.info;

    const snapshot: PerfSnapshot = {
      fps: (this.windowFrames * 1000) / elapsed,
      frameMs,
      onePercentLowFps: 1000 / worst,
      drawCalls: info.render.calls,
      triangles: info.render.triangles,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      windowSec: elapsed / 1000,
    };

    this.windowStart = now;
    this.windowFrames = 0;
    return snapshot;
  }
}
