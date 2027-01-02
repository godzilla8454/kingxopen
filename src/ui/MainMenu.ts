import { el, setShown } from './dom';

export interface MainMenuCallbacks {
  onPlay(): void;
  onSettings(): void;
  onWorldMap(): void;
  onExit(): void;
  onInstall(): void;
}

interface ButtonOptions {
  primary?: boolean;
  badge?: string;
  disabled?: boolean;
  onClick?: () => void;
}

function menuButton(label: string, opts: ButtonOptions = {}): HTMLButtonElement {
  return el(
    'button',
    {
      class: `menu-btn${opts.primary ? ' primary' : ''}${opts.disabled ? ' is-disabled' : ''}`,
      type: 'button',
      disabled: opts.disabled ?? false,
      'aria-disabled': opts.disabled ? 'true' : 'false',
      title: opts.disabled ? `${label} — coming in a later part` : undefined,
      onclick: opts.onClick,
    },
    el('span', { class: 'menu-btn-label', text: label }),
    opts.badge ? el('span', { class: 'badge', text: opts.badge }) : null,
  );
}

/** Title screen. Only PLAY, SETTINGS, EXIT (and INSTALL when offered) are functional. */
export class MainMenu {
  readonly root: HTMLElement;
  private readonly installButton: HTMLButtonElement;

  constructor(cb: MainMenuCallbacks) {
    this.installButton = menuButton('INSTALL APP', { onClick: cb.onInstall });
    setShown(this.installButton, false);

    this.root = el(
      'section',
      { class: 'screen menu hidden', id: 'menu', 'aria-label': 'Main menu' },
      el(
        'div',
        { class: 'menu-inner' },
        el(
          'header',
          { class: 'menu-brand' },
          el('div', { class: 'logo-kicker', text: 'REALISTIC OPEN-WORLD DRIVING' }),
          el('h1', { class: 'logo' }, el('span', { class: 'logo-king', text: 'KING X' }), ' ', el('span', { class: 'logo-street', text: 'STREET' })),
          el('div', { class: 'logo-sub', text: 'PART 01 · GAME FOUNDATION' }),
        ),
        el(
          'nav',
          { class: 'menu-buttons', 'aria-label': 'Menu options' },
          menuButton('PLAY', { primary: true, onClick: cb.onPlay }),
          menuButton('GARAGE', { disabled: true, badge: 'COMING SOON' }),
          menuButton('WORLD MAP', { onClick: cb.onWorldMap }),
          menuButton('SETTINGS', { onClick: cb.onSettings }),
          this.installButton,
          menuButton('EXIT', { onClick: cb.onExit }),
        ),
      ),
      el('footer', { class: 'menu-foot', text: 'SINGLE PLAYER · BUILD 0.1.0' }),
    );
  }

  setInstallAvailable(available: boolean): void {
    setShown(this.installButton, available);
  }

  show(): void {
    setShown(this.root, true);
  }

  hide(): void {
    setShown(this.root, false);
  }
}
