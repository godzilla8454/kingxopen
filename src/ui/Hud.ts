import type { PerfSnapshot } from '../core/FpsCounter';
import type { InputState } from '../input/InputManager';
import type { Gear } from '../vehicle/VehiclePhysics';
import { el, setShown } from './dom';

export interface HudCallbacks {
  onPause(): void;
  onCamera(): void;
}

type PerfKey = 'fps' | 'low' | 'frame' | 'draws' | 'tris' | 'geo' | 'tex' | 'quality';

/**
 * In-game overlay: driving speedometer and gear, perf panel, input meters,
 * pause button and control help. Text nodes are only written when values change.
 */
export class Hud {
  private cityLabel: HTMLElement | null = null;
  readonly root: HTMLElement;
  private readonly fpsPanel: HTMLElement;
  private readonly perf = {} as Record<PerfKey, HTMLElement>;
  private readonly fillLeft: HTMLElement;
  private readonly fillRight: HTMLElement;
  private readonly fillGas: HTMLElement;
  private readonly fillBrake: HTMLElement;
  private readonly chipSpace: HTMLElement;
  private readonly speedValue: HTMLElement;
  private readonly camButton: HTMLButtonElement;
  private readonly gearSpans: Record<Gear, HTMLElement>;
  private lastInputKey = '';
  private lastSpeed = -1;
  private lastGear: Gear | '' = '';

  constructor(cb: HudCallbacks) {
    const row = (key: PerfKey, label: string): HTMLElement => {
      const value = el('span', { class: 'v', text: '—' });
      this.perf[key] = value;
      return el('div', { class: 'perf-row' }, el('span', { class: 'k', text: label }), value);
    };

    this.fpsPanel = el(
      'div',
      { class: 'hud-fps', 'aria-label': 'Performance' },
      el('div', { class: 'perf-title', text: 'PERFORMANCE' }),
      row('fps', 'FPS'),
      row('low', '1% LOW'),
      row('frame', 'FRAME MS'),
      row('draws', 'DRAW CALLS'),
      row('tris', 'TRIANGLES'),
      row('geo', 'GEOMETRIES'),
      row('tex', 'TEXTURES'),
      row('quality', 'QUALITY'),
    );

    const meter = (label: string, fill: HTMLElement, bidir = false): HTMLElement =>
      el('div', { class: 'meter' }, el('span', { class: 'meter-label', text: label }),
        el('div', { class: `bar${bidir ? ' bidir' : ''}` }, fill));

    this.fillLeft = el('i', { class: 'fill fill-left' });
    this.fillRight = el('i', { class: 'fill fill-right' });
    this.fillGas = el('i', { class: 'fill' });
    this.fillBrake = el('i', { class: 'fill brake' });
    this.chipSpace = el('span', { class: 'chip', text: 'SPACE' });

    this.camButton = el(
      'button',
      {
        class: 'hud-cam',
        type: 'button',
        tabindex: -1, // keep out of the tab order so Space stays the handbrake
        'aria-label': 'Switch camera',
        text: '3RD',
      },
    );
    // pointerdown (not click) for an instant response on touch. preventDefault stops focus and ghost clicks.
    this.camButton.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      cb.onCamera();
    });

    this.speedValue = el('span', { class: 'speed-value', text: '0' });
    this.gearSpans = {
      R: el('span', { class: 'gear', text: 'R' }),
      N: el('span', { class: 'gear', text: 'N' }),
      D: el('span', { class: 'gear', text: 'D' }),
    };
    const speedo = el(
      'div',
      { class: 'speedo', 'aria-label': 'Speed and gear' },
      this.speedValue,
      el('span', { class: 'speed-unit', text: 'KM/H' }),
      el('div', { class: 'gears' }, this.gearSpans.R, this.gearSpans.N, this.gearSpans.D),
    );

    this.root = el(
      'div',
      { class: 'hud hidden', 'aria-label': 'Heads-up display' },
      this.fpsPanel,
      el('div', { class: 'hud-title' }, 'KING X STREET', (this.cityLabel = el('span', { text: 'KING CITY' }))),
      speedo,
      el(
        'button',
        { class: 'hud-pause', type: 'button', 'aria-label': 'Pause', onclick: cb.onPause },
        '❚❚',
      ),
      this.camButton,
      el(
        'div',
        { class: 'hud-meters' },
        meter('STEER', this.fillLeft, true),
        meter('GAS', this.fillGas),
        meter('BRAKE', this.fillBrake),
        el('div', { class: 'meter' }, el('span', { class: 'meter-label', text: 'HAND' }), this.chipSpace),
      ),
      el('div', {
        class: 'hud-hint',
        text: 'W/↑ gas · S/↓ brake & reverse · A/D steer · SPACE handbrake · C camera · R reset · ESC pause · F fullscreen',
      }),
    );
    // The right half of the bidirectional steer bar is attached next to the left one.
    this.root.querySelector('.bar.bidir')?.appendChild(this.fillRight);
  }

  /** Shows the active camera on the HUD button (3RD / 1ST). */
  /** Shows the active city's name under the title. */
  setCityName(name: string): void {
    if (this.cityLabel) this.cityLabel.textContent = name;
  }

  setCamera(mode: 'third' | 'first'): void {
    const label = mode === 'third' ? '3RD' : '1ST';
    if (this.camButton.textContent === label) return;
    this.camButton.textContent = label;
    this.camButton.setAttribute('aria-label', `Camera: ${mode === 'third' ? 'third-person' : 'first-person'}. Switch camera`);
  }

  setFpsVisible(visible: boolean): void {
    setShown(this.fpsPanel, visible);
  }

  setPerf(s: PerfSnapshot, qualityLabel: string, scalePct: number): void {
    this.perf.fps.textContent = s.fps.toFixed(0);
    this.perf.low.textContent = s.onePercentLowFps.toFixed(0);
    this.perf.frame.textContent = s.frameMs.toFixed(1);
    this.perf.draws.textContent = String(s.drawCalls);
    this.perf.tris.textContent = s.triangles.toLocaleString('en-US');
    this.perf.geo.textContent = String(s.geometries);
    this.perf.tex.textContent = String(s.textures);
    this.perf.quality.textContent = `${qualityLabel} · ${scalePct}%`;
  }

  /** Speed in km/h from the vehicle's real ground velocity, plus the current gear. */
  setDriving(kmh: number, gear: Gear): void {
    const rounded = Math.round(kmh);
    if (rounded !== this.lastSpeed) {
      this.lastSpeed = rounded;
      this.speedValue.textContent = String(rounded);
    }
    if (gear !== this.lastGear) {
      if (this.lastGear) this.gearSpans[this.lastGear].classList.remove('on');
      this.gearSpans[gear].classList.add('on');
      this.lastGear = gear;
    }
  }

  setInputs(s: InputState): void {
    const key = `${s.steer.toFixed(2)}|${s.throttle}|${s.brake}|${s.handbrake}`;
    if (key === this.lastInputKey) return;
    this.lastInputKey = key;
    this.fillLeft.style.transform = `scaleX(${Math.max(0, -s.steer)})`;
    this.fillRight.style.transform = `scaleX(${Math.max(0, s.steer)})`;
    this.fillGas.style.transform = `scaleX(${s.throttle})`;
    this.fillBrake.style.transform = `scaleX(${s.brake})`;
    this.chipSpace.classList.toggle('on', s.handbrake);
  }

  show(): void {
    setShown(this.root, true);
  }

  hide(): void {
    setShown(this.root, false);
  }
}
