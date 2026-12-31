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
  { action: 'handbrake', label: 'SPACE', aria: 'Space (reserved)', cls: 'small' },
  { action: 'brake', label: 'BRAKE', aria: 'Brake', cls: 'brake' },
  { action: 'throttle', label: 'GAS', aria: 'Accelerate', cls: 'gas' },
];

/**
 * On-screen controls for touch devices. Buttons use pointer capture so several
 * can be held at once (e.g. steer + gas). Shown only while driving.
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
        button.setPointerCapture(e.pointerId);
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

    this.root = el(
      'div',
      { class: 'touch-controls hidden', 'aria-label': 'Touch controls' },
      el('div', { class: 'touch-pad left' }, ...LEFT.map(make)),
      el('div', { class: 'touch-pad right' }, ...RIGHT.map(make)),
    );
  }

  setVisible(visible: boolean): void {
    this.root.classList.toggle('hidden', !visible);
  }
}
