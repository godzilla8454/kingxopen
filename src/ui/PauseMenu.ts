import { el, setShown } from './dom';

export interface PauseCallbacks {
  onResume(): void;
  onSettings(): void;
  onWorldMap(): void;
  onMainMenu(): void;
}

/** Overlay shown on Escape / pause button while driving. */
export class PauseMenu {
  readonly root: HTMLElement;

  constructor(cb: PauseCallbacks) {
    this.root = el(
      'section',
      { class: 'screen pause hidden', id: 'pause', 'aria-label': 'Paused' },
      el(
        'div',
        { class: 'panel narrow' },
        el('h2', { class: 'panel-title', text: 'PAUSED' }),
        el(
          'div',
          { class: 'menu-buttons vertical' },
          el('button', { class: 'menu-btn primary', type: 'button', onclick: cb.onResume },
            el('span', { class: 'menu-btn-label', text: 'RESUME' })),
          el('button', { class: 'menu-btn', type: 'button', onclick: cb.onSettings },
            el('span', { class: 'menu-btn-label', text: 'SETTINGS' })),
          el('button', { class: 'menu-btn', type: 'button', onclick: cb.onWorldMap },
            el('span', { class: 'menu-btn-label', text: 'WORLD MAP' })),
          el('button', { class: 'menu-btn', type: 'button', onclick: cb.onMainMenu },
            el('span', { class: 'menu-btn-label', text: 'MAIN MENU' })),
        ),
        el(
          'p',
          { class: 'hint', text: 'WASD / Arrows drive (preview) · SPACE reserved · ESC resume · F fullscreen' },
        ),
      ),
    );
  }

  show(): void {
    setShown(this.root, true);
  }

  hide(): void {
    setShown(this.root, false);
  }
}
