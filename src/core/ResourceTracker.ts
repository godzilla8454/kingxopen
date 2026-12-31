/** Anything with a dispose() method: geometries, materials, textures, render targets. */
export interface Disposable {
  dispose(): void;
}

/**
 * Keeps track of GPU resources created for a scene so they can be released
 * in one call when the scene is rebuilt (quality change) or torn down.
 */
export class ResourceTracker {
  private readonly items = new Set<Disposable>();

  track<T extends Disposable>(item: T): T {
    this.items.add(item);
    return item;
  }

  get size(): number {
    return this.items.size;
  }

  disposeAll(): void {
    for (const item of this.items) item.dispose();
    this.items.clear();
  }
}
