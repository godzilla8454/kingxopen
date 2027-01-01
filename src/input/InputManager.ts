/**
 * Input layer. Keyboard, touch buttons and pointer orbit are all funnelled here.
 * Driving code reads `state` once per frame and never touches DOM events directly.
 */
export interface InputState {
  /** -1 (left) … 0 … +1 (right). */
  steer: number;
  /** 0 … 1 */
  throttle: number;
  /** 0 … 1 — brakes while moving, reverses from standstill. */
  brake: number;
  /** SPACE / handbrake button. */
  handbrake: boolean;
  /** True for exactly one frame when R or the reset button was pressed. */
  reset: boolean;
}

export type TouchAction = 'steerLeft' | 'steerRight' | 'throttle' | 'brake' | 'handbrake';

export interface InputHandlers {
  onPause(): void;
  onFullscreen(): void;
  /** C key or the HUD camera button: switch between third- and first-person. */
  onCamera(): void;
  onOrbit(dx: number, dy: number): void;
  onZoom(deltaY: number): void;
}

const GAME_KEYS = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'Space',
]);

export class InputManager {
  readonly state: InputState = { steer: 0, throttle: 0, brake: 0, handbrake: false, reset: false };

  private readonly keys = new Set<string>();
  private readonly touch = new Set<TouchAction>();
  private resetQueued = false;
  private dragPointer: number | null = null;
  private lastX = 0;
  private lastY = 0;

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'Escape') {
      e.preventDefault();
      if (!e.repeat) this.handlers.onPause();
      return;
    }
    if (e.code === 'KeyF' && !e.repeat) {
      this.handlers.onFullscreen();
      return;
    }
    if (e.code === 'KeyC') {
      if (!e.repeat) this.handlers.onCamera();
      return;
    }
    if (e.code === 'KeyR') {
      e.preventDefault();
      if (!e.repeat) this.requestReset();
      return;
    }
    if (GAME_KEYS.has(e.code)) {
      e.preventDefault();
      this.keys.add(e.code);
    }
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private readonly onBlur = (): void => {
    this.keys.clear();
    this.touch.clear();
    this.dragPointer = null;
  };

  private readonly onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    this.dragPointer = e.pointerId;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic events have no capturable pointer */
    }
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    if (this.dragPointer !== e.pointerId) return;
    this.handlers.onOrbit(e.clientX - this.lastX, e.clientY - this.lastY);
    this.lastX = e.clientX;
    this.lastY = e.clientY;
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    if (this.dragPointer === e.pointerId) this.dragPointer = null;
  };

  private readonly onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.handlers.onZoom(e.deltaY);
  };

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly handlers: InputHandlers,
  ) {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerUp);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
  }

  setTouch(action: TouchAction, down: boolean): void {
    if (down) this.touch.add(action);
    else this.touch.delete(action);
  }

  /** Camera switch from a touch button (same action as the C key). */
  requestCamera(): void {
    this.handlers.onCamera();
  }

  /** Queues a vehicle reset; consumed by the next poll(). */
  requestReset(): void {
    this.resetQueued = true;
  }

  /** Recomputes `state` from keyboard + touch. Call once per frame. */
  poll(): void {
    const k = this.keys;
    const t = this.touch;
    const left = k.has('KeyA') || k.has('ArrowLeft') || t.has('steerLeft');
    const right = k.has('KeyD') || k.has('ArrowRight') || t.has('steerRight');
    this.state.steer = (right ? 1 : 0) - (left ? 1 : 0);
    this.state.throttle = k.has('KeyW') || k.has('ArrowUp') || t.has('throttle') ? 1 : 0;
    this.state.brake = k.has('KeyS') || k.has('ArrowDown') || t.has('brake') ? 1 : 0;
    this.state.handbrake = k.has('Space') || t.has('handbrake');
    this.state.reset = this.resetQueued;
    this.resetQueued = false;
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('pointercancel', this.onPointerUp);
    this.canvas.removeEventListener('wheel', this.onWheel);
  }
}
