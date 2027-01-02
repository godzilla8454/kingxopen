/**
 * Small, non-blocking note shown while nearby road chunks are being prepared. It never
 * covers the driving view, the HUD or the touch controls, and it is hidden in normal driving.
 */
export class StreamIndicator {
  private readonly el: HTMLDivElement;
  private on = false;

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'stream-ind';
    this.el.setAttribute('role', 'status');
    this.el.setAttribute('aria-live', 'polite');
    this.el.hidden = true;
    this.el.innerHTML = '<span class="stream-ind-dot"></span>LOADING AREA';
    parent.appendChild(this.el);
  }

  /** Changes the DOM only when the state changes. */
  set(show: boolean): void {
    if (show === this.on) return;
    this.on = show;
    this.el.hidden = !show;
  }

  dispose(): void {
    this.el.remove();
  }
}
