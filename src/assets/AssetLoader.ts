import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * GLB/GLTF pipeline entry point. Models are loaded once, cached by URL, and
 * cloned per use (geometry & textures are shared; only transforms differ).
 * Every call takes a procedural fallback so the game still runs without assets.
 */
export class AssetLoader {
  private readonly loader = new GLTFLoader();
  private readonly cache = new Map<string, Promise<GLTF>>();

  load(url: string): Promise<GLTF> {
    let p = this.cache.get(url);
    if (!p) {
      p = this.loader.loadAsync(url);
      this.cache.set(url, p);
      p.catch(() => this.cache.delete(url));
    }
    return p;
  }

  /** Returns a clone of the model, or the fallback if loading fails. */
  async instance(url: string, fallback: () => THREE.Object3D): Promise<THREE.Object3D> {
    try {
      const gltf = await this.load(url);
      return gltf.scene.clone(true);
    } catch (err) {
      console.warn(`[KX] model "${url}" unavailable, using fallback`, err);
      return fallback();
    }
  }
}
