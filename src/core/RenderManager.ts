import * as THREE from 'three';
import type { QualityPreset } from '../settings/QualityPresets';

/**
 * Owns the WebGLRenderer. All pixel-ratio / shadow decisions go through here
 * so quality, user resolution scale and adaptive scaling compose in one place.
 */
export class RenderManager {
  readonly renderer: THREE.WebGLRenderer;
  private maxPixelRatio = 1;
  private userScale = 1;
  private dynamicScale = 1;

  constructor(canvas: HTMLCanvasElement, antialias: boolean) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias,
      alpha: false,
      stencil: false,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.setClearColor(0xbcd6ea, 1);
  }

  get renderScale(): number {
    return this.userScale * this.dynamicScale;
  }

  get pixelRatio(): number {
    return Math.min(window.devicePixelRatio || 1, this.maxPixelRatio) * this.renderScale;
  }

  applyQuality(q: QualityPreset, userScale: number): void {
    this.maxPixelRatio = q.maxPixelRatio;
    this.userScale = userScale;
    this.renderer.shadowMap.enabled = q.shadows;
    this.refresh();
  }

  setDynamicScale(scale: number): void {
    this.dynamicScale = scale;
    this.refresh();
  }

  resize(): void {
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
  }

  render(scene: THREE.Scene, camera: THREE.Camera): void {
    this.renderer.render(scene, camera);
  }

  dispose(): void {
    this.renderer.dispose();
  }

  private refresh(): void {
    this.renderer.setPixelRatio(this.pixelRatio);
    this.resize();
  }
}
