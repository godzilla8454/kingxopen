import { el } from '../ui/dom';
import type { InputManager, TouchAction } from './InputManager';

interface ButtonSpec {
  action: TouchAction;
  label: string;
  aria: string;
  cls: string;
}

const LEFT: ButtonSpec[] = [
  { action: 'steerLeft', label: '◀', aria: 'Steer left', cls: 'steer' },
  { action: 'steerRight', label: '▶', aria: 'Steer right', cls: 'steer' },
];

const RIGHT: ButtonSpec[] = [
  { action: 'brake', label: 'BRAKE / REV', aria: 'Brake or reverse', cls: 'brake' },
  { action: 'throttle', label: 'GAS', aria: 'Accelerate', cls: 'gas' },
];

/** Sits above the pedal cluster so it never overlaps the steering pad on narrow phones. */
const HANDBRAKE: ButtonSpec = { action: 'handbrake', label: 'HAND', aria: 'Handbrake', cls: 'small hand' };

/**
 * On-screen driving controls for touch devices. Each button captures its own pointer,
 * so steering and gas can be held at the same time. Shown only while driving.
 */
export class TouchControls {
  readonly root: HTMLElement;

  constructor(input: InputManager) {
    const make = (spec: ButtonSpec): HTMLElement => {
      const button = el(
        'button',
        {
          class: `touch-btn ${spec.cls}`,
          type: 'button',
          'aria-label': spec.aria,
          'data-action': spec.action,
        },
        spec.label,
      );
      const down = (e: PointerEvent): void => {
        e.preventDefault();
        try {
          button.setPointerCapture(e.pointerId);
        } catch {
          /* not fatal: the button still receives pointerup/cancel */
        }
        button.classList.add('active');
        input.setTouch(spec.action, true);
      };
      const up = (): void => {
        button.classList.remove('active');
        input.setTouch(spec.action, false);
      };
      button.addEventListener('pointerdown', down);
      button.addEventListener('pointerup', up);
      button.addEventListener('pointercancel', up);
      button.addEventListener('lostpointercapture', up);
      return button;
    };

    const resetButton = el(
      'button',
      { class: 'touch-btn touch-reset', type: 'button', 'aria-label': 'Reset vehicle' },
      'RESET',
    );
    resetButton.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      input.requestReset();
    });

    // Camera switch: a large touch target, outside the driving pads so it never overlaps them.
    const cameraButton = el(
      'button',
      {
        class: 'touch-btn touch-cam',
        type: 'button',
        'aria-label': 'Switch camera: third-person or first-person',
        'data-action': 'camera',
      },
      '3RD / 1ST',
    );
    cameraButton.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      cameraButton.classList.add('active');
      input.requestCamera();
    });
    const clearCam = (): void => cameraButton.classList.remove('active');
    cameraButton.addEventListener('pointerup', clearCam);
    cameraButton.addEventListener('pointercancel', clearCam);
    cameraButton.addEventListener('pointerleave', clearCam);

    this.root = el(
      'div',
      { class: 'touch-controls hidden', 'aria-label': 'Touch controls' },
      el('div', { class: 'touch-pad left' }, ...LEFT.map(make)),
      el('div', { class: 'touch-pad right' }, ...RIGHT.map(make)),
      make(HANDBRAKE),
      resetButton,
      cameraButton,
    );
    // Stop the browser from scrolling, zooming or opening the long-press menu over the controls.
    this.root.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  setVisible(visible: boolean): void {
    this.root.classList.toggle('hidden', !visible);
  }
}
