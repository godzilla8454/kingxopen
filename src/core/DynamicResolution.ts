import { clamp } from './random';

/**
 * Adaptive resolution scaler for low-end phones.
 *
 * If frames run long for a sustained period the render scale is lowered in
 * small steps; once the device has headroom it climbs back up. Only the
 * internal pixel count changes — the UI stays crisp because it is plain DOM.
 */
export class DynamicResolution {
  private scale = 1;
  private slowSec = 0;
  private fastSec = 0;
  private enabled = false;

  constructor(
    private readonly apply: (scale: number) => void,
    private readonly minScale = 0.5,
  ) {}

  get value(): number {
    return this.scale;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.slowSec = 0;
    this.fastSec = 0;
    if (!enabled) this.setScale(1);
  }

  /**
   * @param elapsedSec seconds covered by the sample
   * @param frameMs    average frame time over the sample, in milliseconds
   */
  update(elapsedSec: number, frameMs: number): void {
    if (!this.enabled) return;

    if (frameMs > 22) {
      this.slowSec += elapsedSec;
      this.fastSec = 0;
    } else if (frameMs < 17.5) {
      this.fastSec += elapsedSec;
      this.slowSec = 0;
    } else {
      this.slowSec = 0;
      this.fastSec = 0;
    }

    if (this.slowSec >= 2) {
      this.slowSec = 0;
      this.setScale(clamp(this.scale - 0.1, this.minScale, 1));
    } else if (this.fastSec >= 6) {
      this.fastSec = 0;
      this.setScale(clamp(this.scale + 0.05, this.minScale, 1));
    }
  }

  private setScale(next: number): void {
    const rounded = Math.round(next * 100) / 100;
    if (rounded === this.scale) return;
    this.scale = rounded;
    this.apply(rounded);
  }
}
